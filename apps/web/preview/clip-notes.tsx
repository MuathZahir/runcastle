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
import { foldThread, type ThreadEvent } from '../src/lib/chat-thread'
import type { RouterOutputs } from '../src/lib/api'
import type { SlotDrive } from '../src/lib/use-project-drive'
import type { DriveScenario, ProjectNote, ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals, type StreamSignal } from './clip-questions-stream'
import {
  APP_URL,
  BRANCH,
  CREDITS,
  LEAD,
  MODELS,
  OPENING,
  PACKAGE,
  REPO_PATH,
  SCENARIOS,
  TIMELINE,
  WALKTHROUGH,
  ZERO,
  creditsFull,
  leadChat,
} from './clip-pixelpond-data'
import {
  AFTER_ROUTE,
  EARLIER_NOTES,
  LANDED_SCENARIO,
  OUTCOMES,
  PROJECT_ID,
  PROJECT_NAME,
  ROUTE_RESULT,
  ROUTING_ID,
  SHOT_URL,
  TRIAGE,
  TRIAGE_TIMELINE,
  epics,
  features,
  jotted,
  shotPng,
  triageChat,
} from './clip-notes-data'

/**
 * The page the notes clip is filmed on (scripts/social-studio): the whole app,
 * on pixelpond's sample data, driving "Buy credits when you run out" on its
 * Buy credits screen, where the $20 price wraps. Ctrl+J, a pasted screenshot
 * and Enter go through the app's real note capture, which this page's fakes
 * accept; View opens the project's Notes, Triage 3 opens a New chat whose
 * lines arrive on the timeline in clip-notes-data.ts, and Route answers as the
 * server does. Writes the flow does not make are refused. Every wait is a
 * `setTimeout`, so the recorder's stopped clock drives it frame by frame.
 *
 *   window.__clip.ready      true once the drive's app is on screen
 *   window.__clip.paste()    pastes the screenshot into the note being jotted
 *   window.__clip.proposed   true once the routing card has arrived
 *   window.__clip.cut        true once Credits has cut its two features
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
const pixelpond = { ...project, name: PROJECT_NAME, repoPath: REPO_PATH, devCommand: 'bun run dev' } as Project

let eventId = 0
/** Push the signals a server write sends: the thread's, and a project-wide event. */
const signal = (threadId?: string) => {
  if (threadId) pushSignals({ kind: 'thread', threadId })
  // No types: the app reads it as touching every read of the project.
  // (The stream helper's type names the two signals the other clips send; the app reads this one as the server's.)
  pushSignals({ kind: 'event', projectId: PROJECT_ID, eventId: ++eventId } as unknown as StreamSignal)
}

// ---------------------------------------------------------------------------
// The lead's chat: the test drive clip's, finished.

const opened = Date.now()
const fill = (body: ThreadEventBody, n: number): ThreadEventBody =>
  body.type === 'tool'
    ? { ...body, call: { ...body.call, id: body.call.id || `lead_c${n}` } }
    : body.type === 'agent_text'
      ? { ...body, messageId: body.messageId || `lead_m${n}` }
      : body
const leadLog: ThreadEvent[] = [
  ...OPENING.map(([ago, body]) => ({ body, at: opened - ago })),
  ...TIMELINE.map((beat) => ({ body: beat.event, at: opened - 5 * 60_000 + beat.at })),
].map(({ body, at }, i) => ({ ...fill(body, i), i, at }) as ThreadEvent)

// ---------------------------------------------------------------------------
// The drive: landed on 0 credits, the $20 price wrapping.

const drive = {
  featureId: CREDITS.id,
  holderLabel: `the test drive of ${BRANCH}`,
  purpose: 'human',
  branch: BRANCH,
  devPaneId: 'pane_dev',
  devUrl: APP_URL,
  devReady: true,
  devConfigured: true,
  state: 'serving',
  scenario: { file: ZERO.file, name: ZERO.name, status: 'landed', entryUrl: `${APP_URL}?scenario=${LANDED_SCENARIO}`, landingId: 'land_1' } as DriveScenario,
} as unknown as SlotDrive

// ---------------------------------------------------------------------------
// The notes, the triage chat and the features, as they move.

const notes: ProjectNote[] = [...EARLIER_NOTES]
const triageLog: ThreadEvent[] = []
let triage: { state: 'working' | 'waiting' | 'idle'; at: number } | null = null
let routed = false
let stage: 'before' | 'routed' | 'cut' = 'before'
let routedAt = 0

function triageAppend(body: ThreadEventBody): void {
  triageLog.push({ ...body, i: triageLog.length, at: Date.now() } as ThreadEvent)
  if (triage) triage.state = foldThread(triageLog, null).state === 'working' ? 'working' : routed ? 'idle' : 'waiting'
  if (body.type === 'routing_proposed') clip.proposed = true
  signal(TRIAGE)
}

/** `project.talkToProject` with `purpose: 'triage'`: a New chat holding the open notes. */
function talkToProject(): { sessionId: string; resumed: boolean } {
  if (!triage) {
    triage = { state: 'working', at: Date.now() }
    for (const beat of TRIAGE_TIMELINE) setTimeout(() => triageAppend(beat.event), beat.at)
  }
  return { sessionId: TRIAGE, resumed: false }
}

/** `thread.route`: every note triaged, the quick feature made, the routed chat hidden; Credits cuts its two a moment later. */
function route(): typeof ROUTE_RESULT {
  if (!routed) {
    routed = true
    routedAt = Date.now()
    for (const n of notes) {
      const o = OUTCOMES[n.id]
      if (o) Object.assign(n, { status: 'triaged', outcome: o.outcome, updatedAt: routedAt, ...(o.featureId ? { featureId: o.featureId } : {}) })
    }
    stage = 'routed'
    setTimeout(() => triageAppend({ type: 'routing_done', routingId: ROUTING_ID, routed: ROUTE_RESULT.routed }))
    setTimeout(() => {
      stage = 'cut'
      clip.cut = true
      signal(TRIAGE)
    }, AFTER_ROUTE.epicCuts)
  }
  return ROUTE_RESULT
}

const rows = () => features(stage, routedAt)
const creditsRow = () => rows().find((f) => f.id === CREDITS.id)!
const chats = () => [
  ...(triage && !routed ? [triageChat(triage.state, triage.state === 'waiting', triage.at)] : []),
  ...epics(routed),
]

// ---------------------------------------------------------------------------
// The story's flags, and the paste.

let png: File | null = null
const clip = {
  ready: false,
  proposed: false,
  cut: false,
  /** Paste the screenshot into the open note, as Ctrl+V of a copied picture does. */
  paste(): void {
    const field = document.querySelector('textarea[aria-label="what did you just notice?"]')
    if (!field || !png) throw new Error('paste: no note open, or no picture yet')
    const data = new DataTransfer()
    data.items.add(png)
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  },
}
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

void shotPng().then((file) => {
  png = file
  const look = () => {
    const frame = document.querySelector('iframe')
    if (frame?.contentDocument?.body?.classList.contains('wraps')) clip.ready = true
    else setTimeout(look, 50)
  }
  look()
})

// ---------------------------------------------------------------------------
// The app's reads and the flow's writes.

const fakes: TrpcFakes = withShell({
  project: {
    list: () => [pixelpond],
    drivePrerequisites: () => ({ missing: [] }) as never,
    talkToProject: () => talkToProject() as never,
    projectSession: () => null,
  },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    overview: () => ({ total: rows().length, shipped: 0, active: rows(), chatsNeedYou: 0, epicOffers: [], chatsWorking: false }) as never,
    get: () => creditsFull(creditsRow()),
    readyDeclarations: () =>
      [{ id: 'rd1', featureId: CREDITS.id, runId: null, scenario: ZERO.name, scenarios: null, createdAt: opened - 4 * 60_000 }] as never,
    driveInfo: () => drive as never,
    driveScenarios: () => ({ scenarios: SCENARIOS, runnerConfigured: true, handedAtReady: true }) as never,
    sessions: () => [] as never,
    mergeDelta: () => ({ commits: 0, files: 0 }) as never,
    commitCount: () => ({ count: 0 }) as never,
  },
  worker: { listLive: () => [] as never, list: () => [] as never, listProject: () => [] as never },
  docs: { read: () => ({ content: '' }) },
  findings: {
    listByFeature: () =>
      ({ findings: [], openDefects: [], carriedFindings: [], summary: { found: 0, fixed: 0, open: 0, observations: 0 } }) as never,
  },
  notes: { list: () => [] as never, delivery: () => ({ waitingSince: null, lastFailure: null }) as never },
  projectNotes: {
    list: () => notes.map((n) => ({ ...n })),
    openCount: () => notes.filter((n) => n.status === 'open').length,
    add: (input) => {
      const note = jotted((input as { text: string }).text, Date.now())
      notes.push(note)
      signal()
      return note as never
    },
  },
  design: { status: () => ({ running: false }) as never, list: () => ({ designs: [] }) as never },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    usage: () => ({ limits: [] }),
    need: () => null,
    list: (input) => {
      const i = input as { featureId?: string; projectId?: string }
      if (i.featureId) return (i.featureId === CREDITS.id ? [leadChat('idle', null, leadLog.at(-1)!.at)] : []) as never
      return chats() as never
    },
    entry: (input) => (chats().find((c) => c.id === (input as { threadId: string }).threadId) ?? null) as never,
    events: (input) => {
      const { threadId, after = -1 } = input as { threadId: string; after?: number }
      const log = threadId === LEAD ? leadLog : threadId === TRIAGE ? triageLog : []
      return { events: log.filter((e) => e.i > after) } as never
    },
    models: () => MODELS as never,
    working: () => [] as never,
    seen: () => ({ ok: true }) as never,
    route: () => route() as never,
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

// The review package, its walkthrough and the note's picture go over plain fetch.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  // The picture's upload also lives under /api/reviews/, so it is matched first.
  if (init?.method === 'POST' && url.includes('/screenshot')) {
    const note = notes.find((n) => url.includes(n.id))
    if (note) note.screenshotUrl = SHOT_URL
    return Promise.resolve(new Response(null, { status: 204 }))
  }
  if (url.includes('/package.json')) return Promise.resolve(Response.json(PACKAGE))
  if (url.includes('/api/reviews/')) return Promise.resolve(Response.json([WALKTHROUGH]))
  return realFetch(input, init)
}

/**
 * `AppAt` clears storage as it mounts; the sidebar's width is written straight
 * after. `?sidebar=closed` (the tall cut's narrow window) starts with it folded.
 */
const sidebarClosed = new URLSearchParams(location.search).get('sidebar') === 'closed'
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', '272')
  localStorage.setItem('runcastle.preview.width', 'fit')
  if (sidebarClosed) localStorage.setItem('runcastle.sidebar.collapsed', '1')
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
              <AppAt path={`/p/${PROJECT_ID}/f/${CREDITS.slug}/drive`} />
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
