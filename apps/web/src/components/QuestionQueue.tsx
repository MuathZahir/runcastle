import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { QuestionAnswer } from '@runcastle/core'
import { trpc } from '../trpc'
import type { RouterOutputs } from '../lib/api'
import { useToast } from '../lib/toast'
import { useIsPhone } from '../lib/use-phone'
import { useLivePoll } from '../lib/live'
import { isTyping } from '../lib/stage-expand'
import { IconCheck, IconChevronRight, IconX } from '../icons'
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
    <div className="flex min-h-0 flex-1 flex-col px-6 pt-5 pb-5">
      <QuestionSheet
        entries={queue.entries}
        at={queue.at}
        onAt={queue.setAt}
        onAnswer={queue.answer}
        onClose={onClose}
        phone={false}
        frame="relative flex min-h-0 flex-1 flex-col -mx-6"
        closeAs={null}
        keyOf={(e) => keyOf(e.q as WaitingQuestion)}
      />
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
      head={(e) => <HomeLine q={e.q as WaitingQuestion} withProject={everyProject} onOpen={onOpenChat} />}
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

/** Where the question waits, as a link into that chat. */
function HomeLine({ q, withProject, onOpen }: { q: WaitingQuestion; withProject: boolean; onOpen: (q: WaitingQuestion) => void }) {
  const parts = homeParts(q, withProject)
  const crumbs: ReactNode[] = []
  parts.forEach((p, i) => {
    if (i > 0) crumbs.push(<IconChevronRight key={`s${i}`} size={12} className="shrink-0 text-text-disabled" />)
    crumbs.push(
      <span key={i} className={cx('truncate', i === parts.length - 1 ? 'text-text-secondary group-hover/home:text-text' : 'shrink-[2]')}>
        {p}
      </span>,
    )
  })
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onOpen(q)}
      title={`Open the chat: ${parts.join(' › ')}`}
      className={cx(
        BARE_BUTTON,
        'group/home mb-2 flex max-w-full min-w-0 cursor-pointer items-center gap-1 text-sm text-text-tertiary transition-colors duration-(--dur-1) ease-app',
      )}
    >
      {crumbs}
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

/* ─────────────────────────── the sidebar's line ─────────────────────────── */

/**
 * The sidebar's way in, over the epics while any question waits: the count
 * beside the needs-you dot, and G. Nothing while none waits.
 */
export function QueueEntry({ count, onOpen, phone, current = false }: { count: number; onOpen: () => void; phone: boolean; current?: boolean }) {
  if (count === 0) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={current ? 'page' : undefined}
      className={cx(
        BARE_BUTTON,
        'flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left transition-colors duration-(--dur-1) ease-app hover:bg-fill animate-rise-in',
        current && 'bg-fill',
        phone ? 'h-11' : 'h-8',
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <span aria-hidden className="size-1.5 rounded-full bg-warning" />
      </span>
      <span className="min-w-0 flex-1 truncate text-md text-text">{questionsWaitingWords(count)}</span>
      {!phone && <Kbd>G</Kbd>}
    </button>
  )
}
