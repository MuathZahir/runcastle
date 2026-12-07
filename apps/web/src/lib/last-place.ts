import { insideProject, parsePath, projectIdOf, type AppLocation } from './routes'

/**
 * Where you last were inside each project (each-project-reopens-where-you-left-it),
 * so switching back to a project reopens it there rather than on its home.
 *
 * Kept in this browser's storage, per project: the address (path and query —
 * the query carries an epic's or orchestrator's chat), and the worker whose chat
 * was in front on that feature's page, which no address names. Two tabs share
 * it, the last write winning; nothing reaches the server (decision 4).
 */

const KEY = 'runcastle.lastPlace.v1'

/** A remembered place: its address, and the worker in front when the address is a feature's. */
export interface LastPlace {
  /** The path and query, as the address bar showed them. */
  address: string
  worker?: WorkerInFront
}

/** A worker whose chat was in front on its feature's page. */
export interface WorkerInFront {
  featureId: string
  /** The feature's slug, which ties the worker to the address that names its page. */
  featureSlug: string
  workerId: string
}

function keyFor(projectId: string): string {
  return `${KEY}:${projectId}`
}

function read(projectId: string): LastPlace | null {
  let raw: string | null
  try {
    raw = localStorage.getItem(keyFor(projectId))
  } catch {
    return null // storage may be unavailable (private mode) — non-fatal
  }
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const { address, worker } = parsed as Partial<LastPlace>
    if (typeof address !== 'string') return null
    const w = worker as Partial<WorkerInFront> | undefined
    return typeof w?.featureId === 'string' && typeof w.featureSlug === 'string' && typeof w.workerId === 'string'
      ? { address, worker: { featureId: w.featureId, featureSlug: w.featureSlug, workerId: w.workerId } }
      : { address }
  } catch {
    return null // hand-edited or half-written — as if nothing were remembered
  }
}

function write(projectId: string, place: LastPlace): void {
  try {
    localStorage.setItem(keyFor(projectId), JSON.stringify(place))
  } catch {
    // storage may be unavailable (private mode) — non-fatal
  }
}

/** The path part of an address, for parsing. */
function pathOf(address: string): string {
  const q = address.indexOf('?')
  return q === -1 ? address : address.slice(0, q)
}

/** Whether `location` is the page of the feature `worker` belongs to. */
function onWorkersPage(location: AppLocation | null, worker: WorkerInFront): boolean {
  return location?.kind === 'feature' && location.featureSlug === worker.featureSlug
}

/**
 * Note the address the app now shows. Only a place inside a project counts:
 * the portfolio home names none, and a bare project address is a passing state
 * before the shell picks a page. A worker remembered for a different page is
 * dropped — it was in front there, not here.
 */
export function rememberAddress(path: string, search: string): void {
  const location = parsePath(path)
  const projectId = location ? projectIdOf(location) : null
  if (!projectId || !insideProject(location, projectId)) return
  const worker = read(projectId)?.worker
  write(projectId, {
    address: `${path}${search}`,
    ...(worker && onWorkersPage(location, worker) ? { worker } : {}),
  })
}

/**
 * Note which worker's chat is in front on a feature's page, or that none is
 * (`workerId` null: the lead's chat). The page may note this before the address
 * moves onto it — a child's effects run first — so the worker is tied to its
 * feature's slug, not to the address showing, and is dropped once an address
 * for another page is noted.
 */
export function rememberWorkerInFront(
  projectId: string,
  feature: { id: string; slug: string },
  workerId: string | null,
): void {
  const was = read(projectId)
  if (workerId) {
    // With nothing noted yet the address follows in a moment; until then it names no place.
    write(projectId, { address: was?.address ?? '', worker: { featureId: feature.id, featureSlug: feature.slug, workerId } })
  } else if (was && was.worker?.featureId === feature.id) write(projectId, { address: was.address })
}

/** Where to reopen `projectId`, or null when nothing is remembered there. */
export function lastPlace(projectId: string): LastPlace | null {
  const place = read(projectId)
  if (!place) return null
  const location = parsePath(pathOf(place.address))
  // Only a place inside this very project: anything else is not ours to open.
  if (!insideProject(location, projectId)) return null
  return place.worker && !onWorkersPage(location, place.worker) ? { address: place.address } : place
}
