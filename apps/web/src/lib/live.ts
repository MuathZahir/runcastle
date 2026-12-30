import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { trpc } from '../trpc'
import type { FeatureListItem } from './api'
import { foldSignal, listWork, patchOverview, patchRows, touches, type LiveSignal, type ProjectChange } from './live-scope'
import { REVIEW_ARTIFACTS_KEY } from './reviews'

/**
 * Live sync: subscribes to the server's `GET /api/stream` SSE feed and
 * invalidates the affected tRPC queries the moment something changes.
 *
 * Why this exists. The UI used to be poll-only, and TanStack Query skips a
 * `refetchInterval` tick whenever the document is hidden. Browsers *also*
 * throttle background-tab timers down to about once a minute, and the interval
 * is never rescheduled when you come back — so returning to a backgrounded tab
 * left the UI frozen for up to a minute, which is the "I have to refresh"
 * symptom. Push removes the dependence on timers entirely: a hidden tab still
 * receives SSE messages, so it stays current while you are away.
 *
 * Signals say only *what* changed; the data always comes back through the
 * normal queries, so there is one source of truth. Polling stays configured as
 * the fallback for a stream that is down, and so does `refetchOnWindowFocus`:
 * while the stream is live, the queries it covers ({@link liveCovers}) skip it
 * (a-faster-web-app decision 8), since a reconnect resyncs them anyway.
 *
 * A stream that dies silently is worse than no stream at all: while the client
 * believes it is `live` every poll is backed off to 30s, so one unnoticed death
 * freezes every surface at once. `EventSource` cannot see a half-open socket
 * (laptop sleep, network change) — it stays `OPEN` with a peer that is gone —
 * so the client verifies the server's own heartbeat instead: any frame counts
 * as a pulse, and silence past {@link PULSE_TIMEOUT_MS} means the connection
 * has stopped being believed, is force-closed and replaced. This is the same
 * treatment `lib/terminal.ts` gives the terminal WebSocket.
 */

export type LiveStatus = 'connecting' | 'live' | 'offline'

/**
 * The stream's state, kept outside React so any component can read it without
 * the root having to thread a provider through the whole tree. There is exactly
 * one stream (`useLiveSync` mounts once at the app root), so one module-level
 * value is the honest shape for it.
 */
let liveStatus: LiveStatus = 'connecting'
const statusListeners = new Set<() => void>()

/** Moves whenever the stream may have missed something: it dropped, came back, or sent what cannot be scoped. */
let liveEpoch = 0
/** How many times the stream has said each thread's log grew. */
const threadMoves = new Map<string, number>()

/** When the stream last sent anything, a ping included. */
let lastFrameAt = 0

/**
 * How recent the stream's last frame must be for its silence about a thread to
 * mean anything. A connection can die without the browser noticing (laptop
 * sleep, a network change), and until the watchdog below replaces it the status
 * still reads `live`. The server pings a quiet stream every `HEARTBEAT_MS` (5s,
 * packages/server/src/routes/stream.ts), so a healthy one is always inside this.
 */
export const VOUCH_MS = 8_000

/**
 * What the stream has said of one thread so far. Two equal marks mean the
 * stream was up all the while between them and nothing happened in that thread;
 * null (the stream is down, or too quiet to be believed) says nothing, so it
 * never counts as equal.
 */
export function liveMark(threadId: string): string | null {
  if (liveStatus !== 'live' || Date.now() - lastFrameAt > VOUCH_MS) return null
  return `${liveEpoch}:${threadMoves.get(threadId) ?? 0}`
}

function setLiveStatus(next: LiveStatus): void {
  if (next === liveStatus) return
  liveStatus = next
  liveEpoch += 1
  for (const listener of statusListeners) listener()
}

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

/** The SSE stream's current state. */
export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(subscribeStatus, () => liveStatus)
}

/** The SSE stream's current state, outside React (tests, imperative code). */
export function getLiveStatus(): LiveStatus {
  return liveStatus
}

/**
 * How often a query should poll while the stream is UP — the safety net's
 * cadence, not the UI's freshness budget: push already delivers every change
 * within milliseconds.
 *
 * Not `false`. A signal the server never publishes, or a stream a proxy is
 * silently buffering, would strand the UI forever with polling switched off;
 * one slow tick bounds that at half a minute for a cost of nothing.
 */
const LIVE_SAFETY_POLL_MS = 30_000

/** The default cadence a query falls back to when the stream is down. */
const FALLBACK_POLL_MS = 1500

/**
 * The `refetchInterval` for a query whose data the SSE feed already
 * invalidates (findings F11).
 *
 * The duplicate-poll storm was structural, not a config mistake:
 * `refetchInterval` is per *observer*, and the same query is observed from
 * several places at once — `feature.list` from the shell, the rail, the status
 * bar and the project body; `feature.get` from the workspace, the inspector and
 * the phase body. Four to six observers each firing their own 1.5s timer is
 * four to six identical requests every 1.5s, staggered so they read as a
 * continuous stream of duplicates. `events.list` was worse: each `useEventLog`
 * carries its OWN accumulating `afterId`, so its consumers do not even share a
 * cache entry — five independent queries, five timers, five overlapping batches.
 *
 * Rather than restructure who owns which query, this makes the poll what its
 * own docs already say it is — the fallback for a stream that is down. While
 * push is live the timers back off to {@link LIVE_SAFETY_POLL_MS}; the instant
 * the stream drops they return to `ms`, so an offline server is still noticed
 * as fast as it ever was.
 */
export function useLivePoll(ms: number = FALLBACK_POLL_MS): number {
  return livePollMs(useLiveStatus(), ms)
}

/** The cadence {@link useLivePoll} resolves to for a given stream state. */
export function livePollMs(status: LiveStatus, ms: number = FALLBACK_POLL_MS): number {
  return status === 'live' ? LIVE_SAFETY_POLL_MS : ms
}

/**
 * How long the stream may go silent before the client stops believing it.
 *
 * Must exceed the server's idle heartbeat (`HEARTBEAT_MS` = 5s in
 * packages/server/src/routes/stream.ts) by enough margin that a slow flush or a
 * stalled network is not mistaken for a death: replacing the stream refetches
 * everything. {@link VOUCH_MS} is the stricter limit, where doubt costs one read.
 */
export const PULSE_TIMEOUT_MS = 35_000

/**
 * How often the watchdog compares the clock against the last frame. Coarse on
 * purpose: one cheap repeating timer costs nothing, where rescheduling a
 * per-frame timeout would churn a timer on every signal of a busy burn.
 */
const WATCHDOG_INTERVAL_MS = 5_000

/**
 * The longest one full resync may hold the next one back. A refetch that never
 * answers (a request the server dropped) must not freeze every later signal.
 */
export const RESYNC_HOLD_MS = 10_000

/** What the stream asks the app to refetch when it (re)proves itself. */
export interface LiveSyncHandlers {
  /**
   * Everything the events table backs — the reconnect resync, and a signal the
   * client cannot scope. A returned promise settles when the refetches it
   * started have; signals arriving before then fold into one trailing resync
   * rather than cancelling them.
   */
  resyncAll: () => void | Promise<unknown>
  /**
   * What changed in one project since its last refetch (updates-fetch-only-
   * what-changed decision 2): only the reads it moves. Folded per project as
   * `resyncAll` is, so a busy feature cannot cancel its own refetches and one
   * project's feed never holds back another's.
   */
  resyncProject: (change: ProjectChange) => void | Promise<unknown>
  /** The machine-wide reads every event or turn may move (working agents, the needs-you pings). Folded as `resyncAll` is. */
  resyncGlobal: () => void | Promise<unknown>
  /** The agent transcript only. */
  resyncTranscript: () => void
  /**
   * One thread's log grew (chat-as-web-components): its read only — a streaming
   * answer signals many times a second, and a full resync per chunk would
   * refetch the whole app with it. Folded as `resyncAll` is, per thread.
   */
  resyncThread: (threadId: string) => void | Promise<unknown>
  /** Some thread's log grew: the thread lists, whose states read off the logs. Folded as `resyncAll` is. */
  resyncThreadLists: () => void | Promise<unknown>
}

/**
 * Run `refetch` one at a time, however often it is asked for. An invalidation
 * cancels the refetch already in flight for the same query, and a busy feed
 * signals on every flush (120ms), so a refetch slower than that was cancelled by
 * the next signal and none ever landed: the header kept showing the state from
 * before Go or Stop until a reload, and a working thread sat on an old state
 * until its agent paused. Asks during a refetch instead mark it dirty, and
 * exactly one more runs once it settles, so the last change is still read by a
 * fetch that started after it.
 */
function oneAtATime(refetch: () => void | Promise<unknown>, gone: () => boolean): () => void {
  let running = false
  let again = false
  const ask = (): void => {
    if (running) {
      again = true
      return
    }
    const pending = refetch()
    if (!pending) return
    running = true
    let hold: ReturnType<typeof setTimeout> | undefined
    const held = new Promise<void>((resolve) => {
      hold = setTimeout(resolve, RESYNC_HOLD_MS)
    })
    void Promise.race([pending.catch(() => {}), held]).then(() => {
      clearTimeout(hold)
      running = false
      if (again && !gone()) {
        again = false
        ask()
      }
    })
  }
  return ask
}

/**
 * Open the stream and keep it honest. Returns a disposer.
 *
 * Split out of {@link useLiveSync} because the watchdog is the part with real
 * behaviour to test: it is driven entirely by `EventSource` frames, the clock
 * and window events, none of which need React.
 */
export function startLiveSync(handlers: LiveSyncHandlers): () => void {
  let source: EventSource | null = null
  /** Detaches the current source's listeners; paired with every `close()`. */
  let releaseSource: (() => void) | null = null
  let disposed = false
  /** Has any stream proved itself yet? Only a later `ready` is a reconnect. */
  let connectedBefore = false
  const gone = (): boolean => disposed
  const resyncAll = oneAtATime(handlers.resyncAll, gone)
  const resyncThreadLists = oneAtATime(handlers.resyncThreadLists, gone)
  const resyncGlobal = oneAtATime(handlers.resyncGlobal, gone)
  /** Each project's change since its last refetch started; a refetch takes it whole. */
  const changes = new Map<string, ProjectChange>()
  const projectResyncs = new Map<string, () => void>()
  const resyncProject = (projectId: string): void => {
    let ask = projectResyncs.get(projectId)
    if (!ask) {
      ask = oneAtATime(() => {
        const change = changes.get(projectId)
        if (!change) return undefined
        changes.delete(projectId)
        return handlers.resyncProject(change)
      }, gone)
      projectResyncs.set(projectId, ask)
    }
    ask()
  }
  const threadResyncs = new Map<string, () => void>()
  const resyncThread = (threadId: string): void => {
    let ask = threadResyncs.get(threadId)
    if (!ask) {
      ask = oneAtATime(() => handlers.resyncThread(threadId), gone)
      threadResyncs.set(threadId, ask)
    }
    ask()
  }

  const closeSource = (): void => {
    releaseSource?.()
    releaseSource = null
    source?.close()
    source = null
  }

  const connect = (): void => {
    if (disposed) return
    closeSource()
    // Liveness is earned by a frame, never assumed from an open socket — that
    // assumption is the whole bug. Queries read the module status to pick their
    // cadence, so this also re-arms fast polling for the length of the gap.
    setLiveStatus('connecting')
    lastFrameAt = Date.now()

    const s = new EventSource('/api/stream')
    source = s

    const onReady = (): void => {
      lastFrameAt = Date.now()
      setLiveStatus('live')
      // The first connect has nothing to catch up on: every query on screen was
      // just fetched by the page load itself, and resyncing here fetched each
      // list twice on every refresh (a-faster-web-app). Until this frame the
      // status read `connecting`, so the queries polled at the fast fallback.
      if (!connectedBefore) {
        connectedBefore = true
        return
      }
      // Reconnect resync: while the stream was down (server restart, laptop
      // asleep, network blip) signals were missed by definition. Refetch
      // everything once so the UI is correct without a page reload.
      resyncAll()
      handlers.resyncTranscript()
    }

    const onLive = (ev: Event): void => {
      lastFrameAt = Date.now()
      setLiveStatus('live')
      let signal: LiveSignal
      try {
        signal = JSON.parse((ev as MessageEvent<string>).data) as LiveSignal
      } catch {
        // Malformed frame: fall back to refreshing everything rather than
        // silently going stale.
        liveEpoch += 1
        resyncAll()
        return
      }
      if (signal.kind === 'transcript') handlers.resyncTranscript()
      else if (signal.kind === 'thread') {
        threadMoves.set(signal.threadId, (threadMoves.get(signal.threadId) ?? 0) + 1)
        resyncThread(signal.threadId)
        resyncThreadLists()
      } else if (foldSignal(changes, signal)) {
        resyncGlobal()
        resyncProject(signal.projectId!)
      } else {
        liveEpoch += 1
        resyncAll()
      }
    }

    // The server's idle heartbeat. It carries no news, so it invalidates
    // nothing — its whole job is to prove the pipe is still there.
    const onPing = (): void => {
      lastFrameAt = Date.now()
    }

    // `EventSource` reconnects on its own; this only reflects the gap in the
    // UI. The queries' `refetchInterval` keeps the app working meanwhile.
    const onError = (): void => {
      setLiveStatus(s.readyState === EventSource.CLOSED ? 'offline' : 'connecting')
    }

    s.addEventListener('ready', onReady)
    s.addEventListener('live', onLive)
    s.addEventListener('ping', onPing)
    s.addEventListener('error', onError)

    releaseSource = () => {
      s.removeEventListener('ready', onReady)
      s.removeEventListener('live', onLive)
      s.removeEventListener('ping', onPing)
      s.removeEventListener('error', onError)
    }
  }

  /**
   * Silence past the timeout means the socket is dead in a way `EventSource`
   * cannot report, so there is nothing to wait for: drop it and open a new one.
   * There is no forced-reconnect API — a fresh instance is the reconnect.
   */
  const checkPulse = (): void => {
    if (disposed || Date.now() - lastFrameAt <= PULSE_TIMEOUT_MS) return
    connect()
  }

  const watchdog = setInterval(checkPulse, WATCHDOG_INTERVAL_MS)

  // Background tabs get their timers throttled or suspended outright, so the
  // watchdog above cannot be relied on to have run while you were away — the
  // frozen-tab case is exactly the one it would miss. Returning to the tab, or
  // the network coming back, checks the pulse immediately instead.
  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') checkPulse()
  }
  window.addEventListener('focus', checkPulse)
  window.addEventListener('online', checkPulse)
  document.addEventListener('visibilitychange', onVisibilityChange)

  connect()

  return () => {
    disposed = true
    clearInterval(watchdog)
    window.removeEventListener('focus', checkPulse)
    window.removeEventListener('online', checkPulse)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    closeSource()
    // Queries read the module status to decide their poll cadence, so a
    // closed stream must never leave it reading `live`.
    setLiveStatus('connecting')
  }
}

/**
 * The tRPC routes the stream keeps current: everything `invalidateDbBacked` in
 * {@link useLiveSync} invalidates, plus the thread reads the `thread` signal
 * moves. Keep it in step with that list. A dotted entry is one procedure; a bare
 * one is a whole router.
 *
 * `project.newWorkBranch` is invalidated there and still left out: a `git
 * switch` in a terminal moves it with no event, so coming back must reread it.
 */
export const LIVE_COVERED_PATHS: readonly string[] = [
  'events',
  'feature.list',
  'feature.overview',
  'feature.get',
  'feature.driveInfo',
  'feature.readyDeclarations',
  'feature.sessions',
  'feature.driveScenarios',
  'feature.commitCount',
  'feature.mergeDelta',
  'thread.list',
  'thread.waitingQuestions',
  'thread.need',
  'thread.events',
  'worker.list',
  'thread.working',
  'worker.listLive',
  'worker.listProject',
  'notes',
  'projectNotes',
  'findings',
  'project.prep',
  'project.list',
  'project.projectSession',
  'project.conversations',
  'docs',
  'settings.get',
  'design.status',
  'design.list',
]

const LIVE_COVERED = new Set(LIVE_COVERED_PATHS)

/**
 * Does the stream keep this query current? Reads a tRPC query key (its first
 * element is the procedure path as an array) or the review artifact listing's
 * own key.
 */
export function liveCovers(queryKey: readonly unknown[]): boolean {
  const head = queryKey[0]
  if (head === REVIEW_ARTIFACTS_KEY) return true
  if (!Array.isArray(head) || head.length === 0) return false
  const path = head.map(String)
  return LIVE_COVERED.has(path[0] ?? '') || LIVE_COVERED.has(path.slice(0, 2).join('.'))
}

/**
 * The app's default `refetchOnWindowFocus` (a-faster-web-app decision 8). Coming
 * back to the tab used to refetch every list on screen, dozens of round trips
 * over a tunnel, for data the stream already pushed. A query the stream covers
 * now skips it while the stream is live; when the stream is down the old safety
 * net is back, and a query the stream does not cover keeps it always.
 */
export function refetchOnFocus(query: { queryKey: readonly unknown[] }): boolean {
  return getLiveStatus() !== 'live' || !liveCovers(query.queryKey)
}

/** How long a stream-covered list counts as just read, for a reader that mounts after it. */
export const JUST_READ_MS = 5000

/**
 * The app's default `staleTime`. A page load turns its readers on in waves:
 * the shell reads the lists, then the workspace mounts more readers of the same
 * lists once that data lands, or switches on readers that waited for an id,
 * and each of those refetched what had just arrived, so a refresh fetched lists
 * twice (a-faster-web-app review). A list the stream covers counts as fresh for
 * a few seconds after it was read. That only spares those mount-time rereads:
 * the stream's invalidations and the fallback poll ignore it.
 */
export function staleTimeOf(query: { queryKey: readonly unknown[] }): number {
  return liveCovers(query.queryKey) ? JUST_READ_MS : 0
}

/**
 * Mount once, at the app root. Returns the stream's connection state so the
 * shell can show that updates are flowing (or that it fell back to polling).
 */
export function useLiveSync(): LiveStatus {
  const utils = trpc.useUtils()
  // The review artifact listing is the one live surface that is not a tRPC
  // query (media wants plain HTTP), so it is invalidated through the client
  // directly rather than through `utils`. Needs no ref: the provider holds one
  // client for the app's lifetime, so this is the same object every render.
  const queryClient = useQueryClient()
  const status = useLiveStatus()

  // `utils` is a new proxy object each render; the effect must run exactly once
  // (a re-subscribe cycle would drop signals), so reach it through a ref.
  const utilsRef = useRef(utils)
  utilsRef.current = utils

  useEffect(() => {
    /**
     * Everything whose data is derived from the events table or the run state.
     * Deliberately an allowlist: `setup.doctor` shells out to probe the
     * machine, so a blanket invalidate would re-run real work on every signal.
     *
     * Settles once every refetch it started has, so the stream can hold the
     * next resync until then instead of cancelling them (see `startLiveSync`).
     */
    const invalidateDbBacked = (): Promise<unknown> => {
      const u = utilsRef.current
      const refetches: Promise<unknown>[] = []
      refetches.push(u.events.invalidate())
      refetches.push(u.feature.list.invalidate())
      refetches.push(u.feature.overview.invalidate())
      refetches.push(u.feature.get.invalidate())
      refetches.push(u.feature.driveInfo.invalidate())
      // A ready declaration. Old rounds are frozen history: nothing moves them.
      refetches.push(u.feature.readyDeclarations.invalidate())
      // The feature's sessions (`session.*` events and the `turn` signal).
      refetches.push(u.feature.sessions.invalidate())
      // The thread list (the sidebar's threads, the Conversations page): a
      // thread opened by `thread.new` or a launch is a `session.*` event.
      refetches.push(u.thread.list.invalidate())
      // The one queue of open questions, which reads off the same logs.
      refetches.push(u.thread.waitingQuestions.invalidate())
      // When an open chat's need began (`session.waiting`): it re-marks the chat seen.
      refetches.push(u.thread.need.invalidate())
      // The feature's workers (interactive-workers): every status change, start,
      // handback, land and drop is a `worker.*` event, and the sidebar's lanes,
      // the worker's header and the lead's handback cards read them; and the
      // project's own, a project drive's Scenarios worker; and every feature's
      // live workers, nested under their rows in the sidebar.
      refetches.push(u.worker.list.invalidate())
      refetches.push(u.worker.listLive.invalidate())
      refetches.push(u.worker.listProject.invalidate())
      // Every agent working on the machine (the sidebar foot): it moves at
      // every turn's start and end, which the `turn` signal carries.
      refetches.push(u.thread.working.invalidate())
      // The scenarios a drive can land on. A scenario chat commits a new file
      // and records the runner mid-drive (`scenario.*`, `settings.updated`), and
      // the Scenario menu and the Test drive picker have no poll of their own —
      // without this the scenario just made stayed off the menu until a reload.
      refetches.push(u.feature.driveScenarios.invalidate())
      // Test-drive notes: the review checklist is a live surface — a note added,
      // edited or sent has to show up at push speed, not on the 30s
      // safety poll.
      refetches.push(u.notes.invalidate())
      // Project notes: the rail's badge and the inbox are both counts of a pile
      // two writers add to — the capture popover on this screen, and a triaging
      // project session in a terminal beside it. A note jotted or triaged has to
      // move both on the same push.
      refetches.push(u.projectNotes.invalidate())
      // The review agent's findings: `finding.*` events arrive one per finding
      // AS the review reports them, and the fix wave that follows moves them
      // again — the review page's counts line and its open-defects list are only
      // honest if they move on the same push.
      refetches.push(u.findings.invalidate())
      // Findings carry the dry-run stamps the next-step bar warns on, and a
      // clean dry run stamps them mid-session — without this the warning would
      // outlive the run that disproved it until the next remount.
      refetches.push(u.project.prep.invalidate())
      refetches.push(u.project.list.invalidate())
      refetches.push(u.project.catchUp.invalidate())
      // Spec/plan documents — their text, and the size of the digest a burn
      // would hand every ticket off them. These queries have no polling interval
      // at all, so before push they only ever refreshed on remount — this is
      // what made an agent-written spec invisible until a page reload.
      refetches.push(u.docs.invalidate())
      // Settings, commit counts and the prep/project session rows: all of them
      // change under a running agent, and each one used to depend on its own
      // hardcoded interval (or on a remount) to notice.
      refetches.push(u.settings.get.invalidate())
      // The project's branch for new work is a settings write like any other, so
      // the orchestrator's top bar that names it moves on the same push.
      refetches.push(u.project.newWorkBranch.invalidate())
      refetches.push(u.feature.commitCount.invalidate())
      // The merge confirmation's "what lands" row is the same git read one step
      // further on (commits AND files), so it moves when the count does.
      refetches.push(u.feature.mergeDelta.invalidate())
      refetches.push(u.project.projectSession.invalidate())
      // Its conversation list marks which one is live, so an end moves it too.
      refetches.push(u.project.conversations.invalidate())
      // The design view's frame follows `design.server_started` / `_stopped`:
      // a server that idled out shows its stopped state on the same push.
      refetches.push(u.design.status.invalidate())
      // The design record (`design.*`): the cards, the Design list,
      // its approval meter and the new-item dots move on the same push.
      refetches.push(u.design.list.invalidate())
      // The review agent's walkthrough appears mid-burn, at the tail of a run
      // the human is already watching — so the player has to arrive on the same
      // push as everything else, not on a reload.
      refetches.push(queryClient.invalidateQueries({ queryKey: [REVIEW_ARTIFACTS_KEY] }))
      return Promise.allSettled(refetches)
    }

    /** Which project the cache says a feature belongs to, from the lists and features it holds. */
    const featureProjects = (): ((featureId: string) => string | undefined) => {
      const owner = new Map<string, string>()
      const note = (f: { id: string; projectId: string } | undefined): void => {
        if (f) owner.set(f.id, f.projectId)
      }
      for (const [, data] of queryClient.getQueriesData<FeatureListItem[]>({ queryKey: [['feature', 'list']] })) data?.forEach(note)
      for (const [, data] of queryClient.getQueriesData<{ active: FeatureListItem[] }>({ queryKey: [['feature', 'overview']] })) data?.active.forEach(note)
      for (const [, data] of queryClient.getQueriesData<{ feature: { id: string; projectId: string } }>({ queryKey: [['feature', 'get']] })) note(data?.feature)
      return (featureId) => owner.get(featureId)
    }

    /**
     * The project's feature list and overview (decision 4). A change that can
     * reshape them refetches them; otherwise only the moved rows are read and
     * swapped in, so a busy feature resends its own row, not the whole list.
     */
    const updateLists = async (change: ProjectChange): Promise<unknown> => {
      const u = utilsRef.current
      const input = { projectId: change.projectId }
      const work = listWork(change)
      if (work.kind === 'none') return undefined
      if (work.kind === 'overview') return u.feature.overview.invalidate(input)
      const refetchBoth = (): Promise<unknown> =>
        Promise.all([u.feature.list.invalidate(input), u.feature.overview.invalidate(input)])
      if (work.kind === 'refetch' || work.ids.length > 200) return refetchBoth()

      const holdsRow = (): boolean => {
        const overview = u.feature.overview.getData(input)
        return u.feature.list.getData(input) !== undefined || !!overview?.active.some((f) => work.ids.includes(f.id))
      }
      // Nothing on screen carries these rows (another project's feature that is not in flight).
      if (!holdsRow()) return work.overview ? u.feature.overview.invalidate(input) : undefined
      let rows: FeatureListItem[]
      try {
        rows = await u.client.feature.listRows.query({ projectId: change.projectId, ids: work.ids })
      } catch {
        return refetchBoth()
      }
      const refetches: Promise<unknown>[] = []
      // A full read already under way may have started before this change and
      // would overwrite the swapped row when it lands: refetch it instead.
      // tRPC's key: the procedure path, then its input and kind.
      const fetching = (procedure: string): boolean =>
        queryClient.isFetching({ queryKey: [['feature', procedure], { input, type: 'query' }] }) > 0
      const list = u.feature.list.getData(input)
      if (list) {
        const next = fetching('list') ? null : patchRows(list, rows)
        if (next) u.feature.list.setData(input, next)
        else refetches.push(u.feature.list.invalidate(input))
      }
      const overview = u.feature.overview.getData(input)
      if (overview) {
        const next = work.overview || fetching('overview') ? null : patchOverview(overview, rows)
        if (next) {
          if (next !== overview) u.feature.overview.setData(input, next)
        } else refetches.push(u.feature.overview.invalidate(input))
      }
      return Promise.all(refetches)
    }

    /** One project's change: the reads it moves, in one pass over the cache, and its lists. */
    const invalidateProject = (change: ProjectChange): Promise<unknown> => {
      const projectOf = featureProjects()
      return Promise.allSettled([
        queryClient.invalidateQueries({
          predicate: (query) => liveCovers(query.queryKey) && touches(query.queryKey, change, projectOf),
        }),
        updateLists(change),
      ])
    }

    // The machine-wide reads: every agent at work (the sidebar foot) and the
    // needs-you pings, each a cheap read any project's event or turn may move.
    const invalidateGlobal = (): Promise<unknown> =>
      Promise.all([utilsRef.current.thread.working.invalidate(), utilsRef.current.events.needsYou.invalidate()])

    // Partial input: `events` is keyed by its cursor too, and every cursor of
    // this thread is invalidated — only the one on screen is active to refetch.
    const invalidateThread = (threadId: string): Promise<unknown> => utilsRef.current.thread.events.invalidate({ threadId })
    // The thread lists, and the sidebar foot's working agents: a turn's start
    // and end are lines in its log, so they move with it.
    const invalidateThreadLists = (): Promise<unknown> =>
      Promise.all([
        utilsRef.current.thread.list.invalidate(),
        utilsRef.current.thread.working.invalidate(),
        // A question pushed, answered or removed is a line in its chat's log.
        utilsRef.current.thread.waitingQuestions.invalidate(),
      ])

    return startLiveSync({
      resyncAll: invalidateDbBacked,
      resyncProject: invalidateProject,
      resyncGlobal: invalidateGlobal,
      // No live burn transcript is served any more; the handler stays for the stream contract.
      resyncTranscript: () => undefined,
      resyncThread: invalidateThread,
      resyncThreadLists: invalidateThreadLists,
    })
  }, [])

  return status
}
