import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { mutationErrorMessage } from './mutation-errors'
import { pushToast } from './toast'

/**
 * "Change the screen now, put it back and say so on refusal, then settle with
 * the server" (clicks-respond-at-once decision 6): the shape a click takes when
 * it should not wait for its round trip. Built from the project rail's
 * hand-rolled reorder, which it now runs.
 *
 * A change names the cached reads it touches by query-key prefix — a tRPC key
 * is `[['feature', 'list'], { input, type }]`, so `[['feature', 'list']]` is
 * every project's list at once — and how each one's data changes. Applying it
 * cancels those reads in flight (an answer computed before the click must not
 * paint over it), snapshots what each held, and writes the new data in the same
 * tick. On a refusal `rollback` writes every snapshot back; on any end `settle`
 * invalidates the touched reads, so the server's own answer has the last word.
 */

/** One cached read the change touches: every query under `queryKey`, each edited by `update`. */
export interface OptimisticEdit<T> {
  queryKey: QueryKey
  /** The new data from the old; a query not loaded yet is left alone. */
  update: (data: T) => T
}

export interface Optimistic {
  /** Put every touched query back as it was just before the change. */
  rollback: () => void
  /** Refetch every touched query, so the server's answer replaces the guess. */
  settle: () => Promise<void>
}

/** An edit, typed by its data. A list of edits mixes data shapes, so build each with this. */
export function edit<T>(queryKey: QueryKey, update: (data: T) => T): OptimisticEdit<unknown> {
  return { queryKey, update: update as (data: unknown) => unknown }
}

/** Apply `edits` to the cache now; see the module comment. */
export function applyOptimistic(queryClient: QueryClient, edits: readonly OptimisticEdit<unknown>[]): Optimistic {
  const snapshots: [QueryKey, unknown][] = []
  for (const { queryKey, update } of edits) {
    // The cancel reverts a read in flight to the state it last had set by hand,
    // which is the change below — so the order here does not matter.
    void queryClient.cancelQueries({ queryKey })
    for (const [key, data] of queryClient.getQueriesData<unknown>({ queryKey })) {
      if (data === undefined) continue
      snapshots.push([key, data])
      queryClient.setQueryData(key, update(data))
    }
  }
  return {
    rollback: () => {
      // Newest first, so two edits over one query restore the oldest snapshot last.
      for (let i = snapshots.length - 1; i >= 0; i--) {
        const [key, data] = snapshots[i]!
        queryClient.setQueryData(key, data)
      }
    },
    settle: async () => {
      await Promise.all(edits.map(({ queryKey }) => queryClient.invalidateQueries({ queryKey })))
    },
  }
}

/**
 * The common wiring around one mutation call: apply the change, run `send`, put
 * it back and report on a refusal, settle either way. `report` defaults to the
 * app's error toast; a spot that reports inline passes its own. Resolves with
 * the server's answer, or undefined after a refusal (already reported).
 */
export async function optimistically<R>(
  queryClient: QueryClient,
  edits: readonly OptimisticEdit<unknown>[],
  send: () => Promise<R>,
  report: (error: unknown) => void = (error) => pushToast(mutationErrorMessage(error)),
): Promise<R | undefined> {
  const change = applyOptimistic(queryClient, edits)
  try {
    return await send()
  } catch (error) {
    change.rollback()
    report(error)
    return undefined
  } finally {
    void change.settle()
  }
}
