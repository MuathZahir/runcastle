import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { IconCheck, IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconX } from '../src/icons'
import { BARE_BUTTON, Button, IconButton, Kbd, cx } from '../src/ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../src/ui/dropdown-menu'
import { Markdown } from '../src/components/Markdown'
import type { PushedQuestion, QuestionAnswer } from '../src/components/chat/thread/QuestionsDock'

/**
 * Four concepts for the pushed-questions dock, one picked by the human:
 *
 * - ghost: the message box is the answer. The question sits at its top, the
 *   agent's pick is written in the empty box as ghost text; Enter agrees,
 *   typing answers.
 * - picks: every open question as one line with the agent's pick beside it, to
 *   scan and agree to all at once; open a line to read or change it.
 * - deck: one card floating over the message box, a stack behind it; agree,
 *   answer or skip and the next card comes up. The box stays for messages.
 * - sheet: a quiet pill over the message box; it opens a focused sheet that
 *   runs through the questions one at a time, keyboard first.
 */

export type Concept = 'ghost' | 'picks' | 'deck' | 'sheet'

export type Dock = {
  questions: PushedQuestion[]
  at: number
  setAt: (i: number) => void
  answer: (q: PushedQuestion, a: QuestionAnswer) => void
  aside: boolean
  setAside: (aside: boolean) => void
  phone: boolean
}

const TRANSITION = 'transition-colors duration-(--dur-1) ease-app'

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

/** "2 of 4", opening the list of open questions to answer in any order. */
function Counter({ dock, className }: { dock: Dock; className?: string }) {
  const { questions, at } = dock
  if (questions.length < 2) return null
  const freshElsewhere = questions.some((x, i) => x.fresh && i !== at)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Question ${at + 1} of ${questions.length}: all open questions`}
          className={cx(BARE_BUTTON, TRANSITION, 'flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs text-text-tertiary tabular-nums hover:bg-fill hover:text-text-secondary', className)}
        >
          {freshElsewhere && <span aria-label="a new one" className="size-1.5 rounded-full bg-accent" />}
          {at + 1} of {questions.length}
          <IconChevronDown size={12} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {questions.map((x, i) => (
          <DropdownMenuItem
            key={x.id}
            onSelect={() => dock.setAt(i)}
            className={cx(i === at && 'bg-fill')}
            icon={<span className="w-4 text-center text-xs text-text-tertiary tabular-nums">{i + 1}</span>}
          >
            <span className="min-w-0 flex-1 truncate">{x.title}</span>
            {x.fresh && <span className="ml-auto pl-2 text-xs text-accent-text">New</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Numbered choices; the agent's pick says so. */
function Options({ q, onPick, roomy }: { q: PushedQuestion; onPick: (label: string) => void; roomy?: boolean }) {
  if (!q.options) return null
  return (
    <div role="radiogroup" aria-label={q.title} className="-mx-2 flex flex-col">
      {q.options.map((o, n) => {
        const mine = q.pick?.answer === o.label
        return (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={false}
            onClick={() => onPick(o.label)}
            className={cx(BARE_BUTTON, TRANSITION, 'group/o flex w-full min-w-0 cursor-pointer items-baseline gap-3 rounded-md px-2 text-left text-sm hover:bg-fill', roomy ? 'py-2' : 'py-1.5')}
          >
            <span aria-hidden className="w-2.5 shrink-0 font-mono text-xs text-text-tertiary tabular-nums group-hover/o:text-text">
              {n + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="text-text">{o.label}</span>
              {o.description && <span className="text-text-tertiary"> · {o.description}</span>}
            </span>
            {mine && <span className="shrink-0 text-xs text-accent-text">My pick</span>}
          </button>
        )
      })}
    </div>
  )
}

/** The questions folded to a line on the message box, while the human writes something else. */
export function WaitingLine({ dock }: { dock: Dock }) {
  const fresh = dock.questions.some((q) => q.fresh)
  return (
    <button
      type="button"
      onClick={() => dock.setAside(false)}
      className={cx(BARE_BUTTON, TRANSITION, 'group/w flex h-10 w-full min-w-0 cursor-pointer items-center gap-2 border-b border-border px-4 text-left text-sm hover:bg-fill')}
    >
      <span className={cx('size-1.5 shrink-0 rounded-full bg-accent', fresh && 'animate-dot-glow')} />
      <span className="shrink-0 text-text-secondary">{plural(dock.questions.length, 'question waits', 'questions wait')} for you</span>
      <span className="min-w-0 truncate text-text-tertiary">{dock.questions[0]?.title}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-text-tertiary group-hover/w:text-text-secondary">
        Answer
        <IconChevronUp size={12} />
      </span>
    </button>
  )
}

/* ─────────────────────────── ghost ─────────────────────────── */

/** The question at the top of the message box; the box below it answers. */
export function GhostQuestion({ dock }: { dock: Dock }) {
  const q = dock.questions[dock.at]
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [q?.id])
  if (!q) return null
  return (
    <section key={q.id} aria-label={`The agent asks: ${q.title}`} className="flex flex-col gap-1.5 px-4 pt-4 pb-3 animate-fade-in">
      <div className={cx('flex gap-3', dock.phone ? 'flex-col-reverse gap-1' : 'items-start')}>
        <p className="m-0 min-w-0 flex-1 text-lg font-medium text-pretty text-text">{q.question}</p>
        <span className={cx('-mr-2 flex shrink-0 items-center', dock.phone ? '-mt-2 justify-end' : '-mt-0.5')}>
          <Counter dock={dock} />
          <Button variant="ghost" size="sm" onClick={() => dock.answer(q, { kind: 'skip' })}>
            Skip
          </Button>
          <IconButton label="Set the questions aside" size="sm" icon={<IconChevronDown />} onClick={() => dock.setAside(true)} />
        </span>
      </div>
      {q.context && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={cx(BARE_BUTTON, 'cursor-pointer text-left text-sm text-text-tertiary hover:text-text-secondary', !open && 'line-clamp-2')}
        >
          <Markdown source={q.context} size="sm" tone="tertiary" />
        </button>
      )}
      {q.options && (
        <div className="mt-1">
          <Options q={q} onPick={(label) => dock.answer(q, { kind: 'option', label })} />
        </div>
      )}
    </section>
  )
}

/** The agent's pick, written where the human would type: the ghost of a reply. */
export function GhostPick({ q, phone }: { q: PushedQuestion; phone: boolean }) {
  if (!q.pick) return null
  return (
    <>
      <span className={cx('truncate text-text-secondary', phone ? 'text-lg' : 'text-base')}>{q.pick.answer}</span>
      <span className="truncate text-sm text-text-tertiary">
        <span className="text-accent-text">My pick</span>
        {q.pick.why && <> · {q.pick.why}</>}
        {!phone && <> · Enter to agree, or type your own</>}
      </span>
    </>
  )
}

/* ─────────────────────────── picks ─────────────────────────── */

/** Every open question as one line with the agent's pick; one opens to read it whole. */
export function PicksList({ dock, open, onOpen }: { dock: Dock; open: string | null; onOpen: (id: string | null) => void }) {
  const { questions } = dock
  const agreeable = questions.filter((q) => q.pick && !q.options)
  return (
    <section aria-label="The agent's open questions" className="flex flex-col border-b border-border">
      <header className="flex h-10 items-center gap-2 pr-2 pl-4">
        <span className="truncate text-sm text-text-secondary">
          {plural(questions.length, 'question', 'questions')} for you
          {!dock.phone && <span className="text-text-tertiary"> · my picks</span>}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          {agreeable.length > 1 && (
            <Button variant="ghost" size="sm" icon={<IconCheck />} onClick={() => agreeable.forEach((q) => dock.answer(q, { kind: 'pick' }))}>
              Agree to all
            </Button>
          )}
          <IconButton label="Set the questions aside" size="sm" icon={<IconChevronDown />} onClick={() => dock.setAside(true)} />
        </span>
      </header>
      <ul className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto px-2 pb-2">
        {questions.map((q) => {
          const isOpen = open === q.id
          return (
            <li key={q.id} className={cx('rounded-md animate-fade-in', isOpen && 'bg-fill')}>
              <div className={cx('group/row flex min-h-9 items-center gap-1 rounded-md pr-1', !isOpen && 'hover:bg-fill')}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => onOpen(isOpen ? null : q.id)}
                  className={cx(BARE_BUTTON, 'flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch py-1.5 pl-2 text-left text-sm')}
                >
                  <span className={cx('shrink-0 truncate', dock.phone ? 'w-28' : 'w-36', q.fresh ? 'text-text' : 'text-text-secondary')}>
                    {q.title}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-text-tertiary">{q.pick?.answer ?? 'Needs your answer'}</span>
                  {q.fresh && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label="new" />}
                </button>
                {q.pick && !q.options && (
                  <IconButton
                    label={`Agree: ${q.pick.answer}`}
                    size="sm"
                    icon={<IconCheck />}
                    onClick={() => dock.answer(q, { kind: 'pick' })}
                    className={cx(!isOpen && !dock.phone && 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
                  />
                )}
              </div>
              {isOpen && (
                <div className="flex flex-col gap-2 px-2 pt-0.5 pb-3 animate-fade-in">
                  <p className="m-0 text-base font-medium text-pretty text-text">{q.question}</p>
                  {q.context && <Markdown source={q.context} size="sm" tone="secondary" />}
                  {q.pick?.why && !q.options && (
                    <p className="m-0 text-sm text-text-secondary">
                      <span className="text-accent-text">My pick</span> · {q.pick.answer}. {q.pick.why}
                    </p>
                  )}
                  <Options q={q} onPick={(label) => dock.answer(q, { kind: 'option', label })} />
                  <span className="flex items-center gap-1 pt-0.5">
                    <Button variant="ghost" size="sm" onClick={() => dock.answer(q, { kind: 'skip' })} className="-ml-2">
                      Skip
                    </Button>
                    <span className="ml-1 text-xs text-text-tertiary">or answer in the box below</span>
                  </span>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ─────────────────── shared by the deck and the sheet ─────────────────── */

/** The agent's pick as the answer to take: the one big target. */
function PickButton({ q, onTake, phone }: { q: PushedQuestion; onTake: () => void; phone: boolean }) {
  if (!q.pick || q.options) return null
  return (
    <button
      type="button"
      onClick={onTake}
      className={cx(
        BARE_BUTTON,
        TRANSITION,
        'group/pick flex w-full cursor-pointer items-center gap-3 rounded-lg bg-fill px-3.5 py-3 text-left ring-1 ring-border ring-inset hover:bg-fill-strong hover:ring-border-strong',
      )}
    >
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/15 text-accent-text">
        <IconCheck size={14} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium text-text">{q.pick.answer}</span>
        {q.pick.why && <span className="text-sm text-text-tertiary">{q.pick.why}</span>}
      </span>
      {!phone && <Kbd className="opacity-0 transition-opacity group-hover/pick:opacity-100">Enter</Kbd>}
    </button>
  )
}

/** One line for the human's own words; Enter sends them, or takes the pick when empty. */
function OwnWords({ q, dock, autoFocus, prompt }: { q: PushedQuestion; dock: Dock; autoFocus?: boolean; prompt: string }) {
  const [text, setText] = useState('')
  useEffect(() => setText(''), [q.id])
  return (
    <input
      value={text}
      autoFocus={autoFocus}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        const t = text.trim()
        const n = /^\d$/.test(t) ? q.options?.[Number(t) - 1]?.label : undefined
        if (n) dock.answer(q, { kind: 'option', label: n })
        else if (t) dock.answer(q, { kind: 'words', text: t })
        else if (q.pick && !q.options) dock.answer(q, { kind: 'pick' })
      }}
      placeholder={prompt}
      aria-label="Your answer"
      className={cx(
        'h-10 w-full min-w-0 rounded-lg border-0 bg-transparent px-3.5 font-sans text-text ring-1 ring-border outline-none ring-inset placeholder:text-text-tertiary focus:ring-border-strong',
        dock.phone ? 'text-lg' : 'text-sm',
      )}
    />
  )
}

/* ─────────────────────────── deck ─────────────────────────── */

/** One question as a card over the message box, the rest stacked behind it. */
export function DeckCard({ dock }: { dock: Dock }) {
  const { questions, at, phone } = dock
  const q = questions[at]
  if (!q) return null
  const behind = Math.min(questions.length - 1, 2)
  const step = (by: number) => dock.setAt((at + by + questions.length) % questions.length)
  return (
    <div className="relative isolate mb-2" style={{ paddingTop: behind * 6 }}>
      {behind >= 2 && <div aria-hidden className="absolute inset-x-8 top-0 h-16 -z-10 rounded-[14px] bg-surface-raised opacity-60 ring-1 ring-border-strong" />}
      {behind >= 1 && <div aria-hidden className="absolute inset-x-4 h-16 -z-10 rounded-[14px] bg-surface-raised ring-1 ring-border-strong" style={{ top: behind === 1 ? 0 : 6 }} />}
      <article key={q.id} aria-label={`The agent asks: ${q.title}`} className="flex flex-col gap-3 rounded-[14px] bg-surface-raised p-5 shadow-dialog animate-rise-in">
        <header className="-mt-1 -mr-2 flex items-center gap-2 text-xs text-text-tertiary">
          <span className="truncate">{q.title}</span>
          {q.fresh && <span className="text-accent-text">New</span>}
          <span className="ml-auto flex shrink-0 items-center gap-0.5">
            {questions.length > 1 && (
              <>
                <span className="px-1 tabular-nums">
                  {at + 1} / {questions.length}
                </span>
                {!phone && <IconButton label="Previous question" size="sm" icon={<IconChevronLeft />} onClick={() => step(-1)} />}
                <IconButton label="Next question" size="sm" icon={<IconChevronRight />} onClick={() => step(1)} />
              </>
            )}
            <IconButton label="Put the questions away" size="sm" icon={<IconChevronDown />} onClick={() => dock.setAside(true)} />
          </span>
        </header>
        <h3 className="m-0 text-lg font-semibold text-pretty text-text">{q.question}</h3>
        {q.context && <Markdown source={q.context} size="sm" tone="secondary" />}
        <div className="mt-1 flex flex-col gap-2">
          <PickButton q={q} phone={phone} onTake={() => dock.answer(q, { kind: 'pick' })} />
          <Options q={q} roomy onPick={(label) => dock.answer(q, { kind: 'option', label })} />
          <div className="flex items-center gap-2">
            <OwnWords q={q} dock={dock} prompt={q.options ? 'Or answer in your own words' : 'Or say it your way'} />
            <Button variant="ghost" size="sm" onClick={() => dock.answer(q, { kind: 'skip' })}>
              Skip
            </Button>
          </div>
        </div>
      </article>
    </div>
  )
}

/** The deck put away: a tab on top of the message box. */
export function DeckTab({ dock }: { dock: Dock }) {
  return <WaitingLine dock={dock} />
}

/* ─────────────────────────── sheet ─────────────────────────── */

/** The quiet way in: a pill over the message box saying how many wait. */
export function SheetPill({ dock }: { dock: Dock }) {
  const n = dock.questions.length
  if (!n) return null
  const fresh = dock.questions.some((q) => q.fresh)
  return (
    <div className="mb-2.5 flex justify-center">
      <button
        type="button"
        onClick={() => dock.setAside(false)}
        className={cx(
          BARE_BUTTON,
          TRANSITION,
          'flex h-9 cursor-pointer items-center gap-2.5 rounded-full bg-surface-raised pr-1.5 pl-3.5 text-sm shadow-popover hover:bg-fill-strong animate-rise-in',
        )}
      >
        <span className={cx('size-2 rounded-full bg-accent', fresh && 'animate-dot-glow')} />
        <span className="text-text">{plural(n, 'question', 'questions')} for you</span>
        <span className="rounded-full bg-fill-strong px-2.5 py-0.5 text-xs text-text-secondary">Answer</span>
      </button>
    </div>
  )
}

/** A focused sheet over the chat that runs through the open questions. */
export function Sheet({ dock, total, answered }: { dock: Dock; total: number; answered: number }) {
  const { questions, at, phone } = dock
  const q = questions[at]
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dock.setAside(true)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dock])
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end">
      <div aria-hidden onClick={() => dock.setAside(true)} className="absolute inset-0 bg-[color-mix(in_oklab,var(--color-canvas)_55%,transparent)] backdrop-blur-[2px] animate-backdrop-in" />
      <div ref={root} className={cx('relative mx-auto w-full', phone ? 'px-0' : 'max-w-[620px] px-6 pb-6')}>
        <section
          role="dialog"
          aria-label="The agent's questions"
          className={cx('flex flex-col bg-surface-raised shadow-dialog animate-dialog-in', phone ? 'rounded-t-[18px]' : 'rounded-[16px]')}
        >
          <div className="flex items-center gap-1 px-5 pt-4">
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={cx(
                  'h-1 flex-1 rounded-full transition-colors duration-(--dur-3) ease-app',
                  i < answered ? 'bg-accent' : i === answered ? 'bg-text-tertiary' : 'bg-fill-strong',
                )}
              />
            ))}
          </div>
          {q ? (
            <div key={q.id} className="flex flex-col gap-3 px-5 pt-4 pb-5 animate-fade-in">
              <header className="-mr-2.5 flex items-center gap-2 text-xs text-text-tertiary">
                <span className="truncate">{q.title}</span>
                {q.fresh && <span className="text-accent-text">New</span>}
                <span className="ml-auto flex items-center">
                  <Counter dock={dock} />
                  <IconButton label="Close" {...(phone ? {} : { kbd: 'Esc' })} size="sm" icon={<IconX />} onClick={() => dock.setAside(true)} />
                </span>
              </header>
              <h3 className={cx('m-0 font-semibold text-pretty text-text', phone ? 'text-lg' : 'text-xl')}>{q.question}</h3>
              {q.context && <Markdown source={q.context} size="base" tone="secondary" />}
              <div className="mt-2 flex flex-col gap-2">
                <PickButton q={q} phone={phone} onTake={() => dock.answer(q, { kind: 'pick' })} />
                <Options q={q} roomy onPick={(label) => dock.answer(q, { kind: 'option', label })} />
                <OwnWords q={q} dock={dock} autoFocus={!phone} prompt={q.pick && !q.options ? 'Or say it your way — Enter on empty agrees' : 'Your answer, or a number'} />
              </div>
              <footer className="-mb-1 flex items-center gap-3 pt-1 text-xs text-text-tertiary">
                {!phone && (
                  <>
                    <span className="flex items-center gap-1">
                      <Kbd>Enter</Kbd> {q.pick && !q.options ? 'agree' : 'send'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Kbd>Esc</Kbd> back to the chat
                    </span>
                  </>
                )}
                <Button variant="ghost" size="sm" onClick={() => dock.answer(q, { kind: 'skip' })} className="-mr-2 ml-auto">
                  Skip
                </Button>
              </footer>
            </div>
          ) : (
            <Done />
          )}
        </section>
      </div>
    </div>
  )
}

function Done() {
  return (
    <div className="flex flex-col items-center gap-2 px-5 pt-8 pb-9 text-center animate-fade-in">
      <span className="grid size-9 place-items-center rounded-full bg-accent/15 text-accent-text">
        <IconCheck size={18} />
      </span>
      <p className="m-0 text-base font-medium text-text">All answered</p>
      <p className="m-0 text-sm text-text-tertiary">The agent has every answer and keeps going.</p>
    </div>
  )
}

