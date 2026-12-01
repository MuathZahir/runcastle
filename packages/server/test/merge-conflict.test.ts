import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { allCleanupsDone } from '../src/services/busy'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Feature, Project } from '@runcastle/core'
import { scenarioDataDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit } from 'simple-git'
import type { SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { features } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { listAfter } from '../src/services/events'
import {
  __resetTestDriveState,
  activeTestDriveFeatureId,
  createFeatureBranch,
  detachWorktree,
  ensureTalkWorktree,
  mergeFeature,
  testDrive,
} from '../src/services/git'
import { getFeatureRow } from '../src/services/repo'
import { createSessionRow } from '../src/launcher/sessions'
import { setAgentHostForTests } from '../src/threads/host'
import { appendThreadEvent, type AgentHost } from '../src/threads/types'
import { storeTickets, updateTicket } from './helpers/tickets'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject } from './helpers/fixtures'

/**
 * Streamlining-ux ticket 9 — a conflicted Merge & ship must surface the conflict
 * (file list + base branch) through the tRPC `feature.merge` seam: on the return
 * value AND a `merge.conflict` event (so the review card survives a reload). The
 * clean ship path and the merge-denied-during-drive guard are regressions.
 *
 * The second suite covers the-work-record ticket 3: the same seam promotes the
 * feature's `outcome.md` onto the feature branch just before the merge.
 */

const tmpDirs: string[] = []

function mkTmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tmpDirs.push(dir)
  return dir
}

/**
 * The data dir is redirected for every test in this file: merging now writes
 * into the feature's talk worktree (`worktreeDir` → `~/.runcastle`), which must
 * never touch the developer's real data dir. `useDataDir` pins
 * `RUNCASTLE_DATA_DIR` too — a HOME override alone does nothing on Windows,
 * where `homedir()` reads USERPROFILE.
 */
let restoreEnv: (() => void) | undefined
beforeEach(() => {
  restoreEnv = useDataDir(mkTmp('rc-home-'))
})
afterEach(() => {
  restoreEnv?.()
  while (tmpDirs.length) {
    const dir = tmpDirs.pop()
    if (dir) {
      try {
        rmTemp(dir)
      } catch {
        // best-effort — a handle that outlives the retries on Windows is
        // non-fatal
      }
    }
  }
})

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

/** Land a `README.md` edit on feature/<slug> AND a clashing one on main. */
async function makeConflict(project: Project, g: SimpleGit, slug: string): Promise<void> {
  await createFeatureBranch(project, slug, 'main')
  await g.checkout(`feature/${slug}`)
  writeFileSync(join(project.repoPath, 'README.md'), 'feature-line\n')
  await g.add(['README.md'])
  await g.commit('feat: edit readme')
  await g.checkout('main')
  writeFileSync(join(project.repoPath, 'README.md'), 'main-line\n')
  await g.add(['README.md'])
  await g.commit('chore: edit readme on main')
}

describe('feature.merge — conflict surfacing (ticket 9)', () => {
  let ctx: AppCtx
  let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
  let project: Project
  let g: SimpleGit

  beforeEach(async () => {
    __resetTestDriveState()
    ctx = await makeTestCtx()
    caller = createCallerFactory(appRouter)(ctx)
    const repo = mkTmp('rc-mc-')
    g = await initRepo(repo)
    project = seedProject(ctx, repo)
  })

  afterEach(() => {
    __resetTestDriveState()
  })

  it('returns the conflicting files + base and emits a merge.conflict event carrying them', async () => {
    await makeConflict(project, g, 'clash')
    const feature = seedFeature(ctx, project.id, { slug: 'clash' })

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res).toEqual({ ok: false, conflict: true, base: 'main', files: ['README.md'] })

    // Survives a reload: the file list + base branch live on the event feed.
    const ev = listAfter(ctx, feature.id, 0).find((e) => e.type === 'merge.conflict')
    expect(ev).toBeDefined()
    expect(ev?.data).toMatchObject({ base: 'main', files: ['README.md'] })

    // A failed merge must not ship the feature.
    const row = getFeatureRow(ctx, feature.id)
    expect(row.status).toBe('active')
  })

  it('reaches the lead as a message naming the files, and makes nobody need the human by itself', async () => {
    await makeConflict(project, g, 'clash')
    const feature = seedFeature(ctx, project.id, { slug: 'clash' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: project.repoPath }).id
    appendThreadEvent(lead, { type: 'prompt', id: 'p0', text: 'hello', source: 'human' })
    const prompted: { threadId: string; text: string }[] = []
    setAgentHostForTests({
      isRunning: () => false,
      prompt: async (threadId: string, input: { text: string }) => {
        prompted.push({ threadId, text: input.text })
        return { promptId: 'p1' }
      },
    } as unknown as AgentHost)
    try {
      await caller.feature.merge({ featureId: feature.id })
      await allCleanupsDone()
      expect(prompted).toHaveLength(1)
      expect(prompted[0]?.threadId).toBe(lead)
      expect(prompted[0]?.text).toContain('stopped on a conflict in: README.md')
      expect((await caller.feature.get({ id: feature.id })).need).toBeNull()
    } finally {
      setAgentHostForTests(undefined)
    }
  })

  /**
   * Fix-merge-conflict-system ticket 2 / decision 2b — the review bar now offers
   * "Retry Merge & ship" while a conflict stands, which only works because the
   * procedure never gated on the recorded one. A retry that conflicts again must
   * record what conflicts NOW: the card is derived from the latest event, so a
   * retry is also how a stale file list corrects itself.
   */
  it('lets a recorded conflict be retried, recording the conflict as it stands now', async () => {
    await makeConflict(project, g, 'clash')
    const feature = seedFeature(ctx, project.id, { slug: 'clash' })
    await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    // A second file starts clashing between the two attempts. The failed merge
    // left the talk worktree holding feature/clash (outcome promotion ensures
    // it), so detach it before the main checkout can take the branch.
    expect(await detachWorktree(await ensureTalkWorktree(project, feature))).toBe(true)
    await g.checkout('feature/clash')
    writeFileSync(join(project.repoPath, 'NOTES.md'), 'feature-note\n')
    await g.add(['NOTES.md'])
    await g.commit('feat: notes')
    await g.checkout('main')
    writeFileSync(join(project.repoPath, 'NOTES.md'), 'main-note\n')
    await g.add(['NOTES.md'])
    await g.commit('chore: notes on main')

    const retry = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(retry).toEqual({
      ok: false,
      conflict: true,
      base: 'main',
      files: ['NOTES.md', 'README.md'],
    })
    const conflicts = listAfter(ctx, feature.id, 0).filter((e) => e.type === 'merge.conflict')
    expect(conflicts).toHaveLength(2)
    expect(conflicts[1]?.data).toMatchObject({ base: 'main', files: ['NOTES.md', 'README.md'] })
    // Order by insertion id, not wall-clock ts: the clock can step back between
    // two emits (seen in a sandbox gate run), so ts proves nothing about order.
    expect(conflicts[1]!.id).toBeGreaterThan(conflicts[0]!.id)
    // Two merge attempts, each ensuring the talk worktree and committing the
    // outcome doc — too much git for the 5s default under a parallel suite run.
  }, 20_000)

  it('clean merge still ships: phase → shipped, status → shipped (regression)', async () => {
    await createFeatureBranch(project, 'happy', 'main')
    await g.checkout('feature/happy')
    writeFileSync(join(project.repoPath, 'feature.txt'), 'hi\n')
    await g.add(['feature.txt'])
    await g.commit('feat: work')
    await g.checkout('main')
    const feature = seedFeature(ctx, project.id, { slug: 'happy' })

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(res.conflict).toBeUndefined()
    const row = getFeatureRow(ctx, feature.id)
    expect(row.status).toBe('shipped')
    // no conflict event on the happy path
    expect(listAfter(ctx, feature.id, 0).some((e) => e.type === 'merge.conflict')).toBe(false)
  })

  /**
   * Decision 3 — Merge is reachable from every state after creation. It dropped
   * its phase precondition entirely, so the only things that can stop it are
   * the git refusals: nothing about WHERE the feature sits denies the click.
   */
  it.each(['planning', 'building', 'review'] as const)(
    'ships from %s — Merge has no phase precondition',
    async (phase) => {
      const slug = `ship-from-${phase}`
      await createFeatureBranch(project, slug, 'main')
      await g.checkout(`feature/${slug}`)
      writeFileSync(join(project.repoPath, `${slug}.txt`), 'work\n')
      await g.add([`${slug}.txt`])
      await g.commit('feat: work')
      await g.checkout('main')
      const feature = seedFeature(ctx, project.id, { slug, phase })

      const res = await caller.feature.merge({ featureId: feature.id })
      await allCleanupsDone()

      expect(res.ok).toBe(true)
      const row = getFeatureRow(ctx, feature.id)
      expect(row.status).toBe('shipped')
    },
    15_000,
  )

  /**
   * The natural shipping path at Review: drive the feature, like what you see,
   * click Merge. The git service's active-drive refusal is absolute — it tests
   * that ANY drive is live, not whose — so the handler has to stop a drive of
   * THIS feature itself, or the most ordinary route to Shipped dead-ends on
   * "stop it first".
   */
  it('ships while THIS feature is being test-driven — the handler stops the drive first', async () => {
    await createFeatureBranch(project, 'driven', 'main')
    await g.checkout('feature/driven')
    writeFileSync(join(project.repoPath, 'driven.txt'), 'work\n')
    await g.add(['driven.txt'])
    await g.commit('feat: work')
    await g.checkout('main')
    const feature = seedFeature(ctx, project.id, { slug: 'driven' })
    const start = await testDrive(ctx, project, feature, 'start')
    expect(start.ok).toBe(true)
    expect(activeTestDriveFeatureId(project.id)).toBe(feature.id)
    // The drive start made the feature's scenario-data folder.
    expect(existsSync(scenarioDataDir(feature.id))).toBe(true)

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(activeTestDriveFeatureId(project.id)).toBeUndefined()
  }, 15_000)

  // each-feature-s-own-scenarios: the feature's scenario data leaves with it on
  // a landed merge, and stays while a conflict keeps it alive.
  it('a clean merge removes the feature’s scenario-data folder', async () => {
    await createFeatureBranch(project, 'data-ship', 'main')
    await g.checkout('feature/data-ship')
    writeFileSync(join(project.repoPath, 'data-ship.txt'), 'work\n')
    await g.add(['data-ship.txt'])
    await g.commit('feat: work')
    await g.checkout('main')
    const feature = seedFeature(ctx, project.id, { slug: 'data-ship' })
    const dataDir = scenarioDataDir(feature.id)
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'copy.sql'), 'select 1;\n')

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(existsSync(dataDir)).toBe(false)
  })

  it('a conflicted merge keeps the feature’s scenario-data folder', async () => {
    await makeConflict(project, g, 'data-clash')
    const feature = seedFeature(ctx, project.id, { slug: 'data-clash' })
    const dataDir = scenarioDataDir(feature.id)
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'copy.sql'), 'select 1;\n')

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(false)
    expect(existsSync(join(dataDir, 'copy.sql'))).toBe(true)
  })

  it('merge is denied while another feature is being test-driven (guard holds)', async () => {
    await createFeatureBranch(project, 'target', 'main')
    const target = seedFeature(ctx, project.id, { slug: 'target' })
    // A DIFFERENT feature holds an active drive — the merge handler only stops
    // THIS feature's drive, so the git-service guard must still deny the merge.
    const other = seedFeature(ctx, project.id, { slug: 'other' })
    await createFeatureBranch(project, 'other', 'main')
    const start = await testDrive(ctx, project, other, 'start')
    expect(start.ok).toBe(true)

    await expect(caller.feature.merge({ featureId: target.id })).rejects.toThrow(
      'Cannot merge while a test drive of feature/other is running — stop it first',
    )

    await testDrive(ctx, project, other, 'stop')
  })
})

/**
 * small-fixes-before-publish decision 18: a merge commits nothing into the
 * human's checkout, and refuses only on an uncommitted path it would touch —
 * naming it. Everything else is carried through.
 */
describe('mergeFeature — uncommitted files', () => {
  let ctx: AppCtx
  let project: Project
  let g: SimpleGit
  let feature: Feature

  beforeEach(async () => {
    __resetTestDriveState()
    ctx = await makeTestCtx()
    const repo = mkTmp('rc-md-')
    g = await initRepo(repo)
    mkdirSync(join(repo, 'docs'), { recursive: true })
    writeFileSync(join(repo, 'docs', 'notes.md'), 'notes\n')
    await g.add(['docs/notes.md'])
    await g.commit('docs: notes')
    project = seedProject(ctx, repo)
    await createFeatureBranch(project, 'work', 'main')
    await g.checkout('feature/work')
    writeFileSync(join(repo, 'app.ts'), 'export {}\n')
    writeFileSync(join(repo, 'README.md'), 'feature readme\n')
    await g.add(['app.ts', 'README.md'])
    await g.commit('feat: work')
    await g.checkout('main')
    feature = seedFeature(ctx, project.id, { slug: 'work' })
  })

  /** Every commit subject on main, sorted — commits made within one second log in any order. */
  const log = async () => (await g.raw(['log', '--format=%s', 'main'])).trim().split('\n').sort()

  it('goes ahead past dirty files the merge does not touch, and leaves them uncommitted', async () => {
    writeFileSync(join(project.repoPath, 'docs', 'notes.md'), 'edited by hand\n')
    writeFileSync(join(project.repoPath, 'scratch.txt'), 'scratch\n')

    const res = await mergeFeature(project, feature)

    expect(res).toEqual({ ok: true, target: 'main' })
    expect(await log()).toEqual(["Merge branch 'feature/work'", 'docs: notes', 'feat: work', 'initial commit'])
    const status = (await g.raw(['status', '--porcelain'])).trimEnd().split('\n').sort()
    expect(status).toEqual([' M docs/notes.md', '?? scratch.txt'])
  })

  it('carries untouched dirty files back when it had to switch branches to merge', async () => {
    await g.checkoutLocalBranch('elsewhere')
    writeFileSync(join(project.repoPath, 'scratch.txt'), 'scratch\n')

    expect(await mergeFeature(project, feature)).toEqual({ ok: true, target: 'main' })
    expect((await g.revparse(['--abbrev-ref', 'HEAD'])).trim()).toBe('elsewhere')
    expect((await g.raw(['status', '--porcelain'])).trim()).toBe('?? scratch.txt')
  })

  it('refuses on a dirty file the feature branch changes, naming it', async () => {
    writeFileSync(join(project.repoPath, 'README.md'), 'local edit\n')

    await expect(mergeFeature(project, feature)).rejects.toThrow(
      'Cannot merge — 1 uncommitted file(s) the merge would touch: README.md',
    )
    expect(await log()).toEqual(['docs: notes', 'initial commit'])
  })

  it('refuses on an untracked file the feature branch would create', async () => {
    writeFileSync(join(project.repoPath, 'app.ts'), 'mine\n')

    await expect(mergeFeature(project, feature)).rejects.toThrow(/would touch: app\.ts/)
  })

  it('refuses on any staged change, since the merge commit would record it', async () => {
    writeFileSync(join(project.repoPath, 'docs', 'notes.md'), 'staged\n')
    await g.add(['docs/notes.md'])

    await expect(mergeFeature(project, feature)).rejects.toThrow(/would touch: docs\/notes\.md/)
  })
})

/** What a ticket looks like by the time the feature reaches review. */
interface TicketOutcome {
  title: string
  status: 'done' | 'failed' | 'cancelled'
  digest?: string
  error?: string
}

describe('feature.merge — outcome.md promotion (the-work-record ticket 3)', () => {
  let ctx: AppCtx
  let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
  let project: Project
  let g: SimpleGit

  beforeEach(async () => {
    __resetTestDriveState()
    ctx = await makeTestCtx()
    caller = createCallerFactory(appRouter)(ctx)
    const repo = mkTmp('rc-outcome-')
    g = await initRepo(repo)
    project = seedProject(ctx, repo)
  })

  afterEach(() => {
    __resetTestDriveState()
  })

  /**
   * An old-shape feature (it has a spec.md, so it gets outcome.md at merge)
   * with a branch carrying one commit, sitting in review.
   */
  async function seedShippableFeature(slug: string): Promise<Feature> {
    await createFeatureBranch(project, slug, 'main')
    await g.checkout(`feature/${slug}`)
    writeFileSync(join(project.repoPath, `${slug}.txt`), 'work\n')
    const docs = join(project.repoPath, 'docs', 'features', slug)
    mkdirSync(docs, { recursive: true })
    writeFileSync(join(docs, 'spec.md'), '# Spec\n')
    await g.add([`${slug}.txt`, `docs/features/${slug}/spec.md`])
    await g.commit('feat: work')
    await g.checkout('main')
    return seedFeature(ctx, project.id, { slug, title: `The ${slug} feature` })
  }

  /** Store tickets and drive each to the terminal state the outcome doc reads. */
  function seedTickets(featureId: string, outcomes: TicketOutcome[]): void {
    const stored = storeTickets(
      ctx,
      featureId,
      outcomes.map((o) => ({
        title: o.title,
        goal: 'do the thing',
        context: 'somewhere',
        acceptanceCriteria: [],
        seams: [],
        blockedBy: [],
      })),
    )
    stored.forEach((ticket, i) => {
      const { status, digest, error } = outcomes[i]
      updateTicket(ctx, ticket.id, { status, digest, error })
    })
  }

  /** The committed doc at a git ref — rejects when the ref does not carry one. */
  function outcomeAt(ref: string, slug: string): Promise<string> {
    return g.raw(['show', `${ref}:docs/features/${slug}/outcome.md`])
  }

  it('commits the synthesized doc on the base after the merge commit', async () => {
    const feature = await seedShippableFeature('thick')
    seedTickets(feature.id, [
      { title: 'Harvest the digest', status: 'done', digest: '## What changed\n- Read DIGEST.md after the run.' },
      { title: 'Aggregate the run', status: 'failed', error: 'fatal: the sandbox died' },
    ])
    // No talk worktree on disk yet — the merge path has to create one to commit in.
    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    const doc = await outcomeAt('main', 'thick')
    expect(doc).toContain('# Outcome — The thick feature')
    expect(doc).toContain('### 1. Harvest the digest')
    expect(doc).toContain('Read DIGEST.md after the run.')
    expect(doc).toContain('- 1 failed: #2 Aggregate the run')
    await expect(outcomeAt('feature/thick', 'thick')).rejects.toThrow()
    const subjects = await g.raw(['log', '-2', '--pretty=%s', 'main'])
    expect(subjects.trim().split('\n')).toEqual([
      'runcastle: outcome for thick',
      "Merge branch 'feature/thick'",
    ])
  })

  it("commits only the outcome, leaving the human's other uncommitted docs alone", async () => {
    const feature = await seedShippableFeature('tidy')
    // The merge goes ahead past dirty files it does not touch (decision 18), so
    // the outcome commit must not sweep them onto the base with it.
    mkdirSync(join(project.repoPath, 'docs', 'features', 'other'), { recursive: true })
    writeFileSync(join(project.repoPath, 'docs', 'features', 'other', 'draft.md'), 'mine\n')

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(await outcomeAt('main', 'tidy')).toContain('# Outcome')
    const committed = await g.raw(['show', '--name-only', '--pretty=', 'main'])
    expect(committed.trim().split('\n')).toEqual(['docs/features/tidy/outcome.md'])
    expect((await g.raw(['status', '--porcelain'])).trimEnd()).toBe('?? docs/features/other/')
  })

  it('regenerates the doc around later work, and commits nothing when it is unchanged', async () => {
    const feature = await seedShippableFeature('laps')
    seedTickets(feature.id, [{ title: 'First work', status: 'done', digest: '## Work\n- First lap.' }])
    expect((await caller.feature.merge({ featureId: feature.id })).ok).toBe(true)
    await allCleanupsDone()

    // Merging again with nothing changed regenerates identical content, which
    // `commitDocs` swallows — no empty commit on the feature branch.
    const tip = (await g.revparse(['feature/laps'])).trim()
    expect((await caller.feature.merge({ featureId: feature.id })).ok).toBe(true)
    await allCleanupsDone()
    expect((await g.revparse(['feature/laps'])).trim()).toBe(tip)

    // Later work adds a ticket; the merge regenerates the doc around both.
    seedTickets(feature.id, [{ title: 'Later work', status: 'done', digest: '## Work\n- Second lap.' }])
    expect((await caller.feature.merge({ featureId: feature.id })).ok).toBe(true)
    await allCleanupsDone()

    const doc = await outcomeAt('main', 'laps')
    expect(doc).toContain('First lap.')
    expect(doc).toContain('Second lap.')
    // Outcome commits belong only to the base; regenerating never mutates the feature ref.
    expect((await g.revparse(['feature/laps'])).trim()).toBe(tip)
  })

  it('promotes the doc when the talk worktree is sitting on a detached HEAD', async () => {
    const feature = await seedShippableFeature('detached')
    seedTickets(feature.id, [{ title: 'Burned work', status: 'done', digest: '## Work\n- Did it.' }])
    // What a round leaves behind: the runner detaches the talk worktree to free
    // the branch, and its reattach on finalize is best-effort.
    const worktree = await ensureTalkWorktree(project, feature)
    expect(await detachWorktree(worktree)).toBe(true)

    expect((await caller.feature.merge({ featureId: feature.id })).ok).toBe(true)
    await allCleanupsDone()
    expect(await outcomeAt('main', 'detached')).toContain('Did it.')
  })

  it('keeps the conflict payload and writes no outcome on either branch', async () => {
    await makeConflict(project, g, 'clash')
    const feature = seedFeature(ctx, project.id, { slug: 'clash' })
    seedTickets(feature.id, [{ title: 'Clashing work', status: 'done', digest: '## Work\n- Did it.' }])

    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res).toEqual({ ok: false, conflict: true, base: 'main', files: ['README.md'] })
    await expect(outcomeAt('feature/clash', 'clash')).rejects.toThrow()
    await expect(outcomeAt('main', 'clash')).rejects.toThrow()
    expect((await g.raw(['status', '--porcelain'])).trim()).toBe('')
  })

  it('still ships when outcome promotion is best-effort', async () => {
    const feature = await seedShippableFeature('unwritable')
    seedTickets(feature.id, [{ title: 'Some work', status: 'done', digest: 'Did it.' }])
    const res = await caller.feature.merge({ featureId: feature.id })
    await allCleanupsDone()

    expect(res.ok).toBe(true)
    expect(await outcomeAt('main', 'unwritable')).toContain('Some work')
  })
})
