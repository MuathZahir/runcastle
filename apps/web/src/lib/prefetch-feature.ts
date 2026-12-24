import { createContext, createElement, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { trpc } from '../trpc'
import { newestThread } from './chat-sessions'
import { featureChat, needsMe } from './feature-ui'
import { openAhead, type AheadClient } from './held-log'
import type { FeatureListItem } from './api'

/**
 * Opening a feature (clicks-respond-at-once decision 3) or a chat
 * (chats-open-in-an-instant decision 2): it starts loading when the pointer
 * rests on a row that opens it, or the row gets keyboard focus, so it is
 * usually ready by the click. Resting means staying {@link REST_MS} on one row,
 * so sweeping a list fetches nothing; a feature read in the last
 * {@link FRESH_MS} (and not invalidated by a live update since) is not fetched
 * again, and a fetch already out is shared. A click that came before any rest
 * (a phone, a fast hand) starts the same load itself, before the page it opens
 * is drawn (decision 5).
 */

/** How long the pointer or focus stays on a row before its feature loads. */
export const REST_MS = 80
/** A feature read this recently is not read again on a hover. */
export const FRESH_MS = 15_000

/** The props a row's button spreads to load what it opens ahead of the click. */
export interface PrefetchProps {
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocus: () => void
  onBlur: () => void
  onClickCapture: () => void
}

/**
 * One rest timer for a list: entering a row restarts it for that row, leaving
 * stops it, so only the row the pointer stays on fetches; a click fetches at
 * once. `fetch` is called with the row's id, and whether a click asked.
 */
export function restingPrefetch(fetch: (id: string, byClick: boolean) => void, restMs = REST_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const rest = (id: string) => {
    stop()
    timer = setTimeout(() => {
      timer = undefined
      fetch(id, false)
    }, restMs)
  }
  return {
    rest,
    stop,
    props: (id: string): PrefetchProps => ({
      onPointerEnter: () => rest(id),
      onPointerLeave: stop,
      onFocus: () => rest(id),
      onBlur: stop,
      onClickCapture: () => {
        stop()
        fetch(id, true)
      },
    }),
  }
}

/**
 * Load feature `featureId` ahead: its page's own reads, and the chat it opens
 * on. That is its lead's, which the thread list names, or the feature's
 * sessions while the list does not hold it. A feature that needs the human may
 * open on the chat its question waits in (needs-you-is-the-agent-s-call
 * decision 12), which its list row already names.
 */
function loadFeatureAhead(client: AheadClient, featureId: string, byClick: boolean): void {
  const { utils, queryClient } = client
  const row = cachedFeatureRow(queryClient, featureId)
  const asking = row?.status ? needsMe({ status: row.status, need: row.need ?? null })?.threadId : undefined
  if (asking) openAhead(client, asking, byClick)
  const feature = utils.feature.get.fetch({ id: featureId }, { staleTime: FRESH_MS })
  const threads = utils.thread.list.fetch({ featureId }, { staleTime: FRESH_MS })
  const lead = async (): Promise<void> => {
    const id = newestThread(await threads, 'main') ?? featureChat((await feature).sessions)?.id
    if (id && id !== asking) openAhead(client, id, byClick)
  }
  // A read ahead that fails says nothing: the page reads for itself and says so.
  feature.catch(() => undefined)
  lead().catch(() => undefined)
}

/** What the lists' rows spread: `feature(id)` on one that opens a feature, `thread(id)` on one that opens a chat. */
export interface PrefetchRows {
  feature: (featureId: string) => Partial<PrefetchProps>
  thread: (threadId: string) => Partial<PrefetchProps>
}

/** The rows' way to load ahead, with one rest timer for features and one for chats. */
function usePrefetchRows(): PrefetchRows {
  const utils = trpc.useUtils()
  const queryClient = useQueryClient()
  const resting = useMemo(() => {
    const client = { utils, queryClient }
    return {
      feature: restingPrefetch((id, byClick) => loadFeatureAhead(client, id, byClick)),
      thread: restingPrefetch((id, byClick) => openAhead(client, id, byClick)),
    }
  }, [utils, queryClient])
  useEffect(
    () => () => {
      resting.feature.stop()
      resting.thread.stop()
    },
    [resting],
  )
  return useMemo(() => ({ feature: resting.feature.props, thread: resting.thread.props }), [resting])
}

/**
 * The rows' way to it: the shell provides it once; outside one (a component
 * rendered alone, a markup test) a row loads nothing ahead.
 */
const PrefetchContext = createContext<PrefetchRows>({ feature: () => ({}), thread: () => ({}) })

export function PrefetchFeatureProvider({ children }: { children: ReactNode }) {
  return createElement(PrefetchContext.Provider, { value: usePrefetchRows() }, children)
}

/** For a row that opens a feature: `{...prefetch(f.id)}` on its button. */
export function usePrefetchProps(): PrefetchRows['feature'] {
  return useContext(PrefetchContext).feature
}

/** For a row that opens a chat, an epic's or a worker's: `{...prefetch(thread.id)}` on its button. */
export function usePrefetchThreadProps(): PrefetchRows['thread'] {
  return useContext(PrefetchContext).thread
}

/** A feature's list row as the cache holds it. */
type CachedRow = Pick<FeatureListItem, 'id' | 'title'> & Partial<Pick<FeatureListItem, 'chatId' | 'status' | 'need'>>

/** What the cache already says of feature `featureId` (its title and epic, for the loading page), from a list row already in the cache (a project's list or overview), if any. */
export function cachedFeatureRow(
  queryClient: QueryClient,
  featureId: string,
): CachedRow | undefined {
  for (const [, rows] of queryClient.getQueriesData<CachedRow[]>({ queryKey: [['feature', 'list']] })) {
    const row = rows?.find((r) => r.id === featureId)
    if (row) return row
  }
  for (const [, overview] of queryClient.getQueriesData<{ active: CachedRow[] }>({ queryKey: [['feature', 'overview']] })) {
    const row = overview?.active.find((r) => r.id === featureId)
    if (row) return row
  }
  return undefined
}

/** The title of feature `featureId` from a list row already in the cache, if any. */
export function cachedFeatureTitle(queryClient: QueryClient, featureId: string): string | undefined {
  return cachedFeatureRow(queryClient, featureId)?.title
}
