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
  QuestionCard,
  QuestionsWaiting,
  answerPrompt,
  optionOf,
  type PushedQuestion,
  type QuestionAnswer,
} from '../src/components/chat/thread/QuestionsDock'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { LIMITS, MODELS, MOMENTS } from './chat-data'
import { ARRIVING, FILE_NAME, IMAGES, LONG_NOTES, PAGE_SIZE, SEVERAL } from './pushed-questions-data'

/**
 * Questions the agent pushes while it keeps working
 * (docs/features/questions-arrive-while-the-agent-works): the question sits at
 * the top of the message box and the box answers it. Enter takes the agent's
 * pick, words answer in your own, Skip passes, the counter lists the rest, and
 * the chevron sets them aside to write a plain message. All live on canned
 * replies; after an answer the agent pushes a new question, as it would.
 *
 * States: ?state=one | several | stopped | choices | aside | phone.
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

type StateKey = 'one' | 'several' | 'stopped' | 'choices' | 'aside' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'one', label: 'One question', hint: 'Pushed while the agent works. Enter on an empty box takes its pick; typing answers in your words.' },
  { key: 'several', label: 'Several', hint: 'Four open. "1 of 4" lists them to answer in any order. Answer one: it reaches the agent at once and the next slides in; a new one arrives a moment later.' },
  { key: 'stopped', label: 'Agent stopped', hint: 'It ran out of work with three open: no Stop, the chat is marked and your phone pinged (decision 5).' },
  { key: 'choices', label: 'One of a few', hint: 'Numbered choices: click one, or type its number and Enter.' },
  { key: 'aside', label: 'Set aside', hint: 'You folded the questions to write something else; a new one has arrived. Click the line to go back.' },
  { key: 'phone', label: 'Phone', hint: 'Several questions at 390px.' },
]

const WORKING_ITEMS = MOMENTS.find((m) => m.key === 'working')!.items
const IDLE_ITEMS: ThreadItem[] = [
  ...MOMENTS.find((m) => m.key === 'idle')!.items,
]

function sample(state: StateKey): { items: ThreadItem[]; working: boolean; questions: PushedQuestion[]; aside: boolean } {
  switch (state) {
    case 'one':
      return { items: WORKING_ITEMS, working: true, questions: [{ ...LONG_NOTES, fresh: true }], aside: false }
    case 'stopped':
      return { items: IDLE_ITEMS, working: false, questions: [IMAGES, PAGE_SIZE, FILE_NAME], aside: false }
    case 'choices':
      return { items: WORKING_ITEMS, working: true, questions: [PAGE_SIZE, FILE_NAME], aside: false }
    case 'aside':
      return { items: WORKING_ITEMS, working: true, questions: [...SEVERAL, { ...ARRIVING, fresh: true }], aside: true }
    default:
      return { items: WORKING_ITEMS, working: true, questions: SEVERAL, aside: false }
  }
}

let seq = 0
const nextId = () => `live${++seq}`

function answerLine(q: PushedQuestion, a: QuestionAnswer): ThreadItem {
  const answer = a.kind === 'pick' ? `Your pick: ${q.recommendation ?? ''}` : a.kind === 'words' ? a.text : a.kind === 'option' ? a.label : 'Skipped'
  return { kind: 'answered', id: nextId(), what: `${q.title}:`, answer, ...(a.kind === 'skip' ? { denied: true } : {}) }
}

function ChatColumn({ state }: { state: StateKey }) {
  const start = sample(state)
  const [items, setItems] = useState(start.items)
  const [threadState, setThreadState] = useState<ThreadState>(start.working ? 'working' : 'idle')
  const [questions, setQuestions] = useState(start.questions)
  const [at, setAt] = useState(0)
  const [aside, setAside] = useState(start.aside)
  const [draft, setDraft] = useState('')
  const [since] = useState(() => Date.now() - 74_000)
  const pushed = useRef(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const working = threadState === 'working'
  const q = !aside ? questions[Math.min(at, questions.length - 1)] : undefined

  const answer = (q: PushedQuestion, a: QuestionAnswer) => {
    setItems((xs) => [...xs, answerLine(q, a)])
    // The next question slides into the same place; looking at one clears its New.
    setQuestions((qs) => qs.filter((x) => x.id !== q.id).map((x, i) => (i === at ? { ...x, fresh: false } : x)))
    setDraft('')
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
    if (q) {
      const option = optionOf(q, text)
      answer(q, option ? { kind: 'option', label: option } : { kind: 'words', text })
      return
    }
    setItems((xs) => [...xs, { kind: 'user', id: nextId(), text, steered: working }])
    setDraft('')
    setThreadState('working')
    if (questions.length) setAside(false)
  }

  const stop = () => {
    timers.current.forEach(clearTimeout)
    setItems((xs) => [...xs.map((x) => (x.kind === 'work' ? { ...x, live: false, seconds: x.seconds || 74 } : x)), { kind: 'stopped', id: nextId() }])
    setThreadState('idle')
  }

  const meter = <ContextMeter context={{ used: 180_000, size: 1_000_000 }} limits={LIMITS} plan="Claude Max" onCompact={() => {}} />
  const takesPick = q?.recommendation && !q.options

  const foot = (
    <Composer
      value={draft}
      onChange={setDraft}
      state={threadState}
      onSend={send}
      onStop={stop}
      autoFocus
      workingSince={since}
      {...(q
        ? {
            answering: {
              ...answerPrompt(q),
              ...(takesPick ? { onTakePick: () => answer(q, { kind: 'pick' }) } : {}),
            },
          }
        : {})}
      top={
        q ? (
          <QuestionCard
            questions={questions}
            index={at}
            onIndex={(i) => {
              setAt(i)
              setQuestions((qs) => qs.map((x, n) => (n === i ? { ...x, fresh: false } : x)))
            }}
            onAnswer={answer}
            onAside={() => setAside(true)}
          />
        ) : questions.length ? (
          <QuestionsWaiting questions={questions} onOpen={() => setAside(false)} />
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

/** "Design · states", with the Tweaks folded in. */
function DesignPanel({
  state,
  onPick,
}: {
  state: StateKey
  onPick: (s: StateKey) => void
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
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  useDesignReport(state)
  const isPhone = useIsPhone()
  const go = (next: StateKey) => {
    setState(next)
    writeState(next)
  }
  const phoneFrame = state === 'phone' || isPhone
  const column = <ChatColumn key={state} state={state} />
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
      <DesignPanel state={state} onPick={go} />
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
