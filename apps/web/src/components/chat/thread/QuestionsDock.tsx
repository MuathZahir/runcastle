import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { questionAnswerText, sameQuestionAnswer, type PushedQuestion, type QuestionAnswer } from '@runcastle/core'
import { IconCheck, IconChevronDown, IconChevronUp, IconSend } from '../../../icons'
import { BARE_BUTTON, IconButton, Kbd, LINK, cx } from '../../../ui'
import { Tooltip } from '../../../ui/tooltip'
import { Markdown } from '../../Markdown'
import { isMacLike } from '../../../lib/platform'
import { DOCK_FRAME } from './AskDock'
import { OVER_THREAD } from './surfaces'
import { ShownFiles } from './ShownFiles'

/**
 * Questions the agent pushed while it keeps working
 * (questions-arrive-while-the-agent-works, decision 10): a sheet in the
 * message box's place, one question at a time. Closed, they fold into a pill
 * over the message box, and the box comes back.
 *
 * One field answers, and it holds the focus. Empty, it shows the agent's
 * recommendation and Enter takes it; typed into, Enter sends the words (on a
 * question of a few choices, a lone digit picks that choice). ← → move between
 * questions while the field is empty; ⌘⌫ / Ctrl+⌫ skips; Esc goes back to the
 * message box and ⌘↑ / Ctrl+↑ comes back. Approved design:
 * `preview/pushed-questions.html`.
 */

export type { PushedQuestion, QuestionAnswer }

/** A question with the human's current answer; none while it is open. */
export type Entry = { q: PushedQuestion; answer?: QuestionAnswer | undefined }

const MAC = typeof navigator !== 'undefined' && isMacLike(navigator.platform ?? '', navigator.userAgent ?? '')
const MOD = MAC ? '⌘' : 'Ctrl'
const TRANSITION = 'transition-colors duration-(--dur-1) ease-app'

export const isOpen = (e: Entry) => !e.answer
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** How an answer reads in the thread. */
export const answerText = (q: PushedQuestion, a: QuestionAnswer): string => questionAnswerText(q, a)

/** Whether two answers say the same, so coming back and keeping one changes nothing. */
export function sameAnswer(a: QuestionAnswer | undefined, b: QuestionAnswer): boolean {
  return !!a && sameQuestionAnswer(a, b)
}

/** ⌘↑ / Ctrl+↑ opens the questions from the message box. */
export function isOpenShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey?: boolean; shiftKey?: boolean }) {
  return e.key === 'ArrowUp' && !e.altKey && !e.shiftKey && (MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)
}

/** The agent's recommendation as an answer: its option when the question has choices. */
function recommended(q: PushedQuestion): QuestionAnswer {
  return q.options ? { kind: 'option', label: q.pick.answer } : { kind: 'pick' }
}

/** A question's key across chats: its id is only unique within its own chat. */
export const questionKey = (threadId: string | null, questionId: string) => `${threadId ?? ''}:${questionId}`

/** The next open question after `i`, wrapping round; none left, undefined. */
export function nextOpen(entries: readonly Entry[], i: number): number | undefined {
  for (let n = 1; n < entries.length; n++) {
    const j = (i + n) % entries.length
    if (isOpen(entries[j]!)) return j
  }
  return undefined
}

/* ─────────────────────────── pill ─────────────────────────── */

/** None left open: how many were answered, and how many skipped. */
function settled(entries: Entry[]): string {
  const skipped = entries.filter((e) => e.answer?.kind === 'skip').length
  if (skipped === 0) return `All ${entries.length} answered`
  if (skipped === entries.length) return `All ${entries.length} skipped`
  return `${entries.length - skipped} answered, ${skipped} skipped`
}

/** The questions folded away: how many wait, and the way back in. */
export function QuestionPill({ entries, onOpen, phone }: { entries: Entry[]; onOpen: () => void; phone: boolean }) {
  const open = entries.filter(isOpen).length
  return (
    // The raised ground is the wrapper's, so it stays solid: the button's own bare background and its see-through hover tint sit on top of it.
    <span className="inline-flex rounded-full bg-surface-raised shadow-popover">
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        BARE_BUTTON,
        TRANSITION,
        'flex h-9 cursor-pointer items-center gap-2.5 rounded-full pr-2.5 pl-4 text-md hover:bg-fill-strong',
      )}
    >
      {open ? <span className="text-text">{plural(open, 'question', 'questions')} for you</span> : <span className="text-text-secondary">{settled(entries)}</span>}
      {phone ? <IconChevronUp size={14} className="text-icon" /> : <Kbd>{`${MOD} ↑`}</Kbd>}
    </button>
    </span>
  )
}

/**
 * The questions folded away on a computer (one-queue-for-every-waiting-question):
 * one line resting on the message box, at its width, so it reads as part of
 * the place you answer from and never floats over the chat. It names what is
 * asked, and opens the questions.
 */
export function QuestionsBar({ entries, onOpen }: { entries: Entry[]; onOpen: () => void }) {
  const open = entries.filter(isOpen)
  const first = open[0]
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(BARE_BUTTON, TRANSITION, 'card flex h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg pr-2.5 pl-3.5 text-left text-md hover:bg-fill-strong')}
    >
      {first ? (
        <>
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
          <span className="shrink-0 text-text">{plural(open.length, 'question', 'questions')} for you</span>
          <span className="min-w-0 flex-1 truncate text-text-tertiary">
            {first.q.title}
            {open.length > 1 && `, and ${open.length - 1} more`}
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate text-text-secondary">{settled(entries)}</span>
      )}
      <span className="flex shrink-0 items-center gap-2 text-sm text-text-secondary">
        {first ? 'Answer' : 'Look again'}
        <Kbd>{`${MOD} ↑`}</Kbd>
      </span>
    </button>
  )
}

/**
 * The pill and the message box, or the sheet in the box's place. The box stays
 * mounted while hidden, so a half-written message survives.
 */
export function QuestionsFooter({ open, pill, sheet, box, wide = false }: { open: boolean; pill: ReactNode; sheet: ReactNode; box: ReactNode; wide?: boolean }) {
  return (
    <div className="flex flex-col">
      {/* The bar on a computer is full width and stands on the slot's solid ground, which reaches down to the box so no line shows between them; the phone's pill brings its own. */}
      {!open && pill && <div className={cx('flex justify-center', wide ? cx(OVER_THREAD, 'pb-2') : 'mb-3')}>{pill}</div>}
      <div className={open ? 'hidden' : undefined}>{box}</div>
      {open && sheet}
    </div>
  )
}

/* ─────────────────────────── the sheet ─────────────────────────── */

/**
 * What you typed per question, kept outside the sheet so closing it (Esc, the
 * queue's close, another chat) and opening it again finds the words still
 * there. Keyed by the sheet's `keyOf`, so a question has one draft wherever it
 * is answered from, its chat's box or the one queue. Sending clears it; it
 * lasts until the page reloads.
 */
const typed = new Map<string, string>()

/** How long the box must sit empty after you delete your text before the skip key skips. */
export const SKIP_PAUSE_MS = 600

export function QuestionSheet({
  entries,
  at,
  onAt,
  onAnswer,
  onClose,
  onType,
  phone,
  head,
  frame,
  bodyClass,
  closeAs,
  groupOf,
  keyOf = (e) => e.q.id,
}: {
  entries: Entry[]
  at: number
  onAt: (i: number) => void
  onAnswer: (i: number, a: QuestionAnswer) => void
  onClose: () => void
  /** The human typed an answer in their own words: what the box holds now. */
  onType: (e: Entry, text: string) => void
  phone: boolean
  /** A line over the question, such as where it was asked (the one queue's). */
  head?: ((e: Entry) => ReactNode) | undefined
  /** The sheet's own frame and height, in place of the message box's. */
  frame?: string | undefined
  /** Where the question sits in a frame taller than it: classes for the block inside the scrolling middle. */
  bodyClass?: string | undefined
  /** What closing does, said on its button and with its icon: back to the message box by default. */
  /** `null`: no close button of its own (a panel has one); Esc still closes. */
  closeAs?: { label: string; icon: ReactNode } | null | undefined
  /** Which chat a question waits in: the bar sets the chats a little apart. */
  groupOf?: ((e: Entry) => string) | undefined
  /** A question's key across every sheet: its id is only unique within its own chat. */
  keyOf?: ((e: Entry) => string) | undefined
}) {
  const entry = entries[at]
  const field = useRef<HTMLTextAreaElement>(null)
  // What you typed per question: moving away and back, or closing and opening, keeps it.
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const id = entry ? keyOf(entry) : undefined
  const text = (id && typed.get(id)) ?? ''
  // When you last emptied the box by deleting, so a skip key pressed right after is not a skip.
  const clearedAt = useRef(-Infinity)

  useEffect(() => {
    if (!phone) field.current?.focus({ preventScroll: true })
  }, [phone, id])

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text, id])

  if (!entry) return null
  const { q, answer: given } = entry
  const typing = text.trim() !== ''
  const answered = given && given.kind !== 'skip' ? given : undefined
  // What Enter on an empty field sends: your answer when you come back to one, else the recommendation.
  const standing = answered ?? recommended(q)
  const setText = (t: string) => {
    if (t) typed.set(id!, t)
    else typed.delete(id!)
    redraw()
  }
  const send = (a: QuestionAnswer) => {
    setText('')
    onAnswer(at, a)
  }
  const sendTyped = () => {
    const t = text.trim()
    const n = /^\d$/.test(t) ? q.options?.[Number(t) - 1]?.label : undefined
    send(n ? { kind: 'option', label: n } : { kind: 'words', text: t })
  }
  const skip = () => send({ kind: 'skip' })
  const go = (i: number) => onAt(Math.max(0, Math.min(entries.length - 1, i)))

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (phone) return
      e.preventDefault()
      if (typing) sendTyped()
      else if (standing) send(standing)
      return
    }
    if (typing) return
    if (e.key === 'Backspace' && (MAC ? e.metaKey : e.ctrlKey)) {
      e.preventDefault()
      // Only a fresh press skips, and not one right after you emptied the box:
      // a held key's repeats, or one tap too many while deleting words, would
      // otherwise skip the question you were answering.
      if (!e.repeat && performance.now() - clearedAt.current > SKIP_PAUSE_MS) skip()
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      go(at + (e.key === 'ArrowRight' ? 1 : -1))
    }
  }

  // Clicks inside keep the focus in the field, so the keys always work.
  const keepFocus = (e: { preventDefault: () => void }) => {
    if (!phone) e.preventDefault()
  }

  const placeholder = standing ? answerText(q, standing) : 'Your answer'
  const multi = entries.length > 1
  const rec = recommended(q)

  return (
    <section
      aria-label="The agent's questions"
      className={cx(frame ?? cx(DOCK_FRAME, phone ? 'max-h-[80dvh]' : 'max-h-[min(400px,48dvh)]'), phone ? 'px-5 pt-3 pb-4' : 'px-6 pt-4 pb-5')}
    >
      <nav aria-label="Questions" className="flex h-7 shrink-0 items-center gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {multi &&
            entries.map((e, i) => (
              <Tooltip key={keyOf(e)} label={e.q.title}>
                <button
                  type="button"
                  aria-label={`Question ${i + 1}: ${e.q.title}${e.answer ? (e.answer.kind === 'skip' ? ', skipped' : ', answered') : ''}`}
                  aria-current={i === at ? 'step' : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => go(i)}
                  className={cx(
                    BARE_BUTTON,
                    'group/seg flex min-w-0 flex-1 cursor-pointer items-center',
                    phone ? 'h-8' : 'h-6',
                    i > 0 && groupOf && groupOf(e) !== groupOf(entries[i - 1]!) && 'ml-2',
                  )}
                >
                  <span
                    className={cx(
                      'h-[3px] w-full rounded-full transition-colors duration-(--dur-2) ease-app',
                      i === at
                        ? 'bg-text'
                        : e.answer?.kind === 'skip'
                          ? 'bg-border-strong'
                          : e.answer
                            ? 'bg-accent'
                            : 'bg-fill-strong group-hover/seg:bg-border-strong',
                    )}
                  />
                </button>
              </Tooltip>
            ))}
        </div>
        {multi && (
          <span className="shrink-0 text-xs text-text-tertiary tabular-nums">
            {at + 1} of {entries.length}
          </span>
        )}
        {closeAs !== null && (
          <IconButton
            label={closeAs?.label ?? 'Back to the message box'}
            {...(phone ? {} : { kbd: 'Esc' })}
            size="sm"
            icon={closeAs?.icon ?? <IconChevronDown />}
            onClick={onClose}
            className="-mr-2"
          />
        )}
      </nav>

      <div className={cx('-mx-3 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-3', phone ? 'mt-3' : 'mt-4')}>
        <div className={bodyClass}>
        {head?.(entry)}
        <h3 className="m-0 text-lg font-semibold text-pretty text-text">{q.question}</h3>
        {q.context && <Markdown source={q.context} size="base" tone="secondary" className="mt-2" />}
        {q.files && q.files.length > 0 && (
          <div className="mt-4">
            <ShownFiles key={keyOf(entry)} files={q.files} />
          </div>
        )}

        {q.options && (
          <div role="list" className="-mx-3 mt-5 flex flex-col">
            {q.options.map((o, i) => {
              const yours = answered?.kind === 'option' && answered.label === o.label
              return (
                <button
                  key={o.label}
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => send({ kind: 'option', label: o.label })}
                  className={cx(BARE_BUTTON, TRANSITION, 'flex w-full min-w-0 cursor-pointer items-baseline gap-3.5 rounded-md px-3 text-left hover:bg-fill', phone ? 'py-3' : 'py-2')}
                >
                  <span className="w-3 shrink-0 font-mono text-xs text-text-tertiary tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-md">
                    <span className="text-text">{o.label}</span>
                    {o.description && <span className="text-text-tertiary"> · {o.description}</span>}
                  </span>
                  {yours ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs text-accent-text">
                      <IconCheck size={12} />
                      Yours
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
        </div>
      </div>

      <div className={cx('relative shrink-0', q.options ? 'mt-4' : 'mt-6')}>
        <textarea
          ref={field}
          rows={1}
          value={text}
          onChange={(e) => {
            if (!e.target.value && text) clearedAt.current = performance.now()
            setText(e.target.value)
            onType(entry, e.target.value)
          }}
          onKeyDown={onKeyDown}
          aria-label="Your answer"
          placeholder={placeholder}
          className={cx(
            'block w-full resize-none rounded-lg border-0 bg-fill py-3 pl-4 font-sans text-text ring-1 ring-border outline-none ring-inset focus:ring-border-strong',
            // The recommendation is an answer waiting for Enter, not a hint: it reads brighter than a placeholder.
            standing ? 'placeholder:text-text-secondary' : 'placeholder:text-text-tertiary',
            phone ? 'pr-14 text-lg' : 'pr-20 text-md',
          )}
        />
        <span className="absolute inset-y-0 right-2 flex items-center">
          {phone ? (
            typing ? (
              <IconButton label="Send your answer" size="sm" variant="primary" icon={<IconSend />} onClick={sendTyped} />
            ) : standing ? (
              <IconButton label={answered ? 'Keep your answer' : 'Accept the recommendation'} size="sm" variant="primary" icon={<IconCheck />} onClick={() => send(standing)} />
            ) : null
          ) : (
            (typing || standing) && (
              <span className="pointer-events-none flex items-center gap-1.5 pr-2 text-xs text-text-tertiary">
                <Kbd>Enter</Kbd>
              </span>
            )
          )}
        </span>
      </div>

      {answered && (
        <p className="m-0 mt-2.5 shrink-0 text-sm text-text-tertiary">
          You answered this; type to change it.{' '}
          {rec && !sameAnswer(answered, rec) && (
            <button type="button" onMouseDown={keepFocus} onClick={() => send(rec)} className={cx(BARE_BUTTON, LINK, 'cursor-pointer')}>
              Use the recommendation
            </button>
          )}
        </p>
      )}

      <footer className={cx('flex shrink-0 items-center gap-4 text-xs text-text-tertiary', phone ? 'mt-3' : 'mt-5')}>
        {!phone && multi && (
          <span className="flex items-center gap-1.5">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd>
          </span>
        )}
        {given?.kind === 'skip' ? (
          <span className="ml-auto">Skipped</span>
        ) : (
          <Tooltip label="Skip this question" {...(phone ? {} : { kbd: `${MOD} ⌫` })}>
            <button
              type="button"
              onMouseDown={keepFocus}
              onClick={skip}
              className={cx(BARE_BUTTON, TRANSITION, '-mr-2 ml-auto h-7 cursor-pointer rounded-md px-2 text-sm text-text-secondary hover:bg-fill hover:text-text')}
            >
              Skip
            </button>
          </Tooltip>
        )}
      </footer>
    </section>
  )
}

/* ─────────────────────────── state ─────────────────────────── */

/**
 * The sheet's state over a thread's pushed questions: whether it shows, which
 * question is in view, and the answers sent but not yet back in the thread's
 * log, so moving on never waits for the server.
 *
 * It opens by itself when the chat opens with a question waiting, and when a
 * new question arrives while the message box is empty and not being typed in;
 * otherwise the question waits in the pill. However it opens, it lands on the
 * first unanswered question when there is one. `messageBox` finds the composer's
 * field, which takes the focus back when the sheet closes.
 */
export function useQuestionSheet({
  threadId,
  ready,
  questions,
  onAnswer,
  messageBox,
  phone,
  opensItself = true,
}: {
  threadId: string | null
  /** The thread's log has loaded, so its questions are the ones it already had. */
  ready: boolean
  questions: ReadonlyArray<PushedQuestion & { answer?: QuestionAnswer }>
  onAnswer: (questionId: string, answer: QuestionAnswer) => void
  messageBox: () => HTMLTextAreaElement | null | undefined
  phone: boolean
  /**
   * A question that arrives opens the sheet. Off where the sheet would cover
   * the whole chat (a phone's own questions page): only the pill opens it.
   */
  opensItself?: boolean
}) {
  const [opened, setOpened] = useState(false)
  const [atId, setAtId] = useState<string | null>(null)
  const [sent, setSent] = useState<Record<string, QuestionAnswer>>({})
  const seen = useRef<{ threadId: string | null; newest: string | undefined } | null>(null)

  const entries: Entry[] = questions.map((q) => ({ q, answer: sent[q.id] ?? q.answer }))
  const firstOpen = entries.find(isOpen)?.q.id
  // The question in view can be gone (the agent removed it): the first unanswered one takes its place.
  const inView = entries.some((e) => e.q.id === atId) ? atId : firstOpen
  const at = Math.max(0, entries.findIndex((e) => e.q.id === inView))

  // A sent answer is let go once the log says the same, or its question is gone.
  useEffect(() => {
    setSent((s) => {
      const keep = Object.entries(s).filter(([id, a]) => {
        const q = questions.find((x) => x.id === id)
        return !!q && !(q.answer && sameQuestionAnswer(q.answer, a))
      })
      return keep.length === Object.keys(s).length ? s : Object.fromEntries(keep)
    })
    // A finished round cleared: the next question starts closed unless it opens itself.
    if (questions.length === 0) setOpened(false)
  }, [questions])

  // Another thread: its own sheet, from scratch.
  useEffect(() => {
    if (seen.current && seen.current.threadId !== threadId) {
      setOpened(false)
      setAtId(null)
      setSent({})
      seen.current = null
    }
  }, [threadId])

  const open = () => {
    if (entries.length === 0) return
    // All answered: it opens where it was left.
    if (firstOpen !== undefined) setAtId(firstOpen)
    setOpened(true)
  }

  const newest = questions.at(-1)?.id
  useEffect(() => {
    if (!ready) return
    const first = seen.current === null
    if (!first && seen.current!.newest === newest) return
    seen.current = { threadId, newest }
    if (firstOpen === undefined) return
    const box = messageBox()
    const writing = !!box && (box.value.trim() !== '' || document.activeElement === box)
    // Already answering: stay on the question in view. Otherwise the first unanswered one is in front.
    if (first || !opened) {
      setAtId(firstOpen)
      if (opensItself && (first || !writing)) setOpened(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, threadId, ready])

  const close = () => {
    setOpened(false)
    if (!phone) requestAnimationFrame(() => messageBox()?.focus({ preventScroll: true }))
  }

  const answer = (i: number, a: QuestionAnswer) => {
    const e = entries[i]
    if (!e) return
    const next = entries.map((x, n) => (n === i ? { ...x, answer: a } : x))
    if (!sameAnswer(e.answer, a)) {
      setSent((s) => ({ ...s, [e.q.id]: a }))
      onAnswer(e.q.id, a)
    }
    const after = nextOpen(next, i)
    if (after !== undefined) setAtId(next[after]!.q.id)
    else close()
  }

  return {
    entries,
    at,
    setAt: (i: number) => setAtId(entries[i]?.q.id ?? null),
    /** The sheet is in the message box's place. */
    shown: opened && entries.length > 0,
    open,
    close,
    answer,
  }
}
