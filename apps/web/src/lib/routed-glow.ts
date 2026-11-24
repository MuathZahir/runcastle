import { useCallback, useSyncExternalStore } from 'react'
import type { RouteResult } from '@runcastle/core'

/**
 * The places routed work just went to, which glow twice in the sidebar
 * (new-work-finds-its-own-home decision 13): an epic's card (its chat id) or a
 * quick feature's row (its feature id). The chat that accepted the card and the
 * sidebar beside it share nothing else, so the ids wait here, for long enough
 * that a new epic or quick feature the list has not caught up with still glows
 * when its row arrives.
 */

/** How long a place stays marked: the two glows, with room for a slow list. */
export const GLOW_MS = 6000

const NONE: ReadonlySet<string> = new Set()
const marked = new Map<string, ReadonlySet<string>>()
const listeners = new Set<() => void>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function changed(): void {
  for (const l of [...listeners]) l()
}

/** The ids a routing's places go by: each chat and quick feature that received work. */
export function routedPlaces(result: Pick<RouteResult, 'routed'>): string[] {
  const ids = result.routed.flatMap((r) => (r.featureId ? [r.featureId] : r.chatId ? [r.chatId] : []))
  return [...new Set(ids)]
}

/** Mark the places a routing went to, in `projectId`'s sidebar. */
export function glowRouted(projectId: string, ids: readonly string[]): void {
  if (ids.length === 0) return
  clearTimeout(timers.get(projectId))
  marked.set(projectId, new Set(ids))
  timers.set(
    projectId,
    setTimeout(() => {
      marked.delete(projectId)
      timers.delete(projectId)
      changed()
    }, GLOW_MS),
  )
  changed()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The places glowing in `projectId`'s sidebar now. */
export function useRoutedGlow(projectId: string): ReadonlySet<string> {
  const read = useCallback(() => marked.get(projectId) ?? NONE, [projectId])
  return useSyncExternalStore(subscribe, read, read)
}
