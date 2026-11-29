import { createContext, useContext, type MouseEventHandler, type ReactNode } from 'react'
import { IconChevronRight, IconX } from '../icons'
import { IconButton } from './button'
import { cx } from './floating'
import { MetaLine } from './list'
import type { MetaItem } from './list'

/**
 * The frame pieces every surface shares (DESIGN.md §Frame, §Page anatomy), so
 * each screen lays out identically inside the content panel:
 *
 *   PageTopbar (44px: crumbs · tabs · actions)
 *   Page (scrolling, centred column 760/1040, 48/32/64 padding, rises in)
 *     PageHeader (title-lg + MetaLine + slot)
 *     PageSection … (title + content, separated by air)
 *   Aside (the one right-hand panel, slides in)
 */

/** One step of a breadcrumb. The last item is the current page. */
export interface Crumb {
  label: ReactNode
  /** Leading 14px glyph (a PhaseIcon, an Icon*). */
  icon?: ReactNode
  onClick?: MouseEventHandler<HTMLElement>
  href?: string
  /** Code-shaped (a branch): mono. */
  mono?: boolean
  /**
   * A parent that gives way too when the trail runs out of room (a feature
   * header's title): it truncates, as the current item does,
   * rather than pushing the trail past its edge. A node label truncates itself.
   */
  shrink?: boolean
  /**
   * How far a shrinking parent may give way: a `min-w-*` class, written out
   * whole so Tailwind sees it. Set it only when the label is surely wider, or
   * the item grows to it.
   */
  floor?: string
  /**
   * On a narrow bar (a {@link PageTopbar} with `actionsGiveWay`, below 640px)
   * only its glyph shows; the name stays for screen readers. For a parent
   * whose glyph alone still says where it leads (a feature's epic).
   */
  narrow?: boolean
}

/**
 * The breadcrumb in a topbar: parents in `text-tertiary` (clickable when they
 * have `onClick`/`href`), the current item in `text` medium, separated by a
 * quiet chevron. Truncates the current item first.
 *
 * `trail`: the last item trails the one before it rather than being the page
 * (the thread in front, after the feature it belongs to): the item before it
 * reads in `text` medium, the last in quiet `text-secondary`.
 */
export function Crumbs({ items, className, trail }: { items: Crumb[]; className?: string; trail?: boolean }) {
  return (
    <nav aria-label="Breadcrumb" className={cx('flex min-w-0 items-center', className)}>
      <ol className="m-0 flex min-w-0 list-none items-center gap-1 p-0 text-sm">
        {items.map((c, i) => {
          const last = i === items.length - 1
          const trailing = trail && items.length > 1
          const lead = trailing ? i === items.length - 2 : last
          const content = (
            <>
              {c.icon && <span className="inline-flex shrink-0 text-icon [&>svg]:size-3.5">{c.icon}</span>}
              {typeof c.label === 'string' ? (
                // A grid track, so the row counts the name as 0 wide at its smallest (a plain `truncate` counts it whole): only `floor` holds it open.
                <span className={cx('inline-grid min-w-0 grid-cols-[minmax(0,max-content)]', c.narrow && '@max-[640px]/topbar:sr-only')}>
                  <span className={cx('truncate', c.mono && 'font-mono text-xs')}>{c.label}</span>
                </span>
              ) : (
                <span className={cx('flex min-w-0 overflow-hidden', c.mono && 'font-mono text-xs', c.narrow && '@max-[640px]/topbar:sr-only')}>
                  {c.label}
                </span>
              )}
            </>
          )
          const itemClass = cx(
            'inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5',
            lead ? 'font-medium text-text' : trailing && last ? 'text-text-secondary' : 'text-text-tertiary',
            !last && !c.shrink && 'shrink-0',
          )
          return (
            // The last item gives way well before a shrinking parent does, so a long thread name never squeezes the title.
            <li
              key={i}
              className={cx(
                'flex min-w-0 items-center gap-1',
                last ? cx('shrink-[50]', c.shrink && c.floor) : !c.shrink ? 'shrink-0' : c.floor,
                c.narrow && '@max-[640px]/topbar:shrink-0',
              )}
            >
              {last ? (
                <span aria-current="page" className={itemClass}>
                  {content}
                </span>
              ) : c.href !== undefined ? (
                <a href={c.href} onClick={c.onClick} className={cx(itemClass, 'no-underline hover:text-text')}>
                  {content}
                </a>
              ) : c.onClick ? (
                <button type="button" onClick={c.onClick} className={cx(itemClass, 'cursor-pointer hover:text-text')}>
                  {content}
                </button>
              ) : (
                <span className={itemClass}>{content}</span>
              )}
              {!last && <IconChevronRight size={12} className="shrink-0 text-text-disabled" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

/**
 * The way back to a closed sidebar (design-mode decision 12), which the frame
 * provides while its sidebar is closed and every {@link PageTopbar} puts first.
 * Null — no button — while the sidebar is open, and outside a frame.
 */
export const SidebarDoorContext = createContext<ReactNode>(null)

/**
 * The content panel's 44px top bar (`border-b border`). Left: the
 * closed sidebar's way back, then `crumbs` (or any `leading` node), then
 * `status`, a quiet line that truncates before the crumbs do. Right: view
 * `tabs`, then `actions` (secondary buttons, then IconButtons — more, panel
 * toggle).
 *
 * `actionsGiveWay`: when the row runs out of room, the actions shrink first,
 * down to their own floor — only a button with a `ShrinkingLabel` can (the
 * Test drive's scenario name); every other button holds its width. Then the
 * status, down to a few characters; the crumbs last. The left side asks for
 * the width its content needs (`flex-auto`, and no 60% cap on the crumbs, which
 * would cut the title while the actions still had room to give), and the heavy
 * `shrink` on the actions, then on the status, hands them the shortfall first.
 * Flex weights alone would then squeeze the crumbs under their floors, so the
 * bar is a container (`topbar`) and steps down by its own width: below 640px a
 * `narrow` crumb keeps only its glyph, below 560px a `ShrinkingLabel` drops its
 * tail, below 480px a quiet button (Merge) keeps only its glyph, and below
 * 440px the status is only its dot (its words hide).
 */
export function PageTopbar({
  leading,
  crumbs,
  trail,
  status,
  tabs,
  actions,
  actionsGiveWay = false,
  className,
}: {
  leading?: ReactNode
  crumbs?: Crumb[]
  /** The last crumb trails the one before it (see {@link Crumbs}). */
  trail?: boolean
  status?: ReactNode
  tabs?: ReactNode
  actions?: ReactNode
  /** The actions shrink before the crumbs do (see above). */
  actionsGiveWay?: boolean
  className?: string
}) {
  const door = useContext(SidebarDoorContext)
  return (
    <header
      className={cx(
        'flex h-(--topbar-h) shrink-0 items-center gap-3 border-b border-border pr-3',
        actionsGiveWay && '@container/topbar',
        door ? 'pl-2' : 'pl-4',
        className,
      )}
    >
      <div className={cx('flex items-center gap-2', actionsGiveWay ? 'flex-auto' : 'min-w-0 flex-1')}>
        {door}
        {leading}
        {crumbs && (
          <Crumbs
            items={crumbs}
            trail={trail}
            className={status && !actionsGiveWay ? 'shrink-0 max-w-[60%]' : undefined}
          />
        )}
        {status && (
          actionsGiveWay ? (
            <div className="grid min-w-16 grow shrink-[1000000] grid-cols-[minmax(0,max-content)] @max-[440px]/topbar:min-w-3">
              <div className="flex min-w-0 items-center">{status}</div>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center">{status}</div>
          )
        )}
      </div>
      {tabs && <div className="flex shrink-0 items-center">{tabs}</div>}
      {actions && (
        <div className={cx('flex items-center gap-1', actionsGiveWay ? 'shrink-[1000000]' : 'shrink-0')}>{actions}</div>
      )}
    </header>
  )
}

const PAGE_WIDTH = {
  default: 'max-w-(--content-max)',
  wide: 'max-w-(--content-wide)',
} as const

/**
 * The scrolling page column inside the content panel: centred, 760px
 * (`default`, documents) or 1040px (`wide`, data-heavy views), padded 48 top /
 * 32 sides / 64 bottom. It rises in (240ms) once per `routeKey` — pass the
 * route or the object's id, never something that changes on refetch.
 * `className` lands on the inner column.
 */
export function Page({
  width = 'default',
  routeKey,
  className,
  children,
}: {
  width?: 'default' | 'wide'
  routeKey?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div key={routeKey} className={cx('mx-auto w-full px-8 pt-12 pb-16 animate-rise-in', PAGE_WIDTH[width], className)}>
        {children}
      </div>
    </div>
  )
}

/**
 * The top of a page: the `title` (22/28 semibold, once per page), a
 * `MetaLine` of 2–4 facts (`meta`: items, or any node), optional `actions` on
 * the title's line, and `children` beneath (the stepper, the next step).
 */
export function PageHeader({
  title,
  meta,
  actions,
  className,
  children,
}: {
  title: ReactNode
  meta?: Array<MetaItem | false | null | undefined> | ReactNode
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <header className={cx('flex flex-col', className)}>
      <div className="flex items-start gap-4">
        <h1 className="m-0 min-w-0 flex-1 text-xl font-semibold text-pretty text-text">{title}</h1>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {meta !== undefined && meta !== null && (
        <div className="mt-2">{Array.isArray(meta) ? <MetaLine items={meta} /> : meta}</div>
      )}
      {children && <div className="mt-5">{children}</div>}
    </header>
  )
}

/**
 * A body section: an optional `title` (16/24 semibold) with one trailing
 * `action`, then its content. Sections are separated by 40px of air — not by
 * cards or rules.
 */
export function PageSection({
  title,
  action,
  id,
  className,
  children,
}: {
  title?: ReactNode
  action?: ReactNode
  id?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section id={id} className={cx('mt-10 first:mt-0', className)}>
      {(title || action) && (
        <div className="mb-3 flex min-h-7 items-center gap-3">
          {title && <h2 className="m-0 min-w-0 flex-1 text-lg font-semibold text-text">{title}</h2>}
          {action && <div className="ml-auto flex shrink-0 items-center gap-1">{action}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/**
 * The one right-hand panel (chat, details, notes) inside the content panel:
 * a 44px header with the `title`, optional `actions` and a close button, then
 * a scrolling body. Slides in from the right. Only ever one open at a time —
 * opening another replaces it. Width `--aside-w`.
 *
 * Lay it out with {@link AsideLayout}, which puts it beside the page and floats
 * it over the page when the panel is too narrow to share.
 *
 * `label` names the region when `title` is not a plain string (a tab set, a
 * title with a status dot); a string `title` names it by itself.
 */
export function Aside({
  title,
  label,
  onClose,
  actions,
  className,
  bodyClassName,
  children,
}: {
  title: ReactNode
  label?: string
  onClose: () => void
  actions?: ReactNode
  className?: string
  bodyClassName?: string
  children: ReactNode
}) {
  return (
    <aside
      aria-label={label ?? (typeof title === 'string' ? title : undefined)}
      className={cx(
        'flex h-full w-(--aside-w) min-w-0 shrink-0 flex-col border-l border-border bg-surface @max-4xl:bg-surface-raised animate-slide-in-right',
        className,
      )}
    >
      <div className="flex h-(--topbar-h) shrink-0 items-center gap-2 border-b border-border pr-2 pl-4">
        <div className="min-w-0 flex-1 truncate text-sm font-medium text-text">{title}</div>
        {actions}
        <IconButton label="Close" size="sm" icon={<IconX />} onClick={onClose} />
      </div>
      <div className={cx('min-h-0 flex-1 overflow-y-auto', bodyClassName)}>{children}</div>
    </aside>
  )
}

/**
 * The row a page and its one {@link Aside} share.
 *
 * The page column is the same element whether an aside is open or not, so
 * opening or closing one never remounts the page: no replayed entrance, no
 * scroll reset, no Disclosure snapping shut, no terminal reconnecting. The
 * column is `min-w-0` so a wide ledger or a long branch never pushes the aside
 * off the edge.
 *
 * In a narrow panel — under 56rem, a 1024px window with the sidebar open —
 * sharing would leave the page a sliver, so the aside **floats over** the
 * page's right edge instead, as a raised layer (`shadow-dialog`). A container
 * query, so it answers to the panel's width, not the window's.
 *
 * `className` lands on the page column (a `flex-col` by default);
 * `asideClassName` on the aside's slot (e.g. `@max-4xl:top-(--topbar-h)` to
 * keep a topbar inside the page reachable while the aside floats).
 */
export function AsideLayout({
  aside,
  className,
  asideClassName,
  children,
}: {
  /** The aside, or a falsy value when none is open. */
  aside: ReactNode
  className?: string
  asideClassName?: string
  children: ReactNode
}) {
  const open = !(aside === null || aside === undefined || aside === false)
  return (
    <div className="@container relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className={cx('flex min-h-0 min-w-0 flex-1 flex-col', className)}>{children}</div>
      {open && (
        <div
          className={cx(
            'flex h-full shrink-0 @max-4xl:absolute @max-4xl:inset-y-0 @max-4xl:right-0 @max-4xl:z-20 @max-4xl:h-auto @max-4xl:shadow-dialog',
            asideClassName,
          )}
        >
          {aside}
        </div>
      )}
    </div>
  )
}
