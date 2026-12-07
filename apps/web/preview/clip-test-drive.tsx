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
import type { DriveScenario, ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals } from './clip-questions-stream'
import {
  APP_URL,
  BRANCH,
  CLOSING_LINE,
  FEATURE,
  DRIVE_STEPS,
  LEAD,
  MODELS,
  OPENING,
  PACKAGE,
  PROJECT_NAME,
  REPO_PATH,
  SCENARIOS,
  SEED_OUTPUT,
  TIMELINE,
  WALKTHROUGH,
  DECLINED,
  featureFull,
  features,
  leadChat,
  readyNeed,
  type Beat,
} from './clip-renewal-data'

/**
 * The page the test drive clip is filmed on (scripts/social-studio): the whole
 * app, on pagekiln's sample data, with "Update the card when a renewal fails" open
 * while its review runs. Nothing moves until `window.__clip.start()`; then the
 * review finishes on the timeline in clip-renewal-data.ts, the lead shows its
 * package, and the feature turns Ready to test. "Drive this" on a scenario calls
 * the app's real mutation, which this page's fake accepts: the drive starts,
 * the scenario sets pagekiln up line by line, and the drive lands on the
 * made-up app (clip-renewal-app.html) at that state. Every wait is a
 * `setTimeout`, so the recorder's stopped clock drives it frame by frame.
 *
 *   window.__clip.start()   starts the story (once)
 *   window.__clip.done      true once the lead's closing line is on screen
 *   window.__clip.landed    true once the drive has landed on its scenario
 *   window.__clip.ready     true once the chat is drawn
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
// The lead's log, which grows, and the feature's state.

const opened = Date.now()
const log: ThreadEvent[] = OPENING.map(([ago, body], i) => ({ ...body, i, at: opened - ago }) as ThreadEvent)
let ids = 0
let readySince: number | null = null

const signal = () =>
  pushSignals({ kind: 'thread', threadId: LEAD }, { kind: 'turn', sessionId: LEAD, projectId: PROJECT_ID, featureId: FEATURE.id })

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
  if (beat.ready) readySince = Date.now()
  log.push({ ...filled, i: log.length, at: Date.now() } as ThreadEvent)
  signal()
}

const folded = () => foldThread(log, null)
const need = () => (readySince === null ? null : readyNeed(readySince))
// Its review is at work until the lead shows the package.
const rows = () => features({ working: readySince === null || folded().state === 'working', need: need() })
const featureRow = () => rows().find((f) => f.id === FEATURE.id)!

// ---------------------------------------------------------------------------
// The drive.

let drive: SlotDrive | null = null

const serving = {
  featureId: FEATURE.id,
  holderLabel: `the test drive of ${BRANCH}`,
  purpose: 'human',
  branch: BRANCH,
  devPaneId: 'pane_dev',
  devUrl: APP_URL,
  devReady: true,
  devConfigured: true,
  state: 'serving',
} as unknown as SlotDrive

function setDrive(next: SlotDrive | null): void {
  drive = next
  signal()
}

/** `feature.testDrive` start, as the server's: the slot is taken at once, then the app starts and the scenario runs. */
function testDrive(input: unknown): { ok: true; branch: string } {
  const { scenario } = input as { action: 'start' | 'stop'; scenario?: string }
  const picked = SCENARIOS.find((s) => s.file === scenario) ?? DECLINED
  const slug = picked.file.split('/').at(-1)!.replace(/\.ts$/, '')
  setTimeout(() => setDrive({ ...serving, state: 'starting', devUrl: undefined, devReady: false } as SlotDrive))
  SEED_OUTPUT.forEach((_, i) => {
    setTimeout(
      () => {
        const running: DriveScenario = { file: picked.file, name: picked.name, status: 'running', output: SEED_OUTPUT.slice(0, i + 1).join('\n') }
        setDrive({ ...serving, scenario: running })
      },
      DRIVE_STEPS.starting + i * DRIVE_STEPS.seedLine,
    )
  })
  setTimeout(
    () => {
      const landed: DriveScenario = { file: picked.file, name: picked.name, status: 'landed', entryUrl: `${APP_URL}?scenario=${slug}`, landingId: 'land_1' }
      setDrive({ ...serving, scenario: landed })
      clip.landed = true
    },
    DRIVE_STEPS.starting + SEED_OUTPUT.length * DRIVE_STEPS.seedLine,
  )
  return { ok: true, branch: BRANCH }
}

// ---------------------------------------------------------------------------
// The story.

let resolveDone: () => void = () => undefined
const clip = {
  started: false,
  ready: false,
  done: false,
  landed: false,
  finished: new Promise<void>((r) => (resolveDone = r)),
  start(): void {
    if (clip.started) return
    clip.started = true
    for (const beat of TIMELINE) setTimeout(() => append(beat), beat.at)
    watchForEnd()
  },
}
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

/** On the page's own clock: the closing line is drawn once its first words are in the chat. */
function watchForEnd(): void {
  const words = CLOSING_LINE.slice(0, 40)
  const look = () => {
    if (document.body.innerText.includes(words)) {
      clip.done = true
      resolveDone()
      return
    }
    setTimeout(look, 16)
  }
  look()
}

/** The chat is drawn once the agent's opening words are. */
const opening = (OPENING.find(([, b]) => b.type === 'agent_text')?.[1] as { text: string }).text.slice(0, 30)
const readyCheck = () => {
  if (document.body.innerText.includes(opening)) clip.ready = true
  else setTimeout(readyCheck, 50)
}
readyCheck()

// ---------------------------------------------------------------------------
// The app's reads.

const fakes: TrpcFakes = withShell({
  project: { list: () => [pagekiln], drivePrerequisites: () => ({ missing: [] }) as never },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    get: () => featureFull(featureRow()),
    readyDeclarations: () =>
      (readySince === null ? [] : [{ id: 'rd1', featureId: FEATURE.id, runId: null, scenario: DECLINED.name, scenarios: null, createdAt: readySince }]) as never,
    driveInfo: () => drive as never,
    driveScenarios: () => ({ scenarios: SCENARIOS, runnerConfigured: true, handedAtReady: true }) as never,
    testDrive,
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
  design: { status: () => ({ running: false }) as never },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    list: (input) => {
      const i = input as { featureId?: string }
      if (i.featureId !== FEATURE.id) return [] as never
      return [leadChat(folded().state, need(), log.at(-1)!.at)] as never
    },
    events: (input) => {
      const after = (input as { after?: number }).after ?? -1
      return { events: log.filter((e) => e.i > after) } as never
    },
    models: () => MODELS as never,
    working: () =>
      (folded().state === 'working'
        ? [{ threadId: LEAD, role: 'lead', name: FEATURE.title, featureId: FEATURE.id, featureSlug: FEATURE.slug, featureTitle: FEATURE.title, projectId: PROJECT_ID, projectName: PROJECT_NAME, since: log.findLast((e) => e.type === 'turn_started')!.at }]
        : []) as never,
    seen: () => ({ ok: true }) as never,
  },
  events: { list: () => [] as never },
} as TrpcFakes)

// The review package and its walkthrough are read over plain fetch.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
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
  // The drive's frame fills its pane, so pagekiln reads at the size it is filmed.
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
