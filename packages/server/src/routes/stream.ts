import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { type LiveSignal, subscribeLive } from '../services/bus'

/**
 * Live-update stream (`GET /api/stream`): server-sent events carrying the
 * `LiveSignal`s published on the in-process bus. This is what makes the UI
 * realtime — the web app invalidates the affected queries the instant a signal
 * lands rather than waiting for its next poll tick.
 *
 * Why SSE and not the existing WebSocket: this is one-way, it survives the
 * browser's background-tab timer throttling (which is what froze the polling
 * UI), and `EventSource` reconnects on its own — no client-side retry ladder to
 * maintain. The terminal keeps its WebSocket; that one is bidirectional.
 *
 * Signals are *hints*, never data. A client that misses some (asleep, dropped
 * connection, server restart) converges anyway: it refetches everything when
 * the stream reconnects, and the fallback polling never stopped.
 */
const stream = new Hono()

/**
 * Coalescing window. A burning agent appends transcript chunks per token, so
 * signals arrive far faster than any UI can use. Collapsing each flush to one
 * signal per dedupe key bounds the stream to a handful of messages a second
 * under full load while still feeling instantaneous.
 */
const FLUSH_MS = 120

/**
 * How often a quiet stream pings. It keeps proxies from reaping the connection,
 * and it is how the web knows no news from no connection: a chat is shown at
 * once on reopening only while pings are recent (`VOUCH_MS` in
 * apps/web/src/lib/live.ts, which has to stay above this). Exported because
 * `SERVE_IDLE_TIMEOUT_SECONDS` has to stay above it too: whichever of the two is
 * smaller decides how long a healthy but quiet stream survives.
 */
export const HEARTBEAT_MS = 5_000

/**
 * What a `live` frame carries: a bus signal, except that an event signal names
 * every type its window saw (`types`) instead of the one type of its last row.
 * A signal with no `types` means any type may have changed.
 */
export type StreamSignal =
  | Exclude<LiveSignal, { kind: 'event' }>
  | (Omit<Extract<LiveSignal, { kind: 'event' }>, 'type'> & { types?: string[] })

/**
 * The most types one coalesced event signal names. A window that sees more
 * drops the list altogether, which the client reads as "any type may have
 * changed" and refetches the whole scope.
 */
export const MAX_SIGNAL_TYPES = 24

/**
 * Signals that collapse onto each other. Event and turn signals collapse per
 * project and feature, so the client learns every feature that changed in the
 * window (and refreshes only those); the count of changes does not matter,
 * since the client re-reads through its own cursors.
 */
function dedupeKey(s: LiveSignal): string {
  if (s.kind === 'transcript') return `transcript:${s.ticketId}`
  if (s.kind === 'thread') return `thread:${s.threadId}`
  return `${s.kind}:${s.projectId ?? ''}:${s.featureId ?? ''}`
}

/** Fold a bus signal into what is already pending under its key. */
export function foldSignal(pending: StreamSignal | undefined, signal: LiveSignal): StreamSignal {
  if (signal.kind !== 'event') return signal
  const { type, ...rest } = signal
  const before = pending?.kind === 'event' ? pending.types : []
  if (!before) return rest
  if (before.includes(type)) return { ...rest, types: before }
  if (before.length >= MAX_SIGNAL_TYPES) return rest
  return { ...rest, types: [...before, type] }
}

stream.get('/', (c) =>
  streamSSE(c, async (sse) => {
    const pending = new Map<string, StreamSignal>()
    let done = false

    const stop = (): void => {
      done = true
    }
    const unsubscribe = subscribeLive((signal) => {
      const key = dedupeKey(signal)
      pending.set(key, foldSignal(pending.get(key), signal))
    })

    sse.onAbort(stop)
    // Belt and braces: `StreamingApi.write` swallows write errors, so a dead
    // socket is otherwise invisible and would leak this loop + its bus
    // subscription forever. The request signal aborts on client disconnect.
    c.req.raw.signal.addEventListener('abort', stop)

    try {
      // Tells the client the stream is up. It does a full refetch on this, so
      // reconnecting after a gap (server restart, laptop wake) resyncs
      // everything without a page reload.
      await sse.writeSSE({ event: 'ready', data: '{}' })

      let idleMs = 0
      while (!done && !sse.aborted && !sse.closed) {
        await sse.sleep(FLUSH_MS)
        if (done || sse.aborted || sse.closed) break

        if (pending.size === 0) {
          idleMs += FLUSH_MS
          if (idleMs >= HEARTBEAT_MS) {
            idleMs = 0
            await sse.writeSSE({ event: 'ping', data: '{}' })
          }
          continue
        }

        idleMs = 0
        const batch = [...pending.values()]
        pending.clear()
        for (const signal of batch) {
          await sse.writeSSE({ event: 'live', data: JSON.stringify(signal) })
        }
      }
    } finally {
      unsubscribe()
      c.req.raw.signal.removeEventListener('abort', stop)
    }
  }),
)

export default stream
