import {
  AskAnswer,
  QuestionAnswer,
  RouteInput,
  type RouteResult,
  type SessionRow,
  EPIC_COLORS,
  EPIC_ICON_IDS,
  Effort,
  modelRoster,
  workerPlacement,
  type DiffLine,
  type SlashCommand,
  type ThreadEntry,
  type ThreadEvent,
  type ThreadModels,
  type ThreadPage,
  type ThreadView,
  type UsageReport,
} from '@runcastle/core'
import * as z from 'zod'
import { kickoffFor, openingSummary, orchestratorThread } from '../../launcher/launcher'
import { GateError } from '../../errors'
import { NEW_CHAT_ENDED, OLD_DRIVE_CHAT_READ_ONLY, OLD_SIDE_CHAT_READ_ONLY, workFinished } from '../../threads/launch'
import { busyOf } from '../../services/busy'
import { getSessionRow, setSessionTitle } from '../../launcher/sessions'
import { rosterConfig } from '../../services/model-discovery'
import { featurePick, modelRunFor } from '../../services/model-settings'
import { getFeatureRow, projectForFeature, requireProjectById } from '../../services/repo'
import type { AppCtx } from '../../db/types'
import { threadMarkdown } from '../../threads/controls'
import { matchWorktreeFiles } from '../../threads/files'
import { setEpicLook } from '../../threads/epic-look'
import { hasThreadLog, loadThreadLog } from '../../threads/log'
import { ORCHESTRATOR_NAME } from '../../threads/naming'
import { threadModels } from '../../threads/model-catalog'
import { listThreads, loadList, loadProject, loadProjectsBehind, loadRunning, projectThreadEntry, threadCallOutput, threadCommands, threadEvents, threadFileDiff, threadPageRead, threadRow, threadView, workingAgents } from '../../threads/read'
import { agentHost, appendThreadEvent } from '../../threads/types'
import { driveWorkerBetweenDrives } from '../../workers/drive'
import { isHostReview } from '../../workers/review'
import { beforeWorkerTurn, getWorker, workerPrompted, workerTypedTo } from '../../workers/service'
import { clearWait, markSeen, waitOf } from '../../services/waits'
import { routeCard } from '../../services/routing'
import { answerQuestion } from '../../services/questions'
import { waitingQuestions, type WaitingQuestion } from '../../services/waiting-questions'
import { archiveEpics, completeEpics, type CompleteResult, dismissCloseOffer, reopenEpic, unarchiveEpics } from '../../services/epic-close'
import { epicTargetCarried, mergeEpicToMain, ORCHESTRATOR_NO_EPIC, setEpicTarget } from '../../services/epic-branch'
import type { EpicMainMerge } from '../../services/git'
import { publicProcedure, router } from '../context'

/**
 * Threads (chat-as-web-components; ADR-0015): every agent conversation, read
 * from runcastle's own log and driven through the agent host. A thread id is
 * its session row id.
 */

const threadId = z.object({ threadId: z.string() })

/** The feature's or the project's threads — exactly one of the two. */
const scope = z.union([z.object({ featureId: z.string() }), z.object({ projectId: z.string() })])

const image = z.object({
  name: z.string(),
  mimeType: z.string().regex(/^image\//),
  /** Base64, no `data:` prefix. */
  data: z.string().min(1),
})

/**
 * Whether typing in this chat starts its stopped agent
 * (the-agent-is-ready-when-you-send decision 8), finished work included: its
 * launch prepares a folder and reopens nothing (finished-chats-start-early-too
 * decisions 1, 2, 4). Not in a chat that takes no message, one whose folder is
 * still being cleaned up, or a finished worker whose own folder and branch are
 * gone. The host turns down the rest (never run, over the usage limit, already failed).
 */
function startsAsTheHumanTypes(ctx: AppCtx, row: SessionRow): boolean {
  if (row.kind === 'side' || row.kind === 'drive-fix' || row.kind === 'scenario' || row.newChatEndedAt !== undefined) return false
  if (busyOf(row.featureId ? { featureId: row.featureId } : { threadId: row.id })?.kind === 'cleaning') return false
  if (row.featureId && getFeatureRow(ctx, row.featureId).status === 'draft') return false
  if (row.kind !== 'worker') return true
  const worker = getWorker(ctx, row.id)
  if (driveWorkerBetweenDrives(ctx, row)) return false
  const settled = worker?.status === 'landed' || worker?.status === 'dropped' || workFinished(ctx, row)
  return !settled || (!!worker && workerPlacement(worker) === 'feature-folder' && !isHostReview(worker))
}

/**
 * A procedure on one thread, whose log is loaded before it runs, so reading a
 * long chat never holds up everything else (chats-never-get-stuck). Two calls on
 * one thread wait for the same load and go on in the order they came.
 */
const threadProcedure = publicProcedure.use(async ({ getRawInput, next }) => {
  const parsed = threadId.safeParse(await getRawInput())
  if (parsed.success) await loadThreadLog(parsed.data.threadId)
  return next()
})

export const threadRouter = router({
  /**
   * The header's thread list: every conversation thread of the feature (its
   * main chat, side threads, scenario and Fix-it chats) or of the project (its
   * chats, the preparation chat), finished ones included, newest first.
   * Terminal-era conversations are listed once per agent conversation, with
   * `readOnlyTranscript` until they are continued.
   */
  list: publicProcedure.input(scope).query(async ({ ctx, input }): Promise<ThreadEntry[]> => {
    await loadList(ctx, input)
    return listThreads(ctx, input)
  }),

  /** One project chat by id, a hidden routed New chat included: what opens it from its address or its feature's Details. */
  entry: threadProcedure
    .input(z.object({ projectId: z.string(), threadId: z.string() }))
    .query(({ ctx, input }): ThreadEntry | null => projectThreadEntry(ctx, input.projectId, input.threadId)),

  /**
   * Every agent working now on this machine, leads and workers together,
   * across every project, longest-running first: the sidebar foot's count and
   * list (no-worker-limit-and-the-foot-shows-everyone-working decisions 2, 4, 5).
   */
  working: publicProcedure.query(async ({ ctx }) => {
    await loadRunning(ctx)
    return workingAgents(ctx)
  }),

  /** A thread folded to what the column renders: the first paint, before `events` catches up. */
  view: threadProcedure.input(threadId).query(({ ctx, input }): ThreadView => threadView(ctx, input.threadId)),

  /**
   * The thread's log after `after` (all of it when omitted). The web folds it
   * with core's `foldThread`; a `{ kind: 'thread', threadId }` live signal says
   * when to read again. A terminal-era thread with no log answers with its
   * transcript's turns as `prompt` and `agent_text` events.
   */
  events: threadProcedure
    .input(threadId.extend({ after: z.number().int().optional() }))
    .query(({ ctx, input }): { events: ThreadEvent[] } => ({ events: threadEvents(ctx, input.threadId, input.after) })),

  /**
   * What opening a thread reads (chats-open-fast decision 4): its latest part,
   * or the part before `before` when scrolling up, cut at a message, with the
   * `seed` its fold starts from (null when the part is the thread's start).
   * New events then come by `events` after the last one held.
   */
  page: threadProcedure
    .input(threadId.extend({ before: z.number().int().optional() }))
    .query(({ ctx, input }): ThreadPage => threadPageRead(ctx, input.threadId, input.before)),

  /**
   * One file's diff lines in a changes card (chats-open-fast decision 5): the
   * turn end at index `at`, the file as the card names it. Null when they were
   * never kept.
   */
  fileDiff: threadProcedure
    .input(threadId.extend({ at: z.number().int(), path: z.string() }))
    .query(({ ctx, input }): { lines: DiffLine[] | null } => ({ lines: threadFileDiff(ctx, input.threadId, input.at, input.path) })),

  /**
   * What one tool call printed (chats-open-in-an-instant decision 1), as of the
   * event its row was sent with (`outputAt`). Null when there is none.
   */
  callOutput: threadProcedure
    .input(threadId.extend({ callId: z.string(), at: z.number().int() }))
    .query(({ ctx, input }): { output: string | null } => ({ output: threadCallOutput(ctx, input.threadId, input.callId, input.at) })),

  /** The commands and skills behind `/` (chats-open-in-an-instant decision 4), from the event a view names (`commandsAt`). */
  commands: threadProcedure
    .input(threadId.extend({ at: z.number().int() }))
    .query(({ ctx, input }): SlashCommand[] => threadCommands(ctx, input.threadId, input.at)),

  /**
   * Accept the open routing card (new-work-finds-its-own-home decisions 11-13):
   * every piece goes to its home at once, and the result says where the human lands.
   */
  route: publicProcedure.input(RouteInput).mutation(({ ctx, input }): Promise<RouteResult> => routeCard(ctx, input)),

  /** Send the human's message. Starts the agent when none runs; joins a running turn. */
  send: threadProcedure
    .input(
      threadId.extend({
        text: z.string(),
        images: z.array(image).max(20).optional(),
        model: z.string().optional(),
        effort: Effort.optional(),
        fast: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ promptId: string }> => {
      const { threadId: id, text, images, model, effort, fast } = input
      const row = threadRow(ctx, id)
      if (row.newChatEndedAt !== undefined) throw new GateError(NEW_CHAT_ENDED)
      if (row.kind === 'side') throw new GateError(OLD_SIDE_CHAT_READ_ONLY)
      if (row.kind === 'drive-fix' || row.kind === 'scenario') throw new GateError(OLD_DRIVE_CHAT_READ_ONLY)
      const between = driveWorkerBetweenDrives(ctx, row)
      if (between) throw new GateError(between)
      // A thread opened empty (New thread) is briefed ahead of the human's first
      // words, in the same prompt, so the agent answers once (decision 12).
      if (!row.ccSessionId && !hasThreadLog(id)) {
        const summary = openingSummary(row)
        await agentHost(ctx).prompt(
          id,
          { text: kickoffFor(ctx, row, { held: true }) },
          { source: 'runcastle', hold: true, ...(summary ? { display: { summary } } : {}) },
        )
      }
      if (row.kind === 'worker') await beforeWorkerTurn(ctx, id)
      const sent = await agentHost(ctx).prompt(
        id,
        { text, ...(images ? { images } : {}) },
        { source: 'human', ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(fast !== undefined ? { fast } : {}) },
      )
      if (row.kind === 'worker') workerTypedTo(ctx, id)
      return sent
    }),

  /**
   * The human began typing: start the chat's stopped agent now, so its start is
   * mostly over by the time they send (the-agent-is-ready-when-you-send). It is
   * sent nothing and shows nowhere. Never an error: where it would not help
   * (`startsAsTheHumanTypes`) `ok` is false and sending starts the agent as before.
   */
  ready: threadProcedure.input(threadId).mutation(({ ctx, input }): { ok: boolean } => {
    const row = getSessionRow(ctx, input.threadId)
    return { ok: !!row && startsAsTheHumanTypes(ctx, row) && agentHost(ctx).ready(row.id) }
  }),

  /**
   * When what this chat waits on the human for began, or null: an open chat
   * tells `seen` again when it moves, so a need runcastle raises on a chat the
   * human is reading (the quiet alert, a failed wake) never dots it.
   */
  need: threadProcedure.input(threadId).query(({ ctx, input }): { since: number } | null => {
    const need = waitOf(ctx, input.threadId)
    return need ? { since: need.since } : null
  }),
  /**
   * The human has this chat on screen (dots-go-when-you-ve-seen-them decisions
   * 5, 6): what it waits on them for is seen, so its dots go up the tree. It
   * answers nothing: the need stands until the agent or the human ends it.
   */
  seen: threadProcedure.input(threadId).mutation(({ ctx, input }): { ok: boolean } => ({ ok: markSeen(ctx, input.threadId) })),

  /** Stop the running turn (Stop, Esc). */
  stop: threadProcedure.input(threadId).mutation(async ({ ctx, input }): Promise<{ ok: true }> => {
    const row = threadRow(ctx, input.threadId)
    // The human's Stop answers what the chat waited on them for (needs-you decisions 7, 10).
    clearWait(ctx, row.id, 'stopped')
    if (row.kind === 'worker') workerPrompted(ctx, row.id)
    await agentHost(ctx).cancel(input.threadId)
    return { ok: true }
  }),

  /** Answer the open approval or question. */
  answer: threadProcedure
    .input(threadId.extend({ askId: z.string(), answer: AskAnswer }))
    .mutation(async ({ ctx, input }): Promise<{ ok: true }> => {
      threadRow(ctx, input.threadId)
      await agentHost(ctx).answer(input.threadId, input.askId, input.answer)
      return { ok: true }
    }),

  /**
   * Answer, skip or re-answer a question the agent pushed
   * (questions-arrive-while-the-agent-works decisions 4, 6, 7): the agent is
   * told at once. Refused for a question the agent removed; the same answer
   * again changes nothing.
   */
  /**
   * Every open pushed question of a project, or of every open project when no
   * project is given: the one queue (one-queue-for-every-waiting-question).
   */
  waitingQuestions: publicProcedure
    .input(z.object({ projectId: z.string().optional() }))
    .query(async ({ ctx, input }): Promise<WaitingQuestion[]> => {
      await (input.projectId !== undefined ? loadProject(ctx, input.projectId) : loadProjectsBehind(ctx))
      return waitingQuestions(ctx, input.projectId)
    }),

  answerQuestion: threadProcedure
    .input(threadId.extend({ questionId: z.string(), answer: QuestionAnswer }))
    .mutation(({ ctx, input }): Promise<{ changed: boolean; delivered: boolean }> => answerQuestion(ctx, input)),

  /**
   * The project's one lasting orchestrator chat (one-lasting-orchestrator-chat
   * decision 1): made on the first ask, the same one after. Nothing starts until
   * its first message. A feature's new threads are workers
   * (`worker.startUnassigned`, interactive-workers decision 7); side chats are retired.
   */
  new: publicProcedure.input(scope).mutation(async ({ ctx, input }): Promise<{ threadId: string }> => {
    if ('featureId' in input) {
      throw new GateError('a feature takes no side chats any more — start a worker with "+" on the feature instead')
    }
    const row = await orchestratorThread(ctx, requireProjectById(ctx, input.projectId))
    return { threadId: row.id }
  }),

  // ---- controls (ticket 5) ----

  /**
   * The composer's model controls: the runtime's one catalog, the same list
   * before, while and after its agent runs, and the model the thread is on. A
   * chat nobody has started yet (a feature's main chat, a new orchestrator
   * chat) is asked for by where it would start, and is on the
   * model runcastle would start it on.
   */
  models: threadProcedure
    .input(z.union([threadId, z.object({ featureId: z.string() }), z.object({ projectId: z.string(), kind: z.enum(['project']) })]))
    .query(({ ctx, input }): ThreadModels => {
      if ('threadId' in input) {
        threadRow(ctx, input.threadId)
        return agentHost(ctx).models(input.threadId)
      }
      let start
      if ('featureId' in input) {
        // A feature's chat starts on the epic's pick before its row (decision 8).
        const feature = getFeatureRow(ctx, input.featureId)
        start = modelRunFor(ctx, 'chat', projectForFeature(ctx, feature), featurePick(feature))
      } else {
        start = modelRunFor(ctx, input.kind, requireProjectById(ctx, input.projectId))
      }
      const offered = threadModels(start.runtime, modelRoster(rosterConfig(ctx)), start.id)
      // It starts on its row's effort and fast mode where the table sets them (decision 18).
      const effort = start.effort ?? offered.effort
      return { ...offered, ...(effort ? { effort } : {}), ...(start.fast !== undefined ? { fast: start.fast } : {}) }
    }),

  /** Change the model, effort and fast mode the next message runs on. */
  setModel: threadProcedure
    .input(threadId.extend({ model: z.string(), effort: Effort.optional(), fast: z.boolean().optional() }))
    .mutation(async ({ ctx, input }): Promise<{ ok: true }> => {
      const { threadId: id, model, effort, fast } = input
      threadRow(ctx, id)
      await agentHost(ctx).setConfig(id, { model, ...(effort ? { effort } : {}), ...(fast !== undefined ? { fast } : {}) })
      return { ok: true }
    }),

  /** Rewind to just before `promptId` and send `text` in its place. `undoFiles` is honoured on Claude only. */
  edit: threadProcedure
    .input(threadId.extend({ promptId: z.string(), text: z.string().min(1), undoFiles: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }): Promise<{ promptId: string }> => {
      threadRow(ctx, input.threadId)
      const host = agentHost(ctx)
      await host.fork(input.threadId, input.promptId, { into: 'same', undoFiles: input.undoFiles })
      return host.prompt(input.threadId, { text: input.text }, { source: 'human' })
    }),

  /** A new project chat carrying the conversation up to (and including) the turn of `promptId`; a feature's chat is not branched (its other conversations are workers). */
  branch: threadProcedure.input(threadId.extend({ promptId: z.string() })).mutation(({ ctx, input }): Promise<{ threadId: string }> => {
    threadRow(ctx, input.threadId)
    return agentHost(ctx).fork(input.threadId, input.promptId, { into: 'new' })
  }),

  /** Compact the conversation (the context meter's Compact now). Refused while a turn runs. */
  compact: threadProcedure.input(threadId).mutation(async ({ ctx, input }): Promise<{ ok: true }> => {
    threadRow(ctx, input.threadId)
    await agentHost(ctx).compact(input.threadId)
    return { ok: true }
  }),

  /** The account's usage limits and plan (the context meter's popover). */
  usage: threadProcedure.input(threadId).query(({ ctx, input }): Promise<UsageReport> => {
    threadRow(ctx, input.threadId)
    return agentHost(ctx).usage(input.threadId)
  }),

  /** The worktree's files for `@`, matching `query` (fuzzy), at most `limit`. */
  files: threadProcedure
    .input(threadId.extend({ query: z.string().default(''), limit: z.number().int().min(1).max(50).default(8) }))
    .query(({ ctx, input }): Promise<string[]> => matchWorktreeFiles(threadRow(ctx, input.threadId).worktreePath, input.query, input.limit)),

  rename: threadProcedure.input(threadId.extend({ title: z.string().min(1).max(200) })).mutation(({ ctx, input }): { ok: true } => {
    const row = threadRow(ctx, input.threadId)
    if (row.orchestrator) throw new GateError(ORCHESTRATOR_NO_EPIC)
    // An ended New chat stays as it was: a name would read as an open epic's.
    if (row.newChatEndedAt !== undefined) throw new GateError(NEW_CHAT_ENDED)
    setSessionTitle(ctx, input.threadId, input.title)
    appendThreadEvent(input.threadId, { type: 'title', title: input.title, renamed: true })
    return { ok: true }
  }),

  /**
   * "Colour and icon…" on an epic (epics-that-look-alive decision 3): set its
   * colour, its icon, or both. An icon set here is the human's, which the
   * orchestrator's `name_epic` never changes again. Emits an event, so the
   * lists read it at once.
   */
  setLook: threadProcedure
    .input(threadId.extend({ color: z.enum(EPIC_COLORS).optional(), icon: z.enum(EPIC_ICON_IDS).optional() }))
    .mutation(({ ctx, input }): Pick<ThreadEntry, 'color' | 'icon' | 'iconByHuman'> =>
      setEpicLook(ctx, input.threadId, {
        ...(input.color ? { color: input.color } : {}),
        ...(input.icon ? { icon: input.icon } : {}),
      }),
    ),

  // ---- an epic's lifecycle (close-and-delete-epics; an-epic-has-its-own-branch decisions 3, 8, 9) ----

  /**
   * "Merge to main": the epic's branch merged into main in the human's
   * checkout; the epic stays open. A drive holding the slot refuses it (an
   * error); uncommitted files it would touch answer `kind: 'dirty'` with them;
   * a conflict is aborted and answers `kind: 'conflict'`. Nothing ahead of main
   * answers `merged: false`.
   */
  mergeToMain: threadProcedure.input(threadId).mutation(({ ctx, input }): Promise<EpicMainMerge> => mergeEpicToMain(ctx, input.threadId)),

  /**
   * What pointing the epic at `branch` brings along: commits its current
   * target gave it that `branch` lacks (an-epic-names-its-real-target decision 4).
   * `carried` null when the current target no longer exists.
   */
  targetCarried: publicProcedure
    .input(z.object({ threadId: z.string(), branch: z.string().min(1) }))
    .query(({ ctx, input }) => epicTargetCarried(ctx, input.threadId, input.branch)),

  /** Change the branch the epic merges into, and wake its agent to bring it in (decisions 1, 6). */
  setTarget: publicProcedure
    .input(z.object({ threadId: z.string(), branch: z.string().min(1) }))
    .mutation(({ ctx, input }) => setEpicTarget(ctx, input.threadId, input.branch)),

  /**
   * Complete epics: from an epic's menu, the All epics selection bar or the
   * Complete card. Refused, with none completed, while any is blocked (one of
   * its features in progress, or its agent working). Each merges what is left
   * to main, then closes and its branch and folder go; a refused merge answers
   * `ok: false` as `mergeToMain` does, with the epic it stopped at.
   */
  complete: publicProcedure
    .input(z.object({ threadIds: z.array(z.string()).min(1) }))
    .mutation(({ ctx, input }): Promise<CompleteResult> => completeEpics(ctx, input.threadIds)),

  /** Open a completed epic again ("Reopen"). */
  reopen: threadProcedure.input(threadId).mutation(({ ctx, input }): { ok: true } => {
    reopenEpic(ctx, input.threadId)
    return { ok: true }
  }),

  /**
   * Archive epics: hidden from the sidebar and from routing, kept whole (branch,
   * folder, features, drafts, chat). Refused, with none archived, while any is blocked.
   */
  archive: publicProcedure
    .input(z.object({ threadIds: z.array(z.string()).min(1) }))
    .mutation(({ ctx, input }): { archived: string[] } => archiveEpics(ctx, input.threadIds)),

  /** Bring archived epics back to the sidebar ("Unarchive"). */
  unarchive: publicProcedure
    .input(z.object({ threadIds: z.array(z.string()).min(1) }))
    .mutation(({ ctx, input }): { unarchived: string[] } => unarchiveEpics(ctx, input.threadIds)),

  /** "Not now" on the close offer's card: the card goes until the epic's agent offers again. */
  dismissCloseOffer: threadProcedure.input(threadId).mutation(({ ctx, input }): { ok: true } => {
    dismissCloseOffer(ctx, input.threadId)
    return { ok: true }
  }),

  /** The thread as Markdown, for Copy / Save. */
  export: threadProcedure.input(threadId).query(({ ctx, input }): { markdown: string } => {
    const row = threadRow(ctx, input.threadId)
    const view = threadView(ctx, input.threadId)
    return { markdown: threadMarkdown(view, row.orchestrator ? ORCHESTRATOR_NAME : (row.title ?? view.title ?? 'Thread')) }
  }),
})
