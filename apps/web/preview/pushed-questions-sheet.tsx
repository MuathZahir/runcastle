import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { IconCheck, IconChevronDown, IconChevronUp, IconPencil, IconSend } from '../src/icons'
import { BARE_BUTTON, Button, IconButton, Kbd, cx } from '../src/ui'
import { Tooltip } from '../src/ui/tooltip'
import { Markdown } from '../src/components/Markdown'
import { isMacLike } from '../src/lib/platform'
import { DOCK_FRAME } from '../src/components/chat/thread/AskDock'
import type { PushedQuestion, QuestionAnswer } from '../src/components/chat/thread/QuestionsDock'

/**
 * The focus sheet (the human's pick, 2026-12-05): the agent's questions take
 * the message box's place, one at a time, keyboard first. Closed, they fold
 * into a pill over the message box, and the box comes back; the sheet grows
 * out of the pill and shrinks back into it.
 *
 * Keys, all from the answer field, which always holds the focus:
 * - Enter: the highlighted choice, which starts on the agent's recommendation
 *   (or on your answer, when you come back to one); with words typed, sends them.
 * - ← →: the previous and next question, while nothing is typed.
 * - ↑ ↓ or a digit: move the highlight between choices.
 * - ⌘⌫ / Ctrl+⌫: skip. Esc: back to the message box. ⌘↑ / Ctrl+↑: back to the questions.
 */

export type Entry = { q: PushedQuestion; answer?: QuestionAnswer }

const MAC = typeof navigator !== 'undefined' && isMacLike(navigator.platform ?? '', navigator.userAgent ?? '')
export const MOD = MAC ? '⌘' : 'Ctrl'
const TRANSITION = 'transition-colors duration-(--dur-1) ease-app'

export const isOpen = (e: Entry) => !e.answer
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Whether two answers say the same, so coming back and agreeing changes nothing. */
export function sameAnswer(a: QuestionAnswer | undefined, b: QuestionAnswer): boolean {
  if (!a || a.kind !== b.kind) return false
  if (a.kind === 'words' && b.kind === 'words') return a.text === b.text
  if (a.kind === 'option' && b.kind === 'option') return a.label === b.label
  return true
}

/** "⌘↑" opens the questions from the message box. */
export function isOpenShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean }) {
  return e.key === 'ArrowUp' && (MAC ? e.metaKey : e.ctrlKey)
}

/* ─────────────────────────── pill ─────────────────────────── */

/** The questions folded away: how many wait, and the way back in. */
export function QuestionPill({ entries, onOpen, phone }: { entries: Entry[]; onOpen: () => void; phone: boolean }) {
  const open = entries.filter(isOpen).length
  const fresh = entries.some((e) => isOpen(e) && e.q.fresh)
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={open ? `${plural(open, 'question', 'questions')} for you: answer` : 'Review your answers'}
      className={cx(
        BARE_BUTTON,
        TRANSITION,
        'flex h-9 cursor-pointer items-center gap-2.5 rounded-full bg-surface-raised pr-2 pl-3.5 text-sm shadow-popover hover:bg-fill-strong',
        !phone && 'pr-2',
      )}
    >
      {open ? (
        <span className={cx('size-2 shrink-0 rounded-full bg-accent', fresh && 'animate-dot-glow')} />
      ) : (
        <IconCheck size={14} className="shrink-0 text-accent-text" />
      )}
      <span className={open ? 'text-text' : 'text-text-secondary'}>
        {open ? `${plural(open, 'question', 'questions')} for you` : `All ${entries.length} answered`}
      </span>
      {phone ? <IconChevronUp size={14} className="mr-1 text-icon" /> : <Kbd>{`${MOD} ↑`}</Kbd>}
    </button>
  )
}

/* ─────────────────────────── the morph ─────────────────────────── */

type Phase = 'closed' | 'opening' | 'open' | 'closing'

/** The pill's gap over the message box, `mb-2.5`. */
const PILL_GAP = 10

/**
 * The pill, the message box and the sheet in the message box's place. The
 * sheet grows out of the pill's shape (a clip-path from the pill's rectangle
 * to its own) while the box fades under it, and shrinks back into the pill.
 * The box stays mounted all along, so a half-written message survives.
 */
export function QuestionsFooter({ open, pill, sheet, box }: { open: boolean; pill: ReactNode; sheet: ReactNode; box: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(open ? 'open' : 'closed')
  const pillRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (open && (phase === 'closed' || phase === 'closing')) setPhase('opening')
    if (!open && (phase === 'open' || phase === 'opening')) setPhase(pill ? 'closing' : 'closed')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useLayoutEffect(() => {
    if (phase !== 'opening' && phase !== 'closing') return
    const done = phase === 'opening' ? 'open' : 'closed'
    const s = sheetRef.current
    const p = pillRef.current
    const b = boxRef.current
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!s || !p || !b || still) {
      setPhase(done)
      return
    }
    const sr = s.getBoundingClientRect()
    const pr = p.getBoundingClientRect()
    // Where the pill sits with the sheet gone: just over the message box (its slot is pushed up by the sheet meanwhile).
    const pillBottom = b.getBoundingClientRect().top - PILL_GAP
    const pillTop = pillBottom - pr.height
    const asPill = `inset(${pillTop - sr.top}px ${sr.right - pr.right}px ${sr.bottom - pillBottom}px ${pr.left - sr.left}px round ${pr.height / 2}px)`
    const asSheet = 'inset(0px 0px 0px 0px round 10px)'
    const opening = phase === 'opening'
    const shape = s.animate([{ clipPath: opening ? asPill : asSheet }, { clipPath: opening ? asSheet : asPill }], {
      duration: opening ? 380 : 300,
      easing: opening ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.5, 0, 0.2, 1)',
      // Hold the last shape until React swaps the sheet out, or it flashes whole for a frame.
      fill: 'forwards',
    })
    const inside = s.querySelector('[data-sheet-inside]')
    const fade = inside?.animate([{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }], {
      duration: opening ? 220 : 120,
      delay: opening ? 90 : 0,
      easing: 'ease-out',
      fill: 'both',
    })
    shape.onfinish = () => setPhase(done)
    return () => {
      shape.cancel()
      fade?.cancel()
    }
  }, [phase])

  const showSheet = phase !== 'closed'
  const boxHidden = phase === 'opening' || phase === 'open'
  return (
    <div className="flex flex-col">
      {pill && phase !== 'open' && (
        <div className={cx('mb-2.5 flex justify-center', phase !== 'closed' && 'invisible')}>
          <div ref={pillRef} className="inline-flex">
            {pill}
          </div>
        </div>
      )}
      <div className="grid">
        <div
          ref={boxRef}
          inert={boxHidden}
          className={cx('[grid-area:1/1] self-end transition-opacity duration-(--dur-2) ease-app', boxHidden && 'opacity-0', phase === 'open' && 'invisible')}
        >
          {box}
        </div>
        {showSheet && (
          <div ref={sheetRef} className="relative z-10 [grid-area:1/1] self-end">
            {sheet}
          </div>
        )}
      </div>
    </div>
  )
}

/* ─────────────────────────── the sheet ─────────────────────────── */

type Row = { key: string; n?: number; label: string; detail?: string; mine: boolean; yours: boolean; answer: QuestionAnswer }

/** The choices a question offers: its options, or the agent's pick; and the human's own words, once given. */
function rowsOf({ q, answer: a }: Entry): Row[] {
  const rows: Row[] = q.options
    ? q.options.map((o, i) => ({
        key: o.label,
        n: i + 1,
        label: o.label,
        ...(o.description ? { detail: o.description } : {}),
        mine: q.pick?.answer === o.label,
        yours: a?.kind === 'option' && a.label === o.label,
        answer: { kind: 'option', label: o.label },
      }))
    : q.pick
      ? [{ key: 'pick', label: q.pick.answer, ...(q.pick.why ? { detail: q.pick.why } : {}), mine: true, yours: a?.kind === 'pick', answer: { kind: 'pick' } }]
      : []
  if (a?.kind === 'words') rows.push({ key: 'words', label: a.text, mine: false, yours: true, answer: a })
  return rows
}

/** Where the highlight starts: your answer when you come back, else the agent's recommendation. */
function startRow(rows: Row[]): number {
  const yours = rows.findIndex((r) => r.yours)
  if (yours >= 0) return yours
  return Math.max(0, rows.findIndex((r) => r.mine))
}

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
  const rows = entry ? rowsOf(entry) : []
  const [sel, setSel] = useState(() => startRow(rows))
  const id = entry?.q.id
  const answerKey = entry?.answer ? JSON.stringify(entry.answer) : ''
  useEffect(() => setSel(startRow(rows)), [id, answerKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!phone) field.current?.focus({ preventScroll: true })
  }, [phone])

  // Grow the field with what is typed.
  const text = (id && drafts[id]) ?? ''
  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])

  if (!entry) return null
  const { q } = entry
  const typing = text.trim() !== ''
  const openCount = entries.filter(isOpen).length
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
      else if (rows[sel]) send(rows[sel].answer)
      return
    }
    if (e.key === 'Backspace' && (MAC ? e.metaKey : e.ctrlKey) && !typing) {
      e.preventDefault()
      skip()
      return
    }
    if (typing) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      go(at + (e.key === 'ArrowRight' ? 1 : -1))
      return
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && rows.length > 1) {
      e.preventDefault()
      setSel((s) => (s + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
      return
    }
    if (/^[1-9]$/.test(e.key) && q.options && Number(e.key) <= q.options.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      setSel(rows.findIndex((r) => r.n === Number(e.key)))
    }
  }

  // Buttons inside keep the focus in the field, so the keys always work.
  const keepFocus = (e: { preventDefault: () => void }) => {
    if (!phone) e.preventDefault()
  }

  const status = entry.answer ? (entry.answer.kind === 'skip' ? 'Skipped' : 'Answered') : q.fresh ? 'New' : null

  return (
    <section aria-label="The agent's questions" className={cx(DOCK_FRAME, 'overflow-hidden', phone && 'max-h-[78dvh]')}>
      <div data-sheet-inside className="flex min-h-0 flex-col">
        <nav aria-label="Questions" className={cx('flex items-center gap-2', phone ? 'px-3 pt-1.5' : 'px-4 pt-2')}>
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {entries.length > 1 && entries.map((e, i) => (
              <Tooltip key={e.q.id} label={`${i + 1}. ${e.q.title}${e.answer ? (e.answer.kind === 'skip' ? ' · skipped' : ' · answered') : ''}`}>
                <button
                  type="button"
                  aria-label={`Question ${i + 1}: ${e.q.title}`}
                  aria-current={i === at ? 'step' : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => go(i)}
                  className={cx(BARE_BUTTON, 'group/seg relative flex min-w-0 flex-1 cursor-pointer items-center', phone ? 'h-8' : 'h-6')}
                >
                  <span
                    className={cx(
                      'h-1 w-full rounded-full transition-[background-color,height] duration-(--dur-2) ease-app group-hover/seg:h-1.5',
                      i === at && 'h-1.5',
                      e.answer?.kind === 'skip'
                        ? 'bg-[repeating-linear-gradient(90deg,var(--color-border-strong)_0_3px,transparent_3px_6px)]'
                        : e.answer
                          ? i === at
                            ? 'bg-accent'
                            : 'bg-accent/55'
                          : i === at
                            ? 'bg-text-secondary'
                            : 'bg-fill-strong group-hover/seg:bg-border-strong',
                    )}
                  />
                  {e.q.fresh && !e.answer && i !== at && (
                    <span aria-label="new" className="absolute -top-0.5 right-0 size-1.5 rounded-full bg-accent animate-dot-glow" />
                  )}
                </button>
              </Tooltip>
            ))}
          </div>
          <span className="shrink-0 pl-1 text-xs text-text-tertiary tabular-nums">{openCount ? `${openCount} open` : 'All answered'}</span>
          <IconButton label="Back to the message box" {...(phone ? {} : { kbd: 'Esc' })} size="sm" icon={<IconChevronDown />} onClick={onClose} className="-mr-2" />
        </nav>

        <div key={q.id} className={cx('flex min-h-0 flex-col overflow-y-auto animate-fade-in', phone ? 'px-4 pt-2' : 'max-h-[min(560px,62dvh)] px-5 pt-2.5')}>
          <p className="m-0 flex items-center gap-1.5 text-xs text-text-tertiary">
            <span className="tabular-nums">{at + 1}</span>
            <span aria-hidden>·</span>
            <span className="truncate">{q.title}</span>
            {status && <span className={cx('shrink-0', status === 'Skipped' ? 'text-text-tertiary' : 'text-accent-text')}>{status}</span>}
          </p>
          <h3 className={cx('m-0 mt-1.5 font-semibold text-pretty text-text', phone ? 'text-lg leading-snug' : 'text-lg leading-snug')}>{q.question}</h3>
          {q.context && <Markdown source={q.context} size="base" tone="secondary" className="mt-2" />}

          {rows.length > 0 && (
            <div role="listbox" aria-label={q.title} className="-mx-2 mt-3 flex flex-col gap-0.5">
              {rows.map((r, i) => {
                const lit = i === sel && !typing
                return (
                  <button
                    key={r.key}
                    type="button"
                    role="option"
                    aria-selected={lit}
                    onMouseDown={keepFocus}
                    onMouseEnter={() => !phone && !typing && setSel(i)}
                    onClick={() => send(r.answer)}
                    className={cx(
                      BARE_BUTTON,
                      TRANSITION,
                      'flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-md px-2.5 text-left ring-1 ring-inset',
                      phone ? 'min-h-11 py-3' : 'py-2',
                      lit ? 'bg-fill ring-border' : 'ring-transparent hover:bg-fill',
                    )}
                  >
                    <span className="mt-0.5 grid size-4.5 shrink-0 place-items-center">
                      {r.n !== undefined ? (
                        <span className={cx('font-mono text-xs tabular-nums', lit ? 'text-text' : 'text-text-tertiary')}>{r.n}</span>
                      ) : r.key === 'words' ? (
                        <IconPencil size={13} className="text-icon" />
                      ) : (
                        <span className="grid size-4.5 place-items-center rounded-full bg-accent/15 text-accent-text">
                          <IconCheck size={11} />
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-medium text-text">{r.label}</span>
                      {r.detail && <span className="text-sm text-text-tertiary">{r.detail}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 self-center">
                      {r.yours ? (
                        <span className="text-xs text-accent-text">Your answer</span>
                      ) : r.mine ? (
                        <span className="text-xs text-text-tertiary">Recommended</span>
                      ) : null}
                      {!phone && <Kbd className={cx('transition-opacity duration-(--dur-1)', lit ? 'opacity-100' : 'opacity-0')}>Enter</Kbd>}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className={cx('relative', phone ? 'px-4 pt-3 pb-3' : 'px-5 pt-3 pb-1')}>
          <textarea
            ref={field}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Your own answer"
            placeholder={entry.answer && entry.answer.kind !== 'skip' ? 'Type to change your answer' : rows.length ? 'Or answer in your own words' : 'Your answer'}
            className={cx(
              'block w-full resize-none rounded-md border-0 bg-transparent py-2 pr-20 pl-3 font-sans text-text ring-1 ring-border outline-none ring-inset placeholder:text-text-tertiary focus:ring-border-strong',
              phone ? 'text-lg' : 'text-sm',
            )}
          />
          <span className={cx('pointer-events-none absolute flex items-center gap-1.5', phone ? 'top-4.5 right-6' : 'top-5 right-7')}>
            {typing && !phone && (
              <>
                <span className="text-xs text-text-tertiary">send</span>
                <Kbd>Enter</Kbd>
              </>
            )}
          </span>
          {typing && phone && (
            <span className="absolute top-4 right-5.5">
              <IconButton label="Send your answer" size="sm" variant="primary" icon={<IconSend />} onClick={sendTyped} />
            </span>
          )}
        </div>

        <footer className={cx('flex items-center gap-3 text-xs text-text-tertiary', phone ? 'px-4 pb-3' : 'px-5 pt-1 pb-2.5')}>
          {!phone && (
            <>
              {entries.length > 1 && <Hint keys={['←', '→']}>questions</Hint>}
              {rows.length > 1 && <Hint keys={['↑', '↓']}>choose</Hint>}
              <Hint keys={['Esc']}>message box</Hint>
            </>
          )}
          {entry.answer?.kind !== 'skip' && (
            <Button variant="ghost" size="sm" onMouseDown={keepFocus} onClick={skip} className="-mr-2 ml-auto gap-1.5">
              Skip
              {!phone && <Kbd>{`${MOD} ⌫`}</Kbd>}
            </Button>
          )}
        </footer>
      </div>
    </section>
  )
}

function Hint({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
      <span className="ml-0.5">{children}</span>
    </span>
  )
}
