import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { QuestionAnswer } from '@runcastle/core'
import { trpc } from '../trpc'
import type { RouterOutputs } from '../lib/api'
import { useToast } from '../lib/toast'
import { useIsPhone } from '../lib/use-phone'
import { useLivePoll } from '../lib/live'
import { isTyping } from '../lib/stage-expand'
import { IconCheck, IconChevronRight, IconX } from '../icons'
import { BARE_BUTTON, Dialog, Kbd, cx } from '../ui'
import { QuestionSheet, nextOpen, questionKey, sameAnswer, type Entry } from './chat/thread/QuestionsDock'

/**
 * One queue for every waiting question (one-queue-for-every-waiting-question):
 * every open question the project's leads and epics pushed, answered in one
 * flow. The questions box's own sheet (`QuestionSheet`), so the keys are the
 * same ones, in a dialog over the app; on a phone, a sheet from the foot.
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

/** G opens the queue, unless a dialog (the palette, the queue itself) has the keys. */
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

/* ─────────────────────────── the queue ─────────────────────────── */

/**
 * The queue's dialog. `projectId` absent: every open project's questions
 * (opened from Portfolio Home), each line then naming its project too.
 */
export function QuestionQueue({
  open,
  onClose,
  projectId,
  onOpenChat,
}: {
  open: boolean
  onClose: () => void
  projectId?: string | undefined
  /** Go to the chat a question waits in; the queue closes first. */
  onOpenChat: (q: WaitingQuestion) => void
}) {
  if (!open) return null
  return <QueueDialog onClose={onClose} projectId={projectId} onOpenChat={onOpenChat} />
}

function QueueDialog({ onClose, projectId, onOpenChat }: { onClose: () => void; projectId?: string | undefined; onOpenChat: (q: WaitingQuestion) => void }) {
  const toast = useToast()
  const list = trpc.thread.waitingQuestions.useQuery(projectId ? { projectId } : {}, { refetchInterval: useLivePoll() })
  const answerM = trpc.thread.answerQuestion.useMutation({ onError: (e) => toast.push(e.message) })
  const queue = useQuestionQueue(list.data, (q, answer) => answerM.mutateAsync({ threadId: q.threadId, questionId: q.id, answer }))
  return (
    <QueueView
      queue={queue}
      everyProject={!projectId}
      onClose={onClose}
      onOpenChat={(q) => {
        onClose()
        onOpenChat(q)
      }}
    />
  )
}

/** The dialog over a queue's state: what the design page mounts with canned questions. */
export function QueueView({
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
  return (
    <Dialog
      open
      onClose={onClose}
      size={phone ? 'sheet' : 'md'}
      label="Questions waiting"
      className={phone ? 'max-h-[88dvh]' : undefined}
    >
      {!queue.loaded ? null : clear ? (
        <ClearPanel answered={queue.answered} skipped={queue.skipped} onClose={onClose} phone={phone} />
      ) : (
        <QuestionSheet
          entries={entries}
          at={at}
          onAt={queue.setAt}
          onAnswer={queue.answer}
          onClose={onClose}
          phone={phone}
          frame={cx('relative flex flex-col', phone ? 'min-h-0' : 'max-h-[min(680px,84dvh)]')}
          closeAs={{ label: 'Close the queue', icon: <IconX /> }}
          groupOf={(e) => (e.q as WaitingQuestion).threadId}
          keyOf={(e) => keyOf(e.q as WaitingQuestion)}
          head={(e) => <HomeLine q={e.q as WaitingQuestion} withProject={everyProject} onOpen={onOpenChat} />}
        />
      )}
    </Dialog>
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
function ClearPanel({ answered, skipped, onClose, phone }: { answered: number; skipped: number; onClose: () => void; phone: boolean }) {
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
    <section aria-label="Questions waiting" className={cx('flex flex-col items-center text-center', phone ? 'px-5 pt-6 pb-4' : 'px-6 pt-10 pb-8')}>
      <span className="flex size-9 items-center justify-center rounded-full bg-fill text-success">
        <IconCheck size={18} />
      </span>
      <h3 className="m-0 mt-4 text-lg font-semibold text-text">All caught up</h3>
      <p className="m-0 mt-1.5 max-w-[40ch] text-md text-pretty text-text-secondary">{said}</p>
      <button
        ref={done}
        type="button"
        onClick={onClose}
        className={cx(
          BARE_BUTTON,
          'mt-6 flex h-8 cursor-pointer items-center gap-2 rounded-md px-3 text-md text-text-secondary transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text focus-visible:bg-fill',
        )}
      >
        Close
        {!phone && <Kbd>Esc</Kbd>}
      </button>
    </section>
  )
}

/* ─────────────────────────── the sidebar's line ─────────────────────────── */

/**
 * The sidebar's way in, over the epics while any question waits: the count
 * beside the needs-you dot, and G. Nothing while none waits.
 */
export function QueueEntry({ count, onOpen, phone }: { count: number; onOpen: () => void; phone: boolean }) {
  if (count === 0) return null
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        BARE_BUTTON,
        'flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left transition-colors duration-(--dur-1) ease-app hover:bg-fill animate-rise-in',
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
