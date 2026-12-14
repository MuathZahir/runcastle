import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { App } from '../src/App'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme'
import type { RouterOutputs } from '../src/lib/api'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar } from './calm-design-bar'
import { EPICS, chatLog, chats, features, notes } from './epic-features-data'

/**
 * The epic page's Features panel (docs/features/an-epic-s-page-lists-its-features):
 * the whole real app standing on a sample epic. A dead end on purpose: links do
 * nothing, and every write is refused. The phone state frames this same page at
 * a phone's width, once on its "…" menu and once on the list.
 */

applyStoredTheme()
installSilentEventSource()
// Links go nowhere: stopped before the app's own click handler opens them in place.
document.addEventListener(
  'click',
  (e) => {
    if (!(e.target as Element | null)?.closest?.('a[href]')) return
    e.preventDefault()
    e.stopPropagation()
  },
  true,
)

type StateKey = 'busy' | 'shipped' | 'find' | 'completed' | 'parked' | 'empty' | 'archived' | 'narrow' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'busy', label: 'Busy epic', hint: 'Parked and Shipped start folded' },
  { key: 'shipped', label: 'Shipped open', hint: 'Five, then ten more at a time, and back' },
  { key: 'find', label: 'Finding one', hint: 'Typing looks through all three groups' },
  { key: 'completed', label: 'Completed epic', hint: 'Only shipped ones left' },
  { key: 'parked', label: 'Only parked', hint: 'One group; the others are left out' },
  { key: 'empty', label: 'New epic', hint: 'No features yet' },
  { key: 'archived', label: 'Only archived', hint: 'Nothing to list but the link' },
  { key: 'narrow', label: 'Narrow window', hint: 'Starts closed; opened, it floats over the chat' },
  { key: 'phone', label: 'Phone', hint: 'The "…" menu, and the list it opens' },
]
const EPIC_OF: Record<StateKey, string> = {
  busy: EPICS.busy,
  shipped: EPICS.busy,
  find: EPICS.busy,
  completed: EPICS.completed,
  parked: EPICS.parked,
  empty: EPICS.empty,
  archived: EPICS.archivedOnly,
  narrow: EPICS.busy,
  phone: EPICS.busy,
}

const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }
const prepared = { ...project, devCommand: 'bun run dev', driveSetupCommand: 'bun run drive:setup' } as RouterOutputs['project']['list'][number]

const fakes = (): TrpcFakes =>
  withShell({
    project: { list: () => [prepared] },
    feature: { list: () => features, driveInfo: () => null },
    thread: {
      view: () => IDLE,
      events: () => ({ events: chatLog }),
      models: () => MODELS,
      list: () => chats,
    } as unknown as NonNullable<TrpcFakes['thread']>,
    projectNotes: { openCount: () => notes.length, list: () => notes },
  })

/** Press each control in turn (or fill the find field), once it is on the page. */
function useWalk(steps: readonly string[]) {
  useEffect(() => {
    const left = [...steps]
    const timer = setInterval(() => {
      const next = left[0]
      if (next === undefined) return clearInterval(timer)
      const named = (name: string) =>
        [...document.querySelectorAll<HTMLElement>('[data-preview-app] button, [role="dialog"] button')].find((b) =>
          (b.getAttribute('aria-label') ?? b.textContent ?? '').startsWith(name),
        )
      if (next.startsWith('type:')) {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="Find a feature"]')
        if (!field) return
        left.shift()
        // React reads a field's value through its own setter.
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, next.slice(5))
        return void field.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const el = named(next)
      // Before the epic is read the panel has only its Notes: wait for the epic's own button.
      if (!el || (next === 'Show the panel' && !named('Merge to main'))) return
      left.shift()
      el.click()
    }, 120)
    return () => clearInterval(timer)
  }, [steps])
}

const PREVIEW = location.pathname
const params = new URLSearchParams(location.search)

/** The app at the epic's address, with nothing remembered in this browser. */
function AppOn({ state, steps }: { state: StateKey; steps: readonly string[] }) {
  useState(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('runcastle.') && key !== THEME_STORAGE_KEY) localStorage.removeItem(key)
    window.history.replaceState(null, '', `/p/${PROJECT_ID}/chat?thread=${EPIC_OF[state]}`)
    return null
  })
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes())) }))
  // Once the app has read its address, put this page's back, so a reload comes back here.
  useEffect(() => {
    const back = setTimeout(() => {
      const bare = params.get('frame')
      window.history.replaceState(null, '', `${PREVIEW}?state=${state}${bare ? `&frame=${bare}` : ''}`)
    }, 1000)
    return () => clearTimeout(back)
  }, [state])
  useWalk(steps)
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <div className="h-full">
              <App />
            </div>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

const NONE: readonly string[] = []
const STEPS: Partial<Record<StateKey, readonly string[]>> = { shipped: ['Shipped'], find: ['type:export f'], narrow: ['Show the panel'] }
const PHONE_MENU = ['More'] as const
const PHONE_LIST = ['More', 'Features'] as const

/** One phone: this page in a frame, so the app's own phone layout answers to it. */
function Phone({ frame, label }: { frame: 'menu' | 'list'; label: string }) {
  return (
    <figure className="m-0 flex flex-col items-center gap-2 text-xs text-text-tertiary">
      <iframe title={label} src={`${PREVIEW}?state=phone&frame=${frame}`} className="h-[760px] w-[390px] rounded-2xl border border-border-strong" />
      <figcaption>{label}</figcaption>
    </figure>
  )
}

function Page() {
  const asked = params.get('state')
  const [state, setState] = useState<StateKey>(STATES.find((s) => s.key === asked)?.key ?? 'busy')
  useDesignReport(state)
  const pick = (next: StateKey) => {
    setState(next)
    window.history.replaceState(null, '', `${PREVIEW}?state=${next}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar
        states={STATES}
        state={state}
        onPick={pick}
        hint={STATES.find((s) => s.key === state)?.hint ?? ''}
      />
      {state === 'phone' ? (
        <div className="flex min-h-0 flex-1 flex-wrap items-start justify-center gap-10 overflow-auto p-6">
          <Phone frame="menu" label="The chat's … menu" />
          <Phone frame="list" label="Features" />
        </div>
      ) : (
        <>
          {/* The app sizes itself to the window; here it shares it with the bar. */}
          <style>{'[data-preview-app] .h-screen { height: 100% !important }'}</style>
          <div data-preview-app="" className={state === 'narrow' ? 'relative mx-auto min-h-0 w-full max-w-[1120px] flex-1' : 'relative min-h-0 flex-1'}>
            <AppOn key={state} state={state} steps={STEPS[state] ?? NONE} />
          </div>
        </>
      )}
    </div>
  )
}

/** Inside a phone's frame: the app alone, following the theme of the page around it. */
function Framed({ frame }: { frame: string }) {
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) applyStoredTheme()
    }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])
  return (
    <div data-preview-app="" className="h-screen">
      <AppOn state="phone" steps={frame === 'menu' ? PHONE_MENU : PHONE_LIST} />
    </div>
  )
}

const frame = params.get('frame')
createRoot(document.getElementById('root')!).render(<TooltipProvider>{frame ? <Framed frame={frame} /> : <Page />}</TooltipProvider>)
