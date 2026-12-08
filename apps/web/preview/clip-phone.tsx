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
import { LINK_OFF, LINK_ON, PHONE_SIZE, TURN_ON_MS } from './clip-phone-data'

/**
 * The page the phone clip is filmed on (scripts/social-studio): the whole app
 * twice, on pagekiln's sample data, where "Seats page" waits on the design its
 * lead just showed (the designs clip's sample, which this clip continues).
 *
 * The page itself is the desktop app at that feature; the clip opens Settings
 * on it, where "On your phone" turns the private link on (a made-up address,
 * clip-phone-data.ts). In a frame of the phone's size (`?cut=wide|tall` picks
 * it, PHONE_SIZE) the same page runs again as `?inner=phone`: the app there
 * sees a phone's screen and takes its real phone layout, on the project's list.
 * `__clip.toPhone()` lays the frame over the desktop, scaled to fill the
 * window (the tall cut) or the window's height (the wide cut, whose
 * composition shows just the frame, in a phone-shaped rounded frame).
 *
 * On the phone the app's real mutations do the rest, answered as the server
 * would: Approve hands the lead the server's own line and it starts building.
 * Every wait is a `setTimeout`, so the recorder's stopped clock drives it frame
 * by frame, in the frame too.
 *
 *   window.__clip.ready       true once the desktop is drawn and the phone has its list
 *   window.__clip.toPhone()   cuts to the phone
 *
 * and in the phone's frame:
 *
 *   window.__clip.ready       true once the list is drawn
 *   window.__clip.approved    true once the lead has started building
 */

const params = new URLSearchParams(location.search)
/** This page's own path, before the app puts its address in its place. */
const pagePath = location.pathname
const isPhone = params.get('inner') === 'phone'
const cut = params.get('cut') === 'tall' ? 'tall' : 'wide'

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
// The lead's log, which grows once the design is approved, and the design's record.

const opened = Date.now()
const log: ThreadEvent[] = OPENING.map(([ago, body], i) => ({ ...body, i, at: opened - ago }) as ThreadEvent)
let ids = 0
let approved = false
let isNew = true
let report: DesignEntry['report'] = null
let link = LINK_OFF

let eventId = 0
/** Push the signals a server write sends: the thread's, and a project-wide event. */
function signal(): void {
  pushSignals({ kind: 'thread', threadId: LEAD }, { kind: 'turn', sessionId: LEAD, projectId: PROJECT_ID, featureId: FEATURE.id })
  // No types: the app reads it as touching every read of the project, the design list among them.
  pushSignals({ kind: 'event', projectId: PROJECT_ID, eventId: ++eventId } as unknown as StreamSignal)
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
  signal()
}

const folded = () => foldThread(log, null)
const working = () => folded().state === 'working'
const need = () => (approved ? null : designNeed())
const rows = () => features({ working: working(), need: working() ? null : need() })
const featureRow = () => rows().find((f) => f.id === FEATURE.id)!
const designs = () => [design(approved ? 'approved' : 'waiting', isNew, report)]

/** `design.approve`, as the server's: the last waiting design, so the lead is told. */
function approve(): { approved: true } {
  approved = true
  signal()
  for (const beat of APPROVED_TIMELINE) setTimeout(() => append(beat), beat.at)
  return { approved: true }
}

// ---------------------------------------------------------------------------
// The story's flags.

const clip = {
  ready: false,
  approved: false,
  /** The desktop page only: lay the phone's frame over the desktop. */
  toPhone: () => {},
}
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

/** On the page's own clock: `check()` turns true, then `then()` runs. */
function when(check: () => boolean, then: () => void): void {
  const look = () => (check() ? then() : setTimeout(look, 16))
  look()
}
const drawn = (words: string) => () => document.body.innerText.includes(words)
const building = APPROVED_TIMELINE.find((b) => b.event.type === 'agent_text')!.event as { text: string }

if (isPhone) {
  // The list is up once the Seats page's row is.
  when(drawn(FEATURE.title), () => (clip.ready = true))
  when(drawn(building.text.slice(0, 30)), () => (clip.approved = true))
} else {
  when(drawn(SHOWN_LINE.slice(0, 30)), () => {
    // The phone's frame loads once the desktop has settled: both share this origin's storage.
    const frame = mountPhone()
    const inner = () => (frame.contentWindow as (Window & { __clip?: typeof clip }) | null)?.__clip
    when(() => !!inner()?.ready, () => (clip.ready = true))
  })
}

/**
 * The phone: this page again, as `?inner=phone`, in a frame of the phone's
 * size, hidden over the desktop until the cut. Scaled to fit the window, so
 * the app inside still lays out at the phone's own size.
 */
function mountPhone(): HTMLIFrameElement {
  const size = PHONE_SIZE[cut]
  const scale = Math.min(innerWidth / size.w, innerHeight / size.h)
  const cover = document.createElement('div')
  cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;visibility:hidden;background:var(--color-canvas, #0b0d12)'
  const frame = document.createElement('iframe')
  frame.id = 'phone'
  frame.title = 'The phone'
  frame.src = `${pagePath}?inner=phone`
  frame.style.cssText = [
    'position:absolute',
    'border:0',
    `width:${size.w}px`,
    `height:${size.h}px`,
    `left:${(innerWidth - size.w * scale) / 2}px`,
    `top:${(innerHeight - size.h * scale) / 2}px`,
    'transform-origin:0 0',
    `transform:scale(${scale})`,
  ].join(';')
  cover.append(frame)
  document.body.append(cover)
  clip.toPhone = () => {
    cover.style.visibility = 'visible'
  }
  return frame
}

// ---------------------------------------------------------------------------
// The app's reads, and the writes the clip makes.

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
  phoneLink: {
    status: () => link,
    turnOn: () => (link = LINK_ON),
  },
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
  },
  events: { list: () => [] as never },
} as TrpcFakes)

/** The server's answers, with Turn on taking its time as Tailscale does. */
const answers = fakeTrpcFetch('/api/trpc', fakes)
const api: typeof fetch = (input, init) =>
  String(input instanceof Request ? input.url : input).includes('phoneLink.turnOn')
    ? new Promise<void>((done) => setTimeout(done, TURN_ON_MS)).then(() => answers(input, init))
    : answers(input, init)

// The design pass-through's probe: the clip's design server is up.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/__runcastle/ping')) return Promise.resolve(new Response('ok'))
  return realFetch(input, init)
}

/** `AppAt` clears storage as it mounts; the sidebar's width is written straight after. */
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', '272')
}

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', api) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <GlossaryProvider>
              {/* The phone lands on the project's list; the desktop stands on the feature. */}
              <AppAt path={isPhone ? `/p/${PROJECT_ID}` : `/p/${PROJECT_ID}/f/${FEATURE.slug}`} />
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
