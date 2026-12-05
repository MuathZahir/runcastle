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
import { answerText, type PushedQuestion, type QuestionAnswer } from '../src/components/chat/thread/QuestionsDock'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { LIMITS, MODELS, MOMENTS } from './chat-data'
import { ARRIVING, FILE_NAME, IMAGES, LONG_NOTES, PAGE_SIZE, SEVERAL } from './pushed-questions-data'
import { QuestionPill, QuestionSheet, QuestionsFooter, isOpen, isOpenShortcut, sameAnswer, type Entry } from './pushed-questions-sheet'

/**
 * Questions the agent pushes while it keeps working
 * (docs/features/questions-arrive-while-the-agent-works), in a working feature
 * chat: the focus sheet in the message box's place, folding into a pill (see
 * pushed-questions-sheet.tsx). All live on canned replies: answer, skip, change
 * an answer, move between questions, go back to the message box; after the
 * first answer the agent pushes a new question, as it would.
 *
 * States: ?state=one | several | stopped | choices | review | typing | phone.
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

type StateKey = 'one' | 'several' | 'stopped' | 'choices' | 'review' | 'typing' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'one', label: 'One question', hint: 'The agent pushed a question and keeps working. Enter takes its recommendation; type to answer your own way.' },
  { key: 'several', label: 'Several', hint: 'Four open. Each answer reaches the agent at once and moves you to the next open one; a new question arrives a moment after the first.' },
  { key: 'stopped', label: 'Agent stopped', hint: 'It ran out of work with three open: the chat is marked and your phone pinged.' },
  { key: 'choices', label: 'One of a few', hint: 'Numbered choices: ↑ ↓ or a digit moves the highlight, which starts on the recommendation; Enter sends it.' },
  { key: 'review', label: 'Changing an answer', hint: 'Two answered, one skipped, one open. You went back to change one: type, or ↑ to the recommendation and Enter. The agent is told it changed.' },
  { key: 'typing', label: 'Writing a message', hint: 'You closed the questions (Esc) to write a message: the pill holds them. A new one arrives and waits there. ⌘↑ / Ctrl+↑ or a click opens them again.' },
  { key: 'phone', label: 'Phone', hint: 'Several questions at 390px: tap a choice, or type and send.' },
]

const WORKING_ITEMS = MOMENTS.find((m) => m.key === 'working')!.items
const IDLE_ITEMS: ThreadItem[] = MOMENTS.find((m) => m.key === 'idle')!.items

type Start = { items: ThreadItem[]; working: boolean; entries: Entry[]; at?: number; open: boolean; draft?: string; arrives?: boolean }

const fresh = (q: PushedQuestion): Entry => ({ q: { ...q, fresh: true } })
const open = (q: PushedQuestion): Entry => ({ q })

function sample(state: StateKey): Start {
  switch (state) {
    case 'one':
      return { items: WORKING_ITEMS, working: true, entries: [open(LONG_NOTES)], open: true }
    case 'stopped':
      return { items: IDLE_ITEMS, working: false, entries: [IMAGES, PAGE_SIZE, FILE_NAME].map(open), open: true }
    case 'choices':
      return { items: WORKING_ITEMS, working: true, entries: [PAGE_SIZE, FILE_NAME].map(open), open: true }
    case 'review':
      return {
        items: [
          ...WORKING_ITEMS,
          { kind: 'answered', id: 'r1', what: `${LONG_NOTES.title}:`, answer: LONG_NOTES.pick!.answer },
          { kind: 'answered', id: 'r2', what: `${IMAGES.title}:`, answer: 'Yes, but shrink them to half the page width' },
          { kind: 'answered', id: 'r3', what: `${PAGE_SIZE.title}:`, answer: 'Skipped', denied: true },
        ],
        working: true,
        entries: [
          { q: LONG_NOTES, answer: { kind: 'pick' } },
          { q: IMAGES, answer: { kind: 'words', text: 'Yes, but shrink them to half the page width' } },
          { q: PAGE_SIZE, answer: { kind: 'skip' } },
          open(FILE_NAME),
        ],
        at: 1,
        open: true,
      }
    case 'typing':
      return { items: WORKING_ITEMS, working: true, entries: SEVERAL.map(open), open: false, draft: 'Also: can the export keep the note’s tags at the top?', arrives: true }
    default:
      return { items: WORKING_ITEMS, working: true, entries: [fresh(LONG_NOTES), ...[IMAGES, PAGE_SIZE, FILE_NAME].map(open)], open: true }
  }
}

let seq = 0
const nextId = () => `live${++seq}`

function ChatColumn({ state }: { state: StateKey }) {
  const start = sample(state)
  const phone = useIsPhone() || state === 'phone'
  const [items, setItems] = useState(start.items)
  const [threadState, setThreadState] = useState<ThreadState>(start.working ? 'working' : 'idle')
  const [entries, setEntries] = useState(start.entries)
  const [at, setAtRaw] = useState(start.at ?? 0)
  const [opened, setOpened] = useState(start.open)
  const [draft, setDraft] = useState(start.draft ?? '')
  const [since] = useState(() => Date.now() - 74_000)
  const box = useRef<HTMLTextAreaElement>(null)
  const pushed = useRef(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const working = threadState === 'working'

  const setAt = (i: number) => {
    setAtRaw(i)
    setEntries((es) => es.map((e, n) => (n === i && e.q.fresh ? { ...e, q: { ...e.q, fresh: false } } : e)))
  }

  const close = () => {
    setOpened(false)
    if (!phone) window.setTimeout(() => box.current?.focus({ preventScroll: true }), 320)
  }

  const arrive = (q: PushedQuestion) => {
    setEntries((es) => [...es, fresh(q)])
    // Arriving with the message box empty, it opens in the box's place; with a message half-written, it waits in the pill.
    setOpened((o) => o || (draftRef.current.trim() === '' && document.activeElement !== box.current))
  }
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => {
    if (!start.arrives) return
    const t = window.setTimeout(() => arrive(ARRIVING), 1800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const answer = (i: number, a: QuestionAnswer) => {
    const e = entries[i]
    if (!e) return
    const changed = !!e.answer
    const next = entries.map((x, n) => (n === i ? { ...x, answer: a } : x))
    if (!sameAnswer(e.answer, a)) {
      setItems((xs) => [
        ...xs,
        {
          kind: 'answered',
          id: nextId(),
          what: changed ? `${e.q.title}, changed:` : `${e.q.title}:`,
          answer: answerText(e.q, a),
          ...(a.kind === 'skip' ? { denied: true } : {}),
        },
      ])
      setEntries(next)
      // An answer wakes a stopped agent; a working one takes it in its running turn.
      setThreadState('working')
      if (!pushed.current && state !== 'one' && state !== 'review' && state !== 'typing') {
        pushed.current = true
        timers.current.push(window.setTimeout(() => arrive(ARRIVING), 2600))
      }
    }
    // On to the next open question after this one; none left, back to the message box.
    const after = [...next.slice(i + 1).map((x, n) => [x, i + 1 + n] as const), ...next.slice(0, i).map((x, n) => [x, n] as const)].find(([x]) => isOpen(x))
    if (after) setAt(after[1])
    else close()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (opened || !entries.length || !isOpenShortcut(e)) return
      e.preventDefault()
      setOpened(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [opened, entries.length])

  const send = () => {
    const text = draft.trim()
    if (!text) return
    setItems((xs) => [...xs, { kind: 'user', id: nextId(), text, steered: working }])
    setDraft('')
    setThreadState('working')
  }

  const stop = () => {
    timers.current.forEach(clearTimeout)
    setItems((xs) => [...xs.map((x) => (x.kind === 'work' ? { ...x, live: false, seconds: x.seconds || 74 } : x)), { kind: 'stopped', id: nextId() }])
    setThreadState('idle')
  }

  const meter = <ContextMeter context={{ used: 180_000, size: 1_000_000 }} limits={LIMITS} plan="Claude Max" onCompact={() => {}} />

  const composer = (
    <Composer
      value={draft}
      onChange={setDraft}
      state={threadState}
      onSend={send}
      onStop={stop}
      inputRef={box}
      workingSince={since}
      meter={meter}
      footer={<ModelControls runtime="claude-code" models={MODELS} model={MODELS[0].id} onModel={() => {}} effort="high" onEffort={() => {}} fast={false} onFast={() => {}} />}
    />
  )

  const foot = (
    <QuestionsFooter
      open={opened && entries.length > 0}
      pill={entries.length ? <QuestionPill entries={entries} phone={phone} onOpen={() => setOpened(true)} /> : null}
      sheet={<QuestionSheet entries={entries} at={Math.min(at, entries.length - 1)} onAt={setAt} onAnswer={answer} onClose={close} phone={phone} />}
      box={composer}
    />
  )

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
      <ChatThread items={items} state={threadState} actions={{ onEdit: () => {}, onBranch: () => {}, canUndoFiles: true }} footer={foot} />
    </div>
  )
}

/** "Design · states". */
function DesignPanel({ state, onPick }: { state: StateKey; onPick: (s: StateKey) => void }) {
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
