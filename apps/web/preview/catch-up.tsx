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

/**
 * A catch-up after time away: the project's home and Portfolio Home, the real
 * app on sample data, with what merged while the human was away above "Waiting
 * on you". Click a line to open it; "Mark caught up" empties it. Writes other
 * than that are refused; links go nowhere.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const PAGE_PATH = location.pathname
// AppAt clears storage as it mounts: read the theme first, put it back after.
const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)

type StateKey = 'overnight' | 'one' | 'many' | 'nothing' | 'portfolio'
const STATES: { key: StateKey; label: string }[] = [
  { key: 'overnight', label: 'Merged overnight' },
  { key: 'one', label: 'One merge' },
  { key: 'many', label: 'Many merges' },
  { key: 'nothing', label: 'Nothing merged' },
  { key: 'portfolio', label: 'Portfolio Home' },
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
  merge('Export notes as Markdown', 1.5 * HOUR, {
    decidedWithoutYou: [
      { n: 2, title: 'One file per note, named after its title' },
      { n: 4, title: 'Attachments go in a folder beside the notes' },
    ],
  }),
  merge('Undo for deleted notes', 4 * HOUR, { decidedWithoutYou: [{ n: 3, title: 'Deleted notes are kept for 30 days' }] }),
  merge('Faster search', 7 * HOUR, { sha: null, base: 'main', pullRequest: { number: 42, url: 'https://github.com/you/runcastle/pull/42' } }),
]

const MANY: CatchUpMerge[] = [
  ...OVERNIGHT,
  merge('Keyboard shortcuts page', 8 * HOUR),
  merge('Dark theme for the editor', 9 * HOUR, { decidedWithoutYou: [{ n: 1, title: 'Follows the system theme by default' }] }),
  merge('Pin notes to the top', 11 * HOUR),
]

const PORTFOLIO: CatchUpMerge[] = [
  OVERNIGHT[0]!,
  merge('Tags in the sidebar', 3 * HOUR, { projectId: OTHER.id, projectName: OTHER.name, decidedWithoutYou: [{ n: 2, title: 'Tags sort by use, not by name' }] }),
  OVERNIGHT[1]!,
]

function mergedFor(state: StateKey): CatchUpMerge[] {
  switch (state) {
    case 'overnight':
      return OVERNIGHT
    case 'one':
      return OVERNIGHT.slice(0, 1)
    case 'many':
      return MANY
    case 'nothing':
      return []
    case 'portfolio':
      return PORTFOLIO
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
      if (door || ++tries > 40 || portfolio) {
        clearInterval(t)
        door?.click()
        window.history.replaceState(null, '', PAGE_PATH + location.search)
      }
    }, 100)
    return () => clearInterval(t)
  }, [portfolio])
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
      <DesignBar states={STATES} state={state} onPick={pick} hint="Click a line to open it; Mark caught up empties it." />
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
