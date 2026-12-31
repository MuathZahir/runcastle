import { useState } from 'react'
import { revertCommand, type CatchUpMerge } from '@runcastle/core'
import { baseWords } from '../../lib/base-branch'
import { relTimeAgo, shortSha } from '../../lib/format'
import { IconCheck, IconChevronDown, IconChevronRight, IconExternalLink, IconGitMerge, IconPullRequest, IconUndo } from '../../icons'
import { cx, Tooltip } from '../../ui'

/** Rows shown before "Show N more". */
const SHOWN = 4

/**
 * A catch-up after time away (a-catch-up-after-time-away): one quiet panel on
 * the home, only while something landed without the human since they last
 * marked it caught up. One line per merge, a dot when it made a decision worth
 * knowing; a click opens what it gave them in a sentence, the way to its
 * summary, and its undo. "Mark caught up" empties it.
 *
 * `everyProject` is Portfolio Home's: each line names its project.
 */
export function CatchUp({
  merged,
  everyProject = false,
  inPanel = false,
  now = Date.now(),
  onMarkCaughtUp,
  onOpenFeature,
}: {
  merged: CatchUpMerge[]
  everyProject?: boolean
  /** In the side panel: the see-through card, a shade of whatever is behind. On the home it is solid, over the dot field. */
  inPanel?: boolean
  now?: number
  onMarkCaughtUp: () => void
  onOpenFeature: (merge: CatchUpMerge) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [all, setAll] = useState(false)
  if (merged.length === 0) return null
  const rows = all ? merged : merged.slice(0, SHOWN)
  const hidden = merged.length - rows.length
  return (
    <section
      aria-label="While you were away"
      className={cx('flex animate-rise-in flex-col rounded-lg px-2 pt-1 pb-2', inPanel ? 'card' : 'border border-border bg-surface')}
    >
      <header className="flex h-9 items-center gap-2 px-2 text-xs">
        <h3 className="m-0 text-xs font-medium text-text-secondary">While you were away</h3>
        <button
          type="button"
          onClick={onMarkCaughtUp}
          className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          <IconCheck size={12} />
          Mark caught up
        </button>
      </header>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((m) => (
          <MergeRow
            key={m.eventId}
            merge={m}
            everyProject={everyProject}
            now={now}
            open={open === m.eventId}
            onToggle={() => setOpen(open === m.eventId ? null : m.eventId)}
            onOpenFeature={() => onOpenFeature(m)}
          />
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-0.5 ml-2 inline-flex cursor-pointer items-center gap-0.5 self-start rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          Show {hidden} more
          <IconChevronRight size={12} />
        </button>
      )}
    </section>
  )
}

/** "merged 3h ago", "#42 merged on GitHub 3h ago"; on Portfolio Home led by its project. */
function mergedWords(m: CatchUpMerge, everyProject: boolean, now: number): string {
  const how = m.pullRequest ? `#${m.pullRequest.number} merged on GitHub` : 'merged'
  const words = `${how} ${relTimeAgo(m.at, now)}`
  return everyProject ? `${m.projectName} · ${words}` : words
}

function MergeRow({
  merge: m,
  everyProject,
  now,
  open,
  onToggle,
  onOpenFeature,
}: {
  merge: CatchUpMerge
  everyProject: boolean
  now: number
  open: boolean
  onToggle: () => void
  onOpenFeature: () => void
}) {
  const worth = m.summary?.worthKnowing.length ?? 0
  return (
    <li className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="group flex h-8 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm text-text hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <span className="inline-flex size-5 shrink-0 items-center justify-center text-icon">
          {m.pullRequest ? <IconPullRequest size={14} /> : <IconGitMerge size={14} />}
        </span>
        <span className="min-w-0 truncate">{m.title}</span>
        {worth > 0 && (
          // The one mark a line carries: this merge made a decision worth knowing.
          <span role="img" aria-label={`${worth} ${worth === 1 ? 'decision' : 'decisions'} worth knowing`} className="block size-1.5 shrink-0 rounded-full bg-warning" />
        )}
        <span className="ml-auto max-w-[50%] shrink-0 truncate text-xs text-text-tertiary tabular-nums">{mergedWords(m, everyProject, now)}</span>
        <span className="inline-flex shrink-0 text-icon">{open ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}</span>
      </button>
      {open && <MergeDetail merge={m} onOpenFeature={onOpenFeature} />}
    </li>
  )
}

/**
 * What opens under a line: what you got in a sentence, and two ways on. The
 * rest of the summary (its decisions, what was left undone) is the feature's
 * own, one click away; the home only points at it.
 */
function MergeDetail({ merge: m, onOpenFeature }: { merge: CatchUpMerge; onOpenFeature: () => void }) {
  const worth = m.summary?.worthKnowing.length ?? 0
  return (
    <div className="flex animate-pop-in flex-col gap-2 pt-0.5 pr-2 pb-2.5 pl-[38px] text-sm">
      {m.summary && <p className="m-0 text-pretty text-text-secondary">{m.summary.got}</p>}
      {!m.summary && m.decidedWithoutYou.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-text-tertiary">Decided without you</span>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-text-secondary">
            {m.decidedWithoutYou.map((d) => (
              <li key={d.n} className="min-w-0">
                {d.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          onClick={onOpenFeature}
          className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-text-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
        >
          {worth > 0 && <span aria-hidden className="block size-1.5 shrink-0 rounded-full bg-warning" />}
          {worth > 0 ? `${worth} ${worth === 1 ? 'decision' : 'decisions'} worth knowing` : m.summary ? 'Open the summary' : 'Open the feature'}
          <IconChevronRight size={12} />
        </button>
        {m.pullRequest ? (
          <a
            href={m.pullRequest.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-text-tertiary hover:text-text"
          >
            Pull request #{m.pullRequest.number}
            <IconExternalLink size={12} />
          </a>
        ) : (
          <UndoLine sha={m.sha} base={m.base} />
        )}
      </div>
    </div>
  )
}

/** The undo command, with a copy button; it is never run from here. */
function UndoLine({ sha, base }: { sha: string | null; base: string | null }) {
  const [copied, setCopied] = useState(false)
  if (!sha) {
    return (
      <span className="text-xs text-text-tertiary">
        To undo it, revert its merge commit on {baseWords(base)} with git revert -m 1.
      </span>
    )
  }
  const command = revertCommand(sha)
  return (
    // The command is never run from here: the button copies it, whole, and its tooltip shows it short.
    <Tooltip label={`On ${baseWords(base)}: ${revertCommand(shortSha(sha))}`}>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(command)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1200)
        }}
        className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
      >
        {copied ? <IconCheck size={12} /> : <IconUndo size={12} />}
        {copied ? 'Copied' : 'Copy the undo command'}
      </button>
    </Tooltip>
  )
}
