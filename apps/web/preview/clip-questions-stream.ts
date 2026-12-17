/**
 * The live stream (`GET /api/stream`) for a filmed page: a stand-in
 * `EventSource` that opens, says `ready` (so the app reads the stream as live
 * and its polls back off), and then sends the app's own signals when the page
 * says something changed. New lines therefore reach the screen on the app's
 * push path, one fetch after their time, never on a poll. Every wait in here is
 * a `setTimeout`, so a stopped clock stops it too.
 *
 * The shared stand-in in .runcastle/preview/event-source.ts never says a word;
 * this one is the filmed pages' own.
 */

/** A signal as the server's stream sends it (lib/live-scope.ts `LiveSignal`). */
export type StreamSignal =
  | { kind: 'thread'; threadId: string }
  | { kind: 'turn'; sessionId: string; projectId?: string; featureId?: string }

/** The server's idle heartbeat is 25s; the app stops believing a silent stream after 35s. */
const PING_MS = 20_000

const sources = new Set<ClipEventSource>()

class ClipEventSource extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSED = 2
  readonly withCredentials = false
  readonly url: string
  readyState = ClipEventSource.CONNECTING
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  private ping: ReturnType<typeof setTimeout> | undefined

  constructor(url: string | URL) {
    super()
    this.url = String(url)
    setTimeout(() => {
      if (this.readyState === ClipEventSource.CLOSED) return
      this.readyState = ClipEventSource.OPEN
      sources.add(this)
      const open = new Event('open')
      this.onopen?.(open)
      this.dispatchEvent(open)
      this.dispatchEvent(new MessageEvent('ready', { data: '{}' }))
      this.beat()
    })
  }

  private beat(): void {
    this.ping = setTimeout(() => {
      if (this.readyState !== ClipEventSource.OPEN) return
      this.dispatchEvent(new MessageEvent('ping', { data: '{}' }))
      this.beat()
    }, PING_MS)
  }

  send(signal: StreamSignal): void {
    if (this.readyState === ClipEventSource.OPEN) this.dispatchEvent(new MessageEvent('live', { data: JSON.stringify(signal) }))
  }

  close(): void {
    this.readyState = ClipEventSource.CLOSED
    clearTimeout(this.ping)
    sources.delete(this)
  }
}

/** Replace the page's `EventSource` with the speaking stand-in. */
export function installClipEventSource(): void {
  // The stand-in's shape is EventSource's; the cast is only for its generic
  // listener overloads, which EventTarget's plain ones already accept.
  globalThis.EventSource = ClipEventSource as unknown as typeof EventSource
}

/** Send `signals` down every open stream, as the server does after a write. */
export function pushSignals(...signals: StreamSignal[]): void {
  for (const source of sources) for (const signal of signals) source.send(signal)
}
