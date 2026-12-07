import { useState } from 'react'
import { revertCommand, type CatchUpMerge } from '@runcastle/core'
import { baseWords } from '../../lib/base-branch'
import { relTimeAgo, shortSha } from '../../lib/format'
import { IconCheck, IconChevronDown, IconChevronRight, IconCopy, IconExternalLink, IconGitMerge, IconPullRequest } from '../../icons'
import { IconButton } from '../../ui'

/** Rows shown before "Show N more". */
const SHOWN = 4

/**
 * A catch-up after time away (a-catch-up-after-time-away): one quiet panel on
 * the home, only while something landed without the human since they last
 * marked it caught up. One line per merge; a click opens what was decided
 * without them and how to undo it. "Mark caught up" empties it.
 *
 * `everyProject` is Portfolio Home's: each line names its project.
 */
export function CatchUp({
  merged,
  everyProject = false,
  now = Date.now(),
  questions,
  onMarkCaughtUp,
  onOpenFeature,
}: {
  merged: CatchUpMerge[]
  everyProject?: boolean
  now?: number
  /** The questions line under the merges, while the human keeps it. */
  questions?: { count: number; onOpen: () => void }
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
      className="flex animate-rise-in flex-col rounded-lg border border-border bg-surface px-2 pt-1 pb-2"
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
      {questions && questions.count > 0 && (
        <div className="mt-1 border-t border-border pt-1">
          <CatchUpQuestions count={questions.count} onOpen={questions.onOpen} />
        </div>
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
        <span className="min-w-0 flex-[1_1_auto] truncate">{m.title}</span>
        <span className="max-w-[50%] shrink-0 truncate text-xs text-text-tertiary tabular-nums">
          {mergedWords(m, everyProject, now)}
        </span>
        <span className="inline-flex shrink-0 text-icon">
          {open ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
        </span>
      </button>
      {open && <MergeDetail merge={m} onOpenFeature={onOpenFeature} />}
    </li>
  )
}

/** What opens under a line: the decisions made without the human, then how to undo it. */
function MergeDetail({ merge: m, onOpenFeature }: { merge: CatchUpMerge; onOpenFeature: () => void }) {
  return (
    <div className="flex animate-pop-in flex-col gap-2.5 pt-1 pr-2 pb-2.5 pl-[38px] text-sm">
      {m.decidedWithoutYou.length > 0 && (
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
      {m.pullRequest ? (
        <a
          href={m.pullRequest.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 self-start text-xs text-text-secondary hover:text-text"
        >
          Pull request #{m.pullRequest.number} on GitHub
          <IconExternalLink size={12} />
        </a>
      ) : (
        <UndoLine sha={m.sha} base={m.base} />
      )}
      <button
        type="button"
        onClick={onOpenFeature}
        className="inline-flex cursor-pointer items-center gap-0.5 self-start rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
      >
        Open the feature
        <IconChevronRight size={12} />
      </button>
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
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-text-tertiary">To undo it, on {baseWords(base)}</span>
      <div className="flex min-w-0 items-center gap-1">
        {/* A short commit reads easier; the copy takes the whole one. */}
        <code title={command} className="min-w-0 truncate rounded-sm bg-fill px-1.5 py-0.5 font-mono text-xs text-text-secondary">
          {revertCommand(shortSha(sha))}
        </code>
        <IconButton
          label={copied ? 'Copied' : 'Copy the command'}
          icon={copied ? <IconCheck /> : <IconCopy />}
          size="sm"
          onClick={() => {
            void navigator.clipboard?.writeText(command)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1200)
          }}
        />
      </div>
    </div>
  )
}

/** The questions line: how many wait, and the way into the queue. */
function CatchUpQuestions({ count, onOpen }: { count: number; onOpen: () => void }) {
  if (count === 0) return null
  return (
    <div className="flex h-8 items-center gap-2.5 px-2 text-sm text-text-secondary">
      <span>
        {count} {count === 1 ? 'question waits' : 'questions wait'}
      </span>
      <button
        type="button"
        onClick={onOpen}
        className="ml-auto cursor-pointer rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
      >
        Answer all {count}
      </button>
    </div>
  )
}
