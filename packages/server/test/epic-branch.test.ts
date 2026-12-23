import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { allCleanupsDone } from '../src/services/busy'
import { join } from 'node:path'
import type { Project, SessionRow } from '@runcastle/core'
import { PROJECT_WORKTREE_SLUG, worktreeDir, featureWorktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit, type SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow, markSessionLive, setSessionTitle } from '../src/launcher/sessions'
import { encodeClaudeFolder } from '../src/move/paths'
import {
  claimEpicBranch,
  EPIC_BRANCH_CUT,
  EPIC_BRANCH_REMOVED,
  EPIC_MERGE_REFUSED,
  EPIC_MERGED_TO_MAIN,
  EPIC_TARGET_CHANGED,
  forgetOffMain,
  projectChatPlace,
} from '../src/services/epic-branch'
import { THREAD_COMPLETED } from '../src/services/epic-close'
import { LEGACY_PROJECT_BRANCH, upgradeProject } from '../src/services/epic-upgrade'
import { listByProject } from '../src/services/events'
import { createFeature } from '../src/services/features'
import { __resetTestDriveState, activeDriveInfo, epicFolder, epicTargetConflict, projectDrive } from '../src/services/git'
import { mergeFeatureFlow } from '../src/services/merge'
import { openProject } from '../src/services/projects'
import { requireProjectById } from '../src/services/repo'
import { writeEpicName } from '../src/threads/epic-name'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { listThreads } from '../src/threads/read'
import { appendThreadEvent, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * An epic's own branch (docs/features/an-epic-has-its-own-branch, decisions
 * 1-4, 8, 10, 12), against a real temp repo: the branch and folder, a feature
 * cut from it and merged into it in the epic's folder, "Merge to main" and its
 * refusals, Complete, what the thread list says is not on main, the epic
 * drive, and the one-off upgrade from the shared `runcastle/project` branch.
 */

let ctx: AppCtx
let host: AgentHost
let repoPath: string
let g: SimpleGit
let project: Project
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  __resetTestDriveState()
  forgetOffMain()
  ctx = await makeTestCtx()
  host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
  repoPath = tmpRepo()
  g = simpleGit(repoPath)
  await g.init(['-b', 'main'])
  await g.addConfig('user.email', 'test@runcastle.dev')
  await g.addConfig('user.name', 'Runcastle Test')
  await g.addConfig('core.autocrlf', 'false')
  writeFileSync(join(repoPath, 'README.md'), 'base\n')
  await g.add(['README.md'])
  await g.commit('initial commit')
  project = await openProject(ctx, repoPath)
  setRuntimeCtx(ctx)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  clearRuntimeCtx()
  __resetTestDriveState()
  restoreDataDir()
  rmTemp(repoPath)
})

const caller = () => createCallerFactory(appRouter)(ctx)
const row = (id: string) => getSessionRow(ctx, id) as SessionRow
const entry = (id: string) => listThreads(ctx, { projectId: project.id }).find((t) => t.id === id)
const eventsOf = (type: string) => listByProject(ctx, project.id).filter((e) => e.type === type)
const sha = async (ref: string) => (await g.revparse([ref])).trim()
const head = async (path = repoPath) => (await simpleGit(path).revparse(['--abbrev-ref', 'HEAD'])).trim()

/** A named epic with a log, its folder still the New chat's. */
function epic(name: string): SessionRow {
  const created = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  appendThreadEvent(created.id, { type: 'prompt', id: `p-${created.id}`, text: `work for ${name}`, source: 'human' })
  writeEpicName(created.id, name)
  return row(created.id)
}

/** The epic made an epic now, as its routing card does: its branch and its folder. */
async function epicWithFolder(name: string): Promise<{ e: SessionRow; branch: string; folder: string }> {
  const e = epic(name)
  const branch = await claimEpicBranch(ctx, project, e.id)
  await projectChatPlace(ctx, project, row(e.id))
  return { e: row(e.id), branch, folder: row(e.id).worktreePath }
}

/** Commit `body` to `file` in the checkout at `path`. */
async function commitIn(path: string, file: string, body: string, message = `add ${file}`): Promise<void> {
  mkdirSync(join(path, file, '..'), { recursive: true })
  writeFileSync(join(path, file), body)
  await simpleGit(path).add([file])
  await simpleGit(path).commit(message)
}

/** A feature of the epic, cut by the real create path, with one commit of work in its talk worktree. */
async function epicFeature(e: SessionRow, title: string, file: string): Promise<string> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: title, chat: { threadId: e.id } })
  await commitIn(featureWorktreeDir(project.id, feature), file, `${title}\n`)
  return feature.id
}

describe("an epic's branch and folder (decisions 1, 10)", () => {
  it('cuts epic/<slug> from main when the chat becomes an epic, unique, in a folder of its own', async () => {
    const a = await epicWithFolder('Billing export')
    const b = await epicWithFolder('Billing export')

    expect(a.branch).toBe('epic/billing-export')
    expect(b.branch).toBe('epic/billing-export-2')
    expect(row(a.e.id).epicBranch).toBe(a.branch)
    expect(a.folder).toBe(epicFolder(project.id, a.branch))
    expect(await head(a.folder)).toBe(a.branch)
    expect(await sha(a.branch)).toBe(await sha('main'))
    // The human's checkout never moves.
    expect(await head()).toBe('main')
    expect(eventsOf(EPIC_BRANCH_CUT).map((ev) => (ev.data as { branch: string }).branch)).toEqual([a.branch, b.branch])
    expect(entry(a.e.id)?.epicBranch).toBe(a.branch)
  })

  it('keeps its branch through a rename', async () => {
    const { e, branch } = await epicWithFolder('Payments')
    setSessionTitle(ctx, e.id, 'Card payments')
    appendThreadEvent(e.id, { type: 'title', title: 'Card payments', renamed: true })
    expect(await claimEpicBranch(ctx, project, e.id)).toBe(branch)
    const place = await projectChatPlace(ctx, project, row(e.id))
    expect(place.branch).toBe(branch)
  })

  it('cuts the branch at the next launch for an epic open at the upgrade, carrying its conversation to the new folder', async () => {
    const claude = join(tmpRepo(), 'claude')
    vi.stubEnv('CLAUDE_CONFIG_DIR', claude)
    const old = worktreeDir(project.id, PROJECT_WORKTREE_SLUG)
    const e = epic('Search')
    markSessionLive(ctx, e.id, { ccSessionId: 'cc-search' })
    ctx.db.update(sessions).set({ worktreePath: old }).where(eq(sessions.id, e.id)).run()
    const recorded = join(claude, 'projects', encodeClaudeFolder(old))
    mkdirSync(recorded, { recursive: true })
    writeFileSync(join(recorded, 'cc-search.jsonl'), '{"turn":1}\n')

    const place = await projectChatPlace(ctx, project, row(e.id))

    expect(place.branch).toBe('epic/search')
    expect(row(e.id).worktreePath).toBe(epicFolder(project.id, 'epic/search'))
    expect(readFileSync(join(claude, 'projects', encodeClaudeFolder(place.worktreePath), 'cc-search.jsonl'), 'utf8')).toBe('{"turn":1}\n')
    rmTemp(join(claude, '..'))
  })
})

describe("an epic's features (decisions 2, 11)", () => {
  it("cuts a feature from the epic's branch and merges it in the epic's folder, never touching the human's checkout", async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'the epic’s notes\n')
    // The human stands elsewhere, mid-edit on a file the merge also brings.
    await g.checkoutLocalBranch('elsewhere')
    writeFileSync(join(repoPath, 'README.md'), 'half-typed\n')

    const featureId = await epicFeature(e, 'Export CSV', 'export.txt')
    const res = await mergeFeatureFlow(ctx, featureId)
    await allCleanupsDone()

    expect(res).toMatchObject({ ok: true, base: branch })
    expect(await g.raw(['show', `${branch}:export.txt`])).toBe('Export CSV\n')
    expect(await g.raw(['show', `${branch}:NOTES.md`])).toBe('the epic’s notes\n')
    expect(await g.raw(['ls-tree', '--name-only', 'main'])).not.toContain('export.txt')
    // The outcome is recorded in the epic's folder, on its branch.
    expect((await simpleGit(folder).log({ maxCount: 1 })).latest?.message).toBe('runcastle: outcome for export-csv')
    expect(await head(folder)).toBe(branch)
    expect(await head()).toBe('elsewhere')
    expect(readFileSync(join(repoPath, 'README.md'), 'utf8')).toBe('half-typed\n')
  })

  it('counts what is not on main on the thread list: its merged features, and its own notes', async () => {
    const { e, folder } = await epicWithFolder('Billing')
    expect(entry(e.id)).toMatchObject({ featuresOffMain: 0, notesOffMain: false })

    await mergeFeatureFlow(ctx, await epicFeature(e, 'Export CSV', 'export.txt'))
    await allCleanupsDone()
    expect(entry(e.id)).toMatchObject({ featuresOffMain: 1, notesOffMain: false })

    await mergeFeatureFlow(ctx, await epicFeature(e, 'Import CSV', 'import.txt'))
    await allCleanupsDone()
    await commitIn(folder, 'NOTES.md', 'notes\n')
    expect(entry(e.id)).toMatchObject({ featuresOffMain: 2, notesOffMain: true })

    await caller().thread.mergeToMain({ threadId: e.id })
    expect(entry(e.id)).toMatchObject({ featuresOffMain: 0, notesOffMain: false })
    // Two merges and a merge to main: close to the default 5 s on a loaded machine.
  }, 20_000)

  it('leaves a lone feature on main', async () => {
    const feature = await createFeature(ctx, { projectId: project.id, title: 'Lone', oneLiner: 'l', baseBranch: 'main' })
    expect(feature.baseBranch).toBe('main')
  })
})

describe('"Merge to main" (decision 3)', () => {
  it("merges the epic's branch into main in the human's checkout, and puts it back on the branch it was on", async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    await g.checkoutLocalBranch('elsewhere')

    const res = await caller().thread.mergeToMain({ threadId: e.id })

    expect(res).toMatchObject({ ok: true, merged: true, target: 'main' })
    expect(await g.raw(['show', 'main:NOTES.md'])).toBe('notes\n')
    expect(await head()).toBe('elsewhere')
    // The epic stays open, on its branch.
    expect(row(e.id).closedAt).toBeUndefined()
    expect(await head(folder)).toBe(branch)
    expect(eventsOf(EPIC_MERGED_TO_MAIN).map((ev) => ev.data)).toEqual([
      expect.objectContaining({ sessionId: e.id, branch, target: 'main' }),
    ])
    // Nothing left: nothing merges.
    expect(await caller().thread.mergeToMain({ threadId: e.id })).toMatchObject({ ok: true, merged: false })
  })

  it('shows "Merging…" on its thread list row while it merges, so a reload still sees it (merge-answers-right-away decision 7)', async () => {
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')

    let settled = false
    const merging = caller()
      .thread.mergeToMain({ threadId: e.id })
      .finally(() => {
        settled = true
      })
    let seen = entry(e.id)?.busy
    while (!seen && !settled) {
      await new Promise((done) => setTimeout(done, 1))
      seen = entry(e.id)?.busy
    }
    expect(seen).toEqual({ kind: 'merging', step: 'Merging…' })
    await expect(caller().thread.mergeToMain({ threadId: e.id })).rejects.toThrow(/already merging/)

    expect(await merging).toMatchObject({ ok: true, merged: true })
    expect(entry(e.id)?.busy).toBeUndefined()
  })

  it('is refused, naming them, while uncommitted files it would touch are in the way', async () => {
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    writeFileSync(join(repoPath, 'NOTES.md'), 'the human’s own\n')
    const before = await sha('main')

    const res = await caller().thread.mergeToMain({ threadId: e.id })

    expect(res).toMatchObject({ ok: false, kind: 'dirty', files: ['NOTES.md'] })
    expect(await sha('main')).toBe(before)
    expect(readFileSync(join(repoPath, 'NOTES.md'), 'utf8')).toBe('the human’s own\n')
    expect(eventsOf(EPIC_MERGE_REFUSED)).toHaveLength(1)
  })

  it('aborts a conflict, says to ask the epic to bring main in, and puts the checkout back', async () => {
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'README.md', 'the epic\n')
    await commitIn(repoPath, 'README.md', 'main moved\n')
    await g.checkoutLocalBranch('elsewhere')
    const before = await sha('main')

    const res = await caller().thread.mergeToMain({ threadId: e.id })

    expect(res).toEqual({ ok: false, kind: 'conflict', target: 'main', files: ['README.md'], message: epicTargetConflict('main') })
    expect(epicTargetConflict('dev')).toBe('dev has moved and conflicts with this epic. Ask the epic to bring dev in.')
    expect(await sha('main')).toBe(before)
    expect(await head()).toBe('elsewhere')
    expect((await g.status()).conflicted).toEqual([])
  })

  it('is refused while a drive holds the slot', async () => {
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    expect((await projectDrive(ctx, project, 'start')).ok).toBe(true)

    await expect(caller().thread.mergeToMain({ threadId: e.id })).rejects.toThrow(/stop it first/)
    expect(await g.raw(['ls-tree', '--name-only', 'main'])).not.toContain('NOTES.md')

    await projectDrive(ctx, project, 'stop')
  })
})

describe("changing an epic's target (an-epic-names-its-real-target)", () => {
  /** A `dev` branch cut from main before main moved on by `ahead` commits; the epic is cut from main after. */
  async function devBehindMain(ahead: number): Promise<void> {
    await g.branch(['dev'])
    for (let i = 0; i < ahead; i++) await commitIn(repoPath, `main-${i}.txt`, `${i}\n`)
  }

  it('names its target and whether it is gone on the thread list', async () => {
    const { e } = await epicWithFolder('Billing')
    expect(entry(e.id)).toMatchObject({ baseBranch: 'main' })
    expect(entry(e.id)?.baseBranchGone).toBeUndefined()

    await g.branch(['dev'])
    await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })
    await g.deleteLocalBranch('dev', true)
    forgetOffMain()
    expect(entry(e.id)).toMatchObject({ baseBranch: 'dev', baseBranchGone: true, featuresOffMain: 0 })
  })

  it('counts the commits the old target gave the epic that the new one lacks', async () => {
    await devBehindMain(3)
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    await g.checkoutLocalBranch('release')
    await g.checkout('main')

    expect(await caller().thread.targetCarried({ threadId: e.id, branch: 'dev' })).toEqual({ from: 'main', carried: 3 })
    expect(await caller().thread.targetCarried({ threadId: e.id, branch: 'release' })).toEqual({ from: 'main', carried: 0 })
    // What main gained after the epic last took it does not come along.
    await commitIn(repoPath, 'later.txt', 'later\n')
    expect(await caller().thread.targetCarried({ threadId: e.id, branch: 'dev' })).toEqual({ from: 'main', carried: 3 })
    await expect(caller().thread.targetCarried({ threadId: e.id, branch: 'nope' })).rejects.toThrow(/nope does not exist/)
  })

  it('stores the new target, leaves the project alone, and wakes the epic to bring it in', async () => {
    await devBehindMain(1)
    const { e, branch } = await epicWithFolder('Billing')
    const before = requireProjectById(ctx, project.id).sessionBranch
    const prompt = vi.spyOn(host, 'prompt').mockResolvedValue({ promptId: 'p' } as Awaited<ReturnType<AgentHost['prompt']>>)

    expect(await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })).toEqual({ target: 'dev', changed: true })

    expect(row(e.id).epicBase).toBe('dev')
    expect(requireProjectById(ctx, project.id).sessionBranch).toBe(before)
    expect(eventsOf(EPIC_TARGET_CHANGED).map((ev) => ev.data)).toEqual([
      expect.objectContaining({ sessionId: e.id, branch, from: 'main', to: 'dev' }),
    ])
    expect(prompt).toHaveBeenCalledWith(
      e.id,
      { text: `[runcastle] This epic now merges into dev (it was main). Bring dev into ${branch} and settle any conflicts.` },
      { source: 'runcastle' },
    )
    // The bar and "Merge to" follow it.
    expect(entry(e.id)).toMatchObject({ baseBranch: 'dev' })
    // The same branch again changes nothing and wakes no one.
    expect(await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })).toEqual({ target: 'dev', changed: false })
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('merges into the new target', async () => {
    await devBehindMain(0)
    const { e, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    vi.spyOn(host, 'prompt').mockResolvedValue({ promptId: 'p' } as Awaited<ReturnType<AgentHost['prompt']>>)
    await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })

    expect(await caller().thread.mergeToMain({ threadId: e.id })).toMatchObject({ ok: true, merged: true, target: 'dev' })
    expect(await g.raw(['show', 'dev:NOTES.md'])).toBe('notes\n')
    expect(await g.raw(['ls-tree', '--name-only', 'main'])).not.toContain('NOTES.md')
  })

  it("refuses its own branch, a branch that does not exist, and a merge that is gone", async () => {
    const { e, branch } = await epicWithFolder('Billing')
    await expect(caller().thread.setTarget({ threadId: e.id, branch })).rejects.toThrow(/its own branch/)
    await expect(caller().thread.setTarget({ threadId: e.id, branch: 'nope' })).rejects.toThrow(/nope does not exist/)
    expect(row(e.id).epicBase).toBe('main')

    // A target that was deleted: merging is refused naming it, never sent elsewhere.
    await g.branch(['dev'])
    vi.spyOn(host, 'prompt').mockResolvedValue({ promptId: 'p' } as Awaited<ReturnType<AgentHost['prompt']>>)
    await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })
    await g.deleteLocalBranch('dev', true)
    await expect(caller().thread.mergeToMain({ threadId: e.id })).rejects.toThrow(/dev no longer exists/)
    expect(await caller().thread.targetCarried({ threadId: e.id, branch: 'main' })).toEqual({ from: 'dev', carried: null })
  })
})

describe('Complete (decision 8)', () => {
  it('merges what is left to main, closes the epic, and removes its branch and folder', async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await mergeFeatureFlow(ctx, await epicFeature(e, 'Export CSV', 'export.txt'))
    await allCleanupsDone()

    const res = await caller().thread.complete({ threadIds: [e.id] })
    await allCleanupsDone()

    expect(res).toEqual({ ok: true, completed: [e.id] })
    expect(await g.raw(['show', 'main:export.txt'])).toBe('Export CSV\n')
    expect(row(e.id).closedAt).toBeTypeOf('number')
    expect(row(e.id).epicBranch).toBeUndefined()
    expect((await g.branchLocal()).all).not.toContain(branch)
    expect(existsSync(folder)).toBe(false)
    expect(eventsOf(THREAD_COMPLETED)).toHaveLength(1)
    expect(eventsOf(EPIC_BRANCH_REMOVED)).toHaveLength(1)
    expect(entry(e.id)?.epicBranch).toBeUndefined()
    // Merges, a Complete and its cleanup: past the default 5 s when the whole suite runs at once.
  }, 20_000)

  it('only closes an epic whose branch is all on main already', async () => {
    const { e } = await epicWithFolder('Billing')
    expect(await caller().thread.complete({ threadIds: [e.id] })).toEqual({ ok: true, completed: [e.id] })
    await allCleanupsDone()
    expect(eventsOf(EPIC_MERGED_TO_MAIN)).toHaveLength(0)
    expect(row(e.id).closedAt).toBeTypeOf('number')
  })

  it('is refused, closing nothing, when its merge to main is refused', async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'README.md', 'the epic\n')
    await commitIn(repoPath, 'README.md', 'main moved\n')

    const res = await caller().thread.complete({ threadIds: [e.id] })
    await allCleanupsDone()

    expect(res).toMatchObject({ ok: false, kind: 'conflict', threadId: e.id, completed: [], message: epicTargetConflict('main') })
    expect(row(e.id).closedAt).toBeUndefined()
    expect((await g.branchLocal()).all).toContain(branch)
    expect(existsSync(folder)).toBe(true)
  })

  it("is refused while the epic's folder holds uncommitted files", async () => {
    const { e, folder } = await epicWithFolder('Billing')
    writeFileSync(join(folder, 'DRAFT.md'), 'unsaved\n')
    expect(await caller().thread.complete({ threadIds: [e.id] })).toMatchObject({ ok: false, kind: 'dirty', files: ['DRAFT.md'] })
    await allCleanupsDone()
    expect(row(e.id).closedAt).toBeUndefined()
  })
})

describe('the epic drive (decision 12)', () => {
  it("drives the epic's branch detached in the human's checkout, and puts it back on stop", async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await commitIn(folder, 'NOTES.md', 'notes\n')
    await g.checkoutLocalBranch('elsewhere')

    const start = await caller().project.testDrive({ projectId: project.id, action: 'start', threadId: e.id })

    expect(start).toMatchObject({ ok: true, branch })
    expect(await head()).toBe('HEAD')
    expect(await sha('HEAD')).toBe(await sha(branch))
    expect(activeDriveInfo(project.id)?.branch).toBe(branch)
    // The epic's folder keeps its branch.
    expect(await head(folder)).toBe(branch)

    await caller().project.testDrive({ projectId: project.id, action: 'stop' })
    expect(await head()).toBe('elsewhere')
  })

  it('drives the checkout as it is from anywhere else', async () => {
    const start = await caller().project.testDrive({ projectId: project.id, action: 'start' })
    expect(start).toMatchObject({ ok: true, branch: 'main' })
    await caller().project.testDrive({ projectId: project.id, action: 'stop' })
  })
})

describe('the upgrade from runcastle/project (decision 10)', () => {
  const oldFolder = () => worktreeDir(project.id, PROJECT_WORKTREE_SLUG)

  async function legacy(file: string, body: string): Promise<void> {
    mkdirSync(join(oldFolder(), '..'), { recursive: true })
    await g.raw(['worktree', 'add', '-b', LEGACY_PROJECT_BRANCH, oldFolder(), 'main'])
    await commitIn(oldFolder(), file, body)
  }

  it('lands what sits on the old branch on main one last time, then removes the branch and its folder', async () => {
    await legacy('CONTEXT.md', 'the charter\n')

    expect(await upgradeProject(ctx, requireProjectById(ctx, project.id))).toMatchObject({ outcome: 'landed', commits: 1 })

    expect(await g.raw(['show', 'main:CONTEXT.md'])).toBe('the charter\n')
    expect((await g.branchLocal()).all).not.toContain(LEGACY_PROJECT_BRANCH)
    expect(existsSync(oldFolder())).toBe(false)
    expect(eventsOf('project.landed')).toHaveLength(1)
    // Idempotent: nothing is there the second time.
    expect(await upgradeProject(ctx, requireProjectById(ctx, project.id))).toBeNull()
  })

  it('is safe when nothing is there, and removes a branch with nothing ahead', async () => {
    expect(await upgradeProject(ctx, project)).toBeNull()
    await g.branch([LEGACY_PROJECT_BRANCH])
    expect(await upgradeProject(ctx, project)).toMatchObject({ outcome: 'removed' })
    expect((await g.branchLocal()).all).not.toContain(LEGACY_PROJECT_BRANCH)
  })

  it('keeps the branch and its folder when the work conflicts with main, and says so', async () => {
    await legacy('README.md', 'the orchestrator\n')
    await commitIn(repoPath, 'README.md', 'the human\n')

    expect(await upgradeProject(ctx, project)).toMatchObject({ outcome: 'kept', reason: 'conflict' })
    expect((await g.branchLocal()).all).toContain(LEGACY_PROJECT_BRANCH)
    expect(existsSync(oldFolder())).toBe(true)
    expect(eventsOf('project.land_conflict')).toHaveLength(1)
  })

  it('keeps everything while the old folder holds uncommitted files', async () => {
    await legacy('CONTEXT.md', 'the charter\n')
    writeFileSync(join(oldFolder(), 'UNSAVED.md'), 'unsaved\n')
    expect(await upgradeProject(ctx, project)).toMatchObject({ outcome: 'kept', reason: 'dirty', files: ['UNSAVED.md'] })
    expect(existsSync(join(oldFolder(), 'UNSAVED.md'))).toBe(true)
  })
})
