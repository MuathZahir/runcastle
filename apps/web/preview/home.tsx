import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { ThreadEntry } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { now } from './epics-hold-work-data'
import { withLone } from './lone-features-data'
import { busyNotes } from './orchestrator-data'

/**
 * A home screen worth opening: the project's home, the real app on sample
 * data. The New screen with the dot field behind it and quick access under the
 * composer. Move the mouse over the background, and click to send a ring. Writes are refused; links go nowhere.
 *
 * The-home-dots-move-on-their-own: the field drifts on its own. "Standard
 * screen" draws the field as a 1x screen would, enlarged.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const FRAMED = params.get('frame') === 'phone'
const PAGE_PATH = location.pathname
// AppAt clears storage as it mounts: read the theme first, put it back after.
const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)

type StateKey = 'busy' | 'some' | 'empty' | 'standard' | 'phone'
const STATES: { key: StateKey; label: string }[] = [
  { key: 'busy', label: 'Everything waiting' },
  { key: 'some', label: 'Only waiting' },
  { key: 'empty', label: 'Nothing waiting' },
  { key: 'standard', label: 'Standard screen (1x)' },
  { key: 'phone', label: 'Phone' },
]

// The real screen's pixel density, before "Standard screen" pretends it is 1x.
const REAL_DPR = window.devicePixelRatio || 1
function pretendDpr(dpr: number) {
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dpr })
}

const MIN = 60_000
const HOUR = 60 * MIN
const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }

function sample(state: StateKey): { features: FeatureListItem[]; chats: ThreadEntry[]; notes: typeof busyNotes } {
  const p = withLone('mixed')
  // When the human last wrote in each epic: the sample data leaves it out.
  const wrote: Record<string, number> = {
    'Worker Handoff Visibility': 8 * MIN,
    'Sidebar Cut': 50 * MIN,
    'Onboarding Tour': 3 * HOUR,
    'Epic Rail Polish': 5 * HOUR,
    'Billing Export': 26 * HOUR,
    'Agent Status Display': 2 * HOUR,
  }
  const chats = p.chats.map((c) => (wrote[c.title] ? { ...c, lastHumanAt: now - wrote[c.title]! } : c))
  if (state === 'empty') {
    // Started, but nothing waits: no needs, no drafts, never written in lately.
    return {
      features: p.features.filter((f) => f.status === 'shipped'),
      chats: p.chats.map((c) => ({ ...c, need: null, state: 'idle' as const })),
      notes: [],
    }
  }
  if (state === 'some') {
    return {
      features: p.features.filter((f) => f.status === 'active' || f.status === 'shipped').map((f) => (f.need && f.id !== 'lone_timeout' ? f : { ...f, need: null })),
      chats: chats.map((c) => ({ ...c, need: null })),
      notes: [],
    }
  }
  return { features: p.features, chats, notes: busyNotes }
}

function fakes(state: StateKey): TrpcFakes {
  const s = sample(state)
  return withShell({
    feature: { list: () => s.features, driveInfo: () => null },
    projectNotes: { list: () => s.notes, openCount: () => s.notes.filter((n) => n.status === 'open').length },
    thread: {
      view: () => IDLE,
      models: () => MODELS,
      list: () => s.chats,
      events: () => ({ events: [] }),
    } as unknown as NonNullable<TrpcFakes['thread']>,
  } as unknown as TrpcFakes)
}

/**
 * The app, then a click on the sidebar's New (the Ask box), as a user would
 * open it. A phone has the box on its list, which shows with nothing open: the
 * bare project address.
 */
function Preview({ state, phone = false }: { state: StateKey; phone?: boolean }) {
  const [queryClient] = useState(
    () => new QueryClient({ mutationCache: new MutationCache(), defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(state))) }))
  useEffect(() => {
    if (savedTheme) localStorage.setItem(THEME_STORAGE_KEY, savedTheme)
    let tries = 0
    const t = setInterval(() => {
      const door = document.querySelector<HTMLButtonElement>('[data-ask-new] button')
      if (door || ++tries > 40) {
        clearInterval(t)
        door?.click()
        window.history.replaceState(null, '', PAGE_PATH + location.search)
      }
    }, 100)
    return () => clearInterval(t)
  }, [])
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={phone ? `/p/${PROJECT_ID}` : `/p/${PROJECT_ID}/chat`} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

function Framed() {
  const state = (params.get('state') as StateKey | null) ?? 'busy'
  return <Preview state={state === 'phone' ? 'busy' : state} phone />
}

function Page() {
  const [state, setState] = useState<StateKey>(() => (STATES.find((s) => s.key === params.get('state'))?.key ?? 'busy'))
  useDesignReport(state)
  const standard = state === 'standard'
  // Before the app mounts below, so the field lays itself out at 1x.
  pretendDpr(standard ? 1 : REAL_DPR)
  const pick = (k: StateKey) => {
    setState(k)
    const q = new URLSearchParams(location.search)
    q.set('state', k)
    window.history.replaceState(null, '', `${PAGE_PATH}?${q}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={state} onPick={pick} hint="The dots drift on their own. Move the mouse over them; click to send a ring." />
      <style>{'[data-preview-app] > div { height: 100% !important }'}</style>
      {/* A 1x canvas on a sharp screen: show its pixels as they are, not smoothed. */}
      {standard && REAL_DPR > 1 && <style>{'[data-dot-field] { image-rendering: pixelated }'}</style>}
      {state === 'phone' ? (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto bg-canvas p-6">
          <iframe
            title="The home on a phone"
            src={`${PAGE_PATH}?frame=phone&state=busy`}
            className="h-[844px] w-[390px] shrink-0 rounded-[28px] border border-border-strong bg-surface shadow-popover"
          />
        </div>
      ) : (
        <div data-preview-app="" className="relative min-h-0 flex-1">
          <Preview key={state} state={standard ? 'empty' : state} />
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>{FRAMED ? <Framed /> : <Page />}</TooltipProvider>
  </StrictMode>,
)
