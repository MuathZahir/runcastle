import { Fragment, useState, type CSSProperties, type ReactNode } from 'react'
import { IconArchive, IconArrowRight, IconGitMerge, IconList, IconSearch, IconX } from '../../icons'
import { Button, EmptyState, Page, PageHeader, SegmentedControl, Skeleton, SkeletonBar, TextField, cx } from '../../ui'
import type { FeatureListItem } from '../../lib/api'
import type { FeatureShelf } from '../../lib/routes'
import type { ThreadEntry } from '../../lib/chat-thread'
import { relTime } from '../../lib/format'
import { usePrefetchProps, usePrefetchThreadProps } from '../../lib/prefetch-feature'
import { FeatureActionsMenu, type FeatureAction } from '../FeatureActionsMenu'
import { EpicGlyph } from '../SidebarEpics'
import { backlogEpics, isParked } from '../../lib/feature-ui/epics'
import { featureStateWords, openRowMenu, SidebarBackdrop } from '../SidebarParts'
import { conversationGroup } from './ConversationsPage'

/**
 * Every feature that is not in motion, in one place (docs/features/
 * epics-hold-their-own-work, decisions 2, 5, 7): the page the sidebar's "All
 * features" row opens, where the Backlog, Shipped and Archived shelves went.
 * The All epics page's ledger: a filter in the header, the three shelves as one
 * switch with their counts, and rows grouped by when they last moved, the dates
 * hanging in a rail on a wide panel. The Backlog groups by epic instead
 * (docs/features/a-backlog-you-can-see): each parked feature under the epic it
 * came from, completed ones too, whose name opens its chat. An epic's "3 shipped" lands here narrowed
 * to that epic, shown as a chip that clears. Markup over resolved values: the
 * caller fetches and says what each row's menu holds.
 */

/** The page's three filters: the shelves it replaces. Named in the address, so the type lives with the routes. */
export type { FeatureShelf }

const SHELVES: { value: FeatureShelf; label: string; icon: ReactNode; noun: string; ofEpic: string }[] = [
  { value: 'backlog', label: 'Backlog', icon: <IconList />, noun: 'in the backlog', ofEpic: 'has no drafts parked' },
  { value: 'shipped', label: 'Shipped', icon: <IconGitMerge />, noun: 'shipped', ofEpic: 'has not shipped anything yet' },
  { value: 'archived', label: 'Archived', icon: <IconArchive />, noun: 'archived', ofEpic: 'has nothing archived' },
]

/**
 * Which shelf a feature sits on, or null while it is in motion (the sidebar's).
 * Backlog holds only parked drafts, by the same rule as an epic's parked drawer:
 * an up-next or waiting draft is in the sidebar already.
 */
export function shelfOf(f: FeatureListItem): FeatureShelf | null {
  if (f.status === 'draft') return isParked(f) ? 'backlog' : null
  if (f.status === 'shipped') return 'shipped'
  if (f.status === 'archived') return 'archived'
  return null
}

/** The filter's match in a title, marked. */
function marked(text: string, query: string): ReactNode {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-sm bg-accent-subtle text-accent-text">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

/** A row's hover controls show on hover or keyboard focus; the time under them hides on the same. */
const REVEAL = 'opacity-0 group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100'
const CONCEAL = 'group-hover/row:opacity-0 group-has-[:focus-visible]/row:opacity-0'

/**
 * An epic's name over its parked features, the whole line a door to its chat:
 * the glyph and name its sidebar card wears, how many are parked, and
 * "Completed", its colour gone, once it is. "No epic" is a name and no door.
 */
function EpicGroupHead({
  epic,
  n,
  query,
  onOpen,
}: {
  epic: ThreadEntry | null
  n: number
  query: string
  onOpen: ((chatId: string) => void) | undefined
}) {
  const prefetch = usePrefetchThreadProps()
  const line = 'flex h-10 w-full items-center gap-2.5 px-2.5 text-left text-md font-medium text-text'
  const count = <span className="shrink-0 text-xs font-normal text-text-tertiary tabular-nums">{n}</span>
  if (!epic)
    return (
      <h2 className={cx('m-0', line)}>
        <EpicGlyph quiet small />
        No epic
        {count}
      </h2>
    )
  const closed = epic.closedAt !== undefined
  return (
    <h2 className="m-0">
      <button
        type="button"
        title={`Open ${epic.title}`}
        onClick={() => onOpen?.(epic.id)}
        {...prefetch(epic.id)}
        className={cx(line, 'group/epic cursor-pointer rounded-md transition-colors duration-(--dur-1) ease-app hover:bg-fill')}
      >
        <span className={cx('inline-flex', closed && 'opacity-55 grayscale')}>
          <EpicGlyph small color={epic.color} icon={epic.icon} />
        </span>
        <span className="min-w-0 truncate">{marked(epic.title, query)}</span>
        {count}
        {closed && <span className="shrink-0 text-xs font-normal text-text-tertiary">Completed</span>}
        <span className="flex-1" />
        <IconArrowRight
          size={14}
          className="shrink-0 text-icon opacity-0 transition-opacity duration-(--dur-1) group-hover/epic:opacity-100 group-focus-visible/epic:opacity-100 pointer-coarse:opacity-100"
        />
      </button>
    </h2>
  )
}

/**
 * One feature on one line: its epic's glyph, its title, its epic's name (left
 * out while the page is narrowed to that epic), what a draft says about
 * starting, and when it last moved, where "…" shows on hover. `under` its epic's
 * own heading it says neither glyph nor name: its title lines up with the epic's.
 */
function FeatureLedgerRow({
  f,
  epic,
  showEpic,
  under = false,
  now,
  query,
  onOpen,
  actions,
}: {
  f: FeatureListItem
  epic: ThreadEntry | null
  showEpic: boolean
  under?: boolean
  now: number
  query: string
  onOpen: (featureId: string) => void
  actions: FeatureAction[]
}) {
  const prefetch = usePrefetchProps()
  // On the Backlog filter "In the backlog" says nothing; only what a draft waits on or could do is news.
  const said = f.status === 'draft' ? featureStateWords(f) : null
  const words = said && said !== 'In the backlog' ? said : null
  return (
    <div
      className={cx(
        'group/row relative flex h-10 w-full items-center gap-2.5 rounded-md pr-2.5 transition-colors duration-(--dur-1) ease-app hover:bg-fill',
        under ? 'pl-9' : 'pl-2.5',
      )}
      onContextMenu={actions.length > 0 ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={epic ? `${f.title} — ${epic.title}` : f.title}
        aria-label={f.title}
        onClick={() => onOpen(f.id)}
        {...prefetch(f.id)}
        className="absolute inset-0 cursor-pointer rounded-[inherit]"
      />
      {!under && (
        <span className="pointer-events-none inline-flex">
          <EpicGlyph quiet={!epic} small color={epic?.color} icon={epic?.icon} />
        </span>
      )}
      <span className="pointer-events-none min-w-0 truncate text-md text-text-secondary transition-colors duration-(--dur-1) group-hover/row:text-text">
        {marked(f.title, query)}
      </span>
      {/* What a draft waits on reads right after its title, giving way before the title does; the epic names keep one column. */}
      {words && (
        <span title={words} className="pointer-events-none max-w-64 min-w-0 shrink-[4] truncate text-xs text-text-tertiary @max-[480px]:hidden">
          {words}
        </span>
      )}
      <span aria-hidden className="min-w-0 flex-1" />
      {showEpic && (
        <span className="pointer-events-none max-w-48 min-w-0 shrink truncate text-xs text-text-tertiary @max-[560px]:hidden">
          {epic ? marked(epic.title, query) : 'No epic'}
        </span>
      )}
      <span className="pointer-events-none relative flex w-8 shrink-0 justify-end">
        <span className={cx('text-xs text-text-tertiary tabular-nums transition-opacity duration-(--dur-1)', actions.length > 0 && CONCEAL)}>
          {relTime(f.lastActivityAt, now)}
        </span>
      </span>
      {actions.length > 0 && (
        <span data-row-actions="" className={cx('absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center transition-opacity duration-(--dur-1)', REVEAL)}>
          <FeatureActionsMenu actions={actions} />
        </span>
      )}
    </div>
  )
}

/** The chip a narrowed page wears: the epic's glyph and name, and × to see every epic again. */
function EpicChip({ epic, onClear }: { epic: ThreadEntry; onClear: () => void }) {
  return (
    // The switch's frame and height (a 32px segment in a 1px border and 2px inset), so the two read as one row of controls.
    <span className="inline-flex h-[calc(var(--control-h)+6px)] max-w-64 items-center gap-2 rounded-md border border-border bg-fill pr-1 pl-2.5 text-sm font-medium text-text">
      <EpicGlyph small color={epic.color} icon={epic.icon} />
      <span className="min-w-0 truncate">{epic.title}</span>
      <button
        type="button"
        aria-label={`Show every epic, not only ${epic.title}`}
        onClick={onClear}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-sm text-icon transition-colors duration-(--dur-1) hover:bg-fill hover:text-text"
      >
        <IconX size={14} />
      </button>
    </span>
  )
}

export interface AllFeaturesPageProps {
  /** The project's features; those in motion are left out here. */
  features: readonly FeatureListItem[]
  /** The project's chats: each feature's epic is the one it came from. */
  chats: readonly ThreadEntry[]
  /** Still fetching for the first time — distinct from "there are none". */
  pending?: boolean
  shelf: FeatureShelf
  onShelf: (shelf: FeatureShelf) => void
  /** The epic the page is narrowed to (an epic's "3 shipped"), or null for every epic. */
  epicId: string | null
  onEpic: (epicId: string | null) => void
  onOpen: (featureId: string) => void
  /** An epic's name in the Backlog: opens its chat. */
  onOpenEpic?: (chatId: string) => void
  actionsFor?: (f: FeatureListItem) => FeatureAction[]
  now?: number
}

export function AllFeaturesPage({
  features,
  chats,
  pending = false,
  shelf,
  onShelf,
  epicId,
  onEpic,
  onOpen,
  onOpenEpic,
  actionsFor,
  now: nowProp,
}: AllFeaturesPageProps) {
  const [query, setQuery] = useState('')
  const now = nowProp ?? Date.now()
  const q = query.trim().toLowerCase()
  const epics = new Map(chats.filter((t) => t.role === 'project').map((t) => [t.id, t]))
  const epic = epicId ? (epics.get(epicId) ?? null) : null
  const filedUnder = backlogEpics(chats, features)
  // A parked feature may only remember its epic; a shipped or archived one is listed by the epic it belongs to.
  const epicOf = (f: FeatureListItem) => (f.status === 'draft' ? filedUnder(f) : f.chatId ? (epics.get(f.chatId) ?? null) : null)

  // The switch's counts follow the epic chip, not the filter text.
  const inScope = features.filter((f) => shelfOf(f) !== null && (!epicId || epicOf(f)?.id === epicId))
  const count = (s: FeatureShelf) => inScope.filter((f) => shelfOf(f) === s).length
  const rows = inScope
    .filter((f) => shelfOf(f) === shelf)
    .filter((f) => !q || f.title.toLowerCase().includes(q) || !!epicOf(f)?.title.toLowerCase().includes(q))
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)

  type Group = ReturnType<typeof conversationGroup>
  const by = new Map<Group, FeatureListItem[]>()
  for (const f of rows) {
    const g = conversationGroup({ state: 'idle', updatedAt: f.lastActivityAt }, now)
    by.set(g, [...(by.get(g) ?? []), f])
  }
  const groups = [...by.entries()].map(([group, items]) => ({ group, items }))
  // The Backlog of every epic: rows come newest moved first, so the epics do too; those of no epic last.
  const byEpic = new Map<string | null, FeatureListItem[]>()
  if (shelf === 'backlog' && !epicId) {
    for (const f of rows) {
      const id = epicOf(f)?.id ?? null
      byEpic.set(id, [...(byEpic.get(id) ?? []), f])
    }
  }
  const epicGroups = [...byEpic.entries()]
    .sort(([a], [b]) => Number(a === null) - Number(b === null))
    .map(([id, items]) => ({ epic: id ? (epics.get(id) ?? null) : null, items }))
  const here = SHELVES.find((s) => s.value === shelf)!

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <Page routeKey="all-features" className="relative isolate">
        <SidebarBackdrop />
        <PageHeader
          title="All features"
          actions={
            <TextField
              icon={<IconSearch />}
              placeholder="Filter"
              aria-label="Filter features"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('')
              }}
              className="w-50"
            />
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Show"
              value={shelf}
              onChange={onShelf}
              className="w-auto"
              items={SHELVES.map((s) => ({
                value: s.value,
                label: (
                  <span className="inline-flex items-center gap-1.5 px-1">
                    {s.label}
                    <span className="text-text-tertiary tabular-nums">{pending ? '' : count(s.value)}</span>
                  </span>
                ),
              }))}
            />
            {epic && <EpicChip epic={epic} onClear={() => onEpic(null)} />}
          </div>
        </PageHeader>
        {pending ? (
          <Skeleton label="Loading features" className="mt-8">
            <div className="flex flex-col gap-4 px-2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <SkeletonBar key={i} className="h-4 w-3/4 rounded-sm" />
              ))}
            </div>
          </Skeleton>
        ) : count(shelf) === 0 ? (
          <EmptyState
            icon={here.icon}
            title={`Nothing ${here.noun}`}
            hint={epic ? `${epic.title} ${here.ofEpic}.` : shelf === 'backlog' ? 'Ideas you park land here.' : undefined}
            action={
              epic ? (
                <Button size="sm" onClick={() => onEpic(null)}>
                  Show every epic
                </Button>
              ) : undefined
            }
            className="mt-12"
          />
        ) : groups.length === 0 ? (
          <EmptyState compact icon={<IconSearch />} title="No feature matches" hint={`Nothing titled “${query.trim()}”.`} className="mt-8" />
        ) : epicGroups.length > 0 ? (
          <div className="mt-8 flex flex-col gap-7">
            {epicGroups.map(({ epic: of, items }, i) => (
              <section
                key={of?.id ?? 'none'}
                aria-label={of?.title ?? 'No epic'}
                style={{ '--i': Math.min(i, 6) } as CSSProperties}
                className="flex min-w-0 animate-rise-in flex-col [animation-delay:calc(var(--i)*40ms)]"
              >
                <EpicGroupHead epic={of} n={items.length} query={q} onOpen={onOpenEpic} />
                {items.map((f, r) => (
                  <Fragment key={f.id}>
                    {r > 0 && <span aria-hidden className="mr-2.5 ml-9 h-px bg-border" />}
                    <FeatureLedgerRow f={f} epic={of} showEpic={false} under now={now} query={q} onOpen={onOpen} actions={actionsFor?.(f) ?? []} />
                  </Fragment>
                ))}
              </section>
            ))}
          </div>
        ) : (
          <div className="mt-8 flex flex-col gap-7">
            {groups.map(({ group, items }, i) => (
              <section
                key={group}
                aria-label={group}
                style={{ '--i': i } as CSSProperties}
                className={cx(
                  'grid animate-rise-in grid-cols-1 gap-1 [animation-delay:calc(var(--i)*40ms)] @min-[1000px]:-ml-30 @min-[1000px]:grid-cols-[120px_minmax(0,1fr)] @min-[1000px]:gap-0',
                  i > 0 && 'border-t border-border pt-2',
                )}
              >
                <h2 className="m-0 self-start px-2.5 text-xs font-medium text-text-tertiary @min-[1000px]:sticky @min-[1000px]:top-4 @min-[1000px]:px-0 @min-[1000px]:leading-10">
                  {group}
                </h2>
                <div className="flex min-w-0 flex-col">
                  {items.map((f, r) => (
                    <Fragment key={f.id}>
                      {r > 0 && <span aria-hidden className="mr-2.5 ml-9 h-px bg-border" />}
                      <FeatureLedgerRow
                        f={f}
                        epic={epicOf(f)}
                        showEpic={!epicId}
                        now={now}
                        query={q}
                        onOpen={onOpen}
                        actions={actionsFor?.(f) ?? []}
                      />
                    </Fragment>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </Page>
    </div>
  )
}
