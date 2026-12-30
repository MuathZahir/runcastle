import * as z from 'zod'
import { EffortLevel } from './config'
import { WorkerKind } from './schemas'
import type { Busy } from './busy'
import type { EpicColor, EpicIconId } from './epic-look'
import type { Need } from './feature-need'
import type { PullRequestView } from './pull-request'
import { type FeatureSummary, FeatureSummarySchema } from './feature-summary'

/**
 * Threads (chat-as-web-components; ADR-0015). Every agent conversation is a
 * thread: the server turns the agent's ACP session updates, the prompts it
 * sends and the asks it answers into {@link ThreadEvent}s and appends them to
 * the thread's log; {@link foldThread} turns the log into the {@link ThreadView}
 * the web renders. Server and web fold with this same function, so a thread
 * reads the same from the log as it does live, and its behaviour is decided in
 * exactly one place.
 *
 * Tool calls carry ACP's own `kind` and `status` words, so mapping from the
 * protocol is a rename, not a translation.
 */

// ---- the leaf shapes, shared by events and the view ----

/** ACP's `ToolKind`: what a tool call does, which picks its glyph and verb. */
export const ToolKind = z.enum(['read', 'edit', 'delete', 'move', 'search', 'execute', 'think', 'fetch', 'other'])
export type ToolKind = z.infer<typeof ToolKind>

/** ACP's `ToolCallStatus`. */
export const ToolStatus = z.enum(['pending', 'in_progress', 'completed', 'failed'])
export type ToolStatus = z.infer<typeof ToolStatus>

/** One line of a file change. */
export const DiffLine = z.object({ op: z.enum([' ', '+', '-']), text: z.string() })
export type DiffLine = z.infer<typeof DiffLine>

export const ToolCall = z.object({
  id: z.string(),
  kind: ToolKind,
  /** What the call did, short: a path, a command, a query. */
  title: z.string(),
  status: ToolStatus,
  /** What it printed, for an `execute` or a failure. */
  output: z.string().optional(),
  /**
   * The index of the latest event that carried output, on a call sent without
   * it (chats-open-in-an-instant decision 1): that there is some, and which
   * version. The text is asked for (`thread.callOutput`) as the row opens.
   */
  outputAt: z.number().int().optional(),
  diff: z.object({ path: z.string(), lines: z.array(DiffLine) }).optional(),
})
export type ToolCall = z.infer<typeof ToolCall>

/** One file a turn changed, for the turn's changes card. */
export const FileChange = z.object({
  path: z.string(),
  added: z.number().int().nonnegative(),
  removed: z.number().int().nonnegative(),
  /**
   * The diff itself. Absent when it is not carried here (chats-open-fast
   * decision 3): a new turn end keeps it beside the log (`diffs`), and the
   * server never sends it with the log, so a changes card asks for one file's
   * lines (`thread.fileDiff`) as it opens. Empty for a binary or huge file.
   */
  lines: z.array(DiffLine).optional(),
})
export type FileChange = z.infer<typeof FileChange>

/**
 * An image on a prompt. In the log `src` is a reference the server can serve
 * (never inline base64, which would bloat every read); the web shows it in an
 * `<img>`. In the composer, before sending, it is a local object URL.
 */
export const Attachment = z.object({ id: z.string(), src: z.string(), name: z.string() })
export type Attachment = z.infer<typeof Attachment>

/**
 * What a file an agent showed turned out to be, decided once when it was shown
 * (`threads/shown.ts`): a picture in the chat, read in the viewer as Markdown,
 * HTML or plain text, handed to the browser, or downloaded.
 */
export const ShownAs = z.enum(['image', 'markdown', 'html', 'text', 'browser', 'download'])
export type ShownAs = z.infer<typeof ShownAs>

/** A file an agent showed: a copy kept with the thread, served at `src`. */
export const ShownFile = z.object({
  id: z.string(),
  src: z.string(),
  name: z.string(),
  /** Where it was when shown; relative to the session's worktree when it sat inside it. */
  path: z.string(),
  size: z.number().int().nonnegative(),
  as: ShownAs,
  caption: z.string().optional(),
})
export type ShownFile = z.infer<typeof ShownFile>

export const QuestionOption = z.object({ label: z.string(), description: z.string().optional() })
export type QuestionOption = z.infer<typeof QuestionOption>

export const Question = z.object({
  header: z.string(),
  question: z.string(),
  options: z.array(QuestionOption),
  multiSelect: z.boolean().optional(),
})
export type Question = z.infer<typeof Question>

/** What every field of an MCP server's form carries, whatever it holds. */
const FormFieldBase = {
  /** The key its value is sent back under. */
  key: z.string(),
  title: z.string(),
  description: z.string().optional(),
  required: z.boolean().optional(),
}

/**
 * One field of a form an MCP server asks the human to fill (an ACP form
 * elicitation): only the flat primitives MCP allows, each its own control.
 */
export const FormField = z.discriminatedUnion('type', [
  z.object({ ...FormFieldBase, type: z.literal('string'), format: z.enum(['email', 'uri', 'date']).optional(), default: z.string().optional() }),
  z.object({ ...FormFieldBase, type: z.literal('number'), integer: z.boolean().optional(), default: z.number().optional() }),
  z.object({ ...FormFieldBase, type: z.literal('boolean'), default: z.boolean().optional() }),
  /** A single choice; `value` is what is sent, `label` what is shown. */
  z.object({
    ...FormFieldBase,
    type: z.literal('enum'),
    options: z.array(z.object({ value: z.string(), label: z.string() })),
    default: z.string().optional(),
  }),
])
export type FormField = z.infer<typeof FormField>

/** A filled form, keyed by each field's `key`. */
export const FormValues = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
export type FormValues = z.infer<typeof FormValues>

/**
 * What the agent waits on the human for, docked where the composer is. A command
 * approval is never one: runcastle answers every permission request itself
 * (`agents-never-stop-for-approval`), so the agent only ever waits on the human
 * for a question, a form or a link.
 */
export const Ask = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('question'), id: z.string(), questions: z.array(Question) }),
  /** An MCP server asks the human to fill a form. */
  z.object({ kind: z.literal('form'), id: z.string(), server: z.string().optional(), message: z.string(), fields: z.array(FormField) }),
  /** An MCP server asks the human to open a page (a sign-in, a consent) and say when they are done. */
  z.object({ kind: z.literal('link'), id: z.string(), server: z.string().optional(), message: z.string(), url: z.string() }),
])
export type Ask = z.infer<typeof Ask>

/**
 * A command approval the human answered, kept only so a thread log written
 * before `agents-never-stop-for-approval` still replays: its call and its
 * answer's lines show in history. Nothing writes one now, and one left open in
 * an old log never docks.
 */
export const LegacyApproval = z.object({ kind: z.literal('approval'), id: z.string(), call: ToolCall })
export type LegacyApproval = z.infer<typeof LegacyApproval>

/** An `ask` entry of a thread log: a live ask, or an old log's approval. */
export const LoggedAsk = z.union([Ask, LegacyApproval])
export type LoggedAsk = z.infer<typeof LoggedAsk>

/** How the human answered an ask — the input to the host's `answer`. */
export const AskAnswer = z.discriminatedUnion('kind', [
  /** Keyed by each question's `question` text, as Claude's AskUserQuestion answers are. */
  z.object({ kind: z.literal('question'), answers: z.record(z.string(), z.string()) }),
  z.object({ kind: z.literal('form'), values: FormValues }),
  z.object({ kind: z.literal('link'), done: z.literal(true) }),
  /** Refusing a form or a link. */
  z.object({ kind: z.literal('decline') }),
])
export type AskAnswer = z.infer<typeof AskAnswer>

/** A slash command the agent offers, from the adapter's command list. */
export const SlashCommand = z.object({ name: z.string(), description: z.string() })
export type SlashCommand = z.infer<typeof SlashCommand>

/** The agent's own task list for the turn (ACP plan updates). */
export const PlanEntry = z.object({
  content: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
})
export type PlanEntry = z.infer<typeof PlanEntry>

/** A command the agent left running in the background. */
export const BackgroundTask = z.object({ id: z.string(), title: z.string(), startedAt: z.number() })
export type BackgroundTask = z.infer<typeof BackgroundTask>

/** How hard the model thinks: every level the runtimes' models report, `xhigh` included (see {@link EFFORT_LEVELS}). */
export const Effort = EffortLevel
export type Effort = EffortLevel

/** How full the context window is, from ACP's usage updates. */
export const ContextUsage = z.object({
  used: z.number().nonnegative(),
  size: z.number().positive(),
  /** Cost of this thread so far, when the runtime reports it. */
  costUsd: z.number().nonnegative().optional(),
})
export type ContextUsage = z.infer<typeof ContextUsage>

/** A model the thread's runtime offers, from the adapter's config options. */
export interface ModelChoice {
  id: string
  label: string
  note?: string
  /** The runtime offers fast mode on this model (Claude's `fast`, Codex's `fast-mode` option). */
  fast?: boolean
  /**
   * The effort levels the model takes: as a session on it said, else as one on
   * a model of its family said, else its runtime's known levels.
   */
  efforts?: Effort[]
  /** The level a session on this model starts on when nobody picks one, once a session on it has said. */
  defaultEffort?: Effort
}

const VERSION = /^\d+(?:\.\d+)*$/

/**
 * A model label's family and version: "Opus 4.8" → Opus, [4, 8]. Codex names
 * its models by version alone ("5.6 Sol", "5.5 Mini"), so a GPT generation is
 * the family: "5.6 Sol" → GPT-5, [5, 6].
 */
export function modelFamily(label: string): { family: string; version: number[] } {
  const words = label.split(/\s+/).filter(Boolean)
  const at = words.findIndex((w) => VERSION.test(w))
  if (at < 0) return { family: words[0] ?? label, version: [] }
  const version = words[at].split('.').map(Number)
  return { family: at > 0 ? words.slice(0, at).join(' ') : `GPT-${version[0]}`, version }
}

/** What the composer's model controls offer a thread: its runtime's one catalog, and the model it is on. */
export interface ThreadModels {
  runtime: 'claude-code' | 'codex'
  models: ModelChoice[]
  /** The model the thread runs on, or would start on; null while its runtime offers none. */
  current: string | null
  /** The effort a thread not running starts on: the human's choice, else the level its model starts on; absent while it runs, or when neither is known. */
  effort?: Effort
  /** Fast mode as the human chose it for a thread not running to start on. */
  fast?: boolean
}

/** One subscription limit (Claude's 5-hour and weekly windows, Codex's rate limits). */
export interface UsageLimit {
  label: string
  /** 0–100. */
  percent: number
  /** When it resets, said for a person: "3:40 pm", "Thu 9:00 am". */
  resets: string
  /** When it resets, ms since the epoch; absent when the runtime did not say. */
  resetsAt?: number
}

/** The usage popover's numbers: the account's limits and which plan it is on. */
export interface UsageReport {
  limits: UsageLimit[]
  /** "Claude Max", "ChatGPT Pro"; absent when the runtime does not say. */
  plan?: string
}

// ---- events: what the log holds ----

/** Why a turn ended (ACP's `StopReason`, plus `error` for a turn the adapter failed). */
export const TurnEnd = z.enum(['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled', 'error'])
export type TurnEnd = z.infer<typeof TurnEnd>

/** What a turn a server restart cut off reads as, in place of "Stopped by you". */
export const RESTART_INTERRUPTED = 'Interrupted — runcastle restarted'

/** What an orchestrator tool did to a feature, as the features card says it. */
const FeatureActionName = z.enum([
  'created',
  'parked',
  'started',
  /** History only: the retired plan_feature and stop_feature_run tools (autopilot-retires decision 4); still read. */
  'planning',
  'planningStopped',
  'messaged',
  'brief',
  /** The epic changed its own draft, or a level (an-epic-s-agent-can-change-its-drafts). */
  'edited',
  'level',
  'archived',
  'unarchived',
  /**
   * The epic took a feature that had no epic (`take_feature`, an-epic-can-take-a-feature-that-has-no-epic).
   * Older logs carry it from the retired per-feature tool (epics-on-autopilot decision 1).
   */
  'taken',
  /** History only: an older log's autopilot switch (epics-on-autopilot, retired by autopilot-retires); still read. */
  'autopilotOn',
  'autopilotOff',
  'merged',
  /** History only: the orchestrator's retired drive tool (autopilot-retires decision 12); still read. */
  'driveStarted',
  'driveStopped',
])
/**
 * An older log's `relayed` (the epic passed on the human's answer, retired by
 * one-place-to-answer decision 11) reads as the message it was.
 */
export const FeatureAction = z.preprocess((v) => (v === 'relayed' ? 'messaged' : v), FeatureActionName)
export type FeatureAction = z.infer<typeof FeatureActionName>

/** What the human reads of a runcastle prompt, beside the text the agent gets. */
export const PromptDisplay = z.union([
  z.object({
    news: z.array(
      z.object({
        featureId: z.string(),
        title: z.string(),
        events: z.array(z.object({ tone: z.enum(['done', 'needsYou', 'failed', 'info']), words: z.string() })),
      }),
    ),
  }),
  z.object({ summary: z.string() }),
  z.object({ orchestrator: z.array(z.object({ text: z.string() })) }),
  /** A worker handed its work back to the lead (interactive-workers decisions 4, 21): the handback card. */
  z.object({
    handback: z.object({
      workerId: z.string(),
      label: z.string(),
      kind: WorkerKind,
      summary: z.string(),
      commits: z.array(z.string()),
      files: z.array(z.string()),
      /** The worker's thread, for the card's link. */
      threadId: z.string(),
      /** A drive worker's: the branch its commits are already on (drive-chats-become-workers decision 3). */
      branch: z.string().optional(),
    }),
  }),
  /**
   * A feature's lead handed back to the orchestrator that holds it
   * (agents-are-woken-only-when-it-matters decision 21): the lead's summary and
   * one line of the feature's state runcastle adds.
   */
  z.object({
    featureHandback: z.object({
      featureId: z.string(),
      title: z.string(),
      summary: z.string(),
      state: z.string(),
    }),
  }),
  /** A worker failed (interactive-workers decision 16): its container died, its setup failed or its agent crashed. */
  z.object({ workerFailed: z.object({ workerId: z.string(), label: z.string(), failure: z.string() }) }),
  /**
   * A worker stalled (a-worker-never-shows-working-with-nothing-running
   * decisions 5, 6): its turn ended with no handback twice, the second time
   * after runcastle nudged it.
   */
  z.object({ workerStalled: z.object({ workerId: z.string(), label: z.string() }) }),
  /** A Review worker handed back (burns-become-workers decision 4): its Review Package card, read by the worker's id. */
  z.object({ reviewPackage: z.object({ workerId: z.string(), label: z.string() }) }),
  /**
   * The human's answer to a pushed question, as the agent is told it
   * (questions-arrive-while-the-agent-works): no message in the thread, since
   * its `question_answered` line already says it.
   */
  z.object({ question: z.object({ id: z.string() }) }),
])
export type PromptDisplay = z.infer<typeof PromptDisplay>

/**
 * Why runcastle compacted a chat (lead-chats-stay-small decisions 6, 11): after
 * a self-planning run (`planned`), before stopping an idle lead (`idle`), before
 * a turn after a long gap (`resume`), the human's Compact now (`manual`), or the
 * agent's own ask at a milestone (`agent`). The first three are only in older
 * logs (chats-compact-only-at-the-size-you-set). A compaction with none is the
 * runtime's own, inside a long turn.
 */
export const CompactTrigger = z.enum(['planned', 'idle', 'resume', 'manual', 'agent'])
export type CompactTrigger = z.infer<typeof CompactTrigger>

// ---- routing: where the New screen's work goes (new-work-finds-its-own-home decisions 11-13) ----

/**
 * Where one piece of routed work goes: an open epic's chat (the human's words
 * are sent there as their message), a quick feature (no epic), a new epic, or
 * nowhere (a triaged note set aside).
 */
export const RouteHome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('epic'), chatId: z.string() }),
  z.object({ kind: z.literal('quick') }),
  z.object({ kind: z.literal('new') }),
  z.object({ kind: z.literal('dismiss') }),
])
export type RouteHome = z.infer<typeof RouteHome>

/** One row of a routing card: a piece of the human's message (or one note), and its proposed home. */
export const RoutePiece = z.object({
  /** Unique within its card. */
  id: z.string().min(1),
  /** The row's title. */
  title: z.string().min(1),
  /** One line on why the proposed home. */
  why: z.string(),
  /** The human's own words for this piece: what an epic receives, what a new epic starts with. */
  words: z.string().min(1),
  /** The brief a quick feature is created with (markdown), shown when the row expands. */
  brief: z.string().min(1),
  /** The quick feature's one-liner. */
  oneLiner: z.string().min(1),
  /** The epic's name, if this piece becomes a new epic. */
  epicName: z.string().min(1),
  home: RouteHome,
  /** The project notes this piece routes (notes triage): each is marked handled when routed. */
  noteIds: z.array(z.string()).optional(),
  /** The model and effort a quick feature's lead runs on (the skill's model rule). */
  model: z.string().optional(),
  effort: EffortLevel.optional(),
})
export type RoutePiece = z.infer<typeof RoutePiece>

/** Where a routed piece went, and the place it made. */
export const RoutedPiece = z.object({
  pieceId: z.string(),
  title: z.string(),
  home: RouteHome,
  /** The chat it went to: the open epic's, or the new epic's. */
  chatId: z.string().optional(),
  /** The quick feature it became. */
  featureId: z.string().optional(),
})
export type RoutedPiece = z.infer<typeof RoutedPiece>

/** Where accepting a routing card leaves the human (decision 13). */
export const RouteLanding = z.discriminatedUnion('kind', [
  /** An epic's chat: an open one the words went to, a new epic, or this chat become the epic. */
  z.object({ kind: z.literal('chat'), chatId: z.string() }),
  z.object({ kind: z.literal('feature'), featureId: z.string() }),
  /** A fresh New screen, with the "N pieces routed" pop-up. */
  z.object({ kind: z.literal('new') }),
])
export type RouteLanding = z.infer<typeof RouteLanding>

/** `thread.route`'s input: accept a routing card, with the homes the human picked (by piece id; absent = as proposed). */
export const RouteInput = z.object({
  threadId: z.string(),
  routingId: z.string(),
  homes: z.record(z.string(), RouteHome).default({}),
  /**
   * The branch the card's new epics and quick features start from and merge
   * back to, as the card showed it (you-choose-the-branch-when-work-starts
   * decision 5). Accepting makes it the project's branch for new work. Absent =
   * the project's own, when it has exactly one.
   */
  branch: z.string().min(1).optional(),
})
export type RouteInput = z.infer<typeof RouteInput>

/** `thread.route`'s result. */
export const RouteResult = z.object({ landing: RouteLanding, routed: z.array(RoutedPiece), notes: z.boolean() })
export type RouteResult = z.infer<typeof RouteResult>

// ---- pushed questions (questions-arrive-while-the-agent-works) ----

/** How long a pushed question's title may be: a few words. */
export const QUESTION_TITLE_MAX = 60

/** One of a pushed question's few choices. */
export const PushedQuestionOption = z.object({ label: z.string().min(1), description: z.string().optional() })
export type PushedQuestionOption = z.infer<typeof PushedQuestionOption>

/**
 * A question the agent pushed while it keeps working (decisions 1, 4): prose
 * first, with the agent's pick; choices only when it truly is one of a few.
 */
export const PushedQuestion = z.object({
  id: z.string(),
  /** A few words naming the question: its line in a list and the answer's label. */
  title: z.string(),
  /** The question itself, one sentence. */
  question: z.string(),
  /** What the human needs to decide it, in Markdown: a few sentences, the pick's reason among them. */
  context: z.string().optional(),
  /** The agent's pick in a few words; the field's placeholder, which Enter takes. Its reason is in `context`. */
  pick: z.object({ answer: z.string() }),
  /** Only when the question is truly one of a few; the pick names one of them. */
  options: z.array(PushedQuestionOption).optional(),
  /**
   * Pictures and files the question carries, copied as `show_file` copies them
   * and shown with the chat's own cards (one-queue-for-every-waiting-question):
   * a question answered away from its chat still has what it points at.
   */
  files: z.array(ShownFile).optional(),
})
export type PushedQuestion = z.infer<typeof PushedQuestion>

/** The human's answer to a pushed question: the agent's pick, their own words, one of its choices, or a skip (decisions 4, 6). */
export const QuestionAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('pick') }),
  z.object({ kind: z.literal('words'), text: z.string().trim().min(1) }),
  z.object({ kind: z.literal('option'), label: z.string().min(1) }),
  z.object({ kind: z.literal('skip') }),
])
export type QuestionAnswer = z.infer<typeof QuestionAnswer>

/** A pushed question as a thread holds it: with the human's current answer, once it has one. */
export type ThreadQuestion = PushedQuestion & {
  /** When it was pushed (ms since the epoch). */
  at: number
  /** The current answer; absent while the question is open. A skip is an answer. */
  answer?: QuestionAnswer
}

/** How an answer reads: the pick's own words, the human's, the choice's label, or "Skipped". */
export function questionAnswerText(q: Pick<PushedQuestion, 'pick'>, a: QuestionAnswer): string {
  return a.kind === 'pick' ? q.pick.answer : a.kind === 'words' ? a.text : a.kind === 'option' ? a.label : 'Skipped'
}

/** Whether two answers say the same thing: sending one again changes nothing. */
export function sameQuestionAnswer(a: QuestionAnswer, b: QuestionAnswer): boolean {
  if (a.kind === 'words' && b.kind === 'words') return a.text === b.text
  if (a.kind === 'option' && b.kind === 'option') return a.label === b.label
  return a.kind === b.kind && (a.kind === 'pick' || a.kind === 'skip')
}

/** The questions still open: pushed, not removed, neither answered nor skipped. */
export function openQuestions<Q extends { answer?: QuestionAnswer }>(questions: readonly Q[]): Q[] {
  return questions.filter((q) => q.answer === undefined)
}

/** Whether a logged prompt is an answer to a pushed question: told to the agent, no message of the human's in the thread. */
export function isQuestionAnswerPrompt(e: { display?: PromptDisplay }): boolean {
  return e.display !== undefined && 'question' in e.display
}

export const ThreadEventBody = z.discriminatedUnion('type', [
  /** A prompt sent to the agent: the human's, or runcastle's own (a kickoff, a wake, an orchestrator line). */
  z.object({
    type: z.literal('prompt'),
    id: z.string(),
    text: z.string(),
    images: z.array(Attachment).optional(),
    source: z.enum(['human', 'runcastle']),
    /** Sent while a turn ran: it joined that turn rather than starting one. */
    steered: z.boolean().optional(),
    /** A command runcastle sent for the human (Compact now's `/compact`): it runs a turn but is no message in the thread. */
    hidden: z.boolean().optional(),
    /** What the human reads of a runcastle prompt; the agent never gets it. */
    display: PromptDisplay.optional(),
    /**
     * Held for the agent's next prompt (`PromptOptions.hold`): it started no turn
     * and answers nothing, so it neither waits for an agent nor ends a reply.
     */
    held: z.boolean().optional(),
    /** A compaction runcastle sent, and why: its turn is no reply and moves nothing the human waits on. */
    compaction: CompactTrigger.optional(),
    /** A compaction the agent carries on after: unlike any other, the chat is still at work through it. */
    carriesOn: z.boolean().optional(),
  }),
  /** The agent process: starting on a prompt, running, stopped (idle, shutdown, crash). */
  z.object({
    type: z.literal('process'),
    state: z.enum(['starting', 'running', 'stopped']),
    /** Why it stopped or failed to start, when that is not a normal idle stop. */
    error: z.string().optional(),
    /** It died with the server: written at boot over a log a restart cut off (a turn it cut reads {@link RESTART_INTERRUPTED}). */
    restarted: z.literal(true).optional(),
    /** A server shutdown stopped it mid-turn: the next boot wakes the chat to carry on, as after a crash. */
    shutdown: z.literal(true).optional(),
  }),
  /** A turn begins: the answer to a prompt, or (`source: 'agent'`) one the agent started by itself, as Claude Code does when a background command it left running finishes. */
  z.object({ type: z.literal('turn_started'), source: z.literal('agent').optional() }),
  z.object({
    type: z.literal('turn_ended'),
    reason: TurnEnd,
    /** What the turn changed, for the changes card. */
    files: z.array(FileChange).optional(),
    /** Where the files' diff lines are kept beside the log, when not in `files` (chats-open-fast decision 3). */
    diffs: z.string().optional(),
    error: z.string().optional(),
    /** A server shutdown cut it off: it reads {@link RESTART_INTERRUPTED}, not "Stopped by you". */
    restarted: z.literal(true).optional(),
    /** It gave way to the human's message while the agent works on: its unfinished calls still run, and end by themselves or with the next turn. */
    gaveWay: z.literal(true).optional(),
  }),
  /** A chunk of the agent's words; consecutive chunks with one `messageId` join. */
  z.object({ type: z.literal('agent_text'), messageId: z.string(), text: z.string() }),
  /** A chunk of the agent's thinking; consecutive chunks with one `thoughtId` join. */
  z.object({ type: z.literal('thought'), thoughtId: z.string(), text: z.string() }),
  /**
   * What kind the thinking in thought `thoughtId` was, as its blocks' signatures
   * name it (Claude only): `updates` are the parts that were the agent's
   * progress updates, written for the human, which the chat shows as its words;
   * the rest was reasoning. One per finished block; a thought's add up. A
   * thought with none falls back on its turn's model ({@link splitThought}).
   */
  z.object({ type: z.literal('thought_marked'), thoughtId: z.string(), updates: z.array(z.string()) }),
  /** A tool call, first seen or updated: fields present replace, `id` matches. */
  z.object({
    type: z.literal('tool'),
    call: ToolCall.partial().required({ id: true }),
    /** The subagent this call belongs to, when it is one of a subagent's calls. */
    parentId: z.string().optional(),
    /** What the call printed since its last update (a command's streamed output): added to its `output`. */
    outputAppend: z.string().optional(),
  }),
  /** A subagent the turn delegated to, first seen or updated. */
  z.object({ type: z.literal('subagent'), id: z.string(), title: z.string().optional(), status: ToolStatus.optional() }),
  z.object({ type: z.literal('plan'), entries: z.array(PlanEntry) }),
  /**
   * The background work running now (the whole live set each time): `tasks` the
   * commands, `agents` the subagents. An older log's `agents` is a bare count
   * ({@link runningSubagents} reads it as that many untitled ones).
   */
  z.object({
    type: z.literal('tasks'),
    tasks: z.array(BackgroundTask),
    agents: z.union([z.number().int().nonnegative(), z.array(BackgroundTask)]).optional(),
  }),
  z.object({ type: z.literal('ask'), ask: LoggedAsk }),
  /**
   * A permission request the agent's CLI sent even in its no-approval mode
   * (a safety check, the human's ask rule, a mode switched off), which the host
   * answered "allow once" itself without asking anyone. Never shown; kept so a
   * later look at the log can see what was answered and why.
   */
  z.object({
    type: z.literal('permission_allowed'),
    /** The tool call's id, when the request named one. */
    callId: z.string().optional(),
    /** The call's title as the adapter rendered it (the command, for a shell call). */
    title: z.string(),
    /** The option the host picked, by its kind (`allow_once`, or a plan-exit mode). */
    option: z.string(),
  }),
  /**
   * A permission request that offered no allowing option at all, which the
   * host refused at once rather than wait on anyone. Never shown, like
   * `permission_allowed`.
   */
  z.object({
    type: z.literal('permission_refused'),
    callId: z.string().optional(),
    title: z.string(),
    /** The reject option the host picked. */
    option: z.string(),
  }),
  /**
   * An ask answered — by the human, by the host on an unattended thread, or
   * withdrawn by the agent. `lines` is what the thread keeps of it, one per
   * question or form field filled (or one for an approval, a link, a decline):
   * "Allowed  bun add …", "Page size: A4".
   */
  z.object({
    type: z.literal('ask_resolved'),
    id: z.string(),
    lines: z.array(z.object({ what: z.string(), answer: z.string(), denied: z.boolean().optional() })),
  }),
  z.object({ type: z.literal('usage'), context: ContextUsage }),
  /** The model (and effort, fast mode) the next turns run on. */
  z.object({
    type: z.literal('model'),
    model: z.string(),
    label: z.string(),
    effort: Effort.optional(),
    fast: z.boolean().optional(),
    /**
     * The human chose it (a pick in the composer, before or after the agent
     * started). Absent: what the adapter reported on its own, which a restart
     * does not take as the thread's model.
     */
    picked: z.boolean().optional(),
    /**
     * What the agent's own replies showed it answering on (the model each
     * reply reports), logged when it differs from the model the thread was on.
     * Never a pick; the reply it arrived in is that model's.
     */
    observed: z.boolean().optional(),
  }),
  z.object({ type: z.literal('commands'), commands: z.array(SlashCommand) }),
  /**
   * The conversation was compacted. `trigger`: the compaction runcastle sent;
   * absent, the runtime compacted on its own mid-turn (or an older log).
   * `before`: the context size it compacted, when known.
   */
  z.object({ type: z.literal('compacted'), trigger: CompactTrigger.optional(), before: z.number().nonnegative().optional() }),
  /**
   * The thread's name: the runtime's generated title; with `renamed` the human's
   * rename, which wins over every other name; with `by: 'orchestrator'` the name an
   * Orchestrator chat gave itself (its epic's name), which wins over all but the human's.
   */
  z.object({ type: z.literal('title'), title: z.string(), renamed: z.boolean().optional(), by: z.literal('orchestrator').optional() }),
  /** The thread branched off another thread, then called `from`; shows nothing, and names it "Branch of …" until the human writes in it. */
  z.object({ type: z.literal('branched'), from: z.string() }),
  /** The agent's guess at the human's next message; `null` clears it. */
  z.object({ type: z.literal('suggestion'), text: z.string().nullable() }),
  /**
   * Edit-and-rewind (decision 10): the conversation went back to just before the
   * prompt `toPromptId`. Every event from that prompt up to this one is
   * superseded — kept in the log, left out of the fold.
   */
  z.object({ type: z.literal('rewound'), toPromptId: z.string() }),
  /** An agent showed the human a file (`show_file`). */
  z.object({ type: z.literal('file_shown'), file: ShownFile }),
  /**
   * What a review pass left, shown as one package (`show_review_package`, or the pass's end).
   * The three card events carry `featureId`, the feature the card belongs to, so an
   * orchestrator chat's log says which feature it showed (every-feature-has-one-owner
   * decision 17: which feature a chat asks about). Absent in logs written before.
   */
  z.object({ type: z.literal('review_package'), ticketId: z.string(), featureId: z.string().optional() }),
  /**
   * A finished feature's one summary, posted by runcastle from the lead's ready
   * call (a-finished-feature-tells-you-what-matters-in-one-summary decision 5):
   * the lead's last word. `ticketId`: the feature's newest review pass, whose
   * package the card draws as its lower half; absent when no review ran.
   */
  z.object({
    type: z.literal('feature_summary'),
    summary: FeatureSummarySchema,
    ticketId: z.string().optional(),
    featureId: z.string().optional(),
  }),
  /** The agent showed the feature's plan (`show_plan`): a plan card. */
  z.object({ type: z.literal('plan_shown'), featureId: z.string().optional() }),
  /** The agent showed one recorded design (`show_design`): a design card, which reads the record by id. */
  z.object({ type: z.literal('design_shown'), designId: z.string(), featureId: z.string().optional() }),
  /** An orchestrator tool changed a feature (`create_feature`, `merge_feature`…): a row of the turn's features card. */
  z.object({
    type: z.literal('feature_acted'),
    featureId: z.string(),
    title: z.string(),
    action: FeatureAction,
    /** The first line of a message sent to the feature. */
    quote: z.string().optional(),
    /** The branch a merge landed in. */
    into: z.string().optional(),
  }),
  /**
   * The lead started a worker (`start_worker`, `start_review`): a row of the
   * turn's workers card (calmer-worker-chats decisions 6, 12). A snapshot of
   * the worker as it started; its status is read live where the card renders.
   */
  z.object({
    type: z.literal('worker_started'),
    workerId: z.string(),
    label: z.string(),
    /** Its one line: the purpose its lead wrote, or the first line of its goal. */
    purpose: z.string(),
    kind: WorkerKind,
  }),
  /** A failure the thread itself hit, outside any turn (the adapter would not start, auth expired). */
  z.object({ type: z.literal('error'), message: z.string() }),
  /** Something the thread says quietly about itself ("Started a new conversation — the earlier one could not be found"). */
  z.object({
    type: z.literal('notice'),
    text: z.string(),
    /** A phrase of `text` that opens a setting (the usage limit's "carry on by itself"). */
    setting: z.object({ page: z.string(), field: z.string(), phrase: z.string() }).optional(),
  }),
  /**
   * Runcastle's own words reached the agent's conversation without being a
   * message in the thread: an opening that rode with a prompt (a resumed main
   * chat's state header, a lost conversation's briefing), or the kickoff a
   * terminal-era conversation began with before its log. Shows nothing; it
   * keeps the runtime's generated title, made of those words, from naming the thread.
   */
  z.object({ type: z.literal('briefed') }),
  /**
   * The New chat's agent proposed where the work goes (`propose_routing`): the
   * routing card, docked until accepted or replaced by a newer proposal.
   */
  z.object({
    type: z.literal('routing_proposed'),
    routingId: z.string(),
    pieces: z.array(RoutePiece).min(1),
    /** The pieces are project notes (Triage notes), not parts of one message. */
    notes: z.boolean(),
    /**
     * The card starts by itself when the turn that proposed it ends, with no
     * click (a-one-piece-routing-starts-without-a-click decisions 1-7): one
     * home, no notes, and for new work a remembered branch that still exists.
     */
    auto: z.boolean().optional(),
  }),
  /** The human accepted the routing card and every piece went to its home. */
  z.object({
    type: z.literal('routing_done'),
    routingId: z.string(),
    routed: z.array(RoutedPiece),
    /** This chat became the epic (a lone new-epic piece). */
    becameEpic: z.boolean().optional(),
    /** It started by itself, with no click: where it leaves the human, as Accept's answer would. */
    auto: z.object({ landing: RouteLanding, notes: z.boolean() }).optional(),
  }),
  /** The agent pushed a question and keeps working (`push_question`); the event's own time is when. */
  z.object({ type: z.literal('question_pushed'), ...PushedQuestion.shape }),
  /** The human answered or skipped a pushed question; `changed` when it already had an answer (decision 7). */
  z.object({ type: z.literal('question_answered'), id: z.string(), answer: QuestionAnswer, changed: z.boolean().optional() }),
  /** The agent removed an open question an answer made pointless, with its one-line reason (decision 8). */
  z.object({ type: z.literal('question_removed'), id: z.string(), reason: z.string() }),
])
export type ThreadEventBody = z.infer<typeof ThreadEventBody>

/** One line of a thread's log: a monotonic index (the read cursor), when, and what. */
export const ThreadEvent = z.intersection(z.object({ i: z.number().int().nonnegative(), at: z.number() }), ThreadEventBody)
export type ThreadEvent = z.infer<typeof ThreadEvent>

// ---- the view: what the web renders ----

/** One step of a run of work: what folds between two stretches of the agent's words. Never words. */
export type WorkStep =
  | { kind: 'tools'; id: string; calls: ToolCall[] }
  | { kind: 'thought'; id: string; seconds: number; text: string }
  /** A subagent the turn delegated to, with its own calls. */
  | { kind: 'subagent'; id: string; title: string; status: ToolStatus; calls: ToolCall[] }

export type ThreadItem =
  | {
      kind: 'user'
      id: string
      text: string
      images?: Attachment[]
      /** Sent while no agent was running: it waits for one to start. */
      starting?: boolean
      /** Sent while a turn ran: it went into that turn rather than starting a new one. */
      steered?: boolean
      /** Runcastle's own message to the agent (a round's end, Go), not the human's. */
      from?: 'runcastle'
      /** What the human reads of a runcastle line, in place of its text. */
      display?: PromptDisplay
      /** Held for the agent's next turn: it woke nobody, so no answer follows it. */
      held?: boolean
      /** When the line arrived; carried with `display`, for a news block's "6m ago". */
      at?: number
      /** A review package `display` whose package was posted again further down: it shows as one line. */
      older?: boolean
    }
  /**
   * One run of a turn's work, between two stretches of its words. While it is
   * the newest thing in a running turn it shows step by step (`live`); once
   * words follow it, or the turn ends, it folds to one line with its own time
   * ("Worked for 46s").
   */
  | {
      kind: 'work'
      id: string
      steps: WorkStep[]
      seconds: number
      live?: boolean
      /** The subagents from this run of work that still run: how many, and the first one's title ('' when untitled). */
      running?: { title: string; count: number }
    }
  /**
   * A stretch of the agent's words. A turn has one per stretch, in the order
   * written. Its last carries the turn's whole time once the turn has ended.
   */
  | { kind: 'agent'; id: string; text: string; model?: string; turnSeconds?: number }
  /** `at`: the turn end's event index, by which a file's lines are fetched when `files` does not carry them. */
  | { kind: 'changes'; id: string; files: FileChange[]; at?: number }
  /** The files a turn showed. It stays in view when the turn's work folds. */
  | { kind: 'shown'; id: string; files: ShownFile[] }
  /** A review pass's package: one attachment that opens everything the pass left. */
  /** `older`: the same package was posted again further down, so this copy is one line. */
  | { kind: 'review_package'; id: string; ticketId: string; featureId?: string; older?: boolean }
  /** A finished feature's one summary, posted from the lead's ready call: its last word in the chat. */
  | { kind: 'feature_summary'; id: string; summary: FeatureSummary; ticketId?: string; featureId?: string }
  /**
   * The plan, shown as a card; `older` when a later plan card of the same feature follows it
   * (it still opens the current plan). `featureId`: the feature, when an orchestrator chat showed it.
   */
  | { kind: 'plan_card'; id: string; older?: boolean; featureId?: string }
  /**
   * The designs a turn showed, one card each, in order. `older` names the
   * designs a later card for the same design follows (decision 19).
   */
  | { kind: 'design_cards'; id: string; designIds: string[]; older: string[]; featureId?: string }
  /** What a turn's orchestrator tools did to features: one row per feature. */
  | {
      kind: 'features_card'
      id: string
      rows: { featureId: string; title: string; actions: FeatureAction[]; quote?: string; into?: string }[]
    }
  /**
   * The workers a lead's turn started: one card per turn, a row per worker in
   * the order they started, at the end of the turn's part (after its words).
   */
  | { kind: 'workers_card'; id: string; rows: WorkerStartedRow[] }
  /** An answered approval or question, folded to a line. */
  | { kind: 'answered'; id: string; what: string; answer: string; denied?: boolean }
  /**
   * The human answered a pushed question: "Title: answer", or "Title, changed:
   * answer" for a changed one; `skipped` when they skipped it (`answer` then reads "Skipped").
   */
  | { kind: 'question_answered'; id: string; questionId: string; title: string; answer: string; changed?: boolean; skipped?: boolean }
  /** The agent removed an open question: `The agent dropped "Title": reason`. */
  | { kind: 'question_removed'; id: string; questionId: string; title: string; reason: string }
  /** A turn stopped by the human (Stop or Esc). */
  | { kind: 'stopped'; id: string }
  /**
   * The conversation was compacted. `trigger` says why runcastle did it (an
   * older log's Compact now reads `manual`); absent, the runtime did it in a
   * long turn. `before`/`after`: the context size either side, when known.
   */
  | { kind: 'compacted'; id: string; trigger?: CompactTrigger; before?: number; after?: number }
  /** The model changed between two messages; `effort` when that changed with it. */
  | { kind: 'model'; id: string; model: string; effort?: Effort }
  /** Something went wrong: a failed turn, an agent that would not start. */
  | { kind: 'error'; id: string; message: string }
  /** A quiet line the thread says about itself. */
  | { kind: 'notice'; id: string; text: string; setting?: { page: string; field: string; phrase: string } }

/** A worker a lead's turn started, as it was when it started. */
export interface WorkerStartedRow {
  workerId: string
  label: string
  purpose: string
  kind: WorkerKind
}

/** Where a thread is, which is all the human is told about its process. */
export type ThreadState = 'working' | 'waiting' | 'idle'

export interface ThreadView {
  items: ThreadItem[]
  state: ThreadState
  /** What the agent waits on the human for, when `state` is `waiting`. */
  ask?: Ask
  /** The open routing card (new-work-finds-its-own-home): docked until accepted; the thread waits on it once the turn ends. */
  routing?: { routingId: string; pieces: RoutePiece[]; notes: boolean; auto?: boolean }
  /**
   * The newest card that started by itself (a-one-piece-routing-starts-without-a-click):
   * what Accept would have answered, so a screen that saw the card open lands the human as a click would.
   */
  autoRouted?: { routingId: string; result: RouteResult }
  /**
   * The questions the agent pushed, in push order, each with its current
   * answer (questions-arrive-while-the-agent-works); a removed one is gone, and
   * the whole round goes once all are answered or skipped and a turn ends.
   * Answered and skipped ones stay, so the human can change an answer.
   */
  questions: ThreadQuestion[]
  /** The turn's task list; empty once the thread is idle. */
  plan: PlanEntry[]
  tasks: BackgroundTask[]
  /**
   * The subagents still running in this thread, as the latest `tasks` event
   * lists them (a-better-message-box): the line on the message box names them,
   * so nobody scrolls up to see whether one still works. They can outlast
   * their turn, so this is not emptied when the thread goes idle; it empties
   * when the list drops them or the process stops.
   */
  agents: BackgroundTask[]
  context?: ContextUsage
  /** The model, effort and fast mode the next message runs on. */
  model?: { id: string; label: string; effort?: Effort; fast?: boolean }
  commands: SlashCommand[]
  /**
   * The index of the event the commands came in, once one did: a chat is sent
   * without the list and asks for it by this (`thread.commands`).
   */
  commandsAt?: number
  title?: string
  /** The agent's guess at the next message, offered in an empty composer. */
  suggestion?: string
  /** When the running turn began, for "Working · 1m 19s". */
  turnStartedAt?: number
  process: 'stopped' | 'starting' | 'running'
  /** The index of the last event folded: the next read's cursor. -1 for an empty log. */
  cursor: number
}

/** A row of a thread list: the sidebar's, under the open feature or the Orchestrator. */
export interface ThreadEntry {
  id: string
  title: string
  /**
   * What kind of thread: the feature's main chat (its lead), a worker, an old
   * side chat or old drive chat (read-only since workers replaced them), a
   * project chat.
   */
  role: 'main' | 'worker' | 'side' | 'old-drive-chat' | 'project'
  state: ThreadState
  /** When it was started: the sidebar's order, which an agent posting never changes. */
  createdAt: number
  /** When it last moved, for "4m", "2d". */
  updatedAt: number
  /** When the human last wrote in it; absent when they never did, or it has no log. */
  lastHumanAt?: number
  runtime: 'claude-code' | 'codex'
  /** A conversation from before threads had logs: it reads back as plain turns until it is continued. */
  readOnlyTranscript?: boolean
  /** The Orchestrator named this chat itself (its epic's name). Absent (false) on a thread with no log. */
  epicNamed?: boolean
  /** The human renamed this chat, which outranks every other name. Absent (false) on a thread with no log. */
  humanNamed?: boolean
  /**
   * What this chat's agent waits on the human for: its own `wait_for_you`, or
   * an open permission prompt or question box (needs-you-is-the-agent-s-call).
   * Null when it waits on nobody.
   */
  need: Need | null
  /**
   * When the usage limit holds this chat, when its wake fires (ms): it waits
   * for the limit and carries on then. Absent when nothing holds it.
   */
  limitUntil?: number
  /** An epic merging to main or cleaning up after Complete (merge-answers-right-away decision 7); absent otherwise. */
  busy?: Busy
  /** A project chat's epic colour (epics-that-look-alive decision 2); absent on other roles and on rows from before colours. */
  color?: EpicColor
  /** A project chat's epic icon (decision 1); absent until one is picked, when it wears the default. */
  icon?: EpicIconId
  /** The human picked the icon (decision 3): the orchestrator no longer changes it. */
  iconByHuman?: boolean
  /**
   * The project's one lasting orchestrator chat (one-lasting-orchestrator-chat):
   * never an epic, whatever it is called or started. Absent on every other chat.
   */
  orchestrator?: true
  /**
   * A New chat the upgrade to the lasting orchestrator ended (decision 7): it
   * reads back, takes no more messages and has no Reopen. Its `closedAt` is set
   * too, so it leaves the sidebar as a completed chat does.
   */
  ended?: true
  /**
   * A New chat routing hid (new-work-finds-its-own-home decision 6): never
   * listed, only read by id ("Where this started"). Neither an epic nor still routing.
   */
  hidden?: boolean
  /**
   * When the human closed this epic (close-and-delete-epics decision 1): it
   * leaves the sidebar and is no target for new work. Absent while it is open.
   */
  closedAt?: number
  /**
   * When the epic's agent offered to close it (`offer_close_epic`, decision 8):
   * set only while that offer stands — not dismissed since, and the epic still open.
   */
  closeOfferedAt?: number
  /** The human opened the epic since its offer to close: its green done mark dims (a-green-dot-when-work-is-done decision 3). */
  closeOfferSeen?: boolean
  /**
   * When the human archived this epic (an-epic-has-its-own-branch decision 9):
   * hidden from the sidebar and from routing, listed on the All epics page's
   * Archived tab. Absent while it is not archived. `closedAt` is its Completed state.
   */
  archivedAt?: number
  /** The epic's own branch, `epic/<slug>` (decision 1); absent for a New chat still routing and for a completed epic. */
  epicBranch?: string
  /**
   * What of the epic's branch main lacks (decision 4), set with `epicBranch`
   * while the epic is open: its features merged into the branch and not yet
   * reachable from main…
   */
  featuresOffMain?: number
  /** …and whether the epic's own commits (its notes, its docs) are ahead of main. */
  notesOffMain?: boolean
  /**
   * The branch this chat's work reaches: for an open epic with a branch, its
   * own stored target, the one its bar names and changes
   * (an-epic-names-its-real-target, ADR-0026); for any other project chat, the
   * project's base. Whatever it is named (`main`, `master`, `dev`), "main" in
   * the two fields above means this branch, and a pull request opens against it.
   */
  baseBranch?: string
  /** The epic's target is a branch this repo no longer has (an-epic-names-its-real-target decision 8). */
  baseBranchGone?: boolean
  /**
   * The newest pull request opened for the epic (open-a-pull-request-instead-of-merging
   * decision 1), whatever became of it; absent when none ever was. While its
   * `state` is `open` it has taken over from "Merge to …" and Complete.
   */
  pullRequest?: PullRequestView
}

/** Prompts runcastle sends wear this; the fold shows them as runcastle's line, not the human's bubble. */
export const EMPTY_THREAD_VIEW: ThreadView = { items: [], state: 'idle', questions: [], plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }

/** When the human last wrote in a thread, rewound words aside; undefined when they never did. */
export function lastHumanAt(events: readonly ThreadEvent[]): number | undefined {
  return liveEvents(events).findLast((e) => e.type === 'prompt' && e.source === 'human' && !e.hidden)?.at
}

/** The events {@link foldThread} still reads after edit-and-rewind cut some out. */
export function liveEvents(events: readonly ThreadEvent[]): ThreadEvent[] {
  const superseded = new Set<number>()
  events.forEach((e, at) => {
    if (e.type !== 'rewound') return
    const from = events.findIndex((p, j) => j < at && p.type === 'prompt' && p.id === e.toPromptId)
    if (from < 0) return
    for (let j = from; j < at; j++) superseded.add(j)
  })
  return events.filter((e, j) => !superseded.has(j) && e.type !== 'rewound')
}

/** The runtime's compaction command, as a prompt starts with it (`/compact`, or `/compact <instructions>`). */
export const COMPACT_TEXT = /^\/compact(\s|$)/

/**
 * A compaction runcastle sent: why, or `manual` for an older log's hidden
 * `/compact` (Compact now, before prompts said why); undefined for any other prompt.
 */
export function compactionOf(e: ThreadEvent | ThreadEventBody): CompactTrigger | undefined {
  if (e.type !== 'prompt') return undefined
  if (e.compaction) return e.compaction
  return e.hidden && COMPACT_TEXT.test(e.text) ? 'manual' : undefined
}

/**
 * The log with every compaction runcastle sent taken out: its prompt and its
 * turn, up to the turn's end or the process stopping (lead-chats-stay-small
 * decision 14). What the human waits on reads the rest, so a compaction at a
 * quiet moment neither answers the lead's reply nor makes a new one. A message
 * sent while it ran stays: it is the human's own. One the agent carries on after
 * stays too: the chat is at work, not waiting on a reply.
 */
export function outsideCompactions(events: readonly ThreadEvent[]): ThreadEvent[] {
  let inside = false
  return events.filter((e) => {
    if (compactionOf(e) && !(e.type === 'prompt' && e.carriesOn)) {
      inside = true
      return false
    }
    if (!inside) return true
    if (e.type === 'turn_ended') {
      inside = false
      return false
    }
    if (e.type === 'process' && e.state === 'stopped') {
      inside = false
      return true
    }
    return e.type === 'prompt'
  })
}

/**
 * How full the context is now, from the last usage report; undefined when none
 * came, or a compaction came after it (the size it reported is gone).
 */
export function contextUsed(events: readonly ThreadEvent[]): number | undefined {
  for (let j = events.length - 1; j >= 0; j--) {
    const e = events[j]
    if (e.type === 'usage') return e.context.used
    if (e.type === 'compacted' || e.type === 'rewound') return undefined
  }
  return undefined
}

/**
 * How long after its turn ended a thread's background commands keep it reading
 * as working (threads-open-fast decision 2). Nothing reported tells a test run
 * the agent waits for from a dev server it left up, and a false "working" hides
 * a question, so past this the thread waits on the human whatever command still
 * runs. A listed subagent has no such cap: it counts for as long as it is listed
 * (the-status-tells-the-truth decision 3).
 */
export const BACKGROUND_WINDOW_MS = 10 * 60_000

/**
 * The subagents a `tasks` event lists as running. An older log's bare count
 * reads as that many untitled ones, started when the event was logged.
 */
export function runningSubagents(e: Extract<ThreadEvent, { type: 'tasks' }>): BackgroundTask[] {
  if (typeof e.agents !== 'number') return e.agents ?? []
  return Array.from({ length: e.agents }, (_, n) => ({ id: `agents:${e.i}:${n}`, title: '', startedAt: e.at }))
}

/**
 * Whether a subagent card is the listed subagent `listedId`: the same id, or a
 * later run of it (claude-agent-acp names a resumed subagent's session
 * `<task id>:generation:<n>`).
 */
function sameSubagent(cardId: string, listedId: string): boolean {
  return cardId === listedId || cardId.startsWith(`${listedId}:generation:`)
}

/**
 * What the API puts in a progress update cut off mid-reply. The agent never
 * wrote it, so it stays a folded thought.
 */
export const CUT_OFF_UPDATE = 'This part of the response was interrupted before it finished.'

const isCutOff = (text: string): boolean => text.trim() === CUT_OFF_UPDATE

/**
 * Whether a model returns the agent's progress updates (what it writes between
 * tool calls) as thinking rather than text: Opus and Sonnet from 5.5, Fable and
 * Mythos from 5. Read off the model's label ("Opus 5.5 (1M)"); a Codex model,
 * or none known, does not.
 */
export function writesUpdatesAsThinking(label: string | undefined): boolean {
  if (!label) return false
  const { family, version } = modelFamily(label)
  const [major = 0, minor = 0] = version
  if (family === 'Opus' || family === 'Sonnet') return major > 5 || (major === 5 && minor >= 5)
  if (family === 'Fable' || family === 'Mythos') return major >= 5
  return false
}

/**
 * A thought split into what stays folded as thinking and what the chat shows
 * as the agent's own words. `updates` are the parts its signatures marked as
 * progress updates (`thought_marked`); with no mark at all (an older log, or a
 * signature runcastle cannot read), the whole thought is an update when the
 * turn's `model` returns updates as thinking, and reasoning otherwise.
 */
export function splitThought(text: string, updates: readonly string[] | undefined, model: string | undefined): { thought: string; said: string } {
  if (!updates) return writesUpdatesAsThinking(model) && text.trim() && !isCutOff(text) ? { thought: '', said: text } : { thought: text, said: '' }
  let thought = text
  const said: string[] = []
  for (const update of updates) {
    const words = update.trim()
    if (!words || isCutOff(words)) continue
    // The marked words as they streamed in: a mark whose words never did shows nothing.
    const at = thought.lastIndexOf(words)
    if (at < 0) continue
    said.push(words)
    thought = thought.slice(0, at) + thought.slice(at + words.length)
  }
  return { thought: thought.trim() ? thought : '', said: said.join('\n\n') }
}

/** A message that ends on a question, closing marks after it aside, in any script's question mark. */
const ENDS_ASKING = /[?？؟][\s*_`'"”’)\]]*$/

/** What a thread is doing, read off its log. */
export type ThreadActivity =
  /** The agent asks something and waits for the answer. */
  | 'asking'
  /** A turn runs. */
  | 'turn'
  /**
   * It replied, and background work it started still runs: the human is not being
   * waited on yet. Also a turn held open only by a running subagent: Claude Code
   * keeps the turn open until its background subagents end, though its Stop hook
   * has already said the agent stopped.
   */
  | 'background'
  /** It replied and the next move is the human's. */
  | 'replied'
  | 'idle'

/**
 * What a thread is doing (decision 15). It waits on the human when the agent asks
 * something while its process runs, or its turn ended after the last message it
 * was sent and nothing has been sent since — whoever sent that message, a wake
 * included, and whether or not its process is still up. A turn the human stopped
 * is no reply, nor is one a stopped process cut off, nor one a hidden command ran.
 * A compaction runcastle sent is not there at all ({@link outsideCompactions}):
 * the lead's reply before it still waits on the human after it.
 *
 * A reply with background work still running is not waiting yet
 * (threads-open-fast decisions 1 to 3), unless it ends on a question or the work
 * is no longer running with its process. A listed subagent counts for as long as
 * it is listed; a background command only until {@link BACKGROUND_WINDOW_MS} has
 * passed since the turn ended. A turn still open while a subagent is listed reads
 * the same: Claude Code holds the turn open until its background subagents end.
 * An open routing card waits on the human once the turn that proposed it ended.
 * The chat's own `foldThread` state knows none of this: the
 * turn is over, and the composer treats it so.
 */
export function threadActivity(events: readonly ThreadEvent[], running: boolean, now: number): ThreadActivity {
  let answering = false
  let replied = false
  let asking = false
  let inTurn = false
  /** A routing card stands open: the human accepts or changes it (new-work-finds-its-own-home decision 11). */
  let card = false
  let commands = 0
  let subagents = 0
  let endedAt = 0
  /** What the agent said in the turn, in order: its words, and thoughts that may be progress updates. */
  let said: Array<{ id: string; text: string; thought?: { model?: string } }> = []
  const marks = new Map<string, string[]>()
  let model: string | undefined
  for (const e of outsideCompactions(liveEvents(events))) {
    if (e.type === 'prompt') {
      // A held line rides the next prompt: it answers nothing the agent said.
      if (e.held) continue
      answering = !e.hidden
      replied = false
    } else if (e.type === 'turn_started') {
      if (e.source === 'agent') answering = true
      replied = false
      inTurn = true
      said = []
    } else if (e.type === 'turn_ended') {
      replied = answering && e.reason !== 'cancelled'
      inTurn = false
      endedAt = e.at
    } else if (e.type === 'agent_text' || e.type === 'thought') {
      const id = e.type === 'agent_text' ? e.messageId : e.thoughtId
      const last = said.at(-1)
      if (last && last.id === id && (last.thought !== undefined) === (e.type === 'thought')) last.text += e.text
      else said.push({ id, text: e.text, ...(e.type === 'thought' ? { thought: { model } } : {}) })
    } else if (e.type === 'thought_marked') {
      marks.set(e.thoughtId, [...(marks.get(e.thoughtId) ?? []), ...e.updates])
    } else if (e.type === 'model') {
      model = e.label
    } else if (e.type === 'tasks') {
      commands = e.tasks.length
      subagents = runningSubagents(e).length
    } else if (e.type === 'ask') {
      // An old log's open approval is no wait: nothing can answer it now.
      asking = e.ask.kind !== 'approval'
    } else if (e.type === 'ask_resolved') {
      asking = false
    } else if (e.type === 'routing_proposed') {
      card = true
    } else if (e.type === 'routing_done') {
      card = false
    } else if (e.type === 'process' && e.state === 'stopped') {
      asking = false
      inTurn = false
      commands = 0
      subagents = 0
    }
  }
  // The last thing it said: its last words, or its last progress update after them.
  const lastSaid =
    said
      .map((p) => (p.thought ? splitThought(p.text, marks.get(p.id), p.thought.model).said : p.text))
      .findLast((words) => words.trim()) ?? ''
  if (running && asking) return 'asking'
  if (inTurn) return running && subagents > 0 && !ENDS_ASKING.test(lastSaid.trimEnd()) ? 'background' : 'turn'
  // An open routing card waits on the human, whatever runs behind it and whether or not its process is up.
  if (card) return 'replied'
  if (!replied) return 'idle'
  const stillWorking = running && (subagents > 0 || (commands > 0 && now - endedAt < BACKGROUND_WINDOW_MS))
  return stillWorking && !ENDS_ASKING.test(lastSaid.trimEnd()) ? 'background' : 'replied'
}

/**
 * One piece of a turn, in arrival order, each with when it arrived (`at`), before
 * the turn is laid out as words, runs of work and the items between them.
 */
type Segment =
  | { kind: 'text'; id: string; text: string; at: number }
  | { kind: 'thought'; id: string; text: string; at: number; to: number }
  | { kind: 'tools'; id: string; calls: ToolCall[]; at: number }
  | { kind: 'subagent'; id: string; title: string; status: ToolStatus; calls: ToolCall[]; at: number }
  /** Something shown in the turn at this point: a card, shown files, an answered ask's line, a divider. */
  | { kind: 'item'; item: ThreadItem; at: number }

interface Turn {
  id: string
  /** When the open part began: the turn's start, or the steered message that split it. */
  startedAt: number
  /** When the turn itself began, for its whole time. */
  firstStartedAt: number
  /** Where the open part's items begin in the thread's items; -1 until it first lays out. */
  regionStart: number
  segments: Segment[]
  /** Subagents by id, for routing their calls. A steered message's split keeps them: they run on across it. */
  subagents: Map<string, Extract<Segment, { kind: 'subagent' }>>
  /** Every call by id, wherever it sits, for updates. A split keeps them too. */
  calls: Map<string, ToolCall>
  model?: string
  /** Opened by a `turn_started`; one opened by output alone is no turn anything is known to be running. */
  started: boolean
  /** The workers this part of the turn started: one card, laid out after everything else in the part. */
  workers?: Extract<ThreadItem, { kind: 'workers_card' }>
  /**
   * The review packages this part of the turn posted, laid out last, after the
   * workers card, so a ready message ends with its package
   * (ready-hands-you-what-to-test decision 6).
   */
  packages?: Extract<ThreadItem, { kind: 'review_package' }>[]
  /**
   * The finished feature's summary this part posted: laid out after its
   * packages, the lead's last word (decision 5). What is shown after it in the
   * part (runcastle's merge line) follows it, in `afterSummary`.
   */
  summary?: Extract<ThreadItem, { kind: 'feature_summary' }>
  afterSummary?: ThreadItem[]
}

const BLANK_CALL: Omit<ToolCall, 'id'> = { kind: 'other', title: '', status: 'pending' }

/**
 * Runcastle's tools that only talk to the human: calling one is no work, so it
 * shows nothing in the turn and does not split the words around it. The ones
 * that show something (a file, a card) show it as its own item. Matched on the
 * name after a runtime's prefix (`mcp__runcastle__wait_for_you`,
 * `runcastle.wait_for_you`).
 */
export const TALK_ONLY_TOOLS = [
  'wait_for_you',
  'declare_ready',
  'notify_human',
  'show_file',
  'show_design',
  'show_plan',
  'show_review_package',
  'push_question',
  'remove_question',
] as const

const TALK_ONLY_TITLE = new RegExp(`(?:__|\\.)(?:${TALK_ONLY_TOOLS.join('|')})$`)

/** A run of calls that are all talk-only. */
const talksOnly = (seg: Segment): boolean => seg.kind === 'tools' && seg.calls.every((c) => TALK_ONLY_TITLE.test(c.title.trim()))

const joinWords = (segs: Array<Extract<Segment, { kind: 'text' }>>): string => (segs.length === 1 ? segs[0].text : segs.map((s) => s.text.trim()).join('\n\n'))

/**
 * The model (and effort, fast mode) the human last picked on the thread; null
 * when they never picked one. A model logged directly after its process came
 * up is the one that start ran on, never a pick, though an earlier host marked
 * some `picked` there.
 */
export function lastPickedModel(log: readonly ThreadEvent[]): Extract<ThreadEventBody, { type: 'model' }> | null {
  for (let n = log.length - 1; n >= 0; n--) {
    const e = log[n]
    const before = log[n - 1]
    if (e.type === 'model' && e.picked && !(before?.type === 'process' && before.state === 'running')) return e
  }
  return null
}

/**
 * Whether a model entry names another model than `before`: one model logged
 * under two ids (a roster id, then its adapter's alias) under one name is no change.
 */
function movedTo(before: { id: string; label: string }, e: { model: string; label: string }): boolean {
  return before.id !== e.model && before.label !== e.label
}

/**
 * The model the agent's replies last showed it answering on, when that is the
 * newest word on the thread's model: the last model logged is one its replies
 * reported (`observed`), not a pick or a start's own report since. Null otherwise.
 */
export function lastAnsweredModel(log: readonly ThreadEvent[]): Extract<ThreadEventBody, { type: 'model' }> | null {
  const last = log.findLast((e) => e.type === 'model')
  return last?.type === 'model' && last.observed ? last : null
}

/**
 * Mark every plan card a later plan card follows, every design a later card
 * for the same design follows (decision 19), and every review package the same
 * pass's package follows further down, whether it came as a package item or a
 * Review worker's handback (ready-hands-you-what-to-test decision 6): walked
 * newest first, so the newest card for each stays unmarked. A finished
 * feature's summary counts as its pass's newest package, and hides the copy
 * posted just before it (no words between): the summary card draws that
 * package as its lower half (a-finished-feature-tells-you-what-matters-in-one-summary).
 */
function markOlderCards(items: ThreadItem[]): void {
  // Per feature: an orchestrator chat can show several features' plans.
  const plansSeen = new Set<string>()
  const designsSeen = new Set<string>()
  const packagesSeen = new Set<string>()
  /** Passes a summary closes, whose package posted just before it (no words between) is hidden: the card draws it. */
  const drawnBySummary = new Set<string>()
  for (let n = items.length - 1; n >= 0; n--) {
    const item = items[n]
    if (item.kind === 'feature_summary') {
      if (item.ticketId) {
        drawnBySummary.add(item.ticketId)
        packagesSeen.add(item.ticketId)
      }
      continue
    }
    if (item.kind === 'agent' || item.kind === 'user') drawnBySummary.clear()
    if (item.kind === 'review_package' && drawnBySummary.has(item.ticketId)) {
      drawnBySummary.delete(item.ticketId)
      items.splice(n, 1)
      continue
    }
    const pass = item.kind === 'review_package' ? item.ticketId : item.kind === 'user' && item.display && 'reviewPackage' in item.display ? item.display.reviewPackage.workerId : undefined
    if (pass !== undefined && (item.kind === 'review_package' || item.kind === 'user')) {
      if (packagesSeen.has(pass)) item.older = true
      packagesSeen.add(pass)
    } else if (item.kind === 'plan_card') {
      const key = item.featureId ?? ''
      if (plansSeen.has(key)) item.older = true
      plansSeen.add(key)
    } else if (item.kind === 'design_cards') {
      const older = new Set<string>()
      for (let d = item.designIds.length - 1; d >= 0; d--) {
        const id = item.designIds[d]
        if (designsSeen.has(id)) older.add(id)
        designsSeen.add(id)
      }
      item.older = item.designIds.filter((id) => older.has(id))
    }
  }
}

/**
 * Mark each run of work with the listed subagents still running from it
 * (the-status-tells-the-truth decision 4): the run whose steps hold the
 * subagent's card (by id, then by title) or the call that launched it (its title
 * the subagent's); when none does, the newest run that began at or before the
 * subagent started. A subagent no run takes shows nowhere.
 */
function markRunning(items: ThreadItem[], listed: readonly BackgroundTask[], startOf: (work: ThreadItem) => number | undefined): void {
  if (!listed.length) return
  const works = items.filter((x): x is Extract<ThreadItem, { kind: 'work' }> => x.kind === 'work')
  const byId = (a: BackgroundTask) => (s: WorkStep) => s.kind === 'subagent' && sameSubagent(s.id, a.id)
  const byTitle = (a: BackgroundTask) => (s: WorkStep) =>
    !!a.title.trim() &&
    ((s.kind === 'subagent' && s.title.trim() === a.title.trim()) || (s.kind === 'tools' && s.calls.some((c) => c.title.includes(a.title.trim()))))
  const running = new Map<Extract<ThreadItem, { kind: 'work' }>, string[]>()
  for (const a of listed) {
    const home =
      works.findLast((w) => w.steps.some(byId(a))) ??
      works.findLast((w) => w.steps.some(byTitle(a))) ??
      works.findLast((w) => (startOf(w) ?? Infinity) <= a.startedAt)
    if (!home) continue
    const card = home.steps.find(byId(a))
    const title = a.title.trim() || (card?.kind === 'subagent' ? card.title : '')
    running.set(home, [...(running.get(home) ?? []), title])
  }
  for (const [work, titles] of running) work.running = { title: titles.find((t) => t) ?? '', count: titles.length }
}

/**
 * Fold a thread's log into what the web renders. Pure, total and deterministic:
 * unknown orderings (an update before its call, a turn end with no start) are
 * absorbed, never thrown on, because a log written by a crashed process still
 * has to open.
 *
 * The rules, each decided here and nowhere else:
 * - A turn reads in the order it happened (every-word-the-agent-writes-stays-in-view).
 *   Each stretch of the agent's words is one `agent` item; each run of tool
 *   calls, thinking and subagents between two stretches is one `work` item with
 *   its own time. Nothing the agent wrote is ever inside a `work` item. Calls
 *   that only talk to the human ({@link TALK_ONLY_TOOLS}) show nothing and do
 *   not split the words around them.
 * - Words never move once shown: a run is `live` only while it is the newest
 *   thing in a running turn; words after it settle it where it stands. A
 *   settled turn is laid out exactly as it last was live.
 * - A turn's last words carry its whole time once it ends (`turnSeconds`).
 * - One subagent, one card: a subagent an earlier turn showed makes no card
 *   here unless it says it is running again, and one never seen makes none
 *   from an untitled "finished". A relaunched adapter re-announces every past
 *   subagent that way as its first turn starts.
 * - A subagent the live list (`tasks`) still holds runs on past its turn: its
 *   card stays running until the list drops it, its calls join it there, and
 *   the run of work it came from says so (`running`, {@link markRunning}).
 * - A late update belongs to its row: a call or subagent from before a steered
 *   message updates where it sits, and adds nothing after the agent's words.
 *   An untitled update for a call of an earlier turn shows nothing.
 * - An ask mid-turn stays in its turn: an approval's call is the same row as
 *   the tool call it asks about (matched by id, the first title kept), and its
 *   answer's lines follow the run of work it was asked in, so the run (and an
 *   approved call still running in it) stays live until words follow it.
 * - A prompt sent before the process ran shows `starting` until the process
 *   runs or a turn starts. A `hidden` prompt (a command) shows nothing.
 * - A thread is `working` only inside a turn a `turn_started` opened: words
 *   logged after a turn's end (with no turn around them) fold as settled.
 * - Shown files and cards (a review package, the plan, designs, the features
 *   card) sit in the turn where they were shown. Files shown one after another,
 *   with no words between, are one `shown` item; so are designs, and a turn's
 *   `feature_acted` events (a feature acted on twice is one row). A group that
 *   grows moves down past the work done since it was posted, never past words.
 *   A prompt or a new turn starts a new group. A prompt's `display` rides on its
 *   `user` item.
 * - A turn's `worker_started` events are one `workers_card`, a row per worker in
 *   start order, words between the starts or not. It closes the turn's part,
 *   after its words, and is never inside a run of work; a steered prompt starts
 *   a new card after it.
 * - A turn's changed files are one `changes` item, after everything else in it.
 * - A model divider appears only when the model changes after one was set; a
 *   compaction shows once however many times it is reported before the next
 *   prompt, with why runcastle sent it and the context size before it (the
 *   last report, unless it says) and after it (the next report in its turn); a usage report without a cost keeps the last one, and a restarted
 *   process's cost adds to what the processes before it spent.
 * - The plan shows only while the thread is not idle; a suggestion clears on
 *   the next prompt.
 */
export function foldThread(log: readonly ThreadEvent[], seed?: FoldSeed | null): ThreadView {
  return runFold(log, seed ?? null)
}

/**
 * Where a fold stands between two turns, so the log after it folds on its own
 * as it would at the end of the whole log (chats-open-fast decision 4): what a
 * chat says about itself (its model, commands, title, plan, cost so far) and
 * what of the earlier turns the later ones still consult (the subagents and
 * calls already shown, the compaction told). Plain data, sent with a page of a log.
 */
export interface FoldSeed {
  /** The index of the first event folded after it: the cut. */
  from: number
  view: Pick<ThreadView, 'model' | 'commands' | 'commandsAt' | 'title' | 'suggestion' | 'routing' | 'autoRouted' | 'questions' | 'plan' | 'tasks' | 'context' | 'process'>
  ask?: LoggedAsk
  listed: BackgroundTask[]
  /** Only those the log after the cut mentions: nothing else asks. */
  shownSubagents: string[]
  shownCalls: string[]
  compactedSincePrompt: boolean
  compactionSent?: CompactTrigger
  lastUsed?: number
  modelBeforeDivider?: ThreadView['model']
  cost: { carried: number; process?: number; restartedSince: boolean }
}

/** A seed as a fold takes it at a cut: the shown sets by reference and size, cut down when the page is made. */
interface SeedAt {
  base: Omit<FoldSeed, 'shownSubagents' | 'shownCalls'>
  subagents: { set: Set<string>; size: number }
  calls: { set: Set<string>; size: number }
}

/**
 * Watches a fold event by event: `at` is told each event before it folds (and
 * null once all are), whether the fold stands between turns with nothing of
 * before it still running (`safe`), and how to take the seed there; it answers
 * true to stop the fold.
 */
interface FoldProbe {
  at(e: ThreadEvent | null, safe: () => boolean, seed: () => SeedAt): boolean
}

function runFold(log: readonly ThreadEvent[], seed: FoldSeed | null, probe?: FoldProbe): ThreadView {
  const events = liveEvents(log)
  const items: ThreadItem[] = []
  /** The ids a settled part of a turn laid out, so a later part never reuses one. */
  const settledIds = new Set<string>()
  const view: ThreadView = { ...EMPTY_THREAD_VIEW, items, plan: [], tasks: [], agents: [], commands: [], ...(seed ? seed.view : {}) }
  view.cursor = log.length ? log[log.length - 1].i : (seed ? seed.from - 1 : -1)

  let turn: Turn | null = null
  /** Every subagent and call the thread has shown, in any turn. */
  const shownSubagents = new Set<string>(seed?.shownSubagents)
  const shownCalls = new Set<string>(seed?.shownCalls)
  /** Every subagent card shown, in any turn: one a settled turn left running completes when the live list drops it. */
  const subagentCards = new Map<string, Extract<Segment, { kind: 'subagent' }>>()
  /** The subagents the latest `tasks` event lists as running. */
  let listed: BackgroundTask[] = seed?.listed ?? []
  /** When each laid-out run of work began, for placing a running subagent no step names. */
  const workStart = new WeakMap<ThreadItem, number>()
  /** The calls under such a card, by id, for their updates. */
  const heldCalls = new Map<string, ToolCall>()
  /** The calls a turn that gave way left running, until they or the next turn end. */
  let leftRunning: ToolCall[] = []
  const isListed = (cardId: string): boolean => listed.some((a) => sameSubagent(cardId, a.id))
  const unfinished = (s: { status: ToolStatus }): boolean => s.status === 'in_progress' || s.status === 'pending'
  /** The card of a subagent an earlier turn left running, outside the open turn. */
  const heldCard = (id: string): Extract<Segment, { kind: 'subagent' }> | undefined => {
    const card = subagentCards.get(id)
    return card && unfinished(card) && !(turn as Turn | null)?.subagents.has(id) ? card : undefined
  }
  /** End the cards of subagents the live list no longer holds (and their unfinished calls), `as` given. */
  const endUnlisted = (before: readonly BackgroundTask[], as: ToolStatus) => {
    for (const card of subagentCards.values()) {
      if (!unfinished(card) || !before.some((a) => sameSubagent(card.id, a.id)) || isListed(card.id)) continue
      card.status = as
      for (const call of card.calls) if (unfinished(call)) call.status = as
    }
  }
  let ask: LoggedAsk | undefined = seed?.ask
  let startingPrompt: Extract<ThreadItem, { kind: 'user' }> | null = null
  /** A compaction was shown since the last prompt: the next one is the same compaction told twice. */
  let compactedSincePrompt = seed?.compactedSincePrompt ?? false
  /** The compaction runcastle sent whose turn is open: why it was sent, for a `compacted` that does not say (an older log's). */
  let compactionSent: CompactTrigger | undefined = seed?.compactionSent
  /** The context size last reported, and the divider waiting for the next report to say the size after it. */
  let lastUsed: number | undefined = seed?.lastUsed
  let compactedItem: Extract<ThreadItem, { kind: 'compacted' }> | undefined
  /** The model in force before the divider now last in the items, so a quick run of picks folds into one. */
  let modelBeforeDivider: ThreadView['model'] = seed?.modelBeforeDivider
  /** The adapter reports cost per process: what earlier processes spent, and the current one's last report. */
  let carriedCost = seed?.cost.carried ?? 0
  let processCost: number | undefined = seed?.cost.process
  let restartedSinceCost = seed?.cost.restartedSince ?? false
  /** The progress updates each marked thought holds (`thought_marked`), by thought id. */
  const marks = new Map<string, string[]>()

  const isWords = (s: Segment): s is Extract<Segment, { kind: 'text' }> => s.kind === 'text' && !!s.text.trim()

  /**
   * The open part of the turn changed since it was last laid out live. Each
   * layout replaces the last one whole, so a live layout waits until something
   * reads the items ({@link sync}) or the part settles: a streamed log folds in
   * time linear in its events, not in events times the turn's length.
   */
  let dirty = false
  /** Lay the open part out live now, if it changed since it was. Before anything reads or adds to `items` directly. */
  const sync = () => {
    if (!dirty) return
    dirty = false
    layout(true)
  }
  /** Lay the open part out: live ones when next read, a settled one at once. */
  const render = (live: boolean, endedAt?: number) => {
    if (live) {
      dirty = !!turn
      return
    }
    dirty = false
    layout(false, endedAt)
  }

  /**
   * Lay the open part of the turn out again, in order, in place of what it laid
   * out last time: its words, its runs of work, and the items shown between.
   */
  const layout = (live: boolean, endedAt?: number) => {
    if (!turn) return
    const t: Turn = turn
    if (t.regionStart < 0) t.regionStart = items.length
    const model = t.model ? { model: t.model } : {}
    const out: ThreadItem[] = []
    const ids = new Set<string>()
    /**
     * An id not yet used in this part nor in a part already settled: a message id
     * the runtime reused after a tool call, or a subagent woken again under its
     * old id in a later turn, gets a suffix.
     */
    const unique = (id: string): string => {
      let n = 1
      let candidate = id
      while (ids.has(candidate) || settledIds.has(candidate)) candidate = `${id}:${++n}`
      ids.add(candidate)
      return candidate
    }
    let words: Array<Extract<Segment, { kind: 'text' }>> = []
    let run: Segment[] = []
    /** Answered asks' lines met inside a run: they follow it, so an approved call keeps running in view. */
    let after: ThreadItem[] = []
    const flushWords = () => {
      if (words.length) out.push({ kind: 'agent', id: unique(words[0].id), text: joinWords(words), ...model })
      words = []
    }
    /** Settle the run at `until` (when what follows it began), or leave it live when `until` is undefined. */
    const flushRun = (until: number | undefined) => {
      if (!run.length) return
      const steps = run.map((s): WorkStep => {
        switch (s.kind) {
          case 'thought':
            return { kind: 'thought', id: s.id, text: s.text, seconds: Math.max(1, Math.round((s.to - s.at) / 1000)) }
          // The segment itself, so a late update reaches a part a split settled.
          case 'tools':
          case 'subagent':
            return s
          default:
            throw new Error('unreachable: a run holds only work')
        }
      })
      const seconds = until === undefined ? 0 : Math.max(0, Math.round((until - run[0].at) / 1000))
      const first = run[0] as Exclude<Segment, { kind: 'item' }>
      const work: ThreadItem = { kind: 'work', id: unique(`work:${first.id}`), steps, seconds, ...(until === undefined ? { live: true } : {}) }
      workStart.set(work, first.at)
      out.push(work)
      out.push(...after)
      run = []
      after = []
    }
    // A thought's progress updates are the agent's words, at its place in the turn; its reasoning stays a thought, above them.
    const segments = t.segments.flatMap((seg): Segment[] => {
      if (seg.kind !== 'thought') return [seg]
      const { thought, said } = splitThought(seg.text, marks.get(seg.id), t.model)
      if (!said) return [seg]
      const words: Segment = { kind: 'text', id: seg.id, text: said, at: thought ? seg.to : seg.at }
      return thought ? [{ ...seg, text: thought }, words] : [words]
    })
    for (const seg of segments) {
      if (seg.kind === 'text') {
        if (!seg.text.trim()) continue
        flushRun(seg.at)
        words.push(seg)
      } else if (seg.kind === 'item' && seg.item.kind === 'answered' && run.length) {
        after.push(seg.item)
      } else if (seg.kind === 'item') {
        flushWords()
        flushRun(seg.at)
        out.push(seg.item)
      } else if (!talksOnly(seg)) {
        flushWords()
        run.push(seg)
      }
    }
    flushWords()
    flushRun(live ? undefined : (endedAt ?? t.startedAt))
    // The workers card closes the part: the lead's words about its workers sit above it, and no run of work holds it.
    if (t.workers) out.push(t.workers)
    // A package closes it after that: the lead's words lead up to it, whenever in the turn it was posted.
    if (t.packages) out.push(...t.packages)
    // The finished feature's summary closes it last; what was shown after it stays after it.
    if (t.summary) out.push(t.summary, ...(t.afterSummary ?? []))
    items.splice(t.regionStart, items.length - t.regionStart, ...out)
  }

  /** Show an item: in the open turn at this point, or after everything when no turn is open. */
  const add = (item: ThreadItem, at: number) => {
    const open = turn as Turn | null
    if (!open) {
      items.push(item)
      return
    }
    if (open.summary) {
      open.afterSummary = [...(open.afterSummary ?? []), item]
      render(true)
      return
    }
    open.segments.push({ kind: 'item', item, at })
    render(true)
  }

  /**
   * The open turn's latest item of `kind` with no words written since it, for
   * grouping what follows into it; the work done since it was posted stays above
   * it, so the group moves down to the end. Undefined when there is none.
   */
  const groupWith = <K extends ThreadItem['kind']>(kind: K): Extract<ThreadItem, { kind: K }> | undefined => {
    const open = turn as Turn | null
    if (!open) return undefined
    for (let n = open.segments.length - 1; n >= 0; n--) {
      const seg = open.segments[n]
      if (isWords(seg)) return undefined
      if (seg.kind !== 'item') continue
      if (seg.item.kind !== kind) return undefined
      open.segments.splice(n, 1)
      open.segments.push(seg)
      return seg.item as Extract<ThreadItem, { kind: K }>
    }
    return undefined
  }

  const openTurn = (e: ThreadEvent): Turn => {
    if (!turn) {
      turn = {
        id: String(e.i),
        startedAt: e.at,
        firstStartedAt: e.at,
        regionStart: -1,
        segments: [],
        subagents: new Map(),
        calls: new Map(),
        model: view.model?.label,
        started: e.type === 'turn_started',
      }
      view.turnStartedAt = e.at
    }
    return turn
  }

  const settle = (t: Turn) => {
    if (t.regionStart >= 0) for (const x of items.slice(t.regionStart)) settledIds.add(x.id)
  }

  const endLeftRunning = (as: ToolStatus) => {
    for (const c of leftRunning) if (unfinished(c)) c.status = as
    leftRunning = []
  }

  const closeTurn = (e: ThreadEvent, reason: TurnEnd | 'restarted', files?: FileChange[], error?: string, gaveWay = false) => {
    if (turn) {
      const t: Turn = turn
      if (gaveWay) {
        const open = [...t.calls.values()].filter(unfinished)
        for (const c of open) heldCalls.set(c.id, c)
        leftRunning.push(...open)
      } else {
        const as = reason === 'end_turn' ? 'completed' : 'failed'
        for (const c of t.calls.values()) if (unfinished(c)) c.status = as
        endLeftRunning(as)
      }
      // A subagent still listed as running runs on past its turn: its card ends when the list drops it.
      for (const s of t.subagents.values()) {
        if ((s.status === 'in_progress' || s.status === 'pending') && !isListed(s.id)) s.status = reason === 'end_turn' ? 'completed' : 'failed'
      }
      render(false, e.at)
      // The turn's last words carry its whole time, beside the model they name. A
      // turn with no time to tell (an old chat read back from its transcript, all
      // one moment) carries none, rather than a bare "0s".
      const last = t.regionStart >= 0 ? items.slice(t.regionStart).findLast((x) => x.kind === 'agent') : undefined
      const turnSeconds = Math.round((e.at - t.firstStartedAt) / 1000)
      if (last?.kind === 'agent' && turnSeconds >= 1) last.turnSeconds = turnSeconds
      settle(t)
    }
    turn = null
    if (files?.length) items.push({ kind: 'changes', id: `changes:${e.i}`, files, at: e.i })
    if (reason === 'cancelled') items.push({ kind: 'stopped', id: `stopped:${e.i}` })
    if (reason === 'restarted') items.push({ kind: 'notice', id: `notice:${e.i}`, text: RESTART_INTERRUPTED })
    if (reason === 'error' || reason === 'refusal' || reason === 'max_tokens' || reason === 'max_turn_requests') {
      const message =
        error ??
        (reason === 'refusal'
          ? 'The model declined to continue.'
          : reason === 'error'
            ? 'The turn failed.'
            : 'The turn hit its limit and stopped.')
      items.push({ kind: 'error', id: `error:${e.i}`, message })
    }
    ask = undefined
    view.turnStartedAt = undefined
  }

  /**
   * Something the human did mid-turn (a steered message, a command) sits
   * between what the agent did before it and what it does after: settle the
   * part before, and lay out what follows after it, in the same turn.
   */
  const splitTurn = (e: ThreadEvent) => {
    if (!turn) return
    render(false, e.at)
    settle(turn)
    turn.id = String(e.i)
    turn.startedAt = e.at
    turn.segments = []
    turn.regionStart = -1
    turn.workers = undefined
    turn.packages = undefined
    turn.summary = undefined
    turn.afterSummary = undefined
  }

  /** A call first seen: under its subagent, else in the turn's run of tool calls. */
  const addCall = (t: Turn, e: ThreadEvent, call: ToolCall, parentId?: string) => {
    t.calls.set(call.id, call)
    shownCalls.add(call.id)
    const parent = parentId ? t.subagents.get(parentId) : undefined
    if (parent) parent.calls.push(call)
    else {
      const lastSeg = t.segments[t.segments.length - 1]
      if (lastSeg?.kind === 'tools') lastSeg.calls.push(call)
      else t.segments.push({ kind: 'tools', id: `tools:${e.i}`, calls: [call], at: e.at })
    }
  }

  const featureRow = (e: Extract<ThreadEvent, { type: 'feature_acted' }>) => ({
    featureId: e.featureId,
    title: e.title,
    actions: [e.action],
    ...(e.quote ? { quote: e.quote } : {}),
    ...(e.into ? { into: e.into } : {}),
  })

  /** Between turns, with no card or call of before still running: a cut may fall here. */
  const safe = (): boolean => !turn && ![...subagentCards.values()].some(unfinished) && !leftRunning.some(unfinished)
  const seedHere = (): SeedAt => ({
    base: {
      from: -1,
      view: {
        ...(view.model ? { model: view.model } : {}),
        commands: view.commands,
        ...(view.commandsAt !== undefined ? { commandsAt: view.commandsAt } : {}),
        ...(view.title !== undefined ? { title: view.title } : {}),
        ...(view.suggestion !== undefined ? { suggestion: view.suggestion } : {}),
        ...(view.routing ? { routing: view.routing } : {}),
        ...(view.autoRouted ? { autoRouted: view.autoRouted } : {}),
        questions: view.questions,
        plan: view.plan,
        tasks: view.tasks,
        ...(view.context ? { context: view.context } : {}),
        process: view.process,
      },
      ...(ask ? { ask } : {}),
      listed,
      compactedSincePrompt,
      ...(compactionSent ? { compactionSent } : {}),
      ...(lastUsed !== undefined ? { lastUsed } : {}),
      ...(modelBeforeDivider ? { modelBeforeDivider } : {}),
      cost: { carried: carriedCost, ...(processCost !== undefined ? { process: processCost } : {}), restartedSince: restartedSinceCost },
    },
    subagents: { set: shownSubagents, size: shownSubagents.size },
    calls: { set: shownCalls, size: shownCalls.size },
  })

  for (const e of events) {
    if (probe?.at(e, safe, seedHere)) return view
    switch (e.type) {
      case 'prompt': {
        compactedSincePrompt = false
        compactionSent = compactionOf(e) ?? compactionSent
        // A command, or an answer to a pushed question (its own line says it): no
        // message to show; what the turn does still folds as a turn.
        if (e.hidden || isQuestionAnswerPrompt(e)) {
          if (turn) splitTurn(e)
          break
        }
        const item: Extract<ThreadItem, { kind: 'user' }> = {
          kind: 'user',
          id: e.id,
          text: e.text,
          ...(e.images?.length ? { images: e.images } : {}),
          ...(e.steered ? { steered: true } : {}),
          ...(e.source === 'runcastle' ? { from: 'runcastle' as const } : {}),
          ...(e.display ? { display: e.display, at: e.at } : {}),
          ...(e.held ? { held: true } : {}),
        }
        if (view.process !== 'running' && !e.steered && !e.held) {
          // Only the latest prompt waits visibly: a held opening's next prompt takes its place.
          if (startingPrompt) delete startingPrompt.starting
          item.starting = true
          startingPrompt = item
        }
        if (turn) splitTurn(e)
        sync()
        items.push(item)
        view.suggestion = undefined
        break
      }
      case 'process':
        view.process = e.state
        if (e.state !== 'running') restartedSinceCost = true
        if (e.state !== 'starting' && startingPrompt) {
          delete startingPrompt.starting
          startingPrompt = null
        }
        if (e.state === 'stopped') {
          // Nothing runs on past its process.
          const before = listed
          listed = []
          endUnlisted(before, 'failed')
          endLeftRunning('failed')
          if (turn) closeTurn(e, e.error ? 'error' : e.restarted ? 'restarted' : 'cancelled', undefined, e.error)
          sync()
          if (e.error && !items.some((x) => x.id === `error:${e.i}`)) items.push({ kind: 'error', id: `error:${e.i}`, message: e.error })
          ask = undefined
          view.tasks = []
          compactionSent = undefined
          compactedItem = undefined
        }
        break
      case 'turn_started':
        if (startingPrompt) {
          delete startingPrompt.starting
          startingPrompt = null
        }
        if (turn) closeTurn(e, 'end_turn')
        openTurn(e)
        break
      case 'turn_ended':
        closeTurn(e, e.restarted ? 'restarted' : e.reason, e.files, e.error, e.gaveWay)
        // Every pushed question answered or skipped, and the agent's turn over:
        // the round is done and leaves the sheet; its lines stay in the chat
        // (questions-arrive-while-the-agent-works decision 11).
        if (view.questions.length > 0 && openQuestions(view.questions).length === 0) view.questions = []
        compactionSent = undefined
        // The size after a compaction is its own turn's next report; a later turn's is not.
        compactedItem = undefined
        break
      case 'agent_text': {
        const t = openTurn(e)
        const lastSeg = t.segments[t.segments.length - 1]
        if (lastSeg?.kind === 'text' && lastSeg.id === e.messageId) lastSeg.text += e.text
        else t.segments.push({ kind: 'text', id: e.messageId, text: e.text, at: e.at })
        render(true)
        break
      }
      case 'thought': {
        const t = openTurn(e)
        const lastSeg = t.segments[t.segments.length - 1]
        if (lastSeg?.kind === 'thought' && lastSeg.id === e.thoughtId) {
          lastSeg.text += e.text
          lastSeg.to = e.at
        } else t.segments.push({ kind: 'thought', id: e.thoughtId, text: e.text, at: e.at, to: e.at })
        render(true)
        break
      }
      case 'thought_marked':
        marks.set(e.thoughtId, [...(marks.get(e.thoughtId) ?? []), ...e.updates])
        if (turn) render(true)
        break
      case 'tool': {
        // A call of a subagent an earlier turn left running sits under its card, not in a turn of its own.
        const heldCall = heldCalls.get(e.call.id)
        const heldParent = heldCall || !e.parentId || (turn as Turn | null)?.subagents.has(e.parentId) ? undefined : heldCard(e.parentId)
        if (heldCall || heldParent) {
          const call = heldCall ?? { ...BLANK_CALL, id: e.call.id }
          Object.assign(call, Object.fromEntries(Object.entries(e.call).filter(([, v]) => v !== undefined && v !== '')))
          if (e.outputAppend) call.output = (call.output ?? '') + e.outputAppend
          if (heldParent) {
            heldCalls.set(call.id, call)
            shownCalls.add(call.id)
            heldParent.calls.push(call)
          }
          break
        }
        if (!e.call.title && shownCalls.has(e.call.id) && !(turn as Turn | null)?.calls.has(e.call.id)) break
        const t = openTurn(e)
        const known = t.calls.get(e.call.id)
        if (known) {
          Object.assign(known, Object.fromEntries(Object.entries(e.call).filter(([, v]) => v !== undefined && v !== '')))
        } else addCall(t, e, { ...BLANK_CALL, ...(e.call as Partial<ToolCall>), id: e.call.id }, e.parentId)
        if (e.outputAppend) {
          const call = t.calls.get(e.call.id)!
          call.output = (call.output ?? '') + e.outputAppend
        }
        render(true)
        break
      }
      case 'subagent': {
        const known = (turn as Turn | null)?.subagents.get(e.id)
        const held = known ? undefined : heldCard(e.id)
        if (held) {
          // A subagent an earlier turn left running: its card, where it stands, hears how it goes.
          if (e.title !== undefined) held.title = e.title
          if (e.status !== undefined) held.status = e.status
          break
        }
        if (known) {
          if (e.title !== undefined) known.title = e.title
          if (e.status !== undefined) known.status = e.status
        } else {
          const running = e.status === 'in_progress' || e.status === 'pending'
          // Between turns it is an old note, and opens none: nothing would end it.
          if (!running && (!turn || shownSubagents.has(e.id) || !e.title)) break
          const t = openTurn(e)
          const seg: Extract<Segment, { kind: 'subagent' }> = { kind: 'subagent', id: e.id, title: e.title ?? 'Subagent', status: e.status ?? 'in_progress', calls: [], at: e.at }
          shownSubagents.add(e.id)
          subagentCards.set(e.id, seg)
          t.subagents.set(e.id, seg)
          t.segments.push(seg)
        }
        render(true)
        break
      }
      case 'plan':
        view.plan = e.entries
        break
      case 'tasks': {
        view.tasks = e.tasks
        const before = listed
        listed = runningSubagents(e)
        endUnlisted(before, 'completed')
        break
      }
      case 'ask': {
        ask = e.ask
        if (e.ask.kind !== 'approval') break
        // The call an approval asks about is the turn's row for it, whichever arrived first.
        const t = openTurn(e)
        const known = t.calls.get(e.ask.call.id)
        if (!known) addCall(t, e, { ...e.ask.call })
        else if (!known.title) known.title = e.ask.call.title
        render(true)
        break
      }
      case 'ask_resolved': {
        const answered = ask?.id === e.id ? ask : undefined
        if (answered) ask = undefined
        // An answer is part of its turn: its lines sit where it was answered.
        if (turn && answered?.kind === 'approval' && e.lines.some((l) => l.denied)) {
          const call = (turn as Turn).calls.get(answered.call.id)
          if (call && (call.status === 'pending' || call.status === 'in_progress')) call.status = 'failed'
        }
        e.lines.forEach((l, n) =>
          add({ kind: 'answered', id: `answered:${e.i}:${n}`, what: l.what, answer: l.answer, ...(l.denied ? { denied: true } : {}) }, e.at),
        )
        if (turn && !e.lines.length) render(true)
        break
      }
      case 'usage': {
        // The thread's cost so far only grows: a report without it (one after a compaction) keeps the last,
        // and a restarted process counting from zero again adds to what the one before it spent.
        if (e.context.costUsd !== undefined) {
          if (restartedSinceCost && processCost !== undefined && e.context.costUsd < processCost) carriedCost += processCost
          processCost = e.context.costUsd
          restartedSinceCost = false
        }
        const costUsd = processCost !== undefined ? carriedCost + processCost : undefined
        view.context = { ...e.context, ...(costUsd !== undefined ? { costUsd } : {}) }
        if (compactedItem) compactedItem.after = e.context.used
        compactedItem = undefined
        lastUsed = e.context.used
        break
      }
      case 'model': {
        const open = turn as Turn | null
        if (e.observed && open) {
          // The reply under way came from this model: it says so, and the
          // divider goes at its top, where the change took effect.
          sync()
          const first = open.segments[0]
          const marked = first?.kind === 'item' && first.item.kind === 'model'
          if (marked) open.segments.shift()
          const before = marked ? modelBeforeDivider : view.model
          if (!marked) modelBeforeDivider = view.model
          if (before && movedTo(before, e)) open.segments.unshift({ kind: 'item', item: { kind: 'model', id: `model:${e.i}`, model: e.label }, at: open.startedAt })
          open.model = e.label
          render(true)
          view.model = { id: e.model, label: e.label, ...(e.effort ? { effort: e.effort } : {}), ...(e.fast !== undefined ? { fast: e.fast } : {}) }
          break
        }
        // Picks made with nothing said between them are one change: the divider
        // compares against the model before the first of them.
        const lastSeg = open?.segments.at(-1)
        sync()
        const stacked = open ? lastSeg?.kind === 'item' && lastSeg.item.kind === 'model' : items.at(-1)?.kind === 'model'
        if (stacked) {
          if (open) open.segments.pop()
          else items.pop()
        }
        const before = stacked ? modelBeforeDivider : view.model
        if (!stacked) modelBeforeDivider = view.model
        if (before && movedTo(before, e)) {
          const effortChanged = !!before.effort && !!e.effort && before.effort !== e.effort
          add({ kind: 'model', id: `model:${e.i}`, model: e.label, ...(effortChanged ? { effort: e.effort } : {}) }, e.at)
        } else if (stacked && open) {
          render(true)
        }
        view.model = { id: e.model, label: e.label, ...(e.effort ? { effort: e.effort } : {}), ...(e.fast !== undefined ? { fast: e.fast } : {}) }
        break
      }
      case 'commands':
        view.commands = e.commands
        view.commandsAt = e.i
        break
      case 'compacted': {
        if (!compactedSincePrompt) {
          const trigger = e.trigger ?? compactionSent
          const before = e.before ?? lastUsed
          compactedItem = { kind: 'compacted', id: `compacted:${e.i}`, ...(trigger ? { trigger } : {}), ...(before !== undefined ? { before } : {}) }
          add(compactedItem, e.at)
        }
        compactedSincePrompt = true
        break
      }
      case 'notice':
        add({ kind: 'notice', id: `notice:${e.i}`, text: e.text, ...(e.setting ? { setting: e.setting } : {}) }, e.at)
        break
      case 'file_shown': {
        // Files shown one after another are one group.
        const group = groupWith('shown')
        if (group) {
          group.files.push(e.file)
          render(true)
        } else add({ kind: 'shown', id: `shown:${e.i}`, files: [e.file] }, e.at)
        break
      }
      case 'review_package': {
        const item: Extract<ThreadItem, { kind: 'review_package' }> = { kind: 'review_package', id: `review_package:${e.i}`, ticketId: e.ticketId, ...(e.featureId ? { featureId: e.featureId } : {}) }
        const open = turn as Turn | null
        if (open) {
          open.packages = [...(open.packages ?? []), item]
          render(true)
        } else {
          sync()
          items.push(item)
        }
        break
      }
      case 'feature_summary': {
        const item: Extract<ThreadItem, { kind: 'feature_summary' }> = {
          kind: 'feature_summary',
          id: `feature_summary:${e.i}`,
          summary: e.summary,
          ...(e.ticketId ? { ticketId: e.ticketId } : {}),
          ...(e.featureId ? { featureId: e.featureId } : {}),
        }
        const open = turn as Turn | null
        if (open) {
          open.summary = item
          open.afterSummary = undefined
          render(true)
        } else {
          sync()
          items.push(item)
        }
        break
      }
      case 'plan_shown':
        add({ kind: 'plan_card', id: `plan_card:${e.i}`, ...(e.featureId ? { featureId: e.featureId } : {}) }, e.at)
        break
      case 'design_shown': {
        // Designs shown one after another in a turn are one group of cards, as shown files are.
        // An orchestrator chat may show several features' designs: a group holds one feature's.
        const group = groupWith('design_cards')
        if (group && group.featureId === e.featureId) {
          group.designIds.push(e.designId)
          render(true)
        } else {
          add({ kind: 'design_cards', id: `design_cards:${e.i}`, designIds: [e.designId], older: [], ...(e.featureId ? { featureId: e.featureId } : {}) }, e.at)
        }
        break
      }
      case 'feature_acted': {
        // Actions one after another in a turn are one card; a feature acted on twice is one row.
        const card = groupWith('features_card')
        if (card) {
          const row = card.rows.find((r) => r.featureId === e.featureId)
          if (row) {
            row.actions.push(e.action)
            if (e.quote) row.quote = e.quote
            if (e.into) row.into = e.into
          } else card.rows.push(featureRow(e))
          render(true)
        } else add({ kind: 'features_card', id: `features_card:${e.i}`, rows: [featureRow(e)] }, e.at)
        break
      }
      case 'worker_started': {
        // Every start of one turn is one card, words between them or not; a worker started twice is one row.
        const row: WorkerStartedRow = { workerId: e.workerId, label: e.label, purpose: e.purpose, kind: e.kind }
        const open = turn as Turn | null
        sync()
        const last = items.at(-1)
        const card = open ? open.workers : last?.kind === 'workers_card' ? last : undefined
        if (card) {
          if (!card.rows.some((r) => r.workerId === e.workerId)) card.rows.push(row)
        } else if (open) open.workers = { kind: 'workers_card', id: `workers_card:${e.i}`, rows: [row] }
        else items.push({ kind: 'workers_card', id: `workers_card:${e.i}`, rows: [row] })
        if (open) render(true)
        break
      }
      case 'title':
        view.title = e.title
        break
      case 'suggestion':
        view.suggestion = e.text ?? undefined
        break
      case 'routing_proposed':
        view.routing = { routingId: e.routingId, pieces: e.pieces, notes: e.notes, ...(e.auto ? { auto: true } : {}) }
        break
      case 'routing_done':
        if (view.routing?.routingId === e.routingId) view.routing = undefined
        if (e.auto) view.autoRouted = { routingId: e.routingId, result: { landing: e.auto.landing, routed: e.routed, notes: e.auto.notes } }
        break
      // Each change replaces the list: a seed taken earlier keeps the one it saw.
      case 'question_pushed': {
        const { type: _type, i: _i, at, ...question } = e
        view.questions = [...view.questions.filter((q) => q.id !== e.id), { ...question, at }]
        break
      }
      case 'question_answered': {
        const question = view.questions.find((q) => q.id === e.id)
        if (!question) break
        view.questions = view.questions.map((q) => (q === question ? { ...q, answer: e.answer } : q))
        add(
          {
            kind: 'question_answered',
            id: `question_answered:${e.i}`,
            questionId: e.id,
            title: question.title,
            answer: questionAnswerText(question, e.answer),
            ...(e.changed ? { changed: true } : {}),
            ...(e.answer.kind === 'skip' ? { skipped: true } : {}),
          },
          e.at,
        )
        break
      }
      case 'question_removed': {
        const question = view.questions.find((q) => q.id === e.id)
        if (!question) break
        view.questions = view.questions.filter((q) => q !== question)
        add({ kind: 'question_removed', id: `question_removed:${e.i}`, questionId: e.id, title: question.title, reason: e.reason }, e.at)
        break
      }
      case 'error':
        sync()
        items.push({ kind: 'error', id: `error:${e.i}`, message: e.message })
        break
      case 'permission_allowed':
      case 'permission_refused':
      case 'rewound':
      case 'briefed':
      case 'branched':
        break
    }
  }

  if (probe) {
    probe.at(null, safe, seedHere)
    return view
  }
  // Output no turn_started opened (words logged after a turn's end) is settled
  // where it stands: nothing says a turn runs, so the thread is not working.
  const loose = turn as Turn | null
  if (loose && !loose.started) {
    const open = ask
    closeTurn(events[events.length - 1], 'end_turn')
    ask = open
  }
  sync()
  markRunning(items, listed, (work) => workStart.get(work))
  markOlderCards(items)
  // An old log's approval left open never docks: nothing answers one any more.
  const live = ask?.kind === 'approval' ? undefined : ask
  view.ask = live
  view.state = live ? 'waiting' : turn ? 'working' : view.routing ? 'waiting' : 'idle'
  if (view.state === 'idle') view.plan = []
  view.agents = listed
  return view
}

/** About how many events a page of a log holds (chats-open-fast decision 4): several screens of a usual chat. */
export const THREAD_PAGE_EVENTS = 400

/** A part of a log: the events from a cut, and the seed they fold onto (null when they start the log). */
export interface ThreadPage {
  seed: FoldSeed | null
  events: ThreadEvent[]
}

/**
 * The part of a log a chat shows first, or the part before `before` (an event
 * index) as the reader scrolls up (chats-open-fast decision 4): from the latest
 * message at least `size` events before its end at which no turn is open, no
 * subagent card of before still runs, and no rewind later in the log reaches
 * back past; a long turn is never cut. `foldThread(page.events, page.seed)`
 * then lays out what the whole log's fold lays out for them.
 */
export function threadPage(log: readonly ThreadEvent[], opts: { before?: number; size?: number } = {}): ThreadPage {
  const size = opts.size ?? THREAD_PAGE_EVENTS
  const end = opts.before === undefined ? log.length : (() => {
    const at = log.findIndex((e) => e.i >= (opts.before as number))
    return at < 0 ? log.length : at
  })()
  const whole = { seed: null, events: log.slice(0, end) }
  const target = end - size
  if (target <= 0) return whole
  // A rewind cuts out everything back to its prompt: no cut may fall inside what one cuts out.
  const rewinds: Array<[number, number]> = []
  log.forEach((e, at) => {
    if (e.type !== 'rewound') return
    const from = log.findIndex((p, j) => j < at && p.type === 'prompt' && p.id === e.toPromptId)
    if (from >= 0) rewinds.push([from, at])
  })
  const position = new Map<number, number>()
  log.forEach((e, at) => position.set(e.i, at))
  const cuttable = (at: number): boolean => {
    const e = log[at]
    return e.type === 'prompt' && !e.hidden && !e.steered && !rewinds.some(([from, to]) => from < at && at <= to)
  }
  let cut: { at: number; seed: SeedAt } | undefined
  /** The last event the fold was told of: a cut between it and the next stands where the fold stands at the next. */
  let seen = 0
  runFold(log, null, {
    at(e, safe, seed) {
      const next = e ? (position.get(e.i) ?? 0) : log.length
      // The latest cut up to here: events a rewind cut out between them fold to nothing.
      for (let at = Math.min(next, target); at > seen; at--) {
        if (!cuttable(at)) continue
        if (safe()) cut = { at, seed: seed() }
        break
      }
      seen = Math.max(seen, next)
      return next > target
    },
  })
  if (!cut) return whole
  const rest = log.slice(cut.at)
  const mentioned = new Set<string>()
  for (const e of rest) {
    if (e.type === 'tool') mentioned.add(e.call.id)
    else if (e.type === 'subagent') mentioned.add(e.id)
  }
  const kept = (shown: { set: Set<string>; size: number }) => [...shown.set].slice(0, shown.size).filter((id) => mentioned.has(id))
  return {
    seed: { ...cut.seed.base, from: log[cut.at].i, shownSubagents: kept(cut.seed.subagents), shownCalls: kept(cut.seed.calls) },
    events: log.slice(cut.at, end),
  }
}

/**
 * A log page's events with the diff lines of its turn ends left out (chats-open-fast
 * decision 5): a changes card asks for one file's as it opens. The events are copied, never changed.
 */
export function withoutDiffLines(e: ThreadEvent): ThreadEvent {
  if (e.type !== 'turn_ended' || !e.files?.some((f) => f.lines !== undefined)) return e
  return { ...e, files: e.files.map(({ lines: _lines, ...f }) => f) }
}

/**
 * An event as a chat is sent it (chats-open-in-an-instant decisions 1 and 4):
 * without what a tool call printed, marked with where it is (`outputAt`), and
 * without the slash-command list, which the fold already marks (`commandsAt`).
 * Each is most of a page's weight and shown only when asked for. The event is
 * copied, never changed.
 */
export function withoutBulk(e: ThreadEvent): ThreadEvent {
  if (e.type === 'commands') return e.commands.length ? { ...e, commands: [] } : e
  if (e.type !== 'tool' || (!e.call.output && !e.outputAppend)) return e
  const { outputAppend: _appended, ...rest } = e
  const { output: _output, ...call } = e.call
  return { ...rest, call: { ...call, outputAt: e.i } }
}

/**
 * What the call had printed as of the event at `at`, put together as the fold
 * puts it: a whole output replaces, an appended piece adds. Null when the log
 * holds none for it.
 */
export function callOutput(log: readonly ThreadEvent[], callId: string, at: number): string | null {
  let text: string | null = null
  for (const e of log) {
    if (e.i > at) break
    if (e.type !== 'tool' || e.call.id !== callId) continue
    if (e.call.output) text = e.call.output
    if (e.outputAppend) text = (text ?? '') + e.outputAppend
  }
  return text
}

/** Whether two plain values (what a fold makes: objects, arrays, strings, numbers) are the same. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let n = 0; n < a.length; n++) if (!sameValue(a[n], b[n])) return false
    return true
  }
  if (Array.isArray(b)) return false
  const ak = Object.keys(a)
  if (ak.length !== Object.keys(b).length) return false
  for (const key of ak) {
    if (!Object.hasOwn(b, key) || !sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false
  }
  return true
}

/**
 * A fresh fold's items, each one that did not change since `prev` replaced by
 * its earlier copy: a chunk streamed into a long thread changes one item, and
 * whatever draws the rest can tell they did not change by identity alone.
 * Answers `prev` itself when nothing changed at all.
 */
export function keepItemIdentity(prev: readonly ThreadItem[], next: ThreadItem[]): ThreadItem[] {
  if (prev.length === 0) return next
  let byId: Map<string, ThreadItem> | undefined
  let same = prev.length === next.length
  const out = next.map((item, n) => {
    let before: ThreadItem | undefined = prev[n]
    if (before?.id !== item.id) {
      byId ??= new Map(prev.map((x) => [x.id, x]))
      before = byId.get(item.id)
    }
    if (before && sameValue(before, item)) {
      if (before !== prev[n]) same = false
      return before
    }
    same = false
    return item
  })
  return same ? (prev as ThreadItem[]) : out
}

/**
 * Whether a server shutdown stopped this log's agent mid-turn and nothing has
 * run since: its last process event is that stop. The next boot wakes such a
 * chat to carry on, as after a crash (a-restart-wakes-the-chats-it-cut-off).
 */
export function stoppedByShutdown(events: readonly ThreadEvent[]): boolean {
  const last = events.findLast((e) => e.type === 'process')
  return last?.type === 'process' && last.state === 'stopped' && last.shutdown === true
}
