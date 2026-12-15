import { useState, type ReactNode } from 'react'
import { isReadyToTestWhy } from '@runcastle/core'
import type { FeatureListItem } from '../../lib/api'
import type { ThreadEntry } from '../../lib/chat-thread'
import { epicStyle, type EpicColor } from '../../lib/epic-look'
import { needsMe, upNextProblem } from '../../lib/feature-ui'
import {
  epicFeatureGroups,
  epicRowHover,
  epicRowNote,
  findFeatures,
  shippedSpans,
  type EpicFeatureGroups,
} from '../../lib/feature-ui/epic-features'
import { usePrefetchProps } from '../../lib/prefetch-feature'
import { pathFor } from '../../lib/routes'
import { IconCheck, IconChevronRight, IconClock, IconLock, IconSearch, IconX, PhaseIcon } from '../../icons'
import { EmptyState, IconButton, TextField, cx } from '../../ui'
import { inPlace } from '../chat/ChatLink'
import { NEED_VARS, rowDot } from '../SidebarEpicFeatures'

/** Shipped features shown at first, and how many more each "Show more" brings (decision 8). */
const SHIPPED_SHOWN = 5
const SHIPPED_STEP = 10
/** From this many features the panel has its find field. */
const FIND_FROM = 8
/** Past this many the bar's marks are too thin to tell apart: three solid lengths instead. */
const MARKS_MAX = 60

/** How each epic's shelves were left: an untouched one is undefined, and opens or not by what is in progress. */
interface Shelves {
  parked?: boolean
  shipped?: boolean
  /** How many shipped rows show. */
  shown: number
}

/** Kept while the app is open, so a find or a visit to a feature does not fold them again. */
const leftShelves = new Map<string, Shelves>()

function useShelves(epicId: string): [Shelves, (change: Partial<Shelves>) => void] {
  const [shelves, setShelves] = useState<Shelves>(() => leftShelves.get(epicId) ?? { shown: SHIPPED_SHOWN })
  const change = (part: Partial<Shelves>) => {
    const next = { ...shelves, ...part }
    leftShelves.set(epicId, next)
    setShelves(next)
  }
  return [shelves, change]
}

interface RowProps {
  projectId: string
  touch: boolean
  onOpen: (featureId: string) => void
}

/**
 * An epic page's Features panel (docs/features/an-epic-s-page-lists-its-features).
 * How far the epic is, on its own colour; then what is in motion, as a card;
 * then Parked and Shipped, folded to one line each while something is in motion.
 * Every row is a link to its feature. `touch` gives the phone's taller rows.
 */
export function EpicFeatures({
  epicId,
  color,
  projectId,
  features,
  chats,
  touch = false,
  onOpen,
  onOpenArchived,
}: {
  epicId: string
  color?: EpicColor | null
  projectId: string
  /** Every feature of the project. */
  features: readonly FeatureListItem[]
  /** The project's chats, which say where a parked follow-up came from. */
  chats: readonly ThreadEntry[]
  touch?: boolean
  onOpen: (featureId: string) => void
  onOpenArchived: () => void
}) {
  const groups = epicFeatureGroups(epicId, features, chats)
  const { inProgress, parked, shipped, archived } = groups
  const total = inProgress.length + parked.length + shipped.length
  // How far the epic is counts only what belongs to it (decision 10).
  const belonging = total - groups.followUps
  const [typed, setTyped] = useState('')
  const [shelves, changeShelves] = useShelves(epicId)
  const finding = typed.trim() !== ''
  const row: RowProps = { projectId, touch, onOpen }
  const archivedLink = archived > 0 && (
    <a
      href={pathFor({ kind: 'features', projectId, shelf: 'archived', epicId })}
      title="Open them on All features"
      onClick={inPlace(onOpenArchived)}
      className={cx(QUIET, touch ? 'h-11' : 'h-7', 'no-underline', total > 0 ? 'ml-10 self-start' : 'self-center')}
    >
      {archived} archived
    </a>
  )
  if (total === 0)
    return (
      <div className="flex flex-col items-center px-4 py-4">
        <EmptyState
          compact
          title={archived > 0 ? 'Nothing in progress, parked or shipped' : 'No features yet'}
          {...(archived > 0 ? {} : { hint: 'The ones this epic starts are listed here.' })}
        />
        {archivedLink}
      </div>
    )
  return (
    <div style={epicStyle(color)} className={cx('flex flex-col gap-3 px-3 pb-3', touch ? 'pt-3' : 'pt-0.5', NEED_VARS)}>
      {belonging > 0 && <Progress groups={groups} total={belonging} />}
      {total >= FIND_FROM && (
        <TextField
          size={touch ? 'lg' : 'md'}
          icon={<IconSearch />}
          placeholder="Find a feature"
          aria-label="Find a feature"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || typed === '') return
            e.stopPropagation()
            setTyped('')
          }}
          trailing={finding && <IconButton size="sm" label="Clear" icon={<IconX />} onClick={() => setTyped('')} />}
        />
      )}
      {finding ? (
        <Found rows={findFeatures([...inProgress, ...parked, ...shipped], typed)} {...row} />
      ) : (
        <>
          {inProgress.length > 0 && (
            <section aria-label="In progress" className="card flex flex-col rounded-lg p-1">
              {inProgress.map((f) => (
                <FeatureRow key={f.id} f={f} note={epicRowNote(f)} strong {...row} />
              ))}
            </section>
          )}
          <div className="flex flex-col gap-1">
            {parked.length > 0 && (
              <Shelf title="Parked" icon={<PhaseIcon phase="draft" label="" />} count={parked.length} open={shelves.parked ?? inProgress.length === 0} onToggle={(parked) => changeShelves({ parked })} touch={touch}>
                {parked.map((f) => (
                  <FeatureRow key={f.id} f={f} {...row} />
                ))}
              </Shelf>
            )}
            {shipped.length > 0 && (
              <Shelf title="Shipped" icon={<ShippedMark />} count={shipped.length} open={shelves.shipped ?? inProgress.length + parked.length === 0} onToggle={(shipped) => changeShelves({ shipped })} touch={touch}>
                <ShippedRows rows={shipped} shown={shelves.shown} onShow={(shown) => changeShelves({ shown })} {...row} />
              </Shelf>
            )}
            {archivedLink}
          </div>
        </>
      )}
    </div>
  )
}

const QUIET =
  'inline-flex cursor-pointer items-center rounded-md text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:text-text'

/** The wash and fine grid of the epic's own card in the sidebar, on this ground. */
const WASH =
  'bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_20%,transparent),color-mix(in_oklab,var(--epic)_6%,transparent)_75%)] ring-1 ring-[color-mix(in_oklab,var(--epic)_22%,transparent)] ring-inset'
const GRID =
  'pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/3 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--epic)_12%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--epic)_12%,transparent)_1px,transparent_1px)] [background-size:10px_10px] [mask-image:linear-gradient(to_left,black,transparent)]'

const MARK = {
  shipped: 'bg-(--epic)',
  inProgress: 'bg-[color-mix(in_oklab,var(--epic)_45%,transparent)]',
  parked: 'bg-[color-mix(in_oklab,var(--color-text)_14%,transparent)]',
} as const

/** How far the epic is: the share shipped, and one mark per feature. */
function Progress({ groups, total }: { groups: EpicFeatureGroups; total: number }) {
  const counts = [
    ['shipped', groups.shipped.length],
    ['inProgress', groups.inProgress.length],
    ['parked', groups.parked.length - groups.followUps],
  ] as const
  const done = groups.shipped.length
  return (
    <div className={cx('relative isolate flex flex-col gap-3 overflow-hidden rounded-lg px-3.5 pt-3 pb-3.5', WASH)}>
      <span aria-hidden className={GRID} />
      <p className="m-0 flex items-baseline gap-1.5 text-sm text-text-secondary tabular-nums">
        <span className="text-xl font-semibold tracking-tight text-text">{done}</span>
        {done === total ? 'shipped' : `of ${total} shipped`}
      </p>
      <span aria-hidden className={cx('flex h-3.5', total > MARKS_MAX ? 'gap-0.5' : 'gap-[3px]')}>
        {counts.flatMap(([kind, n]) =>
          total > MARKS_MAX
            ? n > 0
              ? [<span key={kind} style={{ flexGrow: n }} className={cx('min-w-1 rounded-[2px]', MARK[kind])} />]
              : []
            : Array.from({ length: n }, (_, i) => (
                <span key={`${kind}${i}`} className={cx('min-w-0 flex-1 rounded-[2px]', MARK[kind])} />
              )),
        )}
      </span>
    </div>
  )
}

/** A group folded to one line: its mark, its name and its count. */
function Shelf({
  title,
  icon,
  count,
  open,
  onToggle,
  touch,
  children,
}: {
  title: string
  icon: ReactNode
  count: number
  open: boolean
  onToggle: (open: boolean) => void
  touch: boolean
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
        className={cx(
          'group/shelf flex cursor-pointer items-center gap-2.5 rounded-lg px-3.5 text-left text-md font-medium text-text transition-colors duration-(--dur-1) ease-app hover:bg-fill',
          touch ? 'h-11' : 'h-(--row-h)',
        )}
      >
        <span className="inline-flex size-4 shrink-0 items-center justify-center">{icon}</span>
        <span className="flex-1">{title}</span>
        <span className="text-xs font-normal text-text-tertiary tabular-nums">{count}</span>
        <IconChevronRight
          size={12}
          className={cx('shrink-0 text-icon transition-transform duration-(--dur-2) ease-app', open && 'rotate-90')}
        />
      </button>
      {open && <div className="flex animate-rise-in flex-col px-1 pb-2">{children}</div>}
    </section>
  )
}

function ShippedMark() {
  return (
    <span aria-hidden className="inline-flex size-4 items-center justify-center rounded-full bg-(--epic) text-surface">
      <IconCheck size={11} />
    </span>
  )
}

/** Shipped, newest first on a rail: a few, then ten more at a time, and back. */
function ShippedRows({
  rows,
  shown,
  onShow,
  ...row
}: { rows: readonly FeatureListItem[]; shown: number; onShow: (shown: number) => void } & RowProps) {
  const left = rows.length - shown
  const button = cx(QUIET, row.touch ? 'h-11' : 'h-7')
  return (
    <div className="relative flex flex-col">
      {/* The rail the marks hang on, through the centre of each row's mark. */}
      <span aria-hidden className={cx('absolute top-2 left-[17.5px] w-px bg-border-strong', rows.length > SHIPPED_SHOWN ? (row.touch ? 'bottom-14' : 'bottom-10') : 'bottom-4')} />
      {shippedSpans(rows.slice(0, shown)).map((span) => (
        <div key={span.label} role="group" aria-label={span.label} className="flex flex-col">
          <p className="m-0 flex h-7 items-center pl-9 text-xs text-text-tertiary">{span.label}</p>
          {span.rows.map((f) => (
            <FeatureRow key={f.id} f={f} {...row} />
          ))}
        </div>
      ))}
      {rows.length > SHIPPED_SHOWN && (
        <div className="flex gap-4 pl-9">
          {left > 0 && (
            <button type="button" className={cx(button, 'font-medium text-text-secondary')} onClick={() => onShow(shown + SHIPPED_STEP)}>
              Show {Math.min(left, SHIPPED_STEP)} more
            </button>
          )}
          {shown > SHIPPED_SHOWN && (
            <button type="button" className={button} onClick={() => onShow(SHIPPED_SHOWN)}>
              Show less
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** What the find field matched, from every group, in the panel's own order. */
function Found({ rows, ...row }: { rows: readonly FeatureListItem[] } & RowProps) {
  if (rows.length === 0) return <EmptyState compact icon={<IconSearch />} title="No matches" />
  return (
    <section aria-label="Matches" className="flex flex-col px-1">
      {rows.map((f) => (
        <FeatureRow key={f.id} f={f} {...row} />
      ))}
    </section>
  )
}

/** The mark in front of a row: its state as a shape, the words on hover. */
function RowMark({ f }: { f: FeatureListItem }): ReactNode {
  if (f.status === 'shipped') return <span role="img" aria-label="Shipped" className="size-2 rounded-full bg-(--epic) ring-3 ring-surface" />
  if (f.status === 'draft' && !upNextProblem(f)) {
    if (f.upNext) return <IconClock size={14} role="img" aria-hidden={false} aria-label="Up next" className="text-icon" />
    if (f.dependsOn.some((d) => !d.satisfied)) return <IconLock size={13} role="img" aria-hidden={false} aria-label="Blocked" className="text-icon" />
  }
  return rowDot(f, false) ?? <span role="img" aria-label="Idle" className="size-2.5 rounded-full border-[1.5px] border-icon" />
}

/** Ready to test is done work, so green; a question wears the epic's colour; what cannot start is red. */
function noteTone(f: FeatureListItem): string {
  const need = needsMe(f)
  if (!need) return 'text-danger-text'
  return isReadyToTestWhy(need.why) ? 'text-success-text' : 'text-(--need-text)'
}

/** One feature: its mark and title; `note` adds a quiet line under it. */
function FeatureRow({ f, note = null, strong = false, projectId, touch, onOpen }: { f: FeatureListItem; note?: string | null; strong?: boolean } & RowProps) {
  const prefetch = usePrefetchProps()
  return (
    <div {...prefetch(f.id)}>
      <a
        href={pathFor({ kind: 'feature', projectId, featureSlug: f.slug })}
        title={epicRowHover(f)}
        onClick={inPlace(() => onOpen(f.id))}
        className={cx(
          'group/row flex min-w-0 cursor-pointer gap-2.5 rounded-md px-2.5 text-md no-underline transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text',
          note ? 'py-2' : cx('items-center', touch ? 'h-11' : 'h-8'),
          strong ? 'text-text' : 'text-text-secondary',
        )}
      >
        <span className={cx('relative inline-flex w-4 shrink-0 items-center justify-center', note && 'h-5')}>
          <RowMark f={f} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx('truncate', note && 'font-medium')}>{f.title}</span>
          {note && (
            <span className={cx('truncate text-xs', noteTone(f))}>{note}</span>
          )}
        </span>
      </a>
    </div>
  )
}
