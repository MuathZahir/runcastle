import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { CatchUpMerge, ThreadEntry } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { now } from './epics-hold-work-data'
import { withLone } from './lone-features-data'
import { BARE, QUIET, SUMMARY } from './finished-summary-data'

/**
 * The catch-up with each merge's one summary
 * (a-finished-feature-tells-you-what-matters-in-one-summary decision 13): one
 * line each, a dot for a decision worth knowing; an opened line says what you
 * got in a sentence and points at the summary. The real app on sample data; click a line to open it, "Mark
 * caught up" empties it. Other writes are refused; links go nowhere.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const PAGE_PATH = location.pathname
// AppAt clears storage as it mounts: read the theme first, put it back after.
const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)

type StateKey = 'overnight' | 'opened' | 'many' | 'portfolio' | 'older'
const STATES: { key: StateKey; label: string }[] = [
  { key: 'overnight', label: 'Merged overnight' },
  { key: 'opened', label: 'A line opened' },
  { key: 'many', label: 'Many merges' },
  { key: 'portfolio', label: 'Portfolio Home' },
  { key: 'older', label: 'Older merges' },
]

const MIN = 60_000
const HOUR = 60 * MIN
const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }
const OTHER = { id: 'proj_2', name: 'tiny-notes', repoPath: '/home/you/code/tiny-notes', position: 1 }

let seq = 100
function merge(title: string, ago: number, more: Partial<CatchUpMerge> = {}): CatchUpMerge {
  seq += 1
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return {
    eventId: seq,
    featureId: `feat_${slug}`,
    slug,
    title,
    projectId: PROJECT_ID,
    projectName: project.name,
    at: now - ago,
    base: 'main',
    sha: `${seq}e4c1a9b07f3d2e86c5a14f0b9d3e7c2a816f5`.slice(0, 40),
    decidedWithoutYou: [],
    ...more,
  }
}

const OVERNIGHT: CatchUpMerge[] = [
  merge('Export notes as PDF', 1.5 * HOUR, {
    decidedWithoutYou: [
      { n: 3, title: 'PDFs are made on the server' },
      { n: 4, title: 'The export dialog remembers the last page size' },
      { n: 5, title: 'Wide tables shrink to fit' },
    ],
    summary: SUMMARY,
  }),
  merge('Undo for deleted notes', 4 * HOUR, { summary: BARE }),
  merge('Faster search', 7 * HOUR, {
    sha: null,
    base: 'main',
    pullRequest: { number: 42, url: 'https://github.com/you/runcastle/pull/42' },
    summary: {
      got: 'Search answers in under 100 ms on 10,000 notes, by keeping an index on disk.',
      worthKnowing: [
        {
          n: 2,
          title: 'A search index on disk',
          line: 'Search keeps an index file beside your notes instead of reading them all each time: much faster, but it takes about 5% more disk.',
        },
      ],
      otherDecisions: [],
      leftUndone: ['Searching inside attachments.'],
    },
  }),
]

const plain = (got: string) => ({ got, worthKnowing: [], otherDecisions: [], leftUndone: [] })

const MANY: CatchUpMerge[] = [
  ...OVERNIGHT,
  merge('Keyboard shortcuts page', 8 * HOUR, { summary: plain('A page lists every keyboard shortcut; press ? anywhere to open it.') }),
  merge('Sort the notes list', 9 * HOUR, { summary: QUIET }),
  merge('Pin notes to the top', 11 * HOUR, { summary: plain('Notes can be pinned to the top of the list from their menu.') }),
]

const PORTFOLIO: CatchUpMerge[] = [
  OVERNIGHT[0]!,
  merge('Tags in the sidebar', 3 * HOUR, {
    projectId: OTHER.id,
    projectName: OTHER.name,
    summary: { ...plain('Tags show in the sidebar with their note counts; click one to filter.'), otherDecisions: [{ n: 2, title: 'Tags sort by use, not by name' }] },
  }),
  OVERNIGHT[1]!,
]

/** From before the summary: titles and decision titles only, as today. */
const OLDER: CatchUpMerge[] = OVERNIGHT.map(({ summary: _summary, ...m }) => m)

function mergedFor(state: StateKey): CatchUpMerge[] {
  switch (state) {
    case 'overnight':
    case 'opened':
      return OVERNIGHT
    case 'many':
      return MANY
    case 'portfolio':
      return PORTFOLIO
    case 'older':
      return OLDER
  }
}

function sample(): { features: FeatureListItem[]; chats: ThreadEntry[] } {
  const p = withLone('mixed')
  return {
    features: p.features.filter((f) => f.status === 'active' || f.status === 'shipped').map((f) => (f.need && f.id !== 'lone_timeout' ? f : { ...f, need: null })),
    chats: p.chats.map((c) => ({ ...c, need: null })),
  }
}

function fakes(state: StateKey): TrpcFakes {
  const s = sample()
  // "Mark caught up" empties it, as the real one does.
  let merged = mergedFor(state)
  return withShell({
    project: {
      list: () => (state === 'portfolio' ? [project, OTHER] : [project]),
      catchUp: (input: { projectId?: string }) => merged.filter((m) => !input.projectId || m.projectId === input.projectId),
      markCaughtUp: (input: { projectId?: string }) => {
        merged = merged.filter((m) => input.projectId && m.projectId !== input.projectId)
        return { projects: [] }
      },
    },
    feature: { list: () => s.features, driveInfo: () => null },
    projectNotes: { list: () => [], openCount: () => 0 },
    thread: {
      view: () => IDLE,
      models: () => MODELS,
      list: () => s.chats,
      events: () => ({ events: [] }),
      waitingQuestions: () => [],
    } as unknown as NonNullable<TrpcFakes['thread']>,
  } as unknown as TrpcFakes)
}

/** The app, then a click on the sidebar's New (the Ask box), as a user would open the home. */
function Preview({ state }: { state: StateKey }) {
  const [queryClient] = useState(
    () => new QueryClient({ mutationCache: new MutationCache(), defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(state))) }))
  const portfolio = state === 'portfolio'
  useEffect(() => {
    if (savedTheme) localStorage.setItem(THEME_STORAGE_KEY, savedTheme)
    let tries = 0
    const t = setInterval(() => {
      const door = portfolio ? null : document.querySelector<HTMLButtonElement>('[data-ask-new] button')
      // The home may already be showing (no New to click): its catch-up is the sign.
      const home = document.querySelector('[aria-label="While you were away"]')
      if (door || home || ++tries > 40 || portfolio) {
        clearInterval(t)
        door?.click()
        window.history.replaceState(null, '', `${PAGE_PATH}?state=${state}`) // the app moved the address; put the design page's back
        if (state === 'opened' || state === 'older') {
          // A line opened the way a person opens it: a click, once the home has drawn it.
          let waits = 0
          const line = setInterval(() => {
            const row = document.querySelector<HTMLButtonElement>('[aria-label="While you were away"] li button')
            if (row || ++waits > 40) {
              clearInterval(line)
              row?.click()
            }
          }, 100)
        }
      }
    }, 100)
    return () => clearInterval(t)
  }, [portfolio, state])
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={portfolio ? '/' : `/p/${PROJECT_ID}/chat`} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => STATES.find((s) => s.key === params.get('state'))?.key ?? 'overnight')
  useDesignReport(state)
  const pick = (k: StateKey) => {
    setState(k)
    const q = new URLSearchParams(location.search)
    q.set('state', k)
    window.history.replaceState(null, '', `${PAGE_PATH}?${q}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={state} onPick={pick} hint={state === "older" ? "Merges from before the summary keep today’s look." : "Click a line to open it; Mark caught up empties it."} />
      <style>{'[data-preview-app] > div { height: 100% !important }'}</style>
      <div data-preview-app="" className="relative min-h-0 flex-1">
        <Preview key={state} state={state} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <Page />
    </TooltipProvider>
  </StrictMode>,
)
