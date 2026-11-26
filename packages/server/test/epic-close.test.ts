import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { epicIsOpen, type Project, type SessionRow } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { features, sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { GateError, NotFoundError } from '../src/errors'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { activeProjectSession, createSessionRow, getSessionRow, markSessionLive, newestThread } from '../src/launcher/sessions'
import { toolOfferCloseEpic } from '../src/mcp/orchestrator-tools'
import { toolsForAudience } from '../src/mcp/server'
import {
  closeEpic,
  closeEpics,
  dismissCloseOffer,
  offerCloseEpic,
  reopenEpic,
  THREAD_CLOSE_OFFER_DISMISSED,
  THREAD_CLOSE_OFFERED,
  THREAD_CLOSED,
  THREAD_REOPENED,
} from '../src/services/epic-close'
import { deleteEpics, THREAD_DELETED } from '../src/services/epic-delete'
import { emit, listByProject } from '../src/services/events'
import { list as listFeatures, startDraft } from '../src/services/features'
import { __resetTestDriveState } from '../src/services/git'
import { openProject } from '../src/services/projects'
import { openEpics } from '../src/services/routing'
import { setWait, waitOf } from '../src/services/waits'
import { epicIsListed } from '../src/threads/epic-look'
import { writeEpicName } from '../src/threads/epic-name'
import { chatsToName } from '../src/threads/epic-naming-pass'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { listThreads } from '../src/threads/read'
import { appendThreadEvent, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * Closing, reopening and deleting epics (docs/features/close-and-delete-epics,
 * decisions 1, 2, 6-10): the services and the thread router, what blocks them,
 * the close offer, the paths that reopen by themselves, and the places that
 * pick or list epics skipping closed ones.
 */

let ctx: AppCtx
let host: AgentHost
let repoPath: string
let project: Project
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
  repoPath = tmpRepo()
  const g = simpleGit(repoPath)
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

/** A named epic with a log: the human's first words, and its orchestrator's name for it. */
function epic(name: string): SessionRow {
  const created = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  markSessionLive(ctx, created.id, { ccSessionId: `cc-${created.id}` })
  appendThreadEvent(created.id, { type: 'prompt', id: `p-${created.id}`, text: `work for ${name}`, source: 'human' })
  writeEpicName(created.id, name)
  return row(created.id)
}

/** Its agent mid-turn, as the thread list reads "working". */
function working(id: string): void {
  appendThreadEvent(id, { type: 'turn_started' })
  const real = host.isRunning.bind(host)
  vi.spyOn(host, 'isRunning').mockImplementation((t: string) => t === id || real(t))
}

describe('closing an epic', () => {
  it('closes through the router: closedAt on the list, the wait cleared, one event', async () => {
    const e = epic('Payments')
    setWait(ctx, e.id, 'Which provider?')
    await caller().thread.close({ threadIds: [e.id] })
    expect(entry(e.id)?.closedAt).toBeTypeOf('number')
    expect(waitOf(ctx, e.id)).toBeNull()
    expect(eventsOf(THREAD_CLOSED).map((ev) => (ev.data as { sessionId: string }).sessionId)).toEqual([e.id])
    // Closing it again says nothing.
    closeEpic(ctx, e.id)
    expect(eventsOf(THREAD_CLOSED)).toHaveLength(1)
  })

  it('is refused while one of its features is in progress', async () => {
    const e = epic('Payments')
    seedFeature(ctx, project.id, { slug: 'card', chatId: e.id, status: 'active' })
    seedFeature(ctx, project.id, { slug: 'idea', chatId: e.id, status: 'draft' })
    await expect(caller().thread.close({ threadIds: [e.id] })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Cannot close "Payments": 1 feature still in progress.',
    })
    expect(row(e.id).closedAt).toBeUndefined()
  })

  it('is refused while its own agent is working', () => {
    const e = epic('Payments')
    working(e.id)
    expect(() => closeEpic(ctx, e.id)).toThrow('Cannot close "Payments": Working — wait for it or stop it.')
  })

  it('refuses a chat that is no epic, and an unknown id', () => {
    const lead = createSessionRow(ctx, { featureId: seedFeature(ctx, project.id).id, kind: 'chat', worktreePath: repoPath })
    expect(() => closeEpic(ctx, lead.id)).toThrow(GateError)
    expect(() => closeEpic(ctx, 'sess_nope')).toThrow(NotFoundError)
  })

  it('closes several at once, or none when one is blocked', async () => {
    const a = epic('A')
    const b = epic('B')
    const c = epic('C')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: c.id, status: 'active' })
    expect(() => closeEpics(ctx, [a.id, b.id, c.id])).toThrow('Cannot close "C"')
    expect([a, b, c].map((e) => row(e.id).closedAt)).toEqual([undefined, undefined, undefined])
    await caller().thread.close({ threadIds: [a.id, b.id, a.id] })
    expect(row(a.id).closedAt).toBeTypeOf('number')
    expect(row(b.id).closedAt).toBeTypeOf('number')
    expect(eventsOf(THREAD_CLOSED)).toHaveLength(2)
  })

  it('reopens through the router, with one event; an open epic is left alone', async () => {
    const e = epic('Payments')
    closeEpic(ctx, e.id)
    await caller().thread.reopen({ threadId: e.id })
    expect(entry(e.id)?.closedAt).toBeUndefined()
    reopenEpic(ctx, e.id)
    expect(eventsOf(THREAD_REOPENED)).toHaveLength(1)
  })
})

describe('opening again by itself (decisions 1, 6)', () => {
  it('opens when the human writes in it', () => {
    const e = epic('Payments')
    closeEpic(ctx, e.id)
    threadLifecycle(ctx).humanPrompted?.(row(e.id))
    expect(row(e.id).closedAt).toBeUndefined()
    expect(eventsOf(THREAD_REOPENED)).toHaveLength(1)
  })

  it('opens when one of its drafts starts', async () => {
    const e = epic('Payments')
    const draft = seedFeature(ctx, project.id, { slug: 'parked', chatId: e.id, status: 'draft', baseBranch: null })
    closeEpic(ctx, e.id)
    await startDraft(ctx, draft.id)
    expect(row(e.id).closedAt).toBeUndefined()
  })
})

describe('deleting epics (decisions 2, 9)', () => {
  it('deletes drafts and never-shipped archived features, keeps shipped ones without the epic, and removes the chat', async () => {
    const e = epic('Payments')
    const draft = seedFeature(ctx, project.id, { slug: 'draft-one', chatId: e.id, status: 'draft', baseBranch: null })
    const dropped = seedFeature(ctx, project.id, { slug: 'dropped', chatId: e.id, status: 'archived' })
    const shipped = seedFeature(ctx, project.id, { slug: 'shipped', chatId: e.id, status: 'shipped' })
    const shippedThenArchived = seedFeature(ctx, project.id, { slug: 'old', chatId: e.id, status: 'archived' })
    emit(ctx, shippedThenArchived.id, { type: 'feature.shipped', message: 'shipped' })
    expect(existsSync(sessionDir(e.id))).toBe(true)

    const { deleted } = await caller().thread.delete({ threadIds: [e.id] })

    expect(deleted).toEqual([e.id])
    const left = ctx.db.select({ id: features.id, chatId: features.chatId }).from(features).all()
    expect(left.map((f) => f.id).sort()).toEqual([shipped.id, shippedThenArchived.id].sort())
    expect(left.every((f) => f.chatId === null)).toBe(true)
    expect(ctx.db.select().from(sessions).where(eq(sessions.id, e.id)).get()).toBeUndefined()
    expect(existsSync(sessionDir(e.id))).toBe(false)
    expect(eventsOf(THREAD_DELETED).map((ev) => ev.data)).toEqual([{ sessionId: e.id, name: 'Payments' }])
    expect(listFeatures(ctx, project.id).some((f) => f.id === draft.id || f.id === dropped.id)).toBe(false)
  })

  it('is refused, deleting nothing, while one of them is blocked', async () => {
    const a = epic('A')
    const b = epic('B')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: b.id, status: 'active' })
    seedFeature(ctx, project.id, { slug: 'idea', chatId: a.id, status: 'draft', baseBranch: null })
    await expect(caller().thread.delete({ threadIds: [a.id, b.id] })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Cannot delete "B": 1 feature still in progress.',
    })
    expect(row(a.id)).toBeDefined()
    expect(ctx.db.select().from(features).all()).toHaveLength(2)
  })

  it('needs at least one id', async () => {
    await expect(caller().thread.delete({ threadIds: [] })).rejects.toThrow('Too small')
    await expect(caller().thread.close({ threadIds: [] })).rejects.toThrow('Too small')
  })
})

describe('the close offer (decision 8)', () => {
  it('is a project-only tool', () => {
    expect(toolsForAudience('project')).toContain('offer_close_epic')
    expect(toolsForAudience('chat')).not.toContain('offer_close_epic')
    expect(toolsForAudience('worker')).not.toContain('offer_close_epic')
  })

  it('stands on the list until the human says "Not now", and stands again on a newer offer', async () => {
    const e = epic('Payments')
    // Its own agent calls it mid-turn: working does not refuse it.
    working(e.id)
    const { offeredAt } = toolOfferCloseEpic(ctx, row(e.id))
    expect(entry(e.id)?.closeOfferedAt).toBe(offeredAt)
    await caller().thread.dismissCloseOffer({ threadId: e.id })
    expect(entry(e.id)?.closeOfferedAt).toBeUndefined()
    await new Promise((r) => setTimeout(r, 2))
    offerCloseEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferedAt).toBeTypeOf('number')
    expect(eventsOf(THREAD_CLOSE_OFFERED)).toHaveLength(2)
    expect(eventsOf(THREAD_CLOSE_OFFER_DISMISSED)).toHaveLength(1)
  })

  it('goes when the epic closes, and does not come back on reopening', () => {
    const e = epic('Payments')
    offerCloseEpic(ctx, e.id)
    closeEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferedAt).toBeUndefined()
    reopenEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferedAt).toBeUndefined()
  })

  it('is refused while the epic is closed or one of its features is in progress', () => {
    const closed = epic('Closed')
    closeEpic(ctx, closed.id)
    expect(() => offerCloseEpic(ctx, closed.id)).toThrow('You cannot offer to close this epic: this epic is closed already.')
    const busy = epic('Busy')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: busy.id, status: 'active' })
    expect(() => offerCloseEpic(ctx, busy.id)).toThrow('You cannot offer to close this epic: 1 feature still in progress.')
  })
})

describe('closed epics are skipped wherever an epic is picked or listed', () => {
  it('newestThread and activeProjectSession pass over a closed epic', () => {
    const older = epic('Older')
    const newer = epic('Newer')
    expect(newestThread(ctx, { projectId: project.id }, 'project')?.id).toBe(newer.id)
    expect(activeProjectSession(ctx, project.id, 'project')?.id).toBe(newer.id)
    closeEpic(ctx, newer.id)
    expect(newestThread(ctx, { projectId: project.id }, 'project')?.id).toBe(older.id)
    expect(activeProjectSession(ctx, project.id, 'project')?.id).toBe(older.id)
  })

  it('a closed epic is not listed, and the naming pass leaves it', () => {
    const named = epic('Named')
    const unnamed = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(unnamed.id, { type: 'prompt', id: 'p-u', text: 'make a thing', source: 'human' })
    const now = Date.now()
    expect(epicIsListed(entry(named.id)!, [], now)).toBe(true)
    expect(chatsToName(ctx, now).map((c) => c.id)).toContain(unnamed.id)
    closeEpic(ctx, named.id)
    closeEpic(ctx, unnamed.id)
    expect(epicIsListed(entry(named.id)!, [], now)).toBe(false)
    expect(chatsToName(ctx, now).map((c) => c.id)).not.toContain(unnamed.id)
  })

  it("openEpics and core's epicIsOpen agree, and both leave a closed epic out", () => {
    const open = epic('Open')
    const closed = epic('Closed')
    const holder = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(holder.id, { type: 'prompt', id: 'p-h', text: 'hi', source: 'human' })
    seedFeature(ctx, project.id, { slug: 'held', chatId: holder.id, status: 'shipped' })
    const stray = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(stray.id, { type: 'prompt', id: 'p-s', text: 'hi', source: 'human' })
    closeEpic(ctx, closed.id)

    const threads = listThreads(ctx, { projectId: project.id })
    const feats = listFeatures(ctx, project.id)
    const core = threads.filter((t) => epicIsOpen(t, feats)).map((t) => t.id).sort()
    const server = openEpics(ctx, project.id).map((e) => e.chatId).sort()
    expect(server).toEqual(core)
    expect(server).toEqual([open.id, holder.id].sort())
  })
})
