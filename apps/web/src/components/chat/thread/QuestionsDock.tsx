import { useEffect, useState } from 'react'
import { IconChevronDown, IconChevronUp, IconSparkle } from '../../../icons'
import { BARE_BUTTON, Button, IconButton, cx } from '../../../ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../ui/dropdown-menu'
import { Markdown } from '../../Markdown'
import { useIsPhone } from '../../../lib/use-phone'

/**
 * Questions the agent pushed while it keeps working
 * (questions-arrive-while-the-agent-works, decisions 2, 4, 6).
 *
 * No second box: the question sits at the top of the message box and the box
 * answers it, the way a reply quotes the message it answers. An empty Enter
 * takes the agent's pick, typed words answer in the human's own, Skip passes.
 * Stop, the model and the context meter stay where they always are. Set aside,
 * the questions fold to one line on the box and it is a plain message box.
 *
 * A question reads top to bottom in falling weight: the question, its context,
 * the agent's pick. Several wait behind one counter, which lists their titles
 * to answer in any order.
 */

export type PushedQuestion = {
  id: string
  /** A few words naming the question: its line in the list and the answer's label. */
  title: string
  /** The question itself, one sentence. */
  question: string
  /** What the human needs to decide it, in Markdown: a few sentences. */
  context?: string
  /** The agent's pick and why, in a sentence or two. */
  recommendation?: string
  /** Only when the question is truly one of a few. */
  options?: { label: string; description?: string }[]
  /** Arrived since the human last looked. */
  fresh?: boolean
}

export type QuestionAnswer = { kind: 'pick' } | { kind: 'words'; text: string } | { kind: 'option'; label: string } | { kind: 'skip' }

/** Context longer than this folds under "More". */
const LONG_CONTEXT = 260

/** The question being answered, at the top of the message box (its `top` slot). */
export function QuestionCard({
  questions,
  index,
  onIndex,
  onAnswer,
  onAside,
}: {
  questions: PushedQuestion[]
  index: number
  onIndex: (i: number) => void
  onAnswer: (q: PushedQuestion, answer: QuestionAnswer) => void
  /** Fold the questions to a line and write a plain message. */
  onAside: () => void
}) {
  const q = questions[Math.min(index, questions.length - 1)]
  const phone = useIsPhone()
  const [more, setMore] = useState(false)
  useEffect(() => setMore(false), [q?.id])
  if (!q) return null
  const at = questions.indexOf(q)
  const many = questions.length > 1
  const long = (q.context?.length ?? 0) > LONG_CONTEXT
  const freshElsewhere = questions.some((x) => x.fresh && x !== q)

  return (
    <section aria-label={`The agent asks: ${q.title}`} className="@container flex flex-col border-b border-border">
      <header className="flex h-9 items-center gap-1.5 pr-1.5 pl-4 text-xs">
        <IconSparkle size={12} className="shrink-0 text-accent" />
        <span className="min-w-0 truncate font-medium text-text-secondary">{q.title}</span>
        {q.fresh && <span className="shrink-0 text-accent">New</span>}
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          {many && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Question ${at + 1} of ${questions.length}: all open questions`}
                  className={cx(
                    BARE_BUTTON,
                    'flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-text-tertiary tabular-nums transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text-secondary',
                  )}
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
                    onSelect={() => onIndex(i)}
                    className={cx(i === at && 'bg-fill')}
                    icon={<span className="w-4 text-center text-xs text-text-tertiary tabular-nums">{i + 1}</span>}
                  >
                    <span className="min-w-0 flex-1 truncate">{x.title}</span>
                    {x.fresh && <span className="ml-auto pl-2 text-xs text-accent">New</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button variant="ghost" size="sm" onClick={() => onAnswer(q, { kind: 'skip' })}>
            Skip
          </Button>
          <IconButton label="Set the questions aside" size="sm" icon={<IconChevronDown />} onClick={onAside} />
        </span>
      </header>
      <div key={q.id} className={cx('flex flex-col gap-2 overflow-y-auto px-4 pb-3.5 animate-fade-in', phone ? 'max-h-[45dvh]' : 'max-h-[50vh]')}>
        <p className="m-0 text-base font-medium text-pretty text-text">{q.question}</p>
        {q.context && (
          <div className="flex flex-col items-start">
            <div className={cx(long && !more && 'line-clamp-3')}>
              <Markdown source={q.context} size="sm" tone="secondary" />
            </div>
            {long && (
              <button
                type="button"
                onClick={() => setMore(!more)}
                className={cx(BARE_BUTTON, 'mt-0.5 cursor-pointer text-xs text-text-tertiary hover:text-text-secondary')}
              >
                {more ? 'Less' : 'More'}
              </button>
            )}
          </div>
        )}
        {q.recommendation && (
          <p className="m-0 mt-1 text-sm text-text-secondary">
            <span className="font-medium text-accent">My pick · </span>
            {q.recommendation}
          </p>
        )}
        {q.options && (
          <div role="radiogroup" aria-label={q.title} className="-mx-2 mt-1 flex flex-col">
            {q.options.map((o, n) => (
              <button
                key={o.label}
                type="button"
                role="radio"
                aria-checked={false}
                onClick={() => onAnswer(q, { kind: 'option', label: o.label })}
                className={cx(
                  BARE_BUTTON,
                  'group/choice flex w-full min-w-0 cursor-pointer items-baseline gap-2.5 rounded-md px-2 text-left text-sm transition-colors duration-(--dur-1) ease-app hover:bg-fill',
                  phone ? 'min-h-11 py-2.5' : 'py-1.5',
                )}
              >
                <span aria-hidden className="w-3 shrink-0 font-mono text-xs text-text-tertiary tabular-nums group-hover/choice:text-text-secondary">
                  {n + 1}
                </span>
                <span className="min-w-0">
                  <span className="font-medium text-text">{o.label}</span>
                  {o.description && <span className="text-text-tertiary"> · {o.description}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

/** What the message box says while it answers `q`. */
export function answerPrompt(q: PushedQuestion): { prompt: string; phonePrompt: string } {
  if (q.options) return { prompt: `Pick 1–${q.options.length}, or answer in your own words`, phonePrompt: 'Or answer in your own words' }
  if (q.recommendation) return { prompt: 'Enter takes my pick, or answer in your own words', phonePrompt: 'Or answer in your own words' }
  return { prompt: 'Your answer', phonePrompt: 'Your answer' }
}

/** The choice a lone typed digit names, if any. */
export function optionOf(q: PushedQuestion, words: string): string | undefined {
  const t = words.trim()
  return /^\d$/.test(t) ? q.options?.[Number(t) - 1]?.label : undefined
}

/**
 * The questions folded to one line on the message box while the human writes
 * something else: how many wait, their titles, and the way back.
 */
export function QuestionsWaiting({ questions, onOpen }: { questions: PushedQuestion[]; onOpen: () => void }) {
  const fresh = questions.some((q) => q.fresh)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        BARE_BUTTON,
        'group/wait flex h-9 w-full min-w-0 cursor-pointer items-center gap-1.5 border-b border-border pr-3 pl-4 text-left text-xs transition-colors duration-(--dur-1) ease-app hover:bg-fill',
      )}
    >
      <IconSparkle size={12} className="shrink-0 text-accent" />
      <span className="shrink-0 font-medium text-text-secondary">
        {questions.length} {questions.length === 1 ? 'question' : 'questions'} for you
      </span>
      {fresh && <span aria-label="a new one" className="size-1.5 shrink-0 rounded-full bg-accent" />}
      <span className="min-w-0 truncate text-text-tertiary">{questions.map((q) => q.title).join(' · ')}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1 pl-2 text-text-tertiary group-hover/wait:text-text-secondary">
        Answer
        <IconChevronUp size={12} />
      </span>
    </button>
  )
}
