import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import type {
  AgentRuntime,
  MergeBranchPair,
  ModelEntry,
  Project,
  SessionKind,
  SessionPurpose,
  SessionRow,
} from '@runcastle/core'
import { DEFAULT_RUNTIME, IN_PLAY_WORKER_STATUSES, newId, usageLimitWords } from '@runcastle/core'
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { features, sessions, workers } from '../db/schema'
import { publishLive } from '../services/bus'
import { stopDocsWatch } from '../services/docs-watch'
import { emitForSession, emitProject } from '../services/events'
import { getProjectById, rowToSession } from '../services/repo'
import { refreshSessionTokens } from '../services/usage'
import { hasThreadLog } from '../threads/log'
import { envInt } from '../util/env-int'
import { runtimeAdapterFor } from './runtimes'

/**
 * Session-row persistence for the launcher + hook receiver + MCP server. There
 * is no A1 service for session mutation (sessions are entirely a B1 concern), so
 * these helpers own the `sessions` table via the drizzle query builder (never
 * raw SQL). They perform no event emission — callers (launcher.ts, hooks.ts)
 * emit the lifecycle events so the timeline messages stay meaningful.
 */

/**
 * Exactly one of `featureId` / `projectId` is set: feature sessions carry their
 * feature and derive the project through it; a project-scoped `project` session
 * carries the project directly because it has no feature to derive one from.
 */
export type CreateSessionInput = {
  kind: SessionKind
  worktreePath: string
  /** The errand this session was opened on, when `kind` cannot say it (see {@link SessionPurpose}). */
  purpose?: SessionPurpose
  /** The purpose's data — for `resolve-conflict`, the branch pair being merged. */
  purposeData?: MergeBranchPair
  /**
   * The `{ id, runtime }` pair this session launches on, resolved by
   * `resolveModelEntry`. Optional because a row can be created outside a launch
   * (fixtures, tests) and such a row resolved no model — see the db schema for
   * why a default is not stamped in its place.
   */
  model?: ModelEntry
  /** A `side` session's main-chat row at open time (see the db schema). */
  openedBeside?: string
  /** The project's one lasting orchestrator chat; refused by the database when it has one already. */
  orchestrator?: boolean
} & ({ featureId: string; projectId?: never } | { projectId: string; featureId?: never })

/** Insert a fresh session row in the `launching` state; returns it (with id). */
export function createSessionRow(ctx: AppCtx, input: CreateSessionInput): SessionRow {
  const row = ctx.db
    .insert(sessions)
    .values({
      id: newId('sess'),
      featureId: input.featureId ?? null,
      projectId: input.projectId ?? null,
      kind: input.kind,
      purpose: input.purpose ?? null,
      purposeData: input.purposeData ?? null,
      ccSessionId: null,
      transcriptPath: null,
      status: 'launching',
      worktreePath: input.worktreePath,
      model: input.model?.id ?? null,
      runtime: input.model?.runtime ?? null,
      // Nothing runs headless any more (ADR-0015); the column stays for old rows.
      headless: false,
      // Named lazily from the transcript once there is one (see
      // `services/conversations.ts`) — a row born a millisecond ago has
      // nothing to be called yet.
      title: null,
      createdAt: Date.now(),
      openedBeside: input.openedBeside ?? null,
      orchestrator: input.orchestrator ?? false,
    })
    .returning()
    .get()
  return rowToSession(row)
}

export function getSessionRow(ctx: AppCtx, id: string): SessionRow | null {
  const row = ctx.db.select().from(sessions).where(eq(sessions.id, id)).get()
  return row ? rowToSession(row) : null
}

/** The project's one lasting orchestrator chat, by its mark; null while nobody has opened it. */
export function orchestratorOf(ctx: AppCtx, projectId: string): SessionRow | null {
  const row = ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.projectId, projectId), eq(sessions.orchestrator, true)))
    .get()
  return row ? rowToSession(row) : null
}

/**
 * Every non-ended session row (`launching` | `live`) for a feature. This is the
 * one-live-HITL-session-per-feature guard's source of truth (E2E findings 5+8):
 * the launcher refuses to spawn while any of these exist, so the guard cannot lie
 * about an AFK run (runs never create session rows).
 */
export function activeSessionsForFeature(ctx: AppCtx, featureId: string): SessionRow[] {
  return ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.featureId, featureId), inArray(sessions.status, ['launching', 'live'])))
    .all()
    .map(rowToSession)
}

/**
 * Per-session TURN state (decisions §3): the agent has finished a turn and is
 * waiting on the human. Two hooks drive one bit — `UserPromptSubmit` means a
 * prompt went in and the agent is working on it, `Stop` means it has stopped —
 * and the triage lanes read the result through `feature.list`. Without it a
 * live session mid-thought and a live session that has been idle for an hour
 * are the same row, which is why every active ideation feature used to sit in
 * "Needs you" whether or not anyone was talking to it.
 *
 * Last hook wins, deliberately: the two interleave for the whole conversation,
 * and a prompt landing after a `Stop` is the human answering — the agent
 * working again. An unknown session id updates nothing rather than throwing;
 * these are called from the hook receiver, which must never break a session.
 */
export function markAgentWorking(ctx: AppCtx, id: string): void {
  setAwaitingInput(ctx, id, false)
}

/**
 * @see {@link markAgentWorking} — the other half of the turn. A finished turn
 * is also when the conversation's token count is brought up to date
 * (`honest-token-counts` decision 3): its transcript is complete for now, and
 * every kind of session passes here, the ones with no feature included.
 */
export function markAwaitingInput(ctx: AppCtx, id: string): void {
  setAwaitingInput(ctx, id, true)
  refreshSessionTokens(ctx, id, { mode: 'turn' })
}

/**
 * Write the bit, and push when it actually moved: the feature header's status
 * line ("Working" vs "Ready for you") reads it, and with no signal the browser
 * would only see a turn end on the 30s safety poll.
 */
function setAwaitingInput(ctx: AppCtx, id: string, awaitingInput: boolean): void {
  const changed = ctx.db
    .update(sessions)
    .set({ awaitingInput })
    .where(and(eq(sessions.id, id), ne(sessions.awaitingInput, awaitingInput)))
    .returning({ id: sessions.id })
    .all()
  if (changed.length > 0) publishTurn(ctx, id)
}

/**
 * Push a `turn` signal for a session, carrying its project and feature so the
 * browser refreshes only what that session belongs to. A session it cannot
 * find still pushes, unscoped: the browser then refreshes everything, which is
 * slower but never stale.
 */
export function publishTurn(ctx: AppCtx, sessionId: string): void {
  let scope: { projectId: string | null; featureId: string | null } | undefined
  try {
    // A feature's session carries only its feature id; the project comes from the feature.
    scope = ctx.db
      .select({ projectId: sql<string | null>`coalesce(${sessions.projectId}, ${features.projectId})`, featureId: sessions.featureId })
      .from(sessions)
      .leftJoin(features, eq(features.id, sessions.featureId))
      .where(eq(sessions.id, sessionId))
      .get()
  } catch {
    scope = undefined
  }
  publishLive({
    kind: 'turn',
    sessionId,
    ...(scope?.projectId ? { projectId: scope.projectId } : {}),
    ...(scope?.featureId ? { featureId: scope.featureId } : {}),
  })
}

export interface MarkLiveInput {
  ccSessionId?: string
  transcriptPath?: string
}

/**
 * Mark a session `live` and store the Claude Code session id + transcript path
 * reported by the SessionStart hook. Returns the updated row, or null when the
 * session id is unknown (the caller must not break the user's session).
 *
 * Nothing is delivered here: a fresh session was opened with its kickoff already
 * in the CLI's argv, and a resumed one is picking a conversation back up.
 */
export function markSessionLive(
  ctx: AppCtx,
  id: string,
  input: MarkLiveInput = {},
): SessionRow | null {
  const existing = getSessionRow(ctx, id)
  if (!existing) return null
  ctx.db
    .update(sessions)
    .set({
      status: 'live',
      ccSessionId: input.ccSessionId ?? existing.ccSessionId ?? null,
      transcriptPath: input.transcriptPath ?? existing.transcriptPath ?? null,
    })
    .where(eq(sessions.id, id))
    .run()
  return getSessionRow(ctx, id)
}

/**
 * The kickoff line for a session: an explicit override wins, else the per-kind
 * default of the runtime the session runs on — the skill invocation is spelled
 * differently per runtime, so the line comes from the adapter and never from a
 * table here. `runtime` is optional because a session row written before the
 * column existed has none; those all ran on {@link DEFAULT_RUNTIME}.
 */
export function kickoffLineFor(
  kind: SessionKind,
  override?: string,
  runtime: AgentRuntime = DEFAULT_RUNTIME,
): string {
  return override ?? runtimeAdapterFor(runtime).kickoffLine(kind)
}

/** What a launch is going to say to its thread, and what that implies. */
export interface KickoffPlan {
  /** The briefing to send; absent means the per-kind default line. */
  line?: string
  /**
   * The caller brought a briefing of its own (a merge-conflict hand-off), so
   * the launch speaks even when it reopens a conversation already under way.
   */
  explicit: boolean
}

/**
 * Decide a launch's kickoff (exported seam — see {@link KickoffPlan}): an
 * override passed by the caller is an explicit briefing, and no override means
 * the per-kind default. There is no lap to plan any more: the lead runs rounds
 * (`the-feature-lead-runs-rounds`), so nothing here briefs one.
 */
export function planKickoff(input: { kind: SessionKind; kickoffLine?: string }): KickoffPlan {
  const line = input.kickoffLine
  if (!line) return { explicit: false }
  return { line, explicit: true }
}

/** Mark a session `ended`; returns the updated row, or null if unknown. */
export function markSessionEnded(ctx: AppCtx, id: string): SessionRow | null {
  const existing = getSessionRow(ctx, id)
  if (!existing) return null
  // Stop the docs watcher: the terminal it was watching for is gone, and on
  // Windows a live watcher holds a lock on the directory, which would block the
  // worktree removal that follows a merge. Every end path funnels here — PTY
  // exit, the Stop hook, boot reconciliation — so this is the one place it must
  // happen.
  if (existing.featureId) stopDocsWatch(existing.featureId)
  // The ending is timestamped here and nowhere else, so "ended 2h ago" is a
  // recorded fact rather than the row's age wearing an end-time label. The end
  // paths can each fire on a row that is already ended (a SessionEnd hook
  // arriving after the host's stop, say), and re-stamping would walk the time
  // forward every time — so only a row that was running is stamped. A thread
  // keeps its row for life, so each of its process's stops is stamped anew.
  ctx.db
    .update(sessions)
    .set({ status: 'ended', ...(existing.status !== 'ended' || existing.endedAt === undefined ? { endedAt: Date.now() } : {}) })
    .where(eq(sessions.id, id))
    .run()
  // The last count of this run of the conversation (decision 3); a no-op when
  // the turn's end already counted everything the transcript holds.
  refreshSessionTokens(ctx, id, { mode: 'turn' })
  return getSessionRow(ctx, id)
}

/**
 * The thread of `kind` on a feature or a project that the launchers reopen,
 * whatever its process is doing (chat-as-web-components): a thread keeps one
 * row for life. It is the newest row holding a conversation (an agent-side id
 * or a log) — a terminal-era feature has rows newer than its conversation that
 * never went live — else the newest row. A project's closed epics are skipped
 * (close-and-delete-epics decision 1): nothing new is sent to one. So is its
 * orchestrator (one-lasting-orchestrator-chat decision 3): what looks for "the
 * newest chat" has news to deliver, and none reaches it.
 */
export function newestThread(
  ctx: AppCtx,
  scope: { featureId: string } | { projectId: string },
  kind: SessionKind,
): SessionRow | null {
  const rows =
    'featureId' in scope
      ? featureSessions(ctx, scope.featureId, [kind])
      : projectSessions(ctx, scope.projectId, kind).filter((row) => row.closedAt === undefined && !row.orchestrator)
  return rows.find((row) => row.ccSessionId || hasThreadLog(row.id)) ?? rows[0] ?? null
}

/**
 * Record the errand a thread was (re)opened on, which its brief and guards
 * read — or, with null, that its errand is over. Emits `session.purpose_set`:
 * the token count files what the conversation spends after this moment under
 * the new purpose (`honest-token-counts` decision 1).
 */
export function setThreadPurpose(
  ctx: AppCtx,
  id: string,
  purpose: SessionPurpose | null,
  purposeData: MergeBranchPair | null = null,
): void {
  const row = getSessionRow(ctx, id)
  if (!row) return
  ctx.db.update(sessions).set({ purpose, purposeData }).where(eq(sessions.id, id)).run()
  if ((row.purpose ?? null) === purpose) return
  emitForSession(ctx, row, {
    type: 'session.purpose_set',
    message: purpose ? `session errand: ${purpose}` : 'session errand over',
    data: { sessionId: id, purpose },
  })
}

/**
 * The open (launching or live) project-scoped session of this kind, if any —
 * what the UI needs to decide between "open a preparation conversation" and
 * "show the one already running".
 */
export function activeProjectSession(
  ctx: AppCtx,
  projectId: string,
  kind: SessionKind,
): SessionRow | null {
  const row = ctx.db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.projectId, projectId),
        eq(sessions.kind, kind),
        inArray(sessions.status, ['launching', 'live']),
        // A routed New chat kept out of the lists is no chat to bring forward (new-work-finds-its-own-home decision 6).
        eq(sessions.hidden, false),
        // Nor is a closed epic (close-and-delete-epics decision 1).
        isNull(sessions.closedAt),
      ),
    )
    .orderBy(desc(sql`rowid`))
    .limit(1)
    .get()
  return row ? rowToSession(row) : null
}

/**
 * Every project-scoped session of this kind, newest first — the rows behind
 * `project.conversations`, which groups them into conversations and decides
 * which are worth showing. Unlike {@link activeProjectSession} this filters on
 * nothing else: an ended conversation is still a conversation you can read back.
 * Ordered by the implicit sqlite `rowid`, which is insertion order and so agrees
 * with `createdAt` for every row that has one.
 */
export function projectSessions(
  ctx: AppCtx,
  projectId: string,
  kind: SessionKind,
): SessionRow[] {
  return ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.projectId, projectId), eq(sessions.kind, kind)))
    .orderBy(desc(sql`rowid`))
    .all()
    .map(rowToSession)
}

/** Every session row of a feature, of any kind and status. */
export function sessionIdsForFeature(ctx: AppCtx, featureId: string): string[] {
  return ctx.db.select({ id: sessions.id }).from(sessions).where(eq(sessions.featureId, featureId)).all().map((r) => r.id)
}

/**
 * The feature's sessions of the given kinds, newest first — the feature-side
 * twin of {@link projectSessions}, behind the feature's session switcher.
 */
export function featureSessions(
  ctx: AppCtx,
  featureId: string,
  kinds: SessionKind[],
): SessionRow[] {
  return ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.featureId, featureId), inArray(sessions.kind, kinds)))
    .orderBy(desc(sql`rowid`))
    .all()
    .map(rowToSession)
}

/** Cache a conversation's derived name on its row (see `services/conversations.ts`). */
export function setSessionTitle(ctx: AppCtx, id: string, title: string): void {
  ctx.db.update(sessions).set({ title }).where(eq(sessions.id, id)).run()
}

/** Point a thread's row at the model it next starts on (see `followSettings` in `threads/host.ts`). */
export function setSessionModel(ctx: AppCtx, id: string, model: string): void {
  ctx.db.update(sessions).set({ model }).where(eq(sessions.id, id)).run()
}

/**
 * Forget a cached name, putting the row back to deriving one on every read.
 * The list clears the titles it can tell were derived by an older, worse
 * derivation (see `junkTitle` in `services/conversations.ts`).
 */
export function clearSessionTitle(ctx: AppCtx, id: string): void {
  ctx.db.update(sessions).set({ title: null }).where(eq(sessions.id, id)).run()
}


// --- re-entry cap -----------------------------------------------------------

/**
 * How large a restored transcript may get before a relaunch stops resuming it
 * and starts FRESH instead, in bytes and in re-entries.
 *
 * Runcastle compacts feature leads' and orchestrator chats (lead-chats-stay-small:
 * with an auto-compact window, and at a milestone when its agent asks,
 * see `runtimes/types.ts`) and workers (the same window only,
 * workers-compact-like-leads); nothing compacts, prunes or summarises any other
 * session, so for them `--resume` is monotonic: every re-entry restores
 * everything the last one had plus whatever it added. Measured on real
 * transcripts, a `prepare` conversation resumed across four session rows
 * reached 1.42 MB / 464 turns / ~91k tokens; an ordinary revisit resumes into
 * ~35k. At eight to ten re-entries that approaches the window, at which point
 * Claude Code's own auto-compact fires and drops whatever decision prose the
 * revisit came back for that was never written to disk.
 *
 * Starting fresh is not a loss, and the revisit prompt already says why: "The
 * docs are the artifact — later phases read them, never the transcripts." This
 * makes it the fallback for every kind.
 *
 * Both are overridable per-install by env var, and either set to `0` disables
 * that half of the check.
 */
export const RESUME_MAX_TRANSCRIPT_BYTES = envInt('RUNCASTLE_RESUME_MAX_BYTES', 1_000_000)
export const RESUME_MAX_REENTRIES = envInt('RUNCASTLE_RESUME_MAX_REENTRIES', 8)

/** Why a relaunch declined to resume; `null` means resuming is fine. */
export interface ResumeCapVerdict {
  reason: 'transcript-size' | 'reentry-count'
  /** Human-readable, used verbatim in the timeline event. */
  detail: string
  bytes?: number
  reentries: number
}

/**
 * Should this relaunch skip `--resume` and start fresh? Pure over the two
 * measurements so it is testable without a transcript on disk; the caller does
 * the `statSync` (see {@link transcriptBytes}).
 */
export function resumeCapExceeded(input: {
  bytes?: number
  reentries: number
}): ResumeCapVerdict | null {
  const { bytes, reentries } = input
  if (
    RESUME_MAX_TRANSCRIPT_BYTES > 0 &&
    bytes !== undefined &&
    bytes > RESUME_MAX_TRANSCRIPT_BYTES
  ) {
    return {
      reason: 'transcript-size',
      detail: `the previous conversation's transcript is ${Math.round(bytes / 1024)} KB, over the ${Math.round(
        RESUME_MAX_TRANSCRIPT_BYTES / 1024,
      )} KB re-entry cap`,
      bytes,
      reentries,
    }
  }
  if (RESUME_MAX_REENTRIES > 0 && reentries >= RESUME_MAX_REENTRIES) {
    return {
      reason: 'reentry-count',
      detail: `this conversation has already been re-entered ${reentries}× (cap ${RESUME_MAX_REENTRIES})`,
      reentries,
    }
  }
  return null
}

/**
 * Why `prior`'s conversation can no longer be resumed from `worktreePath`, or
 * undefined when it still can (`the-feature-lead-runs-rounds` decision 28).
 * Resuming a conversation whose transcript is gone exits at once — Claude Code
 * cleans up old transcripts, and looks a conversation up under the launch
 * directory, so one recorded in another worktree is as good as gone. A row
 * that recorded no transcript path cannot be judged and is resumed, the way
 * {@link transcriptBytes} fails open.
 */
export function resumeGoneReason(prior: SessionRow, worktreePath: string): string | undefined {
  if (prior.transcriptPath && !existsSync(prior.transcriptPath)) return 'its transcript is no longer on disk'
  if (
    (prior.runtime ?? DEFAULT_RUNTIME) === 'claude-code' &&
    prior.worktreePath &&
    samePathKey(prior.worktreePath) !== samePathKey(worktreePath)
  ) {
    return 'it was recorded in another worktree'
  }
  return undefined
}

/** A path as a comparable key: resolved, and case-folded where the filesystem ignores case (Windows). */
function samePathKey(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Size of a session's transcript on disk, or undefined when there isn't one. */
export function transcriptBytes(session: SessionRow | null): number | undefined {
  if (!session?.transcriptPath) return undefined
  try {
    return statSync(session.transcriptPath).size
  } catch {
    // A transcript we cannot stat is one we cannot judge — fail OPEN and resume,
    // for the guard's usual reason: this must never be able to wedge a launch.
    return undefined
  }
}

/**
 * How many times this conversation has already been picked back up: the count of
 * ENDED rows carrying a Claude Code id in the same scope, which is one row per
 * terminal that ever went live on it. An approximation on purpose — the exact
 * resume chain is not recorded anywhere — but it is the number that grows every
 * time a human clicks Resume, which is precisely the thing being capped.
 */
export function reentryCount(
  ctx: AppCtx,
  scope: { featureId?: string; projectId?: string; kind?: SessionKind },
): number {
  const where = [
    eq(sessions.status, 'ended'),
    isNotNull(sessions.ccSessionId),
    ...(scope.featureId ? [eq(sessions.featureId, scope.featureId)] : []),
    ...(scope.projectId ? [eq(sessions.projectId, scope.projectId)] : []),
    ...(scope.kind ? [eq(sessions.kind, scope.kind)] : []),
  ]
  const row = ctx.db
    .select({ n: sql<number>`count(*)` })
    .from(sessions)
    .where(and(...where))
    .get()
  return row?.n ?? 0
}

/**
 * The most recently created live session across all features — the MCP
 * session-identity fallback when the `X-Runcastle-Session` header is absent.
 *
 * M1 LIMITATION: there is at most one live ideation session at a time, so
 * "singleton live session" is acceptable. Ordered by the implicit sqlite
 * `rowid` (insertion order) since `sessions` carries no timestamp column.
 */
export function mostRecentLiveSession(ctx: AppCtx): SessionRow | null {
  const row = ctx.db
    .select()
    .from(sessions)
    .where(eq(sessions.status, 'live'))
    .orderBy(desc(sql`rowid`))
    .limit(1)
    .get()
  return row ? rowToSession(row) : null
}

// ---- usage holds (a-usage-limit-never-strands-work decision 5) ----
// A chat the usage limit holds keeps its wake on its row, so a restart arms it
// again. Setting, moving or clearing a hold emits an event: the thread list,
// the feature list and the worker list carry the hold (`limitUntil`), and the
// screen says "Waiting for the usage limit" from it. Nothing changed, nothing emitted.

/** The event a hold being set or moved leaves on the timeline. */
export const SESSION_LIMIT_HELD = 'session.limit_held'
/** The event a hold being cleared leaves on the timeline. */
export const SESSION_LIMIT_CLEARED = 'session.limit_cleared'

/** When a chat the usage limit holds wakes, and whether it was told the limit still stands; undefined when nothing holds it. */
export function getLimitHold(ctx: AppCtx, id: string): { at: number; told: boolean } | undefined {
  const row = ctx.db.select({ at: sessions.limitWakeAt, told: sessions.limitWakeTold }).from(sessions).where(eq(sessions.id, id)).get()
  return row && row.at !== null ? { at: row.at, told: row.told } : undefined
}

/** Hold a chat for the usage limit until `wakeAt`; emits {@link SESSION_LIMIT_HELD} unless it was already held until then. */
export function setLimitHold(ctx: AppCtx, id: string, wakeAt: number, told: boolean): void {
  const had = getLimitHold(ctx, id)
  const row = ctx.db.update(sessions).set({ limitWakeAt: wakeAt, limitWakeTold: told }).where(eq(sessions.id, id)).returning().get()
  if (!row || had?.at === wakeAt) return
  emitForSession(ctx, rowToSession(row), {
    type: SESSION_LIMIT_HELD,
    message: usageLimitWords(wakeAt).toLowerCase(),
    data: { sessionId: id, until: wakeAt },
  })
}

/** The chat is no longer held for the usage limit; emits {@link SESSION_LIMIT_CLEARED} when a hold stood. */
export function clearLimitHold(ctx: AppCtx, id: string): void {
  const row = ctx.db
    .update(sessions)
    .set({ limitWakeAt: null, limitWakeTold: false })
    .where(and(eq(sessions.id, id), isNotNull(sessions.limitWakeAt)))
    .returning()
    .get()
  if (!row) return
  emitForSession(ctx, rowToSession(row), {
    type: SESSION_LIMIT_CLEARED,
    message: 'no longer waiting for the usage limit',
    data: { sessionId: id },
  })
}

/**
 * When each feature's hold for the usage limit lifts: the earliest wake among
 * its lead chats and its workers still in play, by feature id; a feature
 * nothing holds is absent. The sidebar, the header and the quiet watcher read
 * this one answer.
 */
export function limitHoldsByFeature(ctx: AppCtx, featureIds: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  if (!featureIds.length) return out
  const rows = ctx.db
    .select({ featureId: sessions.featureId, kind: sessions.kind, at: sessions.limitWakeAt, worker: workers.status })
    .from(sessions)
    .leftJoin(workers, eq(workers.id, sessions.id))
    .where(and(isNotNull(sessions.limitWakeAt), inArray(sessions.featureId, [...featureIds])))
    .all()
  for (const { featureId, kind, at, worker } of rows) {
    if (!featureId || at === null) continue
    const counts = kind === 'chat' || (kind === 'worker' && worker !== null && IN_PLAY_WORKER_STATUSES.includes(worker))
    if (!counts) continue
    const was = out.get(featureId)
    if (was === undefined || at < was) out.set(featureId, at)
  }
  return out
}

/** Every chat the usage limit holds, with when it wakes. */
export function listLimitHolds(ctx: AppCtx): { id: string; at: number }[] {
  return ctx.db
    .select({ id: sessions.id, at: sessions.limitWakeAt })
    .from(sessions)
    .where(isNotNull(sessions.limitWakeAt))
    .all()
    .flatMap(({ id, at }) => (at === null ? [] : [{ id, at }]))
}
