import { Button, cx } from '../../../ui'
import { IconArchive, IconCheck, IconChevronRight, IconGitMerge, IconPullRequest, IconUndo, PhaseIcon } from '../../../icons'
import { relTimeAgo } from '../../../lib/format'
import { EpicIcon, epicStyle, type EpicColor, type EpicIconId } from '../../../lib/epic-look'
import { RuncastleMark } from './FeatureCards'
import { RAISED } from './surfaces'
import { UNKNOWN_BASE } from '../../../lib/base-branch'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** A span of time in words, as the offer says how long the epic ran: "5 hours", "4 days", "3 weeks", "2 months". */
export function spanWords(ms: number): string {
  const n = (v: number, one: string) => `${v} ${one}${v === 1 ? '' : 's'}`
  if (ms < DAY) return n(Math.max(1, Math.round(ms / HOUR)), 'hour')
  if (ms < 14 * DAY) return n(Math.round(ms / DAY), 'day')
  if (ms < 60 * DAY) return n(Math.round(ms / (7 * DAY)), 'week')
  return n(Math.round(ms / (30 * DAY)), 'month')
}

/** How long ago, spelled out: "just now", "5 minutes ago", "3 days ago". */
function agoWords(ts: number, now: number): string {
  const ms = Math.max(0, now - ts)
  if (ms < 60_000) return 'just now'
  if (ms < HOUR) return `${spanMinutes(ms)} ago`
  return `${spanWords(ms)} ago`
}

function spanMinutes(ms: number): string {
  const m = Math.round(ms / 60_000)
  return `${m} minute${m === 1 ? '' : 's'}`
}

/** One stat in the facts row: a number with weight, its words quiet. */
function Stat({ before, value, after }: { before?: string; value: string; after?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      {before && <span className="text-sm text-text-tertiary">{before}</span>}
      <span className="text-lg font-semibold tracking-tight text-text tabular-nums">{value}</span>
      {after && <span className="text-sm text-text-tertiary">{after}</span>}
    </span>
  )
}

/** A feature the epic shipped, as the offer's recent list shows it. */
export interface ShippedFeature {
  title: string
  mergedAt: number
}

/** What Complete will do, in a line: merge what main lacks, then close; or only close. */
export function completeWords(offMain: number, base = UNKNOWN_BASE): string {
  if (offMain <= 0) return `Everything is on ${base}; this closes the epic.`
  return `Merges ${offMain} ${offMain === 1 ? 'feature' : 'features'} to ${base}, then closes the epic.`
}

/**
 * The offer at the end of an epic's chat once nothing it started is still in
 * progress (close-and-delete-epics decision 8; an-epic-has-its-own-branch):
 * runcastle's own card, shown when the epic's agent judges the epic finished,
 * so it has one look and one wording. A wrap-up: the epic's mark and name on
 * its own colour, that its work has all merged into its branch, what it
 * shipped and how long it ran, its last few merges, what Complete does to
 * main, and Complete epic as the one primary. It stays at the thread's end
 * until it is answered or new work starts; "Not now" hides it.
 */
export function EpicCompleteOffer({
  epic,
  shipped,
  drafts,
  startedAt,
  recent,
  offMain = 0,
  base = UNKNOWN_BASE,
  now: nowProp,
  busy = false,
  pullRequest,
  onComplete,
  onOpenPullRequest,
  onLater,
}: {
  /** The epic as the sidebar draws it: its name, colour and icon. */
  epic: { title: string; color?: EpicColor | null; icon?: EpicIconId | null }
  /** What the epic shipped, all told. */
  shipped: number
  /** Its parked drafts, which closing leaves where they are (decision 6). */
  drafts: number
  /** When the epic began: how long it ran is from here to its last merge. */
  startedAt: number
  /** Its last few merges, newest first (about three). */
  recent: readonly ShippedFeature[]
  /** Its features on its branch and not yet on main, which Complete merges first. */
  offMain?: number
  now?: number
  /** The branch the epic merges into: its own target, whatever it is called. */
  base?: string
  busy?: boolean
  /** A request opened from this card: the epic completes when it merges, so the card waits and offers nothing. */
  pullRequest?: { number: number; url: string }
  onComplete: () => void
  /**
   * The second way to finish (open-a-pull-request-instead-of-merging): open a
   * pull request for what the base lacks; the epic completes when it merges.
   * Given only when there is something to send and the repo is on GitHub.
   */
  onOpenPullRequest?: () => void
  onLater: () => void
}) {
  const now = nowProp ?? Date.now()
  const lastMerge = recent.reduce((t, f) => Math.max(t, f.mergedAt), 0) || now
  const more = shipped - recent.length
  return (
    // mt-7 over the thread's tail gap: a turn's own distance from the line before it, as a runcastle line opens one.
    <div className="mt-7 flex w-full max-w-[560px] min-w-0 animate-rise-in flex-col gap-1.5">
      <p className="m-0 flex min-w-0 items-center gap-2 text-sm text-text-tertiary">
        <RuncastleMark />
        <span className="font-medium text-text-secondary">Runcastle</span>
      </p>
      <section
        aria-label={`${epic.title} is done`}
        style={epicStyle(epic.color)}
        className={cx(RAISED, 'relative isolate flex min-w-0 flex-col overflow-hidden')}
      >
        <div className="flex min-w-0 items-start gap-3.5 px-5 pt-5">
          <span className="relative mt-0.5 shrink-0">
            <span
              aria-hidden
              className="inline-flex size-10 items-center justify-center rounded-lg bg-fill text-(--epic-text) ring-1 ring-border ring-inset"
            >
              <EpicIcon icon={epic.icon} size={19} />
            </span>
            {/* The done mark on the tile's corner, cut out of the card's ground. */}
            <span
              aria-hidden
              className="absolute -right-1.5 -bottom-1.5 inline-flex size-5 items-center justify-center rounded-full bg-surface-raised"
            >
              <span className="inline-flex size-4 items-center justify-center rounded-full bg-success text-on-primary">
                <IconCheck size={10} />
              </span>
            </span>
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="m-0 truncate text-sm font-medium text-(--epic-text)">{epic.title}</p>
            <h3 className="m-0 text-lg font-semibold text-text">Everything this epic started has merged</h3>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-1 pt-4 pr-5 pl-[74px]">
          <Stat value={String(shipped)} after="shipped" />
          {drafts > 0 && <Stat value={String(drafts)} after={drafts === 1 ? 'parked draft' : 'parked drafts'} />}
          <Stat before="ran" value={spanWords(Math.max(0, lastMerge - startedAt))} />
        </div>

        {recent.length > 0 && (
          <div className="mx-5 mt-4 flex min-w-0 flex-col border-t border-border pt-3">
            <p className="m-0 pb-1 text-xs font-medium text-text-tertiary">Last merged</p>
            <ul className="m-0 flex list-none flex-col p-0">
              {recent.map((f) => (
                <li key={`${f.title}-${f.mergedAt}`} className="flex h-8 min-w-0 items-center gap-2.5">
                  <IconGitMerge size={14} className="shrink-0 text-success" />
                  <span className="min-w-0 flex-1 truncate text-md text-text">{f.title}</span>
                  <span className="shrink-0 text-xs text-text-tertiary tabular-nums">{relTimeAgo(f.mergedAt, now)}</span>
                </li>
              ))}
            </ul>
            {more > 0 && <p className="m-0 pt-0.5 pl-6 text-sm text-text-tertiary tabular-nums">+{more} more</p>}
          </div>
        )}

        {drafts > 0 && (
          <p className="m-0 mx-5 mt-3 flex min-w-0 items-center gap-2.5 text-sm text-text-secondary">
            <PhaseIcon phase="draft" size={14} label="" className="shrink-0" />
            <span className="min-w-0">
              {drafts === 1 ? 'Its parked draft stays' : `Its ${drafts} parked drafts stay`} in{' '}
              <span className="inline-flex items-center gap-0.5 font-medium text-text">
                All features
                <IconChevronRight size={12} className="text-icon" />
                Backlog
              </span>{' '}
              when it completes.
            </span>
          </p>
        )}

        {pullRequest ? (
          <div className="mt-5 flex min-w-0 items-center gap-2.5 border-t border-border bg-fill px-5 py-3 text-sm text-text-secondary">
            <IconPullRequest size={14} className="shrink-0 text-accent" />
            <p className="m-0 min-w-0">
              <a href={pullRequest.url} target="_blank" rel="noreferrer" className="font-medium text-text underline-offset-2 hover:underline">
                Pull request #{pullRequest.number}
              </a>{' '}
              is open. The epic completes when it merges into {base}.
            </p>
          </div>
        ) : (
          <div className="mt-5 flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-border bg-fill px-5 py-3">
            <p className="m-0 mr-auto min-w-0 text-xs text-text-tertiary">{completeWords(offMain, base)}</p>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button variant="ghost" disabled={busy} onClick={onLater}>
                Not now
              </Button>
              {onOpenPullRequest && offMain > 0 && (
                <Button
                  variant="secondary"
                  icon={<IconPullRequest />}
                  disabled={busy}
                  title="The epic completes when the pull request merges"
                  onClick={onOpenPullRequest}
                >
                  Open pull request…
                </Button>
              )}
              <Button variant="primary" icon={<IconCheck />} loading={busy} onClick={onComplete}>
                {busy && offMain > 0 ? 'Merging…' : 'Complete epic'}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

/**
 * The bar above a finished epic's composer (close-and-delete-epics decision
 * 10; an-epic-has-its-own-branch). Completed: when, that writing opens it
 * again, and Reopen for opening it without a word. Archived: when, that it is
 * out of the sidebar, and Unarchive.
 */
export function EpicClosedLine({
  closedAt,
  archivedAt,
  now,
  busy = false,
  onReopen,
  onUnarchive,
}: {
  closedAt?: number
  /** Archived outranks completed: an archived epic only comes back with Unarchive. */
  archivedAt?: number
  now?: number
  busy?: boolean
  onReopen?: () => void
  onUnarchive?: () => void
}) {
  const archived = archivedAt !== undefined
  const at = archivedAt ?? closedAt
  if (at === undefined) return null
  return (
    <div role="status" className="card flex min-h-11 min-w-0 animate-rise-in items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-2">
      <span
        aria-hidden
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-fill text-icon ring-1 ring-border ring-inset"
      >
        {archived ? <IconArchive size={14} /> : <IconCheck size={14} />}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">
        <span className="font-medium text-text">
          {archived ? 'Archived' : 'Completed'} {agoWords(at, now ?? Date.now())}
        </span>
        <span className="text-text-tertiary">{archived ? ' · Out of the sidebar, everything kept' : ' · Writing here opens it again'}</span>
      </span>
      {archived ? (
        <Button icon={<IconUndo />} loading={busy} onClick={onUnarchive}>
          Unarchive
        </Button>
      ) : (
        <Button icon={<IconUndo />} loading={busy} onClick={onReopen}>
          Reopen
        </Button>
      )}
    </div>
  )
}
