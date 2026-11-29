import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import './message-box.css'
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
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport, useDesignTweaks } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { COMMANDS, FILES, LIMITS, MODELS, MOMENTS, PLAN } from './chat-data'

/**
 * A better message box (docs/features/a-better-message-box): the message box in
 * quiet glass, on the screens it lives on — the home's dot
 * field, a feature chat with the thread passing under it, and a phone — with
 * the new line of running subagents by it. Each frame is this page again in
 * an iframe (`?frame=`), so a phone frame gets the phone's own layout.
 * Sending works on a canned reply; links go nowhere.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const FRAME = params.get('frame') as Screen | null

type Screen = 'home' | 'chat'
type StateKey = 'home' | 'chat' | 'phone' | 'phone-home'
type Look = 'today' | 'glass' | 'clear'
const LOOKS: { key: Look; label: string; note: string }[] = [
  { key: 'glass', label: 'Quiet glass', note: 'The same box, lightly see-through: the chat blurs softly behind it' },
  { key: 'clear', label: 'Clearer glass', note: 'A little more of the chat shows through' },
  { key: 'today', label: 'Today', note: 'The solid box as it is now' },
]
const STATES: { key: StateKey; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'chat', label: 'Feature chat' },
  { key: 'phone', label: 'Phone chat' },
  { key: 'phone-home', label: 'Phone home' },
]

const S = 1000
const AGENTS: BackgroundTask[] = [
  { id: 'a1', title: 'Find how the web app renders Markdown', startedAt: Date.now() - 72 * S },
  { id: 'a2', title: 'Check the PDF library handles page breaks inside code blocks', startedAt: Date.now() - 41 * S },
  { id: 'a3', title: 'Read the export tests', startedAt: Date.now() - 9 * S },
]

/** A longer chat, so there is a thread to pass under the box: an earlier talk, then the working turn. */
const LONG: ThreadItem[] = [
  ...MOMENTS.find((m) => m.key === 'idle')!.items.map((x) => ({ ...x, id: `early-${x.id}` })),
  ...MOMENTS.find((m) => m.key === 'working')!.items,
]

// ─── One frame: one screen in one look ──────────────────────────────────────

function Frame({ screen, look, corners, line, agents }: { screen: Screen; look: Look; corners: string; line: string; agents: BackgroundTask[] }) {
  const phone = useIsPhone()
  const moment = MOMENTS.find((m) => m.key === 'working')!
  const host = useRef<HTMLDivElement>(null)
  // Read back a little, as while the agent works: the thread passes under the box.
  useEffect(() => {
    if (screen !== 'chat') return
    const t = setTimeout(() => {
      const sc = host.current?.querySelector<HTMLElement>('.overflow-y-auto')
      if (sc) sc.scrollTop = sc.scrollHeight - sc.clientHeight - 320
    }, 400)
    return () => clearTimeout(t)
  }, [screen])
  const [text, setText] = useState('')
  const [state, setState] = useState<ThreadState>(screen === 'chat' ? 'working' : 'idle')
  const [model, setModel] = useState(MODELS[0].id)
  const [effort, setEffort] = useState<Effort>('high')
  const [fast, setFast] = useState(false)
  const since = useRef(Date.now() - 74 * S)
  const working = state === 'working'
  const running = working ? agents : []

  // The theme follows the page around the frames.
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === THEME_STORAGE_KEY && applyStoredTheme()
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])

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
          {line === 'top' && <SubagentLine agents={running} edge />}
          {screen === 'chat' && working && <PlanStrip plan={PLAN} tasks={[]} />}
        </>
      }
      meter={<ContextMeter context={moment.context} limits={LIMITS} onCompact={() => {}} onOpen={() => {}} />}
      footer={
        (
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
        )
      }
    />
  )
  const foot = (
    <div className="flex flex-col gap-1.5">
      {line === 'above' && running.length > 0 && (
        <div className="-mb-0.5">
          <SubagentLine agents={running} />
        </div>
      )}
      {composer}
      {line === 'under' && running.length > 0 ? (
        <SubagentLine agents={running} />
      ) : (
        !phone && <span className="px-4 text-xs text-text-tertiary">Feature worktree · feature/export-notes-as-pdf</span>
      )}
    </div>
  )

  return (
    <div ref={host} data-look={look} data-corners={corners} className="flex h-screen flex-col bg-surface text-text">
      <ChatThread
        items={screen === 'chat' ? LONG : []}
        state={state}
        empty={<OrchestratorOpening />}
        footer={foot}
        {...(screen === 'home' ? { home: { backdrop: <DotField touch={phone} />, centred: !phone } } : {})}
      />
    </div>
  )
}

// ─── The page: the switcher and the frames side by side ─────────────────────

function Page() {
  const [state, setState] = useState<StateKey>(() => {
    const s = params.get('state')
    return STATES.some((x) => x.key === s) ? (s as StateKey) : 'chat'
  })
  const [tweaks, setTweak] = useDesignTweaks({ Glass: 'glass', Corners: 'standard', 'Subagent line': 'top', Subagents: 'two' })
  useDesignReport(state, tweaks)
  const pick = (k: StateKey) => {
    setState(k)
    const u = new URL(location.href)
    u.searchParams.set('state', k)
    history.replaceState(null, '', u)
  }

  const phone = state === 'phone' || state === 'phone-home'
  const screen: Screen = state === 'home' || state === 'phone-home' ? 'home' : 'chat'
  const lineValue = { 'Top edge': 'top', Above: 'above', Under: 'under' }[tweaks['Subagent line']] ?? tweaks['Subagent line']
  const look = tweaks.Glass as Look
  const src = `${location.pathname}?frame=${screen}&look=${look}&corners=${tweaks.Corners}&line=${lineValue}&agents=${tweaks.Subagents}`

  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar
        states={STATES}
        state={state}
        onPick={pick}
        hint="Type, send, stop, and open the model control. The chat is mid-turn, with subagents running."
        tweaks={[
          { name: 'Glass', label: 'Glass', options: LOOKS.map((l) => ({ value: l.key, label: l.label })) },
          {
            name: 'Corners',
            label: 'Corners',
            options: [
              { value: 'standard', label: 'As the rest of the app' },
              { value: 'rounder', label: 'A little rounder' },
            ],
          },
          {
            name: 'Subagent line',
            label: 'Subagent line',
            options: [
              { value: 'top', label: 'Box top edge' },
              { value: 'above', label: 'Above the box' },
              { value: 'under', label: 'Under the box' },
            ],
          },
          {
            name: 'Subagents',
            label: 'Subagents running',
            options: [
              { value: 'none', label: 'None' },
              { value: 'one', label: 'One' },
              { value: 'two', label: 'Three' },
            ],
          },
        ]}
        values={tweaks}
        onTweak={(n, v) => setTweak(n as keyof typeof tweaks, v)}
      />
      <div className="flex min-h-0 flex-1 p-4">
        <Scaled key={src} src={src} width={phone ? 390 : 0} height={phone ? 800 : 0} />
      </div>
    </div>
  )
}

/**
 * An iframe drawn at its own size and scaled to fit its column, so a computer
 * screen keeps the computer's layout at a third of the width. A zero size fills
 * the column at full scale.
 */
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
  const w = width || box.w
  const h = height || (width ? Math.round((box.h * width) / Math.max(1, box.w)) : box.h)
  const scale = Math.min(1, box.w / Math.max(1, w), box.h / Math.max(1, h))
  return (
    <div ref={host} className="relative min-h-0 flex-1">
      {box.w > 0 && (
        <iframe
          title="Frame"
          src={src}
          className="absolute top-0 left-1/2 rounded-lg border border-border-subtle"
          style={{ width: w, height: h, transform: `translateX(-50%) scale(${scale})`, transformOrigin: 'top center' }}
        />
      )}
    </div>
  )
}

function Root() {
  if (FRAME) {
    const agents = { none: 0, one: 1, two: 3 }[params.get('agents') ?? 'two'] ?? 3
    return <Frame screen={FRAME} look={(params.get('look') as Look) ?? 'glass'} corners={params.get('corners') ?? 'standard'} line={params.get('line') ?? 'top'} agents={AGENTS.slice(0, agents)} />
  }
  return <Page />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Root />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
