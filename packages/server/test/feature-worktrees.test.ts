import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { allCleanupsDone } from '../src/services/busy'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Feature, Project } from '@runcastle/core'
import { PROJECT_WORKTREE_SLUG, epicWorktreeSlug, legacyEpicWorktreeSlug, projectWorktreesDir, worktreeDir, featureWorktreeDir, worktreesRoot } from '@runcastle/core/paths'
import { simpleGit } from 'simple-git'
import type { SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { createSessionRow, markSessionEnded } from '../src/launcher/sessions'
import { listAfter } from '../src/services/events'
import { sweepFeatureWorktrees } from '../src/services/feature-worktrees'
import { archiveFeature, createFeature, unarchiveFeature } from '../src/services/features'
import { __resetTestDriveState, createFeatureBranch, ensureEpicWorktree, epicFolder, ensureTalkWorktree } from '../src/services/git'
import { getFeatureRow } from '../src/services/repo'
import { setAgentHostForTests } from '../src/threads/host'
import type { AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject } from './helpers/fixtures'

/**
 * A finished feature's talk worktree is retired: removed on ship, removed on
 * archive when clean, and swept at boot — against REAL git in temp repos. The
 * data dir is pinned to a temp home for every test, so no worktree is ever
 * created under (or swept from) the developer's real `~/.runcastle`.
 */

const tmpDirs: string[] = []

function mkTmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tmpDirs.push(dir)
  return dir
}

async function initRepo(dir: string): Promise<SimpleGit> {
  const g = simpleGit(dir)
  await g.init(['-b', 'main'])
  await g.addConfig('user.email', 'test@runcastle.dev')
  await g.addConfig('user.name', 'Runcastle Test')
  await g.addConfig('core.autocrlf', 'false')
  writeFileSync(join(dir, 'README.md'), 'base\n')
  await g.add(['README.md'])
  await g.commit('initial commit')
  return g
}

let ctx: AppCtx
let project: Project
let g: SimpleGit
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = useDataDir(mkTmp('rc-home-'))
  __resetTestDriveState()
  ctx = await makeTestCtx()
  const repo = mkTmp('rc-wt-')
  g = await initRepo(repo)
  project = seedProject(ctx, repo)
})

afterEach(() => {
  restoreDataDir()
  __resetTestDriveState()
  while (tmpDirs.length) {
    const dir = tmpDirs.pop()
    if (!dir) continue
    try {
      rmTemp(dir)
    } catch {
      // best-effort cleanup
    }
  }
})

/** A feature with its branch cut and its talk worktree checked out. */
async function featureWithWorktree(overrides: Partial<Feature> & { slug: string }): Promise<{
  feature: Feature
  worktree: string
}> {
  await createFeatureBranch(project, overrides.slug, 'main')
  const feature = seedFeature(ctx, project.id, overrides)
  return { feature, worktree: await ensureTalkWorktree(project, feature) }
}

async function branchExists(branch: string): Promise<boolean> {
  return (await g.branchLocal()).all.includes(branch)
}

function eventOf(feature: Feature, type: string) {
  return listAfter(ctx, feature.id, 0).find((e) => e.type === type)
}

describe('ship', () => {
  it('removes the talk worktree, keeps the branch, and a relaunch recreates it', async () => {
    const { feature, worktree } = await featureWithWorktree({ slug: 'happy' })
    writeFileSync(join(worktree, 'feature.txt'), 'hi\n')
    await simpleGit(worktree).add(['feature.txt']).commit('feat: work')

    const res = await createCallerFactory(appRouter)(ctx).feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(getFeatureRow(ctx, feature.id).status).toBe('shipped')
    expect(existsSync(worktree)).toBe(false)
    expect(await branchExists('feature/happy')).toBe(true)
    expect(eventOf(feature, 'feature.worktree_removed')?.data).toEqual({ path: worktree })

    await ensureTalkWorktree(project, getFeatureRow(ctx, feature.id))
    expect(existsSync(join(worktree, 'feature.txt'))).toBe(true)
  }, 20_000)

  // POSIX-only: a read-only parent is the Linux stand-in for a Windows locked
  // file; on Windows chmod does not block the delete.
  it.skipIf(process.platform === 'win32')(
    'still ships when the worktree cannot be removed, and says so in an event',
    async () => {
      const { feature, worktree } = await featureWithWorktree({ slug: 'locked' })

      const parent = projectWorktreesDir(project.id)
      chmodSync(parent, 0o500)
      let res
      try {
        res = await createCallerFactory(appRouter)(ctx).feature.merge({ featureId: feature.id })
        await allCleanupsDone()
      } finally {
        chmodSync(parent, 0o700)
      }

      expect(res.ok).toBe(true)
      const row = getFeatureRow(ctx, feature.id)
      expect(row.status).toBe('shipped')
      expect(existsSync(worktree)).toBe(true)
      expect(eventOf(feature, 'feature.worktree_remove_failed')?.data).toEqual({ path: worktree })
    },
    20_000,
  )
})

describe('archive', () => {
  it('removes a clean worktree; unarchive + relaunch recreates it', async () => {
    const { feature, worktree } = await featureWithWorktree({ slug: 'tidy' })

    await archiveFeature(ctx, feature.id)
    await allCleanupsDone()

    expect(existsSync(worktree)).toBe(false)
    expect(await branchExists('feature/tidy')).toBe(true)
    expect(eventOf(feature, 'feature.worktree_removed')?.data).toEqual({ path: worktree })

    unarchiveFeature(ctx, feature.id)
    await ensureTalkWorktree(project, getFeatureRow(ctx, feature.id))
    expect(existsSync(join(worktree, 'README.md'))).toBe(true)
  })

  it('stops an agent started as the human typed before the folder goes', async () => {
    const { feature, worktree } = await featureWithWorktree({ slug: 'typed-in' })
    const early = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: worktree }).id
    markSessionEnded(ctx, early)
    const stopped: { id: string; folder: boolean }[] = []
    setAgentHostForTests({
      isRunning: () => false,
      startedEarly: (id: string) => id === early,
      stop: async (id: string) => void stopped.push({ id, folder: existsSync(worktree) }),
    } as unknown as AgentHost)
    try {
      await archiveFeature(ctx, feature.id)
      await allCleanupsDone()
    } finally {
      setAgentHostForTests(undefined)
    }
    expect(stopped).toEqual([{ id: early, folder: true }])
    expect(existsSync(worktree)).toBe(false)
  })

  it('keeps a dirty worktree and emits why', async () => {
    const { feature, worktree } = await featureWithWorktree({ slug: 'messy' })
    writeFileSync(join(worktree, 'draft.md'), 'not committed\n')

    await archiveFeature(ctx, feature.id)
    await allCleanupsDone()

    expect(getFeatureRow(ctx, feature.id).status).toBe('archived')
    expect(existsSync(join(worktree, 'draft.md'))).toBe(true)
    expect(eventOf(feature, 'feature.worktree_kept')?.data).toEqual({
      path: worktree,
      reason: 'uncommitted changes',
    })
  })
})

describe('boot sweep', () => {
  it('removes finished and orphaned worktrees, and leaves everything else alone', async () => {
    const shipped = await featureWithWorktree({ slug: 'shipped', status: 'shipped' })
    const archivedDirty = await featureWithWorktree({ slug: 'dirty', status: 'archived' })
    writeFileSync(join(archivedDirty.worktree, 'wip.md'), 'wip\n')
    const active = await featureWithWorktree({ slug: 'active', status: 'active' })

    // The orchestrator's worktree, and a leftover no feature row owns.
    const projectSession = worktreeDir(project.id, PROJECT_WORKTREE_SLUG)
    mkdirSync(projectSession, { recursive: true })
    const stray = worktreeDir(project.id, 'stray')
    mkdirSync(stray, { recursive: true })
    writeFileSync(join(stray, 'junk.txt'), 'junk\n')

    // Dirs of projects that no longer exist — a leading `_` on a project id
    // means nothing (`newId` can mint one).
    const gone = join(worktreesRoot(), 'proj_gone')
    mkdirSync(join(gone, 'some-slug'), { recursive: true })
    const underscored = join(worktreesRoot(), '_proj_gone')
    mkdirSync(underscored, { recursive: true })

    const sweep = await sweepFeatureWorktrees(ctx)

    expect(existsSync(shipped.worktree)).toBe(false)
    expect(existsSync(stray)).toBe(false)
    expect(existsSync(gone)).toBe(false)
    expect(existsSync(underscored)).toBe(false)
    expect(existsSync(join(archivedDirty.worktree, 'wip.md'))).toBe(true)
    expect(existsSync(active.worktree)).toBe(true)
    expect(existsSync(projectSession)).toBe(true)
    expect(sweep).toEqual({ removed: 2, kept: 1, failed: 0, orphanProjects: 2 })
    expect(await branchExists('feature/shipped')).toBe(true)
  }, 20_000)

  it("removes a shipped feature's worktree even when it is dirty or not a checkout", async () => {
    // Merged already, so its scratch is disposable — as on the ship path itself.
    const shippedDirty = await featureWithWorktree({ slug: 'shipped-dirty', status: 'shipped' })
    writeFileSync(join(shippedDirty.worktree, 'shot.png'), 'x')
    // A half-failed rmSync fallback leaves a dir with no `.git`.
    const husk = seedFeature(ctx, project.id, { slug: 'shipped-husk', status: 'shipped' })
    const huskDir = featureWorktreeDir(project.id, husk)
    mkdirSync(huskDir, { recursive: true })
    writeFileSync(join(huskDir, 'leftover.txt'), 'x\n')
    // An archived one without `.git` holds nothing git could lose either.
    const archivedHusk = seedFeature(ctx, project.id, { slug: 'archived-husk', status: 'archived' })
    const archivedHuskDir = featureWorktreeDir(project.id, archivedHusk)
    mkdirSync(archivedHuskDir, { recursive: true })
    writeFileSync(join(archivedHuskDir, 'leftover.txt'), 'x\n')

    const sweep = await sweepFeatureWorktrees(ctx)

    expect(existsSync(shippedDirty.worktree)).toBe(false)
    expect(existsSync(huskDir)).toBe(false)
    expect(existsSync(archivedHuskDir)).toBe(false)
    expect(sweep).toEqual({ removed: 3, kept: 0, failed: 0, orphanProjects: 0 })
    expect(await branchExists('feature/shipped-dirty')).toBe(true)
  }, 20_000)

  it('is a no-op when there is no worktrees dir yet', async () => {
    expect(await sweepFeatureWorktrees(ctx)).toEqual({
      removed: 0,
      kept: 0,
      failed: 0,
      orphanProjects: 0,
    })
  })
})

describe('short folder names (shorter-feature-folder-paths)', () => {
  const longTitle = 'A feature whose title runs on for far longer than any folder should'

  it('a new feature gets its slug cut short as its folder, and the folder lands there', async () => {
    const feature = await createFeature(ctx, { projectId: project.id, title: longTitle, oneLiner: 'long' })
    expect(feature.slug).toBe('a-feature-whose-title-runs-on-for-far-longer-than-any-folder-should')
    expect(feature.folder).toBe('a-feature-whose-title')
    expect(feature.branch).toBe(`feature/${feature.slug}`)
    expect(existsSync(worktreeDir(project.id, 'a-feature-whose-title'))).toBe(true)
    expect(existsSync(worktreeDir(project.id, feature.slug))).toBe(false)
  }, 20_000)

  it('a short slug is its own folder', async () => {
    const feature = await createFeature(ctx, { projectId: project.id, title: 'Export CSV', oneLiner: 'csv' })
    expect(feature.folder).toBe('export-csv')
  }, 20_000)

  it('a taken name, by a feature or by a folder on disk, gets -2, -3', async () => {
    const first = await createFeature(ctx, { projectId: project.id, title: longTitle, oneLiner: 'one' })
    mkdirSync(worktreeDir(project.id, 'a-feature-whose-title-3'), { recursive: true })
    const second = await createFeature(ctx, { projectId: project.id, title: longTitle, oneLiner: 'two' })
    const third = await createFeature(ctx, { projectId: project.id, title: longTitle, oneLiner: 'three' })
    expect([first.folder, second.folder, third.folder]).toEqual(['a-feature-whose-title', 'a-feature-whose-title-2', 'a-feature-whose-title-4'])
  }, 30_000)

  it('a feature from before short names keeps its slug as its folder', async () => {
    const old = await featureWithWorktree({ slug: 'an-old-feature-with-a-really-long-slug-indeed' })
    expect(old.feature.folder).toBeNull()
    expect(old.worktree).toBe(worktreeDir(project.id, 'an-old-feature-with-a-really-long-slug-indeed'))
    expect(featureWorktreeDir(project.id, old.feature)).toBe(old.worktree)
  })

  it('the boot sweep finds a feature by its short folder: active kept, shipped removed', async () => {
    const active = await featureWithWorktree({ slug: 'an-active-feature-with-a-long-slug', folder: 'an-active-feature' })
    const shipped = await featureWithWorktree({ slug: 'a-shipped-feature-with-a-long-slug', folder: 'a-shipped-feature', status: 'shipped' })
    expect(active.worktree).toBe(worktreeDir(project.id, 'an-active-feature'))

    const sweep = await sweepFeatureWorktrees(ctx)

    expect(existsSync(active.worktree)).toBe(true)
    expect(existsSync(shipped.worktree)).toBe(false)
    expect(sweep.removed).toBe(1)
  }, 20_000)

  it('an epic with a long name gets a short folder; one whose long folder exists keeps it', async () => {
    const long = 'epic/an-epic-with-a-name-far-too-long-for-a-folder'
    expect(epicFolder(project.id, long)).toBe(worktreeDir(project.id, epicWorktreeSlug(long)))
    expect(epicWorktreeSlug(long).length).toBeLessThanOrEqual('__epic-'.length + 24)

    const older = 'epic/an-older-epic-whose-folder-was-already-long'
    await g.branch([older])
    const legacy = worktreeDir(project.id, legacyEpicWorktreeSlug(older))
    await g.raw(['worktree', 'add', legacy, older])
    expect(await ensureEpicWorktree(project, older, 'main')).toBe(legacy)
  }, 20_000)
})
