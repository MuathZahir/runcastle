import { useEffect, useMemo, useRef, useState } from 'react'
import type { QuestionAnswer } from '@runcastle/core'
import { trpc } from '../trpc'
import type { RouterOutputs } from '../lib/api'
import { useToast } from '../lib/toast'
import { useIsPhone } from '../lib/use-phone'
import { useLivePoll } from '../lib/live'
import { isTyping } from '../lib/stage-expand'
import { relTimeAgo } from '../lib/format'
import { initialsOf } from '../lib/project-rail'
import { epicStyle } from '../lib/epic-look'
import { EpicGlyph } from './SidebarEpics'
import { IconArrowRight, IconCheck, IconChevronRight, IconX } from '../icons'
import { BARE_BUTTON, Kbd, Page, PageHeader, cx } from '../ui'
import { PhoneChatBar } from './phone/PhoneChatBar'
import { QuestionSheet, nextOpen, questionKey, sameAnswer, type Entry } from './chat/thread/QuestionsDock'

/**
 * One queue for every waiting question (one-queue-for-every-waiting-question):
 * every open question the project's leads and epics pushed, answered in one
 * flow. The questions box's own sheet (`QuestionSheet`), so the keys are the
 * same ones, on a page of its own (the human asked for a full page, not an
 * overlay).
 * Each answer goes to its own chat at once, as it does from that chat's box.
 */

export type WaitingQuestion = RouterOutputs['thread']['waitingQuestions'][number]
type QueueEntry = Entry & { q: WaitingQuestion }

/** A question's key across chats, the one its chat's box keys its draft by. */
const keyOf = (q: Pick<WaitingQuestion, 'threadId' | 'id'>) => questionKey(q.threadId, q.id)

/** "5 questions waiting". */
export function questionsWaitingWords(n: number): string {
  return `${n} ${n === 1 ? 'question' : 'questions'} waiting`
}

/** G opens the queue, anywhere outside a field. */
export function isQueueShortcut(e: KeyboardEvent): boolean {
  return (e.key === 'g' || e.key === 'G') && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)
}

/** G opens the questions page, unless a dialog (the palette, Settings) has the keys. */
export function useQueueShortcut(open: () => void): void {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isQueueShortcut(e) || document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** Where a question waits, as its line in the queue reads it: [project ›] [epic ›] feature, or the epic alone. */
export function homeParts(q: WaitingQuestion, withProject: boolean): string[] {
  const parts = withProject ? [q.projectName] : []
  if (q.home.kind === 'epic') return [...parts, q.home.name]
  return [...parts, ...(q.home.epic ? [q.home.epic.name] : []), q.home.title]
}

/* ─────────────────────────── state ─────────────────────────── */

/**
 * The queue over the server's open questions, from the moment it opens: the
 * questions in view stay, answered ones with their answer, so the bar shows
 * the way through. A question that arrives joins the end; one that leaves
 * without an answer from here (the agent removed it, or it was answered in its
 * own chat) leaves the bar. The question in view never moves under the cursor.
 */
export function useQuestionQueue(open: readonly WaitingQuestion[] | undefined, send: (q: WaitingQuestion, a: QuestionAnswer) => Promise<unknown>) {
  const [kept, setKept] = useState<WaitingQuestion[]>([])
  const [sent, setSent] = useState<Record<string, QuestionAnswer>>({})
  const [atKey, setAtKey] = useState<string | null>(null)
  const sentRef = useRef(sent)
  sentRef.current = sent

  useEffect(() => {
    if (!open) return
    setKept((was) => {
      const now = new Map(open.map((q) => [keyOf(q), q]))
      const stay = was.filter((q) => now.has(keyOf(q)) || sentRef.current[keyOf(q)])
      const had = new Set(stay.map(keyOf))
      return [...stay.map((q) => now.get(keyOf(q)) ?? q), ...open.filter((q) => !had.has(keyOf(q)))]
    })
  }, [open])

  const entries: QueueEntry[] = kept.map((q) => ({ q, answer: sent[keyOf(q)] }))
  const found = entries.findIndex((e) => keyOf(e.q) === atKey)
  // The one in view left (removed by its agent): the next open one stands in.
  const at = found >= 0 ? found : Math.max(0, entries.findIndex((e) => !e.answer))

  const answer = (i: number, a: QuestionAnswer) => {
    const e = entries[i]
    if (!e) return
    const key = keyOf(e.q)
    if (!sameAnswer(e.answer, a)) {
      setSent((s) => ({ ...s, [key]: a }))
      send(e.q, a).catch(() => {
        // Refused (the question went while you answered): it leaves the queue.
        setSent((s) => {
          const { [key]: _gone, ...rest } = s
          return rest
        })
        setKept((ks) => ks.filter((q) => keyOf(q) !== key))
      })
    }
    const next = entries.map((x, n) => (n === i ? { ...x, answer: a } : x))
    const after = nextOpen(next, i)
    setAtKey(after !== undefined ? keyOf(next[after]!.q) : null)
  }

  const answered = entries.filter((e) => e.answer && e.answer.kind !== 'skip').length
  const skipped = entries.filter((e) => e.answer?.kind === 'skip').length
  return {
    entries,
    at,
    setAt: (i: number) => setAtKey(entries[i] ? keyOf(entries[i]!.q) : null),
    answer,
    /** Nothing left open: the queue is clear. */
    clear: entries.every((e) => !!e.answer),
    answered,
    skipped,
    loaded: open !== undefined,
  }
}

/* ─────────────────────────── the page ─────────────────────────── */

/**
 * The page of every waiting question, in the body beside the sidebar (on
 * Portfolio Home, in place of the cards). `projectId` absent: every open
 * project's questions, each line then naming its project too. `onClose` is
 * Esc and the phone bar's Back: the shell steps back to where you were.
 */
export function QuestionsPage({
  projectId,
  onClose,
  onOpenChat,
}: {
  projectId?: string | undefined
  onClose: () => void
  /** Go to the chat a question waits in. */
  onOpenChat: (q: WaitingQuestion) => void
}) {
  const toast = useToast()
  const list = trpc.thread.waitingQuestions.useQuery(projectId ? { projectId } : {}, { refetchInterval: useLivePoll() })
  const answerM = trpc.thread.answerQuestion.useMutation({ onError: (e) => toast.push(e.message) })
  const queue = useQuestionQueue(list.data, (q, answer) => answerM.mutateAsync({ threadId: q.threadId, questionId: q.id, answer }))
  return <QueuePage queue={queue} everyProject={!projectId} onClose={onClose} onOpenChat={onOpenChat} />
}

/**
 * One chat's waiting questions, in the panel beside that chat (the human's
 * "open the tab like the design tab"): the same queue, narrowed to the chat
 * `isHere` picks, at the panel's full height. `onClose` is Esc and the close
 * button: the panel closes.
 */
export function ChatQuestions({
  projectId,
  isHere,
  onClose,
}: {
  projectId: string
  /** Whether a waiting question is this chat's. */
  isHere: (q: WaitingQuestion) => boolean
  onClose: () => void
}) {
  const toast = useToast()
  const list = trpc.thread.waitingQuestions.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  const here = useRef(isHere)
  here.current = isHere
  const mine = useMemo(() => list.data?.filter((q) => here.current(q)), [list.data])
  const answerM = trpc.thread.answerQuestion.useMutation({ onError: (e) => toast.push(e.message) })
  const queue = useQuestionQueue(mine, (q, answer) => answerM.mutateAsync({ threadId: q.threadId, questionId: q.id, answer }))
  return <ChatQuestionsView queue={queue} onClose={onClose} />
}

/** The panel over one chat's queue: what the design page mounts with canned questions. */
export function ChatQuestionsView({ queue, onClose }: { queue: ReturnType<typeof useQuestionQueue>; onClose: () => void }) {
  if (!queue.loaded) return null
  if (queue.clear) return <ClearPanel answered={queue.answered} skipped={queue.skipped} onClose={onClose} phone={false} done="Close" />
  return (
    <div className="flex flex-col px-6 pt-5 pb-6">
      <QuestionSheet
        entries={queue.entries}
        at={queue.at}
        onAt={queue.setAt}
        onAnswer={queue.answer}
        onClose={onClose}
        phone={false}
        frame="relative flex flex-col -mx-6"
        closeAs={null}
        keyOf={(e) => keyOf(e.q as WaitingQuestion)}
      />
      {queue.entries.length > 1 && (
        // Everything this chat asked, under the one in view: what is still to come, and the way back to one.
        <div className="mt-3 border-t border-border pt-5">
          <h4 className="m-0 mb-2 text-xs font-medium text-text-tertiary">All {queue.entries.length} questions</h4>
          <ol className="m-0 -mx-2.5 flex list-none flex-col gap-px p-0">
            {queue.entries.map((e, i) => (
              <li key={keyOf(e.q)}>
                <button
                  type="button"
                  aria-current={i === queue.at ? 'step' : undefined}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => queue.setAt(i)}
                  className={cx(
                    BARE_BUTTON,
                    'flex h-9 w-full min-w-0 cursor-pointer items-center gap-3 rounded-md px-2.5 text-left text-md transition-colors duration-(--dur-1) ease-app',
                    i === queue.at ? 'card text-text' : 'text-text-secondary hover:bg-fill hover:text-text',
                  )}
                >
                  <span className="w-3 shrink-0 font-mono text-xs text-text-tertiary tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{e.q.title}</span>
                  {e.answer ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-text-tertiary">
                      {e.answer.kind !== 'skip' && <IconCheck size={12} className="text-accent" />}
                      {e.answer.kind === 'skip' ? 'Skipped' : 'Answered'}
                    </span>
                  ) : (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
                  )}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

/** The page over a queue's state: what the design page mounts with canned questions. */
export function QueuePage({
  queue,
  everyProject,
  onClose,
  onOpenChat,
}: {
  queue: ReturnType<typeof useQuestionQueue>
  everyProject: boolean
  onClose: () => void
  onOpenChat: (q: WaitingQuestion) => void
}) {
  const phone = useIsPhone()
  const { entries, at, clear } = queue
  const left = entries.filter((e) => !e.answer).length
  const chats = new Set(entries.filter((e) => !e.answer).map((e) => e.q.threadId)).size
  const projects = new Set(entries.filter((e) => !e.answer).map((e) => e.q.projectId)).size
  // The page has no field to hold the keys once the queue is clear: Esc still leaves.
  useEffect(() => {
    if (!clear || phone) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [clear, phone, onClose])

  const body = !queue.loaded ? null : clear ? (
    <ClearPanel answered={queue.answered} skipped={queue.skipped} onClose={onClose} phone={phone} />
  ) : (
    <QuestionSheet
      entries={entries}
      at={at}
      onAt={queue.setAt}
      onAnswer={queue.answer}
      onClose={onClose}
      phone={phone}
      frame={cx('relative flex min-h-0 flex-col', phone ? 'flex-1' : '-mx-6')}
      closeAs={{ label: 'Leave the questions', icon: <IconX /> }}
      groupOf={(e) => (e.q as WaitingQuestion).threadId}
      keyOf={(e) => keyOf(e.q as WaitingQuestion)}
      head={(e) => <SourceBand q={e.q as WaitingQuestion} withProject={everyProject} onOpen={onOpenChat} phone={phone} />}
    />
  )

  if (phone) {
    return (
      <section aria-label="Questions waiting" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <PhoneChatBar title="Questions waiting" onBack={onClose} />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{body}</div>
      </section>
    )
  }
  return (
    <section aria-label="Questions waiting" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <Page routeKey="questions">
        <PageHeader
          title="Questions waiting"
          meta={
            queue.loaded && !clear
              ? [
                  { strong: left, text: 'left' },
                  { strong: chats, text: chats === 1 ? 'chat' : 'chats' },
                  everyProject && { strong: projects, text: projects === 1 ? 'project' : 'projects' },
                ]
              : undefined
          }
        />
        <div className="mt-8">{body}</div>
      </Page>
    </section>
  )
}

/** The wash a question's band wears in its epic's colour, as the sidebar's epic head does, over any ground. */
const EPIC_BAND =
  'bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_16%,transparent),color-mix(in_oklab,var(--epic)_5%,transparent)_75%)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--epic)_18%,transparent)]'

/** The fine grid at the band's far end, as on the sidebar's epic head. */
const EPIC_BAND_GRID =
  'pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px)] [background-size:10px_10px] [mask-image:linear-gradient(to_left,black,transparent)]'

/** The epic a question belongs to: its own chat's, or its feature's; none for a feature outside every epic. */
export function epicOf(q: WaitingQuestion) {
  return q.home.kind === 'epic' ? q.home : q.home.epic
}

/**
 * Where the question comes from, as a band over it in its epic's colour and
 * icon (the sidebar's epic head, so the eye matches the two): [project ›]
 * epic › feature, how long it has waited, and the way into that chat.
 */
export function SourceBand({
  q,
  withProject,
  onOpen,
  phone = false,
}: {
  q: WaitingQuestion
  withProject: boolean
  onOpen: (q: WaitingQuestion) => void
  /** A phone has room for the names only: when it was asked and the words "Open chat" go. */
  phone?: boolean
}) {
  const epic = epicOf(q)
  const feature = q.home.kind === 'feature' ? q.home.title : null
  const sep = <IconChevronRight size={12} className="shrink-0 text-text-disabled" />
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onOpen(q)}
      title={`Open the chat: ${homeParts(q, withProject).join(' › ')}`}
      style={epic ? epicStyle(epic.color) : undefined}
      className={cx(
        BARE_BUTTON,
        'group/home relative isolate mb-5 flex h-10 w-full min-w-0 cursor-pointer items-center gap-2 overflow-hidden rounded-lg pr-3 pl-2.5 text-left text-md',
        epic ? EPIC_BAND : 'card',
      )}
    >
      {epic && <span aria-hidden className={EPIC_BAND_GRID} />}
      {withProject && (
        <>
          <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-fill-strong text-[10px] font-semibold text-text-secondary">
            {initialsOf(q.projectName)}
          </span>
          {!phone && <span className="shrink-[3] truncate text-text-secondary">{q.projectName}</span>}
          {!phone && sep}
        </>
      )}
      <EpicGlyph quiet={!epic} color={epic?.color} icon={epic?.icon} />
      {epic && <span className={cx('truncate font-medium', feature ? 'shrink-[2] text-(--epic-text)' : 'text-text')}>{epic.name}</span>}
      {epic && feature && sep}
      {feature && <span className="truncate font-medium text-text">{feature}</span>}
      <span className="min-w-2 flex-1" />
      {!phone && <span className="shrink-0 text-xs text-text-tertiary tabular-nums">Asked {relTimeAgo(q.at)}</span>}
      <span className="flex shrink-0 items-center gap-1 pl-2 text-sm text-text-secondary transition-colors duration-(--dur-1) ease-app group-hover/home:text-text">
        {!phone && 'Open chat'}
        <IconArrowRight size={14} />
      </span>
    </button>
  )
}

/** None left open: how it went, and the way out. */
function ClearPanel({
  answered,
  skipped,
  onClose,
  phone,
  done: doneLabel = 'Back',
}: {
  answered: number
  skipped: number
  onClose: () => void
  phone: boolean
  /** The way out's words: Back from the page, Close from a chat's panel. */
  done?: string
}) {
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!phone) done.current?.focus({ preventScroll: true })
  }, [phone])
  const said =
    answered + skipped === 0
      ? 'No questions are waiting.'
      : skipped === 0
        ? `${answered} answered. Each went to its chat as you went.`
        : `${answered} answered, ${skipped} skipped. Each went to its chat as you went.`
  return (
    <div className={cx('flex flex-col items-center text-center', phone ? 'px-5 pt-10 pb-4' : 'pt-12 pb-8')}>
      <span className="flex size-9 items-center justify-center rounded-full bg-fill text-success">
        <IconCheck size={18} />
      </span>
      <h3 className="m-0 mt-4 text-lg font-semibold text-text">All caught up</h3>
      <p className="m-0 mt-1.5 max-w-[40ch] text-md text-pretty text-text-secondary">{said}</p>
      <button
        ref={done}
        type="button"
        onClick={onClose}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          onClose()
        }}
        className={cx(
          BARE_BUTTON,
          'mt-6 flex h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-md text-text-secondary transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text focus-visible:bg-fill',
        )}
      >
        {doneLabel}
        {!phone && <Kbd>Esc</Kbd>}
      </button>
    </div>
  )
}

/* ─────────────────────────── the way in ─────────────────────────── */

/**
 * Design-only, while the look waits for the human's yes: the design page's
 * Tweaks menu moves the sidebar's card back over the epics to compare.
 */
export const designTweak = { entryAtTop: false }


/** The epics asking, each once, in the order their questions wait; `null` stands for features outside every epic. */
export function askingEpics(questions: readonly WaitingQuestion[]) {
  const seen = new Map<string, ReturnType<typeof epicOf>>()
  for (const q of questions) {
    const epic = epicOf(q)
    const key = epic?.threadId ?? ''
    if (!seen.has(key)) seen.set(key, epic)
  }
  return [...seen.values()]
}

/** "in 4 chats", "in 5 chats across 2 projects", or the one chat's name. */
export function askingWords(questions: readonly WaitingQuestion[], everyProject: boolean): string {
  const chats = new Set(questions.map((q) => q.threadId)).size
  const projects = new Set(questions.map((q) => q.projectId)).size
  const first = questions[0]
  if (chats === 1 && first) return first.home.kind === 'epic' ? first.home.name : first.home.title
  return `in ${chats} chats${everyProject && projects > 1 ? ` across ${projects} projects` : ''}`
}

/**
 * The way into the questions page, a card while any question waits: the count
 * in the needs-you colour, the epics asking as their own marks, and G. In the
 * sidebar's foot with the live drives (it stays put while the list above
 * scrolls and never pushes it down), and over the projects page's cards.
 * Nothing while none waits.
 */
export function QuestionsCard({
  questions,
  onOpen,
  phone,
  current = false,
  everyProject = false,
}: {
  questions: readonly WaitingQuestion[]
  onOpen: () => void
  phone: boolean
  current?: boolean
  everyProject?: boolean
}) {
  const count = questions.length
  if (count === 0) return null
  const epics = askingEpics(questions)
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={current ? 'page' : undefined}
      aria-label={`${questionsWaitingWords(count)}: answer them`}
      className={cx(
        BARE_BUTTON,
        'card flex w-full shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left transition-colors duration-(--dur-1) ease-app animate-rise-in',
        current ? 'bg-fill-strong' : 'hover:bg-fill-strong',
        phone ? 'py-3' : 'py-2',
      )}
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--color-warning)_16%,transparent)] text-md font-semibold text-warning-text tabular-nums">
        {count > 99 ? '99+' : count}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-md text-text">{count === 1 ? 'Question waiting' : 'Questions waiting'}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
          <span className="flex shrink-0 items-center gap-0.5">
            {epics.slice(0, 4).map((epic) => (
              <EpicGlyph key={epic?.threadId ?? ''} small quiet={!epic} color={epic?.color} icon={epic?.icon} />
            ))}
          </span>
          <span className="truncate">{askingWords(questions, everyProject)}</span>
        </span>
      </span>
      {!phone && <Kbd>G</Kbd>}
    </button>
  )
}
