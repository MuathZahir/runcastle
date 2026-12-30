import * as z from 'zod'
import { AgentRuntime, EffortLevel, ModelEntry, ModelNotes, ModelRows } from './config'
import { ReviewGateRun } from './review-gates'
import { EPIC_COLORS, EPIC_ICON_IDS } from './epic-look'
import { DEFAULT_INVOLVEMENT, InvolvementSchema } from './involvement'
import { FeatureSummarySchema } from './feature-summary'

/**
 * Wire types for tRPC and MCP. Every schema here is the single source of
 * truth; drizzle tables (db-schema.ts) mirror these shapes.
 *
 * Timestamps are epoch milliseconds (numbers) so they serialise cleanly over
 * the wire and map to SQLite integer columns.
 */

// --- enums -----------------------------------------------------------------

/**
 * `cancelled` is a terminal state set by a human/agent (revisit sessions,
 * `cancel_ticket`) — never by the burner. The scheduler skips cancelled tickets
 * and treats a cancelled blocker as satisfied (the work was deemed unnecessary,
 * so dependents proceed).
 */
export const TicketStatus = z.enum(['pending', 'burning', 'done', 'failed', 'cancelled'])
export type TicketStatus = z.infer<typeof TicketStatus>

/**
 * `qa` = "come back and ask questions" — same injection, no phase writes.
 * `revisit` = "I remembered something" — resumes the feature's most recent
 * resumable conversation to amend docs and do ticket surgery (edit/cancel/emit);
 * never advances phases.
 * `project` = the intake session (decisions 17–20 of feature-grouping): a
 * project-scoped conversation that turns raw intent into features. It has no
 * feature and no phase to advance.
 * `drive-fix` = the one-click recovery from a failed test drive (multi-service
 * decision 9). It belongs to a FEATURE — the one whose drive died — but runs on
 * the HOST in the real checkout, because the environment it is
 * there to repair is the developer's own machine.
 * `scenario` = the ＋ New scenario / Fix it chat docked beside a running human
 * drive (drive-scenarios decision 8). It runs on the HOST in the drive's
 * checkout, and it is the one kind whose scope follows something else: the
 * drive's. On a feature drive it has a `featureId`; on a project drive it is
 * project-scoped (`featureId` null), so code that asks "does this session have
 * a feature?" must ask the row, never {@link isProjectSessionKind}.
 * `side` = a side session (several-sessions-per-feature): an extra, fresh
 * conversation on a feature, opened next to the main chat in the same talk
 * worktree with the main chat's write rules. A kind of its own so every lookup
 * keyed on `chat` — resume, the lead, the Chat door — keeps finding only the
 * main chat; it may do anything the main chat does except run rounds, and it
 * never takes the feature's one-terminal slot. Retired by interactive-workers:
 * no new rows are made of it, and old ones stay readable (decision 23).
 * `worker` = an interactive worker (interactive-workers): a thread owned by one
 * feature whose agent builds on the host, in the feature's folder or its own, recorded
 * by a `workers` row keyed by this session's id ({@link WorkerRow}).
 */
export const SessionKind = z.enum([
  'chat',
  'project',
  'drive-fix',
  'scenario',
  'side',
  'worker',
])
export type SessionKind = z.infer<typeof SessionKind>

/**
 * The PROJECT-scoped session kinds: they have no feature, so their
 * `sessions.feature_id` is null (the only kinds for which that is true) and
 * `sessions.project_id` carries the scope instead.
 *
 * `project` is the orchestrator: it takes a lump of raw intent, grills it
 * until it resolves into N features, and creates them, and it prepares the
 * project (the prepared keys, proven by a dry-run drive) whenever it finds a
 * key open or wrong. It works in a runcastle-owned worktree on
 * `runcastle/project` and lands its commits on the base branch — never in the
 * human's checkout.
 */
export const PROJECT_SESSION_KINDS = ['project'] as const

/** True for session kinds that belong to a project rather than a feature. */
export function isProjectSessionKind(kind: SessionKind): boolean {
  return (PROJECT_SESSION_KINDS as readonly string[]).includes(kind)
}

/**
 * Why a session was opened, when that differs from what its `kind` can say.
 * Orthogonal to `kind`: a resolve-conflict session is still a `revisit`, it just
 * carries an errand the guard has to know about.
 *
 * `resolve-conflict` — opened by "Resolve with agent" (the review conflict card)
 * or "Resolve in terminal" (the run lane) to land a merge the pipeline could not.
 * Its briefing tells the agent to merge, resolve and commit, so the edit guard
 * lets it write files while that merge is actually in progress in its worktree
 * (see `evaluateEditGuard`) — the one exemption a talk session ever gets.
 *
 * `start-lap` — historical: the feature chat opened by the retired "Start lap
 * N+1" door. Laps gave way to the lead's rounds (`the-feature-lead-runs-rounds`),
 * so the launcher treats such a launch as a plain chat open; the value stays so
 * old rows and the web keep reading.
 *
 * `self-plan` — the feature's main chat thread opened by "Plan it yourself"
 * (`features-plan-themselves` decision 9; chat-as-web-components decision 6):
 * unattended, with no human present — the agent host declines its asks — it
 * plans the feature through preview, spec and tickets in one turn. The
 * briefing and the page key on it; it is cleared when that turn ends.
 *
 * `relay` and `lead-wake` — historical: headless runs that carried the
 * orchestrator's or runcastle's messages to a feature's chat. Messages are
 * prompts into the chat thread now (ADR-0015); the values stay so old rows keep
 * reading.
 *
 * `scenario-setup` — a `scenario` session launched while the driven branch had
 * no `.runcastle/scenarios/` yet (drive-scenarios decision 5). Decided once at
 * launch: it briefs the agent to set scenarios up (login route, typecheck,
 * fixtures, runner) and opens the edit guard to the whole checkout.
 */
export const SessionPurpose = z.enum([
  'resolve-conflict',
  'start-lap',
  'self-plan',
  'relay',
  'lead-wake',
  'scenario-setup',
])
export type SessionPurpose = z.infer<typeof SessionPurpose>

/**
 * Whether a session is a headless run that its Stop may end: a self-planning
 * run, a `relay`, or a headless lap — work somebody started on the feature. A
 * `lead-wake` never is: it is runcastle handing the lead a message (Go, a
 * round's end), and the human halts the lead with the status row's Stop, which
 * leaves its session to finish its turn. Rows that predate the `headless`
 * column still count a self-planning run.
 */
export function isStoppableHeadlessRun(
  session: { kind: string; purpose?: SessionPurpose | null; headless?: boolean | null },
): boolean {
  if (session.kind !== 'chat' || session.purpose === 'lead-wake') return false
  return !!session.headless || session.purpose === 'self-plan'
}

/**
 * The merge a `resolve-conflict` session is about — carried on the session so
 * the session-end probe knows which pair to check without re-deriving it. The
 * review card resolves base → feature; the run lane resolves ticket branch →
 * feature.
 */
export const MergeBranchPair = z.object({
  mergeFrom: z.string(),
  mergeInto: z.string(),
})
export type MergeBranchPair = z.infer<typeof MergeBranchPair>


export const RunStatus = z.enum(['running', 'succeeded', 'failed', 'cancelled'])
export type RunStatus = z.infer<typeof RunStatus>

export const FeatureStatus = z.enum(['draft', 'active', 'shipped', 'archived'])
export type FeatureStatus = z.infer<typeof FeatureStatus>

export const SessionStatus = z.enum(['launching', 'live', 'ended'])
export type SessionStatus = z.infer<typeof SessionStatus>

// --- tickets ---------------------------------------------------------------

/**
 * What a ticket asks for: code (`implementation`, today's behavior) or a
 * verification pass over the integrated feature branch (`review`). Execution
 * dispatches on this; ordering does not — a review ticket runs last because the
 * emitting session blocks it on the implementation tickets, as data.
 */
export const TicketKind = z.enum(['implementation', 'review'])
export type TicketKind = z.infer<typeof TicketKind>

export const FindingKind = z.enum(['defect', 'observation'])
export type FindingKind = z.infer<typeof FindingKind>

export const FindingSeverity = z.enum(['high', 'medium', 'low'])
export type FindingSeverity = z.infer<typeof FindingSeverity>

/**
 * A finding stays `open` until it is resolved: its fix ticket drives it through
 * `fixing` to `fixed` or `failed`, or the agent marks it addressed (`fixed`) or
 * `dismissed`.
 */
export const FindingStatus = z.enum(['open', 'fixing', 'fixed', 'failed', 'dismissed'])
export type FindingStatus = z.infer<typeof FindingStatus>

export const FindingOpenReason = z.enum(['over-cap', 'fix-failed', 'verification'])
export type FindingOpenReason = z.infer<typeof FindingOpenReason>

/**
 * How a `fixed` defect got there: its own fix ticket landed, or the feature's
 * agent attested that later work already addressed it. Both are fixed —
 * the counts deliberately do not distinguish them — but a burner-verified fix
 * and a session's word are different classes of evidence, so the row keeps
 * which one it was and the UI can say so.
 */
export const FindingResolvedBy = z.enum(['fix-ticket', 'session'])
export type FindingResolvedBy = z.infer<typeof FindingResolvedBy>

/**
 * The subset of {@link FindingStatus} a defect's own fix ticket drives it
 * through: it starts burning, then lands or fails. The burn mirrors its fix
 * ticket's lifecycle onto the finding so the review page counts fixed and open
 * from one source (decision 6) — the statuses outside this set belong to the
 * human (`dismissed`) or to the report itself (`open`).
 */
export type FixProgress = Extract<FindingStatus, 'fixing' | 'fixed' | 'failed'>

export const ReviewFindingInput = z
  .object({
    kind: FindingKind,
    severity: FindingSeverity,
    title: z.string().min(1),
    location: z.string().min(1),
    citation: z.string().min(1),
    detail: z.string().min(1),
    reproStep: z.string().optional(),
  })
  .superRefine((finding, ctx) => {
    if (finding.kind === 'defect' && !finding.reproStep?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['reproStep'], message: 'defects require a repro step' })
    }
  })
export type ReviewFindingInput = z.infer<typeof ReviewFindingInput>

export const ReviewFinding = ReviewFindingInput.safeExtend({
  id: z.string(),
  featureId: z.string(),
  /** The review ticket that reported it, for a finding from before reviews ran as workers; null since. */
  reviewTicketId: z.string().nullable(),
  /** The Review worker that reported it (burns-become-workers decision 4); null on an older finding. */
  reviewWorkerId: z.string().nullable(),
  reproStep: z.string(),
  status: FindingStatus,
  openReason: FindingOpenReason.nullable(),
  failureReason: z.string().nullable(),
  fixTicketId: z.string().nullable(),
  resolvedBy: FindingResolvedBy.nullable(),
  /** A dismissal's rationale or a session attestation's evidence; null otherwise. */
  resolutionNote: z.string().nullable(),
  createdAt: z.number(),
})
export type ReviewFinding = z.infer<typeof ReviewFinding>

/** What an ideation session emits via MCP `emit_tickets`. */
export const TicketInput = z.object({
  title: z.string(),
  goal: z.string(),
  context: z.string(),
  acceptanceCriteria: z.array(z.string()),
  seams: z.array(z.string()),
  /** seq numbers of other tickets in the same batch this one depends on */
  blockedBy: z.array(z.number()),
  kind: TicketKind.default('implementation'),
  /** Review-pass variant; meaningful only when `kind` is `review`. */
  passKind: z.enum(['review', 'verification']).default('review'),
  /**
   * The model this ticket burns on (decisions.md #4). Stamped by the tickets
   * session from the operator's annotated roster, and changeable by the human
   * on the card before Burn. Unset — the ordinary case — means the burn resolves
   * its model through the unchanged `resolveModel` chain; set, it is that burn's
   * run override.
   */
  model: z.string().optional(),
  originFindingId: z.string().optional(),
})
/**
 * The pre-parse shape, so `kind` stays optional for every caller that builds a
 * batch by hand (emitters, note promotion, tests). Parsing — and `storeTickets`
 * — is where the `implementation` default is applied, which is why the stored
 * `Ticket` below carries `kind` as required.
 */
export type TicketInput = z.input<typeof TicketInput>

/** A stored ticket: TicketInput plus persistence + run state. */
export const Ticket = TicketInput.extend({
  id: z.string(),
  featureId: z.string(),
  seq: z.number(),
  status: TicketStatus,
  commits: z.array(z.string()),
  /** Feature-branch head observed when a review pass completed. */
  reviewedCommit: z.string().nullable().default(null),
  reviewMode: z.enum(['drive', 'gates']).nullable().optional(),
  reviewVerdict: z.enum(['verified', 'unverified']).nullable().optional(),
  reviewVerdictReason: z.string().nullable().optional(),
  /** The server's gate run for this review pass; null until one is recorded. */
  reviewGateRun: ReviewGateRun.nullable().optional(),
  /** Wall-clock time at which this ticket most recently became terminal. */
  completedAt: z.number().nullable().default(null),
  error: z.string().optional(),
  /**
   * Tip of the last failed burn attempt's temp branch, when that attempt left
   * commits behind. The next burn of this ticket (auto-retry within a run, a
   * re-burn, or a manual per-ticket retry) bases its new attempt on this branch
   * so committed work is never redone; cleared when the ticket lands or the
   * user retries "fresh".
   */
  attemptBranch: z.string().optional(),
  /**
   * Repo-relative paths that conflicted when `attemptBranch` last failed to land
   * on the feature branch. Present (possibly empty, when git could not report
   * the paths) IFF the ticket's preserved work is blocked by a landing conflict
   * rather than by unfinished implementation — which is what makes the next burn
   * of this ticket run the conflict RESOLVER instead of the implementer, and
   * what the run lane renders its conflict card from. Cleared once the branch
   * lands or the user retries "fresh".
   */
  conflictFiles: z.array(z.string()).optional(),
  /**
   * The burner's own account of what it did, harvested from the `DIGEST.md` it
   * writes just before signalling COMPLETE. Absent when the agent wrote none —
   * a done ticket without a digest is still done.
   */
  digest: z.string().optional(),
})
export type Ticket = z.infer<typeof Ticket>

// --- test notes (test-drive capture) ---------------------------------------

/**
 * A note's status: always `open` — editable and deletable until "Send to agent"
 * stamps `sentAt`. The old `done`, `promoted` and `carried` had no writer left,
 * and migration 0057 turned every such row into a sent `open` one
 * (small-fixes-before-publish spec, "5 and 6").
 */
export const TestNoteStatus = z.enum(['open'])
export type TestNoteStatus = z.infer<typeof TestNoteStatus>

/**
 * Who wrote a note: the `human` clicking through the review panel (the default,
 * and everything written before review agents existed), or an `agent` — a review
 * ticket reporting what it found. Attribution only; the lifecycle is identical,
 * so an agent note edits, toggles and promotes exactly like a human one.
 */
export const TestNoteAuthor = z.enum(['human', 'agent'])
export type TestNoteAuthor = z.infer<typeof TestNoteAuthor>

/**
 * One observation jotted during a test drive. `ticketId` is only ever set on old
 * rows: the ticket a note was once promoted into.
 *
 * A note captured from the walkthrough annotation player additionally carries
 * `videoTimestamp` (stored) and `screenshotUrl` (never stored — the server
 * stamps it when the note's PNG is on disk, following the walkthrough's
 * disk-presence-is-the-record precedent; decisions.md #5).
 */
export const TestNote = z.object({
  id: z.string(),
  featureId: z.string(),
  text: z.string(),
  status: TestNoteStatus,
  author: TestNoteAuthor.default('human'),
  ticketId: z.string().optional(),
  reviewTicketId: z.string().optional(),
  videoTimestamp: z.number().optional(),
  screenshotUrl: z.string().optional(),
  /** When "Send to agent" delivered the note to the lead; unset while unsent. */
  sentAt: z.number().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type TestNote = z.infer<typeof TestNote>

// --- project notes ---------------------------------------------------------

export const ProjectNoteStatus = z.enum(['open', 'triaged'])
export type ProjectNoteStatus = z.infer<typeof ProjectNoteStatus>

export const ProjectNote = z.object({
  id: z.string(),
  projectId: z.string(),
  text: z.string(),
  status: ProjectNoteStatus,
  outcome: z.string().optional(),
  featureId: z.string().optional(),
  screenshotUrl: z.string().optional(),
  /** Set only on a note taken during a project drive: the branch it drove. */
  driveBranch: z.string().optional(),
  /** Set with `driveBranch`: short HEAD SHA at drive start, `+dirty` if dirty. */
  driveCommit: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type ProjectNote = z.infer<typeof ProjectNote>

// --- core entities ---------------------------------------------------------

/**
 * The repo facts a preparation run establishes, in the order the settings UI
 * and the prep prompt present them. Each maps 1:1 to a project column; the
 * first three also have a global config twin (`project ?? global`), while
 * `devCommand`, the two drive hooks, `dbResetCommand` and `driveInstructions`
 * are project-only.
 *
 * These are FINDINGS, not preferences: answering any of them honestly means
 * reading the repo's workspace layout and running its suite, which is why they
 * sit empty on almost every install. Preparation pays that cost once, with
 * evidence, instead of every burn agent re-deriving it per ticket (ADR-0008).
 */
export const PREPARED_KEYS = [
  'setupCommand',
  'verifyCommands',
  'knownFailures',
  'devCommand',
  'driveSetupCommand',
  'driveStopCommand',
  'dbResetCommand',
  'driveInstructions',
] as const
export const PreparedKey = z.enum(PREPARED_KEYS)
export type PreparedKey = z.infer<typeof PreparedKey>

/**
 * Every project field that carries provenance: today exactly the prepared
 * facts. The image build's `sandboxImage` was the one other key; it went with
 * the sandboxes (sandboxes-are-removed), so an old finding row for it is no
 * provenance key and listing skips it.
 */
export const PROVENANCE_KEYS = [...PREPARED_KEYS] as const
export const ProvenanceKey = z.enum(PROVENANCE_KEYS)
export type ProvenanceKey = z.infer<typeof ProvenanceKey>

/**
 * The prepared keys a preparation dry-run drive can actually prove, each by one
 * observable of the real drive machinery: `driveSetupCommand` and
 * `driveStopCommand` exit 0, `devCommand` spawns a pane AND gets a localhost URL
 * sniffed.
 *
 * Everything else is unverifiable by a host drive — `dbResetCommand` has no
 * drive slot to prove it in, `driveInstructions` is prose no exit code can
 * judge — so those keys carry no
 * verification badge at all. That reads as "unverifiable", not "failed".
 */
export const DRIVE_LOOP_KEYS = [
  'devCommand',
  'driveSetupCommand',
  'driveStopCommand',
] as const satisfies readonly PreparedKey[]

/**
 * Who established a prepared value. A `human` value is never auto-overwritten.
 *
 * `session` is the interactive-preparation source: an agent measured it on the
 * host while a human watched. It deliberately does NOT lock the key the way
 * `human` does — a later headless run may still improve it — but it stays
 * distinguishable in the UI from an unattended finding, because "I ran this on
 * your actual machine with you there" is a different claim from "I ran this in
 * a container". A value the human supplied or confirmed verbatim during that
 * same session is recorded as `human`, not `session`: the lock belongs to who
 * decided the value, not to which process wrote the row.
 *
 * `build` was the image build's, which wrote `sandboxImage` before sandboxes
 * were removed; no key is written with it now, and it stays so old rows
 * still read.
 */
export const FindingSource = z.enum(['prep', 'human', 'session', 'build'])
export type FindingSource = z.infer<typeof FindingSource>

/**
 * How long a project's display name may be. It lives in the title bar
 * breadcrumb, the switcher menu and a card head, so it has to fit somewhere: a
 * 324-character rename was accepted and pushed the whole workspace off-canvas
 * (findings F20). 80 is generous for a repo name and short enough that no layout
 * has to survive the pathological case on its own.
 */
export const PROJECT_NAME_MAX = 80

/** Default subject prefix for commits authored by runcastle's docs machinery. */
export const DEFAULT_DOCS_COMMIT_PREFIX = 'runcastle:'

/** A project name as `project.rename` accepts it — non-empty, capped. */
export const ProjectName = z
  .string()
  .min(1, 'a project needs a name')
  .max(PROJECT_NAME_MAX, `a project name can be at most ${PROJECT_NAME_MAX} characters`)

/**
 * A project's icon: one shape in one colour, drawn from its logo by the
 * project's agent and painted in the colour the letters have.
 */
export const ProjectIcon = z.object({
  /** The checked SVG text; null when the project has no logo to draw from. */
  svg: z.string().nullable(),
  /** The repo file it was drawn from, for the human to see in settings. */
  drawnFrom: z.string().nullable(),
  /** The human chose the letters; the icon is kept so they can go back to it. */
  letters: z.boolean(),
})
export type ProjectIcon = z.infer<typeof ProjectIcon>

export const Project = z.object({
  id: z.string(),
  name: z.string(),
  repoPath: z.string(),
  /**
   * Where the project session's work lands; unset until a human picks, and
   * resolved stored-else-detected at use (`git.resolveSessionBranch`).
   */
  sessionBranch: z.string().optional(),
  /** Its icon; unset while no agent has looked for a logo. */
  icon: ProjectIcon.optional(),
  devCommand: z.string().optional(),
  /**
   * The project's own model table (a-models-page-you-can-scan, decisions 6 and
   * 13): its Default row and each kind of work's, every cell unset following
   * the global table. It absorbed the single per-project model.
   */
  modelRows: ModelRows.optional(),
  /** The project's changes to the models agents choose from (decision 20). */
  modelNotes: ModelNotes.optional(),
  /** Prepared repo facts (see {@link PREPARED_KEYS}); unset → inherit global. */
  setupCommand: z.string().optional(),
  verifyCommands: z.string().optional(),
  knownFailures: z.string().optional(),
  dbResetCommand: z.string().optional(),
  /** Shell run before / after a test drive's dev pane; opaque to runcastle. */
  driveSetupCommand: z.string().optional(),
  driveStopCommand: z.string().optional(),
  /**
   * Free-text project knowledge about how to exercise this app in a drive,
   * injected verbatim into every drive-mode review and verification prompt.
   */
  driveInstructions: z.string().optional(),
  /**
   * Runs one drive scenario: a command with a `{file}` placeholder, substituted
   * with the scenario's repo-relative path (drive-scenarios decision 2).
   */
  scenarioRunner: z.string().optional(),
  /** Subject prefix for runcastle-owned docs checkpoint commits. */
  docsCommitPrefix: z.string().optional(),
  /**
   * When the project was closed (issue #43); unset while it is open. The column
   * drives `listProjects`, so the wire type has to carry it — a field the row
   * has and the schema does not is drift the boundary parse would silently
   * strip rather than report.
   */
  closedAt: z.number().optional(),
  /**
   * Where the project sits on the project rail, ascending; `project.list`
   * returns open projects in this order and `project.reorder` rewrites it.
   */
  position: z.number().int(),
})
export type Project = z.infer<typeof Project>

/**
 * A prepared field's provenance, as the UI and the staleness check see it.
 * `staleCommits` is how far the repo's main branch has moved since the finding
 * was measured — `undefined` when it cannot be computed (no sha, or the sha is
 * no longer reachable after a rebase), which the UI shows as "unknown", never
 * as "fresh".
 *
 * `verifiedAt`/`verifiedSha` are the dry-run stamp: this exact value was seen
 * working by the real drive machinery, at that time and that commit. Only the
 * {@link DRIVE_LOOP_KEYS} can carry one, and any write to the key clears it —
 * a stamp that survives an edit is a lie waiting to be trusted. It is
 * deliberately orthogonal to `source`: a `human` value can be verified, because
 * the stamp records what worked, not who chose it.
 */
export const ProjectFinding = z.object({
  key: ProvenanceKey,
  source: FindingSource,
  evidence: z.string().optional(),
  establishedAt: z.number(),
  establishedSha: z.string().optional(),
  staleCommits: z.number().optional(),
  verifiedAt: z.number().optional(),
  verifiedSha: z.string().optional(),
})
export type ProjectFinding = z.infer<typeof ProjectFinding>

export const Feature = z.object({
  id: z.string(),
  projectId: z.string(),
  slug: z.string(),
  title: z.string(),
  oneLiner: z.string(),
  /**
   * The brief prose a draft was parked with (decision 4). A draft is a DB row
   * and nothing else, so its brief lives here until Start scaffolds `brief.md`
   * from it; after that the file on the branch is the source of truth and this
   * stays as a historical artifact. Unset on features created before drafts.
   */
  brief: z.string().optional(),
  branch: z.string(),
  /**
   * The branch `branch` was forked from at creation, and the branch it merges
   * back into — read from here and nowhere else. Unset only on a parked draft,
   * which picks its base at Start.
   */
  baseBranch: z.string().optional(),
  status: FeatureStatus,
  createdAt: z.number(),
  /** The up-next mark — see the db schema. Only meaningful on a draft. */
  upNext: z.boolean().default(false),
  /** The feature's epic (an orchestrator thread id) — see the db schema. Null when it has none. */
  chatId: z.string().nullable().default(null),
  /**
   * When the human pressed Stop (ms); null when the feature is not stopped. No
   * round dispatches while it is set, and the next human message clears it.
   */
  stoppedAt: z.number().nullable().default(null),
  /** When a human message last reached the lead (ms); null before the first. */
  lastHumanMessageAt: z.number().nullable().default(null),
  /** When the lead last dispatched a round (ms); null before the first. */
  lastDispatchAt: z.number().nullable().default(null),
  /** "Involve me in": which moments the feature stops for the human — see `involvement.ts`. */
  involvement: InvolvementSchema.default(DEFAULT_INVOLVEMENT),
  /** The model the epic picked (a noted model id); null when it picked none — see the db schema. */
  model: z.string().nullable().default(null),
  /** The effort the epic picked with it; null when it picked none. */
  effort: EffortLevel.nullable().default(null),
  /** Where a feature with no epic came from ("Where this started"): a hidden New chat, or the epic it remembers — see the db schema. */
  startedInThreadId: z.string().nullable().default(null),
  /** The feature's folder name under its project's worktrees; null for a feature older than short names, whose folder is its slug. Use `featureWorktreeDir`. */
  folder: z.string().nullable().default(null),
})
export type Feature = z.infer<typeof Feature>

/** The most scenarios one ready call hands the human. */
export const READY_SCENARIOS_MAX = 6
/** How long a scenario's "what to check" line may be. */
export const READY_CHECK_MAX = 160

/**
 * A scenario the lead hands the human at ready (ready-hands-you-what-to-test
 * decision 8): its repo-relative file under `.runcastle/scenarios/`, as the
 * scenario listing names it, and one line on what to check there.
 */
export const ReadyScenario = z.object({
  file: z.string(),
  check: z.string(),
})
export type ReadyScenario = z.infer<typeof ReadyScenario>

/**
 * One "Ready for you" declaration (decision 9): the scenario the human is asked
 * to drive, and the round it follows (null before any). `scenarios` is the
 * ordered list the lead handed over (ready-hands-you-what-to-test decision 8),
 * empty when the state is on the opening page; null on a declaration made
 * before lists, whose `scenario` is a free-text title. On a new one `scenario`
 * is the first listed scenario's readable name, or "" when none is.
 */
export const ReadyDeclaration = z.object({
  id: z.string(),
  featureId: z.string(),
  runId: z.string().nullable(),
  scenario: z.string(),
  scenarios: z.array(ReadyScenario).nullable().optional(),
  /**
   * The finished feature's one summary, composed from the ready call and the
   * branch's brief (a-finished-feature-tells-you-what-matters-in-one-summary
   * decision 5); null on a declaration made before the summary.
   */
  summary: FeatureSummarySchema.nullable().optional(),
  createdAt: z.number(),
})
export type ReadyDeclaration = z.infer<typeof ReadyDeclaration>

/**
 * A round's verify-gate result, as the trail and the lead read it: whether every
 * command passed, and the ones that did not. Null on a round with no verify
 * commands configured, or whose gates have not run yet.
 */
export const RoundGates = z.object({ ok: z.boolean(), failed: z.array(z.string()) })
export type RoundGates = z.infer<typeof RoundGates>

/**
 * One round (decision 16): a ticket-burner run, numbered per feature from 1 by
 * start order, with the tickets it held and how they ended.
 */
export const RoundSummary = z.object({
  round: z.number(),
  runId: z.string(),
  status: RunStatus,
  ticketSeqs: z.array(z.number()),
  landed: z.array(z.number()),
  failed: z.array(z.number()),
  gates: RoundGates.nullable(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
})
export type RoundSummary = z.infer<typeof RoundSummary>

export const SessionRow = z.object({
  id: z.string(),
  /** Absent on project-scoped sessions ({@link PROJECT_SESSION_KINDS}) — see the db schema. */
  featureId: z.string().optional(),
  /** Set on project-scoped sessions only; feature sessions derive it via the feature. */
  projectId: z.string().optional(),
  kind: SessionKind,
  /** Why this session was opened, when `kind` cannot say it — see {@link SessionPurpose}. */
  purpose: SessionPurpose.optional(),
  /** The merge a `resolve-conflict` session is about; unset for every other purpose. */
  purposeData: MergeBranchPair.optional(),
  ccSessionId: z.string().optional(),
  transcriptPath: z.string().optional(),
  status: SessionStatus,
  /**
   * The agent finished its turn and is waiting on the human (the `Stop` hook);
   * false while it is working on a submitted prompt. See the db schema — this
   * is the session's TURN state, which its lifecycle `status` cannot express.
   */
  awaitingInput: z.boolean(),
  /** The session runs with no terminal — see the db schema; unset reads as false. */
  headless: z.boolean().optional(),
  worktreePath: z.string(),
  /** The model this session launched with; unset on a row created outside a launch. */
  model: z.string().optional(),
  /** The runtime that model runs on — see the db schema; unset reads as `DEFAULT_RUNTIME`. */
  runtime: AgentRuntime.optional(),
  /** The conversation's derived name; unset until its transcript has one to give. */
  title: z.string().nullable().optional(),
  /** Ended Q&A rows remain visible even when the runtime captured no conversation. */
  transcriptMissing: z.boolean().optional(),
  /** Insert time; unset on rows written before `sessions` had a timestamp. */
  createdAt: z.number().optional(),
  /**
   * When this session ended; unset while it is still running and on rows that
   * ended before the column existed. Never substituted with `createdAt` — see
   * the db schema.
   */
  endedAt: z.number().optional(),
  /** A `side` session's main-chat row at open time; unset on every other kind — see the db schema. */
  openedBeside: z.string().optional(),
  /** A project chat's epic colour (epics-that-look-alive decision 2); unset on every other kind — see the db schema. */
  epicColor: z.enum(EPIC_COLORS).optional(),
  /** A project chat's epic icon (decision 1); unset until one is picked. */
  epicIcon: z.enum(EPIC_ICON_IDS).optional(),
  /** The human picked the icon (decision 3); unset reads as false. */
  epicIconByHuman: z.boolean().optional(),
  /** A routed New chat kept out of the lists (new-work-finds-its-own-home decisions 5, 6); unset reads as false. */
  hidden: z.boolean().optional(),
  /** When the human closed this epic (close-and-delete-epics decision 1); unset while it is open — see the db schema. */
  closedAt: z.number().optional(),
  /** When the epic's agent last offered to close it; unset when it never did. */
  closeOfferedAt: z.number().optional(),
  /** When the human last dismissed that offer; unset when they never did. */
  closeOfferDismissedAt: z.number().optional(),
  /** The epic's own branch (an-epic-has-its-own-branch decision 1); unset for a New chat still routing — see the db schema. */
  epicBranch: z.string().optional(),
  /** The branch the epic started from and merges back to; unset for a New chat still routing — see the db schema. */
  epicBase: z.string().optional(),
  /** When the human archived this epic (decision 9); unset while it is not archived. */
  archivedAt: z.number().optional(),
  /** The project's one lasting orchestrator chat (one-lasting-orchestrator-chat decision 1); unset reads as false. */
  orchestrator: z.boolean().optional(),
  /** When the upgrade ended this New chat (decision 7); unset on every other chat — see the db schema. */
  newChatEndedAt: z.number().optional(),
})
export type SessionRow = z.infer<typeof SessionRow>

export const Run = z.object({
  id: z.string(),
  featureId: z.string(),
  workflow: z.string(),
  status: RunStatus,
  startedAt: z.number(),
  endedAt: z.number().optional(),
  summary: z.string().optional(),
  /** This run's harvested ticket digests, concatenated under per-ticket headers. */
  digest: z.string().optional(),
  /** The verify commands run at this round's end (decision 10); unset until they ran. */
  gates: ReviewGateRun.optional(),
})
export type Run = z.infer<typeof Run>

// --- settings (issue #46) --------------------------------------------------

/**
 * Where a resolved setting's effective value comes from (SPEC §4, settings
 * router). Resolution order is `env` (always wins, locks the field) → `project`
 * (per-project override row) → `file` (machine `config.json`) → `default`
 * (schema default).
 */
export const SettingSource = z.enum(['env', 'project', 'file', 'default'])
export type SettingSource = z.infer<typeof SettingSource>

/** Where a `settings.update` for this field writes: the global config file or a project override. */
export const SettingScope = z.enum(['global', 'project'])
export type SettingScope = z.infer<typeof SettingScope>

/**
 * One resolved setting as returned by `settings.get`: its effective `value`,
 * the `source` it resolved from, whether it is `editable` (env-locked fields are
 * not), whether changing it needs a server `restartRequired` (e.g. serverPort),
 * and the `scope` a write would target.
 */
export const SettingField = z.object({
  key: z.string(),
  value: z.unknown(),
  source: SettingSource,
  editable: z.boolean(),
  restartRequired: z.boolean(),
  scope: SettingScope,
})
export type SettingField = z.infer<typeof SettingField>

export const DiscoveredModel = z.object({
  id: z.string().min(1),
  runtime: AgentRuntime,
  displayName: z.string().optional(),
  description: z.string().optional(),
  retirement: z
    .object({
      at: z.string(),
      replacement: z.string(),
    })
    .optional(),
})
export type DiscoveredModel = z.infer<typeof DiscoveredModel>

export const DiscoverySource = z.object({
  status: z.enum(['never', 'ok', 'failed']),
  lastSuccessAt: z.number().optional(),
  lastAttemptAt: z.number().optional(),
  error: z.string().optional(),
  models: z.array(DiscoveredModel),
  newIds: z.array(z.string()),
  /**
   * Every id this source has offered in a successful run, including runs before
   * the latest. It is what tells a model the provider withdrew apart from one
   * the operator typed themselves, long after the model left `models`.
   */
  knownIds: z.array(z.string()).default([]),
})
export type DiscoverySource = z.infer<typeof DiscoverySource>

export const DiscoverySnapshot = z.object({
  sources: z.record(AgentRuntime, DiscoverySource),
})
export type DiscoverySnapshot = z.infer<typeof DiscoverySnapshot>

const emptyDiscoverySource = (): DiscoverySource => ({
  status: 'never',
  models: [],
  newIds: [],
  knownIds: [],
})

export const EMPTY_DISCOVERY_SNAPSHOT: DiscoverySnapshot = {
  sources: {
    'claude-code': emptyDiscoverySource(),
    codex: emptyDiscoverySource(),
  },
}

/** `settings.get` output: the resolved field set, plus the project it was scoped to (if any). */
export const SettingsView = z.object({
  projectId: z.string().optional(),
  fields: z.array(SettingField),
  discovery: DiscoverySnapshot,
})
export type SettingsView = z.infer<typeof SettingsView>

/**
 * `settings.update` input: set `projectId` to write a per-project override
 * (only for project-overridable fields), omit it to write the global default.
 * A `null` value clears a project override (falls back to the global).
 *
 * `ModelEntry[]` is the one non-scalar value: the `models` roster is written
 * whole (the settings UI sends the full list), because an entry's id, runtime,
 * and note only mean anything together.
 */
export const SettingsUpdateInput = z.object({
  projectId: z.string().optional(),
  key: z.string(),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(ModelEntry), z.null()]),
})
export type SettingsUpdateInput = z.infer<typeof SettingsUpdateInput>

/** `id` is an autoincrement integer — used as the polling cursor (`afterId`). */
export const EventRow = z.object({
  id: z.number(),
  projectId: z.string(),
  featureId: z.string().optional(),
  runId: z.string().optional(),
  ticketId: z.string().optional(),
  ts: z.number(),
  type: z.string(),
  message: z.string(),
  data: z.unknown().optional(),
})
export type EventRow = z.infer<typeof EventRow>

/** A message to the lead that could not reach its chat (once: a headless wake that died). */
export const LEAD_WAKE_FAILED = 'lead.wake_failed'

/**
 * `lead.wake_failed`'s data: the process's exit code (null when it never
 * spawned or the code is unknown) and the reason or the last lines of its
 * output, bounded — what the status line shows instead of claiming the agent
 * is working.
 */
export const LeadWakeFailedData = z.object({
  sessionId: z.string().optional(),
  exitCode: z.number().nullable(),
  tail: z.string(),
  messages: z.number(),
})
export type LeadWakeFailedData = z.infer<typeof LeadWakeFailedData>

export const DriveState = z.enum([
  'idle', 'starting', 'serving', 'bare-checkout', 'setup-failed', 'review-agent-driving', 'cut-off',
])
export type DriveState = z.infer<typeof DriveState>

/**
 * Which guard refused a drive `start`, as something a caller can branch on
 * instead of matching the prose of `deniedReason`.
 *
 * `slot_held` covers both flavours of the singleton drive slot being taken — a
 * feature drive (human's or another review's) and a preparation dry run —
 * because they are the same fact to whoever was refused: somebody holds the
 * machine-wide slot, and it frees itself when they are done.
 */
export type DriveDenialCode = 'dirty' | 'slot_held' | 'active_run'

/**
 * The refusal half of every drive result — the service's, the `review_drive`
 * tool's, and anything downstream of them. It lives here rather than in the
 * server because it is a wire type: it crosses the tool boundary to the review
 * agent, which reads `retriable` to decide whether to poll or give up.
 */
export interface DriveDenial {
  /** Why the action was refused, verbatim and human-facing. */
  deniedReason?: string
  /** Which guard refused a `start`. Absent on `stop` denials and on success. */
  deniedCode?: DriveDenialCode
  /**
   * Whether waiting could plausibly clear the denial — true for `slot_held`
   * alone, since nothing else frees itself. It is what tells a review agent to
   * poll `start` again rather than fall back to a repo-only review.
   */
  retriable?: boolean
  /** The uncommitted paths behind a `dirty` denial, so the refusal names them. */
  dirtyFiles?: string[]
}

/**
 * The denial half of a result, lifted out so a boundary can carry it whole
 * instead of re-listing the fields — which is how one of them goes missing.
 * Fields absent on the source stay absent on the copy.
 */
export function driveDenialOf(result: DriveDenial): DriveDenial {
  return {
    ...(result.deniedReason ? { deniedReason: result.deniedReason } : {}),
    ...(result.deniedCode ? { deniedCode: result.deniedCode } : {}),
    ...(result.retriable !== undefined ? { retriable: result.retriable } : {}),
    ...(result.dirtyFiles ? { dirtyFiles: result.dirtyFiles } : {}),
  }
}

/**
 * One scenario a drive can land on (drive-scenarios spec, "Discovery"). Read
 * from paths alone: `group` is the first subfolder under `.runcastle/scenarios/`
 * made readable, `name` the file stem made readable, and `own` marks a file the
 * feature's branch added or changed against its base.
 */
export const ScenarioEntry = z.object({
  /** Repo-relative posix path, e.g. `.runcastle/scenarios/checkout/expired-coupon.ts`. */
  file: z.string(),
  group: z.string().optional(),
  name: z.string(),
  own: z.boolean(),
  /** A same-path `.http` sibling exists, so the scenario is an API call too. */
  hasCall: z.boolean(),
  /**
   * Set when the feature's latest ready declaration handed this scenario to the
   * human (ready-hands-you-what-to-test decisions 2, 9): its place in the
   * lead's list (0 first) and its one line on what to check.
   */
  handed: z.object({ order: z.number(), check: z.string() }).optional(),
})
export type ScenarioEntry = z.infer<typeof ScenarioEntry>

/**
 * An API scenario's `.http` request with its placeholders filled and its
 * target resolved against the drive URL — what Try it shows and sends.
 * Headers keep their order and repeats. The URL may be empty: Try it's field is
 * editable, and an unsendable request answers as an error result, not a
 * validation failure.
 */
export const FilledHttpRequest = z.object({
  method: z.string().min(1),
  url: z.string(),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.string().optional(),
})
export type FilledHttpRequest = z.infer<typeof FilledHttpRequest>

/**
 * What sending a call over the live drive came back with: the response (body
 * capped, `truncated` when cut), or an error for a request that could not be
 * sent at all.
 */
export type DriveCallResult =
  | {
      ok: true
      status: number
      statusText: string
      durationMs: number
      headers: Array<[string, string]>
      body: string
      truncated: boolean
    }
  | { ok: false; error: string }

/**
 * Why a scenario run failed: a non-zero `exit`, exit 0 with no `ENTRY_URL`
 * line, the fixed timeout, or no scenario runner configured at all.
 */
export const ScenarioFailureReason = z.enum(['exit', 'no-entry-url', 'timeout', 'no-runner'])
export type ScenarioFailureReason = z.infer<typeof ScenarioFailureReason>

export const ScenarioFailure = z.object({
  reason: ScenarioFailureReason,
  exitCode: z.number().nullable().optional(),
  /** The last ~40 lines of the scenario's combined output. */
  outputTail: z.string(),
})
export type ScenarioFailure = z.infer<typeof ScenarioFailure>

/**
 * The scenario a live drive is in, as `driveInfo` reports it. `landingId` is
 * fresh per landing so the panel reloads even when the entry URL repeats.
 */
export const DriveScenario = z.object({
  file: z.string(),
  name: z.string(),
  status: z.enum(['running', 'landed', 'failed']),
  /** Live output tail while running. */
  output: z.string().optional(),
  entryUrl: z.string().optional(),
  landingId: z.string().optional(),
  failure: ScenarioFailure.optional(),
  /** The landed run's `TOKEN=` value, if it printed one. */
  token: z.string().optional(),
  /** The landed run's `RUNCASTLE_SCENARIO_RUN`. */
  run: z.string().optional(),
  /** The scenario's `.http` request, filled for this run. */
  call: FilledHttpRequest.optional(),
  /** Why the `.http` sibling could not be parsed; the landing still counts. */
  callError: z.string().optional(),
})
export type DriveScenario = z.infer<typeof DriveScenario>

export interface MergeConflictState {
  base: string
  files: string[]
  at: number
}

export function unresolvedMergeConflict(events: readonly Pick<EventRow, 'type' | 'ts' | 'data'>[]): MergeConflictState | null {
  let conflict: MergeConflictState | null = null
  for (const event of events) {
    if (event.type === 'merge.conflict') {
      const data = (event.data ?? {}) as { base?: unknown; files?: unknown }
      conflict = {
        base: typeof data.base === 'string' ? data.base : '',
        files: Array.isArray(data.files)
          ? data.files.filter((file): file is string => typeof file === 'string')
          : [],
        at: event.ts,
      }
    } else if (['burn.started', 'merge.resolved', 'feature.shipped'].includes(event.type)) {
      conflict = null
    }
  }
  return conflict
}

// --- interactive workers (docs/features/interactive-workers) -------------------

/**
 * What a worker was handed (decision 5): taste work the human iterates on
 * (`with-you`), self-contained work that runs in the background (`on-its-own`),
 * a worker the human started with "+" and no assignment (`unassigned`,
 * decision 7), or the end-of-feature review (`review`, burns-become-workers
 * decision 3), which writes no code and lands nothing; or one of a test
 * drive's two chats (drive-chats-become-workers decision 1): `fix-drive`,
 * which fixes the drive's setup, and `scenario`, which writes and fixes its
 * scenarios. Those run on the host, in the drive's checkout, and land nothing.
 */
export const WorkerKind = z.enum(['with-you', 'on-its-own', 'unassigned', 'review', 'fix-drive', 'scenario'])
export type WorkerKind = z.infer<typeof WorkerKind>

/** The worker kinds that build: they edit and commit code (workers-build-in-the-feature-s-folder). */
export const BUILD_WORKER_KINDS = ['with-you', 'on-its-own', 'unassigned'] as const satisfies readonly WorkerKind[]
export type BuildWorkerKind = (typeof BUILD_WORKER_KINDS)[number]

/** Whether `kind` is a building worker's. */
export function isBuildWorkerKind(kind: WorkerKind): kind is BuildWorkerKind {
  return (BUILD_WORKER_KINDS as readonly WorkerKind[]).includes(kind)
}

/**
 * Where a host worker builds (workers-build-in-the-feature-s-folder decisions 2, 3, 7):
 * in the feature's own folder, on the feature branch, or in its own folder on its own branch.
 */
export type WorkerPlacement = 'feature-folder' | 'own-folder'

/** A worker's placement, read off its row; null for a worker from the container era, or a drive's. */
export function workerPlacement(w: { folder: string | null; branch: string | null }): WorkerPlacement | null {
  if (!w.folder) return null
  return w.branch ? 'own-folder' : 'feature-folder'
}

/** The worker kinds docked beside a test drive (drive-chats-become-workers decision 1). */
export const DRIVE_WORKER_KINDS = ['fix-drive', 'scenario'] as const satisfies readonly WorkerKind[]
export type DriveWorkerKind = (typeof DRIVE_WORKER_KINDS)[number]

/** Whether `kind` is a drive worker's: on the host in the drive's checkout, started and spoken to only by the human. */
export function isDriveWorkerKind(kind: WorkerKind): kind is DriveWorkerKind {
  return (DRIVE_WORKER_KINDS as readonly WorkerKind[]).includes(kind)
}

/**
 * Where a Review worker runs (burns-become-workers decision 3): `drive` on the
 * host, in the human's checkout while the review drive holds the drive slot;
 * `gates` in its own folder on the committed feature branch.
 */
export const ReviewWorkerMode = z.enum(['drive', 'gates'])
export type ReviewWorkerMode = z.infer<typeof ReviewWorkerMode>

/** What a verify review is given (decision 4): the findings the lead fixed and the commits that fixed them, and nothing else. */
export const ReviewVerify = z.object({
  findingIds: z.array(z.string()),
  commits: z.array(z.string()),
})
export type ReviewVerify = z.infer<typeof ReviewVerify>

/**
 * Where a worker is (spec, "Statuses"): at a turn, in line for a slot, waiting
 * on the human, handed back to its lead, landed on the feature branch, dropped,
 * or failed; or stalled, its turn having ended twice with no handback, the
 * second time after runcastle nudged it (a-worker-never-shows-working-with-
 * nothing-running decisions 4, 5). Not the turn watch's `stalled` stop reason,
 * which kills one turn that shows no progress.
 */
export const WorkerStatus = z.enum(['working', 'queued', 'needs-you', 'handed-back', 'landed', 'dropped', 'failed', 'stalled'])
export type WorkerStatus = z.infer<typeof WorkerStatus>

/**
 * A worker still in play: waiting on the human (or failed or stalled, so
 * someone must act), or at work (or queued for a slot): the workers the
 * sidebar nests under every feature row (workers-nest-under-their-feature
 * decision 2).
 */
export const IN_PLAY_WORKER_STATUSES: readonly WorkerStatus[] = ['needs-you', 'failed', 'stalled', 'working', 'queued']

/**
 * A worker's status as it shows: its stored one, `idle` for one in play with no
 * turn running, or `usage-limit` for one the usage limit holds (it carries on
 * by itself when the limit resets). Not `heldBy`, a queued worker waiting for a slot.
 */
export type ShownWorkerStatus = WorkerStatus | 'idle' | 'usage-limit'

/**
 * A worker's status as every view shows it, the lead's and the orchestrator's
 * as well as the web's (needs-you-is-the-agent-s-call decision 6;
 * a-worker-never-shows-working-with-nothing-running decision 1): its own need,
 * else Working only while a turn of it runs, else Waiting for the usage limit
 * while the limit holds its chat, else Idle; a settled, queued, failed or
 * stalled worker its own word.
 */
export function shownWorkerStatus(w: {
  status: WorkerStatus
  need?: { why: string; busy?: boolean | undefined } | null
  turnRunning?: boolean
  limitUntil?: number | null
}): ShownWorkerStatus {
  // A need whose chat has a turn running reads Working until the turn ends (dots-go-when-you-ve-seen-them decisions 4, 12).
  if (w.need && !w.need.busy) return 'needs-you'
  if (w.status === 'working' || w.status === 'needs-you') {
    if (w.turnRunning) return 'working'
    return w.limitUntil !== null && w.limitUntil !== undefined ? 'usage-limit' : 'idle'
  }
  return w.status
}

/** What the lead did with a worker's latest handback (decision 4). */
export const WorkerOutcome = z.enum(['landed', 'sent-back', 'dropped'])
export type WorkerOutcome = z.infer<typeof WorkerOutcome>

/** Who started a worker: the lead from its plan or chat, or the human with "+". */
export const WorkerStartedBy = z.enum(['lead', 'human'])
export type WorkerStartedBy = z.infer<typeof WorkerStartedBy>

/**
 * One worker (the `workers` table): its id is its thread's session id. The
 * place fields (`folder`, `branch`, `previewPort`) are null until it is
 * placed; the handback fields hold the latest handback, and `outcome` what
 * the lead did with it.
 */
export const WorkerRow = z.object({
  id: z.string(),
  /** The feature that owns it; null for a project-owned worker (a project drive's Scenarios worker, drive-chats-become-workers decision 2). */
  featureId: z.string().nullable(),
  projectId: z.string(),
  label: z.string(),
  purpose: z.string(),
  kind: WorkerKind,
  goal: z.string().nullable(),
  doneWhen: z.string().nullable(),
  model: z.string(),
  /**
   * Whether `model` is the lead's pick of a noted model: then the worker runs
   * on it. Otherwise it follows its row of the model table (Building parts,
   * Reviewing, Test drives) each time it starts.
   */
  modelPicked: z.boolean().optional(),
  runtime: AgentRuntime,
  startedBy: WorkerStartedBy,
  status: WorkerStatus,
  /** What failed, in a few words, while `status` is `failed`. */
  failure: z.string().nullable(),
  /** The worker's own branch, cut from `featureBranch`; null for one in the feature's folder. */
  branch: z.string().nullable(),
  /**
   * Where a worker builds on the host (workers-build-in-the-feature-s-folder decisions 2, 3, 7):
   * the feature's own folder, or its own worktree on `branch`. Null for a worker from the
   * container era and the drive's workers.
   */
  folder: z.string().nullable(),
  featureBranch: z.string(),
  previewPort: z.number().int().nullable(),
  /** Whether the worker has started its dev server: "Open preview" shows only then. */
  devServer: z.boolean(),
  handbackSummary: z.string().nullable(),
  /** The worker branch's commits at its latest handback, `<short sha> <subject>`, oldest first. */
  handbackCommits: z.array(z.string()).nullable(),
  /** The files the worker branch changed at its latest handback. */
  handbackFiles: z.array(z.string()).nullable(),
  outcome: WorkerOutcome.nullable(),
  /** The lead's note when it sent the work back. */
  outcomeNote: z.string().nullable(),
  /** Tokens the worker spent, read from its kept conversation file when it was retired; null until counted. */
  tokens: z.number().int().nullable(),
  /** A Review worker's mode, fixed at its start; null for every other kind. */
  reviewMode: ReviewWorkerMode.nullable(),
  /** A verify review's findings and fix commits; null for a first review and every other kind. */
  reviewVerify: ReviewVerify.nullable(),
  /** The commit a Review worker reviewed (ready-hands-you-what-to-test decision 13); null when unknown and for every other kind. */
  reviewedCommit: z.string().nullable().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type WorkerRow = z.infer<typeof WorkerRow>

/**
 * The feature a worker belongs to, on a path only a feature's worker reaches
 * (its folder, its review, its lead). A project-owned worker has none: reaching
 * one here is a bug, so it throws rather than reading as another feature's.
 */
export function workerFeatureId(w: Pick<WorkerRow, 'id' | 'featureId'>): string {
  if (w.featureId === null) throw new Error(`worker ${w.id} belongs to the project, not a feature`)
  return w.featureId
}
