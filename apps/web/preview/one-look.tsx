import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import './one-look.css'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import type { BackgroundTask, Effort, ThreadItem, ThreadState } from '../src/lib/chat-thread'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { ContextMeter, ModelControls, PlanStrip, SubagentLine } from '../src/components/chat/thread/ComposerParts'
import { OrchestratorOpening } from '../src/components/project/ProjectChat'
import { DotField } from '../src/components/project/DotField'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { COMMANDS, FILES, LIMITS, MODELS, MOMENTS, PLAN } from './chat-data'
import { busyFeatures } from './sidebar-data'

/**
 * One consistent look across the app (docs/features/one-consistent-look-across-the-app):
 * the same real screens twice, side by side — today's look on the left, the
 * proposed one family of grounds on the right. Each side is this page again in
 * an iframe (`?frame=<screen>&set=today|one`); the proposed set is
 * `one-look.css`, scoped to the frame's `<html data-set="one">`. Links go
 * nowhere; writes are refused.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const FRAME = params.get('frame') as Screen | null

type Screen = 'picker' | 'app' | 'home' | 'phone'
const STATES: { key: Screen; label: string }[] = [
  { key: 'picker', label: 'Chat, model picker open' },
  { key: 'app', label: 'Sidebar and a page' },
  { key: 'home', label: 'Home' },
  { key: 'phone', label: 'Phone chat' },
]

// ─── A frame: one screen in one set ─────────────────────────────────────────

if (FRAME) {
  const root = document.documentElement
  root.dataset.set = params.get('set') ?? 'today'
  // The theme follows the page around the frames.
  window.addEventListener('storage', (e) => e.key === THEME_STORAGE_KEY && applyStoredTheme())
}

const S = 1000
const AGENTS: BackgroundTask[] = [
  { id: 'a1', title: 'Find how the web app renders Markdown', startedAt: Date.now() - 72 * S },
  { id: 'a2', title: 'Check the PDF library handles page breaks inside code blocks', startedAt: Date.now() - 41 * S },
]

/** A longer chat, so there is a thread to pass under the box: an earlier talk, then the working turn. */
const LONG: ThreadItem[] = [
  ...MOMENTS.find((m) => m.key === 'idle')!.items.map((x) => ({ ...x, id: `early-${x.id}` })),
  ...MOMENTS.find((m) => m.key === 'working')!.items,
]

function ChatFrame({ home, openPicker }: { home: boolean; openPicker: boolean }) {
  const phone = useIsPhone()
  const moment = MOMENTS.find((m) => m.key === 'working')!
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (home) return
    const t = setTimeout(() => {
      const sc = host.current?.querySelector<HTMLElement>('.overflow-y-auto')
      if (sc) sc.scrollTop = sc.scrollHeight - sc.clientHeight - 260
      if (openPicker) host.current?.querySelector<HTMLButtonElement>('button[aria-label^="Model"]')?.click()
    }, 500)
    return () => clearTimeout(t)
  }, [home, openPicker])
  const [text, setText] = useState('')
  const [state, setState] = useState<ThreadState>(home ? 'idle' : 'working')
  const [model, setModel] = useState(MODELS[0].id)
  const [effort, setEffort] = useState<Effort>('high')
  const [fast, setFast] = useState(false)
  const since = useRef(Date.now() - 74 * S)
  const working = state === 'working'

  const composer = (
    <Composer
      value={text}
      onChange={setText}
      commands={COMMANDS}
      files={FILES}
      state={state}
      onSend={() => {
        setText('')
        setState('working')
        since.current = Date.now()
      }}
      onStop={() => setState('idle')}
      {...(working ? { workingSince: since.current } : {})}
      top={
        <>
          <SubagentLine agents={working ? AGENTS : []} edge />
          {!home && working && <PlanStrip plan={PLAN} tasks={[]} />}
        </>
      }
      meter={<ContextMeter context={moment.context} limits={LIMITS} onCompact={() => {}} onOpen={() => {}} />}
      footer={
        <ModelControls
          runtime="claude-code"
          models={MODELS}
          model={model}
          onModel={setModel}
          effort={effort}
          onEffort={setEffort}
          fast={fast}
          onFast={setFast}
          compact={phone && working}
        />
      }
    />
  )
  const foot = (
    <div className="flex flex-col gap-1.5">
      {composer}
      {!phone && <span className="px-4 text-xs text-text-tertiary">Feature worktree · feature/export-notes-as-pdf</span>}
    </div>
  )
  return (
    <div ref={host} className="flex h-screen flex-col bg-surface text-text">
      <ChatThread
        items={home ? [] : LONG}
        state={state}
        empty={<OrchestratorOpening />}
        footer={foot}
        {...(home ? { home: { backdrop: <DotField touch={phone} />, centred: !phone } } : {})}
      />
    </div>
  )
}

const now = Date.now()
const appFakes = withShell({
  feature: { list: () => busyFeatures, driveInfo: () => null },
  thread: {
    list: () => [
      { id: 'c1', title: 'Cut the UI work into seven features', role: 'project', state: 'idle', need: { why: 'Ship the seven features as one epic, or two?', since: now - 600_000, threadId: 'c1', by: 'agent' }, createdAt: now - 3_600_000, updatedAt: now - 600_000, runtime: 'claude-code' },
      { id: 'c2', title: 'Why did the burn of #14 stall overnight?', role: 'project', state: 'idle', need: null, createdAt: now - 80_000_000, updatedAt: now - 80_000_000, runtime: 'claude-code' },
      { id: 'c3', title: 'Plan the changelog release flow', role: 'project', state: 'idle', need: null, createdAt: now - 2 * 86_400_000, updatedAt: now - 2 * 86_400_000, runtime: 'claude-code' },
      { id: 'c4', title: 'Triage the notes from Tuesday’s drive', role: 'project', state: 'idle', need: null, createdAt: now - 6 * 86_400_000, updatedAt: now - 6 * 86_400_000, runtime: 'codex' },
    ],
  },
  projectNotes: { openCount: () => 2, list: () => [] },
})

function AppFrame() {
  const [queryClient] = useState(
    () => new QueryClient({ mutationCache: new MutationCache(), defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', appFakes)) }))
  useState(() => {
    // AppAt points the address at the app's path; put the frame's back once the app has read it.
    const back = location.pathname + location.search
    setTimeout(() => window.history.replaceState(null, '', back), 1000)
    return null
  })
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <AppAt path={`/p/${PROJECT_ID}/conversations`} />
      </QueryClientProvider>
    </trpc.Provider>
  )
}

function Frame({ screen }: { screen: Screen }) {
  if (screen === 'app') return <AppFrame />
  return <ChatFrame home={screen === 'home'} openPicker={screen === 'picker'} />
}

// ─── The page: the switcher and the two sides ───────────────────────────────

function Page() {
  const [state, setState] = useState<Screen>(() => {
    const s = params.get('state')
    return STATES.some((x) => x.key === s) ? (s as Screen) : 'picker'
  })
  useDesignReport(state)
  const pick = (k: Screen) => {
    setState(k)
    const u = new URL(location.href)
    u.searchParams.set('state', k)
    history.replaceState(null, '', u)
  }
  const phone = state === 'phone'
  const base = `${location.pathname}?frame=${state}`

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar
        states={STATES}
        state={state}
        onPick={pick}
        hint="Left: today. Right: one family of grounds. Both are the real components."
      />
      <div className="flex min-h-0 flex-1 gap-4 p-4">
        <Side label="Today" src={`${base}&set=today`} phone={phone} />
        <Side label="One family" src={`${base}&set=one`} phone={phone} />
      </div>
    </div>
  )
}

function Side({ label, src, phone }: { label: string; src: string; phone: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <span className="font-mono text-xs text-text-secondary">{label}</span>
      <Scaled key={src} src={src} width={phone ? 390 : 1280} height={phone ? 820 : 800} />
    </div>
  )
}

/** An iframe drawn at its own size and scaled to fit its column, so each side keeps a computer's layout. */
function Scaled({ src, width, height }: { src: string; width: number; height: number }) {
  const host = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const scale = Math.min(1, box.w / width, box.h / height)
  return (
    <div ref={host} className="relative min-h-0 flex-1">
      {box.w > 0 && (
        <iframe
          title="Frame"
          src={src}
          className="absolute top-0 left-1/2 rounded-lg border border-border-subtle"
          style={{ width, height, transform: `translateX(-50%) scale(${scale})`, transformOrigin: 'top center' }}
        />
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>{FRAME ? <Frame screen={FRAME} /> : <Page />}</ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
