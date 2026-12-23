import { HelpMenu } from './HelpMenu'
import { createContext, Fragment, useContext, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { usageLimitWords } from '@runcastle/core'
import { Button, cx, Dialog, DialogFooter, DialogHeader, IconButton, Spinner, StatusDot, Tooltip, UsageLimitMark } from '../ui'
import type { DriveState } from '../lib/workspace'
import type { StatusTone } from '../ui'
import type { FeatureListItem } from '../lib/api'
import type { ThreadEntry, ThreadState } from '../lib/chat-thread'
import { OLD_CHAT_WORDS, WORKER_STATUS_WORDS, workerGroups, workersNeedYou, workerStatusWhy } from '../lib/workers'
import type { WorkerEntry } from '../lib/workers'
import { ThreadStateMark } from './chat/thread/ThreadState'
import {
  agentDriveLine,
  agentDriver,
  limitHeldUntil,
  needsMe,
  stopAgentDriveConfirm,
  progressState,
  rowChip,
  ticketShare,
  triageOf,
  upNextProblem,
} from '../lib/feature-ui'
import { relTime } from '../lib/format'
import { standingNeed } from '../lib/feature-ui/sidebar'
import { usePrefetchProps, usePrefetchThreadProps, type PrefetchProps } from '../lib/prefetch-feature'
import type { NotifyState } from '../lib/notifications'
import {
  IconActivity,
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconClock,
  IconGitMerge,
  IconList,
  IconLock,
  IconX,
  IconBell,
  IconBellOff,
  IconChevronDown,
  IconChevronRight,
  IconCube,
  IconMessage,
  IconMoon,
  IconOrchestrator,
  IconPlay,
  IconPlus,
  IconSettings,
  IconStop,
  IconSun,
  ProgressIcon,
} from '../icons'
import { FeatureActionsMenu, type FeatureAction } from './FeatureActionsMenu'

/**
 * The project sidebar's pieces, as markup over resolved values (DESIGN.md
 * §Frame, sidebar notes). The `Sidebar` owns the queries and composes them:
 *
 * - the {@link OrchestratorCard} under the head, over a {@link SidebarBackdrop};
 * - what needs you, unheaded: the {@link SidebarFeatureRow}s waiting on you,
 *   then the stopped ones;
 * - the {@link WorkingShelf}, open, its rows in the bay;
 * - the folded {@link Shelf}s: Backlog, Shipped, Archived;
 * - the foot: {@link DriveCard}s, then the {@link SidebarStatusLine}.
 *
 * One material throughout: a card is `rounded-lg` (10px) on a fill a shade off
 * the canvas with a hairline edge, and rows inside one take `rounded-md` (6px)
 * so the corners nest. The Orchestrator is the one card the accent fills.
 */

/** A shade off the canvas: the hover fill, the same as every row's in the app. */
const HOVER = 'hover:bg-fill'
/** The card (theme.css `card`): the selected row, the Working bay, a live drive. */
export const SIDEBAR_CARD = 'card rounded-lg'

/**
 * The sidebar's head (epics-that-look-alive decision 7): the project's name,
 * large, and its controls. On the desktop the controls sit together in one
 * quiet card; on a phone the head is a little taller and the name a size up.
 */
export function SidebarHead({ name, phone = false, children }: { name: string | undefined; phone?: boolean; children: ReactNode }) {
  return (
    <div className={cx('flex shrink-0 items-center gap-2', phone ? 'h-11 px-1' : 'h-10')}>
      <div className="flex min-w-0 flex-1">
        <span className={cx('truncate px-2 font-semibold tracking-tight text-text', phone ? 'text-xl' : 'text-lg')} title={name}>
          {name}
        </span>
      </div>
      {phone ? children : <div className="card flex shrink-0 items-center gap-px rounded-lg p-0.5">{children}</div>}
    </div>
  )
}

/** The glyph a row wears: the feature's landed share of tickets (decision 9). */
export function FeatureProgressIcon({ f, size, label }: { f: FeatureListItem; size?: number; label?: string }) {
  return <ProgressIcon state={progressState(f)} progress={ticketShare(f)} size={size} label={label} />
}

/**
 * A row's second line, in the status line's own words (needs-you-is-the-agent-
 * s-call decision 15): "Needs you · <the agent's line>", "Working", "Waiting
 * for the usage limit · resumes 14:05", "Idle",
 * "Merged", or its shelf. An up-next draft says what it starts after, or the
 * problem that keeps it from starting (decision 16).
 */
export function featureStateWords(f: FeatureListItem, now: number = Date.now()): string {
  const need = needsMe(f)
  if (need) return `Needs you · ${need.why}`
  if (f.status === 'draft') return rowChip(f).text
  if (f.status === 'shipped') return 'Merged'
  if (f.status === 'archived') return 'Archived'
  if (triageOf(f) === 'working') return 'Working'
  const held = limitHeldUntil(f)
  return held !== null ? usageLimitWords(held, 'long', now) : 'Idle'
}

/** The one trailing dot: amber when it needs you; none otherwise. */
function rowDot(f: FeatureListItem): StatusTone | undefined {
  return triageOf(f) === 'needsYou' ? 'warning' : undefined
}

/**
 * Open a row's "…" menu from a right-click: a Radix dropdown opens on the
 * pointer-down, so that is what its (hover-revealed) trigger is sent.
 */
export function openRowMenu(e: ReactMouseEvent<HTMLDivElement>): void {
  const trigger = e.currentTarget.querySelector<HTMLElement>('[aria-haspopup="menu"]')
  if (!trigger) return
  e.preventDefault()
  trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }))
}

/**
 * A row's hover controls ("+", "…") show on hover or keyboard focus, and the
 * marks they cover hide on exactly the same: a mouse click leaves focus in the
 * row but is neither, so the two never show at once.
 */
const REVEAL_NAV = 'opacity-0 group-hover/nav:opacity-100 group-has-[:focus-visible]/nav:opacity-100'
const CONCEAL_NAV = 'group-hover/nav:opacity-0 group-has-[:focus-visible]/nav:opacity-0'

/** The chevron that folds and unfolds the open row's chats (threads-in-the-sidebar decision 10). */
function FoldToggle({ folded, onToggle, what }: { folded: boolean; onToggle: () => void; what: string }) {
  return (
    <span data-fold-toggle="" className="inline-flex">
      <IconButton
        size="sm"
        label={folded ? `Show ${what}` : `Hide ${what}`}
        icon={<IconChevronRight className={cx('transition-transform duration-(--dur-2) ease-app', !folded && 'rotate-90')} />}
        onClick={onToggle}
      />
    </span>
  )
}

/**
 * The two-line row every sidebar row is drawn on: a 14px title with an
 * optional trailing dot, then a 12px line of glyph, words and an aside. The
 * menu is a hover "…" or a right-click. Selected, it becomes a card; `nested`
 * (inside a card) takes the smaller radius. A `toggle` (the open feature's
 * fold chevron) stays at the title line's end, the hover controls beside it.
 */
function TwoLineRow({
  title,
  tooltip,
  glyph,
  words,
  wordsClassName,
  aside,
  dot,
  quiet = false,
  active = false,
  flat = false,
  nested = false,
  onClick,
  prefetch,
  actions,
  toggle,
}: {
  title: string
  tooltip?: string
  glyph: ReactNode
  words: string
  wordsClassName?: string
  aside?: ReactNode
  dot?: StatusTone
  quiet?: boolean
  active?: boolean
  /** Active inside a card that already marks it (the open feature with its threads): no fill of its own. */
  flat?: boolean
  nested?: boolean
  onClick?: () => void
  /** What loads the row's page or chat ahead of the click. */
  prefetch?: Partial<PrefetchProps>
  actions?: ReactNode
  toggle?: ReactNode
}) {
  return (
    <div
      className={cx(
        'group/nav relative shrink-0 transition-colors duration-(--dur-1) ease-app',
        nested ? 'rounded-md' : 'rounded-lg',
        active && !flat ? SIDEBAR_CARD : HOVER,
      )}
      onContextMenu={actions ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={tooltip ?? title}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        {...prefetch}
        className={cx('flex w-full cursor-pointer flex-col gap-0.5 rounded-[inherit] px-2.5 py-2 text-left')}
      >
        <span className={cx('flex min-w-0 items-center gap-2', toggle !== undefined && 'pr-6')}>
          <span
            className={cx(
              'min-w-0 flex-1 truncate text-md',
              active ? 'font-medium text-text' : quiet ? 'text-text-secondary' : 'text-text',
            )}
          >
            {title}
          </span>
          {dot && (
            <span className={cx('transition-opacity duration-(--dur-1)', CONCEAL_NAV)}>
              <StatusDot tone={dot} />
            </span>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
          {glyph}
          <span className={cx('min-w-0 flex-1 truncate', wordsClassName)}>{words}</span>
          {aside !== undefined && <span className="shrink-0 tabular-nums">{aside}</span>}
        </span>
      </button>
      {actions && (
        <span
          data-row-actions=""
          className={cx(
            'absolute top-1.5 flex items-center transition-opacity duration-(--dur-1)',
            toggle !== undefined ? 'right-7' : 'right-1',
            REVEAL_NAV,
          )}
        >
          {actions}
        </span>
      )}
      {toggle !== undefined && <span className="absolute top-1.5 right-1">{toggle}</span>}
    </div>
  )
}

/** New thread: the "+" on the open feature's row ("New worker") and on the open Orchestrator card ("New chat"). */
function NewThreadButton({ onClick, label = 'New chat' }: { onClick: () => void; label?: string }) {
  return (
    <span data-new-thread="" className="inline-flex">
      <IconButton size="sm" label={label} icon={<IconPlus />} onClick={onClick} />
    </span>
  )
}

/**
 * A feature's workers, nested under its row (workers-nest-under-their-feature
 * decisions 1–4, 7): the rows to draw and what a click and a "…" do.
 */
export interface FeatureWorkers {
  /** Its workers as `WorkerEntry`s, in any order: the row sorts them with `workerGroups`. */
  entries: readonly WorkerEntry[]
  /** The open feature: its finished workers and old chats fold into "N done". Elsewhere they are not drawn. */
  withDone?: boolean
  /** The worker whose chat is in front, if any. */
  current: string | null
  onOpen: (id: string) => void
  actionsFor: (w: WorkerEntry) => FeatureAction[]
}

/** Where each feature's fold is kept (decision 9): folded is remembered on this browser, unfolded is the default. */
const WORKERS_FOLDED_KEY = (featureId: string) => `runcastle.sidebar.workersFolded:${featureId}`

function readWorkersFolded(featureId: string): boolean {
  try {
    return localStorage.getItem(WORKERS_FOLDED_KEY(featureId)) === '1'
  } catch {
    return false
  }
}

/** A feature's fold, kept per feature on this browser. */
function useWorkersFolded(featureId: string): [boolean, () => void] {
  const [folded, setFolded] = useState(() => readWorkersFolded(featureId))
  const toggle = () => {
    const next = !folded
    setFolded(next)
    try {
      if (next) localStorage.setItem(WORKERS_FOLDED_KEY(featureId), '1')
      else localStorage.removeItem(WORKERS_FOLDED_KEY(featureId))
    } catch {
      // localStorage unavailable (private mode): the fold still holds in-session.
    }
  }
  return [folded, toggle]
}

/**
 * One feature: its title, then its progress glyph, where it is in words and how
 * long ago it last moved. Working rows' words shimmer. Its live workers sit
 * under it, indented to its words' column; under the open feature, "N done"
 * folds the finished ones. A chevron folds them all away.
 */
export function SidebarFeatureRow({
  f,
  active,
  onSelect,
  actions,
  nested = false,
  onNewThread,
  threads,
  folded: threadsFolded = false,
  onToggleThreads,
  workers,
  workersFolded,
  words: wordsProp,
}: {
  f: FeatureListItem
  active: boolean
  onSelect: (id: string) => void
  actions: FeatureAction[]
  nested?: boolean
  /** "+" on hover: New worker, on a feature in progress (decision 5). */
  onNewThread?: () => void
  /**
   * The open feature's {@link SidebarThreadList}, once it has more than its
   * main chat: unfolded, the row and its threads share one card (the design
   * pages' threads-in-the-sidebar frames).
   */
  threads?: ReactNode
  /** The human folded the open feature's threads away. */
  folded?: boolean
  /** With `threads`: the chevron that folds and unfolds them. */
  onToggleThreads?: () => void
  /** Its workers, nested under it. */
  workers?: FeatureWorkers
  /** The fold, held by the caller; kept per feature on this browser when absent. */
  workersFolded?: boolean
  /**
   * The second line's words in place of the feature's own: a row under its
   * epic, a shelf row naming its epic. As a function it is given the feature
   * as the row shows it: without a need its unfolded worker row already shows
   * (workers-nest-under-their-feature decision 12).
   */
  words?: string | ((f: FeatureListItem) => string)
}) {
  const [storedFold, toggleFold] = useWorkersFolded(f.id)
  const groups = workers ? workerGroups(workers.entries) : null
  const live = groups ? [...groups.needsYou, ...groups.working] : []
  const done = groups && workers?.withDone ? groups.done : []
  const hasWorkers = live.length + done.length > 0
  const workersAreFolded = workersFolded ?? storedFold
  const folded = hasWorkers ? workersAreFolded : threadsFolded
  const prefetch = usePrefetchProps()
  const nestedRows =
    hasWorkers && workers ? (
      <NestedWorkers live={live} done={done} workers={workers} feature={f.title} />
    ) : (
      threads
    )
  const shown = folded ? undefined : nestedRows
  // The open feature and what sits under it share one card, as its threads did; any other row's workers hang free.
  const carded = shown !== undefined && active
  // A worker's need shows once (decision 12): unfolded, it sits on the worker's own row, so this row drops it
  // and says the lead's own state. Folded, it rolls up here (decision 9).
  const needShownBelow = hasWorkers && !workersAreFolded && live.some((w) => w.id === f.need?.threadId)
  const own: FeatureListItem = needShownBelow ? { ...f, need: null } : f
  const lane = triageOf(own)
  const nm = needsMe(own)
  const words = typeof wordsProp === 'function' ? wordsProp(own) : (wordsProp ?? featureStateWords(own))
  const menu = actions.length > 0 ? <FeatureActionsMenu actions={actions} /> : undefined
  // Folded, a worker that asks still lights the row (decision 9).
  const workerNeed = hasWorkers && workersAreFolded && workersNeedYou(live)
  const row = (
    <TwoLineRow
      title={f.title}
      tooltip={
        nm
          ? `${f.title} — Needs you · ${nm.why}`
          : f.status === 'draft'
            ? `${f.title} — ${rowChip(f).title}`
            : f.title
      }
      glyph={<FeatureProgressIcon f={f} size={12} />}
      words={words}
      wordsClassName={cx(
        lane === 'working' && 'text-shimmer',
        nm && 'text-text-secondary',
        upNextProblem(f) && 'text-danger-text',
      )}
      aside={relTime(f.lastActivityAt)}
      dot={rowDot(own) ?? (workerNeed ? 'warning' : undefined)}
      quiet={f.status === 'draft' || f.status === 'shipped' || f.status === 'archived'}
      active={active}
      flat={carded}
      nested={nested || carded}
      onClick={() => onSelect(f.id)}
      prefetch={prefetch(f.id)}
      actions={
        onNewThread || menu ? (
          <>
            {onNewThread && <NewThreadButton onClick={onNewThread} label="New worker" />}
            {menu}
          </>
        ) : undefined
      }
      toggle={
        hasWorkers ? (
          <FoldToggle folded={workersAreFolded} onToggle={toggleFold} what="workers" />
        ) : threads !== undefined && onToggleThreads ? (
          <FoldToggle folded={threadsFolded} onToggle={onToggleThreads} what="chats" />
        ) : undefined
      }
    />
  )
  if (shown === undefined) return row
  return (
    <div
      data-feature-group={f.id}
      {...(carded ? { 'data-open-feature': '' } : {})}
      className={cx('flex shrink-0 flex-col', carded && cx(SIDEBAR_CARD, nested && 'rounded-md', 'p-1'))}
    >
      {row}
      {shown}
    </div>
  )
}

/**
 * The column a feature's worker rows hang in: a worker row's left edge sits so
 * its title lines up with the feature's words, past the feature's 12px glyph
 * and its gap (TwoLineRow: `pl-2.5`, a 12px glyph, `gap-1.5`).
 */
const NEST_INDENT = 'ml-[18px]'
/** The guide line: a hairline down the feature's glyph's centre, from under the row to its last worker. */
const NEST_GUIDE = 'pointer-events-none absolute top-0 bottom-2 left-[15.5px] w-px bg-border'

/**
 * A feature's workers under its row (workers-nest-under-their-feature
 * decisions 2–4, 6, 7): the live ones as worker rows, needs you and failed
 * first, then working, idle and queued; under the open feature, "N done"
 * folds the finished ones and the old side and drive chats. Each row is
 * {@link SidebarWorkerItem} at the nested radius, so hover and the chat in
 * front read as they do one level up. Enters as a shelf opens: rising in.
 */
function NestedWorkers({
  live,
  done,
  workers,
  feature,
}: {
  live: readonly WorkerEntry[]
  done: readonly WorkerEntry[]
  workers: FeatureWorkers
  feature: string
}) {
  // A finished worker whose chat is in front opens its fold.
  const [doneOpen, setDoneOpen] = useState(() => done.some((w) => w.id === workers.current))
  const row = (w: WorkerEntry) => (
    <SidebarWorkerItem
      key={w.id}
      worker={w}
      active={w.id === workers.current}
      onSelect={workers.onOpen}
      actions={workers.actionsFor(w)}
      nested
    />
  )
  return (
    <div role="group" aria-label={`${feature} · workers`} className="relative flex animate-rise-in flex-col">
      <span aria-hidden className={NEST_GUIDE} />
      <div className={cx(NEST_INDENT, 'flex flex-col gap-px')}>
        {live.map(row)}
        {done.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={doneOpen}
              onClick={() => setDoneOpen((v) => !v)}
              className="group/done flex h-7 w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-left text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text-secondary"
            >
              <IconChevronRight
                size={12}
                className={cx('shrink-0 text-icon transition-transform duration-(--dur-2) ease-app', doneOpen && 'rotate-90')}
              />
              <span className="tabular-nums">{done.length} done</span>
            </button>
            {doneOpen && <div className="flex animate-rise-in flex-col gap-px">{done.map(row)}</div>}
          </>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shelves
// ---------------------------------------------------------------------------

/** A shelf's count, in a small round well. */
export function ShelfCount({ n }: { n: number }) {
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-fill px-1.5 text-xs text-text-secondary tabular-nums">
      {n}
    </span>
  )
}

/**
 * The door to the backlog (docs/features/a-backlog-you-can-see decision 2): one
 * row with how many features are parked, pinned under the scrolling list so it
 * never leaves. Its hairline is the edge the list scrolls under. With nothing
 * parked it stays, without a number.
 */
export function SidebarBacklogRow({ count, current, onOpen }: { count: number; current: boolean; onOpen: () => void }) {
  return (
    <div className="shrink-0 border-t border-border py-1.5">
      <button
        type="button"
        aria-current={current ? 'page' : undefined}
        onClick={onOpen}
        className={cx(
          'group/head flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left transition-colors duration-(--dur-1) ease-app',
          current ? SIDEBAR_CARD : HOVER,
        )}
      >
        <span className={cx('inline-flex shrink-0 [&>svg]:size-4', current ? 'text-text' : 'text-icon')}>
          <IconList />
        </span>
        <span className={cx('min-w-0 flex-1 truncate text-md', current ? 'font-medium text-text' : 'text-text-secondary group-hover/head:text-text')}>
          Backlog
        </span>
        {count > 0 && <ShelfCount n={count} />}
      </button>
    </div>
  )
}

/** A shelf's heading row: icon, name, count and a chevron that turns as it opens. */
function ShelfHead({
  icon,
  label,
  count,
  open,
  onToggle,
  live = false,
}: {
  icon: ReactNode
  label: string
  count: number
  open: boolean
  onToggle: () => void
  live?: boolean
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cx(
        'group/head flex h-10 w-full shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left transition-colors duration-(--dur-1) ease-app',
        HOVER,
      )}
    >
      <span className={cx('inline-flex shrink-0 [&>svg]:size-4', live ? 'text-accent-text' : 'text-icon')}>{icon}</span>
      <span className={cx('text-md', live ? 'font-medium text-text' : 'text-text-secondary group-hover/head:text-text')}>
        {label}
      </span>
      <ShelfCount n={count} />
      <span className="flex-1" />
      <IconChevronRight
        size={14}
        className={cx('text-icon transition-transform duration-(--dur-2) ease-app', open && 'rotate-90')}
      />
    </button>
  )
}

/**
 * A folded shelf: Backlog, Shipped, Archived. Opened, its rows are the same
 * two-line rows as every lane; `cap` shows that many, then "Show N more".
 * Absent when empty. Folded unless `defaultOpen`; `open`/`onOpenChange` to control it.
 */
export function Shelf({
  icon,
  label,
  features,
  renderRow,
  cap,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
}: {
  icon: ReactNode
  label: string
  features: FeatureListItem[]
  renderRow: (f: FeatureListItem) => ReactNode
  cap?: number
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [openState, setOpenState] = useState(defaultOpen)
  const [all, setAll] = useState(false)
  const open = openProp ?? openState
  if (features.length === 0) return null
  const toggle = () => {
    setOpenState(!open)
    onOpenChange?.(!open)
  }
  const visible = cap !== undefined && !all ? features.slice(0, cap) : features
  const rest = features.length - visible.length
  return (
    <section aria-label={label} className="flex flex-col gap-1 py-1">
      <ShelfHead icon={icon} label={label} count={features.length} open={open} onToggle={toggle} />
      {open && (
        <div className="flex animate-rise-in flex-col gap-1 pb-1">
          {visible.map(renderRow)}
          {rest > 0 && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-left text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:text-text-secondary"
            >
              <IconChevronDown size={12} className="text-icon" />
              Show {rest} more
            </button>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Working: a shelf that starts open, its rows inside the bay — a card with one
 * accent light travelling its edge. Absent when no agent is at work.
 */
export function WorkingShelf({
  features,
  renderRow,
}: {
  features: FeatureListItem[]
  /** Draws one row; `nested` is true — the row sits inside the bay. */
  renderRow: (f: FeatureListItem, nested: true) => ReactNode
}) {
  const [open, setOpen] = useState(true)
  if (features.length === 0) return null
  return (
    <section aria-label="Working" className="flex flex-col gap-1">
      <ShelfHead
        icon={<IconActivity />}
        label="Working"
        count={features.length}
        open={open}
        onToggle={() => setOpen((v) => !v)}
        live
      />
      {open && (
        <div className={cx(SIDEBAR_CARD, 'orbit-light relative flex animate-rise-in flex-col p-1')}>
          {features.map((f, i) => (
            <Fragment key={f.id}>
              {i > 0 && <span aria-hidden className="mx-2.5 h-px bg-border" />}
              {renderRow(f, true)}
            </Fragment>
          ))}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

/**
 * The rows a thread list shows (threads-in-the-sidebar decision 3): the first
 * `cap` in the order given (the main chat, then newest started) and, past
 * them, the one in front and any working or waiting on you, in place.
 */
export function visibleThreads(
  threads: readonly ThreadEntry[],
  current: string | null,
  cap = 5,
): { shown: ThreadEntry[]; hidden: number } {
  const shown = threads.filter((t, i) => i < cap || t.id === current || t.state !== 'idle')
  return { shown, hidden: threads.length - shown.length }
}

/**
 * A thread's leading mark, in a fixed column so the titles after it line up:
 * a spinner while it works, the amber dot while it waits on you, a still
 * pause while the usage limit holds it, the chat glyph at rest.
 */
export function ThreadGlyph({ state, limitUntil }: { state: ThreadState; limitUntil?: number | undefined }) {
  return (
    <span className="inline-flex size-4 shrink-0 items-center justify-center text-icon">
      {state === 'idle' && limitUntil === undefined ? <IconMessage size={14} /> : <ThreadStateMark state={state} limitUntil={limitUntil} />}
    </span>
  )
}

/**
 * What an Orchestrator thread holds, at the row's end: up to three of the
 * features' own progress rings, the glyph those features wear below it, then
 * "+N" (the-sidebar-shows-only-active-threads decision 18).
 */
export function HoldMark({ features }: { features: readonly FeatureListItem[] }) {
  const n = features.length
  return (
    <span role="img" aria-label={`Holds ${n} ${n === 1 ? 'feature' : 'features'}`} className="inline-flex items-center gap-0.5">
      {features.slice(0, 3).map((f) => (
        <FeatureProgressIcon key={f.id} f={f} size={12} label="" />
      ))}
      {n > 3 && <span className="ml-0.5">+{n - 3}</span>}
    </span>
  )
}

/** The features a thread holds, named: the hover on a holding row. */
export function HoldTip({ features }: { features: readonly FeatureListItem[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 py-0.5">
      {features.map((f) => (
        <li key={f.id} className="flex min-w-0 items-center gap-1.5">
          <FeatureProgressIcon f={f} size={12} label="" />
          <span className="min-w-0 truncate">{f.title}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * One thread under its feature or the Orchestrator, on one line in three
 * columns: its {@link ThreadGlyph}, its title, and how long ago it moved. A
 * `mark` takes the age's place, and null is neither, the title running on; the
 * spot only opens on hover, for the "…". Its "…" (hover, right-click) holds Rename, Export and,
 * on an open scenario chat, its close (decision 5). A `tip` names what the mark
 * counts, on hover or focus, in place of the title's native hover.
 */
export function SidebarThreadRow({
  thread,
  active,
  onOpen,
  actions,
  mark,
  tip,
}: {
  thread: ThreadEntry
  active: boolean
  onOpen: (id: string) => void
  actions: FeatureAction[]
  mark?: ReactNode
  tip?: ReactNode
}) {
  const prefetch = usePrefetchThreadProps()
  const bare = mark === null
  // A chat that needs you says why under its title, in its agent's own line
  // (needs-you-is-the-agent-s-call decisions 3, 6); its amber mark is the one dot.
  // While its turn runs it reads working, not a stale wait (dots-go-when-you-ve-seen-them decision 4).
  const need = standingNeed(thread.need)
  const state = need ? 'waiting' : thread.state
  // A chat the usage limit holds says so the same way, quietly, with when it resumes.
  const held = state === 'idle' ? thread.limitUntil : undefined
  const about = need ? `Needs you · ${need.why}` : held !== undefined ? usageLimitWords(held) : null
  const line = (
    <>
      <ThreadGlyph state={state} limitUntil={held} />
      <span
        className={cx(
          'min-w-0 flex-1 truncate text-md',
          active ? 'font-medium text-text' : state === 'waiting' ? 'text-text' : 'text-text-secondary',
        )}
      >
        {thread.title}
      </span>
      <span
        className={cx(
          'inline-flex shrink-0 items-center text-xs text-text-tertiary tabular-nums transition-opacity duration-(--dur-1)',
          actions.length > 0 && 'group-hover/thread:opacity-0 group-has-[:focus-visible]/thread:opacity-0',
          bare && actions.length > 0 && 'group-hover/thread:w-5 group-has-[:focus-visible]/thread:w-5',
        )}
      >
        {mark === undefined ? thread.updatedAt > 0 && relTime(thread.updatedAt) : mark}
      </span>
    </>
  )
  const open = (
    <button
      type="button"
      title={tip ? undefined : about ? `${thread.title} — ${about}` : thread.title}
      aria-current={active ? 'page' : undefined}
      onClick={() => onOpen(thread.id)}
      {...prefetch(thread.id)}
      className={cx(
        'flex w-full cursor-pointer rounded-[inherit] px-2.5 text-left',
        about ? 'flex-col gap-0.5 py-1.5' : 'h-8 items-center gap-2',
      )}
    >
      {about ? (
        <>
          <span className="flex h-5 w-full min-w-0 items-center gap-2">{line}</span>
          <span className="min-w-0 truncate pl-6 text-xs text-text-tertiary">{about}</span>
        </>
      ) : (
        line
      )}
    </button>
  )
  return (
    <div
      className={cx(
        'group/thread relative shrink-0 rounded-md transition-colors duration-(--dur-1) ease-app',
        active ? 'card' : HOVER,
      )}
      onContextMenu={actions.length > 0 ? openRowMenu : undefined}
    >
      {tip ? (
        <Tooltip label={tip} side="right" align="start" leaves>
          {open}
        </Tooltip>
      ) : (
        open
      )}
      {actions.length > 0 && (
        <span className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 transition-opacity duration-(--dur-1) group-hover/thread:opacity-100 group-has-[:focus-visible]/thread:opacity-100">
          <FeatureActionsMenu actions={actions} label="Chat actions" />
        </span>
      )}
    </div>
  )
}

/**
 * A thread list's last row, in the rows' columns: "Show N more" opens the rest
 * in place; "All N conversations" goes where they live.
 */
export function ThreadListMore({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:text-text-secondary"
    >
      <span className="inline-flex size-4 shrink-0 items-center justify-center text-icon">{icon}</span>
      {label}
    </button>
  )
}

/**
 * The open feature's or the Orchestrator's threads in the order given. A
 * feature's: five and then the rest, opened in place ("Show N more"). The
 * Orchestrator's: those `keep` says are active, with no cap, and the rest are
 * the Conversations page (`more`, "All N conversations").
 */
export function SidebarThreadList({
  threads,
  current,
  onOpen,
  actionsFor,
  more,
  label = 'Chats',
  keep,
  markFor,
  tipFor,
}: {
  threads: readonly ThreadEntry[]
  /** The thread in front, or null when none is (the Conversations page). */
  current: string | null
  onOpen: (id: string) => void
  actionsFor: (t: ThreadEntry) => FeatureAction[]
  /** Where the rest live, instead of opening in place. */
  more?: () => void
  label?: string
  /** Which threads list, in place of the five; the rest only count towards `more`. */
  keep?: (t: ThreadEntry) => boolean
  /** What a row shows in place of its age; null for nothing. */
  markFor?: (t: ThreadEntry) => ReactNode
  /** The names behind that mark, on hover. */
  tipFor?: (t: ThreadEntry) => ReactNode
}) {
  const [all, setAll] = useState(false)
  const listed = keep ? threads.filter(keep) : null
  const { shown, hidden } = listed
    ? { shown: listed, hidden: threads.length - listed.length }
    : all
      ? { shown: [...threads], hidden: 0 }
      : visibleThreads(threads, current)
  return (
    <ul aria-label={label} className="m-0 flex animate-rise-in list-none flex-col gap-px p-0">
      {shown.map((t, i) => (
        <li key={t.id} className="flex flex-col gap-px">
          {/* Divided: a hairline from the title column to the edge, between thread rows. */}
          {i > 0 && <span aria-hidden className="mr-2.5 ml-[34px] h-px bg-border" />}
          <SidebarThreadRow
            thread={t}
            active={t.id === current}
            onOpen={onOpen}
            actions={actionsFor(t)}
            mark={markFor?.(t)}
            tip={tipFor?.(t)}
          />
        </li>
      ))}
      {hidden > 0 && (
        <li>
          {more ? (
            <ThreadListMore label={`All ${threads.length} chats`} icon={<IconArrowRight size={12} />} onClick={more} />
          ) : (
            <ThreadListMore label={`Show ${hidden} more`} icon={<IconChevronDown size={12} />} onClick={() => setAll(true)} />
          )}
        </li>
      )}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Workers under their feature's row (workers-nest-under-their-feature)
// ---------------------------------------------------------------------------

/**
 * A worker's 12px mark on its row's second line, where a feature row shows its
 * progress glyph: a chat bubble waiting on you or idle, a spinner working, a
 * still pause waiting for the usage limit, a clock queued, a red alert failed, an amber one stalled, an arrow handed back, the merge glyph
 * landed, a cross dropped, a lock for an old chat's read-only transcript.
 */
export function WorkerMark({ worker }: { worker: Pick<WorkerEntry, 'status' | 'old'> }) {
  if (worker.old) return <IconLock size={12} className="shrink-0 text-icon" />
  switch (worker.status) {
    case 'needs-you':
    case 'idle':
      return <IconMessage size={12} className="shrink-0 text-icon" />
    case 'usage-limit':
      return <UsageLimitMark size={12} />
    case 'working':
      return <Spinner size="sm" />
    case 'queued':
      return <IconClock size={12} className="shrink-0 text-icon" />
    case 'failed':
      return <IconAlert size={12} className="shrink-0 text-danger" />
    case 'stalled':
      return <IconAlert size={12} className="shrink-0 text-warning" />
    case 'handed-back':
      return <IconArrowLeft size={12} className="shrink-0 text-icon" />
    case 'landed':
      return <IconGitMerge size={12} className="shrink-0 text-success" />
    case 'dropped':
      return <IconX size={12} className="shrink-0 text-icon" />
  }
}

/**
 * One worker under its feature's row, drawn exactly as a feature row is one
 * level up: its label as the title (the amber dot at its end when it
 * needs you, red when it failed), then its mark, its status in words and its
 * age. "Needs you" reads in the secondary grey, as a feature's need does; only
 * the dot is amber. A failure's words are red, as a stuck feature's are. Working words shimmer, as a working feature's do; queued and done rows
 * are quiet. Its purpose is the hover, and the assignment card's.
 */
export function SidebarWorkerItem({
  worker: w,
  active,
  onSelect,
  actions,
  nested = false,
}: {
  worker: WorkerEntry
  active: boolean
  onSelect: (id: string) => void
  actions: FeatureAction[]
  nested?: boolean
}) {
  const prefetch = usePrefetchThreadProps()
  const why = workerStatusWhy(w)
  const words = w.old ? OLD_CHAT_WORDS[w.old] : why ? `${WORKER_STATUS_WORDS[w.status]} · ${why}` : WORKER_STATUS_WORDS[w.status]
  const asks = !w.old && (w.status === 'needs-you' || w.status === 'failed')
  // A stalled worker is the lead's to act on (a-worker-never-shows-working-with-nothing-running decision 5): amber words, no dot.
  const quiet = !!w.old || !(asks || w.status === 'working' || w.status === 'idle' || w.status === 'stalled')
  return (
    <TwoLineRow
      title={w.label}
      tooltip={w.purpose ? `${w.label} — ${w.purpose}` : w.label}
      glyph={<WorkerMark worker={w} />}
      words={words}
      wordsClassName={cx(
        !w.old && w.status === 'working' && 'text-shimmer',
        !w.old && w.status === 'needs-you' && 'text-text-secondary',
        !w.old && w.status === 'failed' && 'text-danger-text',
        !w.old && w.status === 'stalled' && 'text-warning-text',
      )}
      aside={w.updatedAt > 0 ? relTime(w.updatedAt) : undefined}
      {...(asks ? { dot: w.status === 'failed' ? ('danger' as const) : ('warning' as const) } : {})}
      quiet={quiet}
      active={active}
      nested={nested}
      onClick={() => onSelect(w.id)}
      prefetch={prefetch(w.id)}
      actions={actions.length > 0 ? <FeatureActionsMenu actions={actions} label="Worker actions" /> : undefined}
    />
  )
}

// ---------------------------------------------------------------------------
// The Orchestrator
// ---------------------------------------------------------------------------

/**
 * The project's own door, and the one card the accent fills: a dark accent
 * wash from its icon side, a fine accent grid fading in from the far corner of
 * its head, the hub in a small accent tile. Still at rest; on hover the hub
 * lights its nodes in turn and a sheen crosses the head (`orchestrator-beat`).
 * Open, its chats list inside the same card under a hairline, so they read as
 * the Orchestrator's and not as the features below (threads-in-the-sidebar).
 */
export function OrchestratorCard({
  status,
  state,
  active,
  onOpen,
  actions,
  title,
  onNewThread,
  threads,
  folded = false,
  onToggleThreads,
  name = 'Epics',
  tile,
}: {
  /** The card's name: "Orchestrator" unless given. */
  name?: string
  /** The mark in the accent tile; the Orchestrator's hub when absent. */
  tile?: ReactNode
  /** The second line: what it holds ("Waiting for you · 2 notes"). */
  status: string
  /** Its chats' state, marked as every thread list marks it: a spinner working, the amber dot waiting. */
  state: ThreadState
  active: boolean
  onOpen: () => void
  actions: FeatureAction[]
  title?: string
  /** While it is open: "+", a new project chat. */
  onNewThread?: () => void
  /** While it is open: its {@link SidebarThreadList}, inside the card unless `folded`. */
  threads?: ReactNode
  /** The human folded its chats away (decision 10). */
  folded?: boolean
  /** With `threads`: the chevron that folds and unfolds them, in place of the "go" chevron. */
  onToggleThreads?: () => void
}) {
  const toggles = threads !== undefined && onToggleThreads !== undefined
  const shown = folded ? undefined : threads
  return (
    <div
      className={cx(
        'relative isolate shrink-0 overflow-hidden rounded-lg ring-1 ring-inset',
        'bg-[linear-gradient(100deg,color-mix(in_oklab,var(--color-accent)_16%,var(--color-canvas)),color-mix(in_oklab,var(--color-accent)_5%,var(--color-canvas))_70%)]',
        'shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_7%,transparent)]',
        active
          ? 'ring-[color-mix(in_oklab,var(--color-accent)_55%,transparent)]'
          : 'ring-[color-mix(in_oklab,var(--color-accent)_28%,transparent)]',
      )}
    >
      <div
        className="orchestrator-beat group/nav relative isolate overflow-hidden"
        onContextMenu={actions.length > 0 ? openRowMenu : undefined}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/3 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--color-accent)_14%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--color-accent)_14%,transparent)_1px,transparent_1px)] [background-size:12px_12px] [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <span
          aria-hidden
          data-sheen
          className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-1/2 -translate-x-[120%] bg-[linear-gradient(100deg,transparent,color-mix(in_oklab,var(--color-text)_7%,transparent),transparent)]"
        />
        <button
          type="button"
          onClick={onOpen}
          title={title}
          aria-current={active ? 'page' : undefined}
          className={cx('flex w-full cursor-pointer items-center gap-3 py-2.5 pl-2.5 text-left', toggles ? 'pr-9' : 'pr-2.5')}
        >
          {tile ? <AccentTile>{tile}</AccentTile> : <OrchestratorTile />}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-md font-semibold tracking-tight text-text">{name}</span>
            <span className="truncate text-xs text-[color-mix(in_oklab,var(--color-accent-text)_70%,var(--color-text-tertiary))]">
              {status}
            </span>
          </span>
          <span className={cx('flex items-center gap-2 transition-opacity duration-(--dur-1)', CONCEAL_NAV)}>
            <ThreadStateMark state={state} />
            {!toggles && <IconChevronRight size={14} className="text-icon" />}
          </span>
        </button>
        {(actions.length > 0 || onNewThread) && (
          <span
            data-row-actions=""
            className={cx(
              'absolute top-1/2 flex -translate-y-1/2 items-center transition-opacity duration-(--dur-1)',
              toggles ? 'right-8' : 'right-1.5',
              REVEAL_NAV,
            )}
          >
            {onNewThread && <NewThreadButton onClick={onNewThread} />}
            <FeatureActionsMenu actions={actions} label={name === 'Epics' ? 'Project actions' : `${name} actions`} />
          </span>
        )}
        {toggles && onToggleThreads && (
          <span className="absolute top-1/2 right-1.5 -translate-y-1/2">
            <FoldToggle folded={folded} onToggle={onToggleThreads} what="chats" />
          </span>
        )}
      </div>
      {shown !== undefined && (
        <div className="border-t border-[color-mix(in_oklab,var(--color-accent)_22%,transparent)] p-1">{shown}</div>
      )}
    </div>
  )
}


// ---------------------------------------------------------------------------
// Foot and backdrop
// ---------------------------------------------------------------------------

/**
 * A live drive, as a card: what is driving (Test drive, Project drive), what
 * it drives in words, and Stop on hover when it can be stopped from here.
 */
/**
 * The drive slot's card for a feature drive (triage-batch decisions 5, 15). The
 * human's own drive reads "Test drive" and opens its drive page; the Review
 * worker's reads "Review worker is trying this feature", opens that worker's
 * chat on the feature's page, and its Stop asks first: it ends the review's
 * drive, not the review.
 */
export function FeatureDriveSlot({
  driving,
  featureTitle,
  onOpenDrive,
  onOpenWorker,
  onStop,
  stopping = false,
}: {
  driving: DriveState
  /** The driven feature's title, when the list has it. */
  featureTitle?: string
  /** The human's drive: back to its page. */
  onOpenDrive: (featureId: string) => void
  /** An agent's drive: its worker's chat on the feature's page. */
  onOpenWorker: (featureId: string, workerId: string) => void
  onStop: () => void
  stopping?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const prefetch = usePrefetchThreadProps()
  const driver = driving.cutOff ? null : agentDriver(driving)
  const detail = featureTitle ?? <span className="font-mono">{driving.branch}</span>
  if (!driver) {
    return (
      <DriveCard
        label={driving.cutOff ? 'Test drive (cut off by a restart)' : 'Test drive'}
        detail={detail}
        title={
          driving.cutOff
            ? `A restart cut off the drive of ${driving.branch} — stop it to return the checkout`
            : `Driving ${driving.branch} — back to the drive`
        }
        onOpen={() => onOpenDrive(driving.featureId)}
        onStop={onStop}
        stopping={stopping}
      />
    )
  }
  const workerId = driver.workerId
  const ask = stopAgentDriveConfirm(driver)
  return (
    <>
      <DriveCard
        label={agentDriveLine(driver)}
        detail={detail}
        title={workerId ? `${driver.name} is driving ${driving.branch} — open its chat` : `${driver.name} is driving ${driving.branch}`}
        onOpen={() => (workerId ? onOpenWorker(driving.featureId, workerId) : onOpenDrive(driving.featureId))}
        {...(workerId ? { prefetch: prefetch(workerId) } : {})}
        onStop={() => setConfirming(true)}
        stopLabel={driver.lead ? 'Stop the lead’s drive' : 'Stop the review’s drive'}
        stopping={stopping}
      />
      <Dialog open={confirming} onClose={() => setConfirming(false)} size="sm" label={ask.title}>
        <DialogHeader title={ask.title} description={ask.description} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Keep it driving
          </Button>
          <Button
            variant="danger"
            icon={<IconStop />}
            disabled={stopping}
            onClick={() => {
              setConfirming(false)
              onStop()
            }}
          >
            {ask.confirm}
          </Button>
        </DialogFooter>
      </Dialog>
    </>
  )
}

export function DriveCard({
  label,
  detail,
  title,
  onOpen,
  prefetch,
  onStop,
  stopLabel,
  stopping = false,
}: {
  label: string
  /** The feature's title, or the branch for a project drive. */
  detail: ReactNode
  title?: string
  onOpen?: () => void
  /** What loads the chat it opens ahead of the click. */
  prefetch?: Partial<PrefetchProps>
  onStop?: () => void
  /** The Stop button's name; "Stop the <label>" when absent. */
  stopLabel?: string
  stopping?: boolean
}) {
  return (
    <div className={cx(SIDEBAR_CARD, 'group/nav relative shrink-0')}>
      <button
        type="button"
        onClick={onOpen}
        {...prefetch}
        title={title}
        className="flex w-full cursor-pointer items-center gap-3 rounded-[inherit] px-2.5 py-2 text-left"
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--color-accent)_14%,transparent)] text-accent-text">
          <IconPlay size={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-md text-text">{label}</span>
          <span className="truncate text-xs text-text-tertiary">{detail}</span>
        </span>
        <span className={cx('transition-opacity duration-(--dur-1)', onStop && CONCEAL_NAV)}>
          <StatusDot tone="live" />
        </span>
      </button>
      {onStop && (
        <span className={cx('absolute top-1/2 right-1.5 -translate-y-1/2 transition-opacity duration-(--dur-1)', REVEAL_NAV)}>
          <IconButton size="sm" label={stopLabel ?? `Stop the ${label.toLowerCase()}`} icon={<IconStop />} disabled={stopping} onClick={onStop} />
        </span>
      )}
    </div>
  )
}

const NOTIFY_LABEL: Record<NotifyState, string> = {
  on: 'Notifications on — turn off',
  off: 'Notifications off — turn on',
  blocked: 'Notifications blocked by the browser',
}

/**
 * The foot's last line, icons only: settings, theme and notifications on the
 * left; on the right the server's health as one glyph and dot,
 * the words in their tooltip. Shared with the portfolio home's sidebar.
 */
export function SidebarStatusLine({
  healthTone,
  healthTip,
  notify,
  theme,
  onToggleTheme,
  onOpenSettings,
  onOpenGlossary,
  onOpenPhoneSetup,
}: {
  healthTone: StatusTone
  healthTip: string
  /** `null` when the browser has no Notification API to toggle. */
  notify: { state: NotifyState; title: string; onToggle: () => void } | null
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onOpenSettings?: () => void
  /** The help menu's Glossary (ready-to-publish decision 16); no menu without it. */
  onOpenGlossary?: () => void
  /** The help menu's way onto a phone (decision 9); absent on a phone. */
  onOpenPhoneSetup?: () => void
}) {
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <div className="flex h-8 items-center gap-0.5 pl-0.5">
      {onOpenSettings && <IconButton size="sm" label="Settings" icon={<IconSettings />} onClick={onOpenSettings} />}
      <IconButton
        size="sm"
        label={`Switch to ${next} theme`}
        icon={theme === 'dark' ? <IconSun /> : <IconMoon />}
        onClick={onToggleTheme}
      />
      {notify && (
        <IconButton
          size="sm"
          label={notify.state === 'blocked' ? notify.title : NOTIFY_LABEL[notify.state]}
          icon={notify.state === 'on' ? <IconBell /> : <IconBellOff />}
          active={notify.state === 'on'}
          onClick={notify.onToggle}
        />
      )}
      {onOpenGlossary && (
        <HelpMenu onOpenGlossary={onOpenGlossary} {...(onOpenPhoneSetup ? { onOpenPhoneSetup } : {})} />
      )}
      <span className="flex-1" />
      <Tooltip label={healthTip}>
        <span tabIndex={0} className="mr-2 inline-flex items-center gap-1.5 rounded-sm" data-health-tone={healthTone}>
          <IconCube size={14} className="text-icon" />
          <StatusDot tone={healthTone} />
        </span>
      </Tooltip>
    </div>
  )
}

/**
 * The halftone's mask: one dot per 8px cell, its radius shrinking from 1.1px
 * with distance from the head's top centre until it is gone. The tile is 640px
 * wide so the widest sidebar (420px) never meets its edge; the fade is sized to
 * a 320px head, so the texture looks the same at any width. Radii round to
 * 0.1px and each size is one stroked path of round-capped zero-length lines, so
 * the whole mask is a handful of paths, built once.
 */
const HALFTONE_MASK = (() => {
  const w = 640
  const h = 256
  const pitch = 8
  const rx = 320 * 1.15
  const ry = h * 1.15
  const bySize = new Map<number, string>()
  for (let y = pitch / 2; y < h; y += pitch)
    for (let x = pitch / 2; x < w; x += pitch) {
      const r = Math.round(11 * (1 - Math.hypot((x - w / 2) / rx, y / ry))) / 10
      if (r >= 0.2) bySize.set(r, `${bySize.get(r) ?? ''}M${x} ${y}h0`)
    }
  const paths = [...bySize].map(([r, d]) => `<path d='${d}' stroke-width='${(2 * r).toFixed(1)}'/>`).join('')
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' stroke='black' stroke-linecap='round'>${paths}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
})()

/** The hub in its accent tile: the Orchestrator's card, and larger, its empty chat. */
export function OrchestratorTile({ large = false }: { large?: boolean }) {
  return (
    <AccentTile large={large}>
      <IconOrchestrator size={large ? 26 : 18} />
    </AccentTile>
  )
}

/** The accent tile a first moment's mark sits in: the Orchestrator's hub, the app's own mark on first run. */
export function AccentTile({
  large = false,
  className,
  children,
}: {
  large?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center bg-[color-mix(in_oklab,var(--color-accent)_18%,transparent)] text-accent-text shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_12%,transparent)] ring-1 ring-[color-mix(in_oklab,var(--color-accent)_35%,transparent)] ring-inset',
        large ? 'size-14 rounded-lg' : 'size-9 rounded-md',
        className,
      )}
    >
      {children}
    </span>
  )
}

/** True inside a frame that already drew the {@link SidebarBackdrop} (rail + sidebar share one). */
export const SidebarBackdropDrawn = createContext(false)

/**
 * Behind the sidebar's head: a static halftone, dots shrinking away from the
 * top centre. The dots are the text colour at 6%, so they read in both themes.
 */
export function SidebarBackdrop() {
  // The desktop frame draws one halftone behind the rail and the sidebar
  // together; a sidebar inside it does not draw a second.
  if (useContext(SidebarBackdropDrawn)) return null
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-64 overflow-hidden">
      <div
        className="absolute top-0 left-1/2 h-64 w-[640px] -translate-x-1/2 bg-[color-mix(in_oklab,var(--color-text)_6%,transparent)]"
        style={{ maskImage: HALFTONE_MASK }}
      />
    </div>
  )
}
