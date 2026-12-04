import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx } from '../src/ui'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import type { ThreadItem, ThreadState } from '../src/lib/chat-thread'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { ContextMeter, ModelControls } from '../src/components/chat/thread/ComposerParts'
import {
  QuestionsDock,
  QuestionsWaiting,
  type DockLayout,
  type PushedQuestion,
  type QuestionAnswer,
} from '../src/components/chat/thread/QuestionsDock'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport, useDesignTweaks } from '../../../.runcastle/preview/design-report'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { LIMITS, MODELS, MOMENTS } from './chat-data'
import { ARRIVING, FILE_NAME, IMAGES, LONG_NOTES, PAGE_SIZE, SEVERAL } from './pushed-questions-data'

/**
 * Questions the agent pushes while it keeps working
 * (docs/features/questions-arrive-while-the-agent-works): the dock in place of
 * the message box, in a working feature chat. Answer, skip, page between
 * questions and write a message instead, all live on canned replies; after an
 * answer the agent pushes a new question, as it would.
 *
 * States: ?state=one | several | stopped | choices | writing | phone.
 * Tweaks: Layout (pager, tabs, stack).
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

type StateKey = 'one' | 'several' | 'stopped' | 'choices' | 'writing' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'one', label: 'One question', hint: 'The agent pushed one question and keeps working; Stop stays in the dock.' },
  { key: 'several', label: 'Several', hint: 'Four open while it works. Answer one: it reaches the agent at once, and a new question arrives a moment later.' },
  { key: 'stopped', label: 'Agent stopped', hint: 'It ran out of work with three open: the chat is marked and your phone pinged (decision 5).' },
  { key: 'choices', label: 'One of a few', hint: 'A question that is truly one of a few: numbered choices, 1–3 picks.' },
  { key: 'writing', label: 'Writing a message', hint: 'You put the questions aside to write; the box shows how many wait. Send and the dock comes back.' },
  { key: 'phone', label: 'Phone', hint: 'Several questions at 390px.' },
]

const WORKING_ITEMS = MOMENTS.find((m) => m.key === 'working')!.items
const IDLE_ITEMS: ThreadItem[] = [
  ...MOMENTS.find((m) => m.key === 'idle')!.items,
]

function sample(state: StateKey): { items: ThreadItem[]; working: boolean; questions: PushedQuestion[]; writing: boolean } {
  switch (state) {
    case 'one':
      return { items: WORKING_ITEMS, working: true, questions: [LONG_NOTES], writing: false }
    case 'stopped':
      return { items: IDLE_ITEMS, working: false, questions: [IMAGES, PAGE_SIZE, FILE_NAME], writing: false }
    case 'choices':
      return { items: WORKING_ITEMS, working: true, questions: [PAGE_SIZE, FILE_NAME], writing: false }
    case 'writing':
      return { items: WORKING_ITEMS, working: true, questions: SEVERAL, writing: true }
    default:
      return { items: WORKING_ITEMS, working: true, questions: SEVERAL, writing: false }
  }
}

let seq = 0
const nextId = () => `live${++seq}`

function answerLine(q: PushedQuestion, a: QuestionAnswer): ThreadItem {
  const answer = a.kind === 'pick' ? `Your pick — ${q.recommendation ?? ''}` : a.kind === 'words' ? a.text : a.kind === 'option' ? a.label : 'Skipped'
  return { kind: 'answered', id: nextId(), what: `${q.title}:`, answer, ...(a.kind === 'skip' ? { denied: true } : {}) }
}

function ChatColumn({ state, layout }: { state: StateKey; layout: DockLayout }) {
  const start = sample(state)
  const [items, setItems] = useState(start.items)
  const [threadState, setThreadState] = useState<ThreadState>(start.working ? 'working' : 'idle')
  const [questions, setQuestions] = useState(start.questions)
  const [writing, setWriting] = useState(start.writing)
  const [draft, setDraft] = useState('')
  const [since] = useState(() => Date.now() - 74_000)
  const pushed = useRef(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const working = threadState === 'working'

  const answer = (q: PushedQuestion, a: QuestionAnswer) => {
    setItems((xs) => [...xs, answerLine(q, a)])
    setQuestions((qs) => qs.filter((x) => x.id !== q.id).map((x) => ({ ...x, fresh: false })))
    // An answer wakes a stopped agent; a working one takes it in its running turn.
    setThreadState('working')
    if (!pushed.current && state !== 'one') {
      pushed.current = true
      timers.current.push(window.setTimeout(() => setQuestions((qs) => [...qs, { ...ARRIVING, fresh: true }]), 2200))
    }
  }

  const send = () => {
    const text = draft.trim()
    if (!text) return
    setItems((xs) => [...xs, { kind: 'user', id: nextId(), text, steered: working }])
    setDraft('')
    setThreadState('working')
    if (questions.length) setWriting(false)
  }

  const stop = () => {
    timers.current.forEach(clearTimeout)
    setItems((xs) => [...xs.map((x) => (x.kind === 'work' ? { ...x, live: false, seconds: x.seconds || 74 } : x)), { kind: 'stopped', id: nextId() }])
    setThreadState('idle')
  }

  const meter = <ContextMeter context={{ used: 180_000, size: 1_000_000 }} limits={LIMITS} plan="Claude Max" onCompact={() => {}} />
  const clock = (
    <span className="px-1.5 text-xs text-text-tertiary">
      <span className="text-shimmer">Working</span>
    </span>
  )

  const foot =
    questions.length && !writing ? (
      <QuestionsDock
        questions={questions}
        onAnswer={answer}
        layout={layout}
        working={working}
        onStop={stop}
        onWrite={() => setWriting(true)}
        workingLabel={clock}
      />
    ) : (
      <Composer
        value={draft}
        onChange={setDraft}
        state={threadState}
        onSend={send}
        onStop={stop}
        autoFocus={writing}
        workingSince={since}
        top={
          questions.length ? (
            <QuestionsWaiting count={questions.length} fresh={questions.some((q) => q.fresh)} onOpen={() => setWriting(false)} />
          ) : undefined
        }
        meter={meter}
        footer={<ModelControls runtime="claude-code" models={MODELS} model={MODELS[0].id} onModel={() => {}} effort="high" onEffort={() => {}} fast={false} onFast={() => {}} />}
      />
    )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
      <ChatThread
        items={items}
        state={threadState}
        actions={{ onEdit: () => {}, onBranch: () => {}, canUndoFiles: true }}
        footer={<div className="flex flex-col gap-1.5">{foot}</div>}
      />
    </div>
  )
}

const LAYOUTS: { key: DockLayout; label: string }[] = [
  { key: 'pager', label: 'Pager' },
  { key: 'tabs', label: 'Tabs' },
  { key: 'stack', label: 'Stack' },
]

/** "Design · states", with the Tweaks folded in. */
function DesignPanel({
  state,
  onPick,
  layout,
  onLayout,
}: {
  state: StateKey
  onPick: (s: StateKey) => void
  layout: DockLayout
  onLayout: (l: DockLayout) => void
}) {
  const theme = useTheme()
  const phone = useIsPhone()
  const [open, setOpen] = useState(!phone)
  const pill = (on: boolean) =>
    cx('h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap', on ? 'bg-fill-strong text-text' : 'hover:bg-fill hover:text-text-secondary')
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, top: 12, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  return (
    <div
      style={{ position: 'fixed', right: 12, top: 12, width: 400, zIndex: 1000 }}
      className="flex flex-col gap-1.5 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={pill(false)}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={s.key === state} onClick={() => onPick(s.key)} className={pill(s.key === state)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="m-0 px-2 leading-4">{STATES.find((s) => s.key === state)!.hint}</p>
      <div className="flex items-center gap-1 border-t border-dashed border-border-strong px-1.5 pt-1.5">
        <span className="mr-1 font-mono text-text-secondary">Tweaks · Layout</span>
        {LAYOUTS.map((l) => (
          <button key={l.key} type="button" aria-pressed={l.key === layout} onClick={() => onLayout(l.key)} className={pill(l.key === layout)}>
            {l.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const [tweaks, setTweak] = useDesignTweaks({ Layout: 'pager' as DockLayout })
  useDesignReport(state, tweaks)
  const isPhone = useIsPhone()
  const go = (next: StateKey) => {
    setState(next)
    writeState(next)
  }
  const phoneFrame = state === 'phone' || isPhone
  const column = <ChatColumn key={`${state}:${tweaks.Layout}`} state={state} layout={tweaks.Layout} />
  return (
    <>
      {phoneFrame ? (
        <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
          <div
            className={cx('flex h-full flex-col overflow-hidden bg-surface', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
            style={{ width: isPhone ? '100%' : 390 }}
          >
            {column}
          </div>
        </div>
      ) : (
        <div className="flex h-dvh bg-canvas p-3">
          <section className="flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border bg-canvas">{column}</section>
        </div>
      )}
      <DesignPanel state={state} onPick={go} layout={tweaks.Layout} onLayout={(l) => setTweak('Layout', l)} />
    </>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
