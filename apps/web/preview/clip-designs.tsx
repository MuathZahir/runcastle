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
import type { DesignEntry, ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals, type StreamSignal } from './clip-questions-stream'
import {
  APPROVED_TIMELINE,
  CHANGE_TIMELINE,
  CHANGED_LINE,
  DESIGN_PATH,
  FEATURE,
  LEAD,
  MODELS,
  OPENING,
  PASS_PORT,
  PROJECT_NAME,
  REPO_PATH,
  SHOWN_LINE,
  design,
  designNeed,
  featureFull,
  features,
  leadChat,
  teamEpic,
  type Beat,
} from './clip-designs-data'

/**
 * The page the designs clip is filmed on (scripts/social-studio): the whole
 * app, on pagekiln's sample data, with "Seats page" open while its lead waits
 * on the design it just showed. The design itself is the made-up Seats page
 * (clip-seats-design.html), served on the design pass-through's port by the
 * clip's prepare step. The app's real mutations do the rest, answered here as
 * the server would: the human's message starts the lead's change (its edit
 * updates the open design in place, as the dev server's hot update would), and
 * Approve hands the lead the server's own line and it starts building. Every
 * wait is a `setTimeout`, so the recorder's stopped clock drives it frame by frame.
 *
 *   window.__clip.ready     true once the chat is drawn
 *   window.__clip.changed   true once the lead's answer to the change is on screen
 *   window.__clip.approved  true once the lead has started building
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

// ---------------------------------------------------------------------------
// The lead's log, which grows, and the design's record.

const opened = Date.now()
const log: ThreadEvent[] = OPENING.map(([ago, body], i) => ({ ...body, i, at: opened - ago }) as ThreadEvent)
let ids = 0
let approved = false
let isNew = true
let report: DesignEntry['report'] = null

let eventId = 0
/** Push the signals a server write sends: the thread's, and a project-wide event. */
function signal(): void {
  pushSignals({ kind: 'thread', threadId: LEAD }, { kind: 'turn', sessionId: LEAD, projectId: PROJECT_ID, featureId: FEATURE.id })
  // No types: the app reads it as touching every read of the project, the design list among them.
  pushSignals({ kind: 'event', projectId: PROJECT_ID, eventId: ++eventId } as unknown as StreamSignal)
}

/** The dev server's hot update: the open design draws its new version in place. */
function hotUpdate(): void {
  for (const frame of document.querySelectorAll('iframe')) frame.contentWindow?.postMessage({ type: 'clip-hot-update', version: 2 }, '*')
}

/** Log one line, as the server does, and push the signals its write sends. */
function append(beat: Beat): void {
  const body: ThreadEventBody = beat.event
  const n = ++ids
  const filled =
    body.type === 'tool'
      ? { ...body, call: { ...body.call, id: body.call.id || `clip_c${n}` } }
      : body.type === 'agent_text'
        ? { ...body, messageId: body.messageId || `clip_m${n}` }
        : body
  log.push({ ...filled, i: log.length, at: Date.now() } as ThreadEvent)
  if (beat.hotUpdate) hotUpdate()
  signal()
}

const play = (timeline: Beat[]) => {
  for (const beat of timeline) setTimeout(() => append(beat), beat.at)
}

/** The last report a design frame sent, and which frame sent it. */
let shown: { from: MessageEventSource | null; state: string | null } = { from: null, state: null }
window.addEventListener('message', (e) => {
  const data = e.data as { type?: string; state?: string } | null
  if (data?.type === 'runcastle-design-report') shown = { from: e.source, state: data.state ?? null }
})
/** The open design is on screen at its Seat limit reached state. */
const limitShown = () => {
  const frame = document.querySelector('iframe')
  return !!frame?.contentWindow && frame.contentWindow === shown.from && shown.state === 'limit'
}

/**
 * Play the change: the lines before the edit on time, the edit once the open
 * design shows the limit warning it changes (a beat after it appears, when it
 * had to be waited for), and the lines after it at their spacing from there.
 */
function playChange(timeline: Beat[]): void {
  const hot = timeline.findIndex((b) => b.hotUpdate)
  play(timeline.slice(0, hot))
  const rest = timeline.slice(hot)
  const from = rest[0]!.at
  const go = (waited: boolean) => {
    if (!limitShown()) return void setTimeout(() => go(true), 50)
    const extra = waited ? 900 : 0
    for (const beat of rest) setTimeout(() => append(beat), beat.at - from + extra)
  }
  setTimeout(() => go(false), from)
}

const folded = () => foldThread(log, null)
const working = () => folded().state === 'working'
const need = () => (approved ? null : designNeed())
const rows = () => features({ working: working(), need: working() ? null : need() })
const featureRow = () => rows().find((f) => f.id === FEATURE.id)!
const designs = () => [design(approved ? 'approved' : 'waiting', isNew, report)]

/** `thread.send`, as the server's: the human's words go in the log, and the lead starts on the change. */
function send(input: unknown): { promptId: string } {
  const { text } = input as { text: string }
  const promptId = `p_human${++ids}`
  log.push({ type: 'prompt', id: promptId, source: 'human', text, i: log.length, at: Date.now() } as ThreadEvent)
  signal()
  playChange(CHANGE_TIMELINE)
  return { promptId }
}

/** `design.approve`, as the server's: the last waiting design, so the lead is told. */
function approve(): { approved: true } {
  approved = true
  signal()
  play(APPROVED_TIMELINE)
  return { approved: true }
}

// ---------------------------------------------------------------------------
// The story's flags.

const clip = { ready: false, changed: false, approved: false }
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

/** On the page's own clock: `key` turns true once `words` are drawn. */
function watchFor(key: keyof typeof clip, words: string): void {
  const look = () => {
    if (document.body.innerText.includes(words)) clip[key] = true
    else setTimeout(look, 16)
  }
  look()
}
watchFor('ready', SHOWN_LINE.slice(0, 30))
watchFor('changed', CHANGED_LINE.slice(0, 30))
const building = APPROVED_TIMELINE.find((b) => b.event.type === 'agent_text')!.event as { text: string }
watchFor('approved', building.text.slice(0, 30))

// ---------------------------------------------------------------------------
// The app's reads.

const fakes: TrpcFakes = withShell({
  project: { list: () => [pagekiln], drivePrerequisites: () => ({ missing: [] }) as never },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    get: () => featureFull(featureRow()),
    readyDeclarations: () => [] as never,
    driveInfo: () => null as never,
    sessions: () => [] as never,
    mergeDelta: () => ({ commits: 0, files: 0 }) as never,
    commitCount: () => ({ count: 0 }) as never,
  },
  worker: { listLive: () => [] as never, list: () => [] as never },
  docs: { read: () => ({ content: '' }) },
  findings: {
    listByFeature: () =>
      ({ findings: [], openDefects: [], carriedFindings: [], summary: { found: 0, fixed: 0, open: 0, observations: 0 } }) as never,
  },
  notes: { list: () => [] as never, delivery: () => ({ waitingSince: null, lastFailure: null }) as never },
  design: {
    status: () =>
      ({ running: true, passPort: PASS_PORT, url: `http://localhost:${PASS_PORT}`, lastPath: DESIGN_PATH, hasRecordedCommand: true, paneId: null }) as never,
    list: (input) => ({ designs: (input as { featureId: string }).featureId === FEATURE.id ? designs() : [] }) as never,
    seen: () => {
      isNew = false
      signal()
      return designs()[0] as never
    },
    report: (input) => {
      report = (input as { report: DesignEntry['report'] }).report
      return { ok: true } as never
    },
    heartbeat: () => ({ running: true }) as never,
    showPath: () => ({ ok: true }) as never,
    approve: () => approve() as never,
  },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    usage: () => ({ limits: [] }),
    need: () => null,
    entry: (input) => ((input as { threadId: string }).threadId === LEAD ? leadChat(folded().state, null, log.at(-1)!.at) : teamEpic()) as never,
    list: (input) => {
      const i = input as { featureId?: string; role?: string }
      if (i.featureId === FEATURE.id) return [leadChat(folded().state, working() ? null : need(), log.at(-1)!.at)] as never
      // The sidebar's epics.
      if (!i.featureId) return [teamEpic()] as never
      return [] as never
    },
    events: (input) => {
      const after = (input as { after?: number }).after ?? -1
      return { events: log.filter((e) => e.i > after) } as never
    },
    models: () => MODELS as never,
    working: () =>
      (working()
        ? [{ threadId: LEAD, role: 'lead', name: FEATURE.title, featureId: FEATURE.id, featureSlug: FEATURE.slug, featureTitle: FEATURE.title, projectId: PROJECT_ID, projectName: PROJECT_NAME, since: log.findLast((e) => e.type === 'turn_started')!.at }]
        : []) as never,
    seen: () => ({ ok: true }) as never,
    send: (input) => send(input) as never,
  },
  events: { list: () => [] as never },
} as TrpcFakes)

// The design pass-through's probe: the clip's design server is up.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/__runcastle/ping')) return Promise.resolve(new Response('ok'))
  return realFetch(input, init)
}

/**
 * `AppAt` clears storage as it mounts; the sidebar's width is written straight
 * after. `?sidebar=closed` (the tall cut's narrow window) starts with it folded.
 */
const params = new URLSearchParams(location.search)
const sidebarClosed = params.get('sidebar') === 'closed'
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', '272')
  // The design drawn at the panel's own width, so pagekiln reads at the size it is filmed.
  localStorage.setItem('runcastle.preview.width', 'fit')
  if (params.get('panel')) localStorage.setItem('runcastle.feature.panel', params.get('panel')!)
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
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes)) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <GlossaryProvider>
              <AppAt path={`/p/${PROJECT_ID}/f/${FEATURE.slug}`} />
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
