import { useEffect, useSyncExternalStore } from 'react'
import type { EpicMergeRefusal } from '../components/EpicMainBar'

/**
 * Why an epic's last Merge to main or Complete was refused
 * (an-epic-has-its-own-branch decisions 3, 8), by epic, until dismissed or
 * tried again. One store for every surface that asks: the epic's bar draws the
 * card under its Merge to main, and a Complete from the sidebar or the All
 * epics page lands there too while that epic's bar is on screen.
 */

const refusals = new Map<string, EpicMergeRefusal>()
/** How many bars show each epic's refusal right now. */
const shown = new Map<string, number>()
const listeners = new Set<() => void>()

function changed(): void {
  for (const l of listeners) l()
}

/** The server's refusal (`thread.mergeToMain`, `thread.complete`) as the card reads it. */
export function refusalOf(res: { kind: 'dirty' | 'conflict'; files: readonly string[]; message: string }): EpicMergeRefusal {
  return { kind: res.kind, files: res.files, message: res.message }
}

/** Put (or with `null`, take away) the epic's refusal. */
export function setEpicRefusal(threadId: string, refusal: EpicMergeRefusal | null): void {
  if (refusal) refusals.set(threadId, refusal)
  else if (!refusals.delete(threadId)) return
  changed()
}

/** Whether an epic's bar is on screen to show its refusal: if not, a toast says it. */
export function epicRefusalShown(threadId: string): boolean {
  return (shown.get(threadId) ?? 0) > 0
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/**
 * The epic's refusal, for the bar that shows it. Mounted, the bar counts as
 * showing it, so a refused Complete says why there rather than in a toast.
 */
export function useEpicRefusal(threadId: string | null): EpicMergeRefusal | null {
  useEffect(() => {
    if (!threadId) return
    shown.set(threadId, (shown.get(threadId) ?? 0) + 1)
    return () => {
      const n = (shown.get(threadId) ?? 1) - 1
      if (n > 0) shown.set(threadId, n)
      else shown.delete(threadId)
    }
  }, [threadId])
  return useSyncExternalStore(subscribe, () => (threadId ? (refusals.get(threadId) ?? null) : null))
}
