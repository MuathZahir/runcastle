import { useState, type ReactNode } from 'react'
import type { FeatureSummary as Summary } from '@runcastle/core'
import { IconCheck, IconChevronDown } from '../../icons'
import { cx } from '../../ui'
import { WELL } from '../chat/thread/surfaces'

/**
 * A finished feature's one summary (a-finished-feature-tells-you-what-matters-in-one-summary):
 * what you got as the headline, the decisions worth knowing under it, and
 * everything else folded to a count. One component, so the chat's card, the
 * top of the review page and the catch-up line can never differ.
 */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The decisions worth knowing, one line each, marked so they read as the summary's second level. */
function WorthKnowing({ summary }: { summary: Summary }) {
  if (!summary.worthKnowing.length) return null
  return (
    <ul aria-label="Worth knowing" className="m-0 flex min-w-0 list-none flex-col gap-2 p-0 text-sm text-text">
      {summary.worthKnowing.map((d) => (
        <li key={d.n} className="flex min-w-0 items-baseline gap-2.5">
          <span aria-hidden className="block size-1.5 shrink-0 -translate-y-px rounded-full bg-warning" />
          <span className="min-w-0 break-words text-pretty">{d.line}</span>
        </li>
      ))}
    </ul>
  )
}

type Fold = 'decisions' | 'undone'

/** A count that opens its list: "3 more decisions", "2 left undone". */
function FoldToggle({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cx(
        '-mx-1 flex cursor-pointer items-center gap-1 rounded-sm px-1 text-xs transition-colors duration-(--dur-1) hover:text-text',
        open ? 'text-text' : 'text-text-tertiary',
      )}
    >
      {label}
      <IconChevronDown size={12} className={cx('shrink-0 transition-transform duration-(--dur-1)', open && 'rotate-180')} />
    </button>
  )
}

/**
 * The rest, folded to counts on one quiet line: the other decisions made
 * without you, and what was left undone. One opens at a time, its list under
 * the line. Nothing when there is neither.
 */
function SummaryFolds({ summary }: { summary: Summary }) {
  const [open, setOpen] = useState<Fold | null>(null)
  const others = summary.otherDecisions.length
  const undone = summary.leftUndone.length
  if (!others && !undone) return null
  const toggle = (fold: Fold) => setOpen((now) => (now === fold ? null : fold))
  const items = open === 'decisions' ? summary.otherDecisions.map((d) => d.title) : open === 'undone' ? summary.leftUndone : []
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        {others > 0 && (
          <FoldToggle
            label={summary.worthKnowing.length ? plural(others, 'more decision', 'more decisions') : plural(others, 'decision', 'decisions') + ' made without you'}
            open={open === 'decisions'}
            onToggle={() => toggle('decisions')}
          />
        )}
        {undone > 0 && <FoldToggle label={`${undone} left undone`} open={open === 'undone'} onToggle={() => toggle('undone')} />}
      </div>
      {items.length > 0 && (
        <ul
          aria-label={open === 'decisions' ? 'Other decisions' : 'Left undone'}
          className="m-0 flex min-w-0 animate-fade-in list-none flex-col gap-1 border-l border-border p-0 pl-3 text-sm text-text-secondary"
        >
          {items.map((line, i) => (
            <li key={i} className="min-w-0 break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * The summary as one column, no frame: the headline, the decisions worth
 * knowing, then the folded counts. `got: false` leaves the headline out where
 * the place already shows it (a catch-up line's title row).
 */
export function FeatureSummaryBody({ summary, got = true, className }: { summary: Summary; got?: boolean; className?: string }) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-3', className)}>
      {got && <p className="m-0 text-base font-medium text-pretty text-text">{summary.got}</p>}
      <WorthKnowing summary={summary} />
      <SummaryFolds summary={summary} />
    </div>
  )
}

/** The card's small first line: what this card is, so the headline under it can be the feature's own words. */
export function SummaryEyebrow({ children = 'Finished' }: { children?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
      <IconCheck size={12} className="shrink-0 text-success" />
      {children}
    </span>
  )
}

/**
 * The summary in a chat: the lead's last word on a finished feature, posted by
 * runcastle from its ready call (decision 5). `children` is the review the
 * summary closes, drawn as the card's lower half (the package's strip), so a
 * finished feature is one card and not two.
 */
export function FeatureSummaryCard({ summary, children }: { summary: Summary; children?: ReactNode }) {
  return (
    <article aria-label="What you got" className={cx(WELL, 'flex w-full max-w-[520px] min-w-0 flex-col overflow-hidden')}>
      <div className="flex min-w-0 flex-col gap-2 p-3.5">
        <SummaryEyebrow />
        <FeatureSummaryBody summary={summary} />
      </div>
      {children}
    </article>
  )
}
