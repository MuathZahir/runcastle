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
import { answerText, optionOf, type PushedQuestion, type QuestionAnswer } from '../src/components/chat/thread/QuestionsDock'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport, useDesignTweaks } from '../../../.runcastle/preview/design-report'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { LIMITS, MODELS, MOMENTS } from './chat-data'
import { ARRIVING, FILE_NAME, IMAGES, LONG_NOTES, PAGE_SIZE, SEVERAL } from './pushed-questions-data'
import { DeckCard, GhostPick, GhostQuestion, PicksList, Sheet, SheetPill, WaitingLine, type Concept, type Dock } from './pushed-questions-concepts'

/**
 * Questions the agent pushes while it keeps working
 * (docs/features/questions-arrive-while-the-agent-works), in a working feature
 * chat, in four concepts for the human to pick from (the Concept tweak; see
 * pushed-questions-concepts.tsx). All live on canned replies: answer, skip,
 * move between questions and set them aside; after the first answer the agent
 * pushes a new question, as it would.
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
  { key: 'one', label: 'One question', hint: 'The agent pushed a question and keeps working.' },
  { key: 'several', label: 'Several', hint: 'Four open. Answer one: it reaches the agent at once, and a new question arrives a moment later.' },
  { key: 'stopped', label: 'Agent stopped', hint: 'It ran out of work with three open: the chat is marked and your phone pinged.' },
  { key: 'choices', label: 'One of a few', hint: 'A question that is truly one of a few: numbered choices; click one or type its number.' },
  { key: 'aside', label: 'Set aside', hint: 'You put the questions away to write a message; a new one has arrived since.' },
  { key: 'phone', label: 'Phone', hint: 'Several questions at 390px.' },
]

const CONCEPTS: { key: Concept; label: string; hint: string }[] = [
  { key: 'ghost', label: 'Ghost reply', hint: 'The message box is the answer: the agent’s pick is already written in it, faintly. Enter agrees; typing answers.' },
  { key: 'picks', label: 'Picks list', hint: 'Every question as one line with the agent’s pick: scan them, agree to all, open one to read or change it.' },
  { key: 'deck', label: 'Card deck', hint: 'One card over the message box, the rest stacked behind. The box stays free for messages.' },
  { key: 'sheet', label: 'Focus sheet', hint: 'A quiet pill; it opens a sheet that runs through the questions one by one, keyboard first.' },
]

const WORKING_ITEMS = MOMENTS.find((m) => m.key === 'working')!.items
const IDLE_ITEMS: ThreadItem[] = MOMENTS.find((m) => m.key === 'idle')!.items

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

function ChatColumn({ state, concept }: { state: StateKey; concept: Concept }) {
  const start = sample(state)
  const phone = useIsPhone() || state === 'phone'
  const [items, setItems] = useState(start.items)
  const [threadState, setThreadState] = useState<ThreadState>(start.working ? 'working' : 'idle')
  const [questions, setQuestions] = useState(start.questions)
  const [at, setAtRaw] = useState(0)
  const [aside, setAside] = useState(start.aside)
  const [answered, setAnswered] = useState(0)
  const [open, setOpen] = useState<string | null>(start.questions[0]?.id ?? null)
  const [draft, setDraft] = useState('')
  const [since] = useState(() => Date.now() - 74_000)
  const pushed = useRef(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const working = threadState === 'working'
  const index = Math.min(at, Math.max(0, questions.length - 1))
  const q = questions[index]

  const setAt = (i: number) => {
    setAtRaw(i)
    setQuestions((qs) => qs.map((x, n) => (n === i ? { ...x, fresh: false } : x)))
  }

  const answer = (q: PushedQuestion, a: QuestionAnswer) => {
    setItems((xs) => [...xs, { kind: 'answered', id: nextId(), what: `${q.title}:`, answer: answerText(q, a), ...(a.kind === 'skip' ? { denied: true } : {}) }])
    setQuestions((qs) => {
      const rest = qs.filter((x) => x.id !== q.id)
      const next = rest[Math.min(index, rest.length - 1)]
      setOpen(next?.id ?? null)
      return rest.map((x) => (x === next ? { ...x, fresh: false } : x))
    })
    setAnswered((n) => n + 1)
    setDraft('')
    // An answer wakes a stopped agent; a working one takes it in its running turn.
    setThreadState('working')
    if (!pushed.current && state !== 'one') {
      pushed.current = true
      timers.current.push(window.setTimeout(() => setQuestions((qs) => [...qs, { ...ARRIVING, fresh: true }]), 2600))
    }
  }

  const dock: Dock = { questions, at: index, setAt, answer, aside, setAside, phone }

  // Which question the message box answers, if any.
  const answering = aside ? undefined : concept === 'ghost' ? q : concept === 'picks' ? questions.find((x) => x.id === open) : undefined

  const send = () => {
    const text = draft.trim()
    if (!text) return
    if (answering) {
      const option = optionOf(answering, text)
      answer(answering, option ? { kind: 'option', label: option } : { kind: 'words', text })
      return
    }
    setItems((xs) => [...xs, { kind: 'user', id: nextId(), text, steered: working }])
    setDraft('')
    setThreadState('working')
  }

  const stop = () => {
    timers.current.forEach(clearTimeout)
    setItems((xs) => [...xs.map((x) => (x.kind === 'work' ? { ...x, live: false, seconds: x.seconds || 74 } : x)), { kind: 'stopped', id: nextId() }])
    setThreadState('idle')
  }

  const takePick = (q: PushedQuestion) => (q.options ? answer(q, { kind: 'option', label: q.pick!.answer }) : answer(q, { kind: 'pick' }))

  const answeringProps = answering
    ? {
        answering: {
          prompt:
            concept === 'picks'
              ? `Enter agrees, or answer “${answering.title}” in your own words`
              : answering.options
                ? `Pick 1–${answering.options.length}, or answer in your own words`
                : 'Your answer',
          ...(answering.pick ? { onTakePick: () => takePick(answering) } : {}),
          ...(concept === 'ghost' && answering.pick ? { ghost: <GhostPick q={answering} phone={phone} /> } : {}),
        },
      }
    : {}

  const top = !questions.length
    ? undefined
    : aside
      ? concept === 'sheet'
        ? undefined
        : <WaitingLine dock={dock} />
      : concept === 'ghost'
        ? <GhostQuestion dock={dock} />
        : concept === 'picks'
          ? <PicksList dock={dock} open={open} onOpen={setOpen} />
          : undefined

  const sheetOpen = concept === 'sheet' && !aside && (questions.length > 0 || answered > 0)
  useEffect(() => {
    if (!sheetOpen || questions.length) return
    const t = window.setTimeout(() => {
      setAside(true)
      setAnswered(0)
    }, 1600)
    return () => clearTimeout(t)
  }, [sheetOpen, questions.length])

  const meter = <ContextMeter context={{ used: 180_000, size: 1_000_000 }} limits={LIMITS} plan="Claude Max" onCompact={() => {}} />

  const foot = (
    <>
      {concept === 'deck' && !aside && questions.length > 0 && <DeckCard dock={dock} />}
      {concept === 'sheet' && aside && <SheetPill dock={dock} />}
      <Composer
        value={draft}
        onChange={setDraft}
        state={threadState}
        onSend={send}
        onStop={stop}
        autoFocus={concept === 'ghost' || concept === 'picks'}
        workingSince={since}
        {...answeringProps}
        top={top}
        meter={meter}
        footer={<ModelControls runtime="claude-code" models={MODELS} model={MODELS[0].id} onModel={() => {}} effort="high" onEffort={() => {}} fast={false} onFast={() => {}} />}
      />
    </>
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
      <ChatThread
        items={items}
        state={threadState}
        actions={{ onEdit: () => {}, onBranch: () => {}, canUndoFiles: true }}
        footer={<div className="flex flex-col">{foot}</div>}
      />
      {sheetOpen && <Sheet dock={dock} total={answered + questions.length} answered={answered} />}
    </div>
  )
}

/** "Design · states", with the Tweaks folded in. */
function DesignPanel({ state, onPick, concept, onConcept }: { state: StateKey; onPick: (s: StateKey) => void; concept: Concept; onConcept: (c: Concept) => void }) {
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
      style={{ position: 'fixed', right: 12, top: 12, width: 420, zIndex: 1000 }}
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
      <div className="flex flex-wrap items-center gap-1 border-t border-dashed border-border-strong px-1.5 pt-1.5">
        <span className="mr-1 font-mono text-text-secondary">Tweaks · Concept</span>
        {CONCEPTS.map((c) => (
          <button key={c.key} type="button" aria-pressed={c.key === concept} onClick={() => onConcept(c.key)} className={pill(c.key === concept)}>
            {c.label}
          </button>
        ))}
      </div>
      <p className="m-0 px-2 pb-0.5 leading-4">{CONCEPTS.find((c) => c.key === concept)!.hint}</p>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const [tweaks, setTweak] = useDesignTweaks({ Concept: 'ghost' as Concept })
  const concept = CONCEPTS.some((c) => c.key === tweaks.Concept) ? tweaks.Concept : 'ghost'
  useDesignReport(state, tweaks)
  const isPhone = useIsPhone()
  const go = (next: StateKey) => {
    setState(next)
    writeState(next)
  }
  const phoneFrame = state === 'phone' || isPhone
  const column = <ChatColumn key={`${state}:${concept}`} state={state} concept={concept} />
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
      <DesignPanel state={state} onPick={go} concept={concept} onConcept={(c) => setTweak('Concept', c)} />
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
