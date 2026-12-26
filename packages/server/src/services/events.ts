import { AsyncLocalStorage } from 'node:async_hooks'
import type { SessionRow } from '@runcastle/core'
import { AUTOSTART_FAILED, AUTOSTART_SKIPPED, EventRow, FEATURE_NEEDS_YOU, FEATURE_STARTING, START_FAILED, UPNEXT_CHANGED } from '@runcastle/core'
import { and, asc, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { events, features } from '../db/schema'
import { NotFoundError } from '../errors'
import { publishLive } from './bus'

/**
 * The timeline. Every mutating service function emits an event here — the UI
 * polls `events.list` at 1.5s, so events are the app's live feed (SPEC §12).
 * `events.id` is an autoincrement integer that doubles as the polling cursor.
 *
 * Every event carries its project id (issue #44). Feature-scoped events derive
 * that id from the feature; project-level events (open/close/rename) carry it
 * directly and leave `featureId` null. Listing by project returns both, so a
 * project stream shows everything happening in it — including the project-level
 * events that were invisible to any per-feature view.
 */

export interface EmitInput {
  type: string
  message: string
  runId?: string
  ticketId?: string
  data?: unknown
}

type EventSelect = typeof events.$inferSelect

function rowToEvent(row: EventSelect): EventRow {
  return EventRow.parse({
    id: row.id,
    projectId: row.projectId,
    featureId: row.featureId ?? undefined,
    runId: row.runId ?? undefined,
    ticketId: row.ticketId ?? undefined,
    ts: row.ts,
    type: row.type,
    message: row.message,
    data: row.data ?? undefined,
  })
}

/** The project a feature belongs to — the required project id for its events. */
function projectIdForFeature(ctx: AppCtx, featureId: string): string {
  const row = ctx.db
    .select({ projectId: features.projectId })
    .from(features)
    .where(eq(features.id, featureId))
    .get()
  if (!row) throw new NotFoundError(`feature ${featureId} not found`)
  return row.projectId
}

/** Append a feature-scoped timeline event; project id is derived from the feature. */
export function emit(ctx: AppCtx, featureId: string, e: EmitInput): EventRow {
  return insertEvent(ctx, projectIdForFeature(ctx, featureId), featureId, e)
}

/** Append a project-level timeline event (open/close/rename); no feature. */
export function emitProject(ctx: AppCtx, projectId: string, e: EmitInput): EventRow {
  return insertEvent(ctx, projectId, null, e)
}

/**
 * Which timeline something's events land on. A test drive has a feature; the
 * preparation dry-run drive replays the same machinery with no feature at all,
 * so the machinery takes the scope rather than a feature id.
 */
export type EmitScope = { featureId: string } | { projectId: string }

/** Append an event at whichever scope its producer is running under. */
export function emitScoped(ctx: AppCtx, scope: EmitScope, e: EmitInput): EventRow {
  return 'featureId' in scope ? emit(ctx, scope.featureId, e) : emitProject(ctx, scope.projectId, e)
}

/**
 * Emit for a session at whichever scope that session has: feature-scoped for
 * every ordinary kind, project-scoped for `prepare` (which has no feature).
 *
 * This exists so the six lifecycle emitters — boot reconciliation, PTY
 * teardown, the launcher's own events — do not each grow their own branch on a
 * column that is now nullable. They are also the paths where getting it wrong
 * is worst: several run during boot or teardown, where a throw is not a failed
 * request but a server that will not start or a session that cannot be closed.
 *
 * A session with neither scope cannot be produced by any code path here, so it
 * means a corrupt row. Emitting is never the caller's actual goal — it is the
 * bookkeeping alongside it — so this drops the event and returns null rather
 * than taking down a boot sweep over a timeline entry.
 */
export function emitForSession(ctx: AppCtx, session: SessionRow, e: EmitInput): EventRow | null {
  if (session.featureId) return emit(ctx, session.featureId, e)
  if (session.projectId) return emitProject(ctx, session.projectId, e)
  return null
}

/**
 * Who caused the events emitted inside a call. Only the orchestrator is named:
 * its tool calls run inside {@link runAsActor}, so the notifier can tell an act
 * the orchestrator took itself (and was answered in that call's result) from
 * one the human took on its feature. Everything else is unstamped.
 */
export type EventActor = 'orchestrator'

const actorContext = new AsyncLocalStorage<EventActor>()

/** Run `fn` with every event it emits — synchronously or awaited — stamped `data.actor`. */
export function runAsActor<T>(actor: EventActor, fn: () => T): T {
  return actorContext.run(actor, fn)
}

/** `data` with the current actor stamped on, when there is one and `data` can carry it. */
function stampActor(data: unknown): unknown {
  const actor = actorContext.getStore()
  if (!actor) return data
  if (data === undefined || data === null) return { actor }
  if (typeof data === 'object' && !Array.isArray(data)) return { ...data, actor }
  return data
}

function insertEvent(
  ctx: AppCtx,
  projectId: string,
  featureId: string | null,
  e: EmitInput,
): EventRow {
  const row = ctx.db
    .insert(events)
    .values({
      projectId,
      featureId,
      runId: e.runId ?? null,
      ticketId: e.ticketId ?? null,
      ts: Date.now(),
      type: e.type,
      message: e.message,
      data: stampActor(e.data) ?? null,
    })
    .returning()
    .get()
  const event = rowToEvent(row)
  // Push the change to connected browsers (services/bus.ts). Every mutating
  // service function lands here, so this one call makes the whole app live —
  // polling stays only as the fallback for a dropped stream.
  publishLive({
    kind: 'event',
    projectId: event.projectId,
    featureId: event.featureId,
    eventId: event.id,
    type: event.type,
  })
  return event
}

/** One event by id — what a live-bus signal names — or null when there is none. */
export function getEventRow(ctx: AppCtx, id: number): EventRow | null {
  const row = ctx.db.select().from(events).where(eq(events.id, id)).get()
  return row ? rowToEvent(row) : null
}

/** Events for a feature with `id > afterId`, oldest first (the poll cursor). */
export function listAfter(ctx: AppCtx, featureId: string, afterId = 0): EventRow[] {
  const rows = ctx.db
    .select()
    .from(events)
    .where(and(eq(events.featureId, featureId), gt(events.id, afterId)))
    .orderBy(asc(events.id))
    .all()
  return rows.map(rowToEvent)
}

/**
 * When a feature's most recent event of `type` landed, if it ever did.
 *
 * The timeline is where a fact like "this shipped" is recorded — the feature row
 * carries `status: shipped` but not when it happened — so the work record reads
 * its ship date from here (`feature.shipped`, emitted by the merge). Absent is a
 * normal answer: an unmerged feature simply has no such event.
 */
export function latestEventTs(ctx: AppCtx, featureId: string, type: string): number | undefined {
  const row = ctx.db
    .select({ ts: events.ts })
    .from(events)
    .where(and(eq(events.featureId, featureId), eq(events.type, type)))
    .orderBy(desc(events.ts))
    .limit(1)
    .get()
  return row?.ts
}

/** A project's newest event of any of `types` (feature-scoped or not), or null. */
export function newestProjectEvent(
  ctx: AppCtx,
  projectId: string,
  types: readonly string[],
): EventRow | null {
  const row = ctx.db
    .select()
    .from(events)
    .where(and(eq(events.projectId, projectId), inArray(events.type, [...types])))
    .orderBy(desc(events.id))
    .limit(1)
    .get()
  return row ? rowToEvent(row) : null
}

/**
 * When each feature in a project last did anything, keyed by feature id: the
 * `ts` of its newest event (ids grow with time, so the newest id is the newest
 * stamp).
 *
 * One query for the whole project, each feature answered by its own seek on the
 * `(feature_id, id)` index. Grouping every event of the project instead read
 * the whole of a busy project's timeline (98k rows, ~90ms) on every list.
 * Features with no events are absent from the map — the caller decides what
 * "never" means for it (the list falls back to `createdAt`, so a brand-new
 * feature reads as its own age).
 */
export function latestTsByFeature(ctx: AppCtx, projectId: string): Map<string, number> {
  const rows = ctx.db
    .select({
      featureId: features.id,
      // Spelled out by hand: drizzle drops table names in a one-table select, which
      // would turn the correlation into `feature_id = id` on the events table alone.
      ts: sql<number | null>`(SELECT e.ts FROM events e WHERE e.feature_id = "features"."id" ORDER BY e.id DESC LIMIT 1)`,
    })
    .from(features)
    .where(eq(features.projectId, projectId))
    .all()

  const out = new Map<string, number>()
  for (const row of rows) {
    if (row.ts !== null) out.set(row.featureId, row.ts)
  }
  return out
}

/**
 * These features' events of the given types, by a seek on the `(feature_id, id)`
 * index: the unary `+` keeps SQLite off the type and project indexes, which read
 * a busy project's whole timeline for a handful of drafts.
 */
function ofFeatures(featureIds: readonly string[], types: readonly string[]): SQL | undefined {
  return and(inArray(events.featureId, [...featureIds]), inArray(sql`+${events.type}`, [...types]))
}

/**
 * Why each of these up-next drafts did not start by itself, keyed by feature
 * id: the message of its newest autostart skipped/failed event that came after
 * its newest up-next change. One query for them all (the list is polled);
 * features without a problem are absent.
 */
export function upNextProblems(ctx: AppCtx, featureIds: readonly string[]): Map<string, string> {
  if (featureIds.length === 0) return new Map()
  const rows = ctx.db
    .select({ featureId: events.featureId, type: events.type, message: events.message })
    .from(events)
    .where(ofFeatures(featureIds, [UPNEXT_CHANGED, AUTOSTART_SKIPPED, AUTOSTART_FAILED]))
    .orderBy(asc(events.id))
    .all()

  const out = new Map<string, string>()
  for (const row of rows) {
    if (row.featureId === null) continue
    if (row.type === UPNEXT_CHANGED) out.delete(row.featureId)
    else out.set(row.featureId, row.message)
  }
  return out
}

/** Why a start that a stopped runcastle cut off did not finish. */
export const START_CUT_OFF = 'runcastle stopped before it was ready'

/**
 * Why each feature's last start after a routing card failed, keyed by feature
 * id (features-start-faster decision 2): the reason of its newest failed start,
 * or that the start was cut off, unless it has started, or its agent launched,
 * since. A start still running reads as cut off here; the caller knows better
 * (`busyOf`). One query for all of `featureIds`.
 */
export function startFailures(ctx: AppCtx, featureIds: readonly string[]): Map<string, string> {
  if (featureIds.length === 0) return new Map()
  const rows = ctx.db
    .select({ featureId: events.featureId, type: events.type, data: events.data })
    .from(events)
    .where(ofFeatures(featureIds, [FEATURE_STARTING, START_FAILED, 'feature.started', 'session.launching']))
    .orderBy(asc(events.id))
    .all()

  const out = new Map<string, string>()
  for (const { featureId, type, data } of rows) {
    if (featureId === null) continue
    if (type === FEATURE_STARTING) out.set(featureId, START_CUT_OFF)
    else if (type === START_FAILED) out.set(featureId, String((data as { error?: unknown } | null)?.error ?? 'the start failed'))
    else out.delete(featureId)
  }
  return out
}

/**
 * Events for a project with `id > afterId`, oldest first — feature-scoped events
 * AND project-level ones (open/close/rename). Same cursor semantics as
 * `listAfter`, so a project stream polls identically (issue #44).
 */
export function listByProject(ctx: AppCtx, projectId: string, afterId = 0): EventRow[] {
  const rows = ctx.db
    .select()
    .from(events)
    .where(and(eq(events.projectId, projectId), gt(events.id, afterId)))
    .orderBy(asc(events.id))
    .all()
  return rows.map(rowToEvent)
}

/**
 * A `feature.needs_you` event with what a ping needs to name and open its
 * feature; `feature` is null for an orchestrator chat's own need, which the
 * event's `projectId` and `data.threadId` open.
 */
export interface NeedsYouEvent {
  event: EventRow
  feature: { id: string; projectId: string; slug: string; title: string } | null
}

/**
 * Every project's `feature.needs_you` events with `id > afterId`, oldest first —
 * what the desktop pings poll (you-always-know-what-s-waiting decision 11:
 * pings cover every project, not only the open one). With no `afterId` the
 * caller only wants to know where the stream stands, never to ping on it, so
 * that first read is the newest event alone rather than the whole history.
 */
export function needsYouAfter(ctx: AppCtx, afterId?: number): NeedsYouEvent[] {
  const query = ctx.db
    .select({ event: events, feature: { id: features.id, projectId: features.projectId, slug: features.slug, title: features.title } })
    .from(events)
    .leftJoin(features, eq(features.id, events.featureId))
  const rows =
    afterId === undefined
      ? query.where(eq(events.type, FEATURE_NEEDS_YOU)).orderBy(desc(events.id)).limit(1).all()
      : query.where(and(eq(events.type, FEATURE_NEEDS_YOU), gt(events.id, afterId))).orderBy(asc(events.id)).all()
  return rows.map((row) => ({ event: rowToEvent(row.event), feature: row.feature }))
}
