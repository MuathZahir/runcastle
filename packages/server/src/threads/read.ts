import { statSync } from 'node:fs'
import {
  type AgentRuntime,
  callOutput,
  DEFAULT_RUNTIME,
  type DiffLine,
  foldThread,
  lastHumanAt,
  lastTurnAnsweredHuman,
  lastTurnError,
  newestNeed,
  type Need,
  openQuestions,
  outsideCompactions,
  READY_TO_COMPLETE_WHY,
  threadActivity,
  type Project,
  type SessionKind,
  type SessionRow,
  type SlashCommand,
  type ThreadEntry,
  type ThreadEvent,
  type ThreadPage,
  threadPage,
  type ThreadQuestion,
  type ThreadView,
  withoutBulk,
  withoutDiffLines,
} from '@runcastle/core'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { features, projects, sessions, workers } from '../db/schema'
import { GateError } from '../errors'
import { featureSessions, getLimitHold, getSessionRow, projectSessions, setSessionTitle } from '../launcher/sessions'
import { conversationTranscript, deriveTitle } from '../services/conversations'
import { isRuncastlePrompt, runcastleLines } from '../services/lead-prompt'
import { withRelativePaths } from './acp-map'
import { appendThreadEvent, breathe, hasThreadLog, loadThreadLog, readThreadEvents, seedThreadLog, threadLogEvents, threadLogPath, turnDiffLines } from './log'
import { givenNames, NEW_CHAT_NAME, ORCHESTRATOR_NAME, threadAbout, threadName, type ThreadAbout } from './naming'
import { agentHost } from './types'
import { seenAtOf, waitOf } from '../services/waits'
import { rowToSession } from '../services/repo'
import { baseBranchSync, loadOffMain, offMainFields } from '../services/epic-branch'
import { latestRequestsOf, requestView, type PullRequestRow } from '../services/pull-request-rows'
import { getProjectById } from '../services/repo'
import { busyOf } from '../services/busy'

/**
 * The thread router's reads (chat-as-web-components; ADR-0015): the thread
 * list, a thread's events, and its folded view. A thread is read from its log;
 * a conversation from the terminal era has no log, and reads back from its
 * transcript as plain turns until it is continued.
 */

/** The conversation kinds a feature's thread list holds, and the project's. */
const FEATURE_THREAD_KINDS: SessionKind[] = ['chat', 'side', 'worker', 'scenario', 'drive-fix']
const PROJECT_THREAD_KINDS: SessionKind[] = ['project']

const ROLE: Record<SessionKind, ThreadEntry['role']> = {
  chat: 'main',
  // A side chat from before workers: listed, read-only (interactive-workers decision 23).
  side: 'side',
  worker: 'worker',
  // The drive's chats are workers now; the ones from before stay as read-only transcripts.
  scenario: 'old-drive-chat',
  'drive-fix': 'old-drive-chat',
  project: 'project',
}

/** The row behind a thread id; an unknown id is the caller's mistake. */
export function threadRow(ctx: AppCtx, threadId: string): SessionRow {
  const row = getSessionRow(ctx, threadId)
  if (!row) throw new GateError(`no thread ${threadId}`)
  return row
}

/**
 * The row whose transcript a terminal-era thread reads back: its own, or — when
 * the relaunch that made this row never recorded one — another row of the same
 * conversation that did. Null for a row with no conversation on record.
 */
function transcriptRow(ctx: AppCtx, row: SessionRow): SessionRow | null {
  if (row.transcriptPath) return row
  if (!row.ccSessionId) return null
  const siblings = row.featureId
    ? featureSessions(ctx, row.featureId, [row.kind])
    : row.projectId
      ? projectSessions(ctx, row.projectId, row.kind)
      : []
  return siblings.find((r) => r.ccSessionId === row.ccSessionId && r.transcriptPath) ?? null
}

/**
 * A conversation's transcript as thread events, for a thread with no log — one
 * from the terminal era, or any thread in a test drive, whose copied data has
 * the database but not the logs. Each user turn is a prompt, runcastle's or the
 * human's by its tag, and each answer a whole turn of words. The launcher's
 * kickoff lines are left out, as the transcript pane leaves them out. No process runs behind it,
 * so a last prompt that got no answer folds as said, not as starting an agent.
 * A slash command reads as what was typed, and the CLI's own lines are dropped
 * (see {@link typedText}).
 */
function transcriptEvents(ctx: AppCtx, row: SessionRow): ThreadEvent[] {
  const at = row.createdAt ?? 0
  const events: ThreadEvent[] = []
  const push = (body: Record<string, unknown>) => events.push({ ...body, i: events.length, at } as ThreadEvent)
  const source = transcriptRow(ctx, row)
  if (!source) return events
  conversationTranscript(ctx, source.id).turns.forEach((turn, n) => {
    if (turn.role === 'user') {
      const text = typedText(turn.text)
      if (text === null) return
      const id = `${row.id}-t${n}`
      if (isRuncastlePrompt(text)) push({ type: 'prompt', id, text: runcastleLines(text), source: 'runcastle' })
      else push({ type: 'prompt', id, text, source: 'human' })
    } else {
      push({ type: 'turn_started' })
      push({ type: 'agent_text', messageId: `${row.id}-t${n}`, text: turn.text })
      push({ type: 'turn_ended', reason: 'end_turn' })
    }
  })
  if (events.at(-1)?.type === 'prompt') push({ type: 'process', state: 'stopped' })
  return events
}

const COMMAND_NAME = /<command-name>([\s\S]*?)<\/command-name>/
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/

/**
 * What the human typed in a Claude Code terminal's `user` turn, or null for a
 * turn the CLI wrote itself. A slash command is recorded as markup
 * (`<command-name>/model</command-name>…<command-args>sonnet</command-args>`)
 * and reads back as the line typed, `/model sonnet`; its output and the caveat
 * before it (`<local-command-stdout>…`, `<local-command-caveat>…`) were never
 * said by anyone, and are dropped.
 */
function typedText(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.startsWith('<local-command-')) return null
  const name = COMMAND_NAME.exec(trimmed)?.[1]?.trim()
  if (!name) return text
  return `${name} ${COMMAND_ARGS.exec(trimmed)?.[1]?.trim() ?? ''}`.trim()
}

/**
 * Continue a terminal-era conversation: before anything else is logged, its log
 * starts as the transcript's turns, indexed as {@link threadEvents} read them
 * back, so history survives a reload and a client holding those turns reads on
 * after them. The kickoff the conversation began with is left out of the turns,
 * so the log says runcastle `briefed` it. No-op for a thread with a log, or with
 * no conversation on record.
 */
export function seedFromTranscript(ctx: AppCtx, threadId: string): void {
  if (hasThreadLog(threadId)) return
  const events = transcriptEvents(ctx, threadRow(ctx, threadId))
  if (!events.length) return
  seedThreadLog(threadId, events)
  appendThreadEvent(threadId, { type: 'briefed' })
}

/**
 * The thread's events after `after`, as the web is sent them: its log, or its
 * transcript's turns when it has no log. Turn ends come without their diff
 * lines, which {@link threadFileDiff} reads one file at a time, calls without
 * their output ({@link threadCallOutput}) and command lists empty
 * ({@link threadCommands}).
 */
export function threadEvents(ctx: AppCtx, threadId: string, after?: number): ThreadEvent[] {
  const row = threadRow(ctx, threadId)
  if (hasThreadLog(threadId)) return readThreadEvents(threadId, after).map((e) => sent(row.worktreePath, e))
  const events = transcriptEvents(ctx, row)
  return after === undefined ? events : events.filter((e) => e.i > after)
}

function sent(worktree: string, e: ThreadEvent): ThreadEvent {
  return withoutBulk(withoutDiffLines(withRelativePaths(worktree, e)))
}

/**
 * A page of the thread (chats-open-fast decision 4): its latest part, or the
 * part before `before`, cut at a message, with the seed the part before it
 * leaves. A thread with no log, or one short enough, is sent whole.
 */
export function threadPageRead(ctx: AppCtx, threadId: string, before?: number): ThreadPage {
  const row = threadRow(ctx, threadId)
  if (!hasThreadLog(threadId)) {
    const events = transcriptEvents(ctx, row)
    return { seed: null, events: before === undefined ? events : events.filter((e) => e.i < before) }
  }
  const page = threadPage(readThreadEvents(threadId), { before })
  const seed = page.seed && { ...page.seed, view: { ...page.seed.view, commands: [] } }
  return { seed, events: page.events.map((e) => sent(row.worktreePath, e)) }
}

/**
 * One file's diff lines in the changes card of the turn end at index `at`, the
 * file named as the card names it (relative to the worktree). Null when the
 * turn end or the file is not there, or its lines were never kept.
 */
export function threadFileDiff(ctx: AppCtx, threadId: string, at: number, path: string): DiffLine[] | null {
  const row = threadRow(ctx, threadId)
  if (!hasThreadLog(threadId)) return null
  const e = readThreadEvents(threadId, at - 1).find((x) => x.i === at)
  if (e?.type !== 'turn_ended' || !e.files) return null
  const shown = withRelativePaths(row.worktreePath, e).files ?? []
  const file = shown.findIndex((f) => f.path === path)
  return file < 0 ? null : turnDiffLines(threadId, e, file)
}

/**
 * What one call had printed as of the event at index `at`, the `outputAt` it was
 * sent with (chats-open-in-an-instant decision 1). Null when the log holds none.
 */
export function threadCallOutput(ctx: AppCtx, threadId: string, callId: string, at: number): string | null {
  threadRow(ctx, threadId)
  return hasThreadLog(threadId) ? callOutput(readThreadEvents(threadId), callId, at) : null
}

/** The slash commands the event at index `at` listed, a view's `commandsAt` (chats-open-in-an-instant decision 4); none when it listed none. */
export function threadCommands(ctx: AppCtx, threadId: string, at: number): SlashCommand[] {
  threadRow(ctx, threadId)
  if (!hasThreadLog(threadId)) return []
  const e = readThreadEvents(threadId, at - 1).find((x) => x.i === at)
  return e?.type === 'commands' ? e.commands : []
}

export function threadView(ctx: AppCtx, threadId: string): ThreadView {
  return foldThread(threadEvents(ctx, threadId))
}

/**
 * Folds of logged threads, kept until the log file changes: the view without
 * its items, which no list reads, and without the events, which the log's own
 * cache holds and drops (the-server-never-freezes decision 3).
 */
type FoldedView = Omit<ThreadView, 'items'>
const folds = new Map<string, { key: string; view: FoldedView }>()

function foldedLog(threadId: string): { view: FoldedView; events: readonly ThreadEvent[] } {
  const stat = statSync(threadLogPath(threadId))
  const key = `${stat.size}:${stat.mtimeMs}`
  const events = threadLogEvents(threadId)
  const cached = folds.get(threadId)
  if (cached?.key === key) return { view: cached.view, events }
  const { items: _items, ...view } = foldThread(events)
  folds.set(threadId, { key, view })
  return { view, events }
}

/** How many loads for a page the human waits on run now, and what tells the ones behind them that none does. */
let ahead = 0
let clear: (() => void)[] = []
/** The loads behind, one at a time. */
let behind: Promise<void> = Promise.resolve()

/** Load one thread's log and fold it. */
async function loadThread(id: string): Promise<void> {
  if (!hasThreadLog(id)) return
  await loadThreadLog(id)
  try {
    foldedLog(id)
  } catch (err) {
    // Its own reader says what is wrong with it.
    console.error(`thread ${id}: could not be read ahead`, err)
  }
}

/**
 * Load these threads' logs and fold them ahead of a list that reads them all,
 * one at a time and letting the server answer in between
 * (chats-never-get-stuck). What is held already costs next to nothing.
 */
export async function loadThreads(ids: readonly string[]): Promise<void> {
  ahead++
  try {
    let slice = performance.now()
    for (const id of ids) {
      await loadThread(id)
      if (performance.now() - slice < 8) continue
      await breathe()
      slice = performance.now()
    }
  } finally {
    if (--ahead === 0) for (const go of clear.splice(0)) go()
  }
}

/**
 * {@link loadThreads} for what no page waits on: the other projects' marks. One
 * thread at a time however many ask, and none starts while a page's own load
 * runs, so the project just opened never waits for every other one's chats.
 */
async function loadThreadsBehind(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    const turn = behind.then(async () => {
      while (ahead > 0) await new Promise<void>((go) => clear.push(go))
      const from = performance.now()
      await loadThread(id)
      if (performance.now() - from > 1) await breathe()
    })
    behind = turn
    await turn
  }
}

/** Load what {@link listThreads} reads for `scope`: its threads' logs, and what git says of a project's epics. */
export async function loadList(ctx: AppCtx, scope: { featureId: string } | { projectId: string }): Promise<void> {
  const project = 'projectId' in scope ? getProjectById(ctx, scope.projectId) : null
  await Promise.all([loadListed(ctx, scope), project ? loadOffMain(ctx, project, projectSessions(ctx, project.id, 'project')) : undefined])
}

/** Load the logs of the threads listed for `scope`. */
export function loadListed(ctx: AppCtx, scope: { featureId: string } | { projectId: string }, load = loadThreads): Promise<void> {
  const rows =
    'featureId' in scope
      ? featureSessions(ctx, scope.featureId, FEATURE_THREAD_KINDS)
      : PROJECT_THREAD_KINDS.flatMap((kind) => projectSessions(ctx, scope.projectId, kind))
  return load(rows.filter((row) => !row.hidden).map((row) => row.id))
}

/** Load the logs a project's features are listed from: the chats of those in flight. */
export function loadLeads(ctx: AppCtx, projectId: string, load = loadThreads): Promise<void> {
  const rows = ctx.db
    .select({ id: sessions.id })
    .from(sessions)
    .innerJoin(features, eq(features.id, sessions.featureId))
    .where(and(eq(features.projectId, projectId), eq(features.status, 'active'), eq(sessions.kind, 'chat')))
    .all()
  return load(rows.map((row) => row.id))
}

/** Load both lists of the project a page shows. */
export async function loadProject(ctx: AppCtx, projectId: string): Promise<void> {
  await loadLeads(ctx, projectId)
  await loadListed(ctx, { projectId })
}

/** Load both lists of a project, or of every open one, behind the project a page shows. */
export async function loadProjectsBehind(ctx: AppCtx, projectId?: string): Promise<void> {
  const ids = projectId !== undefined ? [projectId] : ctx.db.select({ id: projects.id }).from(projects).where(isNull(projects.closedAt)).all().map((p) => p.id)
  for (const id of ids) {
    await loadLeads(ctx, id, loadThreadsBehind)
    await loadListed(ctx, { projectId: id }, loadThreadsBehind)
  }
}

/** Load the log of every thread whose process runs. */
export function loadRunning(ctx: AppCtx): Promise<void> {
  return loadThreads(agentHost(ctx).runningIds())
}

function titleFrom(row: SessionRow, said: string[]): string | null {
  return deriveTitle(
    said.map((text) => ({ role: 'user' as const, text })),
    row.runtime ?? DEFAULT_RUNTIME,
    row.kind,
  )
}

/** A logged thread's state as the list shows it. */
function loggedState(ctx: AppCtx, threadId: string, view: FoldedView, events: readonly ThreadEvent[]): ThreadEntry['state'] {
  const running = agentHost(ctx).isRunning(threadId)
  const background = running && threadActivity(events, true, Date.now()) === 'background'
  // No process survives a restart: a log cut off mid-turn is not working. An open routing card waits on the human.
  return background ? 'working' : running ? view.state : view.routing ? 'waiting' : 'idle'
}

/**
 * Whether the thread reads `working` in the thread list: the same answer its
 * entry's `state` gives, without building the entry. A thread with no log never works.
 */
export function threadListWorking(ctx: AppCtx, threadId: string): boolean {
  if (!hasThreadLog(threadId)) return false
  const { view, events } = foldedLog(threadId)
  return loggedState(ctx, threadId, view, events) === 'working'
}

function loggedEntry(ctx: AppCtx, row: SessionRow, about: ThreadAbout): ThreadEntry {
  const { view, events } = foldedLog(row.id)
  const given = givenNames(events)
  return {
    id: row.id,
    title: threadName(row, events, about),
    epicNamed: given.epicName !== undefined,
    humanNamed: given.renamed !== undefined,
    role: ROLE[row.kind],
    state: loggedState(ctx, row.id, view, events),
    need: threadNeed(ctx, row),
    createdAt: row.createdAt ?? 0,
    updatedAt: events.at(-1)?.at ?? row.createdAt ?? 0,
    lastHumanAt: lastHumanAt(events),
    runtime: row.runtime ?? DEFAULT_RUNTIME,
    ...limitOf(ctx, row.id),
    ...epicLookOf(ctx, row),
  }
}

/** When the usage limit holds the thread, when it wakes; nothing when nothing holds it. */
function limitOf(ctx: AppCtx, threadId: string): Pick<ThreadEntry, 'limitUntil' | 'busy'> {
  const hold = getLimitHold(ctx, threadId)
  // An epic merging to main or cleaning up after Complete (merge-answers-right-away decision 7) rides along.
  const busy = busyOf({ threadId })
  return { ...(hold ? { limitUntil: hold.at } : {}), ...(busy ? { busy } : {}) }
}

/** What a feature's lead is doing, as {@link leadState} reads it: its turn, never a need. */
export interface LeadState {
  /** It ended its turn and its background work still runs. */
  inBackground: boolean
  /** Its process runs and it is mid-turn or its background work still runs. */
  working: boolean
}

/** What a feature with no lead at work reads as. */
export const NO_LEAD: LeadState = { inBackground: false, working: false }

/**
 * What the feature's lead is doing (decision 15): {@link threadActivity} over its
 * main chat — the newest one with a log, as the thread list's newest main entry
 * — so the header and the sidebar read one answer. A conversation from the
 * terminal era has no log, and does nothing.
 */
export function leadState(ctx: AppCtx, featureId: string): LeadState {
  let newest: { at: number; state: LeadState } | null = null
  for (const row of featureSessions(ctx, featureId, ['chat'])) {
    if (!hasThreadLog(row.id)) continue
    const { events } = foldedLog(row.id)
    // A compaction it does not carry on after is not the lead moving.
    const at = outsideCompactions(events).at(-1)?.at ?? row.createdAt ?? 0
    if (newest && newest.at >= at) continue
    const running = agentHost(ctx).isRunning(row.id)
    const activity = threadActivity(events, running, Date.now())
    newest = {
      at,
      state: {
        inBackground: activity === 'background',
        // No process survives a restart: a log cut off mid-turn is not working.
        working: running && (activity === 'turn' || activity === 'background'),
      },
    }
  }
  return newest?.state ?? NO_LEAD
}

/**
 * Whether a turn of the thread actually runs now (runcastle-says-when-nothing-is-running):
 * its process is up and its log says a turn or its background work runs. A
 * thread with no process never runs, whatever its log was cut off at.
 */
export function threadBusy(ctx: AppCtx, threadId: string): boolean {
  if (!agentHost(ctx).isRunning(threadId)) return false
  if (!hasThreadLog(threadId)) return true
  const activity = threadActivity(foldedLog(threadId).events, true, Date.now())
  return activity === 'turn' || activity === 'background'
}

/**
 * Whether the feature's lead last answered the human's own message (its newest
 * main chat with a log, as {@link leadState} picks it): then the next move is
 * the human's (runcastle-says-when-nothing-is-running decision 4).
 */
export function leadAnsweredHuman(ctx: AppCtx, featureId: string): boolean {
  let newest: { at: number; answered: boolean } | null = null
  for (const row of featureSessions(ctx, featureId, ['chat'])) {
    if (!hasThreadLog(row.id)) continue
    const { events } = foldedLog(row.id)
    const at = outsideCompactions(events).at(-1)?.at ?? row.createdAt ?? 0
    if (newest && newest.at >= at) continue
    newest = { at, answered: lastTurnAnsweredHuman(events) }
  }
  return newest?.answered ?? false
}

/**
 * The error the lead's newest turn ended on, with the runtime its chat runs on,
 * or undefined when that turn ended otherwise. The newest lead chat is read, as
 * {@link leadAnsweredHuman} reads it.
 */
export function leadLastError(ctx: AppCtx, featureId: string): { error: string; runtime: AgentRuntime } | undefined {
  let newest: { at: number; found: { error: string; runtime: AgentRuntime } | undefined } | null = null
  for (const row of featureSessions(ctx, featureId, ['chat'])) {
    if (!hasThreadLog(row.id)) continue
    const { events } = foldedLog(row.id)
    const at = outsideCompactions(events).at(-1)?.at ?? row.createdAt ?? 0
    if (newest && newest.at >= at) continue
    const error = lastTurnError(events)
    newest = { at, found: error === undefined ? undefined : { error, runtime: row.runtime ?? DEFAULT_RUNTIME } }
  }
  return newest?.found
}

/**
 * The open question ask in the thread, as a need: its first question is its
 * line (needs-you decision 2). Command approvals never reach the human
 * (agents-never-stop-for-approval decision 1). Read from the
 * thread's log, folded as the chat folds it; only a thread whose process runs
 * can hold one open, since no ask outlives its process. Forms and links an MCP
 * server asks are the agent's own errand, not a need.
 */
export function openAskNeed(ctx: AppCtx, threadId: string): Need | null {
  if (!agentHost(ctx).isRunning(threadId) || !hasThreadLog(threadId)) return null
  const { view, events } = foldedLog(threadId)
  const ask = view.ask
  if (ask?.kind !== 'question') return null
  const since = [...events].reverse().find((e) => e.type === 'ask' && e.ask.id === ask.id)?.at ?? 0
  const why = ask.questions[0]?.question ?? ''
  return { why, since, threadId, by: 'agent' }
}

/** The line an open routing card waits on the human with. */
export const ROUTING_NEED_WHY = 'Where the work goes'

/**
 * The open routing card in the thread, as a need (new-work-finds-its-own-home
 * decision 11): it waits on the human once the turn that proposed it ended,
 * with or without a process, until they accept it.
 */
export function routingNeed(ctx: AppCtx, threadId: string): Need | null {
  if (!hasThreadLog(threadId)) return null
  const { view, events } = foldedLog(threadId)
  // A turn cut off with its process is over: the card waits all the same.
  if (!view.routing || (view.state === 'working' && agentHost(ctx).isRunning(threadId))) return null
  // One that starts by itself asks nothing of the human (a-one-piece-routing-starts-without-a-click).
  if (view.routing.auto) return null
  const routingId = view.routing.routingId
  const since = events.findLast((e) => e.type === 'routing_proposed' && e.routingId === routingId)?.at ?? 0
  return { why: ROUTING_NEED_WHY, since, threadId, by: 'agent' }
}

/** The questions the agent pushed in the thread, in push order, each with its current answer; none for a thread with no log. */
export function threadQuestions(threadId: string): ThreadQuestion[] {
  return hasThreadLog(threadId) ? foldedLog(threadId).view.questions : []
}

/** The line open pushed questions mark their chat with: their count. */
export function questionsWhy(open: number): string {
  return open === 1 ? '1 question' : `${open} questions`
}

/**
 * The thread's open pushed questions, as a need
 * (questions-arrive-while-the-agent-works decision 5): from the first push the
 * chat reads as needing the human, with the count, until none is open. It is
 * quiet: the watch never pings for it, since the agent may still be working;
 * the ping comes when its turn ends with questions open (`questionsTurnEnded`).
 */
export function questionsNeed(threadId: string): Need | null {
  const open = openQuestions(threadQuestions(threadId))
  if (open.length === 0) return null
  return { why: questionsWhy(open.length), since: Math.max(...open.map((q) => q.at)), threadId, by: 'agent', quiet: true }
}

/**
 * What the thread needs from the human: the newest of its agent's wait, its
 * open ask, its open routing card and its open pushed questions, with how it shows ({@link needLook});
 * null when nothing. The newest is enough: a chat opened after it began was
 * opened after every older one too.
 */
export function threadNeed(ctx: AppCtx, row: Pick<SessionRow, 'id'>): Need | null {
  return needLook(ctx, newestNeed([waitOf(ctx, row.id), openAskNeed(ctx, row.id), routingNeed(ctx, row.id), questionsNeed(row.id)]))
}

/**
 * A need with how the sidebar shows it (dots-go-when-you-ve-seen-them): `seen`
 * once the human had its chat on screen after it began (decision 5), `busy`
 * while its own chat has a turn running (decisions 4, 12). Neither ends the
 * need: the quiet watch, the pings and the agents still read it as standing.
 */
export function needLook(ctx: AppCtx, need: Need | null): Need | null {
  if (!need) return null
  const seenAt = seenAtOf(ctx, need.threadId)
  const seen = seenAt !== null && seenAt >= need.since
  const busy = turnRuns(ctx, need.threadId)
  return { ...need, ...(seen ? { seen: true } : {}), ...(busy ? { busy: true } : {}) }
}

/**
 * Whether a turn of the chat runs on, past its need: its process is up and its
 * log is mid-turn, with no question box, routing card or pushed question open
 * (those are the need itself, waiting on the human mid-turn: pushed questions
 * mark the chat at once while the agent works on,
 * questions-arrive-while-the-agent-works decision 5). Background work after the turn
 * ended does not count: the agent ended its turn on the question.
 */
function turnRuns(ctx: AppCtx, threadId: string): boolean {
  if (!agentHost(ctx).isRunning(threadId) || !hasThreadLog(threadId)) return false
  const { view, events } = foldedLog(threadId)
  if (view.ask || view.routing || openQuestions(view.questions).length > 0) return false
  return threadActivity(events, true, Date.now()) === 'turn'
}

/**
 * A project chat's epic look and state, as its row stores them
 * (epics-that-look-alive decisions 1–3; close-and-delete-epics decisions 1, 8);
 * nothing for other kinds. The close offer shows only while it stands: newer
 * than its dismissal, on an open epic.
 */
export function epicLookOf(
  ctx: AppCtx,
  row: SessionRow,
): Pick<ThreadEntry, 'color' | 'icon' | 'iconByHuman' | 'closedAt' | 'closeOfferedAt' | 'closeOfferSeen' | 'archivedAt' | 'epicBranch' | 'orchestrator' | 'ended'> {
  if (row.kind !== 'project') return {}
  // The project's lasting orchestrator is no epic: it wears no colour or icon and never closes.
  if (row.orchestrator) return { orchestrator: true }
  const offer = closeOfferStands(row)
  const seenAt = offer ? seenAtOf(ctx, row.id) : null
  return {
    ...(row.epicColor ? { color: row.epicColor } : {}),
    ...(row.epicIcon ? { icon: row.epicIcon } : {}),
    ...(row.epicIconByHuman ? { iconByHuman: true } : {}),
    ...(row.closedAt !== undefined ? { closedAt: row.closedAt } : {}),
    ...(row.newChatEndedAt !== undefined ? { ended: true } : {}),
    ...(offer ? { closeOfferedAt: row.closeOfferedAt } : {}),
    // a-green-dot-when-work-is-done decision 3: opened since the offer, its green done mark dims.
    ...(seenAt !== null && row.closeOfferedAt !== undefined && seenAt >= row.closeOfferedAt ? { closeOfferSeen: true } : {}),
    // an-epic-has-its-own-branch decisions 1, 9: its branch, and its Archived state.
    ...(row.archivedAt !== undefined ? { archivedAt: row.archivedAt } : {}),
    ...(row.epicBranch ? { epicBranch: row.epicBranch } : {}),
  }
}

/** What every epic of one project is listed with, read once for the whole list. */
interface EpicHome {
  project: Project
  requests: Map<string, PullRequestRow>
}

function epicHome(ctx: AppCtx, projectId: string): EpicHome | null {
  const project = getProjectById(ctx, projectId)
  return project ? { project, requests: latestRequestsOf(ctx, projectId) } : null
}

/** The entry with what of the epic's branch main lacks (an-epic-has-its-own-branch decision 4), for an open epic with a branch. */
function withOffMain(ctx: AppCtx, row: SessionRow, entry: ThreadEntry, home: EpicHome | null): ThreadEntry {
  if (row.kind !== 'project' || !home) return entry
  const { project, requests } = home
  const off = offMainFields(ctx, row, project)
  // The branch the work reaches (an epic's own target, else the project's base), and the epic's pull request when it has one (open-a-pull-request-instead-of-merging decisions 1, 6).
  const request = requests.get(row.id)
  const pullRequest = request ? requestView(project.repoPath, request) : null
  return { ...entry, baseBranch: baseBranchSync(project), ...off, ...(pullRequest ? { pullRequest } : {}) }
}

/** Whether the epic's close offer stands: offered, not dismissed since, and the epic still open (decision 8). */
export function closeOfferStands(row: Pick<SessionRow, 'closedAt' | 'closeOfferedAt' | 'closeOfferDismissedAt'>): boolean {
  if (row.closeOfferedAt === undefined || row.closedAt !== undefined) return false
  return row.closeOfferDismissedAt === undefined || row.closeOfferedAt > row.closeOfferDismissedAt
}

/**
 * The epic's standing close offer in a need's shape, so whether the human has
 * opened it reads by the rule every need has ({@link needLook}); null when none
 * stands. Kept out of {@link threadNeed}: an offer is not a question, and
 * nothing that reads the chat's need should take it for one.
 */
export function closeOfferNeed(ctx: AppCtx, row: SessionRow): Need | null {
  if (!closeOfferStands(row) || row.closeOfferedAt === undefined) return null
  return needLook(ctx, { why: READY_TO_COMPLETE_WHY, since: row.closeOfferedAt, threadId: row.id, by: 'agent' })
}

/** A thread nothing has been said in yet. */
function freshEntry(ctx: AppCtx, row: SessionRow, about: ThreadAbout): ThreadEntry {
  return {
    id: row.id,
    title: threadName(row, [], about),
    role: ROLE[row.kind],
    state: 'idle',
    need: needLook(ctx, waitOf(ctx, row.id)),
    createdAt: row.createdAt ?? 0,
    updatedAt: row.createdAt ?? 0,
    runtime: row.runtime ?? DEFAULT_RUNTIME,
    ...limitOf(ctx, row.id),
    ...epicLookOf(ctx, row),
  }
}

function transcriptEntry(ctx: AppCtx, row: SessionRow, source: SessionRow): ThreadEntry {
  let title = row.orchestrator ? ORCHESTRATOR_NAME : row.title
  if (!title) {
    // Derived once and cached on the row, as the conversation list does: the
    // first thing said never changes, and the column saves re-reading transcripts.
    const turns = conversationTranscript(ctx, source.id).turns
    title = titleFrom(row, turns.flatMap((t) => (t.role === 'user' ? [t.text] : [])))
    if (title) setSessionTitle(ctx, row.id, title)
  }
  return {
    id: row.id,
    title: title ?? NEW_CHAT_NAME,
    role: ROLE[row.kind],
    state: 'idle',
    need: needLook(ctx, waitOf(ctx, row.id)),
    createdAt: row.createdAt ?? 0,
    updatedAt: row.endedAt ?? row.createdAt ?? 0,
    runtime: row.runtime ?? DEFAULT_RUNTIME,
    readOnlyTranscript: true,
    ...limitOf(ctx, row.id),
    ...epicLookOf(ctx, row),
  }
}

/**
 * The feature's or the project's threads, newest first. A terminal-era
 * conversation spans many rows (each relaunch resumed it on a new one), so it
 * is listed once, by its newest row; once continued it has a log and is a
 * thread like any other. A row with neither a log nor a transcript is listed
 * only while it is not ended: an ended one never said anything. A hidden row
 * (a routed New chat) is never listed.
 */
/**
 * One project chat's row, hidden or not: a routed New chat the lists leave out
 * still opens by its address or from "Where this started", under its own name
 * (new-work-finds-its-own-home decision 6). Null for no chat of this project.
 */
export function projectThreadEntry(ctx: AppCtx, projectId: string, threadId: string): ThreadEntry | null {
  const row = getSessionRow(ctx, threadId)
  if (!row || row.kind !== 'project' || row.projectId !== projectId) return null
  const about = threadAbout(ctx, null)
  const source = hasThreadLog(row.id) ? null : transcriptRow(ctx, row)
  const entry = withOffMain(
    ctx,
    row,
    hasThreadLog(row.id) ? loggedEntry(ctx, row, about) : source ? transcriptEntry(ctx, row, source) : freshEntry(ctx, row, about),
    epicHome(ctx, projectId),
  )
  return row.hidden ? { ...entry, hidden: true } : entry
}

export function listThreads(ctx: AppCtx, scope: { featureId: string } | { projectId: string }): ThreadEntry[] {
  const rows =
    'featureId' in scope
      ? featureSessions(ctx, scope.featureId, FEATURE_THREAD_KINDS)
      : PROJECT_THREAD_KINDS.flatMap((kind) => projectSessions(ctx, scope.projectId, kind))
  const about = threadAbout(ctx, 'featureId' in scope ? scope.featureId : null)
  const home = 'projectId' in scope ? epicHome(ctx, scope.projectId) : null
  const conversations = new Set<string>()
  const entries: ThreadEntry[] = []
  for (const row of rows) {
    // A routed New chat is kept out of the lists (new-work-finds-its-own-home decisions 5, 6).
    if (row.hidden) continue
    if (row.ccSessionId && conversations.has(row.ccSessionId)) continue
    if (row.ccSessionId) conversations.add(row.ccSessionId)
    if (hasThreadLog(row.id)) {
      entries.push(withOffMain(ctx, row, loggedEntry(ctx, row, about), home))
      continue
    }
    const source = transcriptRow(ctx, row)
    if (source) entries.push(withOffMain(ctx, row, transcriptEntry(ctx, row, source), home))
    else if (row.status !== 'ended') entries.push(withOffMain(ctx, row, freshEntry(ctx, row, about), home))
  }
  return entries.sort((a, b) => b.updatedAt - a.updatedAt)
}

/** What a working agent is, as the sidebar's foot names it. */
export type WorkingAgentRole = 'lead' | 'orchestrator' | 'worker' | 'review'

/** One agent whose turn runs now (no-worker-limit-and-the-foot-shows-everyone-working decisions 4 and 5). */
export interface WorkingAgent {
  /** Its thread: the chat a click opens. */
  threadId: string
  role: WorkingAgentRole
  /** The feature's title for a lead, the chat's name for the orchestrator, the label for a worker or review. */
  name: string
  featureId: string | null
  /** For opening its feature from another project's sidebar. */
  featureSlug: string | null
  featureTitle: string | null
  projectId: string
  projectName: string
  /** When its current turn started, epoch ms. */
  since: number
}

/**
 * Every agent on this machine whose turn runs now, across every project,
 * longest-running first: the running threads {@link threadBusy} calls busy —
 * the same fact the sidebar's spinners read — joined to their feature,
 * project and, for a worker, its label and kind. A thread of an old kind
 * (side chats, old drive chats) never runs, and is left out if one somehow does.
 */
export function workingAgents(ctx: AppCtx): WorkingAgent[] {
  const ids = agentHost(ctx).runningIds().filter((id) => threadBusy(ctx, id))
  if (ids.length === 0) return []
  const rows = ctx.db
    .select({ s: sessions, featureSlug: features.slug, featureTitle: features.title, featureProject: features.projectId })
    .from(sessions)
    .leftJoin(features, eq(features.id, sessions.featureId))
    .where(inArray(sessions.id, ids))
    .all()
  const workerRows = new Map(
    ctx.db
      .select({ id: workers.id, label: workers.label, kind: workers.kind })
      .from(workers)
      .where(inArray(workers.id, ids))
      .all()
      .map((w) => [w.id, w]),
  )
  const projectNames = new Map(ctx.db.select({ id: projects.id, name: projects.name }).from(projects).all().map((p) => [p.id, p.name]))
  const out: WorkingAgent[] = []
  for (const { s: raw, featureSlug, featureTitle, featureProject } of rows) {
    const s = rowToSession(raw)
    const projectId = featureProject ?? s.projectId
    if (!projectId) continue
    const events = hasThreadLog(s.id) ? foldedLog(s.id).events : []
    const since = events.findLast((e) => e.type === 'turn_started')?.at ?? s.createdAt ?? Date.now()
    const w = workerRows.get(s.id)
    let role: WorkingAgentRole
    let name: string
    if (s.kind === 'worker' && w) {
      role = w.kind === 'review' ? 'review' : 'worker'
      name = w.label
    } else if (s.kind === 'project') {
      role = 'orchestrator'
      name = threadName(s, events)
    } else if (s.kind === 'chat' && featureTitle) {
      role = 'lead'
      name = featureTitle
    } else continue
    out.push({
      threadId: s.id,
      role,
      name,
      featureId: s.featureId ?? null,
      featureSlug,
      featureTitle,
      projectId,
      projectName: projectNames.get(projectId) ?? projectId,
      since,
    })
  }
  return out.sort((a, b) => a.since - b.since)
}
