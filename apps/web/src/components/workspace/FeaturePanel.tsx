import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import {
  panelReducer,
  type PanelAction,
  type PanelState,
  type PanelView,
} from '../../lib/feature-ui/panel'
import { StatusDot } from '../../ui/status'
import { useRailWidth, type RailWidthSpec } from '../../lib/rail-width'
import type { FeatureView } from '../../lib/routes'
import { IconButton, Tabs, cx } from '../../ui'
import {
  IconInbox,
  IconInfo,
  IconList,
  IconPanelRight,
  IconPen,
  IconPlay,
} from '../../icons'

/**
 * The feature page's one panel (design-mode decisions 4, 5): the split it
 * shares with the chat, the divider between them, and the panel's own header.
 * What the views say is `panel.ts`; which view is open is the shell's, so the
 * address bar names it.
 */

/** Every view leads with an icon (DESIGN.md principle 7). */
export const PANEL_VIEW_ICON: Record<PanelView, ReactNode> = {
  work: <IconList />,
  design: <IconPen />,
  drive: <IconPlay />,
  details: <IconInfo />,
  features: <IconList />,
  overview: <IconInbox />,
}

/**
 * The panel's share of the row, in thousandths so the rail-width machinery's
 * integer clamp holds it. A screen preference like every rail width, so one
 * key for the whole browser.
 */
export const PANEL_SHARE: RailWidthSpec = { key: 'runcastle.feature.panel', min: 0, max: 1000, default: 500 }

/** An epic page's own share (an-epic-s-page-lists-its-features decision 6): a list of titles needs about a third. */
export const EPIC_PANEL_SHARE: RailWidthSpec = { key: 'runcastle.epic.panel', min: 0, max: 1000, default: 320 }

/** The open doc, with the view it was opened in. */
interface Reading {
  doc: string
  view: PanelView
}

export interface PanelApi {
  state: PanelState
  dispatch: (action: PanelAction) => void
}

/**
 * The panel's state: the open view is `view` (the shell's), everything else
 * — the size, the design path, who opened it and the doc being read — is held
 * here, the size remembered per browser. A dispatch that changes the view hands it back
 * through `onViewChange`, `chat` for the panel closed.
 */
export function usePanel(
  view: PanelView | null,
  onViewChange: (view: FeatureView) => void,
  /** Where this page's width is kept and starts: a module constant. */
  size: RailWidthSpec = PANEL_SHARE,
): PanelApi {
  const { width, setWidth } = useRailWidth(size)
  const [rest, setRest] = useState<Pick<PanelState, 'path' | 'origin' | 'last'> & { reading?: Reading }>({})
  const { reading, ...held } = rest
  // A doc is read in the view it was opened from; once the shell shows
  // another (the address bar, history), the doc stays behind.
  const state: PanelState = {
    ...held,
    view,
    share: width / size.max,
    ...(reading && reading.view === view ? { doc: reading.doc } : {}),
  }
  // …for good: coming back to that view shows the view, not the doc.
  useEffect(() => {
    if (reading && reading.view !== view) setRest(({ reading: _left, ...kept }) => kept)
  }, [reading, view])

  // Read through a ref so `dispatch` is stable: the stream handler and the
  // mutation callbacks that call it outlive the render they were made in.
  const current = useRef({ state, onViewChange })
  current.current = { state, onViewChange }

  const dispatch = useCallback(
    (action: PanelAction) => {
      const before = current.current.state
      const { view: nextView, share, path, origin, last, doc } = panelReducer(before, action)
      setRest({
        ...(path !== undefined ? { path } : {}),
        ...(origin ? { origin } : {}),
        ...(last ? { last } : {}),
        ...(doc && nextView ? { reading: { doc, view: nextView } } : {}),
      })
      if (share !== before.share) setWidth(share * size.max)
      if (nextView !== before.view) current.current.onViewChange(nextView ?? 'chat')
    },
    [setWidth, size],
  )
  return { state, dispatch }
}

/**
 * Below ~1100px of content width the panel floats over the chat instead of
 * beside it: docked right, full height, above the chat. Every class is a whole
 * literal — Tailwind only generates what it can read in source, so a variant
 * built at runtime (`${prefix}:inset-y-0`) never reaches the CSS.
 */
const PANEL_OVERLAY =
  '@max-[1100px]:absolute @max-[1100px]:inset-y-0 @max-[1100px]:right-0 @max-[1100px]:z-20 @max-[1100px]:shadow-dialog @max-[1100px]:bg-surface-raised'
/** The same for a slim panel, which leaves the chat room enough down to 960px. */
const SLIM_OVERLAY =
  '@max-[960px]:absolute @max-[960px]:inset-y-0 @max-[960px]:right-0 @max-[960px]:z-20 @max-[960px]:shadow-dialog @max-[960px]:bg-surface-raised @max-[960px]:min-w-90'
/** The content width a slim panel needs to sit beside the chat. */
export const SLIM_PANEL_ROOM = 960

/**
 * The row the chat and the panel share. The chat is the same element whether
 * the panel is open or not, so opening one never remounts the terminal. The
 * divider drags either side down to nothing and its double-click toggles an
 * even split and the panel full.
 * Under ~1100px of content width the panel floats over the chat
 * (`shadow-dialog`) — a container query, so it answers to the content panel.
 */
export function PanelSplit({
  chat,
  panel,
  share,
  slim = false,
  onResize,
  onToggleFull,
}: {
  chat: ReactNode
  /** The open panel, or a falsy value for the chat alone. */
  panel: ReactNode
  /** The panel's share of the row, 0..1. */
  share: number
  /**
   * A panel that starts at about a third (an epic's): it sits beside the chat
   * down to 960px of content, a 1280px laptop, and floats at a readable width below.
   */
  slim?: boolean
  onResize: (share: number) => void
  onToggleFull: () => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const open = !(panel === null || panel === undefined || panel === false)
  return (
    <div ref={row} className="@container relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{chat}</div>
      {open && (
        <div
          data-panel
          style={{ width: `${share * 100}%` }}
          className={cx(
            'relative flex min-h-0 min-w-0 shrink-0 flex-col border-l border-border bg-surface',
            slim ? SLIM_OVERLAY : PANEL_OVERLAY,
          )}
        >
          <PanelDivider share={share} row={row} onResize={onResize} onToggleFull={onToggleFull} />
          {panel}
        </div>
      )}
    </div>
  )
}

/**
 * The divider, on the panel's left edge — `RailResizeHandle`'s drag (a delta
 * from the grab, mouse only, text selection suspended), measured as a share of
 * the row rather than in pixels, so either side can reach nothing.
 */
function PanelDivider({
  share,
  row,
  onResize,
  onToggleFull,
}: {
  share: number
  row: RefObject<HTMLDivElement | null>
  onResize: (share: number) => void
  onToggleFull: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const origin = useRef({ x: 0, share, width: 0 })

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const { x, share: from, width } = origin.current
      if (width > 0) onResize(from + (x - e.clientX) / width)
    }
    const onUp = () => setDragging(false)
    const previousUserSelect = document.body.style.userSelect
    document.body.style.userSelect = 'none'
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.body.style.userSelect = previousUserSelect
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
  }, [dragging, onResize])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the panel"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      title="Drag to resize · double-click: half or full"
      className={cx(
        'absolute top-0 -left-[3px] z-10 h-full w-1.5 cursor-col-resize transition-colors duration-(--dur-1) ease-app hover:bg-border-strong',
        dragging && 'bg-border-strong',
      )}
      onMouseDown={(e) => {
        e.preventDefault()
        origin.current = { x: e.clientX, share, width: row.current?.getBoundingClientRect().width ?? 0 }
        setDragging(true)
      }}
      onDoubleClick={onToggleFull}
    />
  )
}

/**
 * The open panel: its views as tabs, every one by its word, then the view
 * itself, scrolling on its own. A page with a single view has its name there
 * instead. Nothing here closes the panel: the page header's toggle, right
 * above, is the one way in and out.
 */
export function FeaturePanel({
  view,
  views,
  label,
  fresh,
  counts,
  slim = false,
  onSwitch,
  children,
}: {
  view: PanelView
  views: readonly PanelView[]
  label: (view: PanelView) => string
  /** The views holding something the human has not looked at: a plan or a design (decision 11). */
  fresh?: readonly PanelView[]
  /** How many wait in a view (the epic page's open notes), said on its tab. */
  counts?: Partial<Record<PanelView, number>>
  /** An epic page's panel, whose cards stand 12px in. */
  slim?: boolean
  onSwitch: (view: PanelView) => void
  children: ReactNode
}) {
  return (
    <section aria-label={label(view)} className="@container/panel flex min-h-0 min-w-0 flex-1 flex-col animate-fade-in">
      {/* The open tab lines up with what is under it: its box with an epic's
          cards at 12px, its word with a feature view's 24px side. */}
      <div className={cx('flex h-(--topbar-h) shrink-0 items-center overflow-hidden', slim ? 'px-3' : 'px-4')}>
        {views.length > 1 ? (
          <Tabs
            items={views.map((v) => ({
              id: v,
              label: label(v),
              ...(fresh?.includes(v) ? { count: <StatusDot tone="accent" />, tooltip: `${label(v)} · new` } : counts?.[v] ? { count: counts[v] } : {}),
            }))}
            value={view}
            onChange={onSwitch}
            size="sm"
            label="Panel views"
          />
        ) : (
          <h2 className="m-0 text-sm font-medium text-text">{label(view)}</h2>
        )}
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  )
}

/**
 * The header's one door to the panel (decision 12), last in the row: it opens
 * the panel at its last view, or closes it. Which view is on show is the
 * panel header's own switcher — the page has no button per view.
 */
export function PanelToggle({
  open,
  views,
  badge,
  dot,
  onToggle,
}: {
  open: boolean
  /** The views on offer; with none, there is no panel to open. */
  views: readonly PanelView[]
  /** A count waiting inside (the project's open notes), said here only while the panel is closed. */
  badge?: number
  /** Something inside the human has not looked at yet: the plan or a design (decision 11). */
  dot?: boolean
  onToggle: () => void
}) {
  if (views.length === 0) return null
  const button = (
    <IconButton
      label={`${open ? 'Hide the panel' : 'Show the panel'}${dot && !badge ? ' — something new to look at' : ''}`}
      icon={<IconPanelRight />}
      active={open}
      {...(badge && !open ? { badge } : {})}
      onClick={onToggle}
    />
  )
  if (!dot || badge) return button
  return (
    <span className="relative inline-flex">
      {button}
      <StatusDot tone="accent" className="pointer-events-none absolute top-1 right-1 size-2 ring-2 ring-surface animate-pop-in" />
    </span>
  )
}
