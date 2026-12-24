import type { Query, QueryClient } from '@tanstack/react-query'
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

/** What a thread's newest answered read proves: everything up to `through` was read, starting when the stream's word was `mark`. */
interface Proven {
  mark: string | null
  through: number
}

/** One app's reads of its threads' logs. */
interface Reads {
  proven: Map<string, Proven>
  /** Reads made ahead of an opening and still on their way. */
  ahead: Map<string, Ahead>
}

const readsOf = new WeakMap<QueryClient, Reads>()

/** The thread a query reads the newest part of, and the event it reads after; null for any other query. */
function newestRead(query: Query): { threadId: string; after: number } | null {
  const [path, opts] = query.queryKey as [unknown, { input?: { threadId?: string; after?: number; before?: number } } | undefined]
  const { threadId, after = -1, before } = opts?.input ?? {}
  if (!threadId || !Array.isArray(path) || path[0] !== 'thread') return null
  if (path[1] !== 'events' && (path[1] !== 'page' || before !== undefined)) return null
  return { threadId, after }
}

/**
 * Set up the held logs, once per app and before the first is written: how long
 * they are kept, and what each read of a thread proves. The mark is taken as a
 * read starts, whoever asked for it, so an opening that joins a read already on
 * its way is not credited with what happened since that one began.
 */
export function keepHeldLogs(queryClient: QueryClient): Reads {
  const known = readsOf.get(queryClient)
  if (known) return known
  const reads: Reads = { proven: new Map(), ahead: new Map() }
  readsOf.set(queryClient, reads)
  queryClient.setQueryDefaults([HELD_LOG], { gcTime: HELD_LOG_GC_MS })
  const started = new WeakMap<Query, string | null>()
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated') return
    const { action, query } = event
    if (action.type !== 'fetch' && (action.type !== 'success' || action.manual)) return
    const read = newestRead(query)
    if (!read) return
    if (action.type === 'fetch') {
      started.set(query, liveMark(read.threadId))
      return
    }
    const { events } = query.state.data as { events: ThreadEvent[] }
    reads.proven.set(read.threadId, { mark: started.get(query) ?? null, through: events.at(-1)?.i ?? read.after })
  })
  return reads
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
  /** The click itself started it, so it is the opening's own read. */
  byClick: boolean
  /** Settles when it has: whether what it read is held. */
  done: Promise<boolean>
}

/** The read ahead still on its way for a thread. */
export function aheadFor(queryClient: QueryClient, threadId: string): Ahead | undefined {
  return readsOf.get(queryClient)?.ahead.get(threadId)
}

/**
 * Whether the log held is the thread's newest (chats-open-in-an-instant decision
 * 6): it has everything the last read answered with, and a stream that was up
 * ever since that read began has said nothing about the thread. Any doubt (the
 * stream dropped, or has gone quiet) is a no.
 */
export function heldIsCurrent(queryClient: QueryClient, threadId: string): boolean {
  const held = heldLogOf(queryClient, threadId)
  const proven = readsOf.get(queryClient)?.proven.get(threadId)
  return !!held && !!proven && proven.mark !== null && proven.mark === liveMark(threadId) && cursorOf(held) >= proven.through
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
 * already held. A chat on screen, one being read, and one whose held log is
 * its newest are left alone. A read that fails holds nothing, and the
 * opening reads for itself.
 */
export function openAhead(client: AheadClient, threadId: string, byClick = false): void {
  const { utils, queryClient } = client
  if (onScreen(queryClient, threadId)) return
  const reads = keepHeldLogs(queryClient)
  if (reads.ahead.has(threadId) || heldIsCurrent(queryClient, threadId)) return

  const page = async (): Promise<HeldLog> => {
    const read = await utils.thread.page.fetch({ threadId }, { staleTime: 0 })
    return { seed: read.seed, log: read.events }
  }
  const read = async (): Promise<void> => {
    const held = heldLogOf(queryClient, threadId)
    let next: HeldLog
    if (held) {
      const { events } = await utils.thread.events.fetch({ threadId, after: cursorOf(held) }, { staleTime: 0 })
      next = rewindsPastHeld(held, events) ? await page() : { seed: held.seed, log: [...held.log, ...events] }
    } else next = await page()
    // An opening that read for itself meanwhile holds at least as much.
    const now = heldLogOf(queryClient, threadId)
    if (now === held) keepHeldLog(client, threadId, next)
  }

  const done = read()
    .then(
      () => true,
      () => false,
    )
    .finally(() => reads.ahead.delete(threadId))
  reads.ahead.set(threadId, { byClick, done })
}
