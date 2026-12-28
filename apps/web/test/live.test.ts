import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PULSE_TIMEOUT_MS,
  RESYNC_HOLD_MS,
  VOUCH_MS,
  getLiveStatus,
  liveCovers,
  liveMark,
  livePollMs,
  JUST_READ_MS,
  refetchOnFocus,
  staleTimeOf,
  startLiveSync,
  type LiveSyncHandlers,
} from '../src/lib/live'
import { HEARTBEAT_MS } from '../../../packages/server/src/routes/stream'

/**
 * UI-state-management ticket 1 — the live stream's heartbeat watchdog.
 *
 * Tested at the live-status store seam: frames and silence are driven through a
 * stubbed `EventSource` (the only true system boundary here, alongside the clock
 * and the window's focus/online events) and the observable results are the
 * module status, the poll cadence that status picks, and which resyncs fired.
 */

type Listener = (ev: unknown) => void

/** One watchdog tick past the timeout is when the silence is acted on. */
const WATCHDOG_TICK = 5_000

/** Stand-in for the browser's `EventSource`; records what the client did to it. */
class StubEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: StubEventSource[] = []

  readyState = StubEventSource.CONNECTING
  closed = false
  private readonly listeners = new Map<string, Set<Listener>>()

  constructor(readonly url: string) {
    StubEventSource.instances.push(this)
  }

  addEventListener(type: string, fn: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>()
    set.add(fn)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn)
  }

  close(): void {
    this.closed = true
    this.readyState = StubEventSource.CLOSED
  }

  /** Deliver a server frame. */
  emit(type: string, data = '{}'): void {
    this.readyState = StubEventSource.OPEN
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ data })
  }

  /** How many listeners are still attached — a released source has none. */
  listenerCount(): number {
    let n = 0
    for (const set of this.listeners.values()) n += set.size
    return n
  }
}

/** Minimal `window`/`document` stand-in that can dispatch the events we listen for. */
function makeEventHost() {
  const handlers = new Map<string, Set<Listener>>()
  return {
    visibilityState: 'visible',
    addEventListener(type: string, fn: Listener): void {
      const set = handlers.get(type) ?? new Set<Listener>()
      set.add(fn)
      handlers.set(type, set)
    },
    removeEventListener(type: string, fn: Listener): void {
      handlers.get(type)?.delete(fn)
    },
    dispatch(type: string): void {
      for (const fn of [...(handlers.get(type) ?? [])]) fn({ type })
    },
    listenerCount(): number {
      let n = 0
      for (const set of handlers.values()) n += set.size
      return n
    },
  }
}

const globals = globalThis as unknown as Record<string, unknown>
let windowStub: ReturnType<typeof makeEventHost>
let documentStub: ReturnType<typeof makeEventHost>
let handlers: {
  resyncAll: ReturnType<typeof vi.fn>
  resyncTranscript: ReturnType<typeof vi.fn>
  resyncThread: ReturnType<typeof vi.fn>
  resyncThreadLists: ReturnType<typeof vi.fn>
  resyncProject: ReturnType<typeof vi.fn>
  resyncGlobal: ReturnType<typeof vi.fn>
}
let stop: () => void

/** The source the client is currently listening to. */
function current(): StubEventSource {
  const last = StubEventSource.instances.at(-1)
  if (!last) throw new Error('no EventSource was opened')
  return last
}

function start(): void {
  stop = startLiveSync(handlers as unknown as LiveSyncHandlers)
}

beforeEach(() => {
  vi.useFakeTimers()
  StubEventSource.instances = []
  windowStub = makeEventHost()
  documentStub = makeEventHost()
  globals.EventSource = StubEventSource
  globals.window = windowStub
  globals.document = documentStub
  handlers = {
    resyncAll: vi.fn(),
    resyncTranscript: vi.fn(),
    resyncThread: vi.fn(),
    resyncThreadLists: vi.fn(),
    resyncProject: vi.fn(),
    resyncGlobal: vi.fn(),
  }
  stop = () => {}
})

afterEach(() => {
  stop()
  vi.useRealTimers()
  delete globals.EventSource
  delete globals.window
  delete globals.document
})

describe('startLiveSync', () => {
  it('opens the stream and only reports live once a frame proves it', () => {
    start()
    expect(current().url).toBe('/api/stream')
    expect(getLiveStatus()).toBe('connecting')

    current().emit('ready')
    expect(getLiveStatus()).toBe('live')
    // The page load just fetched everything: the first connect resyncs nothing.
    expect(handlers.resyncAll).not.toHaveBeenCalled()
    expect(handlers.resyncTranscript).not.toHaveBeenCalled()
  })

  it('resyncs everything when the browser reconnects the same stream after a drop', () => {
    start()
    current().emit('ready')
    current().emit('error')
    current().emit('ready')
    expect(StubEventSource.instances).toHaveLength(1)
    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)
    expect(handlers.resyncTranscript).toHaveBeenCalledTimes(1)
  })

  it('skips the focus refetch for queries the live stream covers, only while it is live', () => {
    const covered = { queryKey: [['feature', 'list'], { type: 'query' }] }
    const router = { queryKey: [['events', 'list'], { input: { afterId: 3 }, type: 'query' }] }
    const uncovered = { queryKey: [['setup', 'doctor'], { type: 'query' }] }
    expect(liveCovers(covered.queryKey)).toBe(true)
    expect(liveCovers(router.queryKey)).toBe(true)
    expect(liveCovers(uncovered.queryKey)).toBe(false)
    // A `git switch` in a terminal sends no event, so the branches are reread on return.
    expect(liveCovers([['project', 'newWorkBranch'], { type: 'query' }])).toBe(false)

    start()
    expect(refetchOnFocus(covered)).toBe(true)
    current().emit('ready')
    expect(refetchOnFocus(covered)).toBe(false)
    expect(refetchOnFocus(router)).toBe(false)
    expect(refetchOnFocus(uncovered)).toBe(true)
  })

  it('keeps a covered list fresh for a moment, so a reader switching on after it does not reread it', () => {
    expect(staleTimeOf({ queryKey: [['feature', 'driveInfo'], { type: 'query' }] })).toBe(JUST_READ_MS)
    expect(staleTimeOf({ queryKey: [['thread', 'list'], { type: 'query' }] })).toBe(JUST_READ_MS)
    expect(staleTimeOf({ queryKey: [['setup', 'doctor'], { type: 'query' }] })).toBe(0)
  })

  it('keeps a quiet stream live — and its polls backed off — while pings arrive', () => {
    start()
    current().emit('ready')

    // Three heartbeat intervals of no news at all: each ping is a pulse, so the
    // watchdog never fires and the connection is never replaced.
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(HEARTBEAT_MS)
      current().emit('ping')
    }

    expect(getLiveStatus()).toBe('live')
    expect(StubEventSource.instances).toHaveLength(1)
    expect(livePollMs(getLiveStatus())).toBe(30_000)
  })

  it('replaces a stream that goes silent past the pulse timeout', () => {
    start()
    const dead = current()
    dead.emit('ready')

    vi.advanceTimersByTime(PULSE_TIMEOUT_MS + WATCHDOG_TICK)

    expect(dead.closed).toBe(true)
    expect(dead.listenerCount()).toBe(0)
    expect(StubEventSource.instances).toHaveLength(2)
    expect(current()).not.toBe(dead)
    // Trust is gone the moment the connection is, which re-arms fast polling.
    expect(getLiveStatus()).toBe('connecting')
    expect(livePollMs(getLiveStatus())).toBe(1500)
  })

  it('resyncs everything on the replacement stream ready frame', () => {
    start()
    current().emit('ready')
    handlers.resyncAll.mockClear()
    handlers.resyncTranscript.mockClear()

    vi.advanceTimersByTime(PULSE_TIMEOUT_MS + WATCHDOG_TICK)
    current().emit('ready')

    expect(getLiveStatus()).toBe('live')
    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)
    expect(handlers.resyncTranscript).toHaveBeenCalledTimes(1)
  })

  it('does not replace a stream whose pulse is still recent', () => {
    start()
    current().emit('ready')

    vi.advanceTimersByTime(PULSE_TIMEOUT_MS - 1000)

    expect(StubEventSource.instances).toHaveLength(1)
    expect(getLiveStatus()).toBe('live')
  })

  it.each(['focus', 'online'])(
    'reconnects immediately on window %s when the pulse is stale',
    (event) => {
      start()
      const dead = current()
      dead.emit('ready')

      // A backgrounded tab's timers are throttled or suspended, so the silence
      // is only noticed on the way back in — before the next watchdog tick.
      vi.setSystemTime(Date.now() + PULSE_TIMEOUT_MS + 1000)
      windowStub.dispatch(event)

      expect(dead.closed).toBe(true)
      expect(StubEventSource.instances).toHaveLength(2)
      expect(getLiveStatus()).toBe('connecting')
    },
  )

  it('reconnects when the tab becomes visible again with a stale pulse', () => {
    start()
    current().emit('ready')

    vi.setSystemTime(Date.now() + PULSE_TIMEOUT_MS + 1000)
    documentStub.dispatch('visibilitychange')

    expect(StubEventSource.instances).toHaveLength(2)
  })

  it('leaves a healthy stream alone on focus', () => {
    start()
    current().emit('ready')

    windowStub.dispatch('focus')

    expect(StubEventSource.instances).toHaveLength(1)
    expect(getLiveStatus()).toBe('live')
  })

  it('routes a transcript signal to the transcript resync only', () => {
    start()
    current().emit('ready')
    handlers.resyncAll.mockClear()
    handlers.resyncTranscript.mockClear()

    current().emit('live', JSON.stringify({ kind: 'transcript', ticketId: 't1' }))

    expect(handlers.resyncTranscript).toHaveBeenCalledTimes(1)
    expect(handlers.resyncAll).not.toHaveBeenCalled()
  })

  it('routes a thread signal to that thread’s resync only, never the full one', () => {
    start()
    current().emit('ready')
    handlers.resyncAll.mockClear()

    current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th1' }))

    expect(handlers.resyncThread).toHaveBeenCalledExactlyOnceWith('th1')
    expect(handlers.resyncThreadLists).toHaveBeenCalledTimes(1)
    expect(handlers.resyncAll).not.toHaveBeenCalled()
  })

  // A working agent signals every flush (120ms), and a read of a long thread took
  // longer: each read was cancelled by the next signal, and none landed until the
  // agent paused. The thread sat on an old state, then jumped.
  it('lets a thread’s read finish under a busy feed, and reads once more after the last signal', async () => {
    const reads: Array<() => void> = []
    handlers.resyncThread.mockImplementation(() => new Promise<void>((resolve) => reads.push(resolve)))
    start()
    current().emit('ready')

    const signal = () => current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th1' }))
    signal()
    signal()
    signal()
    expect(handlers.resyncThread).toHaveBeenCalledTimes(1)

    reads[0]()
    await vi.advanceTimersByTimeAsync(0)
    expect(handlers.resyncThread).toHaveBeenCalledTimes(2)

    reads[1]()
    await vi.advanceTimersByTimeAsync(0)
    expect(handlers.resyncThread).toHaveBeenCalledTimes(2)
  })

  it('reads each thread on its own: one thread’s read holds no other’s back', () => {
    handlers.resyncThread.mockImplementation(() => new Promise<void>(() => {}))
    start()
    current().emit('ready')

    current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th1' }))
    current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th2' }))

    expect(handlers.resyncThread.mock.calls).toEqual([['th1'], ['th2']])
  })

  it('lets the thread lists’ read finish under a busy feed too', async () => {
    let answer = () => undefined as void
    handlers.resyncThreadLists.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)))
    start()
    current().emit('ready')

    current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th1' }))
    current().emit('live', JSON.stringify({ kind: 'thread', threadId: 'th2' }))
    expect(handlers.resyncThreadLists).toHaveBeenCalledTimes(1)

    answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(handlers.resyncThreadLists).toHaveBeenCalledTimes(2)
  })

  it('routes a turn signal that names no project to the full resync', () => {
    start()
    current().emit('ready')
    handlers.resyncAll.mockClear()

    current().emit('live', JSON.stringify({ kind: 'turn', sessionId: 's1' }))

    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)
  })

  // A busy feed (a round landing, the agent calling its tools) signals every
  // flush. Each resync used to cancel the refetch before it, so none ever
  // landed and the header showed the state from before Go or Stop until a
  // reload. Signals during a resync now fold into one trailing resync.
  it('folds signals that arrive during a resync into one trailing resync', async () => {
    const settle: Array<() => void> = []
    handlers.resyncAll.mockImplementation(() => new Promise<void>((resolve) => settle.push(resolve)))
    start()
    current().emit('ready')
    current().emit('live', JSON.stringify({ kind: 'turn', sessionId: 's0' }))
    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)

    for (let i = 1; i < 5; i++) current().emit('live', JSON.stringify({ kind: 'turn', sessionId: `s${i}` }))
    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)

    settle[0]?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(handlers.resyncAll).toHaveBeenCalledTimes(2)

    settle[1]?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(handlers.resyncAll).toHaveBeenCalledTimes(2)
  })

  it('does not let a resync that never settles hold the next one forever', async () => {
    handlers.resyncAll.mockImplementation(() => new Promise<void>(() => {}))
    start()
    current().emit('ready')
    current().emit('live', JSON.stringify({ kind: 'turn', sessionId: 's1' }))
    current().emit('live', JSON.stringify({ kind: 'turn', sessionId: 's2' }))
    expect(handlers.resyncAll).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(RESYNC_HOLD_MS)
    expect(handlers.resyncAll).toHaveBeenCalledTimes(2)
  })

  // updates-fetch-only-what-changed decision 2: an event refetches its own
  // project's reads, never every project's.
  describe('scoped signals', () => {
    const event = (projectId: string, eventId: number, over: Record<string, unknown> = {}) =>
      current().emit('live', JSON.stringify({ kind: 'event', projectId, eventId, ...over }))

    it('routes an event to its project and the machine-wide reads, never the full resync', () => {
      start()
      current().emit('ready')
      event('p1', 1, { featureId: 'f1', types: ['session.tokens_counted'] })

      expect(handlers.resyncAll).not.toHaveBeenCalled()
      expect(handlers.resyncGlobal).toHaveBeenCalledTimes(1)
      expect(handlers.resyncProject).toHaveBeenCalledTimes(1)
      const change = handlers.resyncProject.mock.calls[0]![0]
      expect(change.projectId).toBe('p1')
      expect(change.whole).toBe(false)
      expect([...change.features]).toEqual(['f1'])
      expect([...change.types]).toEqual(['session.tokens_counted'])
    })

    it('routes a lead turn to its feature in its project', () => {
      start()
      current().emit('ready')
      current().emit('live', JSON.stringify({ kind: 'turn', sessionId: 's1', projectId: 'p1', featureId: 'f1' }))

      expect(handlers.resyncAll).not.toHaveBeenCalled()
      const change = handlers.resyncProject.mock.calls[0]![0]
      expect([...change.features]).toEqual(['f1'])
      expect(change.whole).toBe(false)
    })

    it('falls back to the full resync for a machine-wide setting', () => {
      start()
      current().emit('ready')
      event('global', 1, { types: ['settings.changed'] })

      expect(handlers.resyncAll).toHaveBeenCalledTimes(1)
      expect(handlers.resyncProject).not.toHaveBeenCalled()
    })

    it('runs each project on its own, and folds a busy project into one trailing refetch carrying every change', async () => {
      const settle: Array<() => void> = []
      handlers.resyncProject.mockImplementation(() => new Promise<void>((resolve) => settle.push(resolve)))
      start()
      current().emit('ready')
      event('p1', 1, { featureId: 'f1', types: ['design.reported'] })
      event('p2', 2, { featureId: 'f9', types: ['design.reported'] })
      expect(handlers.resyncProject).toHaveBeenCalledTimes(2)

      event('p1', 3, { featureId: 'f2', types: ['session.tokens_counted'] })
      event('p1', 4, { featureId: 'f3', types: ['feature.status_changed'] })
      expect(handlers.resyncProject).toHaveBeenCalledTimes(2)

      settle[0]?.()
      await vi.advanceTimersByTimeAsync(0)
      expect(handlers.resyncProject).toHaveBeenCalledTimes(3)
      const trailing = handlers.resyncProject.mock.calls[2]![0]
      expect(trailing.projectId).toBe('p1')
      expect([...trailing.features].sort()).toEqual(['f2', 'f3'])
      expect(trailing.whole).toBe(true)
      expect([...trailing.types].sort()).toEqual(['feature.status_changed', 'session.tokens_counted'])
    })
  })

  it('releases the stream, its timers and its window listeners on dispose', () => {
    start()
    const source = current()
    source.emit('ready')

    stop()

    expect(source.closed).toBe(true)
    expect(getLiveStatus()).toBe('connecting')
    expect(windowStub.listenerCount()).toBe(0)
    expect(documentStub.listenerCount()).toBe(0)

    // No watchdog left running: a disposed sync never opens another stream.
    vi.advanceTimersByTime(PULSE_TIMEOUT_MS * 2)
    expect(StubEventSource.instances).toHaveLength(1)
  })
})

describe('liveMark — what the stream can vouch for about one chat', () => {
  const grew = (threadId: string) => current().emit('live', JSON.stringify({ kind: 'thread', threadId }))

  it('vouches for nothing until the stream is up', () => {
    start()
    expect(liveMark('mark1')).toBeNull()
    current().emit('ready')
    expect(liveMark('mark1')).not.toBeNull()
  })

  it('stays the same while nothing happens in the chat, whatever happens in others', () => {
    start()
    current().emit('ready')
    const mark = liveMark('mark1')
    current().emit('ping')
    grew('mark2')
    expect(liveMark('mark1')).toBe(mark)
    grew('mark1')
    expect(liveMark('mark1')).not.toBe(mark)
  })

  it('vouches for nothing once the stream has gone quiet, before the watchdog has given up on it', () => {
    start()
    current().emit('ready')
    const mark = liveMark('mark1')
    // A quiet stream that is healthy pings well inside the limit.
    vi.advanceTimersByTime(HEARTBEAT_MS)
    expect(liveMark('mark1')).toBe(mark)
    vi.advanceTimersByTime(VOUCH_MS)
    expect(getLiveStatus()).toBe('live')
    expect(liveMark('mark1')).toBeNull()
    // It was only slow: frames come in order, so nothing was missed.
    current().emit('ping')
    expect(liveMark('mark1')).toBe(mark)
  })

  it('moves when the stream dropped and came back, or sent what it could not read', () => {
    start()
    current().emit('ready')
    const first = liveMark('mark1')
    current().emit('live', 'not json')
    const second = liveMark('mark1')
    expect(second).not.toBe(first)
    stop()
    expect(liveMark('mark1')).toBeNull()
    start()
    current().emit('ready')
    expect(liveMark('mark1')).not.toBe(second)
  })
})
