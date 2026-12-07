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
import { PREVIEW_WIDTH_KEY } from '../src/lib/preview-width'
import { PANEL_SHARE } from '../src/components/workspace/FeaturePanel'
import type { RouterOutputs } from '../src/lib/api'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import {
  DRIVE_NOTE,
  DRIVE_STARTED_AT,
  OPEN_NOTES,
  ORCH_CHATS,
  ORCH_LOG,
  PROJECT_NAME,
  REPO_PATH,
  REMIND,
  TAGS,
  TAGS_PACKAGE,
  featureChats,
  features,
  involveLog,
  remindChats,
  remindFeatures,
  remindFull,
  remindLog,
  tagsDeclarations,
  tagsDesigns,
  tagsFull,
  tagsLog,
  workers,
  type TagsStage,
} from './readme-shots-data'

/**
 * The README's pictures (site/assets/screens/*.png): the whole app on the
 * shiplog sample data, one state per `?shot=` — tickets (the agent saying
 * what it will build), questions (the agent asking while it works), involve
 * (the "Involve me in" levels), design (a design waiting for approval), build
 * (its workers at work), review, project-chat, drive, note, project. States behind a click (the drive, the Notes panel,
 * the Ctrl+J note) are reached by clicking in the capture script
 * (readme-shots-capture.mjs), as a person would. The drive's app is readme-shiplog.html, served
 * on its own port (http://localhost:4600), which also stands in for the design
 * pass-through (readme-shiplog-design.html) and serves the review's walkthrough. A dead end on purpose: links do
 * nothing, and every write is refused.
 */

applyStoredTheme()
installSilentEventSource()
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element | null)?.closest?.('a[href]')) e.preventDefault()
  },
  true,
)

const SHIPLOG_URL = 'http://localhost:4600/'
/** The capture script's server stands in for the design pass-through too: it serves the tags design. */
const PASS_PORT = 4600

type Project = RouterOutputs['project']['list'][number]
const demo = {
  ...project,
  name: PROJECT_NAME,
  repoPath: REPO_PATH,
  devCommand: 'bun run dev',
  driveSetupCommand: 'bun run db:reset',
} as Project

const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }

const shot = new URLSearchParams(location.search).get('shot') ?? 'tickets'

const projectDrive = {
  projectDrive: true,
  projectId: PROJECT_ID,
  purpose: 'test-drive',
  holderLabel: 'a test drive of main',
  branch: 'main',
  commit: '950d42c',
  devPaneId: 'pane_dev',
  devUrl: SHIPLOG_URL,
  devReady: true,
  devConfigured: true,
  state: 'serving',
  startedAt: DRIVE_STARTED_AT,
}

interface Shot {
  path: string
  /** The panel view to land on, for a feature page. */
  view?: { featureId: string; view: string }
  fakes: TrpcFakes
}

function featureFakes(stage: TagsStage, involve = false): TrpcFakes {
  return featurePage({
    full: tagsFull(stage),
    list: features(stage),
    chats: featureChats(stage),
    logs: { tags_main: involve ? involveLog() : tagsLog(stage), c1: ORCH_LOG },
    workers: workers(stage),
    declarations: tagsDeclarations(stage),
    designs: stage === 'design' ? tagsDesigns() : involve ? tagsDesigns('approved') : [],
  })
}

/** Evening reminder's page: its lead at work, asking as it goes. */
function questionsFakes(): TrpcFakes {
  return featurePage({
    full: remindFull(),
    list: remindFeatures(),
    chats: remindChats(),
    logs: { remind_main: remindLog(), c1: ORCH_LOG },
    workers: workers('workers'),
    declarations: [],
    designs: [],
  })
}

function featurePage(page: {
  full: ReturnType<typeof tagsFull>
  list: ReturnType<typeof features>
  chats: ReturnType<typeof featureChats>
  logs: Record<string, unknown[]>
  workers: ReturnType<typeof workers>
  declarations: unknown[]
  designs: ReturnType<typeof tagsDesigns>
}): TrpcFakes {
  const { full, chats, logs } = page
  const all = page.workers
  return withShell({
    project: { list: () => [demo] },
    feature: {
      list: () => page.list,
      get: () => full,
      readyDeclarations: () => page.declarations as never,
      driveInfo: () => null,
      driveScenarios: () => ({ scenarios: [], runnerConfigured: false }) as never,
      sessions: () => [] as never,
      mergeDelta: () => ({ commits: 9, files: 14 }) as never,
      commitCount: () => ({ count: 9 }) as never,
    },
    worker: {
      listLive: () => all.filter((w) => w.status === 'working') as never,
      list: (input) => all.filter((w) => w.featureId === (input as { featureId: string }).featureId) as never,
    },
    docs: { read: () => ({ content: '' }) },
    findings: {
      listByFeature: () =>
        ({ findings: [], openDefects: [], carriedFindings: [], summary: { found: 0, fixed: 0, open: 0, observations: 0 } }) as never,
    },
    notes: { list: () => [] as never, delivery: () => null as never },
    design: {
      status: () =>
        (page.designs.length
          ? { running: true, passPort: PASS_PORT, url: 'http://localhost:4610', lastPath: page.designs[0]!.path, hasRecordedCommand: true, paneId: null }
          : { running: false }) as never,
      list: () => ({ designs: page.designs }) as never,
    },
    settings: { get: () => ({ fields: [] }) as never },
    thread: {
      list: (input) => {
        const i = input as { featureId?: string; projectId?: string }
        return (i.featureId ? (chats[i.featureId] ?? []) : ORCH_CHATS) as never
      },
      view: () => IDLE as never,
      events: (input) => ({ events: logs[(input as { threadId: string }).threadId] ?? [] }) as never,
      models: () => MODELS as never,
    },
    events: { list: () => [] as never },
    projectNotes: { openCount: () => 3, list: () => OPEN_NOTES },
  } as TrpcFakes)
}

function orchestratorFakes(withDrive: boolean): TrpcFakes {
  const notes = withDrive ? [DRIVE_NOTE, ...OPEN_NOTES] : OPEN_NOTES
  return withShell({
    project: { list: () => [demo] },
    feature: {
      list: () => features(null),
      driveInfo: () => (withDrive ? projectDrive : null) as never,
      driveScenarios: () => ({ scenarios: [], runnerConfigured: false }) as never,
    },
    worker: {
      listLive: () => workers(null).filter((w) => w.status === 'working') as never,
      list: (input) => workers(null).filter((w) => w.featureId === (input as { featureId: string }).featureId) as never,
    },
    thread: {
      list: () => ORCH_CHATS as never,
      view: () => IDLE as never,
      events: (input) => ({ events: (input as { threadId: string }).threadId === 'c1' ? ORCH_LOG : [] }) as never,
      models: () => MODELS as never,
    },
    projectNotes: {
      openCount: () => notes.filter((n) => n.status === 'open').length,
      list: () => notes,
    },
    notes: { list: () => [] as never, delivery: () => ({ waitingSince: null, lastFailure: null }) as never },
  } as TrpcFakes)
}

const SHOTS: Record<string, () => Shot> = {
  // The file names stay the README's: tickets.png is the plan moment now, build.png the workers'.
  tickets: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('plan') }),
  questions: () => ({ path: `/p/${PROJECT_ID}/f/${REMIND.slug}`, fakes: questionsFakes() }),
  involve: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('plan', true) }),
  design: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('design') }),
  build: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('workers') }),
  review: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('review') }),
  note: () => ({ path: `/p/${PROJECT_ID}/f/${TAGS.slug}`, fakes: featureFakes('workers') }),
  'project-chat': () => ({ path: `/p/${PROJECT_ID}/chat?thread=c1`, fakes: orchestratorFakes(false) }),
  project: () => ({ path: `/p/${PROJECT_ID}/conversations`, fakes: orchestratorFakes(false) }),
  drive: () => ({ path: `/p/${PROJECT_ID}/chat?thread=c1`, fakes: orchestratorFakes(true) }),
}

const current = (SHOTS[shot] ?? SHOTS.tickets!)()

/** The review's recording, as the review route lists it; the capture script records and serves the video. */
const WALKTHROUGH = {
  ticketId: TAGS_PACKAGE.ticketId,
  seq: null,
  passKind: 'review',
  reviewMode: 'drive',
  reviewVerdict: 'verified',
  reviewVerdictReason: null,
  reviewedCommit: 'a41c9e2',
  completedAt: Date.now() - 9 * 60_000,
  landedSince: 0,
  hasVideo: true,
  videoUrl: `${SHIPLOG_URL}walkthrough.webm`,
  gateRun: null,
}

// The review package and its walkthrough are read over plain fetch.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/package.json')) return Promise.resolve(Response.json(TAGS_PACKAGE))
  if (url.includes('/api/reviews/')) return Promise.resolve(Response.json([WALKTHROUGH]))
  // The design pass-through's probe: the capture script's server is up.
  if (url.includes('/__runcastle/ping')) return Promise.resolve(new Response('ok'))
  return realFetch(input, init)
}

/** `AppAt` clears storage as it mounts; the feature's panel view is written straight after. */
/** The sidebar a little wider than its default, so the project's name is not cut. */
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', '272')
  // Entry tags' workers open under its row, as a person would have them while they build.
  localStorage.setItem(`runcastle.sidebar.workersOpen:${TAGS.id}`, '1')
  // The design drawn at the panel's own width, the panel a little wider than half: legible, not shrunk.
  if (shot === 'design') {
    localStorage.setItem(PREVIEW_WIDTH_KEY, 'fit')
    localStorage.setItem(PANEL_SHARE.key, '560')
  }
  if (current.view) localStorage.setItem(`runcastle.feature.tab:${current.view.featureId}`, current.view.view)
}

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', current.fakes)) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            {/* As main.tsx has it: the Glossary is what puts Help in the sidebar's bottom row. */}
            <GlossaryProvider>
              <AppAt path={current.path} />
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
