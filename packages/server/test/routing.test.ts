import { writeFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { join } from 'node:path'
import { foldThread, type Project, type RoutePiece, type SessionRow, threadActivity } from '@runcastle/core'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { NEW_CHAT_WORKTREE_SLUG, worktreeDir } from '@runcastle/core/paths'
import { sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { GateError, InvalidInputError } from '../src/errors'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { buildMcpServer, toolCreateFeature, toolGetProjectContext, toolsForAudience } from '../src/mcp/server'
import { epicParked } from '../src/services/epic-siblings'
import { mayAct } from '../src/services/epic-acts'
import { deleteFeature, getFeatureFull, list, startDraft } from '../src/services/features'
import { addNote, getNote } from '../src/services/project-notes'
import { openProject } from '../src/services/projects'
import { emit } from '../src/services/events'
import * as git from '../src/services/git'
import { getFeatureRow, requireProjectById } from '../src/services/repo'
import { updateSettings } from '../src/services/settings'
import { mergeEpicToMain, projectChatPlace } from '../src/services/epic-branch'
import { ROUTING_SHOWN, ROUTING_STARTS, toolProposeRouting } from '../src/mcp/routing-tool'
import { startDone, startsDone } from '../src/services/new-work'
import { chooseNewWorkBranch } from '../src/services/new-work-branch'
import { autoRouteAtTurnEnd, routeCard, routeLanding, unmarkStrandedAutoCards } from '../src/services/routing'
import { launchLeadByLevel } from '../src/services/lead-start'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { ROUTING_NEED_WHY, listThreads, projectThreadEntry, threadNeed } from '../src/threads/read'
import { appendThreadEvent, readThreadEvents, type AgentHost } from '../src/threads/types'
import { writeEpicName } from '../src/threads/epic-name'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'
import { promptsOf } from './support/thread-launch'

/**
 * Routing (new-work-finds-its-own-home decisions 4-6, 11-13): a New chat's
 * routing card, `propose_routing`'s refusals, `thread.route` carrying each
 * kind of home out, where the human lands, hidden chats, notes triage through
 * the card, and a lead's parked draft joining its feature's epic.
 */

/**
 * The quick feature's lead launch, called through to the real one, tracked so a
 * test can wait for the launches Accept no longer waits for, and holdable so a
 * test can make one slow (clicks-respond-at-once decision 5).
 */
const leads = vi.hoisted(() => ({ pending: [] as Promise<unknown>[], hold: null as Promise<void> | null }))
vi.mock('../src/services/lead-start', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/lead-start')>()
  return {
    ...actual,
    launchLeadByLevel: vi.fn((...args: Parameters<typeof actual.launchLeadByLevel>) => {
      const hold = leads.hold
      const run = hold ? hold.then(() => actual.launchLeadByLevel(...args)) : actual.launchLeadByLevel(...args)
      leads.pending.push(run.catch(() => undefined))
      return run
    }),
  }
})
/** Wait for everything an accept left running after its answer: branches, folders and lead launches. */
const leadsLaunched = async () => {
  await startsDone()
  while (leads.pending.length) await Promise.all(leads.pending.splice(0))
}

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
  ctx.config.models = [{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }]
})

afterEach(async () => {
  leads.hold = null
  await leadsLaunched()
  vi.mocked(launchLeadByLevel).mockClear()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  git.__resetTestDriveState()
  restoreDataDir()
  rmTemp(repoPath)
})

/** A project chat with a log: the human's first words in it. */
function projectChat(words = 'Add CSV export, and fix the checkout button'): SessionRow {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  markSessionLive(ctx, row.id, { ccSessionId: `cc-${row.id}` })
  appendThreadEvent(row.id, { type: 'prompt', id: `p-${row.id}`, text: words, source: 'human' })
  return getSessionRow(ctx, row.id) as SessionRow
}

/** An open epic: a project chat its orchestrator named. */
function epicChat(name: string): SessionRow {
  const row = projectChat(`work for ${name}`)
  writeEpicName(row.id, name)
  return row
}

function piece(id: string, home: RoutePiece['home'], extra: Partial<RoutePiece> = {}): RoutePiece {
  return {
    id,
    title: `Piece ${id}`,
    why: 'it fits',
    words: `the human's words for ${id}`,
    brief: `# Piece ${id}\n\nWhat it does.`,
    oneLiner: `one line for ${id}`,
    epicName: `Epic ${id.toUpperCase()}`,
    home,
    ...extra,
  }
}

/** The open card's id, as the web reads it from the view. */
const cardOf = (chatId: string) => foldThread(readThreadEvents(chatId)).routing
const routingIdOf = (chatId: string) => cardOf(chatId)?.routingId as string
const listedIds = () => listThreads(ctx, { projectId: project.id }).map((t) => t.id)

describe('propose_routing', () => {
  it('is offered to project chats only', () => {
    expect(toolsForAudience('project')).toContain('propose_routing')
    expect(toolsForAudience('chat')).not.toContain('propose_routing')
    expect(toolsForAudience('worker')).not.toContain('propose_routing')
  })

  it('docks the card on the chat, a newer one replacing it, and says it is shown', () => {
    const chat = projectChat()
    expect(toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })).toBe(ROUTING_SHOWN)
    const first = routingIdOf(chat.id)
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }), piece('p2', { kind: 'quick' })] })
    const card = cardOf(chat.id)
    expect(card?.routingId).not.toBe(first)
    expect(card?.pieces.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(card?.notes).toBe(false)
  })

  it('refuses once the chat is a named epic', () => {
    const chat = epicChat('Payments')
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })).toThrow(GateError)
    expect(cardOf(chat.id)).toBeUndefined()
  })

  it('refuses a home that is no open epic of this project, naming the open ones', () => {
    const chat = projectChat()
    const open = epicChat('Payments')
    const unnamed = projectChat('just chatting')
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: unnamed.id })] })).toThrow(
      new RegExp(`not an open epic.*${open.id}`),
    )
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: chat.id })] })).toThrow(InvalidInputError)
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: open.id })] })).not.toThrow()
  })

  it("refuses a quick piece's model with no note", () => {
    const chat = projectChat()
    expect(() =>
      toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }, { model: 'claude-opus-5', effort: 'high' })] }),
    ).toThrow(/"claude-opus-5" has no note/)
    expect(() =>
      toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }, { model: 'claude-sonnet-5', effort: 'high' })] }),
    ).not.toThrow()
  })

  it('refuses shared piece ids, a notes card piece with no note, and a note already handled', () => {
    const chat = projectChat()
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }), piece('p1', { kind: 'new' })] })).toThrow(
      /share an id/,
    )
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })], notes: true })).toThrow(/routes no note/)
    const note = addNote(ctx, project.id, 'the button is grey')
    expect(() =>
      toolProposeRouting(ctx, chat, {
        pieces: [piece('p1', { kind: 'quick' }, { noteIds: [note.id] }), piece('p2', { kind: 'dismiss' }, { noteIds: [note.id] })],
        notes: true,
      }),
    ).toThrow(/named twice/)
  })
})

describe('an open routing card waits on the human', () => {
  it('reads as waiting in the list, as a need, and as a reply to the human', () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })
    const entry = listThreads(ctx, { projectId: project.id }).find((t) => t.id === chat.id)
    expect(entry?.state).toBe('waiting')
    expect(threadNeed(ctx, chat)).toMatchObject({ why: ROUTING_NEED_WHY, threadId: chat.id })
    expect(threadActivity(readThreadEvents(chat.id), true, Date.now())).toBe('replied')
  })
})

/** Accept the chat's open card as proposed. */
const accept = (chat: SessionRow, branch?: string) =>
  routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {}, ...(branch ? { branch } : {}) }, { spawn: false })
const listed = (featureId: string) => list(ctx, project.id).find((f) => f.id === featureId)

/** Hold every feature branch cut until released. */
function holdCuts(): { release: () => void } {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const real = git.cutFeatureBranch
  vi.spyOn(git, 'cutFeatureBranch').mockImplementation((...args) => held.then(() => real(...args)))
  return { release }
}

describe('thread.route', () => {
  it('refuses a card that is not the open one', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })
    const old = routingIdOf(chat.id)
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })
    await expect(routeCard(ctx, { threadId: chat.id, routingId: old, homes: {} }, { spawn: false })).rejects.toThrow(/no longer open/)
  })

  it('refuses a second accept of a card while the first is still routing, so nothing goes twice', async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })
    const input = { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }

    const first = routeCard(ctx, input, { spawn: false })
    await expect(routeCard(ctx, input, { spawn: false })).rejects.toThrow(/already being accepted/)
    await first
    expect(promptsOf(epic.id).filter((p) => p.text === "the human's words for p1")).toHaveLength(1)
  })

  it('refuses the second of two accepts of new work, which reads the branches first', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })
    const input = { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }

    const first = routeCard(ctx, input, { spawn: false })
    await expect(routeCard(ctx, input, { spawn: false })).rejects.toThrow(/already being accepted/)
    await first
    expect(list(ctx, project.id)).toHaveLength(1)
  })

  it("epic: sends the human's words to that epic as their message, lands there, and throws the New chat away", async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })

    const out = await routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }, { spawn: false })

    expect(out.landing).toEqual({ kind: 'chat', chatId: epic.id })
    expect(out.routed).toEqual([{ pieceId: 'p1', title: 'Piece p1', home: { kind: 'epic', chatId: epic.id }, chatId: epic.id }])
    expect(promptsOf(epic.id).at(-1)).toMatchObject({ text: "the human's words for p1", source: 'human' })
    expect(readThreadEvents(chat.id).at(-1)).toMatchObject({ type: 'routing_done', routed: out.routed })
    expect(cardOf(chat.id)).toBeUndefined()
    expect(getSessionRow(ctx, chat.id)?.hidden).toBe(true)
    expect(listedIds()).not.toContain(chat.id)
    expect(listedIds()).toContain(epic.id)
  })

  it('quick: creates the feature with no epic, starts it, records where it started, keeps the New chat hidden', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'quick' }, { title: 'Export CSV', model: 'claude-sonnet-5', effort: 'medium' })],
    })

    const out = await routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }, { spawn: false })

    const featureId = out.routed[0]?.featureId as string
    expect(out.landing).toEqual({ kind: 'feature', featureId })
    await leadsLaunched()
    const feature = getFeatureRow(ctx, featureId)
    expect(feature).toMatchObject({
      title: 'Export CSV',
      oneLiner: 'one line for p1',
      status: 'active',
      chatId: null,
      startedInThreadId: chat.id,
      model: 'claude-sonnet-5',
      effort: 'medium',
    })
    expect(getFeatureFull(ctx, featureId).feature.startedInThreadId).toBe(chat.id)
    expect(getFeatureFull(ctx, featureId).sessions.some((s) => s.kind === 'chat')).toBe(true)
    expect(getSessionRow(ctx, chat.id)?.hidden).toBe(true)
    expect(listedIds()).not.toContain(chat.id)
    // Still opens by id, under its own name, from "Where this started" or its address.
    expect(projectThreadEntry(ctx, project.id, chat.id)).toMatchObject({ id: chat.id, role: 'project', hidden: true })
    expect(projectThreadEntry(ctx, 'proj_other', chat.id)).toBeNull()
  })

  it('quick: answers Accept once the feature is saved, before any git work, reading as starting until its lead is up', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }, { title: 'Export CSV' })] })
    const cut = holdCuts()

    const out = await accept(chat)

    const featureId = out.routed[0]?.featureId as string
    expect(out.landing).toEqual({ kind: 'feature', featureId })
    expect(getFeatureRow(ctx, featureId)).toMatchObject({ status: 'draft', brief: '# Piece p1\n\nWhat it does.', startedInThreadId: chat.id })
    expect(getFeatureFull(ctx, featureId)).toMatchObject({ busy: { kind: 'starting' }, startFailed: null })
    expect(listed(featureId)).toMatchObject({ starting: true, startFailed: null })
    // Pressing Start meanwhile starts nothing twice.
    await expect(startDraft(ctx, featureId)).rejects.toThrow(/already starting/)
    await expect(deleteFeature(ctx, featureId)).rejects.toThrow(/already starting/)
    // A message sent meanwhile waits for the start, which `startDone` tells it.
    let done = false
    const waited = startDone(featureId).then(() => (done = true))
    await Promise.resolve()
    expect(done).toBe(false)

    cut.release()
    await leadsLaunched()
    await waited
    const full = getFeatureFull(ctx, featureId)
    expect(full).toMatchObject({ feature: { status: 'active', baseBranch: 'main' }, busy: null, startFailed: null })
    expect(full.sessions.some((s) => s.kind === 'chat')).toBe(true)
    expect(launchLeadByLevel).toHaveBeenCalledTimes(1)
  })

  it('quick: a branch that cannot be made leaves a backlog feature that says why, and Start works later', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'quick' }, { title: 'Export CSV' }), piece('p2', { kind: 'quick' }, { title: 'Fix button' })],
    })
    vi.spyOn(git, 'cutFeatureBranch').mockRejectedValueOnce(new Error("fatal: cannot lock ref 'refs/heads/feature/export-csv'"))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const out = await accept(chat)
    await leadsLaunched()
    logged.mockRestore()

    const [failed, other] = out.routed.map((r) => r.featureId as string) as [string, string]
    const reason = "cannot lock ref 'refs/heads/feature/export-csv'"
    expect(getFeatureFull(ctx, failed)).toMatchObject({
      feature: { status: 'draft', brief: '# Piece p1\n\nWhat it does.' },
      busy: null,
      startFailed: reason,
    })
    expect(listed(failed)).toMatchObject({ starting: false, startFailed: reason })
    // The card's other piece started all the same, and the card is not back.
    expect(getFeatureRow(ctx, other).status).toBe('active')
    expect(cardOf(chat.id)).toBeUndefined()

    // A retry refused for another reason says the new one.
    vi.spyOn(git, 'cutFeatureBranch').mockRejectedValueOnce(new Error('fatal: no space left on device\nfatal: ref updates aborted'))
    await expect(startDraft(ctx, failed)).rejects.toThrow("couldn't start: no space left on device")
    expect(getFeatureFull(ctx, failed)).toMatchObject({ feature: { status: 'draft' }, startFailed: 'no space left on device' })

    await startDraft(ctx, failed)
    expect(getFeatureFull(ctx, failed)).toMatchObject({ feature: { status: 'active' }, startFailed: null })
  })

  it('quick: a lead that does not launch after the branch is made is said on the feature', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }, { title: 'Export CSV' })] })
    leads.hold = Promise.reject(new Error('no runtime'))
    leads.hold.catch(() => undefined)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const out = await accept(chat)
    await leadsLaunched()

    expect(getFeatureFull(ctx, out.routed[0]?.featureId as string)).toMatchObject({
      feature: { status: 'active' },
      busy: null,
      startFailed: 'no runtime',
    })
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/did not start/), expect.any(Error))
    logged.mockRestore()
  })

  it('a start that a stopped runcastle cut off says so on the backlog feature', () => {
    const feature = seedFeature(ctx, project.id, { status: 'draft' })
    emit(ctx, feature.id, { type: 'feature.starting', message: 'making its branch and folder' })
    expect(getFeatureFull(ctx, feature.id).startFailed).toBe('runcastle stopped before it was ready')
  })

  it('new, alone: this chat becomes the epic, carries on, and lands on itself', async () => {
    const chat = projectChat()
    // A New chat sits in the shared New chat folder until it becomes an epic.
    ctx.db.update(sessions).set({ worktreePath: worktreeDir(project.id, NEW_CHAT_WORKTREE_SLUG) }).where(eq(sessions.id, chat.id)).run()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' })] })

    const out = await routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }, { spawn: false })

    expect(out.landing).toEqual({ kind: 'chat', chatId: chat.id })
    const events = readThreadEvents(chat.id)
    expect(events.find((e) => e.type === 'title')).toMatchObject({ title: 'Data Export', by: 'orchestrator' })
    expect(events.find((e) => e.type === 'routing_done')).toMatchObject({ becameEpic: true })
    expect(promptsOf(chat.id).at(-1)).toMatchObject({ source: 'runcastle' })
    expect(promptsOf(chat.id).at(-1)?.text).toContain('this chat is now the epic "Data Export"')
    expect(getSessionRow(ctx, chat.id)?.hidden).toBeFalsy()
    expect(listThreads(ctx, { projectId: project.id }).find((t) => t.id === chat.id)).toMatchObject({ title: 'Data Export', epicNamed: true })
    // Its own branch, cut from main, and a folder on it for its agent (an-epic-has-its-own-branch decision 1).
    await startsDone()
    await projectChatPlace(ctx, project, getSessionRow(ctx, chat.id) as SessionRow)
    expect(getSessionRow(ctx, chat.id)).toMatchObject({ epicBranch: 'epic/data-export', worktreePath: git.epicFolder(project.id, 'epic/data-export') })
    // Now an epic, it routes nothing more.
    expect(() => toolProposeRouting(ctx, chat, { pieces: [piece('p2', { kind: 'quick' })] })).toThrow(GateError)
  })

  it("new, beside other work: a new epic chat named and seeded with the piece's words; several places land on New", async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' }), piece('p2', { kind: 'epic', chatId: epic.id })],
    })

    const out = await routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }, { spawn: false })

    expect(out.landing).toEqual({ kind: 'new' })
    const made = out.routed[0]?.chatId as string
    expect(made).not.toBe(chat.id)
    expect(listThreads(ctx, { projectId: project.id }).find((t) => t.id === made)).toMatchObject({ title: 'Data Export', epicNamed: true })
    const prompts = promptsOf(made)
    expect(prompts.at(-2)).toMatchObject({ source: 'runcastle' })
    expect(prompts.at(-2)?.text).toContain('This chat is the epic "Data Export"')
    expect(prompts.at(-1)).toMatchObject({ text: "the human's words for p1", source: 'human' })
    await startsDone()
    expect(getSessionRow(ctx, made)?.epicBranch).toBe('epic/data-export')
    expect(getSessionRow(ctx, chat.id)?.hidden).toBe(true)
    expect(getSessionRow(ctx, chat.id)?.epicBranch).toBeUndefined()
  })

  it('a piece that fails reopens the card with only what did not go, so routing again sends nothing twice', async () => {
    const payments = epicChat('Payments')
    const search = epicChat('Search')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'epic', chatId: payments.id }), piece('p2', { kind: 'epic', chatId: search.id })],
    })
    const first = routingIdOf(chat.id)
    const real = host.prompt.bind(host)
    const spy = vi.spyOn(host, 'prompt').mockImplementation((id, ...rest) => (id === search.id ? Promise.reject(new Error('boom')) : real(id, ...rest)))

    await expect(routeCard(ctx, { threadId: chat.id, routingId: first, homes: {} }, { spawn: false })).rejects.toThrow('boom')
    spy.mockRestore()

    const reopened = cardOf(chat.id)
    expect(reopened?.routingId).not.toBe(first)
    expect(reopened?.pieces.map((p) => p.id)).toEqual(['p2'])
    expect(readThreadEvents(chat.id).some((e) => e.type === 'routing_done' && e.routingId === first)).toBe(true)
    expect(getSessionRow(ctx, chat.id)?.hidden).toBeFalsy()

    const out = await routeCard(ctx, { threadId: chat.id, routingId: reopened?.routingId as string, homes: {} }, { spawn: false })
    expect(out.landing).toEqual({ kind: 'chat', chatId: search.id })
    expect(promptsOf(payments.id).filter((p) => p.text === "the human's words for p1")).toHaveLength(1)
  })

  it("takes the human's picks over the proposal, and refuses a pick of no open epic", async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })
    const routingId = routingIdOf(chat.id)
    await expect(
      routeCard(ctx, { threadId: chat.id, routingId, homes: { p1: { kind: 'epic', chatId: 'sess_nowhere' } } }, { spawn: false }),
    ).rejects.toThrow(InvalidInputError)
    await expect(routeCard(ctx, { threadId: chat.id, routingId, homes: { p9: { kind: 'quick' } } }, { spawn: false })).rejects.toThrow(
      /no piece p9/,
    )

    const out = await routeCard(ctx, { threadId: chat.id, routingId, homes: { p1: { kind: 'epic', chatId: epic.id } } }, { spawn: false })
    expect(out.landing).toEqual({ kind: 'chat', chatId: epic.id })
    expect(promptsOf(epic.id).at(-1)).toMatchObject({ text: "the human's words for p1", source: 'human' })
  })
})

describe('the branch new work starts from (you-choose-the-branch-when-work-starts)', () => {
  const stored = () => requireProjectById(ctx, project.id).sessionBranch

  it('one candidate: starts from it with no pick, and accepting remembers it', async () => {
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' })] })
    expect(stored()).toBeUndefined()

    await accept(chat)
    await startsDone()

    expect(getSessionRow(ctx, chat.id)).toMatchObject({ epicBranch: 'epic/data-export', epicBase: 'main' })
    expect(stored()).toBe('main')
  })

  it('the checkout on another branch: refused until the human picks, then cut from the pick, which the project remembers', async () => {
    const g = simpleGit(repoPath)
    await g.checkoutLocalBranch('dev')
    writeFileSync(join(repoPath, 'DEV.md'), 'dev only\n')
    await g.add(['DEV.md'])
    await g.commit('dev only')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' }), piece('p2', { kind: 'quick' }, { title: 'Fix button' })],
    })

    await expect(accept(chat)).rejects.toThrow(/Pick the branch/)
    expect(cardOf(chat.id)?.routingId).toBe(routingIdOf(chat.id))
    expect(stored()).toBeUndefined()
    await expect(accept(chat, 'nope')).rejects.toThrow(InvalidInputError)

    const out = await accept(chat, 'dev')
    await startsDone()

    const epicId = out.routed.find((r) => r.pieceId === 'p1')?.chatId as string
    const epic = getSessionRow(ctx, epicId)
    expect(epic).toMatchObject({ epicBranch: 'epic/data-export', epicBase: 'dev' })
    expect(await g.revparse(['epic/data-export'])).toBe(await g.revparse(['dev']))
    expect(getFeatureRow(ctx, out.routed.find((r) => r.pieceId === 'p2')?.featureId as string)).toMatchObject({ baseBranch: 'dev' })
    expect(stored()).toBe('dev')
    expect((await toolGetProjectContext(ctx, chat)).baseBranches).toMatchObject({ newWorkStartsFrom: 'dev' })

    // The epic keeps the branch it started from when the project's branch changes later.
    updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: 'main' })
    expect(await mergeEpicToMain(ctx, epicId)).toMatchObject({ target: 'dev' })
  })

  it('picked with no work waiting: saved as the project’s, and only a branch the repo has', async () => {
    await simpleGit(repoPath).branch(['dev'])
    await expect(chooseNewWorkBranch(ctx, project.id, 'nope')).rejects.toThrow(InvalidInputError)
    expect(stored()).toBeUndefined()
    expect(await chooseNewWorkBranch(ctx, project.id, 'dev')).toBe('dev')
    expect(stored()).toBe('dev')
  })

  it('a remembered branch that is gone: refused, naming it, until the human picks another', async () => {
    const g = simpleGit(repoPath)
    await g.branch(['dev'])
    updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: 'dev' })
    await g.branch(['-D', 'dev'])
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' })] })

    await expect(accept(chat)).rejects.toThrow(/`dev` no longer exists/)
    await accept(chat, 'main')

    expect(getSessionRow(ctx, chat.id)).toMatchObject({ epicBase: 'main' })
    expect(stored()).toBe('main')
  })

  it('a branch only the remote has: gets its local branch, which the work starts from and the project remembers', async () => {
    const g = simpleGit(repoPath)
    await g.addRemote('origin', repoPath)
    // A remote's `dev` as a fetch leaves it, with no local twin.
    await g.raw(['update-ref', 'refs/remotes/origin/dev', 'HEAD'])
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' })] })
    await expect(accept(chat, 'origin/nope')).rejects.toThrow(/not a branch of this repo/)

    await accept(chat, 'origin/dev')
    await startsDone()

    expect((await g.branchLocal()).all).toContain('dev')
    expect((await g.raw(['rev-parse', '--abbrev-ref', 'dev@{upstream}'])).trim()).toBe('origin/dev')
    expect(getSessionRow(ctx, chat.id)).toMatchObject({ epicBranch: 'epic/data-export', epicBase: 'dev' })
    expect(stored()).toBe('dev')
  })

  it('a card that starts no new work needs no pick and remembers nothing', async () => {
    await simpleGit(repoPath).checkoutLocalBranch('dev')
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })

    await accept(chat)

    expect(stored()).toBeUndefined()
  })
})

describe('the landing rule', () => {
  const routed = (id: string, place: { chatId?: string; featureId?: string }) => ({
    pieceId: id,
    title: id,
    home: { kind: 'quick' as const },
    ...place,
  })

  it('lands on the one place all the work went to', () => {
    expect(routeLanding([routed('a', { chatId: 'c1' }), routed('b', { chatId: 'c1' })], null)).toEqual({ kind: 'chat', chatId: 'c1' })
    expect(routeLanding([routed('a', { featureId: 'f1' }), routed('b', {})], null)).toEqual({ kind: 'feature', featureId: 'f1' })
  })

  it('lands on a fresh New screen for several places, or none', () => {
    expect(routeLanding([routed('a', { chatId: 'c1' }), routed('b', { featureId: 'f1' })], null)).toEqual({ kind: 'new' })
    expect(routeLanding([routed('a', {}), routed('b', {})], null)).toEqual({ kind: 'new' })
  })

  it('lands on this chat when it became the epic', () => {
    expect(routeLanding([routed('a', { chatId: 'me' })], 'me')).toEqual({ kind: 'chat', chatId: 'me' })
  })
})

describe('notes triage through the card', () => {
  it('routes each note to its home, marks it handled with where it went, and dismisses the ones set aside', async () => {
    const epic = epicChat('Payments')
    const a = addNote(ctx, project.id, 'export the table as CSV')
    const b = addNote(ctx, project.id, 'refunds are missing')
    const c = addNote(ctx, project.id, 'old idea, never mind')
    const chat = projectChat('route the notes')
    toolProposeRouting(ctx, chat, {
      notes: true,
      pieces: [
        piece('n1', { kind: 'quick' }, { title: 'Export CSV', noteIds: [a.id] }),
        piece('n2', { kind: 'epic', chatId: epic.id }, { noteIds: [b.id] }),
        piece('n3', { kind: 'dismiss' }, { noteIds: [c.id] }),
      ],
    })

    const out = await routeCard(ctx, { threadId: chat.id, routingId: routingIdOf(chat.id), homes: {} }, { spawn: false })

    expect(out.notes).toBe(true)
    expect(out.landing).toEqual({ kind: 'new' })
    const featureId = out.routed[0]?.featureId as string
    expect(getNote(ctx, a.id)).toMatchObject({ status: 'triaged', outcome: 'became the quick feature "Export CSV"', featureId })
    expect(getNote(ctx, b.id)).toMatchObject({ status: 'triaged', outcome: 'sent to the epic "Payments"' })
    expect(getNote(ctx, c.id)).toMatchObject({ status: 'triaged', outcome: 'dismissed' })
    // A quick feature came of it, so the New chat is kept, hidden.
    expect(getFeatureRow(ctx, featureId).startedInThreadId).toBe(chat.id)
    expect(listedIds()).not.toContain(chat.id)
  })

  it('lists the open epics, with their features, in the project context', async () => {
    const epic = epicChat('Payments')
    seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const chat = projectChat()
    const out = await toolGetProjectContext(ctx, chat)
    expect(out.openEpics).toEqual([{ chatId: epic.id, name: 'Payments', features: ['Refunds'] }])
  })

  it('counts an unnamed chat that cut features as an open epic, as the picker does', async () => {
    const unnamed = projectChat('old work, never named')
    seedFeature(ctx, project.id, { slug: 'exports', title: 'Exports', chatId: unnamed.id })
    const routing = projectChat()
    const out = await toolGetProjectContext(ctx, routing)
    expect(out.openEpics.map((e) => e.chatId)).toEqual([unnamed.id])
    expect(out.openEpics[0]?.features).toEqual(['Exports'])
  })
})

describe('a draft a feature lead parks', () => {
  it("joins that feature's epic", async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Partial refunds', oneLiner: 'refund part', draft: true, brief: 'later' })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ status: 'draft', chatId: epic.id })
  })

  it('is told to the epic, held for its next prompt and waking nothing', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Partial refunds', oneLiner: 'refund part', draft: true, brief: 'later' })

    expect(promptsOf(epic.id).filter((p) => p.source === 'runcastle')).toEqual([
      expect.objectContaining({
        source: 'runcastle',
        held: true,
        text: expect.stringContaining('[runcastle] partial-refunds parked in this epic by an agent of refunds: Partial refunds.'),
        display: { news: [{ featureId: out.id, title: 'Partial refunds', events: [{ tone: 'info', words: 'Parked by Refunds' }] }] },
      }),
    ])
    expect(host.isRunning(epic.id)).toBe(false)
  })

  it('joins no epic when its feature has none', async () => {
    const feature = seedFeature(ctx, project.id, { slug: 'solo', title: 'Solo' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })
    const out = await toolCreateFeature(ctx, lead, { title: 'Later bit', oneLiner: 'later', draft: true, brief: 'later' })
    expect(getFeatureRow(ctx, out.id).chatId).toBeNull()
  })
})

describe('a quick feature an epic’s agent or a lead creates (an-epic-s-agent-can-create-a-quick-feature)', () => {
  it('started by an epic: no epic, cut from the base branch not the epic’s, its "created" line in the epic, said where it started', async () => {
    const epic = epicChat('Payments')
    const own = await toolCreateFeature(ctx, epic, { title: 'Refunds', oneLiner: 'refund' }, { spawn: false })
    expect(getFeatureRow(ctx, own.id).baseBranch).toMatch(/^epic\//)

    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', quick: true }, { spawn: false })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({
      status: 'active',
      chatId: null,
      baseBranch: 'main',
      startedInThreadId: epic.id,
    })
    expect(readThreadEvents(epic.id)).toContainEqual(
      expect.objectContaining({ type: 'feature_acted', featureId: out.id, action: 'created' }),
    )
  })

  it('parked by an epic: no epic, so none of its parked lists, merge news or Complete offer name it', async () => {
    const epic = epicChat('Payments')
    const kept = await toolCreateFeature(ctx, epic, { title: 'Payouts', oneLiner: 'p', draft: true })
    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ status: 'draft', chatId: null })
    expect(epicParked(ctx, epic.id).map((p) => p.slug)).toEqual([kept.slug])
  })

  it('parked by a lead: joins no epic and the epic is not told, but it remembers where it came from (a-backlog-you-can-see)', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: epic.id })
    expect(promptsOf(epic.id).filter((p) => p.source === 'runcastle')).toEqual([])
    expect(epicParked(ctx, epic.id)).toEqual([])
  })

  it('parked by the lead of a feature with no epic: takes the epic that one remembers, quick or not', async () => {
    const epic = epicChat('Payments')
    const source = seedFeature(ctx, project.id, { slug: 'dark-mode', startedInThreadId: epic.id })
    const lead = createSessionRow(ctx, { featureId: source.id, kind: 'chat', worktreePath: repoPath })
    for (const quick of [true, undefined]) {
      const out = await toolCreateFeature(ctx, lead, { title: 'Contrast', oneLiner: 'c', draft: true, ...(quick ? { quick } : {}) })
      expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: epic.id })
    }
  })

  it('parked by the lead of a feature that only came from a New chat, or from nowhere: remembers nothing', async () => {
    for (const from of [projectChat().id, null]) {
      const source = seedFeature(ctx, project.id, { slug: `lone-${from}`, startedInThreadId: from })
      const lead = createSessionRow(ctx, { featureId: source.id, kind: 'chat', worktreePath: repoPath })
      const out = await toolCreateFeature(ctx, lead, { title: 'Contrast', oneLiner: 'c', draft: true, quick: true })
      expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: null })
    }
  })

  it('refuses a base branch, so a quick feature is never cut from an epic’s', async () => {
    const epic = epicChat('Payments')
    await expect(
      toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', quick: true, baseBranch: 'main' }, { spawn: false }),
    ).rejects.toThrow(InvalidInputError)
  })

  it('refuses a New chat, whose quick features go through its routing card', async () => {
    await expect(
      toolCreateFeature(ctx, projectChat(), { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true }),
    ).rejects.toThrow(/routing card/)
  })

  it('refuses to wait on an epic’s feature, whose code reaches the base branch only when the epic completes', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })
    await expect(
      toolCreateFeature(ctx, lead, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true, dependsOn: ['refunds'] }),
    ).rejects.toThrow(/cannot wait on `refunds`/)
  })

  it('is not the epic’s to start: the refusal sends the human to its page, or takes it first when they asked', async () => {
    const epic = epicChat('Payments')
    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })
    const verdict = mayAct(ctx, epic.id, getFeatureRow(ctx, out.id), 'start')
    expect(verdict).toMatchObject({ ok: false, reason: expect.stringContaining('is a quick feature that came from this epic') })
    expect(verdict.ok ? '' : verdict.reason).toContain('If the human asked you to run it, take it first with take_feature')
  })

  it('is offered to an epic’s agent and to a lead', async () => {
    for (const audience of ['project', 'chat'] as const) {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const client = new Client({ name: 'quick-feature-schema-test', version: '1' })
      await Promise.all([buildMcpServer(audience).connect(serverTransport), client.connect(clientTransport)])
      const tool = (await client.listTools()).tools.find((t) => t.name === 'create_feature')
      await client.close()
      expect(Object.keys(tool?.inputSchema.properties ?? {}), audience).toContain('quick')
    }
  })
})

describe('a one-piece routing starts without a click (a-one-piece-routing-starts-without-a-click)', () => {
  const remember = (branch = 'main') => updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: branch })
  const turnEnds = (chat: SessionRow, cancelled = false) => autoRouteAtTurnEnd(ctx, chat, cancelled, { spawn: false })

  it('marks a card with one home, and tells the agent it starts by itself', () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    expect(toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })).toBe(ROUTING_STARTS)
    expect(cardOf(chat.id)?.auto).toBe(true)
    // Several pieces, all to the same open epic, are one home (decision 5).
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id }), piece('p2', { kind: 'epic', chatId: epic.id })] })
    expect(cardOf(chat.id)?.auto).toBe(true)
    // It asks nothing of the human while the turn ends.
    expect(threadNeed(ctx, chat)).toBeNull()
  })

  it('leaves the click on a card with two homes, a notes card, and new work with no remembered branch', () => {
    const payments = epicChat('Payments')
    const search = epicChat('Search')
    const chat = projectChat()
    expect(
      toolProposeRouting(ctx, chat, {
        pieces: [piece('p1', { kind: 'epic', chatId: payments.id }), piece('p2', { kind: 'epic', chatId: search.id })],
      }),
    ).toBe(ROUTING_SHOWN)
    expect(cardOf(chat.id)?.auto).toBeUndefined()
    // Two quick pieces are two features: two homes.
    remember()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' }), piece('p2', { kind: 'quick' })] })
    expect(cardOf(chat.id)?.auto).toBeUndefined()
    // Notes keep their click, even one (decision 7).
    const note = addNote(ctx, project.id, 'export CSV')
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: payments.id }, { noteIds: [note.id] })], notes: true })
    expect(cardOf(chat.id)?.auto).toBeUndefined()
  })

  it('never picks a branch: new work with none remembered, or the remembered one gone, keeps the card (decision 4)', () => {
    const chat = projectChat()
    expect(toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' })] })).toBe(ROUTING_SHOWN)
    remember('dev')
    expect(toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })).toBe(ROUTING_SHOWN)
    remember('main')
    expect(toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'quick' })] })).toBe(ROUTING_STARTS)
  })

  it("open epic: the turn's end sends the words there, and the view says where the human lands", async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })
    const routingId = routingIdOf(chat.id)

    const out = await turnEnds(chat)

    expect(out?.landing).toEqual({ kind: 'chat', chatId: epic.id })
    expect(promptsOf(epic.id).at(-1)).toMatchObject({ text: "the human's words for p1", source: 'human' })
    expect(cardOf(chat.id)).toBeUndefined()
    expect(foldThread(readThreadEvents(chat.id)).autoRouted).toEqual({ routingId, result: out })
    expect(getSessionRow(ctx, chat.id)?.hidden).toBe(true)
  })

  it('quick: the feature is created and its lead started, on the agent’s model', async () => {
    remember()
    const chat = projectChat()
    toolProposeRouting(ctx, chat, {
      pieces: [piece('p1', { kind: 'quick' }, { title: 'Export CSV', model: 'claude-sonnet-5', effort: 'medium' })],
    })

    const out = await turnEnds(chat)
    await leadsLaunched()

    const featureId = out?.routed[0]?.featureId as string
    expect(out?.landing).toEqual({ kind: 'feature', featureId })
    expect(getFeatureRow(ctx, featureId)).toMatchObject({ title: 'Export CSV', model: 'claude-sonnet-5', effort: 'medium', baseBranch: 'main' })
    expect(launchLeadByLevel).toHaveBeenCalledTimes(1)
  })

  it('new: this chat becomes the epic and lands on itself', async () => {
    remember()
    const chat = projectChat()
    ctx.db.update(sessions).set({ worktreePath: worktreeDir(project.id, NEW_CHAT_WORKTREE_SLUG) }).where(eq(sessions.id, chat.id)).run()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'new' }, { epicName: 'Data Export' })] })

    const out = await turnEnds(getSessionRow(ctx, chat.id) as SessionRow)
    await startsDone()

    expect(out?.landing).toEqual({ kind: 'chat', chatId: chat.id })
    expect(getSessionRow(ctx, chat.id)).toMatchObject({ epicBranch: 'epic/data-export' })
  })

  it('a card a restart caught before it started waits for the click instead', () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })
    const first = routingIdOf(chat.id)

    expect(unmarkStrandedAutoCards(ctx)).toBe(1)

    expect(cardOf(chat.id)?.auto).toBeUndefined()
    expect(routingIdOf(chat.id)).not.toBe(first)
    expect(unmarkStrandedAutoCards(ctx)).toBe(0)
  })

  it('a turn the human stopped, or an accept that fails, brings the ordinary card back', async () => {
    const epic = epicChat('Payments')
    const chat = projectChat()
    toolProposeRouting(ctx, chat, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })
    const first = routingIdOf(chat.id)

    expect(await turnEnds(chat, true)).toBeNull()
    expect(cardOf(chat.id)).toMatchObject({ pieces: [{ id: 'p1' }] })
    expect(cardOf(chat.id)?.auto).toBeUndefined()
    expect(routingIdOf(chat.id)).not.toBe(first)
    expect(promptsOf(epic.id).some((p) => p.text === "the human's words for p1")).toBe(false)

    // A card already ordinary is left alone at the next turn's end.
    const again = routingIdOf(chat.id)
    expect(await turnEnds(chat)).toBeNull()
    expect(routingIdOf(chat.id)).toBe(again)

    // The epic closed between the proposal and the turn's end: the accept fails, the card comes back.
    const other = projectChat()
    toolProposeRouting(ctx, other, { pieces: [piece('p1', { kind: 'epic', chatId: epic.id })] })
    ctx.db.update(sessions).set({ hidden: true }).where(eq(sessions.id, epic.id)).run()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await turnEnds(other)).toBeNull()
    spy.mockRestore()
    expect(cardOf(other.id)?.auto).toBeUndefined()
    expect(cardOf(other.id)).toBeDefined()
  })
})
