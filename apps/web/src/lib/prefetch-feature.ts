import { createContext, createElement, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { trpc } from '../trpc'

/**
 * Opening a feature (clicks-respond-at-once decision 3): its page starts
 * loading when the pointer rests on a row that opens it, or the row gets
 * keyboard focus, so it is usually ready by the click. Resting means staying
 * {@link REST_MS} on one row, so sweeping a list fetches nothing; a feature
 * read in the last {@link FRESH_MS} (and not invalidated by a live update
 * since) is not fetched again, and a fetch already out is shared.
 */

/** How long the pointer or focus stays on a row before its feature loads. */
export const REST_MS = 80
/** A feature read this recently is not read again on a hover. */
export const FRESH_MS = 15_000

/** The props a row's button spreads to load its feature ahead of the click. */
export interface PrefetchProps {
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocus: () => void
  onBlur: () => void
}

/**
 * One rest timer for a list: entering a row restarts it for that row, leaving
 * stops it, so only the row the pointer stays on fetches. `fetch` is called
 * with the row's feature id.
 */
export function restingPrefetch(fetch: (featureId: string) => void, restMs = REST_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const rest = (featureId: string) => {
    stop()
    timer = setTimeout(() => {
      timer = undefined
      fetch(featureId)
    }, restMs)
  }
  return {
    rest,
    stop,
    props: (featureId: string): PrefetchProps => ({
      onPointerEnter: () => rest(featureId),
      onPointerLeave: stop,
      onFocus: () => rest(featureId),
      onBlur: stop,
    }),
  }
}

/** `prefetchFeature(id)`: the props for a row that opens feature `id`. */
export function usePrefetchFeature(): (featureId: string) => PrefetchProps {
  const utils = trpc.useUtils()
  const resting = useMemo(
    () => restingPrefetch((id) => void utils.feature.get.prefetch({ id }, { staleTime: FRESH_MS })),
    [utils],
  )
  useEffect(() => resting.stop, [resting])
  return useCallback((featureId: string) => resting.props(featureId), [resting])
}

/**
 * The rows' way to it: the shell provides it once; outside one (a component
 * rendered alone, a markup test) a row loads nothing ahead.
 */
const PrefetchFeatureContext = createContext<(featureId: string) => Partial<PrefetchProps>>(() => ({}))

export function PrefetchFeatureProvider({ children }: { children: ReactNode }) {
  return createElement(PrefetchFeatureContext.Provider, { value: usePrefetchFeature() }, children)
}

/** For a row that opens a feature: `{...prefetch(f.id)}` on its button. */
export function usePrefetchProps(): (featureId: string) => Partial<PrefetchProps> {
  return useContext(PrefetchFeatureContext)
}

/** What the loading page can show of feature `featureId`: its title and epic, from a list row already in the cache (a project's list or overview), if any. */
export function cachedFeatureRow(
  queryClient: QueryClient,
  featureId: string,
): { title: string; chatId?: string | null | undefined } | undefined {
  type Row = { id: string; title: string; chatId?: string | null }
  for (const [, rows] of queryClient.getQueriesData<Row[]>({ queryKey: [['feature', 'list']] })) {
    const row = rows?.find((r) => r.id === featureId)
    if (row) return row
  }
  for (const [, overview] of queryClient.getQueriesData<{ active: Row[] }>({ queryKey: [['feature', 'overview']] })) {
    const row = overview?.active.find((r) => r.id === featureId)
    if (row) return row
  }
  return undefined
}

/** The title of feature `featureId` from a list row already in the cache, if any. */
export function cachedFeatureTitle(queryClient: QueryClient, featureId: string): string | undefined {
  return cachedFeatureRow(queryClient, featureId)?.title
}
