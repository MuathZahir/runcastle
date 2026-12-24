import { REVIEW_ARTIFACTS_KEY } from './reviews'

/**
 * Which queries a live signal moves (updates-fetch-only-what-changed decision
 * 2). Pure: the stream folds signals into a {@link ProjectChange} per project,
 * and {@link touches} reads a query's key against it, so one pass over the
 * cache refetches what changed and leaves the rest of the app alone.
 *
 * The rules lean wide wherever a miss would leave something stale: a type the
 * server did not send (an old server) touches everything in its scope, a
 * feature's `feature.*` event (status, dependencies, up-next, creation) is
 * project-wide because it can move other features' rows, and a query this file
 * cannot place by its input is refetched by every signal.
 */

/** Mirrors `StreamSignal` in packages/server/src/routes/stream.ts. */
export type LiveSignal =
  | { kind: 'event'; projectId: string; featureId?: string; eventId: number; types?: string[] }
  | { kind: 'transcript'; ticketId: string }
  | { kind: 'turn'; sessionId: string; projectId?: string; featureId?: string }
  | { kind: 'thread'; threadId: string }

/** The pseudo project the server files a machine-wide setting's event under. */
export const GLOBAL_PROJECT = 'global'

/** What changed in one project since its queries were last refetched. */
export interface ProjectChange {
  projectId: string
  /** Every feature and its project's data: a project-wide event, or a feature event that can move other rows. */
  whole: boolean
  /** The features whose own data changed. */
  features: Set<string>
  /** A project chat's turn started or ended, or one opened or closed: the overview says whether one is working. */
  chats: boolean
  /** The event types seen; null once any signal came without them, which counts as every type. */
  types: Set<string> | null
}

export function emptyChange(projectId: string): ProjectChange {
  return { projectId, whole: false, features: new Set(), chats: false, types: new Set() }
}

/** A feature's event that can move another feature's row or the list's shape. */
function movesOtherRows(types: readonly string[] | undefined): boolean {
  return !types || types.some((t) => t.startsWith('feature.'))
}

/**
 * Project-level events that touch no feature: a note jotted, a project chat
 * opening or closing. Any other project-level event (an epic, a rename, a
 * setting) is treated as touching every feature of the project.
 */
const PROJECT_ONLY_PREFIXES = ['project_note.', 'session.']

/**
 * Fold one signal into the change it belongs to. Returns false when the signal
 * names no project the browser can scope by (an unscoped turn, a machine-wide
 * setting): the caller refetches everything instead.
 */
export function foldSignal(pending: Map<string, ProjectChange>, signal: LiveSignal): boolean {
  if (signal.kind !== 'event' && signal.kind !== 'turn') return true
  const projectId = signal.projectId
  if (!projectId || projectId === GLOBAL_PROJECT) return false
  let change = pending.get(projectId)
  if (!change) {
    change = emptyChange(projectId)
    pending.set(projectId, change)
  }
  if (signal.kind === 'turn') {
    // A project chat's turn moves the project's own reads, which any change of
    // the project refetches; a lead's turn moves its feature's.
    if (signal.featureId) change.features.add(signal.featureId)
    else change.chats = true
    return true
  }
  const types = signal.types
  if (!types) change.types = null
  else if (change.types) for (const t of types) change.types.add(t)
  if (signal.featureId) {
    change.features.add(signal.featureId)
    if (movesOtherRows(types)) change.whole = true
  } else {
    if (types?.some((t) => t.startsWith('session.'))) change.chats = true
    if (!types || !types.every((t) => PROJECT_ONLY_PREFIXES.some((p) => t.startsWith(p)))) change.whole = true
  }
  return true
}

/** Merge `from` into `into` (two windows of the same project). */
export function mergeChange(into: ProjectChange, from: ProjectChange): void {
  into.whole ||= from.whole
  into.chats ||= from.chats
  for (const f of from.features) into.features.add(f)
  if (!from.types || !into.types) into.types = null
  else for (const t of from.types) into.types.add(t)
}

/**
 * Project reads that only a project-wide change, or an event of one of these
 * types, can move. A feature's ordinary work never touches them, and some are
 * slow (prep reads the disk, the landing branch asks git).
 */
const PROJECT_READS_BY_TYPE: Record<string, readonly string[]> = {
  'project.prep': ['finding.', 'drive.', 'testdrive.', 'projectdrive.', 'prep.', 'scenario.', 'settings.'],
  'project.newWorkBranch': ['settings.'],
  'project.projectSession': ['session.'],
  'project.conversations': ['session.'],
  'projectNotes.list': ['project_note.'],
  'projectNotes.openCount': ['project_note.'],
  'settings.get': ['settings.', 'scenario.'],
}

/** The feature list and overview, which {@link listWork} patches or refetches. */
const LIST_PATHS = new Set(['feature.list', 'feature.overview', 'feature.listRows'])

/**
 * Reads moved only by their own signals, never by an event: a thread's log
 * (the `thread` signal), the parts of it read by an index that never change
 * (one call's output, one `/` list), and the two machine-wide reads the stream refetches on
 * every signal by themselves, so one project's busy feed cannot cancel another's.
 */
const NOT_SCOPED = new Set(['thread.events', 'thread.callOutput', 'thread.commands', 'thread.working', 'events.needsYou'])

function hasType(types: ReadonlySet<string> | null, prefixes: readonly string[]): boolean {
  if (!types) return true
  for (const t of types) if (prefixes.some((p) => t.startsWith(p))) return true
  return false
}

/** A tRPC query key's procedure path and input, or null for any other key. */
function readKey(queryKey: readonly unknown[]): { path: string; input: Record<string, unknown> } | null {
  const head = queryKey[0]
  if (!Array.isArray(head) || head.length === 0) return null
  const meta = queryKey[1] as { input?: unknown } | undefined
  const input = meta && typeof meta.input === 'object' && meta.input !== null ? (meta.input as Record<string, unknown>) : {}
  return { path: head.map(String).join('.'), input }
}

/**
 * Does `change` move the query with this key? `projectOf` names a feature's
 * project when the cache knows it; a feature it cannot place is treated as
 * possibly this project's. The feature list and overview are never touched
 * here: the stream patches or refetches them itself ({@link listWork}).
 */
export function touches(
  queryKey: readonly unknown[],
  change: ProjectChange,
  projectOf: (featureId: string) => string | undefined,
): boolean {
  const featureMoved = (featureId: string): boolean =>
    change.features.has(featureId) || (change.whole && (projectOf(featureId) ?? change.projectId) === change.projectId)

  if (queryKey[0] === REVIEW_ARTIFACTS_KEY) {
    return typeof queryKey[1] === 'string' ? featureMoved(queryKey[1]) : true
  }
  const key = readKey(queryKey)
  if (!key) return false
  const { path, input } = key
  if (LIST_PATHS.has(path) || NOT_SCOPED.has(path)) return false
  if (path === 'project.list') return change.whole

  const projectId = typeof input.projectId === 'string' ? input.projectId : undefined
  // The scenarios a drive can land on are the project's, whichever feature asks.
  const featureId =
    path === 'feature.driveScenarios'
      ? undefined
      : typeof input.featureId === 'string'
        ? input.featureId
        : path === 'feature.get' && typeof input.id === 'string'
          ? input.id
          : undefined

  if (featureId) return featureMoved(featureId)
  if (projectId) {
    if (projectId !== change.projectId) return false
    const byType = PROJECT_READS_BY_TYPE[path]
    if (byType) return change.whole || hasType(change.types, byType)
    return true
  }
  // Machine-wide settings move only with a setting, which the server files
  // under the global pseudo project (and the stream refetches everything for).
  if (path === 'settings.get') return change.whole && hasType(change.types, ['settings.'])
  // A read this file cannot place: refetch it rather than risk it going stale.
  return true
}

/** What the stream does with one project's feature list and overview. */
export type ListWork =
  | { kind: 'none' }
  /** Refetch the overview alone: a project chat's work moved, no feature's. */
  | { kind: 'overview' }
  /** Refetch the whole list: its shape may have changed. */
  | { kind: 'refetch' }
  /** Swap in fresh rows for just these features; `overview` when a project chat's work moved too. */
  | { kind: 'rows'; ids: string[]; overview: boolean }

export function listWork(change: ProjectChange): ListWork {
  if (change.whole) return { kind: 'refetch' }
  if (change.features.size > 0) return { kind: 'rows', ids: [...change.features], overview: change.chats }
  if (change.chats) return { kind: 'overview' }
  return { kind: 'none' }
}

/** `rows` swapped into `list` by id; null when one of them is not in it (the list must be refetched). */
export function patchRows<T extends { id: string }>(list: readonly T[], rows: readonly T[]): T[] | null {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const seen = new Set<string>()
  const next = list.map((item) => {
    const row = byId.get(item.id)
    if (!row) return item
    seen.add(item.id)
    return row
  })
  return seen.size === byId.size ? next : null
}

/**
 * `rows` swapped into a project overview, which carries only the features in
 * flight: a row of any other feature leaves it as it is. Null when a row's move
 * in or out of flight means the overview must be refetched.
 */
export function patchOverview<T extends { id: string; status: string }, O extends { active: readonly T[] }>(
  overview: O,
  rows: readonly T[],
): O | null {
  const inFlight = new Set(overview.active.map((f) => f.id))
  if (rows.some((r) => (r.status === 'active') !== inFlight.has(r.id))) return null
  const mine = rows.filter((r) => inFlight.has(r.id))
  if (mine.length === 0) return overview
  const active = patchRows(overview.active, mine)
  return active && { ...overview, active }
}
