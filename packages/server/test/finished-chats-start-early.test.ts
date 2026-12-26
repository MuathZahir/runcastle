import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Feature, Project, SessionRow } from '@runcastle/core'
import { featureWorktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit, type SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { features, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow, markSessionEnded, markSessionLive } from '../src/launcher/sessions'
import { allCleanupsDone, resetBusyForTests, setBusy } from '../src/services/busy'
import { claimEpicBranch, EPIC_BRANCH_CUT, projectChatPlace } from '../src/services/epic-branch'
import { archiveEpics, completeEpics } from '../src/services/epic-close'
import { listByProject } from '../src/services/events'
import { sweepFeatureWorktrees } from '../src/services/feature-worktrees'
import { archiveFeature, createFeature } from '../src/services/features'
import { __resetTestDriveState } from '../src/services/git'
import { openProject } from '../src/services/projects'
import { writeEpicName } from '../src/threads/epic-name'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { acpLaunchInput } from '../src/threads/launch'
import { threadLifecycle } from '../src/threads/lifecycle'
import { readThreadEvents, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp } from './support/fake-acp-agent'

/**
 * Typing in a chat whose work is finished (docs/features/finished-chats-start-early-too),
 * against a real temp repo with the real launch placing the chat and a fake
 * agent: the folder comes back on no branch and nothing reopens; a message
 * reopens the epic and takes that folder and agent over; with none, both go.
 */

let ctx: AppCtx
let host: AgentHost
let fake: FakeAcp
let repoPath: string
let g: SimpleGit
let project: Project
let restoreDataDir: () => void

/** The host as the server runs it, but for the agent: every launch places its chat for real. */
function startHost(): void {
  fake = createFakeAcp()
  host = createAgentHost({
    ctx,
    transport: fake.transport,
    lifecycle: threadLifecycle(ctx),
    launch: async (c, row, early) => {
      await acpLaunchInput(c, row, early)
      return FAKE_LAUNCH()
    },
  })
  setAgentHostForTests(host)
}

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  __resetTestDriveState()
  resetBusyForTests()
  ctx = await makeTestCtx()
  ctx.config.model = 'claude-opus-5-5'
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
  startHost()
})

afterEach(async () => {
  vi.restoreAllMocks()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  clearRuntimeCtx()
  __resetTestDriveState()
  resetBusyForTests()
  restoreDataDir()
  rmTemp(repoPath)
})

const caller = () => createCallerFactory(appRouter)(ctx)
const row = (id: string) => getSessionRow(ctx, id) as SessionRow
const branches = async () => (await g.branchLocal()).all
const headOf = async (path: string) => (await simpleGit(path).revparse(['--abbrev-ref', 'HEAD'])).trim()
const cuts = () => listByProject(ctx, project.id).filter((e) => e.type === EPIC_BRANCH_CUT).length
const ready = (id: string) => caller().thread.ready({ threadId: id })
/** Until the early agent has its conversation open. */
const opened = (n = 1) =>
  vi.waitFor(() => expect(fake.processes.flatMap((p) => p.received).filter((r) => r.method === 'session/set_mode')).toHaveLength(n), 10_000)
const answered = (id: string) => vi.waitFor(() => expect(readThreadEvents(id).some((e) => e.type === 'turn_ended')).toBe(true), 10_000)
const promptedIn = (n: number) => fake.processes[n]!.received.filter((r) => r.method === 'session/prompt').length

/** An epic with a conversation, on its branch in its own folder, its agent stopped. */
async function epic(name: string): Promise<{ id: string; branch: string; folder: string }> {
  const { id } = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  writeEpicName(id, name)
  const branch = await claimEpicBranch(ctx, project, id)
  await projectChatPlace(ctx, project, row(id))
  markSessionLive(ctx, id, { ccSessionId: `cc-${id}` })
  markSessionEnded(ctx, id)
  return { id, branch, folder: row(id).worktreePath }
}

async function completed(name: string) {
  const e = await epic(name)
  expect(await completeEpics(ctx, [e.id])).toMatchObject({ ok: true })
  await allCleanupsDone()
  expect(existsSync(e.folder)).toBe(false)
  expect(await branches()).not.toContain(e.branch)
  return e
}

/** A feature on its branch in its folder, and the stopped conversation of its lead. */
async function featureChat(title: string): Promise<{ feature: Feature; lead: string; folder: string }> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: title })
  const folder = featureWorktreeDir(project.id, feature)
  return { feature, lead: stoppedChat(feature.id, 'chat', folder), folder }
}

function stoppedChat(featureId: string, kind: 'chat' | 'worker', folder: string): string {
  const { id } = createSessionRow(ctx, { featureId, kind, worktreePath: folder })
  markSessionLive(ctx, id, { ccSessionId: `cc-${id}` })
  markSessionEnded(ctx, id)
  return id
}

function settledWorker(feature: Feature, folder: string, branch: string | null): string {
  const id = stoppedChat(feature.id, 'worker', folder)
  const now = Date.now()
  ctx.db
    .insert(workers)
    .values({ id, featureId: feature.id, projectId: project.id, label: 'Header', purpose: 'p', kind: 'on-its-own', model: 'm', runtime: 'claude-code', startedBy: 'lead', status: 'landed', engine: 'host', featureBranch: feature.branch, folder, branch, createdAt: now, updatedAt: now })
    .run()
  return id
}

describe('a completed epic', () => {
  it('gets its folder and agent back as the human types, and stays completed with no branch', async () => {
    const e = await completed('Billing')
    const before = row(e.id)
    const events = listByProject(ctx, project.id).length
    const log = readThreadEvents(e.id)
    expect(await ready(e.id)).toEqual({ ok: true })
    await opened()
    expect(existsSync(join(e.folder, 'README.md'))).toBe(true)
    expect(await headOf(e.folder)).toBe('HEAD')
    expect(await branches()).toEqual(['main'])
    expect(row(e.id)).toEqual({ ...before, model: row(e.id).model })
    expect(row(e.id).closedAt).toBeDefined()
    expect(listByProject(ctx, project.id)).toHaveLength(events)
    expect(readThreadEvents(e.id)).toEqual(log)
  }, 20_000)

  it('reopens on the message, which that agent answers in that folder on the branch cut again', async () => {
    const e = await completed('Billing')
    const had = cuts()
    await ready(e.id)
    await opened()
    // Its base moved on while they typed: the branch is cut from where it is now.
    writeFileSync(join(repoPath, 'later.txt'), 'later\n')
    await g.add(['later.txt']).commit('later')
    await caller().thread.send({ threadId: e.id, text: 'One more thing' })
    await answered(e.id)
    expect(fake.processes).toHaveLength(1)
    expect(promptedIn(0)).toBe(1)
    expect(row(e.id)).toMatchObject({ epicBranch: e.branch, worktreePath: e.folder })
    expect(row(e.id).closedAt).toBeUndefined()
    expect(await headOf(e.folder)).toBe(e.branch)
    expect(existsSync(join(e.folder, 'later.txt'))).toBe(true)
    expect(cuts()).toBe(had + 1)
    // The folder is the epic's again: the agent stopping leaves it.
    await host.stop(e.id, 'idle')
    expect(existsSync(e.folder)).toBe(true)
  }, 20_000)

  it('takes a message sent while the folder is still being made', async () => {
    const e = await completed('Billing')
    await ready(e.id)
    await caller().thread.send({ threadId: e.id, text: 'Quick' })
    await answered(e.id)
    expect(fake.processes).toHaveLength(1)
    expect(await headOf(e.folder)).toBe(e.branch)
  }, 20_000)

  it('loses both again when nothing is sent, and typing brings them back', async () => {
    const e = await completed('Billing')
    await ready(e.id)
    await opened()
    await host.stop(e.id, 'idle')
    expect(fake.last().killed).toBe(true)
    expect(existsSync(e.folder)).toBe(false)
    expect(await branches()).toEqual(['main'])
    expect(await ready(e.id)).toEqual({ ok: true })
    await opened(2)
    expect(existsSync(e.folder)).toBe(true)
  }, 20_000)

  it('loses both when the agent dies, and the message still gets its own start', async () => {
    const e = await completed('Billing')
    await ready(e.id)
    await opened()
    fake.last().crash('out of memory')
    await vi.waitFor(() => expect(existsSync(e.folder)).toBe(false), 10_000)
    await caller().thread.send({ threadId: e.id, text: 'Hi' })
    await answered(e.id)
    expect(await headOf(e.folder)).toBe(e.branch)
  }, 20_000)

  it('keeps a folder somebody changed something in, or committed to', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const a = await completed('Billing')
    const b = await completed('Search')
    await ready(a.id)
    await ready(b.id)
    await opened(2)
    writeFileSync(join(a.folder, 'notes.txt'), 'mine\n')
    writeFileSync(join(b.folder, 'notes.txt'), 'mine\n')
    await simpleGit(b.folder).add(['notes.txt']).commit('mine')
    await Promise.all([host.stop(a.id, 'idle'), host.stop(b.id, 'idle')])
    expect(existsSync(join(a.folder, 'notes.txt'))).toBe(true)
    expect(existsSync(join(b.folder, 'notes.txt'))).toBe(true)
  }, 20_000)

  it('gives the message a start of its own when another epic took its name meanwhile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const e = await completed('Billing')
    await ready(e.id)
    await opened()
    const other = await epic('Billing')
    expect(other).toMatchObject({ branch: e.branch, folder: e.folder })
    await caller().thread.send({ threadId: e.id, text: 'Hi' })
    await answered(e.id)
    expect(row(e.id).epicBranch).toBe(`${e.branch}-2`)
    expect(await headOf(row(e.id).worktreePath)).toBe(`${e.branch}-2`)
    expect(promptedIn(0)).toBe(0)
    expect(readThreadEvents(e.id).some((x) => x.type === 'error')).toBe(false)
    // The other epic's folder is its own, whoever stood in it before.
    expect(await headOf(other.folder)).toBe(e.branch)
  }, 20_000)

  it('starts nothing while its folder is still being removed', async () => {
    const e = await completed('Billing')
    setBusy(ctx, { threadId: e.id }, { kind: 'cleaning', step: 'Removing its folder and branch…' })
    expect(await ready(e.id)).toEqual({ ok: false })
    setBusy(ctx, { threadId: e.id }, null)
    expect(await ready(e.id)).toEqual({ ok: true })
  }, 20_000)

  it('leaves a folder a dead server never released to the next boot, unless an epic works there', async () => {
    const e = await completed('Billing')
    await ready(e.id)
    await opened()
    // While its agent is up the sweep leaves it.
    await sweepFeatureWorktrees(ctx)
    expect(existsSync(e.folder)).toBe(true)
    await host.stop(e.id, 'idle')

    await g.raw(['worktree', 'add', '--detach', e.folder, 'main'])
    const open = await epic('Search')
    await simpleGit(open.folder).raw(['checkout', '--detach'])
    expect(await sweepFeatureWorktrees(ctx)).toMatchObject({ removed: 1, failed: 0 })
    expect(existsSync(e.folder)).toBe(false)
    expect(existsSync(open.folder)).toBe(true)
  }, 20_000)
})

describe('an archived epic', () => {
  it('keeps its folder and branch through typing, and comes back on the message', async () => {
    const e = await epic('Billing')
    archiveEpics(ctx, [e.id])
    expect(await ready(e.id)).toEqual({ ok: true })
    await opened()
    await host.stop(e.id, 'idle')
    expect(row(e.id).archivedAt).toBeDefined()
    expect(await headOf(e.folder)).toBe(e.branch)
    await ready(e.id)
    await opened(2)
    await caller().thread.send({ threadId: e.id, text: 'Hi' })
    await answered(e.id)
    expect(row(e.id).archivedAt).toBeUndefined()
    expect(fake.processes).toHaveLength(2)
  }, 20_000)
})

describe('a finished feature', () => {
  it('merged: its folder comes back on no branch, goes with no message, and takes its branch on one', async () => {
    const { feature, lead, folder } = await featureChat('Export CSV')
    await caller().feature.merge({ featureId: feature.id })
    await allCleanupsDone()
    expect(existsSync(folder)).toBe(false)

    expect(await ready(lead)).toEqual({ ok: true })
    await opened()
    expect(await headOf(folder)).toBe('HEAD')
    await host.stop(lead, 'idle')
    expect(existsSync(folder)).toBe(false)

    await ready(lead)
    await opened(2)
    await caller().thread.send({ threadId: lead, text: 'How does it work?' })
    await answered(lead)
    expect(fake.processes).toHaveLength(2)
    expect(await headOf(folder)).toBe(feature.branch)
  }, 30_000)

  it('archived: the archive takes away an agent typed up, and typing after brings it back', async () => {
    const { feature, lead, folder } = await featureChat('Export CSV')
    await ready(lead)
    await opened()
    await archiveFeature(ctx, feature.id)
    await allCleanupsDone()
    expect(fake.last().killed).toBe(true)
    expect(existsSync(folder)).toBe(false)
    expect(await ready(lead)).toEqual({ ok: true })
    await opened(2)
    expect(existsSync(folder)).toBe(true)
  }, 30_000)

  it('shares one folder between its lead and a finished worker, gone with the last of them', async () => {
    const { feature, lead, folder } = await featureChat('Export CSV')
    const worker = settledWorker(feature, folder, null)
    await simpleGit(repoPath).raw(['worktree', 'remove', '--force', folder])
    ctx.db.update(features).set({ status: 'shipped' }).where(eq(features.id, feature.id)).run()
    await ready(lead)
    await ready(worker)
    await opened(2)
    await host.stop(lead, 'idle')
    expect(existsSync(folder)).toBe(true)
    await host.stop(worker, 'idle')
    expect(existsSync(folder)).toBe(false)
  }, 30_000)

  it('starts nothing for a finished worker whose own folder and branch are gone', async () => {
    const { feature } = await featureChat('Export CSV')
    expect(await ready(settledWorker(feature, join(repoPath, 'gone'), 'runcastle/worker/gone'))).toEqual({ ok: false })
  }, 20_000)
})
