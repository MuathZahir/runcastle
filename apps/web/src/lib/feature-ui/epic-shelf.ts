import type { ThreadEntry } from '../chat-thread'
import { relTimeAgo } from '../format'

/**
 * Where an epic stands (an-epic-has-its-own-branch): open, completed (closed,
 * its work merged to main), or archived (hidden, kept). An old New chat that ended
 * at the upgrade to the one orchestrator (one-lasting-orchestrator-chat decision 7)
 * is kept with the archived. The All epics page's
 * three lists and search's words both read it from here.
 */
export type EpicShelf = 'open' | 'completed' | 'archived'

/** Which list an epic is on: archived outranks completed, which an archived epic may also be. */
export function shelfOf(t: ThreadEntry): EpicShelf {
  return t.archivedAt !== undefined || t.ended ? 'archived' : t.closedAt !== undefined ? 'completed' : 'open'
}

/** When an epic left the open list, for its row's words and its group. */
export function shelvedAt(t: ThreadEntry): number | undefined {
  return t.archivedAt ?? t.closedAt
}

/** "Open", "Completed 3d ago", "Archived 2w ago", "Ended 5d ago". */
export function epicShelfWords(t: ThreadEntry, now: number = Date.now()): string {
  const at = shelvedAt(t)
  if (at === undefined) return 'Open'
  if (t.ended) return `Ended ${relTimeAgo(at, now)}`
  return `${shelfOf(t) === 'archived' ? 'Archived' : 'Completed'} ${relTimeAgo(at, now)}`
}
