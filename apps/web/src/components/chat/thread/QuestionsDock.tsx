import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { IconArrowLeft, IconArrowRight, IconCheck, IconMessage, IconSend, IconSparkle, IconStop } from '../../../icons'
import { BARE_BUTTON, Button, IconButton, Kbd, cx } from '../../../ui'
import { Markdown } from '../../Markdown'
import { useIsPhone } from '../../../lib/use-phone'
import { DOCK } from './AskDock'
import { RAISED } from './surfaces'

/**
 * Questions the agent pushed while it keeps working
 * (questions-arrive-while-the-agent-works, decisions 2, 4, 6): docked where the
 * message box is, one in view at a time. Each is prose first — a title, a few
 * sentences of context, the agent's pick and why — answered with one key for
 * the pick, the human's own words, or Skip. Numbered choices show only when a
 * question is truly one of a few. Each answer goes to the agent at once; the
 * others stay.
 */

export type PushedQuestion = {
  id: string
  /** A few words naming the question. */
  title: string
  /** The question, then its context, in Markdown. */
  body: string
  /** The agent's pick and why, in a sentence or two. */
  recommendation?: string
  /** Only when the question is truly one of a few. */
  options?: { label: string; description?: string }[]
  /** Arrived since the human last looked at the dock. */
  fresh?: boolean
}

export type QuestionAnswer = { kind: 'pick' } | { kind: 'words'; text: string } | { kind: 'option'; label: string } | { kind: 'skip' }

/** How the open questions are laid out (a design choice still open). */
export type DockLayout = 'pager' | 'tabs' | 'stack'

export function QuestionsDock({
  questions,
  onAnswer,
  layout = 'pager',
  working,
  onStop,
  onWrite,
  workingLabel,
}: {
  questions: PushedQuestion[]
  onAnswer: (q: PushedQuestion, answer: QuestionAnswer) => void
  layout?: DockLayout
  /** The agent is still at work: Stop stays in reach. */
  working: boolean
  onStop?: () => void
  /** Put the questions aside and write a message instead. */
  onWrite: () => void
  workingLabel?: ReactNode
}) {
  const [at, setAt] = useState(0)
  const [words, setWords] = useState<Record<string, string>>({})
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const phone = useIsPhone()
  const i = Math.min(at, questions.length - 1)
  const q = questions[i]

  // A question answered and gone: stay on the same place in the list, which now holds the next one.
  useEffect(() => {
    if (at > questions.length - 1) setAt(Math.max(0, questions.length - 1))
  }, [questions.length, at])

  if (!q) return null
  const typed = (words[q.id] ?? '').trim()
  const many = questions.length > 1

  const send = (answer: QuestionAnswer) => {
    onAnswer(q, answer)
    setWords((w) => {
      const { [q.id]: _gone, ...rest } = w
      return rest
    })
    box.current?.focus()
  }
  const go = (to: number) => setAt((to + questions.length) % questions.length)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLTextAreaElement) return
    const n = Number(e.key)
    if (q.options && n >= 1 && n <= q.options.length) send({ kind: 'option', label: q.options[n - 1]!.label })
    else if (e.key === 'Enter' && q.recommendation && !q.options) send({ kind: 'pick' })
    else if (e.key === 'ArrowRight' && many) go(i + 1)
    else if (e.key === 'ArrowLeft' && many) go(i - 1)
    else if (e.key === 's' || e.key === 'S') send({ kind: 'skip' })
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) field.current?.focus()
  }

  const head = (
    <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-text-tertiary">
      <IconSparkle size={12} className="shrink-0 text-icon" />
      <span className="truncate">{layout === 'tabs' && many ? 'The agent asks' : q.title}</span>
      {q.fresh && layout !== 'tabs' && <span className="shrink-0 rounded-sm bg-accent/15 px-1 text-accent">New</span>}
      {many && layout === 'pager' && (
        <span className="ml-auto flex shrink-0 items-center gap-0.5 tabular-nums">
          {i + 1} of {questions.length}
          <IconButton label="Previous question" {...(phone ? {} : { kbd: '←' })} size="sm" icon={<IconArrowLeft />} onClick={() => go(i - 1)} />
          <IconButton label="Next question" {...(phone ? {} : { kbd: '→' })} size="sm" icon={<IconArrowRight />} onClick={() => go(i + 1)} />
        </span>
      )}
    </span>
  )

  const card = (
    <div key={q.id} className="flex min-h-0 flex-col gap-3 px-4 pt-3 pb-3 animate-fade-in">
      {layout !== 'tabs' || !many ? head : null}
      <div className={cx('-mr-2 max-h-72 overflow-y-auto pr-2', phone && 'max-h-[40dvh]')}>
        <Markdown source={q.body} size="base" tone="primary" />
      </div>
      {q.recommendation && (
        <div className="flex gap-2.5 rounded-md bg-fill px-3 py-2.5 ring-1 ring-inset ring-border">
          <span className="mt-0.5 shrink-0 text-xs font-medium tracking-wide text-accent uppercase">My pick</span>
          <span className="min-w-0 text-sm text-text-secondary">{q.recommendation}</span>
        </div>
      )}
      {q.options && (
        <div role="radiogroup" aria-label={q.title} className="-mx-1.5 flex flex-col gap-0.5">
          {q.options.map((o, n) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={false}
              onClick={() => send({ kind: 'option', label: o.label })}
              className={cx(
                BARE_BUTTON,
                'group/choice flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-md px-1.5 text-left transition-colors duration-(--dur-1) ease-app hover:bg-fill',
                phone ? 'min-h-11 py-3' : 'py-1.5',
              )}
            >
              <span
                aria-hidden
                className="mt-px grid size-5 shrink-0 place-items-center rounded-sm bg-fill font-mono text-xs text-text-tertiary tabular-nums ring-1 ring-border ring-inset group-hover/choice:text-text-secondary"
              >
                {n + 1}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium text-text">{o.label}</span>
                {o.description && <span className="text-sm text-text-secondary">{o.description}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={field}
          rows={1}
          value={words[q.id] ?? ''}
          onChange={(e) => setWords((w) => ({ ...w, [q.id]: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !phone) {
              e.preventDefault()
              if (typed) send({ kind: 'words', text: typed })
              else if (q.recommendation && !q.options) send({ kind: 'pick' })
            }
            if (e.key === 'Escape') box.current?.focus()
          }}
          placeholder={q.recommendation ? 'Or answer in your own words…' : 'Your answer…'}
          aria-label="Your answer"
          className={cx(
            'field-sizing-content max-h-40 min-h-9 min-w-0 flex-1 resize-none rounded-md border-0 bg-fill px-3 py-2 font-sans text-text ring-1 ring-border outline-none ring-inset placeholder:text-text-tertiary focus:ring-border-strong',
            phone ? 'text-lg' : 'text-sm',
          )}
        />
      </div>
    </div>
  )

  return (
    <div
      ref={box}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      role="group"
      aria-label={`The agent asks: ${questions.length} open question${many ? 's' : ''}`}
      className={cx('@container relative isolate outline-none', layout === 'stack' && many && 'pt-3')}
    >
      {layout === 'stack' && many && (
        <>
          {questions.length > 2 && <div aria-hidden className={cx(RAISED, 'absolute inset-x-8 top-0 bottom-6 -z-10 opacity-60 ring-1 ring-border-strong')} />}
          <div aria-hidden className={cx(RAISED, 'absolute inset-x-4 top-1.5 bottom-3 -z-10 ring-1 ring-border-strong')} />
        </>
      )}
      <div className={cx(DOCK, phone && 'max-h-[80dvh]')}>
        {layout === 'tabs' && many && (
          <div role="tablist" aria-label="Open questions" className="flex min-w-0 gap-1 overflow-x-auto border-b border-border px-2 pt-2 [scrollbar-width:none]">
            {questions.map((qq, n) => (
              <button
                key={qq.id}
                type="button"
                role="tab"
                aria-selected={n === i}
                onClick={() => setAt(n)}
                className={cx(
                  BARE_BUTTON,
                  '-mb-px flex h-8 max-w-48 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border-b-2 px-2.5 text-xs transition-colors duration-(--dur-1) ease-app',
                  n === i ? 'border-accent text-text' : 'border-transparent text-text-tertiary hover:text-text-secondary',
                )}
              >
                <span className="truncate">{qq.title}</span>
                {qq.fresh && <span aria-label="new" className="size-1.5 shrink-0 rounded-full bg-accent" />}
              </button>
            ))}
          </div>
        )}
        {card}
        <div className="flex shrink-0 items-center gap-1.5 border-t border-border px-2 py-2">
          <Button variant="ghost" size="sm" icon={<IconMessage />} onClick={onWrite} aria-label="Write a message">
            <span className="@max-[520px]:hidden">Write a message</span>
          </Button>
          {layout === 'stack' && many && (
            <span className="truncate text-xs text-text-tertiary tabular-nums @max-[520px]:hidden">
              {questions.length - 1} more {questions.length - 1 === 1 ? 'question' : 'questions'} behind
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {working && <span className="@max-[520px]:hidden">{workingLabel}</span>}
            {working && onStop && <IconButton label="Stop" size={phone ? 'md' : 'sm'} variant="secondary" icon={<IconStop />} onClick={onStop} />}
            <Button variant="ghost" size="sm" onClick={() => send({ kind: 'skip' })}>
              Skip
            </Button>
            {typed ? (
              <Button variant="primary" size="sm" icon={<IconSend />} onClick={() => send({ kind: 'words', text: typed })}>
                Send
              </Button>
            ) : q.recommendation && !q.options ? (
              <Button variant="primary" size="sm" icon={<IconCheck />} onClick={() => send({ kind: 'pick' })}>
                <span className="@max-[520px]:hidden">Go with your pick</span>
                <span className="hidden @max-[520px]:inline">Your pick</span>
                {!phone && <Kbd className="ml-1 @max-[520px]:hidden">Enter</Kbd>}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" icon={<IconSend />} disabled>
                Send
              </Button>
            )}
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * The chip the message box wears while questions wait and the human writes
 * instead: how many, and the way back to them.
 */
export function QuestionsWaiting({ count, fresh, onOpen }: { count: number; fresh: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        BARE_BUTTON,
        'flex h-8 w-full cursor-pointer items-center gap-2 border-b border-border px-4 text-left text-xs text-text-secondary transition-colors duration-(--dur-1) ease-app hover:bg-fill',
      )}
    >
      <IconSparkle size={12} className="shrink-0 text-accent" />
      <span>
        {count} {count === 1 ? 'question waits' : 'questions wait'} for you
      </span>
      {fresh && <span className="rounded-sm bg-accent/15 px-1 text-accent">New</span>}
      <span className="ml-auto text-text-tertiary">Answer</span>
    </button>
  )
}
