import type { QueryClient } from '@tanstack/react-query'
import type { trpc } from '../trpc'
import type { FoldSeed, ThreadEvent } from './chat-thread'
import { liveMark } from './live'

/**
 * A chat's log as read so far, kept in the query cache between openings, and
 * the read that fills it before the chat is opened ({@link openAhead}).
 */

/** The events held, and the seed the part before them leaves (null: they start the thread). */
export interface HeldLog {
  seed: FoldSeed | null
  log: ThreadEvent[]
}

/** Where a thread's log, as read so far, is kept between openings: a cache entry no query fetches. */
const HELD_LOG = 'runcastle.thread.log'
export const heldLogKey = (threadId: string) => [HELD_LOG, threadId] as const

/**
 * How long a thread's held log outlives its leaving the screen (chats-open-fast
 * decision 6): going back to it within the hour reads only what is new.
 */
export const HELD_LOG_GC_MS = 60 * 60_000

/** Say how long held logs are kept; before the first one is written. */
export function keepHeldLogs(queryClient: QueryClient): void {
  queryClient.setQueryDefaults([HELD_LOG], { gcTime: HELD_LOG_GC_MS })
}

export function heldLogOf(queryClient: QueryClient, threadId: string): HeldLog | null {
  return queryClient.getQueryData<HeldLog>(heldLogKey(threadId)) ?? null
}

/** The cursor a log held so far reads on after: its last event, or the one before its seed's part. */
export function cursorOf(held: HeldLog): number {
  return held.log.length ? held.log[held.log.length - 1].i : held.seed ? held.seed.from - 1 : -1
}

/** A rewind back past the part held: the fold cannot undo what it never held, so the thread is read afresh. */
export function rewindsPastHeld(held: HeldLog, fresh: readonly ThreadEvent[]): boolean {
  if (!held.seed) return false
  const all = [...held.log, ...fresh]
  return fresh.some((e) => e.type === 'rewound' && !all.some((x) => x.type === 'prompt' && x.id === e.toPromptId))
}

type Utils = ReturnType<typeof trpc.useUtils>

/** What a read ahead of an opening needs: the app's reads and its cache. */
export interface AheadClient {
  utils: Utils
  queryClient: QueryClient
}

/** Keep `next` as the thread's held log, and say the read after its cursor has nothing in it yet, so moving the cursor is not itself a fetch. */
export function keepHeldLog({ utils, queryClient }: AheadClient, threadId: string, next: HeldLog): void {
  queryClient.setQueryData(heldLogKey(threadId), next)
  // A live signal invalidates it.
  utils.thread.events.setData({ threadId, after: cursorOf(next) }, { events: [] })
}

/** One read made ahead of an opening. */
export interface Ahead {
  /** The live stream's word on the thread as the read started; null when the stream was not up. */
  mark: string | null
  /** The click itself started it, so it is the opening's own read. */
  byClick: boolean
  /** It has answered, and what it read is held. */
  landed: boolean
  /** Settles when it has: whether what it read is held. */
  done: Promise<boolean>
}

/** Each app's newest read ahead per thread. */
const aheadOf = new WeakMap<QueryClient, Map<string, Ahead>>()

export function aheadFor(queryClient: QueryClient, threadId: string): Ahead | undefined {
  return aheadOf.get(queryClient)?.get(threadId)
}

/** Nothing has happened in the thread since `mark`, as far as a stream that was up all along can say. */
export function unmovedSince(threadId: string, mark: string | null): boolean {
  return mark !== null && mark === liveMark(threadId)
}

/** Whether a column is showing the thread or opening it: it keeps its own log up to date. */
function onScreen(queryClient: QueryClient, threadId: string): boolean {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: [['thread', 'events'], { input: { threadId } }] })
    .some((q) => q.getObserversCount() > 0)
}

/**
 * Read a chat before it is opened (chats-open-in-an-instant decisions 2 and 5):
 * the pointer rests on its row, or the row is clicked. It fills the held log an
 * opening reads on from: the chat's latest page, or what came after the part
 * already held. A chat on screen, one being read, and one read ahead with
 * nothing since are left alone. A read that fails holds nothing, and the
 * opening reads for itself.
 */
export function openAhead(client: AheadClient, threadId: string, byClick = false): void {
  const { utils, queryClient } = client
  if (onScreen(queryClient, threadId)) return
  const before = aheadFor(queryClient, threadId)
  if (before && (!before.landed || (unmovedSince(threadId, before.mark) && heldLogOf(queryClient, threadId)))) return
  keepHeldLogs(queryClient)

  const page = async (): Promise<HeldLog> => {
    const read = await utils.thread.page.fetch({ threadId }, { staleTime: 0 })
    return { seed: read.seed, log: read.events }
  }
  const read = async (): Promise<boolean> => {
    const held = heldLogOf(queryClient, threadId)
    let next: HeldLog
    if (held) {
      const { events } = await utils.thread.events.fetch({ threadId, after: cursorOf(held) }, { staleTime: 0 })
      next = rewindsPastHeld(held, events) ? await page() : { seed: held.seed, log: [...held.log, ...events] }
    } else next = await page()
    // An opening that read for itself meanwhile holds at least as much.
    const now = heldLogOf(queryClient, threadId)
    if (now === held) keepHeldLog(client, threadId, next)
    return true
  }

  const ahead: Ahead = { mark: liveMark(threadId), byClick, landed: false, done: Promise.resolve(false) }
  const reads = aheadOf.get(queryClient) ?? new Map<string, Ahead>()
  aheadOf.set(queryClient, reads)
  reads.set(threadId, ahead)
  ahead.done = read().then(
    (ok) => (ahead.landed = ok),
    () => {
      reads.delete(threadId)
      return false
    },
  )
}
