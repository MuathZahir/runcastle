import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { GlossaryProvider } from '../src/components/GlossaryDialog'
import { applyStoredTheme } from '../src/lib/theme'
import type { ThreadEvent } from '../src/lib/chat-thread'
import type { RouterOutputs } from '../src/lib/api'
import type { Involvement, ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals, type StreamSignal } from './clip-questions-stream'
import {
  EPIC,
  MODELS,
  NIGHT,
  OTHER_EPICS,
  OTHER_FEATURES,
  PLANNED,
  PLAN_TIMELINE,
  PROJECT_ID,
  PROJECT_NAME,
  REPO_PATH,
  planned,
  reviewWorker,
  teamEpic,
  type Stage,
} from './clip-involve-me-in-data'

/**
 * The page the Involve me in clip is filmed on (scripts/social-studio): the
 * whole app, on pagekiln's sample data, opening on the project's home. What
 * you type there goes through the app's real New chat start and send, which
 * this page's fakes answer; the orchestrator's turn arrives on the timeline in
 * clip-involve-me-in-data.ts and cuts four features, each at its level. The
 * created rows' pickers and the epic's "Set all 4 features to…" go through the
 * app's real involvement writes; setting the epic starts the sped-up night
 * (NIGHT). Writes the flow does not make are refused. Every wait is a
 * `setTimeout`, so the recorder's stopped clock drives it frame by frame.
 *
 *   window.__clip.planned   true once the orchestrator's turn has ended
 *   window.__clip.morning   true once the night is over
 */

applyStoredTheme()
installClipEventSource()
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element | null)?.closest?.('a[href]')) e.preventDefault()
  },
  true,
)

type Project = RouterOutputs['project']['list'][number]
const pagekiln = { ...project, name: PROJECT_NAME, repoPath: REPO_PATH, devCommand: 'bun run dev' } as Project

let eventId = 0
/** Push the signals a server write sends: the thread's, and a project-wide event. */
const signal = (threadId?: string) => {
  if (threadId) pushSignals({ kind: 'thread', threadId })
  // No types: the app reads it as touching every read of the project.
  pushSignals({ kind: 'event', projectId: PROJECT_ID, eventId: ++eventId } as unknown as StreamSignal)
}

// ---------------------------------------------------------------------------
// The epic chat, the four features and the night, as they move.

const log: ThreadEvent[] = []
let started: number | null = null
let working = false
const made = new Map<string, number>()
const levels = new Map<string, Involvement>(PLANNED.map((p) => [p.id, p.level]))
const stages = new Map<string, Stage>()
const reviews = new Map<string, number>()
let merged = 0

let messageN = 0
function append(body: ThreadEventBody, at = Date.now()): void {
  const filled = body.type === 'agent_text' && !body.messageId ? { ...body, messageId: `m_${++messageN}` } : body
  log.push({ ...filled, i: log.length, at } as ThreadEvent)
  if (body.type === 'turn_started') working = true
  if (body.type === 'turn_ended') working = false
}

/** `thread.send`: your message, then the orchestrator's turn on its timeline. */
function send(text: string): { promptId: string } {
  const at = Date.now()
  append({ type: 'model', model: MODELS.models[0]!.id, label: MODELS.models[0]!.label })
  append({ type: 'process', state: 'running' })
  append({ type: 'prompt', id: 'p_ask', text, source: 'human' })
  signal(EPIC)
  for (const beat of PLAN_TIMELINE)
    setTimeout(() => {
      if (beat.made) {
        made.set(beat.made, Date.now())
        stages.set(beat.made, 'working')
      }
      append(beat.event)
      if (beat.event.type === 'turn_ended') clip.planned = true
      signal(EPIC)
    }, beat.at)
  started = at
  return { promptId: 'p_ask' }
}

/** One step of the night: a review starts, a merge lands (and the epic hears of it), or the bill stops on you. */
function step(s: (typeof NIGHT)[number]): void {
  reviews.delete(s.featureId)
  if (s.to === 'review') {
    reviews.set(s.featureId, Date.now())
    stages.set(s.featureId, 'review')
  } else if (s.to === 'merged') {
    stages.set(s.featureId, 'merged')
    merged++
    const title = PLANNED.find((p) => p.id === s.featureId)!.title
    append(
      {
        type: 'prompt',
        id: `p_news_${s.featureId}`,
        source: 'runcastle',
        text: `[runcastle] ${s.featureId} merged into ${'epic/team-plans'}.`,
        display: { news: [{ featureId: s.featureId, title, events: [{ tone: 'done', words: 'Merged by runcastle' }] }] },
      },
      Date.now() - s.hoursAgo * 60 * 60_000,
    )
  } else {
    stages.set(s.featureId, 'needs')
  }
  signal(EPIC)
}

let night = false
/** `feature.setEpicInvolvement`: every open feature of the epic at `level`, and the night begins. */
function setAll(level: Involvement): void {
  for (const id of made.keys()) if (stages.get(id) !== 'merged') levels.set(id, level)
  signal()
  if (night) return
  night = true
  for (const s of NIGHT) setTimeout(() => step(s), s.at)
  setTimeout(() => (clip.morning = true), NIGHT.at(-1)!.at + 200)
}

const planRows = () =>
  [...made.entries()].map(([id, at]) => planned(id, stages.get(id) ?? 'working', levels.get(id)!, at)).reverse()
const rows = () => [...planRows(), ...OTHER_FEATURES]
const chats = () => [...(started !== null ? [teamEpic(made.size > 0, working ? 'working' : 'idle', started, merged)] : []), ...OTHER_EPICS]
const liveWorkers = () => [...reviews.entries()].map(([id, at]) => reviewWorker(id, at))

// ---------------------------------------------------------------------------
// The story's flags.

const clip = { planned: false, morning: false }
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

// ---------------------------------------------------------------------------
// The app's reads and the flow's writes.

const fakes: TrpcFakes = withShell({
  project: {
    list: () => [pagekiln],
    drivePrerequisites: () => ({ missing: [] }) as never,
    projectSession: () => null,
  },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    overview: () => ({ total: rows().length, shipped: 3 + merged, active: rows(), chatsNeedYou: 0, epicOffers: [], chatsWorking: false }) as never,
    driveInfo: () => null,
    driveScenarios: () => ({ scenarios: [], runnerConfigured: true, handedAtReady: false }) as never,
    setInvolvement: (input) => {
      const { featureId, level } = input as { featureId: string; level: Involvement }
      levels.set(featureId, level)
      signal()
      return { ok: true } as never
    },
    setEpicInvolvement: (input) => {
      setAll((input as { level: Involvement }).level)
      return { ok: true, changed: made.size - merged } as never
    },
  },
  worker: { listLive: () => liveWorkers() as never, list: () => [] as never, listProject: () => [] as never },
  projectNotes: { list: () => [] as never, openCount: () => 0 },
  notes: { list: () => [] as never, delivery: () => ({ waitingSince: null, lastFailure: null }) as never },
  design: { status: () => ({ running: false }) as never, list: () => ({ designs: [] }) as never },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    usage: () => ({ limits: [] }),
    need: () => null,
    list: (input) => {
      const i = input as { featureId?: string; projectId?: string }
      return (i.featureId ? [] : chats()) as never
    },
    entry: (input) => (chats().find((c) => c.id === (input as { threadId: string }).threadId) ?? null) as never,
    events: (input) => {
      const { threadId, after = -1 } = input as { threadId: string; after?: number }
      return { events: threadId === EPIC ? log.filter((e) => e.i > after) : [] } as never
    },
    models: () => MODELS as never,
    working: () => [] as never,
    seen: () => ({ ok: true }) as never,
    new: () => ({ threadId: EPIC }) as never,
    send: (input) => send((input as { text: string }).text) as never,
  },
  events: { list: () => [] as never },
} as TrpcFakes)

/** Every call the fakes do not answer, for the check before filming. */
const missing = new Set<string>()
const answer = fakeTrpcFetch('/api/trpc', fakes)
const trpcFetch: typeof fetch = async (input, init) => {
  const res = await answer(input, init)
  const body = (await res.clone().json()) as unknown
  for (const a of Array.isArray(body) ? body : [body]) {
    const path = (a as { error?: { data?: { path?: string } } }).error?.data?.path
    if (path) missing.add(path)
  }
  return res
}
;(window as unknown as { __missing: Set<string> }).__missing = missing

/**
 * `AppAt` clears storage as it mounts; the sidebar's width is written straight
 * after, with the new epic's features drawer and each feature's workers open,
 * so the night shows in the sidebar. `?sidebar=<px>` sets another width.
 */
const sidebarWidth = new URLSearchParams(location.search).get('sidebar') ?? '272'
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', sidebarWidth)
  localStorage.setItem('runcastle.preview.width', 'fit')
  localStorage.setItem(`runcastle.sidebar.epicDrawer:${EPIC}`, 'motion')
  for (const p of PLANNED) localStorage.setItem(`runcastle.sidebar.workersOpen:${p.id}`, '1')
}

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', trpcFetch) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <GlossaryProvider>
              <AppAt path={`/p/${PROJECT_ID}`} />
            </GlossaryProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

/** Put this page's address back once the app has read its own, so a reload comes back here. */
const previewAddress = location.pathname + location.search
setTimeout(() => window.history.replaceState(null, '', previewAddress), 1000)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
