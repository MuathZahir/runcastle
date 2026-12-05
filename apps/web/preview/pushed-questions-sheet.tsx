import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { IconCheck, IconChevronDown, IconChevronUp, IconSend } from '../src/icons'
import { BARE_BUTTON, IconButton, Kbd, LINK, cx } from '../src/ui'
import { Tooltip } from '../src/ui/tooltip'
import { Markdown } from '../src/components/Markdown'
import { isMacLike } from '../src/lib/platform'
import { DOCK_FRAME } from '../src/components/chat/thread/AskDock'
import { answerText, type PushedQuestion, type QuestionAnswer } from '../src/components/chat/thread/QuestionsDock'

/**
 * The focus sheet (the human's pick, 2026-12-05): the agent's questions take
 * the message box's place, one at a time. Closed, they fold into a pill over
 * the message box, and the box comes back.
 *
 * One field answers. Empty, it shows the agent's recommendation and Enter
 * takes it; typed into, Enter sends your words (or, on a question of a few
 * choices, a lone digit picks that choice). ← → move between questions while
 * the field is empty; ⌘⌫ / Ctrl+⌫ skips; Esc goes back to the message box and
 * ⌘↑ / Ctrl+↑ comes back.
 */

export type Entry = { q: PushedQuestion; answer?: QuestionAnswer }

const MAC = typeof navigator !== 'undefined' && isMacLike(navigator.platform ?? '', navigator.userAgent ?? '')
const MOD = MAC ? '⌘' : 'Ctrl'
const TRANSITION = 'transition-colors duration-(--dur-1) ease-app'

export const isOpen = (e: Entry) => !e.answer
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Whether two answers say the same, so coming back and keeping one changes nothing. */
export function sameAnswer(a: QuestionAnswer | undefined, b: QuestionAnswer): boolean {
  if (!a || a.kind !== b.kind) return false
  if (a.kind === 'words' && b.kind === 'words') return a.text === b.text
  if (a.kind === 'option' && b.kind === 'option') return a.label === b.label
  return true
}

/** ⌘↑ / Ctrl+↑ opens the questions from the message box. */
export function isOpenShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean }) {
  return e.key === 'ArrowUp' && (MAC ? e.metaKey : e.ctrlKey)
}

/** The agent's recommendation as an answer: its option when the question has choices. */
function recommended(q: PushedQuestion): QuestionAnswer | undefined {
  if (!q.pick) return undefined
  return q.options ? { kind: 'option', label: q.pick.answer } : { kind: 'pick' }
}

/* ─────────────────────────── pill ─────────────────────────── */

/** The questions folded away: how many wait, and the way back in. */
export function QuestionPill({ entries, onOpen, phone }: { entries: Entry[]; onOpen: () => void; phone: boolean }) {
  const open = entries.filter(isOpen).length
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        BARE_BUTTON,
        TRANSITION,
        'flex h-9 cursor-pointer items-center gap-2.5 rounded-full bg-surface-raised pr-2.5 pl-4 text-md shadow-popover hover:bg-fill-strong',
      )}
    >
      {open ? <span className="text-text">{plural(open, 'question', 'questions')} for you</span> : <span className="text-text-secondary">All {entries.length} answered</span>}
      {phone ? <IconChevronUp size={14} className="text-icon" /> : <Kbd>{`${MOD} ↑`}</Kbd>}
    </button>
  )
}

/**
 * The pill and the message box, or the sheet in the box's place. The box stays
 * mounted while hidden, so a half-written message survives.
 */
export function QuestionsFooter({ open, pill, sheet, box }: { open: boolean; pill: ReactNode; sheet: ReactNode; box: ReactNode }) {
  return (
    <div className="flex flex-col">
      {!open && pill && <div className="mb-3 flex justify-center">{pill}</div>}
      <div className={open ? 'hidden' : undefined}>{box}</div>
      {open && sheet}
    </div>
  )
}

/* ─────────────────────────── the sheet ─────────────────────────── */

export function QuestionSheet({
  entries,
  at,
  onAt,
  onAnswer,
  onClose,
  phone,
}: {
  entries: Entry[]
  at: number
  onAt: (i: number) => void
  onAnswer: (i: number, a: QuestionAnswer) => void
  onClose: () => void
  phone: boolean
}) {
  const entry = entries[at]
  const field = useRef<HTMLTextAreaElement>(null)
  // What you typed per question: moving away and back keeps it.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const id = entry?.q.id
  const text = (id && drafts[id]) ?? ''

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
  const setText = (t: string) => setDrafts((d) => ({ ...d, [q.id]: t }))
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
      skip()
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
    <section aria-label="The agent's questions" className={cx(DOCK_FRAME, phone ? 'max-h-[80dvh] px-5 pt-3 pb-4' : 'px-6 pt-4 pb-5')}>
      <nav aria-label="Questions" className="flex h-7 items-center gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {multi &&
            entries.map((e, i) => (
              <Tooltip key={e.q.id} label={e.q.title}>
                <button
                  type="button"
                  aria-label={`Question ${i + 1}: ${e.q.title}${e.answer ? (e.answer.kind === 'skip' ? ', skipped' : ', answered') : ''}`}
                  aria-current={i === at ? 'step' : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => go(i)}
                  className={cx(BARE_BUTTON, 'group/seg flex min-w-0 flex-1 cursor-pointer items-center', phone ? 'h-8' : 'h-6')}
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
        <IconButton label="Back to the message box" {...(phone ? {} : { kbd: 'Esc' })} size="sm" icon={<IconChevronDown />} onClick={onClose} className="-mr-2" />
      </nav>

      <div className={cx('min-h-0 overflow-y-auto', phone ? 'mt-3' : 'mt-4 max-h-[min(520px,58dvh)]')}>
        <h3 className="m-0 text-lg font-semibold text-pretty text-text">{q.question}</h3>
        {q.context && <Markdown source={q.context} size="base" tone="secondary" className="mt-2" />}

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

      <div className={cx('relative', q.options ? 'mt-4' : 'mt-6')}>
        <textarea
          ref={field}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Your answer"
          placeholder={placeholder}
          className={cx(
            'block w-full resize-none rounded-lg border-0 bg-fill py-3 pl-4 font-sans text-text ring-1 ring-border outline-none ring-inset focus:ring-border-strong',
            // The recommendation is an answer waiting for Enter, not a hint: it reads brighter than a placeholder.
            standing ? 'placeholder:text-text-secondary' : 'placeholder:text-text-tertiary',
            phone ? 'pr-14 text-lg' : 'pr-28 text-md',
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
                {typing ? 'send' : answered ? 'keep' : 'accept'}
              </span>
            )
          )}
        </span>
      </div>

      {(answered || q.pick) && (
        <p className="m-0 mt-2.5 text-sm text-text-tertiary">
          {answered ? (
            <>
              You answered this; type to change it.{' '}
              {rec && !sameAnswer(answered, rec) && (
                <button type="button" onMouseDown={keepFocus} onClick={() => send(rec)} className={cx(BARE_BUTTON, LINK, 'cursor-pointer')}>
                  Use the recommendation
                </button>
              )}
            </>
          ) : q.pick ? (
            <>
              <span className="text-text-secondary">Recommended</span>
              {q.pick.why ? `: ${q.pick.why}` : '.'}
              {q.options && ` Or type 1–${q.options.length}.`}
            </>
          ) : null}
        </p>
      )}

      <footer className={cx('flex items-center gap-4 text-xs text-text-tertiary', phone ? 'mt-3' : 'mt-5')}>
        {!phone && multi && (
          <span className="flex items-center gap-1.5">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd>
            <span className="ml-0.5">other questions</span>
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
