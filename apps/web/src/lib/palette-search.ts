import type { FeatureListItem } from './api'
import type { ThreadEntry } from './chat-thread'
import { backlogEpics, isParked, isRouting } from './feature-ui/epics'
import { shelfOf, shelvedAt, type EpicShelf } from './feature-ui/epic-shelf'

/**
 * What search (the command palette) finds among epics and features
 * (docs/features/search-finds-epics-and-works-on-the-phone). Pure matching and
 * ordering; `q` arrives trimmed and lower-cased.
 */

const SHELF_ORDER: Record<EpicShelf, number> = { open: 0, completed: 1, archived: 2 }

/**
 * The epics a query finds by name: open ones first, then completed, then
 * archived, the latest moved first in each. Before anything is typed, only the
 * open ones (decision 4). A New chat still being routed is no epic yet.
 */
export function findEpics(threads: readonly ThreadEntry[], features: readonly FeatureListItem[], q: string): ThreadEntry[] {
  return threads
    .filter((t) => t.role === 'project' && !t.hidden)
    .filter((t) => (q === '' ? shelfOf(t) === 'open' : t.title.toLowerCase().includes(q)))
    .filter((t) => shelfOf(t) !== 'open' || !isRouting(t, features))
    .sort((a, b) => SHELF_ORDER[shelfOf(a)] - SHELF_ORDER[shelfOf(b)] || (shelvedAt(b) ?? b.updatedAt) - (shelvedAt(a) ?? a.updatedAt))
}

/**
 * The epic a feature's row shows, and whose name finds it: the one it belongs
 * to, or for a parked feature the one the backlog files it under, which may be
 * only where it came from (a-backlog-you-can-see decision 1).
 */
export function searchEpics(
  threads: readonly ThreadEntry[],
  features: readonly FeatureListItem[],
): (f: FeatureListItem) => ThreadEntry | null {
  const epics = new Map(threads.filter((t) => t.role === 'project').map((t) => [t.id, t]))
  const filedUnder = backlogEpics(threads, features)
  return (f) => (isParked(f) ? filedUnder(f) : f.chatId ? (epics.get(f.chatId) ?? null) : null)
}

/**
 * The features a query finds: those whose own name matches, then those whose
 * epic's name does (decision 5), each in the list's own order.
 */
export function findFeatures(
  features: readonly FeatureListItem[],
  q: string,
  epicOf: (f: FeatureListItem) => ThreadEntry | null,
): FeatureListItem[] {
  if (q === '') return [...features]
  const own = features.filter((f) => f.slug.toLowerCase().includes(q) || f.title.toLowerCase().includes(q))
  const named = new Set(own.map((f) => f.id))
  return [...own, ...features.filter((f) => !named.has(f.id) && !!epicOf(f)?.title.toLowerCase().includes(q))]
}
