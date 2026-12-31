import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { epicIsOpen, FEATURE_NEEDS_YOU, type Project, type SessionRow } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { features } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { GateError, NotFoundError } from '../src/errors'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { activeProjectSession, createSessionRow, getSessionRow, markSessionLive, newestThread } from '../src/launcher/sessions'
import { toolOfferCloseEpic } from '../src/mcp/orchestrator-tools'
import { toolsForAudience } from '../src/mcp/server'
import {
  archiveEpics,
  completeEpics,
  dismissCloseOffer,
  offerCloseEpic,
  reopenEpic,
  THREAD_ARCHIVED,
  THREAD_CLOSE_OFFER_DISMISSED,
  THREAD_CLOSE_OFFERED,
  THREAD_COMPLETED,
  THREAD_REOPENED,
  THREAD_UNARCHIVED,
} from '../src/services/epic-close'
import { listByProject } from '../src/services/events'
import { list as listFeatures, overview, startDraft } from '../src/services/features'
import { __resetTestDriveState } from '../src/services/git'
import { openProject } from '../src/services/projects'
import { openEpics } from '../src/services/new-work'
import { markSeen, setWait, waitOf } from '../src/services/waits'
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
 * Completing, reopening and archiving epics (docs/features/close-and-delete-epics,
 * decisions 1, 6-10; docs/features/an-epic-has-its-own-branch, decisions 8, 9):
 * the services and the thread router, what blocks them, the Complete offer, the
 * paths that bring an epic back by themselves, and the places that pick or list
 * epics skipping completed and archived ones. An epic here has no branch yet, so
 * Complete has nothing to merge; the merging half is in epic-branch.test.ts.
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

describe('completing an epic with nothing to merge', () => {
  it('completes through the router: closedAt on the list, the wait cleared, one event', async () => {
    const e = epic('Payments')
    setWait(ctx, e.id, 'Which provider?')
    expect(await caller().thread.complete({ threadIds: [e.id] })).toEqual({ ok: true, completed: [e.id] })
    expect(entry(e.id)?.closedAt).toBeTypeOf('number')
    expect(waitOf(ctx, e.id)).toBeNull()
    expect(eventsOf(THREAD_COMPLETED).map((ev) => (ev.data as { sessionId: string }).sessionId)).toEqual([e.id])
    // Closing it again says nothing.
    await completeEpics(ctx, [e.id])
    expect(eventsOf(THREAD_COMPLETED)).toHaveLength(1)
  })

  it('is refused while one of its features is in progress', async () => {
    const e = epic('Payments')
    seedFeature(ctx, project.id, { slug: 'card', chatId: e.id, status: 'active' })
    seedFeature(ctx, project.id, { slug: 'idea', chatId: e.id, status: 'draft' })
    await expect(caller().thread.complete({ threadIds: [e.id] })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Cannot complete "Payments": 1 feature still in progress.',
    })
    expect(row(e.id).closedAt).toBeUndefined()
  })

  it('is refused while its own agent is working', async () => {
    const e = epic('Payments')
    working(e.id)
    await expect(completeEpics(ctx, [e.id])).rejects.toThrow('Cannot complete "Payments": Working — wait for it or stop it.')
  })

  it('refuses a chat that is no epic, and an unknown id', async () => {
    const lead = createSessionRow(ctx, { featureId: seedFeature(ctx, project.id).id, kind: 'chat', worktreePath: repoPath })
    await expect(completeEpics(ctx, [lead.id])).rejects.toThrow(GateError)
    await expect(completeEpics(ctx, ['sess_nope'])).rejects.toThrow(NotFoundError)
    expect(() => archiveEpics(ctx, [lead.id])).toThrow(GateError)
  })

  it('completes several at once, or none when one is blocked', async () => {
    const a = epic('A')
    const b = epic('B')
    const c = epic('C')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: c.id, status: 'active' })
    await expect(completeEpics(ctx, [a.id, b.id, c.id])).rejects.toThrow('Cannot complete "C"')
    expect([a, b, c].map((e) => row(e.id).closedAt)).toEqual([undefined, undefined, undefined])
    await caller().thread.complete({ threadIds: [a.id, b.id, a.id] })
    expect(row(a.id).closedAt).toBeTypeOf('number')
    expect(row(b.id).closedAt).toBeTypeOf('number')
    expect(eventsOf(THREAD_COMPLETED)).toHaveLength(2)
  })

  it('reopens through the router, with one event; an open epic is left alone', async () => {
    const e = epic('Payments')
    await completeEpics(ctx, [e.id])
    await caller().thread.reopen({ threadId: e.id })
    expect(entry(e.id)?.closedAt).toBeUndefined()
    reopenEpic(ctx, e.id)
    expect(eventsOf(THREAD_REOPENED)).toHaveLength(1)
  })
})

describe('opening again by itself (decisions 1, 6)', () => {
  it('opens when the human writes in it', async () => {
    const e = epic('Payments')
    await completeEpics(ctx, [e.id])
    threadLifecycle(ctx).humanPrompted?.(row(e.id))
    expect(row(e.id).closedAt).toBeUndefined()
    expect(eventsOf(THREAD_REOPENED)).toHaveLength(1)
  })

  it('opens when one of its drafts starts', async () => {
    const e = epic('Payments')
    const draft = seedFeature(ctx, project.id, { slug: 'parked', chatId: e.id, status: 'draft', baseBranch: null })
    await completeEpics(ctx, [e.id])
    await startDraft(ctx, draft.id)
    expect(row(e.id).closedAt).toBeUndefined()
  })
})

describe('archiving epics (an-epic-has-its-own-branch decision 9)', () => {
  it('archives through the router: archivedAt on the list, everything else untouched, one event each', async () => {
    const a = epic('A')
    const b = epic('B')
    const draft = seedFeature(ctx, project.id, { slug: 'draft-one', chatId: a.id, status: 'draft', baseBranch: null })
    const shipped = seedFeature(ctx, project.id, { slug: 'shipped', chatId: a.id, status: 'shipped' })
    setWait(ctx, a.id, 'Which provider?')

    expect(await caller().thread.archive({ threadIds: [a.id, b.id, a.id] })).toEqual({ archived: [a.id, b.id] })

    expect(entry(a.id)?.archivedAt).toBeTypeOf('number')
    expect(entry(b.id)?.archivedAt).toBeTypeOf('number')
    expect(entry(a.id)?.closedAt).toBeUndefined()
    expect(waitOf(ctx, a.id)).toBeNull()
    // Its features, drafts and chat stay as they were.
    const left = ctx.db.select({ id: features.id, chatId: features.chatId }).from(features).all()
    expect(left.map((f) => f.id).sort()).toEqual([draft.id, shipped.id].sort())
    expect(left.every((f) => f.chatId === a.id)).toBe(true)
    expect(existsSync(sessionDir(a.id))).toBe(true)
    expect(eventsOf(THREAD_ARCHIVED).map((ev) => (ev.data as { sessionId: string }).sessionId)).toEqual([a.id, b.id])
    // Archiving it again says nothing.
    archiveEpics(ctx, [a.id])
    expect(eventsOf(THREAD_ARCHIVED)).toHaveLength(2)
  })

  it('is refused, archiving nothing, while one of them is blocked', async () => {
    const a = epic('A')
    const b = epic('B')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: b.id, status: 'active' })
    await expect(caller().thread.archive({ threadIds: [a.id, b.id] })).rejects.toMatchObject({
      code: 'PRECONDITION_FAILED',
      message: 'Cannot archive "B": 1 feature still in progress.',
    })
    expect(row(a.id).archivedAt).toBeUndefined()
  })

  it('unarchives through the router, with one event; one not archived is left alone', async () => {
    const a = epic('A')
    const b = epic('B')
    archiveEpics(ctx, [a.id])
    expect(await caller().thread.unarchive({ threadIds: [a.id, b.id] })).toEqual({ unarchived: [a.id] })
    expect(entry(a.id)?.archivedAt).toBeUndefined()
    expect(eventsOf(THREAD_UNARCHIVED)).toHaveLength(1)
  })

  it('unarchives when the human writes in it, or one of its drafts starts', async () => {
    const a = epic('A')
    archiveEpics(ctx, [a.id])
    threadLifecycle(ctx).humanPrompted?.(row(a.id))
    expect(row(a.id).archivedAt).toBeUndefined()
    const draft = seedFeature(ctx, project.id, { slug: 'parked', chatId: a.id, status: 'draft', baseBranch: null })
    archiveEpics(ctx, [a.id])
    await startDraft(ctx, draft.id)
    expect(row(a.id).archivedAt).toBeUndefined()
  })

  it('needs at least one id', async () => {
    await expect(caller().thread.archive({ threadIds: [] })).rejects.toThrow('Too small')
    await expect(caller().thread.unarchive({ threadIds: [] })).rejects.toThrow('Too small')
    await expect(caller().thread.complete({ threadIds: [] })).rejects.toThrow('Too small')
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

  it('says when the human opened the epic since the offer, and forgets it on a newer offer (a-green-dot-when-work-is-done decision 3)', async () => {
    const e = epic('Payments')
    offerCloseEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferSeen).toBeUndefined()
    await new Promise((r) => setTimeout(r, 2))
    markSeen(ctx, e.id)
    expect(entry(e.id)?.closeOfferSeen).toBe(true)
    await new Promise((r) => setTimeout(r, 2))
    offerCloseEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferSeen).toBeUndefined()
  })

  describe('on the project overview (a-finished-epic-shows-on-the-project-rail)', () => {
    const offers = () => overview(ctx, project.id).epicOffers
    const tick = () => new Promise((r) => setTimeout(r, 2))

    it('is listed until dismissed or completed, unseen until opened', async () => {
      const e = epic('Payments')
      expect(offers()).toEqual([])
      offerCloseEpic(ctx, e.id)
      expect(offers()).toEqual([{ threadId: e.id, title: 'Payments', unseen: true }])
      expect(overview(ctx, project.id).chatsNeedYou).toBe(0)
      await tick()
      markSeen(ctx, e.id)
      expect(offers()).toMatchObject([{ unseen: false }])
      await tick()
      dismissCloseOffer(ctx, e.id)
      expect(offers()).toEqual([])
      await tick()
      offerCloseEpic(ctx, e.id)
      expect(offers()).toMatchObject([{ unseen: true }])
      await completeEpics(ctx, [e.id])
      expect(offers()).toEqual([])
    })

    it('leaves the count to the epic’s own unseen question', async () => {
      const e = epic('Payments')
      offerCloseEpic(ctx, e.id)
      await tick()
      setWait(ctx, e.id, 'Which first?')
      expect(overview(ctx, project.id)).toMatchObject({ chatsNeedYou: 1, epicOffers: [{ unseen: false }] })
    })

    it('is not listed while a feature of the epic is in progress again', () => {
      const e = epic('Payments')
      offerCloseEpic(ctx, e.id)
      seedFeature(ctx, project.id, { slug: 'more', chatId: e.id, status: 'active' })
      expect(offers()).toEqual([])
    })

    it('hands the desktop ping the epic’s name', async () => {
      const e = epic('Payments')
      offerCloseEpic(ctx, e.id)
      const pings = await caller().events.needsYou({ afterId: 0 })
      expect(pings.map((p) => [p.feature, p.chatName])).toEqual([[null, 'Payments']])
    })

    it('comes back once the epic’s new feature is done', () => {
      const e = epic('Payments')
      offerCloseEpic(ctx, e.id)
      const more = seedFeature(ctx, project.id, { slug: 'more', chatId: e.id, status: 'active' })
      expect(offers()).toEqual([])
      ctx.db.update(features).set({ status: 'shipped' }).where(eq(features.id, more.id)).run()
      expect(offers()).toHaveLength(1)
    })

    it('pings once per offer, and again only after it was opened or set aside', async () => {
      const e = epic('Payments')
      offerCloseEpic(ctx, e.id)
      expect(eventsOf(FEATURE_NEEDS_YOU).map((ev) => ev.data)).toEqual([
        { why: 'Ready to complete', threadId: e.id, by: 'agent', featureId: null },
      ])
      await tick()
      offerCloseEpic(ctx, e.id)
      expect(eventsOf(FEATURE_NEEDS_YOU)).toHaveLength(1)
      await tick()
      markSeen(ctx, e.id)
      await tick()
      offerCloseEpic(ctx, e.id)
      expect(eventsOf(FEATURE_NEEDS_YOU)).toHaveLength(2)
      await tick()
      dismissCloseOffer(ctx, e.id)
      await tick()
      offerCloseEpic(ctx, e.id)
      expect(eventsOf(FEATURE_NEEDS_YOU)).toHaveLength(3)
    })
  })

  it('goes when the epic closes, and does not come back on reopening', async () => {
    const e = epic('Payments')
    offerCloseEpic(ctx, e.id)
    await completeEpics(ctx, [e.id])
    expect(entry(e.id)?.closeOfferedAt).toBeUndefined()
    reopenEpic(ctx, e.id)
    expect(entry(e.id)?.closeOfferedAt).toBeUndefined()
  })

  it('goes up with features parked, naming them as not built', () => {
    const e = epic('Payments')
    seedFeature(ctx, project.id, { slug: 'later', title: 'Later', chatId: e.id, status: 'draft' })
    seedFeature(ctx, project.id, { slug: 'done', chatId: e.id, status: 'shipped' })
    const res = toolOfferCloseEpic(ctx, row(e.id))
    expect(res.notBuilt).toEqual([{ slug: 'later', title: 'Later', upNext: false }])
    expect(res.note).toContain('NOT built')
    expect(entry(e.id)?.closeOfferedAt).toBe(res.offeredAt)
  })

  it('is refused while the epic is closed or one of its features is in progress', async () => {
    const closed = epic('Closed')
    await completeEpics(ctx, [closed.id])
    expect(() => offerCloseEpic(ctx, closed.id)).toThrow('You cannot offer to complete this epic: this epic is completed already.')
    const busy = epic('Busy')
    seedFeature(ctx, project.id, { slug: 'busy', chatId: busy.id, status: 'active' })
    expect(() => offerCloseEpic(ctx, busy.id)).toThrow('You cannot offer to complete this epic: 1 feature still in progress.')
  })
})

describe('closed epics are skipped wherever an epic is picked or listed', () => {
  it('newestThread and activeProjectSession pass over a closed epic', async () => {
    const older = epic('Older')
    const newer = epic('Newer')
    expect(newestThread(ctx, { projectId: project.id }, 'project')?.id).toBe(newer.id)
    expect(activeProjectSession(ctx, project.id, 'project')?.id).toBe(newer.id)
    await completeEpics(ctx, [newer.id])
    expect(newestThread(ctx, { projectId: project.id }, 'project')?.id).toBe(older.id)
    expect(activeProjectSession(ctx, project.id, 'project')?.id).toBe(older.id)
  })

  it('a closed epic is not listed, and the naming pass leaves it', async () => {
    const named = epic('Named')
    const unnamed = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(unnamed.id, { type: 'prompt', id: 'p-u', text: 'make a thing', source: 'human' })
    const now = Date.now()
    expect(epicIsListed(entry(named.id)!)).toBe(true)
    expect(chatsToName(ctx).map((c) => c.id)).toContain(unnamed.id)
    await completeEpics(ctx, [named.id])
    await completeEpics(ctx, [unnamed.id])
    expect(epicIsListed(entry(named.id)!)).toBe(false)
    expect(chatsToName(ctx).map((c) => c.id)).not.toContain(unnamed.id)
  })

  it("openEpics and core's epicIsOpen agree, and both leave a completed or archived epic out", async () => {
    const open = epic('Open')
    const closed = epic('Closed')
    const holder = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(holder.id, { type: 'prompt', id: 'p-h', text: 'hi', source: 'human' })
    seedFeature(ctx, project.id, { slug: 'held', chatId: holder.id, status: 'shipped' })
    const stray = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    appendThreadEvent(stray.id, { type: 'prompt', id: 'p-s', text: 'hi', source: 'human' })
    const archived = epic('Archived')
    await completeEpics(ctx, [closed.id])
    archiveEpics(ctx, [archived.id])

    const threads = listThreads(ctx, { projectId: project.id })
    const feats = listFeatures(ctx, project.id)
    const core = threads.filter((t) => epicIsOpen(t, feats)).map((t) => t.id).sort()
    const server = openEpics(ctx, project.id).map((e) => e.chatId).sort()
    expect(server).toEqual(core)
    expect(server).toEqual([open.id, holder.id].sort())
  })
})
