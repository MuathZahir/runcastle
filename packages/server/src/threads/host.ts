import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk/unstable'
import {
  BACKGROUND_WINDOW_MS,
  contextUsed,
  DEFAULT_RUNTIME,
  foldThread,
  isUsageLimitNotice,
  isUsageLimitText,
  lastAnsweredModel,
  lastPickedModel,
  liveEvents,
  modelRoster,
  newId,
  TurnEnd,
  USAGE_LIMIT_WHY,
  type AgentRuntime,
  type Ask,
  type AskAnswer,
  type Attachment,
  type BackgroundTask,
  type CompactTrigger,
  type Effort,
  type FileChange,
  type PromptDisplay,
  type SessionRow,
  type ThreadEvent,
  type ThreadEventBody,
  type ThreadModels,
  type UsageReport,
  rosterLabel,
} from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import type { AcpLaunchSpec } from '../launcher/runtimes/types'
import {
  clearLimitHold,
  createSessionRow,
  getLimitHold,
  getSessionRow,
  listLimitHolds,
  markAgentWorking,
  markAwaitingInput,
  markSessionEnded,
  markSessionLive,
  publishTurn,
  setLimitHold,
  setSessionModel,
  setSessionTitle,
} from '../launcher/sessions'
import { OWN_GROUP, stopProcessTree } from '../pty/kill-tree'
import { emitForSession } from '../services/events'
import { rosterConfig } from '../services/model-discovery'
import { releaseFolder } from '../services/prepared-folders'
import { clearSentMemory } from '../mcp/sent-memory'
import { tryGetFeature } from '../services/repo'
import { setWait } from '../services/waits'
import { envInt } from '../util/env-int'
import { gitCause } from '../util/failure-line'
import { runcastleVersion } from '../version'
import {
  catalogFromOptions,
  configRequests,
  forkAtMeta,
  lastAgentMessageId,
  offersModel,
  threadMarkdown,
  turnEndIndex,
  type ConfigChoice,
} from './controls'
import { claudeTranscriptOnDisk, readClaudeUsage, readCodexRateLimits, rewindClaudeFiles } from './side-channels'
import { claudeUsageReport, codexUsageReport, formatResets, limitLiftsAt, limitStandsUntil } from './usage'
import {
  backgroundAgents,
  backgroundTasks,
  codexSubagents,
  sameWork,
  CLAUDE_SDK_MESSAGE_METHOD,
  createUpdateMapper,
  elicitationAnswer,
  elicitationQuestions,
  fileChanges,
  modelEvent,
  rfdSubagentMessage,
  toolCallOf,
  thoughtMark,
  toolDiffs,
  wentIdle,
  type ToolDiff,
} from './acp-map'
import { elicitationAsk, formContent, formLines, unsupportedLine } from './elicitation'
import { permissionAnswer } from './permission-policy'
import { forgetWorktreeFiles } from './files'
import { saveThreadImage } from './images'
import { workerStallBounds, workerTurnSlot } from '../workers/service'
import { acpLaunchFor, resolvedThreadRun, settlePreparedFolder } from './launch'
import { threadLifecycle } from './lifecycle'
import { assignEpicColor } from './epic-look'
import { appendThreadEvent, findLastThreadEvent, flushThreadLog, readThreadEvents, seedThreadLog } from './log'
import { adapterLists, catalogEntry, labelKey, LONG_CONTEXT, readModelCatalog, threadModels, writeModelCatalog } from './model-catalog'
import { namesItsSubject, runtimeMayName, threadAbout, threadName } from './naming'
import { seedFromTranscript } from './read'
import type { AgentHost, PromptInput, PromptOptions, StopReason } from './types'
import { snapshotWorktree, worktreeChanges, worktreeRelative, type WorktreeSnapshot } from './worktree-changes'

/**
 * The agent host (chat-as-web-components; ADR-0015): owns every running agent
 * connection, one ACP adapter process per running thread, and turns all of it
 * into the thread's log. The process is the host's concern only — a thread is
 * its log, a process starts on the first prompt and stops when idle, and the
 * human never sees either happen except as "starting…". A stopped thread's
 * process may also be started ahead of its prompt, as the human types one
 * ({@link Host.ready}): it is kept apart, unseen, until a prompt takes it over.
 *
 * The log is written in the order core's `foldThread` reads it: the prompt,
 * the process starting and running, the turn starting, what the agent did and
 * asked, and the turn's end.
 */

/** A running agent process, as the host drives it. */
export interface AgentProcess {
  /** What the host's ACP client connects to: the adapter's stdio, or (in tests) an in-process agent. */
  target: acp.Stream | acp.AgentApp
  /** Resolves when the process exits, for whatever reason, with the tail of its stderr. */
  exited: Promise<{ stderr: string }>
  /**
   * End the process and everything it started, resolving once they are gone (or
   * forced and still not gone, which is logged). `graceMs` is how long it may
   * take to quit when asked before it is forced.
   */
  kill(opts?: { graceMs?: number }): Promise<void>
  /** The permission mode the session runs in: told as it opens, and each time the agent reports a change. */
  onMode?: (modeId: string) => void
}

/** Starts the agent process a launch describes. */
export type AgentTransport = (spec: AcpLaunchSpec, row: SessionRow) => AgentProcess | Promise<AgentProcess>

export interface AgentHostDeps {
  ctx: AppCtx
  /** How a process starts; the adapter as a child process by default. */
  transport?: AgentTransport
  /** How a thread's launch is described; its runtime's `acpLaunch` by default. `early`: it starts as the human types ({@link AgentHost.ready}). */
  launch?: (ctx: AppCtx, row: SessionRow, early?: boolean) => Promise<AcpLaunchSpec>
  /** What a finished chat's folder, prepared for an early start, goes through: `settle` as a message takes the start over, `release` once its process is gone without one. */
  preparedFolders?: { settle: (ctx: AppCtx, row: SessionRow) => Promise<void>; release: (threadId: string) => Promise<void> }
  /** How long a process with no turn and no open ask lives on. */
  idleMs?: number
  /** What the rest of the server does as a thread's process starts, works and stops. */
  lifecycle?: ThreadLifecycle
  /** Where a runtime's account usage limits are read; see `side-channels.ts`. */
  readUsage?: (runtime: AgentRuntime) => Promise<unknown>
  /** How Claude Code's file checkpoints are rewound, resolving to the files it restored; see `side-channels.ts`. */
  rewindFiles?: (input: { sessionId: string; cwd: string; text: string; occurrence: number }) => Promise<string[]>
  /** How long a turn the agent started by itself may go quiet before it counts as over, on a runtime that does not say. */
  selfTurnQuietMs?: number
  /** Whether the runtime's own record of a conversation is known to be on disk; see `side-channels.ts`. */
  conversationOnDisk?: (runtime: AgentRuntime, conversationId: string) => boolean
  /** How long after a usage limit's reset runcastle's stopped message goes again; {@link USAGE_RESET_GRACE_MS} by default. */
  usageResetGraceMs?: number
  /** How long a chat the usage limit stopped waits to be tried again when runcastle cannot tell when it resets; {@link USAGE_RETRY_MS} by default. */
  usageRetryMs?: number
  /** How long background work counts after a turn ends; {@link BACKGROUND_WINDOW_MS} by default. */
  backgroundWindowMs?: number
  /**
   * What a thread's turn must wait for before it runs: today only a worker on
   * an account whose usage limit holds it (there is no limit on agents working
   * at once: no-worker-limit-and-the-foot-shows-everyone-working decision 1).
   * Resolves, maybe later, with a release the host calls as the turn ends.
   * Undefined for a thread that waits for nothing. `withdraw` aborts when the
   * turn ends before it may start (a cancel, a stop).
   */
  turnSlot?: (row: SessionRow, withdraw: AbortSignal) => Promise<() => void> | undefined
  /**
   * The bounds a thread's prompted turn is watched with (burns-become-workers
   * decision 9), undefined for a thread nobody watches: a turn silent past
   * `silenceMs` with no tool call open, or with one tool call open past
   * `commandMs`, is cancelled and ends as an error that says it stalled.
   */
  stallBounds?: (row: SessionRow) => StallBounds | undefined
  /** The bounds of a turn the agent started by itself; {@link SELF_TURN_STALL} by default. */
  selfTurnStall?: StallBounds
  /** How long a start may take; {@link START_LIMIT_MS} by default. */
  startLimitMs?: number
  /** When a feature lead is compacted at a quiet moment; {@link AUTOCOMPACT} by default. */
  autoCompact?: Partial<AutoCompactPolicy>
}

/**
 * The server's own reactions to a thread's process, beside the log: the
 * launcher's briefing, the timeline's events and what a session's end has
 * always done (see `threads/lifecycle.ts`). Every hook is best effort.
 */
export interface ThreadLifecycle {
  /** Text sent after the first prompt of a newly started process (a resumed main chat's fresh state header). */
  opening?(row: SessionRow): string | undefined
  /** The briefing a new conversation of the row's kind opens with, for a thread whose conversation had to start over. */
  briefing?(row: SessionRow): string | undefined
  /** The process runs; `source` is who sent the prompt that started it. */
  started?(row: SessionRow, source: PromptOptions['source']): void
  /**
   * A turn ended, how it ended (`end`); `source` is who sent the prompt it answered,
   * or `agent` for a turn the agent started by itself (a background command finished).
   * Never a compaction's turn, which moves nothing.
   */
  turnEnded?(row: SessionRow, source: PromptOptions['source'] | 'agent', end: TurnEnding): void
  /** The human sent a message to the thread. */
  humanPrompted?(row: SessionRow): void
  /** The process stopped, with who started it. */
  stopped?(row: SessionRow, reason: StopReason, startedBy: PromptOptions['source']): void
  /** An ask of `kind` opened, and the agent waits on the human mid-turn. */
  askOpened?(row: SessionRow, kind: Ask['kind']): void
  /** The human answered the open ask (or the page a link ask opened finished), and the agent goes on. */
  askAnswered?(row: SessionRow): void
}

/** How a turn ended, as the lifecycle hears it: why, and the agent's error when it failed. */
export interface TurnEnding {
  reason: TurnEnd
  error?: string
  /** Background commands or subagents still run as it ends: the agent may start a turn by itself when they finish. */
  background?: boolean
  /** Subagents among them, which the host lets run with no time limit (unlike commands' window). */
  subagents?: boolean
  /** The account's usage limit stopped it, however it ended: the chat is held for the reset, and the turn failed at nothing of its own. */
  usageLimit?: boolean
  /** A prompt already waits to run next: the thread is not done, whatever this turn left. */
  queued?: boolean
}

/** How long a watched turn may show no progress ({@link AgentHostDeps.stallBounds}). */
export interface StallBounds {
  /** No agent output, and no tool call open, for this long. */
  silenceMs: number
  /** One tool call open for this long. */
  commandMs: number
  /**
   * Count `commandMs` from the agent's last output instead of from when the
   * call opened, and hold it for background work too: a chat's command or
   * helper may run for hours as long as something is heard of it.
   */
  sinceOutput?: boolean
  /** How long a stalled turn's agent has to end it after its cancel before its process is killed; {@link STALL_KILL_GRACE_MS} by default. */
  killGraceMs?: number
}

/** How long a stalled turn's agent has to honour its cancel before runcastle kills its process. */
export const STALL_KILL_GRACE_MS = 60_000

/**
 * A chat turn's stall bounds (chats-never-get-stuck): nothing from the agent
 * for half an hour, or for an hour while a command or a helper runs. A worker's
 * are tighter, and its lead's to retry (`WORKER_STALL`).
 */
export const CHAT_STALL: StallBounds = { silenceMs: 30 * 60_000, commandMs: 60 * 60_000, sinceOutput: true }

/**
 * When a turn the agent started by itself, on a runtime that says when it goes
 * idle, is over though that never came. Ending it stops nothing: what the
 * agent says next opens another.
 */
export const SELF_TURN_STALL: StallBounds = { silenceMs: 10 * 60_000, commandMs: 60 * 60_000, sinceOutput: true }

/** How long a process may take to open before its start counts as failed, and its message waits for the next. */
export const START_LIMIT_MS = 10 * 60_000

/** codex-acp's hook-trust extension: the session's hooks, and trusting them. */
const CODEX_HOOKS_LIST = '_codex/hooks/list'
const CODEX_HOOKS_TRUST = '_codex/hooks/trust'

interface CodexHook {
  key: string
  currentHash: string
  trustStatus?: string
}

const readUsageOf = (runtime: AgentRuntime): Promise<unknown> => (runtime === 'codex' ? readCodexRateLimits() : readClaudeUsage())

/** Claude's transcripts are looked for; a Codex conversation's record is not, so its adapter's word stands. */
const conversationOnDiskOf = (runtime: AgentRuntime, conversationId: string): boolean => runtime === 'claude-code' && claudeTranscriptOnDisk(conversationId)

/** The account each adapter pushes (`_auth/status_update`), which names the plan. */
const AUTH_STATUS_METHOD = '_auth/status_update'

/**
 * What a thread's next start, or its next prompt, does differently after an
 * edit, a branch or a held prompt. Kept on disk beside the log, since a branch
 * may wait for its first message across restarts.
 * - `open`: instead of loading the row's conversation, fork `from` at the agent
 *   message `messageId`, or (`fresh`) start a new conversation.
 * - `preface`: said to the agent ahead of the next prompt's words, when the
 *   conversation could not be forked where the thread now stands.
 * - `held`: prompts held for the next one (`PromptOptions.hold`), said after the
 *   preface and before the next prompt's words, oldest first.
 */
interface PendingFork {
  open?: { from: string; messageId: string } | 'fresh'
  preface?: string
  held?: { id: string; text: string }[]
}

const pendingForkPath = (threadId: string): string => join(sessionDir(threadId), 'fork.json')

function readPendingFork(threadId: string): PendingFork {
  try {
    return JSON.parse(readFileSync(pendingForkPath(threadId), 'utf8')) as PendingFork
  } catch {
    return {}
  }
}

function writePendingFork(threadId: string, fork: PendingFork): void {
  const path = pendingForkPath(threadId)
  if (!fork.open && fork.preface === undefined && !fork.held?.length) {
    if (existsSync(path)) rmSync(path)
    return
  }
  mkdirSync(sessionDir(threadId), { recursive: true })
  writeFileSync(path, JSON.stringify(fork))
}

/**
 * Decision 7: an idle agent process is stopped quietly after half an hour.
 * `RUNCASTLE_IDLE_STOP_MS` shortens it for a scratch install that has to watch
 * an idle compaction happen (lead-chats-stay-small).
 */
export const IDLE_STOP_MS = envInt('RUNCASTLE_IDLE_STOP_MS', 30 * 60_000) || 30 * 60_000

/**
 * Lead chats stay small (lead-chats-stay-small decisions 6, 9): a feature lead
 * whose context is above {@link AUTOCOMPACT_MIN_TOKENS} is compacted after its
 * self-planning run, before its idle process stops, and before a turn that
 * follows more than {@link AUTOCOMPACT_RESUME_GAP_MS} of quiet. Each is set for
 * the install by its env var, `0` turning it off (the floor turns them all off).
 */
export const AUTOCOMPACT_MIN_TOKENS = envInt('RUNCASTLE_AUTOCOMPACT_MIN_TOKENS', 150_000)
export const AUTOCOMPACT_RESUME_GAP_MS = envInt('RUNCASTLE_AUTOCOMPACT_RESUME_GAP_MS', 55 * 60_000)
export const AUTOCOMPACT_AFTER_PLANNING = envInt('RUNCASTLE_AUTOCOMPACT_AFTER_PLANNING', 1) > 0
export const AUTOCOMPACT_WHILE_IDLE = envInt('RUNCASTLE_AUTOCOMPACT_WHILE_IDLE', 1) > 0

/** When the host compacts a feature lead by itself; see {@link AUTOCOMPACT_MIN_TOKENS}. */
export interface AutoCompactPolicy {
  /** The context size above which a lead is compacted; 0: never. */
  minTokens: number
  /** How long a lead's quiet must have lasted for its next turn to be preceded by a compaction; 0: never. */
  resumeGapMs: number
  afterPlanning: boolean
  whileIdle: boolean
}

export const AUTOCOMPACT: AutoCompactPolicy = {
  minTokens: AUTOCOMPACT_MIN_TOKENS,
  resumeGapMs: AUTOCOMPACT_RESUME_GAP_MS,
  afterPlanning: AUTOCOMPACT_AFTER_PLANNING,
  whileIdle: AUTOCOMPACT_WHILE_IDLE,
}

/**
 * How long a turn the agent started by itself (Claude Code answering a finished
 * background command) may go quiet before it is over, on a runtime with no
 * signal for its end. Claude's own signal is its session going idle.
 */
export const SELF_TURN_QUIET_MS = 30_000

/** How long after a usage limit's reported reset a stopped chat is woken (agents-are-woken-only-when-it-matters decision 25). */
export const USAGE_RESET_GRACE_MS = 60_000

/**
 * How long a chat the usage limit stopped waits before it is tried again when
 * runcastle cannot tell when the limit resets, or when it was woken and hit the
 * limit again (a-usage-limit-never-strands-work decisions 3, 4).
 */
export const USAGE_RETRY_MS = 5 * 60_000

/** How often a held chat is tried again, in words: "5 minutes", "1 minute", "30 seconds". */
function everyText(ms: number): string {
  const [n, unit] = ms >= 60_000 ? [Math.round(ms / 60_000), 'minute'] : [Math.max(1, Math.round(ms / 1000)), 'second']
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

/** What a held chat says the first time a wake finds the limit still standing (decision 4); later tries are silent. */
const notLiftedYet = (wakeAt: number): string => `The limit has not lifted yet. Runcastle tries again at ${formatResets(new Date(wakeAt))}.`

/** What wakes a chat the usage limit stopped, once it has reset; what was held rides ahead of it. */
export const USAGE_RESET_LINE = '[runcastle] The usage limit has reset. Carry on where you were.'

/** The setting a usage-limit notice offers (decision 25). */
const CARRY_ON_SETTING = { page: 'general', field: 'carryOnAfterLimit', phrase: 'carry on by itself' } as const

/** How long a runtime's usage read answers every thread before the account is asked again. */
const USAGE_FRESH_MS = 60_000

/** What the thread says when the conversation on record is gone and a new one starts in its place. */
const LOST_CONVERSATION = 'Started a new conversation — the earlier one could not be found'

/** What the lead hears ahead of its next prompt after the human stopped its self-planning run. */
const PLANNING_HALTED_PREFACE =
  '[runcastle] The human stopped your automatic planning run before it finished: planning was stopped by the human, so the plan may be incomplete.'

/** What the thread says after the human stopped its self-planning run, and how it goes on. */
const PLANNING_HALTED_NOTICE = 'Planning stopped. Send a message to pick it up with the lead.'

/** What the thread says when its agent process dies with nothing human-readable on its stderr. */
const CRASHED = 'The agent stopped unexpectedly. Your next message restarts it.'

/**
 * What the thread says ahead of the files a rewind with undo left as they are:
 * Claude Code's checkpoints cover only its edit tools, and restoring a shell
 * command's changes ourselves could wipe the human's own edits.
 */
const NOT_UNDONE = 'Left as they are — changed outside the agent’s edit tools, so not undone:'

/** What the thread says when the agent could not start and the adapter's error has nothing human-readable. */
const COULD_NOT_START = 'The agent could not start. Your next message tries again.'

/** Why the agent could not start, when the conversation on record is on disk but would not reopen: nothing replaced it. */
const NOT_REOPENED = 'this conversation would not reopen. It is still on disk and nothing replaced it; your next message tries again.'

/** How much of a crashed adapter's stderr is kept: it goes to the session dir's {@link STDERR_LOG}, not the thread. */
const STDERR_TAIL = 2000

/**
 * How long a server shutdown lets each agent quit before forcing it: short of the
 * shutdown's own 5s budget, so the force lands before the server exits.
 */
const SHUTDOWN_GRACE_MS = 3000
const STDERR_LOG = 'agent-stderr.log'

/** Updates a `session/load` replays from history, which the log already holds. */
const REPLAYED = new Set(['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan', 'subagent_update'])

/** Updates that are the agent doing a turn's work: with no turn running, the agent started one itself. */
const TURN_OUTPUT = new Set(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan', 'subagent_update'])

/**
 * Whether an update with no turn running means the agent started one. A note
 * that a helper is done is not that: claude-agent-acp says it again for every
 * old helper just after a conversation loads, and nothing follows it.
 */
function opensTurn(update: acp.SessionUpdate): boolean {
  if (update.sessionUpdate !== 'subagent_update') return TURN_OUTPUT.has(update.sessionUpdate)
  return update.state?.state === 'running' || update.state?.state === 'requires_action'
}

/** The adapter's messages as the ACP client reads them: subagents in the RFD's form ({@link rfdSubagentMessage}). */
function inRfdForm(stream: acp.Stream): acp.Stream {
  return { writable: stream.writable, readable: stream.readable.pipeThrough(new TransformStream({ transform: (m, out) => out.enqueue(rfdSubagentMessage(m)) })) }
}

/** The adapter's steering extension (`InitializeResponse._meta.steering`). */
const STEER_METHOD = '_session/steering'

/**
 * The compaction command. Both adapters take it as a prompt: claude-agent-acp
 * hands it to Claude Code as its slash command, codex-acp runs it as its own
 * `compact` command (`thread/compact/start`).
 */
const COMPACT_COMMAND = '/compact'

/**
 * The compaction runcastle sends a lead by itself (decision 10). Claude Code
 * takes instructions after its command — what the summary must keep, where the
 * rest is, and to re-read the record first (decision 15); Codex's command takes
 * none, so it compacts plainly.
 */
export function autoCompactCommand(runtime: AgentRuntime, slug: string | undefined): string {
  if (runtime === 'codex') return COMPACT_COMMAND
  const docs = slug ? `docs/features/${slug}/` : "the feature's docs"
  return [
    COMPACT_COMMAND,
    'Keep in the summary: what you are waiting on (the human, a round, a drive, a review);',
    "the human's latest words, and anything agreed with them but not yet written down;",
    'the work in progress and its uncommitted files.',
    `Every settled decision is already in ${docs} (brief.md; an older feature's decisions.md and spec.md), so the summary need not repeat them.`,
    'After this compaction, your first move is to call the runcastle MCP tool get_feature_context before acting.',
  ].join(' ')
}

/**
 * An orchestrator chat's compaction (agents-are-woken-only-when-it-matters
 * decision 26): what to keep, and that the record — the portfolio and each held
 * feature's brief, which carries its cut's working agreement — is re-read after.
 */
export function orchestratorCompactCommand(runtime: AgentRuntime): string {
  if (runtime === 'codex') return COMPACT_COMMAND
  return [
    COMPACT_COMMAND,
    'Keep in the summary: which features you hold and what each waits on;',
    "the human's latest words, and anything agreed with them but not yet written into a brief;",
    'what you were in the middle of.',
    "Each cut's working agreement is in its features' briefs, so the summary need not repeat them.",
    'After this compaction, your first move is to call the runcastle MCP tool get_project_context and read the briefs of the features you hold before acting.',
  ].join(' ')
}

/** What a self-planning run's elicitations are answered with: nobody is there to answer them. */
const UNATTENDED_LINE = { what: 'Declined', answer: 'nobody is watching this run', denied: true }

/** Each ask's kind, said in a refused answer's error. */
const ASK_NOUN: Record<Ask['kind'], string> = { question: 'a question', form: 'a form', link: 'a link' }

/** The adapter as a child process speaking ACP on its stdio. */
export const spawnAdapter: AgentTransport = (spec, row) => {
  const env: Record<string, string | undefined> = { ...process.env, ...spec.env }
  for (const name of spec.envScrub) delete env[name]
  // Off Windows the adapter leads its own process group, so a stop reaches
  // `claude`/`codex` and everything they started; on Windows `detached` would
  // open a console, and `taskkill /T` walks the tree instead.
  const group = OWN_GROUP
  const child = spawn(spec.command, spec.args, { cwd: row.worktreePath, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: group })
  let stderr = ''
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL)
  })
  const exited = new Promise<{ stderr: string }>((resolve) => {
    child.once('exit', () => resolve({ stderr }))
    child.once('error', (err) => resolve({ stderr: `${stderr}${err.message}` }))
  })
  return {
    target: acp.ndJsonStream(Writable.toWeb(child.stdin) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>),
    exited,
    kill: async (opts) => {
      if (child.pid === undefined) return
      // On Windows a pid whose process exited may already be someone else's: never taskkill it.
      if (!group && child.exitCode !== null) return
      // Ask first: the adapter shuts down (and closes its runtime) on stdin EOF.
      try {
        child.stdin.end()
      } catch {
        // Already closed.
      }
      // Its group can outlive it (a runtime still shutting down), so a POSIX stop runs even once it has exited.
      await stopProcessTree(child.pid, { group, label: `adapter ${row.id}`, ...(opts?.graceMs !== undefined ? { graceMs: opts.graceMs } : {}) })
    },
  }
}

/** A prompt waiting for the running turn to end. */
type ModelEvent = Extract<ThreadEventBody, { type: 'model' }>

interface Queued {
  id: string
  text: string
  images?: Attachment[]
  blocks: acp.ContentBlock[]
  source: PromptOptions['source']
  /** A command (Compact now): logged so the fold knows a turn is coming, never shown as a message. */
  hidden?: boolean
  /** What the human reads of a runcastle prompt; logged with it. */
  display?: PromptDisplay
  /** Held for the next prompt (`PromptOptions.hold`): logged, never sent by itself. */
  held?: boolean
  /** What rode ahead of its words (a preface, held prompts), kept again if the usage limit stops the turn. */
  ahead?: string
  /** The held prompts it carries: taken off disk only once it is sent, so a queue a stop drops loses none. */
  heldIds?: string[]
  /** Already in the log (a human's words show at once); runcastle's are logged when sent. */
  logged: boolean
  /** A compaction, and why it was sent: its turn moves nothing the feature waits on. */
  compaction?: CompactTrigger
}

/** A compaction command as a hidden runcastle prompt: no message in the thread, logged as it is sent. */
function compaction(text: string, trigger: CompactTrigger): Queued {
  return { id: newId('prompt'), text, blocks: [{ type: 'text', text }], source: 'runcastle', hidden: true, logged: false, compaction: trigger }
}

/** The running turn. */
interface Turn {
  /** The file changes its tool calls reported, by call. */
  diffs: Map<string, ToolDiff[]>
  /** The worktree as the turn started, to find what else (a shell command) changed in it. */
  snapshot: Promise<WorktreeSnapshot | null>
  /** Started by the agent with no prompt (see `Host.selfTurn`). */
  self?: boolean
  /** A self-started turn on a runtime with no end signal ends when this fires. */
  quiet?: ReturnType<typeof setTimeout>
  /** A compaction's turn, why it was sent and the context size it started from. */
  compaction?: { trigger: CompactTrigger; before?: number }
  /** Gives back the turn's slot ({@link AgentHostDeps.turnSlot}); called once, as the turn ends or the process stops. */
  release?: () => void
  /** The prompt of a turn still waiting to start ({@link AgentHostDeps.turnSlot}): the agent has not heard it yet. */
  waiting?: Queued
  /** The prompt went to the agent; until then a cancel cannot reach it, and only marks the turn {@link unheardCancel}. */
  prompted?: boolean
  /** Cancelled after it started but before its prompt went to the agent: it ends there, unheard. */
  unheardCancel?: boolean
  /** Stops a turn still waiting to start from waiting. */
  withdraw?: AbortController
  /** The stall watch: on a prompted turn ({@link AgentHostDeps.stallBounds}), and on one the agent started by itself. */
  watch?: StallWatch
  /** Messages steered into it that the agent has shown no sign of since: a process that dies first never read them. */
  steered?: Queued[]
}

interface StallWatch {
  bounds: StallBounds
  /** The tool calls open now, by session and call id, with when each opened. */
  open: Map<string, number>
  /** The stall timer; once the turn stalled, the timer that kills a process that ignores the cancel. */
  timer?: ReturnType<typeof setTimeout>
  /** Why the watch cancelled the turn; the turn then ends as this error. */
  stalled?: string
  /** Who sent the prompt the turn answers, for the lifecycle when a kill ends it. */
  source: PromptOptions['source']
}

/** End a turn's stall watch, if it has one. */
function endWatch(turn: Turn | null | undefined): void {
  if (turn?.watch?.timer) clearTimeout(turn.watch.timer)
}

/** Give back a turn's slot, once, and end its stall watch. */
function releaseSlot(turn: Turn | null | undefined): void {
  endWatch(turn)
  turn?.withdraw?.abort()
  const release = turn?.release
  if (!turn || !release) return
  delete turn.release
  release()
}

/** Why a start gave up: its thread was stopped meanwhile. Never shown; the stop said what there was to say. */
const STOPPED_STARTING = 'stopped while it started'

/** What {@link Host.open} opened, as the going-live half needs it. */
interface Opened {
  /** The row the session opened for: its followed model, and the folder it opened in. */
  row: SessionRow
  /** What the session was meant to run on when it opened. */
  intended: ConfigChoice
  /** The fork the session opened from, still to be cleared from disk. */
  fork: PendingFork['open']
}

/** A process started ahead of its prompt, until one takes it over (the-agent-is-ready-when-you-send). */
interface EarlyStart {
  /** The row it opened for, as its launch left it: a prompt takes the process over only while this still holds. */
  row: SessionRow
  /** The model it was launched on; unset until the launch read it. */
  model?: string
  /** What the agent said meanwhile, logged as a prompt takes the process over. */
  held: (() => void)[]
  opened: Promise<Opened>
}

interface Thread {
  id: string
  state: 'starting' | 'running' | 'stopped'
  /** Started as the human types, with no prompt yet: nothing of it shows. */
  early?: EarlyStart
  /** Started early and taken over by a prompt: if it fails before it runs, the prompt gets a start of its own. */
  tookOver?: boolean
  proc?: AgentProcess
  conn?: acp.ClientConnection
  sessionId?: string
  /** The permission mode the session runs in, as it last reported it. */
  modeId?: string
  steering: boolean
  /** Replaying history in `session/load`: those updates are not logged again. */
  loading: boolean
  /** The model the agent's latest reply came from, as it named it (`answeredOn`). */
  answeredOn?: string
  /** The tool calls a turn that gave way left running, for the next turn's watch. */
  stillOpen?: Map<string, number>
  turn: Turn | null
  queue: Queued[]
  ask?: {
    ask: Ask
    settle: (answer: AskAnswer | 'cancelled') => void
    /** A link ask's elicitation, which the agent may report finished on its own (`elicitation/complete`). */
    elicitationId?: string
  }
  idle?: ReturnType<typeof setTimeout>
  map: (update: acp.SessionUpdate, from?: string) => ThreadEventBody[]
  /** The background commands the agent runs now, as last logged. */
  tasks: BackgroundTask[]
  /** The subagents it runs now, as last logged; they keep it working for as long as they are listed. */
  agents: BackgroundTask[]
  /** Its runtime reports no live list of subagents (Codex): the host keeps one from their start and end reports. */
  subagentsByReport: boolean
  /** When its last turn ended, and the timer that says so when its background work stops counting. */
  turnEndedAt?: number
  windowEnds?: ReturnType<typeof setTimeout>
  /** Who sent the prompt that started this process. */
  startedBy: PromptOptions['source']
  /** The lifecycle's opening, sent with the first prompt and then forgotten. */
  opening?: string
  /** The session's config options (model, effort, fast mode), as it last reported them. */
  configOptions?: acp.SessionConfigOption[]
  /** The session was given an effort the human picked: its level is no longer the one its model starts on. */
  effortPicked?: boolean
  /**
   * When the conversation this process loaded last finished a turn, read off the
   * log as it started: how long it was quiet before this process's first turn.
   */
  lastActiveAt?: number
  /** The idle stop is waiting for its compaction: the process stops when that turn ends, if nothing else came. */
  stopAfterCompaction?: boolean
  /**
   * It runs a model its adapter does not list (one it was launched on): its
   * options name another model, so a switch is sent even onto that one.
   */
  offModel?: boolean
  /**
   * The human picked a model its adapter does not list, which an open session
   * cannot switch to: its next turn runs in a process reopened on that model.
   */
  reopen?: boolean
}

/** `background: true` when the thread still runs background commands or subagents; `subagents: true` when some are subagents. */
function backgroundOf(t: Thread): Pick<TurnEnding, 'background' | 'subagents'> {
  if (t.agents.length > 0) return { background: true, subagents: true }
  return t.tasks.length > 0 ? { background: true } : {}
}

/** Read through a function so a check after an `await` is not narrowed away. */
function isStopped(t: Thread): boolean {
  return t.state === 'stopped'
}

/** A span as a person says it: whole minutes, or seconds under one. */
function spanText(ms: number): string {
  return ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 1000)}s`
}

/**
 * What went wrong, in the agent's words: an ACP internal error carries them in
 * `data.details` (claude-agent-acp), codex-acp's in `data.message`.
 */
function errorText(err: unknown): string {
  const data = err instanceof acp.RequestError ? (err.data as { details?: unknown; message?: unknown } | undefined) : undefined
  for (const said of [data?.details, data?.message]) if (typeof said === 'string' && said) return said
  return err instanceof Error ? err.message : String(err)
}

/**
 * Whether the account's usage limit stopped the turn the log ends in, though
 * the turn ended as any other (a-usage-limit-never-strands-work decisions 1, 2):
 * the agent's last words in it are the limit notice itself, or a subagent the
 * turn delegated to came back with it (its call's output). A subagent's call is
 * the turn's own `think` call (claude-agent-acp's Agent tool) or one other calls
 * nest under; any other tool's output (a command printing an API's limit) is
 * not the account's. A reply that only talks about the limit is not one.
 */
export function turnSaysLimit(events: readonly ThreadEvent[]): boolean {
  let start = events.length
  while (start > 0 && events[start - 1]!.type !== 'turn_started') start--
  let lastId: string | undefined
  for (let i = events.length - 1; i >= start && lastId === undefined; i--) {
    const e = events[i]!
    if (e.type === 'agent_text') lastId = e.messageId
  }
  const outputs = new Map<string, string>()
  const subagents = new Set<string>()
  const words: string[] = []
  for (const e of events.slice(start)) {
    if (e.type === 'agent_text' && e.messageId === lastId) words.push(e.text)
    if (e.type !== 'tool') continue
    if (e.parentId !== undefined) {
      subagents.add(e.parentId)
      continue
    }
    if (e.call.kind === 'think') subagents.add(e.call.id)
    if (e.call.output !== undefined) outputs.set(e.call.id, e.call.output)
    if (e.outputAppend) outputs.set(e.call.id, (outputs.get(e.call.id) ?? '') + e.outputAppend)
  }
  if (lastId !== undefined && isUsageLimitNotice(words.join(''))) return true
  return [...outputs].some(([id, output]) => subagents.has(id) && isUsageLimitNotice(output))
}

/**
 * A `session/load` the adapter refused as a conversation it cannot find: ACP's
 * resource-not-found (claude-agent-acp's "Resource not found: <id>"), or
 * codex-acp's "no rollout found". Only the adapter's claim — claude-agent-acp
 * says it of any CLI that exits while resuming — so the host also looks on disk.
 */
function saysConversationGone(err: unknown): boolean {
  if (err instanceof acp.RequestError && err.code === -32002) return true
  return /no (such )?(conversation|session|thread|rollout)|(conversation|rollout) not found/i.test(errorText(err))
}

/** An adapter's or runtime's warning, which reads as a sentence but is not the reason it stopped. */
const WARNING_PREFIX = /^(unexpected case\b|\[?warn(ing)?\b|\(node:\d+\)|deprecat)/i

/**
 * A line that reads as words for a person: a sentence with no JSON (braces,
 * brackets, quoted keys), no `key=value` fields, no ids, not a stack frame and
 * not a warning. The rest is the adapter's or the runtime's own bookkeeping —
 * claude-agent-acp's `[session/create] sessionId=… phase=…`, an
 * `Unexpected case` line and the message it dumps after it.
 */
function readsAsSentence(line: string): boolean {
  if (WARNING_PREFIX.test(line) || /^at\s/.test(line)) return false
  if (/[{}[\]]|"[\w.-]+"\s*:|\b[\w.]+=\S/.test(line)) return false
  if (/\b[0-9a-f]{8}-[0-9a-f]{4}-|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b/i.test(line)) return false
  return (line.match(/[A-Za-z]{2,}/g)?.length ?? 0) >= 2
}

/**
 * The last line of an adapter's text that reads as a sentence, trimmed for a
 * thread; none when no line does. Git's own cause goes first when it is there.
 */
function readableReason(text: string): string | undefined {
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  const git = lines.some((line) => line.startsWith('fatal:')) ? gitCause(lines) : undefined
  const said = git && readsAsSentence(git) ? git : lines.map((line) => line.replace(/^fatal:\s*/, '')).filter(readsAsSentence).at(-1)
  if (!said) return undefined
  return said.length > 200 ? `${said.slice(0, 199)}…` : said.replace(/\.$/, '')
}

/**
 * What a dead process says in a thread: the short line, always. Its stderr is
 * the adapter's and the runtime's own chatter (debug lines, warnings, hints for
 * whoever runs the process) and goes to the session's `agent-stderr.log`, never
 * to the human.
 */
function crashText(_stderr: string): string {
  return CRASHED
}

/** Why a start failed, in a thread: the short line, with the adapter's error where it reads as a sentence. */
function failedStartText(err: unknown): string {
  const reason = readableReason(errorText(err))
  return reason ? `The agent could not start: ${reason}.` : COULD_NOT_START
}

class Host implements AgentHost {
  private readonly threads = new Map<string, Thread>()
  /**
   * Processes started ahead of a prompt ({@link ready}). Apart from `threads`,
   * so every reader of "does its agent run?" keeps answering no until a prompt
   * takes one over ({@link takeEarly}).
   */
  private readonly early = new Map<string, Thread>()
  /** Early processes being dropped: their last hooks may still arrive. */
  private readonly dropping = new Set<string>()
  /** Threads whose early start failed: typing does not try again until a prompt started them. */
  private readonly notEarly = new Set<string>()
  /**
   * Each thread's processes still being stopped: a start waits on its entry, so a
   * conversation never runs in two processes at once (decision 4 of
   * stopping-a-session-kills-its-process).
   */
  private readonly stopping = new Map<string, Promise<void>>()
  private readonly ctx: AppCtx
  private readonly transport: AgentTransport
  private readonly launch: NonNullable<AgentHostDeps['launch']>
  private readonly preparedFolders: NonNullable<AgentHostDeps['preparedFolders']>
  private readonly idleMs: number
  private readonly lifecycle: ThreadLifecycle
  private readonly readUsage: (runtime: AgentRuntime) => Promise<unknown>
  private readonly rewindFiles: NonNullable<AgentHostDeps['rewindFiles']>
  private readonly selfTurnQuietMs: number
  private readonly conversationOnDisk: (runtime: AgentRuntime, conversationId: string) => boolean
  private readonly backgroundWindowMs: number
  private readonly usageResetGraceMs: number
  private readonly usageRetryMs: number
  private readonly turnSlot: NonNullable<AgentHostDeps['turnSlot']>
  private readonly stallBounds: NonNullable<AgentHostDeps['stallBounds']>
  private readonly selfTurnStall: StallBounds
  private readonly startLimitMs: number
  private readonly autoCompact: AutoCompactPolicy
  /** A model, effort or fast mode chosen while no session could take it, applied when one opens. */
  private readonly pendingConfig = new Map<string, ConfigChoice>()
  /**
   * The model the human last picked in each thread, until a reply settles
   * whether it took: `armed` once a turn starts after it, so a reply still
   * under way when it was picked does not judge it.
   */
  private readonly picks = new Map<string, { id: string; label: string; armed: boolean }>()
  /** Each runtime's last usage report, and the account its adapter last pushed. */
  private readonly usageReports = new Map<AgentRuntime, { report: UsageReport; at: number }>()
  /** Each runtime's usage read in flight, which every asker meanwhile shares. */
  private readonly usageReads = new Map<AgentRuntime, Promise<UsageReport | undefined>>()
  private readonly authStatus = new Map<AgentRuntime, unknown>()
  /** Until when each runtime's account is known to be over its usage limit (decision 9). */
  private readonly limitedUntil = new Map<AgentRuntime, number>()
  /** Held prompts a queued prompt already carries, per thread, so the next one does not carry them twice. */
  private readonly claimedHeld = new Map<string, Set<string>>()
  /** Each thread's one wake for when the usage limit resets; its time is kept on the session row (`limitWakeAt`) so a restart arms it again. */
  private readonly resetWakes = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(deps: AgentHostDeps) {
    this.ctx = deps.ctx
    this.transport = deps.transport ?? spawnAdapter
    this.launch = deps.launch ?? acpLaunchFor
    this.preparedFolders = deps.preparedFolders ?? { settle: settlePreparedFolder, release: releaseFolder }
    this.idleMs = deps.idleMs ?? IDLE_STOP_MS
    this.lifecycle = deps.lifecycle ?? {}
    this.readUsage = deps.readUsage ?? readUsageOf
    this.rewindFiles = deps.rewindFiles ?? rewindClaudeFiles
    this.selfTurnQuietMs = deps.selfTurnQuietMs ?? SELF_TURN_QUIET_MS
    this.conversationOnDisk = deps.conversationOnDisk ?? conversationOnDiskOf
    this.backgroundWindowMs = deps.backgroundWindowMs ?? BACKGROUND_WINDOW_MS
    this.usageResetGraceMs = deps.usageResetGraceMs ?? USAGE_RESET_GRACE_MS
    this.usageRetryMs = deps.usageRetryMs ?? USAGE_RETRY_MS
    this.turnSlot = deps.turnSlot ?? (() => undefined)
    this.stallBounds = deps.stallBounds ?? (() => undefined)
    this.selfTurnStall = deps.selfTurnStall ?? SELF_TURN_STALL
    this.startLimitMs = deps.startLimitMs ?? START_LIMIT_MS
    this.autoCompact = { ...AUTOCOMPACT, ...deps.autoCompact }
  }

  async prompt(threadId: string, input: PromptInput, opts: PromptOptions): Promise<{ promptId: string }> {
    const row = this.row(threadId)
    seedFromTranscript(this.ctx, threadId)
    if (opts.source === 'human') this.hook(() => this.lifecycle.humanPrompted?.(row))
    // Held, unless it is also steered and a turn runs: then it goes in now (a level change,
    // level-changes-reach-the-lead decision 1).
    if (opts.hold && !(opts.steer && this.threads.get(threadId)?.turn)) return this.hold(threadId, input.text, opts.source, opts.display)
    // While the account is over its usage limit, runcastle's own messages wait
    // instead of starting turns that fail: for the reset when the human chose to
    // carry on then, else for their next message (decision 25).
    const until = this.limitedUntil.get(row.runtime ?? DEFAULT_RUNTIME)
    if (opts.source === 'runcastle' && until !== undefined && until > Date.now()) {
      const held = this.hold(threadId, input.text, opts.source, opts.display)
      // A hold already armed keeps its time; one with no timer (its wake just fired, and found the mark still standing) is armed for the mark.
      if (this.carriesOnAfterLimit() && !this.resetWakes.has(threadId)) {
        this.holdForLimit(threadId, until + this.usageResetGraceMs, this.limitHold(threadId)?.told ?? false)
      }
      return held
    }
    const change = this.configChange(threadId, opts)
    if (change) await this.setConfig(threadId, change)
    const images = (input.images ?? []).map((image) => saveThreadImage(threadId, image))
    const pending = readPendingFork(threadId)
    const claimed = this.claimedHeld.get(threadId) ?? new Set<string>()
    const carried = (pending.held ?? []).filter((h) => !claimed.has(h.id))
    const ahead = [
      ...(pending.preface !== undefined ? [pending.preface] : []),
      // The same words said again (Start pressed after a start that failed) are said once.
      ...carried.map((h) => h.text).filter((text) => text !== input.text),
    ]
    if (pending.preface !== undefined) writePendingFork(threadId, { ...pending, preface: undefined })
    if (carried.length > 0) this.claimedHeld.set(threadId, new Set([...claimed, ...carried.map((h) => h.id)]))
    const item: Queued = {
      id: newId('prompt'),
      text: input.text,
      ...(images.length ? { images } : {}),
      blocks: [
        { type: 'text', text: ahead.length > 0 ? `${ahead.join('\n\n')}\n\n${input.text}` : input.text },
        ...(input.images ?? []).map((image): acp.ContentBlock => ({ type: 'image', data: image.data, mimeType: image.mimeType })),
      ],
      source: opts.source,
      ...(opts.display ? { display: opts.display } : {}),
      ...(ahead.length > 0 ? { ahead: ahead.join('\n\n') } : {}),
      ...(carried.length > 0 ? { heldIds: carried.map((h) => h.id) } : {}),
      logged: false,
    }
    const t = this.threads.get(threadId)
    // A runcastle prompt sent with `steer` takes the steering path only when the
    // runtime steers; otherwise it queues, unlogged, as runcastle's own do.
    if (t?.turn && opts.source === 'runcastle' && !(opts.steer && t.steering)) {
      t.queue.push(item)
      return { promptId: item.id }
    }
    if (t?.turn?.compaction) {
      // Never steered into a compaction (decision 13): it runs once that ends.
      this.logPrompt(t.id, item)
      t.queue.push(item)
      return { promptId: item.id }
    }
    if (t?.turn && t.steering) {
      this.logPrompt(t.id, item, true)
      void this.steer(t, item)
      return { promptId: item.id }
    }
    this.logPrompt(threadId, item)
    this.enqueue(t ?? this.start(row, opts.source), item)
    if (t) this.yieldSelfTurn(t)
    return { promptId: item.id }
  }

  async cancel(threadId: string): Promise<void> {
    const t = this.threads.get(threadId)
    // A turn still waiting to start never reached the agent: it ends here.
    if (t?.turn?.waiting) return this.endUnheardTurn(t, t.turn, t.turn.waiting)
    if (!t?.turn || !t.conn || !t.sessionId) return
    // Started, but its prompt not sent yet (the folder's snapshot is still being taken): the agent would drop
    // the cancel, so the turn ends before the prompt goes.
    if (!t.turn.self && !t.turn.prompted) return void (t.turn.unheardCancel = true)
    // ACP: a cancelled turn's open permission request is answered `cancelled`.
    this.settleAsk(t, 'cancelled')
    await t.conn.agent.notify(acp.methods.agent.session.cancel, { sessionId: t.sessionId })
    // No prompt of runcastle's answers for a turn the agent started: it ends here.
    if (t.turn?.self) await this.endSelfTurn(t, t.turn, 'cancelled')
  }

  async answer(threadId: string, askId: string, answer: AskAnswer): Promise<void> {
    const t = this.threads.get(threadId)
    const open = t?.ask
    if (!t || !open || open.ask.id !== askId) throw new GateError(`ask ${askId} is not open on this thread`)
    const declinable = open.ask.kind === 'form' || open.ask.kind === 'link'
    if (open.ask.kind !== answer.kind && !(answer.kind === 'decline' && declinable)) throw new GateError(`ask ${askId} is ${ASK_NOUN[open.ask.kind]}`)
    let lines: Extract<ThreadEventBody, { type: 'ask_resolved' }>['lines']
    if ((open.ask.kind === 'form' || open.ask.kind === 'link') && answer.kind === 'decline') {
      lines = [{ what: 'Declined', answer: open.ask.message, denied: true }]
    } else if (open.ask.kind === 'form' && answer.kind === 'form') {
      lines = formLines(open.ask, answer.values)
    } else if (open.ask.kind === 'link') {
      lines = [{ what: 'Done', answer: open.ask.message }]
    } else {
      const answers = answer.kind === 'question' ? answer.answers : {}
      lines = open.ask.kind === 'question' ? open.ask.questions.map((q) => ({ what: `${q.header}:`, answer: answers[q.question] ?? '' })) : []
    }
    this.logAwaits(t.id, { type: 'ask_resolved', id: askId, lines })
    markAgentWorking(this.ctx, t.id)
    this.askHook(t.id, (row) => this.lifecycle.askAnswered?.(row))
    this.settleAsk(t, answer)
  }

  async compact(threadId: string): Promise<void> {
    const row = this.row(threadId)
    const t = this.threads.get(threadId)
    if (t?.turn || t?.ask || t?.queue.length) throw new GateError('the agent is working: compact once its turn ends')
    seedFromTranscript(this.ctx, threadId)
    const item = compaction(COMPACT_COMMAND, 'manual')
    this.logPrompt(threadId, item)
    this.enqueue(t ?? this.start(row, 'runcastle'), item)
  }

  /**
   * The compaction a feature lead gets at a quiet moment (decision 6), when it
   * is one: a lead whose context is above the floor, with the trigger on, and
   * (after planning, while idle) a feature not yet shipped. Never one while a
   * turn, an ask or a queued prompt is pending (decision 13); `queued` is the
   * prompt a resume compaction goes ahead of.
   */
  private autoCompaction(t: Thread, trigger: Exclude<CompactTrigger, 'manual'>, queued = 0): Queued | null {
    const policy = this.autoCompact
    const on = { planned: policy.afterPlanning, idle: policy.whileIdle, resume: policy.resumeGapMs > 0 }[trigger]
    if (!on || policy.minTokens <= 0 || t.turn || t.ask || t.queue.length > queued) return null
    const row = getSessionRow(this.ctx, t.id)
    // An orchestrator chat compacts at the same quiet moments as a lead (agents-are-woken-only-when-it-matters decision 26).
    if (row?.kind === 'project') {
      if (trigger === 'planned') return null
      const used = contextUsed(readThreadEvents(t.id))
      if (used === undefined || used <= policy.minTokens) return null
      return compaction(orchestratorCompactCommand(row.runtime ?? DEFAULT_RUNTIME), trigger)
    }
    if (row?.kind !== 'chat' || !row.featureId) return null
    const feature = tryGetFeature(this.ctx, row.featureId)
    if (!feature) return null
    if (trigger !== 'resume' && (feature.status === 'shipped' || feature.status === 'archived')) return null
    const used = contextUsed(readThreadEvents(t.id))
    if (used === undefined || used <= policy.minTokens) return null
    return compaction(autoCompactCommand(row.runtime ?? DEFAULT_RUNTIME, feature.slug), trigger)
  }

  /** Compact the lead now, when it is due one (see {@link autoCompaction}); whether it was. */
  private compactNow(t: Thread, trigger: 'planned' | 'idle'): boolean {
    const item = this.autoCompaction(t, trigger)
    if (!item) return false
    this.enqueue(t, item)
    return true
  }

  /**
   * The compaction that goes ahead of `next` when the lead has been quiet past
   * the resume gap since its last turn — in this process, or as the log said
   * when it loaded the conversation.
   */
  private resumeCompaction(t: Thread, next: Queued): Queued | null {
    if (next.compaction) return null
    const last = t.turnEndedAt ?? t.lastActiveAt
    if (last === undefined || Date.now() - last <= this.autoCompact.resumeGapMs) return null
    // `next` is already off the queue; whatever else waits goes after it, as before.
    return this.autoCompaction(t, 'resume', t.queue.length)
  }

  async stop(threadId: string, reason: StopReason): Promise<void> {
    // An archived thread is done with: nothing wakes it at a usage reset.
    if (reason === 'archived') this.dropLimitHold(threadId)
    const t = this.threads.get(threadId)
    if (!t) return this.dropEarly(threadId, reason === 'shutdown' ? SHUTDOWN_GRACE_MS : undefined)
    const turn = t.turn
    // Read before the stop's lifecycle makes the thread the lead's ordinary chat again.
    const planning = turn !== null && this.unattended(t)
    this.detach(t)
    // What a restart catches still waiting goes with the message that wakes the chat. A worker's is sent again at boot (`resumeCaughtWorkers`).
    const caught = reason === 'shutdown' && getSessionRow(this.ctx, t.id)?.kind !== 'worker' && this.keepUnheard(t)
    await this.endProcess(t, reason === 'shutdown' ? SHUTDOWN_GRACE_MS : undefined)
    // A shutdown cut the turn off: the next boot wakes the chat to carry on (a-restart-wakes-the-chats-it-cut-off).
    // A turn still waiting to start never reached the agent: the boot resends its message instead.
    const cutOff = caught || (turn !== null && !turn.waiting && reason === 'shutdown')
    if (turn) {
      // The turn is over, and says so: "Stopped by you" (or the restart, for a shutdown), with what it changed by then.
      if (turn.quiet) clearTimeout(turn.quiet)
      const files = await this.turnFiles(t, turn)
      appendThreadEvent(t.id, { type: 'turn_ended', reason: 'cancelled', ...(files.length ? { files } : {}), ...(cutOff ? { restarted: true as const } : {}) })
    }
    if (planning && reason === 'archived') {
      appendThreadEvent(t.id, { type: 'notice', text: PLANNING_HALTED_NOTICE })
      const pending = readPendingFork(t.id)
      writePendingFork(t.id, { ...pending, preface: pending.preface !== undefined ? `${PLANNING_HALTED_PREFACE}\n\n${pending.preface}` : PLANNING_HALTED_PREFACE })
    }
    this.ended(t, reason, undefined, cutOff)
  }

  async stopAll(reason: StopReason): Promise<void> {
    // Only the timers: each wake stays on its row, and the next server arms it again.
    for (const timer of this.resetWakes.values()) clearTimeout(timer)
    this.resetWakes.clear()
    await Promise.all([...this.threads.keys(), ...this.early.keys()].map((id) => this.stop(id, reason)))
  }

  isRunning(threadId: string): boolean {
    return this.threads.has(threadId)
  }

  runningIds(): string[] {
    return [...this.threads.keys()]
  }

  /**
   * Start a stopped thread's agent ahead of its prompt, as the human begins
   * typing one. It is sent nothing, logs nothing and does not run as far as
   * anyone asks; the next prompt takes it over, and with none it stops after
   * the idle time. Registered before anything is awaited, so a prompt right
   * behind finds it. Whether an agent is up or on its way.
   */
  ready(threadId: string): boolean {
    if (this.threads.has(threadId)) return true
    const waiting = this.early.get(threadId)
    if (waiting) {
      this.armEarly(waiting)
      return true
    }
    const row = getSessionRow(this.ctx, threadId)
    // A first start is a launch, not a return; a pending fork opens another conversation at its prompt.
    if (!row?.ccSessionId || readPendingFork(threadId).open || this.notEarly.has(threadId)) return false
    // Over the usage limit the message would fail or wait whatever is up.
    if ((this.limitedUntil.get(row.runtime ?? DEFAULT_RUNTIME) ?? 0) > Date.now()) return false
    const t = this.newThread(row)
    this.early.set(threadId, t)
    // Deferred one microtask, so `open` finds `t.early` set.
    const opened = Promise.resolve()
      .then(() => this.open(t, row))
      .then((o) => this.preset(t, o))
    t.early = { row, held: [], opened }
    this.armEarly(t)
    opened.catch((err) => {
      // Taken over meanwhile: the prompt's own start says what went wrong.
      if (this.early.get(threadId) !== t) return
      console.error(`thread ${threadId}: its agent could not be started ahead of a message`, err)
      this.notEarly.add(threadId)
      void this.dropEarly(threadId)
    })
    return true
  }

  startedEarly(threadId: string): boolean {
    return this.early.has(threadId) || this.dropping.has(threadId)
  }

  // ---- controls ----

  /**
   * On a session that is open, the change goes to the agent now and the model
   * it then reports is logged. Otherwise the choice goes to the agent when its
   * session next opens; a thread that has run before logs it as made, while
   * one that never has just starts on it, with no divider before its first
   * message. Either way the logged model is the human's pick (`picked`).
   */
  async setConfig(threadId: string, choice: ConfigChoice): Promise<void> {
    const row = this.row(threadId)
    const t = this.threads.get(threadId)
    if (choice.model !== undefined) this.picks.set(threadId, { id: choice.model, label: this.modelLabel(row, choice.model), armed: false })
    // The thread logs another model now: the next reply is checked against it.
    if (t) t.answeredOn = undefined
    if (t?.conn && t.sessionId && t.configOptions) {
      if (choice.model !== undefined && !offersModel(t.configOptions, choice.model)) {
        // Not one this session can switch to: the next turn reopens it on the pick, which is logged now.
        const { model: _, ...rest } = choice
        if (!(await this.tryConfig(t, row, rest))) return
        t.reopen = true
        appendThreadEvent(threadId, { ...this.unlistedModel(row, choice.model, modelEvent(t.configOptions)), picked: true })
        return
      }
      t.reopen = false
      if (!(await this.tryConfig(t, row, choice))) return
      const model = this.runsOn(row, modelEvent(t.configOptions), choice.model)
      if (model) appendThreadEvent(threadId, { ...model, picked: true })
      // The agent says at once that a pick did not take: the thread says so, and the picker shows what it runs on.
      if (model && choice.model !== undefined && !this.sameModel(row, model, choice.model)) {
        this.picks.delete(threadId)
        this.notTaken(threadId, this.modelLabel(row, choice.model), model.label)
      }
      if (model && choice.fast !== undefined && model.fast !== undefined && model.fast !== choice.fast) {
        appendThreadEvent(threadId, { type: 'notice', text: `Fast mode stayed ${model.fast ? 'on' : 'off'}: the agent did not take the change.` })
      }
      return
    }
    this.pendingConfig.set(threadId, { ...this.pendingConfig.get(threadId), ...choice })
    const now = foldThread(readThreadEvents(threadId)).model
    if (!now) return
    const entry = choice.model === undefined ? undefined : catalogEntry(row.runtime ?? DEFAULT_RUNTIME, modelRoster(rosterConfig(this.ctx)), choice.model)
    const model = entry?.id ?? choice.model ?? now.id
    const label = model === now.id ? now.label : (entry?.label ?? model)
    const effort = choice.effort ?? now.effort
    const fast = choice.fast ?? now.fast
    appendThreadEvent(threadId, { type: 'model', model, label, ...(effort ? { effort } : {}), ...(fast !== undefined ? { fast } : {}), picked: true })
  }

  async fork(threadId: string, atPromptId: string, opts: { into: 'same' | 'new'; undoFiles?: boolean }): Promise<{ threadId: string }> {
    const row = this.row(threadId)
    const events = liveEvents(readThreadEvents(threadId))
    const at = events.findIndex((e) => e.type === 'prompt' && e.id === atPromptId)
    const prompt = events[at]
    if (prompt?.type !== 'prompt') throw new GateError(`no message ${atPromptId} on this thread`)
    if (opts.into === 'new') return this.branch(row, events, at)

    const t = this.threads.get(threadId)
    if (t?.turn || t?.ask) throw new GateError('the agent is working: stop it before editing a message')
    let leftInPlace: string[] = []
    if (opts.undoFiles && (row.runtime ?? DEFAULT_RUNTIME) === 'claude-code' && row.ccSessionId) {
      const said = prompt.text.trim()
      const occurrence = events.slice(0, at + 1).filter((e) => e.type === 'prompt' && e.text.includes(said)).length
      const reported = await this.rewindFiles({ sessionId: row.ccSessionId, cwd: row.worktreePath, text: prompt.text, occurrence })
      // Claude Code's checkpoints cover what its edit tools changed; the SDK's own
      // list of restored files can come back empty, so the edit calls logged since
      // the message count as restored too. What a shell command changed stays.
      const edited = events.slice(at).flatMap((e) => (e.type === 'tool' && e.call.diff ? [e.call.diff.path] : []))
      const restored = new Set([...reported, ...edited].map((p) => worktreeRelative(row.worktreePath, p)))
      const changed = events.slice(at).flatMap((e) => (e.type === 'turn_ended' ? (e.files ?? []).map((f) => worktreeRelative(row.worktreePath, f.path)) : []))
      leftInPlace = [...new Set(changed)].filter((path) => !restored.has(path))
    }
    const point = lastAgentMessageId(events.slice(0, at))
    if (point === 'unknown' && row.ccSessionId) {
      // Nothing to fork at: the conversation carries on, told the message was replaced.
      writePendingFork(threadId, {
        ...readPendingFork(threadId),
        preface: `[runcastle] The human edited an earlier message of theirs and sent the message below in its place. Disregard that earlier message ("${prompt.text}") and everything you did in answer to it.`,
      })
    } else {
      // The next start opens the forked conversation; a process already up would keep the old one.
      await this.stop(threadId, 'idle')
      // Held news is still news after the edit: it stays for the next prompt.
      writePendingFork(threadId, {
        held: readPendingFork(threadId).held,
        open: point && point !== 'unknown' && row.ccSessionId ? { from: row.ccSessionId, messageId: point } : 'fresh',
      })
    }
    appendThreadEvent(threadId, { type: 'rewound', toPromptId: atPromptId })
    if (leftInPlace.length) appendThreadEvent(threadId, { type: 'notice', text: `${NOT_UNDONE} ${leftInPlace.join(', ')}` })
    return { threadId }
  }

  /**
   * A new thread beside `row` carrying its conversation through the turn of the
   * prompt at `at`: the log's prefix copied, the agent's conversation forked
   * there when its next start opens it, and named after `row` as it is called
   * now ("Branch of …", `naming.ts`). Nothing is sent.
   */
  private branch(row: SessionRow, events: ThreadEvent[], at: number): { threadId: string } {
    // A feature's branch would be a side chat, and side chats are retired
    // (interactive-workers decision 7): its other conversations are workers.
    if (row.featureId || !row.projectId) {
      throw new GateError('a feature’s chat is not branched any more — start a worker with "+" on the feature instead')
    }
    const prefix = events.slice(0, turnEndIndex(events, at)).filter((e) => e.type !== 'process')
    const model = row.model ? { model: { id: row.model, runtime: row.runtime ?? DEFAULT_RUNTIME } } : {}
    const created = assignEpicColor(this.ctx, createSessionRow(this.ctx, { projectId: row.projectId, kind: 'project', worktreePath: row.worktreePath, ...model }))
    seedThreadLog(created.id, prefix, row.id)
    appendThreadEvent(created.id, { type: 'branched', from: threadName(row, readThreadEvents(row.id), threadAbout(this.ctx, row.featureId)) })
    const point = lastAgentMessageId(prefix)
    if (point && point !== 'unknown' && row.ccSessionId) writePendingFork(created.id, { open: { from: row.ccSessionId, messageId: point } })
    else if (point) {
      writePendingFork(created.id, {
        open: 'fresh',
        preface: `[runcastle] This thread branched off an earlier conversation, which is below up to where it branched. Carry on from there.\n\n${threadMarkdown(foldThread(prefix), 'The conversation so far')}`,
      })
    }
    emitForSession(this.ctx, created, {
      type: 'session.branched',
      message: 'branched a thread off an earlier message',
      data: { sessionId: created.id, from: row.id },
    })
    return { threadId: created.id }
  }

  /**
   * The runtime's account limits, read whether or not the thread's agent runs:
   * each reader starts its own short-lived process, never the thread's agent.
   * One read answers every thread of the runtime for a minute.
   */
  async usage(threadId: string): Promise<UsageReport> {
    const runtime = this.row(threadId).runtime ?? DEFAULT_RUNTIME
    const last = this.usageReports.get(runtime)
    if (last && Date.now() - last.at < USAGE_FRESH_MS) return last.report
    return (await this.readUsageNow(runtime)) ?? last?.report ?? { limits: [] }
  }

  /** Ask the runtime's account for its usage now, sharing a read already under way; undefined when the read fails. */
  private readUsageNow(runtime: AgentRuntime): Promise<UsageReport | undefined> {
    const going = this.usageReads.get(runtime)
    if (going) return going
    const read = (async () => {
      try {
        const got = await this.readUsage(runtime)
        const raw = { ...(typeof got === 'object' && got !== null ? got : {}), authStatus: this.authStatus.get(runtime) }
        const report = runtime === 'codex' ? codexUsageReport(raw) : claudeUsageReport(raw)
        this.usageReports.set(runtime, { report, at: Date.now() })
        return report
      } catch {
        return undefined
      } finally {
        this.usageReads.delete(runtime)
      }
    })()
    this.usageReads.set(runtime, read)
    return read
  }

  rearmLimitWakes(): void {
    for (const { id, at } of listLimitHolds(this.ctx)) this.armResetWake(id, at)
  }

  /**
   * The runtime's one catalog (kept from its sessions, else the roster), and
   * the model the thread is on while its agent runs, or would start on: a
   * choice waiting for a session, else its start model. A thread not running
   * also says the effort and fast mode the human chose for it to start on.
   */
  models(threadId: string): ThreadModels {
    const row = this.row(threadId)
    const log = readThreadEvents(threadId)
    const chosen = this.pendingConfig.get(threadId)
    const running = this.threads.get(threadId)?.state === 'running' ? foldThread(log).model : undefined
    const picked = running ? undefined : lastPickedModel(log)
    // A thread not running shows what it last answered on when its replies
    // moved off the pick (or off Settings): the agent's word over the wish.
    const answered = running ? undefined : lastAnsweredModel(log)
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const roster = modelRoster(rosterConfig(this.ctx))
    const { effort: startEffort, ...models } = threadModels(runtime, roster, chosen?.model ?? running?.id ?? answered?.model ?? this.startModel(row, log))
    // The model the agent is answering on is shown even when the list does not
    // offer it (a reroute, a model the catalog has not learned): never another in its place.
    const on = chosen?.model === undefined ? (running ? { id: running.id, label: running.label } : answered ? { id: answered.model, label: answered.label } : undefined) : undefined
    const unlisted = on && !catalogEntry(runtime, roster, on.id) ? on : undefined
    // Nobody picked an effort: a thread not running starts on its row's, else the level its model starts on.
    const table = running || picked ? {} : this.tableDefaults(row)
    const effort = chosen?.effort ?? picked?.effort ?? (running ? undefined : (table.effort ?? startEffort))
    const fast = chosen?.fast ?? picked?.fast ?? table.fast
    return {
      ...models,
      ...(unlisted ? { models: [...models.models, unlisted], current: unlisted.id } : {}),
      ...(effort ? { effort } : {}),
      ...(fast !== undefined ? { fast } : {}),
    }
  }

  /** Whether the human picked an effort for the thread: one its session was given, one waiting for it, or one logged as picked. */
  private effortPicked(t: Thread): boolean {
    return t.effortPicked === true || this.pendingConfig.get(t.id)?.effort !== undefined || lastPickedModel(readThreadEvents(t.id))?.effort !== undefined
  }

  /**
   * The model a thread starts on: the human's last pick, else the one
   * runcastle resolves for its kind now (Settings), not what its row recorded
   * when it was made — unless that is another runtime's, as a thread is one
   * runtime's conversation.
   */
  private startModel(row: SessionRow, log: readonly ThreadEvent[]): string | undefined {
    const picked = lastPickedModel(log)
    if (picked) return picked.model
    const resolved = resolvedThreadRun(this.ctx, row)
    return resolved.runtime === (row.runtime ?? DEFAULT_RUNTIME) ? resolved.id : row.model
  }

  /** The row pointed at the model a thread nobody picked one in starts on, so its launch and its session both run on it. */
  private followSettings(row: SessionRow): SessionRow {
    const log = readThreadEvents(row.id)
    // A pick waiting for the session (a launch's or a first message's, made
    // before any model was logged) is the human's: the row keeps it.
    if (lastPickedModel(log) || this.pendingConfig.get(row.id)?.model !== undefined) return row
    const model = this.startModel(row, log)
    if (!model || model === row.model) return row
    setSessionModel(this.ctx, row.id, model)
    return { ...row, model }
  }

  /** What of the message's model, effort and fast mode differs from what the thread runs on; null when nothing does. */
  private configChange(threadId: string, opts: PromptOptions): ConfigChoice | null {
    if (opts.model === undefined && opts.effort === undefined && opts.fast === undefined) return null
    const now = foldThread(readThreadEvents(threadId)).model
    const change: ConfigChoice = {
      ...(opts.model !== undefined && opts.model !== now?.id ? { model: opts.model } : {}),
      ...(opts.effort !== undefined && opts.effort !== now?.effort ? { effort: opts.effort } : {}),
      ...(opts.fast !== undefined && opts.fast !== now?.fast ? { fast: opts.fast } : {}),
    }
    return Object.keys(change).length ? change : null
  }

  /**
   * What a session opening for the thread must run on, whoever sent the prompt
   * that starts it: the model (and effort, fast mode) the human last picked,
   * kept across idle stops and restarts, else its row's, which `followSettings`
   * pointed at what runcastle resolves now, with the effort and fast mode the
   * model table sets for its kind of work (a-models-page-you-can-scan decision
   * 18). A model the log records unpicked is only what an adapter reported on
   * its own (the model a session opened or started on), never the thread's
   * model. The adapter opens on its own choice (the CLI's settings, a resumed
   * conversation's last model) whatever the launch names.
   */
  private intendedConfig(threadId: string, row: SessionRow): ConfigChoice {
    const picked = lastPickedModel(readThreadEvents(threadId))
    if (picked) {
      return { model: picked.model, ...(picked.effort ? { effort: picked.effort } : {}), ...(picked.fast !== undefined ? { fast: picked.fast } : {}) }
    }
    const { effort, fast } = this.tableDefaults(row)
    return { ...(row.model ? { model: row.model } : {}), ...(effort ? { effort } : {}), ...(fast !== undefined ? { fast } : {}) }
  }

  /**
   * The effort and fast mode the model table sets for the thread's kind of
   * work; none when the thread runs another runtime's model than the table
   * resolves (its effort levels are another model's).
   */
  private tableDefaults(row: SessionRow): { effort?: Effort; fast?: boolean } {
    const run = resolvedThreadRun(this.ctx, row)
    if (run.runtime !== (row.runtime ?? DEFAULT_RUNTIME)) return {}
    return { ...(run.effort ? { effort: run.effort } : {}), ...(run.fast !== undefined ? { fast: run.fast } : {}) }
  }

  /**
   * The model a session runs on, as the picker names it. A roster 1M model
   * (`claude-sonnet-5[1m]`) the adapter lists no entry for runs on its model's
   * own entry (`modelValue` in `controls.ts`), with its 1M context; it is logged
   * as the catalog's 1M entry, so the chip and the answers keep saying "(1M)".
   */
  private runsOn(row: SessionRow, model: ModelEvent | null, asked: string | undefined): ModelEvent | null {
    if (!model || !asked || !LONG_CONTEXT.test(asked) || LONG_CONTEXT.test(model.model)) return model
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const roster = modelRoster(rosterConfig(this.ctx))
    const long = catalogEntry(runtime, roster, asked)
    if (!long || catalogEntry(runtime, roster, asked.replace(LONG_CONTEXT, ''))?.id !== model.model) return model
    return { ...model, model: long.id, label: long.label }
  }

  /**
   * A model its session's adapter does not list, as the thread logs it: the
   * catalog's id and label for it (the roster's, `modelCatalog`), with the
   * effort and fast mode the session reports, since its options name another
   * model.
   */
  private unlistedModel(row: SessionRow, id: string, reported: ModelEvent | null): ModelEvent {
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const entry = catalogEntry(runtime, modelRoster(rosterConfig(this.ctx)), id)
    return {
      type: 'model',
      model: entry?.id ?? id,
      label: entry?.label ?? rosterLabel(id, runtime),
      ...(reported?.effort ? { effort: reported.effort } : {}),
      ...(reported?.fast !== undefined ? { fast: reported.fast } : {}),
    }
  }

  /**
   * A pick sent to an open session; false when the agent refused it, which the
   * thread then says in one line, and the picker keeps showing what it runs on.
   */
  private async tryConfig(t: Thread, row: SessionRow, choice: ConfigChoice): Promise<boolean> {
    try {
      await this.applyConfig(t, choice)
      return true
    } catch (err) {
      this.picks.delete(t.id)
      const reason = errorText(err).trim()
      const now = modelEvent(t.configOptions)
      const what =
        choice.model !== undefined ? `switch to ${this.modelLabel(row, choice.model)}` : choice.fast !== undefined ? `turn fast mode ${choice.fast ? 'on' : 'off'}` : `set the effort to ${choice.effort}`
      const still = choice.model !== undefined && now ? ` Still on ${now.label}.` : ''
      appendThreadEvent(t.id, { type: 'notice', text: `The agent would not ${what}${reason ? `: ${reason.replace(/\.$/, '')}` : ''}.${still}` })
      // What the session now runs on, as it says after the refusal.
      if (now) appendThreadEvent(t.id, now)
      return false
    }
  }

  /** The picker's name for a model id: the catalog's label, else the id as its adapter would name it. */
  private modelLabel(row: SessionRow, id: string): string {
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    return catalogEntry(runtime, modelRoster(rosterConfig(this.ctx)), id)?.label ?? rosterLabel(id, runtime)
  }

  /**
   * Whether a reply's (or a pick's) model `id` is the model `on` names: by id,
   * or by the name its adapter gives it, a 1M model the same as its own
   * (a reply from `claude-opus-5-5` is on "Opus 5.5 (1M)").
   */
  private sameModel(row: SessionRow, on: { model: string; label: string }, id: string): boolean {
    if (on.model === id) return true
    // One model under its plain and its dated id (`claude-haiku-4-5` and
    // `claude-haiku-4-5-20251001`), with or without 1M, which adapters may list
    // as two entries named apart by their ids.
    const base = (model: string) => model.replace(LONG_CONTEXT, '').replace(/-\d{8}$/, '')
    if (base(on.model) === base(id)) return true
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const key = (label: string) => labelKey(label.replace(/\(1M[^)]*\)/i, ''))
    const named = catalogEntry(runtime, modelRoster(rosterConfig(this.ctx)), id)
    if (named && (named.id === on.model || key(named.label) === key(on.label))) return true
    const rostered = key(rosterLabel(base(id), runtime))
    return rostered === key(on.label) || rostered === key(rosterLabel(base(on.model), runtime))
  }

  /** Whether two model ids (a roster id, an adapter's alias) name one catalog model. */
  private namesSameModel(row: SessionRow, a: string, b: string | null | undefined): boolean {
    if (!b) return false
    if (a === b) return true
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const roster = modelRoster(rosterConfig(this.ctx))
    const entry = catalogEntry(runtime, roster, a)
    return !!entry && entry.id === catalogEntry(runtime, roster, b)?.id
  }

  private notTaken(threadId: string, picked: string, answering: string): void {
    appendThreadEvent(threadId, { type: 'notice', text: `You picked ${picked}, but the agent is still answering on ${answering}.` })
  }

  /**
   * The model the agent's latest reply came from (`observed`, from the
   * mapping). Logged only when it is not the model the thread is on, so the
   * picker and the reply's own label follow it; a pick the reply did not
   * follow is said once.
   */
  private answeredOn(t: Thread, reply: Extract<ThreadEventBody, { type: 'model' }>): void {
    const pick = this.picks.get(t.id)
    // A reply begun before the human picked says nothing about the pick, nor
    // about the model the next message runs on: the picker keeps the pick.
    if (pick && !pick.armed) return
    if (reply.model === t.answeredOn && !pick) return
    t.answeredOn = reply.model
    const row = getSessionRow(this.ctx, t.id)
    if (!row) return
    const on = foldThread(readThreadEvents(t.id)).model
    const same = on ? this.sameModel(row, { model: on.id, label: on.label }, reply.model) : false
    const runtime = row.runtime ?? DEFAULT_RUNTIME
    const named = catalogEntry(runtime, modelRoster(rosterConfig(this.ctx)), reply.model)
    const label = named?.label ?? rosterLabel(reply.model, runtime)
    if (!same) {
      appendThreadEvent(t.id, {
        type: 'model',
        model: named?.id ?? reply.model,
        label,
        ...(on?.effort ? { effort: on.effort } : {}),
        ...(on?.fast !== undefined ? { fast: on.fast } : {}),
        observed: true,
      })
    }
    if (!pick) return
    // The first reply after a pick settles it, judged against the pick itself,
    // not against what the thread showed before this reply.
    this.picks.delete(t.id)
    if (!this.sameModel(row, { model: pick.id, label: pick.label }, reply.model)) this.notTaken(t.id, pick.label, label)
  }

  /** Set each option in turn: the model first, since the effort levels and fast mode offered are the model's. */
  private async applyConfig(t: Thread, choice: ConfigChoice): Promise<void> {
    if (choice.effort !== undefined) t.effortPicked = true
    for (const key of ['model', 'effort', 'fast'] as const) {
      if (choice[key] === undefined || !t.conn || !t.sessionId) continue
      for (const req of configRequests(t.sessionId, t.configOptions, { [key]: choice[key] }, key === 'model' && t.offModel === true)) {
        const res = await t.conn.agent.request(acp.methods.agent.session.setConfigOption, req)
        this.noteOptions(t, res.configOptions)
        if (key === 'model') t.offModel = false
      }
    }
  }

  /**
   * A session's options are its config, and what its runtime's catalog learns
   * from: as the session `opened` them, or later while nobody picked an effort
   * in it, they say the level its model starts on — Claude's `default` at open
   * can be followed by the level Claude Code settled on.
   */
  private noteOptions(t: Thread, options: acp.SessionConfigOption[] | null | undefined, opened = false): void {
    if (!options) return
    t.configOptions = options
    const runtime = getSessionRow(this.ctx, t.id)?.runtime ?? DEFAULT_RUNTIME
    const catalog = catalogFromOptions(readModelCatalog(runtime), options, opened || !this.effortPicked(t))
    if (catalog) writeModelCatalog(runtime, catalog)
  }

  // ---- the process ----

  private row(threadId: string): SessionRow {
    const row = getSessionRow(this.ctx, threadId)
    if (!row) throw new GateError(`no thread ${threadId}`)
    return row
  }

  /** Begin starting the thread's agent, or take over the one started as the human typed; prompts queue until it runs. */
  private start(row: SessionRow, startedBy: PromptOptions['source']): Thread {
    this.notEarly.delete(row.id)
    const early = this.takeEarly(row.id)
    const t = early?.t ?? this.newThread(row)
    t.startedBy = startedBy
    const opening = this.hook(() => this.lifecycle.opening?.(row))
    // A lead reopening its conversation: how long it has been quiet, for the resume compaction.
    // The agent's last logged work, not its last finished turn (a crashed turn has none); not a
    // process event (the idle stop logs one half an hour after the cache last warmed), nor a
    // prompt (the one this start is for is already logged, and a prompt is no model call).
    const reopens = row.kind === 'chat' && !!row.featureId && !!row.ccSessionId && !readPendingFork(row.id).open
    const lastActiveAt = reopens ? findLastThreadEvent(row.id, (e) => e.type !== 'process' && e.type !== 'prompt')?.at : undefined
    if (opening) t.opening = opening
    if (lastActiveAt !== undefined) t.lastActiveAt = lastActiveAt
    this.threads.set(t.id, t)
    appendThreadEvent(t.id, { type: 'process', state: 'starting' })
    // What the early process said before it had a prompt, now that the log has its start.
    for (const say of early?.held ?? []) say()
    if (early) this.whenLive(t, early.opened.then((o) => this.goLiveFromEarly(t, o)))
    else this.whenLive(t, this.open(t, row).then((o) => this.goLive(t, o)))
    return t
  }

  /** Follow a start to its end; one that never ends is a failed one, so its prompt is not left behind it. */
  private whenLive(t: Thread, live: Promise<void>): void {
    const limit = setTimeout(() => void this.failStart(t, new Error(`it was still opening after ${spanText(this.startLimitMs)}`)), this.startLimitMs)
    limit.unref?.()
    live.catch((err) => this.failStart(t, err)).finally(() => clearTimeout(limit))
  }

  /**
   * An early process a prompt took over failed before it ran. Nobody asked for
   * that start, so nothing is said of it: what is queued moves to a start of
   * its own, once, which says what is wrong if there still is something. All of
   * it before anything is awaited, so a prompt or a stop meanwhile finds the new one.
   */
  private startAgain(t: Thread): void {
    const queue = t.queue.splice(0)
    // Still claimed by what is queued.
    const claimed = this.claimedHeld.get(t.id)
    this.detach(t)
    if (claimed) this.claimedHeld.set(t.id, claimed)
    // The fresh start waits for the old process, and takes the folder prepared for it unless it works elsewhere.
    const before = this.stopping.get(t.id)
    this.holdStarts(t.id, Promise.all([before, this.endProcess(t)]).then(() => this.preparedFolders.release(t.id)))
    const row = this.row(t.id)
    const fresh = this.newThread(row)
    fresh.queue = queue
    fresh.startedBy = t.startedBy
    if (t.opening) fresh.opening = t.opening
    if (t.lastActiveAt !== undefined) fresh.lastActiveAt = t.lastActiveAt
    this.threads.set(fresh.id, fresh)
    this.whenLive(fresh, this.open(fresh, row).then((o) => this.goLive(fresh, o)))
  }

  private newThread(row: SessionRow): Thread {
    let n = 0
    return {
      id: row.id,
      state: 'starting',
      steering: false,
      loading: false,
      turn: null,
      queue: [],
      map: createUpdateMapper((prefix) => `${prefix}_${row.id}_${Date.now().toString(36)}_${++n}`),
      tasks: [],
      agents: [],
      subagentsByReport: (row.runtime ?? DEFAULT_RUNTIME) === 'codex',
      startedBy: 'human',
    }
  }

  /**
   * The thread's early process, for the prompt that takes it over; none when
   * there is none, or when it no longer fits what the prompt must run in, which
   * drops it (the start then waits for it to be gone).
   */
  private takeEarly(threadId: string): { t: Thread; held: (() => void)[]; opened: Promise<Opened> } | null {
    const t = this.early.get(threadId)
    if (!t?.early) return null
    if (!this.stillFits(t, t.early)) {
      void this.dropEarly(threadId)
      return null
    }
    const { held, opened } = t.early
    this.early.delete(threadId)
    delete t.early
    t.tookOver = true
    if (t.idle) clearTimeout(t.idle)
    return { t, held, opened }
  }

  /** Whether an early process still opens what the thread's next prompt must run in: the same conversation, folder and errand, on a model it runs or can switch to. */
  private stillFits(t: Thread, early: EarlyStart): boolean {
    const row = this.row(t.id)
    if (row.ccSessionId !== early.row.ccSessionId || row.worktreePath !== early.row.worktreePath || row.purpose !== early.row.purpose) return false
    if (readPendingFork(t.id).open) return false
    const wanted = this.pendingConfig.get(t.id)?.model ?? this.intendedConfig(t.id, this.followSettings(row)).model
    // Its launch has not read the model yet: it will read this one.
    if (wanted === undefined || early.model === undefined) return true
    return this.namesSameModel(row, wanted, early.model) || (t.configOptions !== undefined && offersModel(t.configOptions, wanted))
  }

  /** Go live on what an early process opened, its folder made ready to work in first when the chat's work was finished. */
  private async goLiveFromEarly(t: Thread, opened: Opened): Promise<void> {
    await this.preparedFolders.settle(this.ctx, this.row(t.id))
    if (isStopped(t)) return
    await this.goLive(t, this.asOfNow(opened))
  }

  /** What an early process opened, with what the thread must run on read again: it may have changed since. */
  private asOfNow(o: Opened): Opened {
    const row = { ...this.followSettings(this.row(o.row.id)), worktreePath: o.row.worktreePath }
    return { ...o, row, intended: this.intendedConfig(row.id, row) }
  }

  /** Put an early process on its model, effort and fast mode ahead of its prompt, which sets them again: a refusal is that prompt's to say. */
  private async preset(t: Thread, opened: Opened): Promise<Opened> {
    if (t.early) await this.configure(t, { ...opened.intended, ...this.pendingConfig.get(t.id) }).catch(() => undefined)
    return opened
  }

  /** An early process no prompt took over stops after the idle time, counted from the last key. */
  private armEarly(t: Thread): void {
    if (t.idle) clearTimeout(t.idle)
    t.idle = setTimeout(() => {
      if (this.early.get(t.id) === t) void this.dropEarly(t.id)
    }, this.idleMs)
    t.idle.unref?.()
  }

  /** End the thread's early process, if it has one, and the folder brought back for it: nothing was sent, so nothing is said and no lifecycle runs. */
  private async dropEarly(threadId: string, graceMs?: number): Promise<void> {
    const t = this.early.get(threadId)
    // Being dropped already: over once its process and folder are gone.
    if (!t?.early) return this.dropping.has(threadId) ? this.stopping.get(threadId) : undefined
    const { opened } = t.early
    this.detach(t)
    this.dropping.add(threadId)
    try {
      const before = this.stopping.get(threadId)
      // Not spawned yet: `open` ends the process as it comes. A new start waits for either, and for the folder.
      const ended = t.proc ? this.endProcess(t, graceMs) : opened.then(() => {}, () => {})
      const gone = Promise.all([before, ended]).then(() => this.preparedFolders.release(threadId))
      this.holdStarts(threadId, gone)
      await gone
    } finally {
      this.dropping.delete(threadId)
    }
  }

  /**
   * The first half of a start: the process, its conversation and its settings
   * as it opened. It touches neither the thread's log nor its row's state, so it
   * may run ahead of the prompt ({@link ready}).
   */
  private async open(t: Thread, given: SessionRow): Promise<Opened> {
    // Dropped before it began: the hold in `stopping` may be the one that waits for this.
    if (isStopped(t)) throw new Error(STOPPED_STARTING)
    // The conversation's last process must be gone before this one resumes it.
    await this.stopping.get(t.id)
    if (isStopped(t)) throw new Error(STOPPED_STARTING)
    const followed = this.followSettings(given)
    // Read before the session opens: the adapter announces its own model as it
    // opens (claude-agent-acp), and that logged announcement is not a pick.
    const intended = this.intendedConfig(t.id, followed)
    // The agent launches on the model the thread should run on. A model its
    // adapter does not list can only be run that way; any other is also
    // switched to once open, but only when the adapter reports another: an
    // adapter that names the pick on its own (claude-agent-acp's `default`, a
    // resumed conversation's last model) while running the launch's model
    // would never be switched.
    const launchModel = this.pendingConfig.get(t.id)?.model ?? intended.model
    const launchOn = launchModel && !this.namesSameModel(followed, launchModel, followed.model) ? { ...followed, model: launchModel } : followed
    if (t.early) t.early.model = launchModel
    const spec = await this.launch(this.ctx, launchOn, t.early !== undefined)
    // The launch may have moved a thread with no conversation yet to its kind's
    // current worktree (`adoptWorktree`): open the process and session there.
    const moved = getSessionRow(this.ctx, t.id)?.worktreePath
    const row = moved && moved !== followed.worktreePath ? { ...followed, worktreePath: moved } : followed
    // The launch may also have ended an errand that is over (`clearEndedErrand`).
    if (t.early) t.early.row = this.row(t.id)
    const proc = await this.transport(spec, row)
    t.proc = proc
    void proc.exited.then(({ stderr }) => this.crashed(t, stderr))
    // Stopped while it spawned: the stop found no process to kill, so this one goes now.
    if (isStopped(t)) {
      await this.endProcess(t)
      throw new Error(STOPPED_STARTING)
    }
    const app = acp
      .client({ name: 'runcastle' })
      .onNotification(acp.methods.client.session.update, ({ params }) => this.onUpdate(t, params.sessionId, params.update))
      .onNotification(CLAUDE_SDK_MESSAGE_METHOD, (raw: unknown) => raw as { message?: unknown }, ({ params }) => this.onSdkMessage(t, params.message))
      .onRequest(acp.methods.client.session.requestPermission, ({ params }) => this.onPermission(t, params))
      .onRequest(acp.methods.client.elicitation.create, ({ params }) => this.onElicitation(t, params))
      .onNotification(acp.methods.client.elicitation.complete, ({ params }) => this.onElicitationComplete(t, params.elicitationId))
      .onNotification(AUTH_STATUS_METHOD, (raw: unknown) => raw as { authStatus?: unknown }, ({ params }) => {
        if (params.authStatus !== undefined) this.authStatus.set(row.runtime ?? DEFAULT_RUNTIME, params.authStatus)
      })
    const conn = proc.target instanceof acp.AgentApp ? app.connect(proc.target) : app.connect(inRfdForm(proc.target))
    t.conn = conn
    const init = await conn.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      // The agent uses its own tools on its own disk; runcastle is not an editor.
      // `session.compaction` asks both adapters for `compaction_update`, the thread's "Conversation compacted".
      // Subagents run as child sessions the thread nests under their rows.
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        elicitation: { form: {}, url: {} },
        session: { compaction: {} },
        subagents: {},
      },
      clientInfo: { name: 'runcastle', version: runcastleVersion() },
    })
    t.steering = (init._meta?.steering as { supported?: unknown } | undefined)?.supported === true
    const session: acp.NewSessionRequest = { cwd: row.worktreePath, mcpServers: [], _meta: spec.sessionMeta }
    let opened: acp.NewSessionResponse | acp.LoadSessionResponse | acp.ForkSessionResponse
    const fork = readPendingFork(t.id).open
    if (fork && fork !== 'fresh') {
      const forked = await conn.agent.request(acp.methods.agent.session.fork, {
        ...session,
        sessionId: fork.from,
        _meta: { ...session._meta, ...forkAtMeta(fork.messageId) },
      })
      t.sessionId = forked.sessionId
      opened = forked
    } else if (row.ccSessionId && !fork) {
      // Known before the replay, so a replayed subagent's updates read as not the thread's own.
      t.sessionId = row.ccSessionId
      t.loading = true
      let loaded: acp.LoadSessionResponse | null = null
      try {
        loaded = await conn.agent.request(acp.methods.agent.session.load, { ...session, sessionId: row.ccSessionId })
      } catch (err) {
        if (!saysConversationGone(err)) throw err
        // Said gone but still on disk: the CLI failed to reopen it, and a new conversation would bury it.
        const onDisk = this.conversationOnDisk(row.runtime ?? DEFAULT_RUNTIME, row.ccSessionId)
        if (onDisk) {
          console.error(`thread ${t.id}: conversation ${row.ccSessionId} is on disk but did not reopen`, err)
          throw new Error(NOT_REOPENED)
        }
      } finally {
        t.loading = false
      }
      // A new conversation is the prompt's to start: it says so in the thread.
      if (!loaded && t.early) throw new Error(`conversation ${row.ccSessionId} is gone`)
      opened = loaded ?? (await this.startOver(t, conn, session, row))
    } else {
      const created = await conn.agent.request(acp.methods.agent.session.new, session)
      t.sessionId = created.sessionId
      opened = created
    }
    const mode = spec.sessionMode
    t.modeId = opened.modes?.currentModeId
    if (mode && opened.modes && opened.modes.currentModeId !== mode && opened.modes.availableModes.some((m) => m.id === mode)) {
      // Taken as set unless the agent reports another while it sets it (a mode it falls back from, `onUpdate`).
      t.modeId = mode
      await conn.agent.request(acp.methods.agent.session.setMode, { sessionId: t.sessionId, modeId: mode })
    } else if (mode && opened.modes && opened.modes.currentModeId !== mode) {
      // The adapter withholds the mode asked for (bypass as root, or switched off in
      // settings): every action now arrives as a permission request, which the host
      // allows, so nothing stalls; said once so a root install shows in the log.
      console.warn(`thread ${t.id}: asked for mode ${mode} but the agent runs in ${opened.modes.currentModeId}; its permission requests are allowed by runcastle`)
    }
    if (t.modeId) proc.onMode?.(t.modeId)
    if (spec.trustHooks) await this.trustHooks(conn, row.worktreePath)
    this.noteOptions(t, opened.configOptions, true)
    return { row, intended, fork }
  }

  /** Set an opened session's model, effort and fast mode; the model stays as launched when its adapter does not list it. */
  private async configure(t: Thread, chosen: ConfigChoice): Promise<void> {
    const { model: _, ...rest } = chosen
    const unlisted = this.unlisted(t, chosen)
    // Launched on a model its adapter does not list: the session runs it, whatever its options name.
    if (unlisted) t.offModel = true
    await this.applyConfig(t, unlisted ? rest : chosen)
  }

  private unlisted(t: Thread, chosen: ConfigChoice): boolean {
    return chosen.model !== undefined && !offersModel(t.configOptions, chosen.model)
  }

  /** The second half of a start, for the prompt that waits on it: the thread's settings, its row, its log and the lifecycle. */
  private async goLive(t: Thread, { row, intended, fork }: Opened): Promise<void> {
    const pick = this.pendingConfig.get(t.id)
    const chosen = { ...intended, ...pick }
    this.pendingConfig.delete(t.id)
    const unlisted = this.unlisted(t, chosen)
    let refused = false
    try {
      await this.configure(t, chosen)
    } catch (err) {
      refused = true
      // Refused as the session opened: the thread runs on what the agent says, and says so once.
      this.picks.delete(t.id)
      const reason = errorText(err).trim().replace(/\.$/, '')
      appendThreadEvent(t.id, { type: 'notice', text: `The agent would not take the model, effort or fast mode picked for this chat${reason ? `: ${reason}` : ''}.` })
    }
    // Stopped while it started (an archive, a shutdown): the stop already logged it.
    if (isStopped(t)) return
    const live = markSessionLive(this.ctx, t.id, { ccSessionId: t.sessionId })
    if (fork) writePendingFork(t.id, { ...readPendingFork(t.id), open: undefined })
    t.state = 'running'
    // A new process starts on its own claim: its first reply is checked afresh.
    t.answeredOn = undefined
    // A pick made while no session could take it is logged as made, ahead of
    // the start; the model logged as the process runs is the start's own,
    // never a pick (`lastPickedModel`).
    const reported = modelEvent(t.configOptions)
    const model = unlisted && chosen.model !== undefined ? this.unlistedModel(row, chosen.model, reported) : this.runsOn(row, reported, chosen.model)
    if (model && pick && !refused) appendThreadEvent(t.id, { ...model, picked: true })
    appendThreadEvent(t.id, { type: 'process', state: 'running' })
    if (model && (!pick || refused)) appendThreadEvent(t.id, model)
    this.hook(() => this.lifecycle.started?.(live ?? row, t.startedBy))
    // In the same breath as it went running: a note from the agent handled in
    // between would open a turn of the agent's own, and the prompt would wait behind it.
    this.pump(t)
  }

  /**
   * The conversation on record is gone (its transcript deleted, its CLI
   * reinstalled): start a new one in its place, briefed as a new conversation
   * of the thread's kind is — the briefing rides with the prompt that started
   * the process, as one prompt (decision 12) — and say so in the thread.
   */
  private async startOver(t: Thread, conn: acp.ClientConnection, session: acp.NewSessionRequest, row: SessionRow): Promise<acp.NewSessionResponse> {
    const created = await conn.agent.request(acp.methods.agent.session.new, session)
    // A new conversation under the old id would write over whatever is left of the old one.
    if (created.sessionId === row.ccSessionId) throw new Error(`the new conversation came back under the old one's id (${created.sessionId})`)
    t.sessionId = created.sessionId
    // A new conversation holds none of the old one's context: nothing to compact.
    delete t.lastActiveAt
    const briefing = this.hook(() => this.lifecycle.briefing?.(row))
    if (briefing) t.opening = briefing
    else delete t.opening
    appendThreadEvent(t.id, { type: 'notice', text: LOST_CONVERSATION })
    return created
  }

  /**
   * Trust the session's own hooks (codex-acp): Codex runs a hook only once its
   * hash is trusted, and the adapter has no flag that skips the check, so
   * runcastle's generated guards and status line would otherwise never fire.
   * A CLI that cannot list its hooks still runs the conversation; it is logged.
   */
  private async trustHooks(conn: acp.ClientConnection, cwd: string): Promise<void> {
    try {
      const listed = await conn.agent.request<{ hooks?: CodexHook[] }>(CODEX_HOOKS_LIST, { cwd })
      const hooks = (listed?.hooks ?? []).filter((h) => h.trustStatus !== 'trusted').map(({ key, currentHash }) => ({ key, currentHash }))
      if (hooks.length) await conn.agent.request(CODEX_HOOKS_TRUST, { cwd, hooks })
    } catch (err) {
      console.error(`could not trust the Codex hooks in ${cwd}`, err)
    }
  }

  private async failStart(t: Thread, err: unknown): Promise<void> {
    if (t.state === 'stopped') return
    if (t.tookOver && t.state === 'starting') {
      console.error(`thread ${t.id}: its agent, started ahead of a message, could not open; starting it again`, err)
      return this.startAgain(t)
    }
    this.detach(t)
    this.keepUndelivered(t)
    await this.endProcess(t)
    this.ended(t, 'crashed', failedStartText(err))
  }

  private crashed(t: Thread, stderr: string): void {
    if (t.state === 'stopped') return
    if (t.early) {
      this.keepStderr(t.id, stderr)
      this.notEarly.add(t.id)
      return void this.dropEarly(t.id)
    }
    const starting = t.state === 'starting'
    if (starting && t.tookOver) {
      this.keepStderr(t.id, stderr)
      return this.startAgain(t)
    }
    this.detach(t)
    this.keepUnheard(t)
    // The adapter is gone, but what it started may not be.
    void this.endProcess(t)
    this.keepStderr(t.id, stderr)
    this.ended(t, 'crashed', crashText(stderr))
  }

  /** A dead process's stderr, for whoever debugs it: appended to the session dir's log, never the thread. */
  private keepStderr(threadId: string, stderr: string): void {
    if (!stderr.trim()) return
    const path = join(sessionDir(threadId), STDERR_LOG)
    try {
      mkdirSync(sessionDir(threadId), { recursive: true })
      appendFileSync(path, `--- ${new Date().toISOString()} the agent process exited\n${stderr.trimEnd()}\n`)
      console.error(`thread ${threadId}: the agent process exited; its stderr is in ${path}`)
    } catch (err) {
      console.error(`thread ${threadId}: the agent process exited; its stderr could not be kept`, err, stderr)
    }
  }

  /**
   * The row's process is over: say so on the thread, mark the row ended, and
   * let the lifecycle react. Nothing at all when the session was superseded.
   */
  private ended(t: Thread, reason: StopReason, error?: string, shutdownCut = false): void {
    if (this.superseded(t)) return
    appendThreadEvent(t.id, { type: 'process', state: 'stopped', ...(error !== undefined ? { error } : {}), ...(shutdownCut ? { shutdown: true as const } : {}) })
    const row = markSessionEnded(this.ctx, t.id)
    if (row) this.hook(() => this.lifecycle.stopped?.(row, reason, t.startedBy))
  }

  /**
   * Whether a newer process of `t`'s session already runs: a stop that finishes
   * after a prompt started the conversation again. Such a stop is over for the
   * old process only. It neither ends the row, says the session stopped, nor
   * runs the stop's cleanup (a worker's folder, a lead's drive, a project
   * session's landing), all of which belong to the process that replaced it
   * (the-orchestrator-is-never-locked-out decision 1).
   */
  private superseded(t: Thread): boolean {
    const current = this.threads.get(t.id)
    return current !== undefined && current !== t
  }

  /** Run a lifecycle hook; one that throws is logged, never the thread's failure. */
  private hook<T>(fn: () => T): T | undefined {
    try {
      return fn()
    } catch (err) {
      console.error('thread lifecycle hook failed', err)
      return undefined
    }
  }

  /**
   * End the thread's process and everything it started, resolving once they are
   * gone. Until then the thread's entry in `stopping` holds any new start of the
   * same conversation.
   */
  private endProcess(t: Thread, graceMs?: number): Promise<void> {
    const proc = t.proc
    if (!proc) return Promise.resolve()
    const ending = proc.kill(graceMs !== undefined ? { graceMs } : undefined).catch((err) => console.error(`thread ${t.id}: stopping its process failed`, err))
    this.holdStarts(t.id, Promise.all([this.stopping.get(t.id), ending]).then(() => {}))
    return ending
  }

  /** A new start of the thread waits until `gone`. */
  private holdStarts(threadId: string, gone: Promise<void>): void {
    this.stopping.set(threadId, gone)
    void gone.then(() => {
      if (this.stopping.get(threadId) === gone) this.stopping.delete(threadId)
    })
  }

  /** Forget the thread's process: no more events from it, no asks left waiting. */
  private detach(t: Thread): void {
    t.state = 'stopped'
    // A queue the stop drops never said what it carried: it goes with the next prompt.
    // An early process had none, and the prompt it is dropped for may have just claimed its own.
    if (!t.early) this.claimedHeld.delete(t.id)
    releaseSlot(t.turn)
    if (this.threads.get(t.id) === t) this.threads.delete(t.id)
    if (this.early.get(t.id) === t) this.early.delete(t.id)
    if (t.idle) clearTimeout(t.idle)
    if (t.windowEnds) clearTimeout(t.windowEnds)
    this.settleAsk(t, 'cancelled')
    t.conn?.close()
  }

  // ---- turns ----

  private logPrompt(threadId: string, item: Queued, steered = false): void {
    appendThreadEvent(threadId, {
      type: 'prompt',
      id: item.id,
      text: item.text,
      ...(item.images ? { images: item.images } : {}),
      source: item.source,
      ...(steered ? { steered: true } : {}),
      ...(item.hidden ? { hidden: true } : {}),
      ...(item.display ? { display: item.display } : {}),
      ...(item.held ? { held: true } : {}),
      ...(item.compaction ? { compaction: item.compaction } : {}),
    })
    item.logged = true
    // A message moves the turn the header and the sidebar read off the log:
    // they move now, not at the turn's start.
    publishTurn(this.ctx, threadId)
  }

  /**
   * Log an event that moves whether the thread waits on the human (a turn's end,
   * an ask and its answer) and push `turn` whatever the awaiting bit did: the
   * header and the sidebar read the turn off the log, and Claude Code's
   * Stop hook sets the bit before ACP says the turn ended, so a flip of the bit
   * may come before the log says anything.
   */
  private logAwaits(threadId: string, body: ThreadEventBody): void {
    appendThreadEvent(threadId, body)
    publishTurn(this.ctx, threadId)
  }

  /** Log a held prompt and keep its text, on disk, ahead of the thread's next prompt. */
  private hold(threadId: string, text: string, source: PromptOptions['source'], display?: PromptDisplay): { promptId: string } {
    const item: Queued = { id: newId('prompt'), text, blocks: [], source, ...(display ? { display } : {}), held: true, logged: false }
    this.logPrompt(threadId, item)
    this.keepHeld(threadId, text)
    return { promptId: item.id }
  }

  /** Add `text` to what the thread's next prompt carries ahead of its words. */
  private keepHeld(threadId: string, text: string, first = false): void {
    if (text === '') return
    const pending = readPendingFork(threadId)
    const held = pending.held ?? []
    const entry = { id: newId('held'), text }
    writePendingFork(threadId, { ...pending, held: first ? [entry, ...held] : [...held, entry] })
  }

  /**
   * A process that is gone was never sent what was queued for it (a start that
   * failed was sent nothing): it rides ahead of the next message, in order
   * (features-start-faster decision 3), with whatever each was already carrying.
   */
  private keepUndelivered(t: Thread): void {
    for (const item of t.queue.splice(0)) {
      if (item.hidden || item.compaction) continue
      this.takeHeld(t.id, item)
      // Apart, so the same words sent again are known as said ({@link prompt}).
      if (item.ahead !== undefined) this.keepHeld(t.id, item.ahead)
      this.keepHeld(t.id, item.text)
    }
  }

  /** {@link keepUndelivered}, with what was steered into the turn and never read; says whether there was any. */
  private keepUnheard(t: Thread): boolean {
    t.queue.unshift(...(t.turn?.steered?.splice(0) ?? []))
    const any = t.queue.length > 0
    this.keepUndelivered(t)
    return any
  }

  /** The prompt is going to the agent: what it carries is said, so it leaves the disk. */
  private takeHeld(threadId: string, item: Queued): void {
    if (!item.heldIds?.length) return
    const sent = new Set(item.heldIds)
    const pending = readPendingFork(threadId)
    writePendingFork(threadId, { ...pending, held: (pending.held ?? []).filter((h) => !sent.has(h.id)) })
    const claimed = this.claimedHeld.get(threadId)
    for (const id of sent) claimed?.delete(id)
    item.heldIds = undefined
  }

  /** Whether the human chose to have stopped chats carry on when the usage limit resets (decision 25). */
  private carriesOnAfterLimit(): boolean {
    return this.ctx.config.carryOnAfterLimit === 'on'
  }

  /**
   * A turn the account's usage limit stopped (agents-are-woken-only-when-it-matters
   * decision 25), however it ended (a-usage-limit-never-strands-work decision 1).
   * What runcastle said is kept for the next prompt, first, without a reset
   * line it carried; for the human's own turn, only what rode ahead of their
   * words; a turn the agent started by itself (no `item`) keeps nothing. With
   * the setting off, the chat's line offers the setting. With it on, the chat is
   * held: woken a little after the reset, or tried again in a few minutes when
   * runcastle cannot tell when that is. A chat already held tried again and hit
   * the limit (decision 3): it says so once, and waits for the limit's own reset
   * if the report shows one still standing, else tries again later.
   */
  private async stoppedByLimit(t: Thread, item?: Queued): Promise<void> {
    if (item?.source === 'runcastle') {
      const first = item.blocks[0]
      const said = first?.type === 'text' ? first.text : item.text
      this.keepHeld(t.id, said.endsWith(USAGE_RESET_LINE) ? said.slice(0, -USAGE_RESET_LINE.length).trimEnd() : said, true)
    } else if (item?.ahead !== undefined) {
      this.keepHeld(t.id, item.ahead, true)
    }
    const now = Date.now()
    const limits = (await this.usage(t.id)).limits
    const held = this.carriesOnAfterLimit() ? this.limitHold(t.id) : undefined
    // A try that hit the limit again trusts only a limit the report shows used up: any other reset is not this one.
    const at = held ? limitStandsUntil(limits, now) : limitLiftsAt(limits, now)
    if (at !== undefined) this.limitedUntil.set(this.runtimeOf(t.id), at)
    if (!this.carriesOnAfterLimit()) {
      appendThreadEvent(t.id, {
        type: 'notice',
        text: `The usage limit stopped this turn. Runcastle can ${CARRY_ON_SETTING.phrase} when the limit resets.`,
        setting: CARRY_ON_SETTING,
      })
      // Only the human can start it again: the one need runcastle sets itself (needs-you decision 9).
      setWait(this.ctx, t.id, USAGE_LIMIT_WHY, 'runcastle')
      return
    }
    const wakeAt = at !== undefined ? at + this.usageResetGraceMs : now + this.usageRetryMs
    if (held) {
      if (!held.told) appendThreadEvent(t.id, { type: 'notice', text: notLiftedYet(wakeAt) })
      return this.holdForLimit(t.id, wakeAt, true)
    }
    appendThreadEvent(t.id, {
      type: 'notice',
      text:
        at !== undefined
          ? `The usage limit stopped this turn. Runcastle carries on at ${formatResets(new Date(at))}.`
          : `The usage limit stopped this turn. Runcastle could not tell when it resets, so it tries again every ${everyText(this.usageRetryMs)}.`,
    })
    this.holdForLimit(t.id, wakeAt, false)
  }

  /** Whether the thread's turn just over ended on the limit notice ({@link turnSaysLimit}), its last words written first. */
  private turnSaidLimit(threadId: string): boolean {
    flushThreadLog(threadId)
    return turnSaysLimit(readThreadEvents(threadId))
  }

  /**
   * A turn the agent started by itself ran while the chat was held: the limit
   * has lifted. With nothing held for it, the hold goes; with something held,
   * its wake fires now, so what was held is said.
   */
  private ranPastLimit(threadId: string): void {
    if (!this.limitHold(threadId)) return
    if ((readPendingFork(threadId).held ?? []).length === 0) return this.dropLimitHold(threadId)
    this.armResetWake(threadId, Date.now())
  }

  /** The runtime a thread runs on. */
  private runtimeOf(threadId: string): AgentRuntime {
    return getSessionRow(this.ctx, threadId)?.runtime ?? DEFAULT_RUNTIME
  }

  /** The thread's hold for the usage limit, as its row keeps it: when its wake fires, and whether "not lifted yet" was said. */
  private limitHold(threadId: string): { at: number; told: boolean } | undefined {
    return getLimitHold(this.ctx, threadId)
  }

  /** Hold the thread for the usage limit until `wakeAt`, kept on its row so a restart arms it again (decision 5), and arm the wake. */
  private holdForLimit(threadId: string, wakeAt: number, told: boolean): void {
    setLimitHold(this.ctx, threadId, wakeAt, told)
    this.armResetWake(threadId, wakeAt)
  }

  /** The thread is no longer held for the usage limit: a turn of it ran, it was archived, or the setting went off. */
  private dropLimitHold(threadId: string): void {
    this.dropResetWake(threadId)
    clearLimitHold(this.ctx, threadId)
  }

  /** Forget a thread's reset wake timer, if it has one. */
  private dropResetWake(threadId: string): void {
    const timer = this.resetWakes.get(threadId)
    if (timer) clearTimeout(timer)
    this.resetWakes.delete(threadId)
  }

  /** Arm the thread's one wake for `wakeAt` (one already past fires at once), in place of any it had. */
  private armResetWake(threadId: string, wakeAt: number): void {
    this.dropResetWake(threadId)
    const timer = setTimeout(() => {
      this.resetWakes.delete(threadId)
      void this.limitWakeFired(threadId).catch((err) => console.error('usage reset wake failed', err))
    }, Math.max(0, wakeAt - Date.now()))
    timer.unref?.()
    this.resetWakes.set(threadId, timer)
  }

  /**
   * A held thread's wake fired (decision 3). With the setting turned off
   * meanwhile, the hold goes and what is held waits for the human's next
   * message. Else the usage is read fresh: a limit still used up with a reset
   * ahead moves the wake there and starts nothing, saying so once; otherwise
   * the chat carries on, its held words riding the reset line.
   */
  private async limitWakeFired(threadId: string): Promise<void> {
    if (!getSessionRow(this.ctx, threadId)) return
    const runtime = this.runtimeOf(threadId)
    if (!this.carriesOnAfterLimit()) {
      if ((this.limitedUntil.get(runtime) ?? 0) <= Date.now()) this.limitedUntil.delete(runtime)
      return this.dropLimitHold(threadId)
    }
    // Read now, not from the minute's cache: the wakes of one limit fire together and share this one read.
    const report = await this.readUsageNow(runtime)
    const now = Date.now()
    const stands = report ? limitStandsUntil(report.limits, now) : undefined
    if (stands !== undefined) {
      this.limitedUntil.set(runtime, stands)
      const wakeAt = stands + this.usageResetGraceMs
      if (!this.limitHold(threadId)?.told) appendThreadEvent(threadId, { type: 'notice', text: notLiftedYet(wakeAt) })
      return this.holdForLimit(threadId, wakeAt, true)
    }
    // Read and not used up, the account is free; a failed read leaves only a mark already past to go.
    if (report || (this.limitedUntil.get(runtime) ?? 0) <= now) this.limitedUntil.delete(runtime)
    await this.prompt(threadId, { text: USAGE_RESET_LINE }, { source: 'runcastle' })
  }

  private enqueue(t: Thread, item: Queued): void {
    t.queue.push(item)
    this.pump(t)
  }

  /** Send the next queued prompt when the agent runs and no turn does; otherwise arm the idle stop. */
  private pump(t: Thread): void {
    if (t.state !== 'running' || t.turn) return
    const next = t.queue.shift()
    if (!next) return this.armIdle(t)
    if (t.reopen) return void this.reopen(t, next)
    // A lead quiet past the resume gap is compacted before the turn it comes back to (decision 6c).
    const ahead = this.resumeCompaction(t, next)
    if (ahead) t.queue.unshift(next)
    const item = ahead ?? next
    if (!item.logged) this.logPrompt(t.id, item)
    void this.runTurn(t, item)
  }

  /**
   * Reopen the thread's process on the model the human picked that its
   * adapter does not list (`setConfig`), between turns: the conversation goes
   * on in a new process launched on that model, with what was queued.
   */
  private async reopen(t: Thread, next: Queued): Promise<void> {
    const queue = [next, ...t.queue]
    t.queue = []
    await this.stop(t.id, 'idle')
    // A message sent while it stopped already started the new process: the queue goes ahead of it.
    this.sendOn(t.id, queue)
  }

  private async runTurn(t: Thread, item: Queued): Promise<void> {
    this.takeHeld(t.id, item)
    if (t.idle) clearTimeout(t.idle)
    const turn = this.newTurn(t)
    if (item.compaction) {
      const before = contextUsed(readThreadEvents(t.id))
      turn.compaction = { trigger: item.compaction, ...(before !== undefined ? { before } : {}) }
    }
    t.turn = turn
    // A turn held by its account's usage limit waits here, its prompt logged.
    const slotRow = getSessionRow(this.ctx, t.id)
    turn.withdraw = new AbortController()
    const slot = slotRow ? this.turnSlot(slotRow, turn.withdraw.signal) : undefined
    if (slot) {
      turn.waiting = item
      turn.release = await slot
      delete turn.waiting
      if (isStopped(t) || t.turn !== turn) return releaseSlot(turn)
    }
    markAgentWorking(this.ctx, t.id)
    appendThreadEvent(t.id, { type: 'turn_started' })
    // A pick made before this prompt is judged by this turn's replies.
    const pick = this.picks.get(t.id)
    if (pick) pick.armed = true
    // Taken before the agent hears the prompt, so nothing it does is in it.
    await turn.snapshot
    // Stopped meanwhile: the stop closed the turn.
    if (t.turn !== turn || isStopped(t)) return releaseSlot(turn)
    if (turn.unheardCancel) return this.endUnheardTurn(t, turn, item)
    // Watched from when the agent hears the prompt: the snapshot is no silence of its.
    const bounds = slotRow ? this.stallBounds(slotRow) : undefined
    // A worker's compaction is not its lead's to retry; a chat's is watched like any turn, its bounds being far past one.
    if (bounds && (!item.compaction || bounds.sinceOutput)) {
      turn.watch = { bounds, open: t.stillOpen ?? new Map(), source: item.source }
      t.stillOpen = undefined
      this.armStall(t, turn)
    }
    turn.prompted = true
    // The opening rides after the prompt's own words, so a human's message
    // still reads as the human's (the UserPromptSubmit hook looks at its start).
    // A command is never given it: the opening would become the command's argument.
    const [first, ...rest] = item.blocks
    // The thread says it was briefed, so no title made of the opening names it (`naming.ts`).
    const opening = item.hidden ? undefined : t.opening
    const prompt: acp.ContentBlock[] =
      opening && first?.type === 'text' ? [{ type: 'text', text: `${first.text}\n\n${opening}` }, ...rest] : item.blocks
    if (!item.hidden) t.opening = undefined
    if (prompt !== item.blocks) appendThreadEvent(t.id, { type: 'briefed' })
    let end: Extract<ThreadEventBody, { type: 'turn_ended' }>
    try {
      const res = await t.conn!.agent.request(acp.methods.agent.session.prompt, { sessionId: t.sessionId!, prompt })
      const reason = TurnEnd.safeParse(res.stopReason)
      end = { type: 'turn_ended', reason: reason.success ? reason.data : 'end_turn' }
    } catch (err) {
      // A stopped process's own event closes the turn.
      if (t.state === 'stopped') return
      end = { type: 'turn_ended', reason: 'error', error: errorText(err) }
    }
    endWatch(turn)
    // The watch cancelled it: the turn failed, and says why.
    if (turn.watch?.stalled) end = { type: 'turn_ended', reason: 'error', error: turn.watch.stalled }
    const failedOnLimit = end.reason === 'error' && !item.hidden && isUsageLimitText(end.error ?? '')
    if (failedOnLimit) void this.stoppedByLimit(t, item).catch((err) => console.error('usage limit hold failed', err))
    if (t.state === 'stopped') return
    // A turn whose agent never said which model replied (Codex) leaves its pick unjudged: it took.
    if (pick?.armed && this.picks.get(t.id) === pick) this.picks.delete(t.id)
    const files = await this.turnFiles(t, turn)
    if (isStopped(t)) return
    // The limit also ends a turn as any other, with its notice for the reply (decision 1).
    const endedOnLimit = !failedOnLimit && !item.hidden && end.reason !== 'error' && end.reason !== 'cancelled' && this.turnSaidLimit(t.id)
    if (endedOnLimit) void this.stoppedByLimit(t, item).catch((err) => console.error('usage limit hold failed', err))
    const limited = failedOnLimit || endedOnLimit
    // A turn ran past the limit: the chat is held no longer.
    if (!limited && !item.hidden && !item.compaction) this.dropLimitHold(t.id)
    t.turn = null
    releaseSlot(turn)
    this.logAwaits(t.id, { ...end, ...(files.length ? { files } : {}) })
    markAwaitingInput(this.ctx, t.id)
    t.turnEndedAt = Date.now()
    this.watchWindow(t)
    const row = getSessionRow(this.ctx, t.id)
    // The turn may have written files: the composer's `@` lists them afresh.
    if (row) forgetWorktreeFiles(row.worktreePath)
    if (item.compaction) return this.compacted(t, end.reason)
    // Read before the lifecycle ends the run and makes the thread the lead's ordinary chat.
    const planned = item.source === 'runcastle' && row?.purpose === 'self-plan'
    if (row) {
      const ending: TurnEnding = {
        reason: end.reason,
        ...(end.error !== undefined ? { error: end.error } : {}),
        ...backgroundOf(t),
        ...(limited ? { usageLimit: true } : {}),
        ...(t.queue.length ? { queued: true } : {}),
      }
      this.hook(() => this.lifecycle.turnEnded?.(row, item.source, ending))
    }
    // A self-planning run is over: the lead is compacted while its cache is warm (decision 6a).
    if (planned && this.compactNow(t, 'planned')) return
    this.pump(t)
  }

  /**
   * A compaction's turn ended. It is not a turn as far as the feature is
   * concerned (decision 14): no lifecycle runs, so nothing is announced, no
   * self-planning run ends again, and what the feature waits on stays. The idle
   * stop it went ahead of goes on unless something came meanwhile; otherwise the
   * idle timer starts over from now.
   */
  private compacted(t: Thread, reason: TurnEnd): void {
    const stop = t.stopAfterCompaction && reason !== 'cancelled' && !t.queue.length && !t.ask
    t.stopAfterCompaction = false
    if (stop) return void this.stop(t.id, 'idle')
    this.pump(t)
  }

  private newTurn(t: Thread): Turn {
    const cwd = getSessionRow(this.ctx, t.id)?.worktreePath ?? ''
    return { diffs: new Map(), snapshot: snapshotWorktree(cwd).catch(() => null) }
  }

  /** Agent output on a watched turn: it made progress; a tool call opens or closes. */
  private noteProgress(t: Thread, turn: Turn, sessionId: string, update: acp.SessionUpdate): void {
    const watch = turn.watch
    if (!watch) return
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      const key = `${sessionId}:${update.toolCallId}`
      if (update.status === 'completed' || update.status === 'failed') watch.open.delete(key)
      else if (update.sessionUpdate === 'tool_call' && !watch.open.has(key)) watch.open.set(key, Date.now())
    }
    this.armStall(t, turn)
  }

  /**
   * Arm the watch's one timer (decision 9): with no tool call open, for the
   * silence bound from now; with one open, for the command ceiling from when
   * the oldest opened, however much it says meanwhile, or from now for bounds
   * that count from the last output.
   */
  private armStall(t: Thread, turn: Turn): void {
    const watch = turn.watch
    // A stalled turn's timer is its kill: output while it winds down does not put it off.
    if (!watch || watch.stalled) return
    if (watch.timer) clearTimeout(watch.timer)
    const { silenceMs, commandMs, sinceOutput } = watch.bounds
    const [ms, why] =
      sinceOutput && (watch.open.size > 0 || t.agents.length > 0 || t.tasks.length > 0)
        ? [commandMs, `no progress for ${spanText(commandMs)}`]
        : watch.open.size > 0
          ? [Math.min(...watch.open.values()) + commandMs - Date.now(), `one command ran past ${spanText(commandMs)}`]
          : [silenceMs, `no progress for ${spanText(silenceMs)}`]
    watch.timer = setTimeout(() => void this.stall(t, turn, why), Math.max(0, ms))
    watch.timer.unref?.()
  }

  /** A watched turn stalled: cancel it, so it ends as an error saying so. A turn waiting on the human's answer is not stalled. */
  private async stall(t: Thread, turn: Turn, why: string): Promise<void> {
    const watch = turn.watch
    if (!watch || t.turn !== turn || isStopped(t)) return
    if (t.ask) return this.armStall(t, turn)
    // One the agent started by itself asked for nothing: it is over, with nothing to cancel.
    if (turn.self) return this.endSelfTurn(t, turn, 'end_turn')
    watch.stalled = `stalled: ${why}`
    appendThreadEvent(t.id, { type: 'notice', text: `Runcastle stopped this turn as stalled: ${why}.` })
    watch.timer = setTimeout(
      () => void this.killStalled(t, turn).catch((err) => console.error('stall kill failed', err)),
      watch.bounds.killGraceMs ?? STALL_KILL_GRACE_MS,
    )
    watch.timer.unref?.()
    await this.cancel(t.id).catch((err) => console.error('stall cancel failed', err))
  }

  /**
   * A stalled turn whose agent ignored the cancel past the grace: kill its
   * process. The turn ends as the stall error, so the lifecycle's retry step
   * (a worker's, decision 8) prompts again, which resumes the conversation in
   * a fresh process. What was sent to it meanwhile, and what still waited, goes
   * to that process too, or to one started for it.
   */
  private async killStalled(t: Thread, turn: Turn): Promise<void> {
    const watch = turn.watch
    if (!watch?.stalled || t.turn !== turn || isStopped(t)) return
    const error = `${watch.stalled}, and its agent ignored the cancel`
    appendThreadEvent(t.id, { type: 'notice', text: 'The agent did not stop the stalled turn, so runcastle stopped its process.' })
    const undelivered = [...(turn.steered?.splice(0) ?? []), ...t.queue.splice(0)]
    // Still claimed by what goes on to the next process.
    const claimed = this.claimedHeld.get(t.id)
    this.detach(t)
    if (claimed && undelivered.length) this.claimedHeld.set(t.id, claimed)
    await this.endProcess(t)
    if (turn.quiet) clearTimeout(turn.quiet)
    const files = await this.turnFiles(t, turn)
    appendThreadEvent(t.id, { type: 'turn_ended', reason: 'error', error, ...(files.length ? { files } : {}) })
    // A prompt already started the conversation again: its retry is done, and the rest is the new process's.
    if (!this.superseded(t)) {
      appendThreadEvent(t.id, { type: 'process', state: 'stopped' })
      const row = markSessionEnded(this.ctx, t.id)
      // A compaction is no turn of the feature's (decision 14).
      if (row && !turn.compaction) this.hook(() => this.lifecycle.turnEnded?.(row, watch.source, { reason: 'error', error, ...(undelivered.length ? { queued: true } : {}) }))
      if (row) this.hook(() => this.lifecycle.stopped?.(row, 'stalled', t.startedBy))
    }
    this.sendOn(t.id, undelivered)
  }

  /** Send what one process of the thread was never sent to the one that runs now, ahead of what waits there; none runs: start one. */
  private sendOn(threadId: string, undelivered: Queued[]): void {
    if (undelivered.length === 0) return
    const running = this.threads.get(threadId)
    if (running) {
      running.queue.unshift(...undelivered)
      return this.pump(running)
    }
    this.start(this.row(threadId), undelivered[0].source).queue.push(...undelivered)
  }

  /**
   * What the turn changed: every file whose content moved in the worktree since
   * the turn began (a shell command's writes too), and the edit tools' diffs
   * for any file git does not see; paths relative to the worktree.
   */
  private async turnFiles(t: Thread, turn: Turn): Promise<FileChange[]> {
    const snap = await turn.snapshot
    const root = snap?.root ?? getSessionRow(this.ctx, t.id)?.worktreePath ?? ''
    const worktree = snap ? await worktreeChanges(snap).catch((): ToolDiff[] => []) : []
    const seen = new Set(worktree.map((d) => d.path))
    const edits = [...turn.diffs.values()].flat().map((d) => ({ ...d, path: worktreeRelative(root, d.path) }))
    return fileChanges([...worktree, ...edits.filter((d) => !seen.has(d.path))])
  }

  /**
   * Agent output with no turn running: the agent started a turn by itself
   * (Claude Code answering a background command that finished). It is wrapped
   * in a turn like any other, ended by Claude's session going idle
   * ({@link onSdkMessage}) or, on a runtime that has no such signal, by going
   * quiet for {@link SELF_TURN_QUIET_MS}. The signal may never come, so the
   * first kind is watched too ({@link SELF_TURN_STALL}).
   */
  private selfTurn(t: Thread): Turn {
    if (t.idle) clearTimeout(t.idle)
    const turn: Turn = { ...this.newTurn(t), self: true }
    t.turn = turn
    markAgentWorking(this.ctx, t.id)
    appendThreadEvent(t.id, { type: 'turn_started', source: 'agent' })
    if (this.saysWhenIdle(t)) {
      turn.watch = { bounds: this.selfTurnStall, open: new Map(), source: 'runcastle' }
      this.armStall(t, turn)
    }
    return turn
  }

  /** Push a quiet-ended self-started turn's end back: the agent still says things. */
  private stillTalking(t: Thread, turn: Turn): void {
    if (!turn.self || this.saysWhenIdle(t)) return
    if (turn.quiet) clearTimeout(turn.quiet)
    turn.quiet = setTimeout(() => void this.endSelfTurn(t, turn, 'end_turn'), this.selfTurnQuietMs)
    turn.quiet.unref?.()
  }

  /** Claude reports its session going idle (forwarded SDK `session_state_changed`). */
  private saysWhenIdle(t: Thread): boolean {
    return (getSessionRow(this.ctx, t.id)?.runtime ?? DEFAULT_RUNTIME) === 'claude-code'
  }

  /**
   * Cancel a turn the agent has not heard: one still waiting for its slot
   * (burns-become-workers decision 15), or one cancelled before its prompt was
   * sent. It ends cancelled, and gives back its slot (a slot granted later is
   * given back when it comes).
   */
  private endUnheardTurn(t: Thread, turn: Turn, item: Queued): void {
    delete turn.waiting
    releaseSlot(turn)
    t.turn = null
    this.logAwaits(t.id, { type: 'turn_ended', reason: 'cancelled' })
    markAwaitingInput(this.ctx, t.id)
    t.turnEndedAt = Date.now()
    // A compaction is no turn of the feature's (decision 14): it ends as one, with no lifecycle.
    if (item.compaction) return this.compacted(t, 'cancelled')
    const row = getSessionRow(this.ctx, t.id)
    if (row) this.hook(() => this.lifecycle.turnEnded?.(row, item.source, { reason: 'cancelled' }))
    this.pump(t)
  }

  /** `gaveWay`: the human's message takes its place while the agent works on, so what it runs is the next turn's to watch. */
  private async endSelfTurn(t: Thread, turn: Turn, reason: 'end_turn' | 'cancelled', gaveWay = false): Promise<void> {
    if (t.turn !== turn) return
    if (turn.quiet) clearTimeout(turn.quiet)
    endWatch(turn)
    const files = await this.turnFiles(t, turn)
    // Ended meanwhile: by the stop that closed it, or by another end signal.
    if (isStopped(t) || t.turn !== turn) return
    t.turn = null
    t.stillOpen = gaveWay ? turn.watch?.open : undefined
    this.logAwaits(t.id, { type: 'turn_ended', reason, ...(files.length ? { files } : {}), ...(gaveWay ? { gaveWay: true as const } : {}) })
    markAwaitingInput(this.ctx, t.id)
    t.turnEndedAt = Date.now()
    this.watchWindow(t)
    // The limit may stop a turn the agent started by itself too (decision 1): the chat is held as for any other.
    const limited = reason === 'end_turn' && this.turnSaidLimit(t.id)
    if (limited) void this.stoppedByLimit(t).catch((err) => console.error('usage limit hold failed', err))
    else if (reason === 'end_turn') this.ranPastLimit(t.id)
    // Its end is heard like any other: a worker may have handed back in it.
    const row = getSessionRow(this.ctx, t.id)
    if (row) {
      const ending: TurnEnding = { reason, ...backgroundOf(t), ...(limited ? { usageLimit: true } : {}), ...(t.queue.length ? { queued: true } : {}) }
      this.hook(() => this.lifecycle.turnEnded?.(row, 'agent', ending))
    }
    this.pump(t)
  }

  /**
   * Steer a human prompt (or a runcastle one sent with `steer`) into the running
   * turn; when the turn has just ended, it is the next prompt. An agent takes
   * none into a turn it started by itself (claude-agent-acp): that turn ends
   * here, so the message goes now and not when the agent next goes idle.
   */
  private async steer(t: Thread, item: Queued): Promise<void> {
    this.takeHeld(t.id, item)
    const turn = t.turn
    if (turn) (turn.steered ??= []).push(item)
    try {
      const res = await t.conn!.agent.request<{ outcome?: string }>(STEER_METHOD, {
        sessionId: t.sessionId,
        prompt: item.blocks,
        _meta: { steering: { idleBehavior: 'promptRequired' } },
      })
      if (res?.outcome !== 'promptRequired') return
    } catch {
      if (t.state === 'stopped') return
    }
    if (turn?.steered) turn.steered = turn.steered.filter((x) => x !== item)
    this.enqueue(t, item)
    this.yieldSelfTurn(t)
  }

  /** A human's message waits: a turn the agent started by itself gives way to it, unless the agent asks them something. */
  private yieldSelfTurn(t: Thread): void {
    if (t.turn?.self && !t.ask) void this.endSelfTurn(t, t.turn, 'end_turn', true)
  }

  /**
   * A thread's background commands stop counting {@link BACKGROUND_WINDOW_MS}
   * after its turn ended, with nothing logged to say so: push a `turn` signal
   * then, so the sidebar and the header read it at once and not on their next
   * poll. A listed subagent has no window: while one is listed the window's end
   * changes nothing, and the list changing is logged (and signalled) itself.
   */
  private watchWindow(t: Thread): void {
    if (t.windowEnds) clearTimeout(t.windowEnds)
    if (t.turn || t.turnEndedAt === undefined || t.tasks.length === 0 || t.agents.length > 0) return
    const left = t.turnEndedAt + this.backgroundWindowMs - Date.now()
    if (left <= 0) return
    t.windowEnds = setTimeout(() => publishTurn(this.ctx, t.id), left)
    t.windowEnds.unref?.()
  }

  private armIdle(t: Thread): void {
    if (t.idle) clearTimeout(t.idle)
    t.idle = setTimeout(() => {
      if (this.threads.get(t.id) !== t || t.turn || t.ask || t.queue.length) return
      // A subagent still running is work, not idleness: look again later.
      if (t.agents.length) return this.armIdle(t)
      // A lead is compacted before it stops, while its cache is still warm (decision 6b); it stops when that ends.
      if (this.compactNow(t, 'idle')) t.stopAfterCompaction = true
      else void this.stop(t.id, 'idle')
    }, this.idleMs)
    t.idle.unref?.()
  }

  // ---- what the agent says and asks ----

  private onUpdate(t: Thread, sessionId: string, update: acp.SessionUpdate): void {
    if (t.state === 'stopped' || (t.loading && REPLAYED.has(update.sessionUpdate))) return
    // Settings are the process's and are kept up; the rest is the thread's, and waits for its prompt.
    if (t.early && update.sessionUpdate !== 'config_option_update' && update.sessionUpdate !== 'current_mode_update') {
      return void t.early.held.push(() => this.onUpdate(t, sessionId, update))
    }
    if (TURN_OUTPUT.has(update.sessionUpdate) && t.state === 'running' && !t.loading) {
      const turn = t.turn ?? (opensTurn(update) ? this.selfTurn(t) : null)
      if (turn) this.stillTalking(t, turn)
      // It speaks or acts after what was steered in: it works on, so the message is with it.
      if (turn && update.sessionUpdate !== 'tool_call_update' && update.sessionUpdate !== 'subagent_update') turn.steered = undefined
    }
    if (t.turn?.watch && TURN_OUTPUT.has(update.sessionUpdate) && !t.loading) this.noteProgress(t, t.turn, sessionId, update)
    // A subagent's file changes are the turn's too.
    if (t.turn && (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update')) {
      const diffs = toolDiffs(update.content)
      if (update.status === 'failed') t.turn.diffs.delete(update.toolCallId)
      else if (diffs.length) t.turn.diffs.set(update.toolCallId, diffs)
    }
    const own = !t.sessionId || sessionId === t.sessionId
    if (own && update.sessionUpdate === 'config_option_update') this.noteOptions(t, update.configOptions)
    // Codex lists no live background work: its subagents' start and end reports keep the list.
    const reported = own && t.subagentsByReport ? codexSubagents(update, t.agents, Date.now()) : null
    if (own && update.sessionUpdate === 'current_mode_update') {
      t.modeId = update.currentModeId
      t.proc?.onMode?.(update.currentModeId)
    }
    for (const mapped of t.map(update, own ? undefined : sessionId)) {
      const body = mapped.type === 'compacted' ? this.compaction(t, mapped) : mapped
      // The model a session opens on is logged once it runs, after the thread's own
      // choice is applied; the adapter's announcement while it opens is not news.
      if (body.type === 'model' && t.state === 'starting') continue
      if (body.type === 'model' && body.observed) {
        if (own) this.answeredOn(t, body)
        continue
      }
      // The adapter reports another model: the next reply is checked against it.
      if (body.type === 'model') t.answeredOn = undefined
      if (body.type === 'title') {
        // The runtime's generated title names a thread nobody named, unless it was made from
        // runcastle's opening or only names the session (see `naming.ts`); a name the human gave stays.
        const row = getSessionRow(this.ctx, t.id)
        if (row?.title) continue
        if (row && runtimeMayName(row, readThreadEvents(t.id)) && namesItsSubject(row, body.title)) {
          setSessionTitle(this.ctx, t.id, body.title)
        }
      }
      appendThreadEvent(t.id, body)
    }
    if (reported) {
      t.agents = reported
      this.logWork(t)
    }
  }

  /**
   * A compaction the agent reports, with why runcastle sent it (none: the
   * runtime compacted by itself inside a turn) and the context size before it.
   */
  private compaction(t: Thread, body: Extract<ThreadEventBody, { type: 'compacted' }>): ThreadEventBody {
    // The conversation no longer holds the docs it was sent: the next read sends
    // them in full, not as "unchanged" stubs. Claude Code's compact-source
    // SessionStart clears this too; this covers every runtime, Codex included.
    clearSentMemory(t.id)
    const sent = t.turn?.compaction
    const before = sent ? sent.before : contextUsed(readThreadEvents(t.id))
    return { ...body, ...(sent ? { trigger: sent.trigger } : {}), ...(before !== undefined ? { before } : {}) }
  }

  /**
   * A Claude session's forwarded SDK message: the background commands and
   * subagents it runs, when they change, and its session going idle, which ends
   * a turn it started by itself.
   */
  private onSdkMessage(t: Thread, message: unknown): void {
    if (t.state === 'stopped') return
    if (t.early) return void t.early.held.push(() => this.onSdkMessage(t, message))
    const mark = thoughtMark(message)
    if (mark) return void appendThreadEvent(t.id, mark)
    if (t.turn?.self && wentIdle(message)) return void this.endSelfTurn(t, t.turn, 'end_turn')
    const now = Date.now()
    const agents = backgroundAgents(message, t.agents, now)
    if (agents === null) return
    const tasks = backgroundTasks(message, t.tasks, now)
    if (!tasks && sameWork(agents, t.agents)) return
    t.tasks = tasks ?? t.tasks
    t.agents = agents
    // What it runs in the background moved, and with it which bound its turn is held to.
    if (t.turn) this.armStall(t, t.turn)
    this.logWork(t)
  }

  /** Log the background work a thread runs now; its work ending moves what the thread reads as, turn or no turn. */
  private logWork(t: Thread): void {
    this.logAwaits(t.id, { type: 'tasks', tasks: t.tasks, ...(t.agents.length ? { agents: t.agents } : {}) })
    this.watchWindow(t)
  }

  private unattended(t: Thread): boolean {
    return getSessionRow(this.ctx, t.id)?.purpose === 'self-plan'
  }

  /**
   * A permission request is never the human's (agents-never-stop-for-approval
   * decision 1): answered here at once by {@link permissionAnswer}, with a quiet
   * record in the log, and no ask opened. What must not run was refused earlier,
   * by the pre-tool guards.
   */
  private async onPermission(t: Thread, req: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    // Nothing was asked of it yet, so there is nothing to allow.
    const picked = t.early ? null : permissionAnswer(req)
    if (!picked) return { outcome: { outcome: 'cancelled' } }
    appendThreadEvent(t.id, {
      type: picked.kind.startsWith('allow') ? 'permission_allowed' : 'permission_refused',
      ...(req.toolCall.toolCallId ? { callId: req.toolCall.toolCallId } : {}),
      title: toolCallOf(req.toolCall).title,
      option: picked.optionId,
    })
    return { outcome: { outcome: 'selected', optionId: picked.optionId } }
  }

  private async onElicitation(t: Thread, req: acp.CreateElicitationRequest): Promise<acp.CreateElicitationResponse> {
    // No prompt was sent yet: a question would show an agent at work.
    if (t.early) return { action: 'cancel' }
    if (this.unattended(t)) {
      appendThreadEvent(t.id, { type: 'ask_resolved', id: newId('ask'), lines: [UNATTENDED_LINE] })
      return { action: 'decline' }
    }
    const questions = elicitationQuestions(req)
    if (questions) {
      const answer = await this.openAsk(t, { kind: 'question', id: newId('ask'), questions })
      if (answer === 'cancelled' || answer.kind !== 'question') return { action: 'cancel' }
      return elicitationAnswer(questions, answer.answers)
    }
    // An MCP server's own form or link.
    const ask = elicitationAsk(req, newId('ask'))
    if ('unsupported' in ask) {
      appendThreadEvent(t.id, { type: 'ask_resolved', id: newId('ask'), lines: [unsupportedLine(req, ask.unsupported)] })
      return { action: 'decline' }
    }
    const pending = this.openAsk(t, ask)
    if (t.ask && ask.kind === 'link') t.ask.elicitationId = (req as acp.ElicitationUrlMode).elicitationId
    const answer = await pending
    if (answer === 'cancelled') return { action: 'cancel' }
    if (answer.kind === 'form' && ask.kind === 'form') return { action: 'accept', content: formContent(ask, answer.values) }
    if (answer.kind === 'link') return { action: 'accept' }
    return { action: 'decline' }
  }

  /** The page a link ask opened was finished on the server's side (a sign-in completed): the dock goes. */
  private onElicitationComplete(t: Thread, elicitationId: string): void {
    const open = t.ask
    if (open?.ask.kind !== 'link' || open.elicitationId !== elicitationId) return
    appendThreadEvent(t.id, { type: 'ask_resolved', id: open.ask.id, lines: [{ what: 'Done', answer: open.ask.message }] })
    markAgentWorking(this.ctx, t.id)
    this.askHook(t.id, (row) => this.lifecycle.askAnswered?.(row))
    this.settleAsk(t, { kind: 'link', done: true })
  }

  /** Log the ask, tell the sidebar the agent waits, and hold until it is answered or withdrawn. */
  private openAsk(t: Thread, ask: Ask): Promise<AskAnswer | 'cancelled'> {
    if (t.state === 'stopped') return Promise.resolve('cancelled')
    this.settleAsk(t, 'cancelled')
    this.logAwaits(t.id, { type: 'ask', ask })
    markAwaitingInput(this.ctx, t.id)
    this.askHook(t.id, (row) => this.lifecycle.askOpened?.(row, ask.kind))
    return new Promise((settle) => {
      t.ask = { ask, settle }
    })
  }

  /** Run an ask's lifecycle hook on the thread's row. */
  private askHook(threadId: string, fn: (row: SessionRow) => void): void {
    const row = getSessionRow(this.ctx, threadId)
    if (row) this.hook(() => fn(row))
  }

  private settleAsk(t: Thread, answer: AskAnswer | 'cancelled'): void {
    const open = t.ask
    t.ask = undefined
    open?.settle(answer)
  }
}

/** A host of its own, for tests and for the process-wide one. */
export function createAgentHost(deps: AgentHostDeps): AgentHost {
  return new Host(deps)
}

const HOST_KEY = Symbol.for('runcastle.threads.host')
type GlobalWithHost = typeof globalThis & { [HOST_KEY]?: AgentHost }

/** The process-wide host, pinned on `globalThis` so a `bun --hot` reload keeps its processes. */
export function processAgentHost(ctx: AppCtx): AgentHost {
  const g = globalThis as GlobalWithHost
  const workerBounds = workerStallBounds()
  if (!g[HOST_KEY]) g[HOST_KEY] = createAgentHost({
      ctx,
      lifecycle: threadLifecycle(ctx),
      transport: spawnAdapter,
      turnSlot: workerTurnSlot(ctx),
      stallBounds: (row) => workerBounds(row) ?? CHAT_STALL,
    })
  return g[HOST_KEY]
}

/** Put a host (a fake agent behind it) in the process-wide slot; `undefined` clears it. */
export function setAgentHostForTests(host: AgentHost | undefined): void {
  const g = globalThis as GlobalWithHost
  if (host) g[HOST_KEY] = host
  else delete g[HOST_KEY]
}
