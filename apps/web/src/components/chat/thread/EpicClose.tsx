import { Button, cx } from '../../../ui'
import { IconArchive, IconCheck, IconChevronRight, IconGitMerge, IconUndo, PhaseIcon } from '../../../icons'
import { relTimeAgo } from '../../../lib/format'
import { EpicIcon, epicStyle, type EpicColor, type EpicIconId } from '../../../lib/epic-look'
import { RuncastleMark } from './FeatureCards'
import { RAISED } from './surfaces'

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

/** The epic's colour washed from the card's top-left corner: the epic's own light over its wrap-up. */
const EPIC_GLOW =
  'bg-[radial-gradient(120%_140%_at_0%_0%,color-mix(in_oklab,var(--epic)_15%,transparent),color-mix(in_oklab,var(--epic)_4%,transparent)_45%,transparent_75%)]'

/** The sidebar epic card's fine grid, in the corner opposite the glow, fading out toward the words. */
const EPIC_GRID =
  'pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/5 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--epic)_12%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--epic)_12%,transparent)_1px,transparent_1px)] [background-size:10px_10px] [mask-image:radial-gradient(100%_100%_at_100%_0%,black,transparent_80%)]'

/** A hairline of the epic's colour along the card's top edge, brightest at the tile. */
const EPIC_EDGE =
  'pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(to_right,transparent,color-mix(in_oklab,var(--epic)_70%,transparent)_18%,color-mix(in_oklab,var(--epic)_25%,transparent)_60%,transparent)]'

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
export function completeWords(offMain: number): string {
  if (offMain <= 0) return 'Everything is on main; this closes the epic.'
  return `Merges ${offMain} ${offMain === 1 ? 'feature' : 'features'} to main, then closes the epic.`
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
  now: nowProp,
  busy = false,
  onComplete,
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
  busy?: boolean
  onComplete: () => void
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
      <section aria-label={`${epic.title} is done`} style={epicStyle(epic.color)} className={cx(RAISED, 'relative isolate flex min-w-0 flex-col overflow-hidden')}>
        <span aria-hidden className={cx('pointer-events-none absolute inset-0 -z-10', EPIC_GLOW)} />
        <span aria-hidden className={EPIC_GRID} />
        <span aria-hidden className={EPIC_EDGE} />

        <div className="flex min-w-0 items-start gap-3.5 px-5 pt-5">
          <span className="relative mt-0.5 shrink-0">
            <span
              aria-hidden
              className="inline-flex size-10 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--epic)_20%,transparent)] text-(--epic-text) shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_12%,transparent)] ring-1 ring-[color-mix(in_oklab,var(--epic)_45%,transparent)] ring-inset"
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
          <div className="mx-5 mt-4 flex min-w-0 flex-col border-t border-border-subtle pt-3">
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

        <div className="mt-5 flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-border-subtle bg-fill-card px-5 py-3">
          <p className="m-0 mr-auto min-w-0 text-xs text-text-tertiary">{completeWords(offMain)}</p>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="ghost" disabled={busy} onClick={onLater}>
              Not now
            </Button>
            <Button variant="primary" icon={<IconCheck />} loading={busy} onClick={onComplete}>
              {busy && offMain > 0 ? 'Merging…' : 'Complete epic'}
            </Button>
          </div>
        </div>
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
    <div
      role="status"
      className="card flex min-h-11 min-w-0 animate-rise-in items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-2"
    >
      <span aria-hidden className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-fill-well text-icon ring-1 ring-border-subtle ring-inset">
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
