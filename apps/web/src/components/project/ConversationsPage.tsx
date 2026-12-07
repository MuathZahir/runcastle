import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { IconArchive, IconCheck, IconMessage, IconSearch, IconUndo } from '../../icons'
import { Button, Checkbox, EmptyState, Kbd, Page, PageHeader, SegmentedControl, Skeleton, SkeletonBar, TextField, cx } from '../../ui'
import { relTimeAgo } from '../../lib/format'
import { baseWords } from '../../lib/base-branch'
import { FeatureActionsMenu, type FeatureAction } from '../FeatureActionsMenu'
import type { ThreadEntry } from '../../lib/chat-thread'
import { ThreadStateMark, threadStateWords } from '../chat/thread/ThreadState'
import { openRowMenu, SidebarBackdrop } from '../SidebarParts'
import { EpicGlyph } from '../SidebarEpics'
import { standingNeed } from '../../lib/feature-ui/sidebar'

/** The groups a conversation can fall in, in the order they list. */
type Group = 'Active' | 'Today' | 'Yesterday' | 'This week' | 'This month' | 'Earlier'
const ORDER: Group[] = ['Active', 'Today', 'Yesterday', 'This week', 'This month', 'Earlier']

/**
 * Where a conversation lists: working or waiting on you, it is Active whatever
 * its age; otherwise by the calendar day of its last activity.
 */
export function conversationGroup(t: Pick<ThreadEntry, 'state' | 'updatedAt'> & { need?: ThreadEntry['need'] }, now: number): Group {
  if (t.state !== 'idle' || t.need) return 'Active'
  const today = new Date(now)
  // Midnight, the given number of days back: calendar days, whatever the clocks did.
  const since = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days).getTime()
  if (t.updatedAt >= since(0)) return 'Today'
  if (t.updatedAt >= since(1)) return 'Yesterday'
  if (t.updatedAt >= since(7)) return 'This week'
  if (t.updatedAt >= since(30)) return 'This month'
  return 'Earlier'
}

/** Waiting on you lists before working, within Active. */
function waitingFirst(t: ThreadEntry): number {
  return t.need || t.state === 'waiting' ? 0 : t.state === 'working' ? 1 : 2
}

/** The filter's match in a title, marked. */
function marked(title: string, query: string): ReactNode {
  const at = query ? title.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return title
  return (
    <>
      {title.slice(0, at)}
      <mark className="rounded-sm bg-accent-subtle text-accent-text">{title.slice(at, at + query.length)}</mark>
      {title.slice(at + query.length)}
    </>
  )
}

/** A row's hover controls show on hover or keyboard focus; the time under them hides on the same. */
const REVEAL = 'opacity-0 group-hover/row:opacity-100 group-has-[:focus-visible]/row:opacity-100'
const CONCEAL = 'group-hover/row:opacity-0 group-has-[:focus-visible]/row:opacity-0'

/**
 * The page's three lists (an-epic-has-its-own-branch): open epics, completed
 * ones (closed, their work merged to main), and archived ones (hidden, kept).
 */
export type EpicShelf = 'open' | 'completed' | 'archived'

/** An epic as this page lists it: the wire's thread, `archivedAt` set once it is archived. */
export type ArchivableEpic = ThreadEntry & { archivedAt?: number }

/** Which list an epic is on: archived outranks completed, which an archived epic may also be. */
export function shelfOf(t: ArchivableEpic): EpicShelf {
  return t.archivedAt !== undefined ? 'archived' : t.closedAt !== undefined ? 'completed' : 'open'
}

/** When an epic left the open list, for its row's words and its group. */
function shelvedAt(t: ArchivableEpic): number | undefined {
  return t.archivedAt ?? t.closedAt
}

/**
 * One epic on one line, in the sidebar thread row's three columns. Open, its
 * state words and "…" on hover; completed or archived, dimmed, with when. While
 * the page selects, its glyph gives way to a box, and the whole row ticks it;
 * an epic that cannot be completed or archived now keeps a greyed box, the
 * reason on hover (close-and-delete-epics decisions 7, 9).
 */
function ConversationRow({
  thread,
  now,
  query,
  onOpen,
  actions,
  selecting,
  selected,
  blocked,
  onToggle,
}: {
  thread: ArchivableEpic
  now: number
  query: string
  onOpen: (threadId: string) => void
  actions: FeatureAction[]
  selecting: boolean
  selected: boolean
  /** Why it cannot be ticked right now, or null. */
  blocked: string | null
  onToggle: () => void
}) {
  // A chat its agent says needs you reads so, its line on hover (needs-you decision 6).
  const need = standingNeed(thread.need)
  const state = need ? 'waiting' : thread.state
  const shelf = shelfOf(thread)
  const closed = shelf !== 'open'
  const menu = !selecting && actions.length > 0
  const title = selecting && blocked ? `${thread.title} — ${blocked}` : need ? `${thread.title} — Needs you · ${need.why}` : thread.title
  return (
    <div
      className={cx(
        'group/row relative flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 transition-colors duration-(--dur-1) ease-app',
        selecting && blocked ? 'cursor-not-allowed' : 'hover:bg-fill',
        selected && 'bg-fill-strong hover:bg-fill-strong',
      )}
      onContextMenu={menu ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={title}
        aria-label={selecting ? `${selected ? 'Untick' : 'Tick'} ${thread.title}` : thread.title}
        disabled={selecting && !!blocked}
        onClick={() => (selecting ? onToggle() : onOpen(thread.id))}
        className="absolute inset-0 cursor-pointer rounded-[inherit] disabled:cursor-not-allowed"
      />
      {selecting ? (
        <span className="pointer-events-none inline-flex size-4 shrink-0 items-center justify-center">
          <Checkbox checked={selected} onChange={onToggle} disabled={!!blocked} aria-label={thread.title} />
        </span>
      ) : (
        // The epic's own mark, as the sidebar draws it; a completed or archived one's goes grey and quiet.
        <span className={cx('pointer-events-none inline-flex transition-[opacity,filter] duration-(--dur-1)', closed && 'opacity-55 grayscale group-hover/row:opacity-80')}>
          <EpicGlyph small color={thread.color} icon={thread.icon} />
        </span>
      )}
      <span
        className={cx(
          'pointer-events-none min-w-0 truncate text-md transition-colors duration-(--dur-1)',
          selecting && blocked
            ? 'text-text-disabled'
            : closed
              ? 'text-text-tertiary group-hover/row:text-text-secondary'
              : state === 'idle'
                ? 'text-text-secondary group-hover/row:text-text'
                : 'text-text',
        )}
      >
        {marked(thread.title, query)}
      </span>
      {/* Asking, the amber dot sits at the name's end, as on the sidebar's epic row; working, the words shimmer. */}
      {!closed && state === 'waiting' && !(selecting && blocked) && (
        <span className="pointer-events-none -ml-1 inline-flex">
          <ThreadStateMark state={state} />
        </span>
      )}
      <span aria-hidden className="flex-1" />
      {selecting && blocked && <span className="pointer-events-none shrink truncate text-xs text-text-tertiary @max-[560px]:hidden">{blocked}</span>}
      <span
        className={cx(
          'pointer-events-none shrink-0 text-xs tabular-nums transition-opacity duration-(--dur-1)',
          closed ? 'text-text-tertiary' : state === 'working' ? 'text-shimmer' : state === 'waiting' ? 'text-warning-text' : 'text-text-tertiary',
          menu && CONCEAL,
          selecting && blocked && 'hidden',
        )}
      >
        {closed
          ? `${shelf === 'archived' ? 'Archived' : 'Completed'} ${relTimeAgo(shelvedAt(thread)!, now)}`
          : threadStateWords(state, thread.updatedAt, now, thread.limitUntil)}
      </span>
      {menu && (
        <span data-row-actions="" className={cx('absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center transition-opacity duration-(--dur-1)', REVEAL)}>
          <FeatureActionsMenu actions={actions} label="Epic actions" />
        </span>
      )}
    </div>
  )
}

/** What the selection bar does with the ticked epics. Without it the page cannot select. */
export interface EpicBulkActions {
  complete: (ids: string[]) => void
  reopen: (ids: string[]) => void
  archive: (ids: string[]) => void
  unarchive: (ids: string[]) => void
}

/**
 * The bar at the page's foot while it selects (decision 3): how many are
 * ticked, ticking all that show, and what the ticked ones can become. Open
 * ones complete or archive; completed ones reopen or archive; archived ones
 * unarchive.
 */
function SelectionBar({
  count,
  tickable,
  shelf,
  onAll,
  onAct,
  onCancel,
}: {
  count: number
  /** How many of the rows showing could be ticked. */
  tickable: number
  shelf: EpicShelf
  onAll: () => void
  onAct: (act: keyof EpicBulkActions) => void
  onCancel: () => void
}) {
  const none = count === 0
  const counted = (word: string) => (none ? word : `${word} ${count}`)
  return (
    // A soft fade behind the bar, so the rows it floats over pass under it rather than collide with it.
    <div className="pointer-events-none sticky bottom-0 z-10 -mx-4 mt-6 flex justify-center bg-[linear-gradient(to_bottom,transparent,color-mix(in_oklab,var(--color-surface)_92%,transparent)_55%)] px-4 pt-8 pb-5">
      <div
        role="toolbar"
        aria-label="Selected epics"
        className="pointer-events-auto flex max-w-full min-w-0 animate-rise-in flex-wrap items-center gap-1 rounded-lg bg-surface-raised py-1.5 pr-1.5 pl-2 shadow-dialog"
      >
        <span className="flex min-w-0 items-center gap-2 pr-1" aria-live="polite">
          <span
            className={cx(
              'inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-sm font-semibold tabular-nums transition-colors duration-(--dur-1)',
              none ? 'bg-fill text-text-tertiary' : 'bg-accent-subtle text-accent-text',
            )}
          >
            {count}
          </span>
          <span className="text-sm font-medium whitespace-nowrap text-text">{none ? 'None selected' : count === 1 ? 'epic selected' : 'epics selected'}</span>
        </span>
        {count < tickable && (
          <Button size="sm" variant="ghost" onClick={onAll}>
            Select all {tickable}
          </Button>
        )}
        <span aria-hidden className="mx-1.5 h-5 w-px bg-border" />
        <Button variant="ghost" kbd="Esc" onClick={onCancel}>
          Done
        </Button>
        {shelf !== 'archived' && (
          <Button variant="ghost" icon={<IconArchive />} disabled={none} onClick={() => onAct('archive')}>
            {counted('Archive')}
          </Button>
        )}
        {shelf === 'open' ? (
          <Button variant="primary" icon={<IconCheck />} disabled={none} onClick={() => onAct('complete')}>
            {counted('Complete')}
          </Button>
        ) : shelf === 'completed' ? (
          <Button variant="primary" icon={<IconUndo />} disabled={none} onClick={() => onAct('reopen')}>
            {counted('Reopen')}
          </Button>
        ) : (
          <Button variant="primary" icon={<IconUndo />} disabled={none} onClick={() => onAct('unarchive')}>
            {counted('Unarchive')}
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Every epic this project has had: the page the sidebar's "All N epics" opens,
 * the one place past the ones it lists. A ledger: on a wide panel the dates
 * hang in a rail left of the column and stay in view as their rows scroll by,
 * so the titles keep the page's edge; on a narrow one they sit over their rows.
 * What is live sits on top in the Working bay's own material, its edge lit
 * while an agent works. A row opens its chat, and a message picks a finished
 * one back up. The same threads, names and states as the sidebar, both from
 * `thread.list`.
 *
 * Open, completed and archived epics list apart, behind one switch
 * (an-epic-has-its-own-branch); the completed and archived group by when they
 * left. Each row's "…" holds what the caller says; with `bulk`, "Select" ticks
 * several at once for what the shelf allows (close-and-delete-epics decision 3).
 */
export function ConversationsPage({
  threads,
  pending = false,
  onOpen,
  actionsFor,
  blockedFor,
  bulk,
  defaultShelf = 'open',
  defaultSelection,
  now: nowProp,
}: {
  threads: readonly ArchivableEpic[]
  /** Still fetching for the first time — distinct from "there are none". */
  pending?: boolean
  onOpen: (threadId: string) => void
  /** What each row's "…" holds; none without it. */
  actionsFor?: (t: ArchivableEpic) => FeatureAction[]
  /** Why an epic cannot be completed or archived right now (decision 7), or null. */
  blockedFor?: (t: ThreadEntry) => string | null
  bulk?: EpicBulkActions
  defaultShelf?: EpicShelf
  /** Opens the page selecting, these ticked. */
  defaultSelection?: readonly string[]
  now?: number
}) {
  const [query, setQuery] = useState('')
  const [shelf, setShelf] = useState<EpicShelf>(defaultShelf)
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(defaultSelection ? new Set(defaultSelection) : null)
  const selecting = selected !== null
  const now = nowProp ?? Date.now()
  const q = query.trim()

  const count = (of: EpicShelf) => threads.filter((t) => shelfOf(t) === of).length
  const completedCount = count('completed')
  const archivedCount = count('archived')
  const openCount = threads.length - completedCount - archivedCount
  const shelved = completedCount + archivedCount
  const onShelf = threads.filter((t) => shelfOf(t) === shelf)

  const by = new Map<Group, ArchivableEpic[]>()
  const sorted = onShelf
    .filter((t) => !q || t.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (shelf !== 'open' ? shelvedAt(b)! - shelvedAt(a)! : waitingFirst(a) - waitingFirst(b) || b.updatedAt - a.updatedAt))
  for (const t of sorted) {
    // Completed or archived, they list by when they left; nothing of theirs is Active.
    const g = shelf !== 'open' ? conversationGroup({ state: 'idle', updatedAt: shelvedAt(t)! }, now) : conversationGroup(t, now)
    by.set(g, [...(by.get(g) ?? []), t])
  }
  const groups = ORDER.flatMap((g) => (by.has(g) ? [{ group: g, rows: by.get(g)! }] : []))

  const blocked = (t: ThreadEntry) => blockedFor?.(t) ?? null
  const tickable = sorted.filter((t) => !blocked(t)).map((t) => t.id)
  const ticked = selected ? [...selected].filter((id) => sorted.some((t) => t.id === id)) : []
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s ?? [])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const pick = (next: EpicShelf) => {
    setShelf(next)
    if (selecting) setSelected(new Set())
  }
  const done = () => setSelected(null)

  // Escape leaves selecting, unless it is clearing the filter first.
  useEffect(() => {
    if (!selecting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selecting])

  const waiting = onShelf.filter((t) => t.need || t.state === 'waiting').length
  const working = onShelf.filter((t) => !t.need && t.state === 'working').length
  const live = shelf === 'open'

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <Page routeKey="conversations" className="relative isolate">
        <SidebarBackdrop />
        <PageHeader
          title="Epics"
          meta={
            pending || shelved > 0
              ? undefined
              : [
                  { text: `${threads.length} ${threads.length === 1 ? 'epic' : 'epics'}` },
                  waiting > 0 ? { tone: 'warning', text: `${waiting} ${waiting === 1 ? 'needs' : 'need'} you` } : null,
                  working > 0 ? { tone: 'live', text: `${working} working` } : null,
                ]
          }
          actions={
            <div className="flex items-center gap-1.5">
              {bulk && !selecting && threads.length > 0 && (
                <Button variant="ghost" icon={<IconCheck />} onClick={() => setSelected(new Set())}>
                  Select
                </Button>
              )}
              <TextField
                icon={<IconSearch />}
                placeholder="Filter"
                aria-label="Filter epics"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setQuery('')
                }}
                className="w-50"
              />
            </div>
          }
        >
          {!pending && shelved > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                label="Show"
                value={shelf}
                onChange={pick}
                className="w-auto"
                items={[
                  { value: 'open' as const, label: 'Open', count: openCount },
                  { value: 'completed' as const, label: 'Completed', count: completedCount },
                  { value: 'archived' as const, label: 'Archived', count: archivedCount },
                ].map((s) => ({
                  value: s.value,
                  label: (
                    <span className="inline-flex items-center gap-1.5 px-1">
                      {s.label}
                      <span className="text-text-tertiary tabular-nums">{s.count}</span>
                    </span>
                  ),
                }))}
              />
              {live && (waiting > 0 || working > 0) && (
                <span className="text-xs text-text-tertiary">
                  {waiting > 0 && <span className="text-warning-text">{waiting} {waiting === 1 ? 'needs' : 'need'} you</span>}
                  {waiting > 0 && working > 0 && ' · '}
                  {working > 0 && <span className="text-shimmer">{working} working</span>}
                </span>
              )}
            </div>
          )}
        </PageHeader>
        {pending ? (
          <Skeleton label="Loading epics" className="mt-8">
            <div className="flex flex-col gap-4 px-2.5">
              {[0, 1, 2, 3, 4].map((i) => (
                <SkeletonBar key={i} className="h-4 w-3/4 rounded-sm" />
              ))}
            </div>
          </Skeleton>
        ) : threads.length === 0 ? (
          <EmptyState icon={<IconMessage />} title="No epics yet" hint="Start one with New." className="mt-12" />
        ) : onShelf.length === 0 ? (
          <EmptyState
            icon={shelf === 'archived' ? <IconArchive /> : shelf === 'completed' ? <IconCheck /> : <IconMessage />}
            title={shelf === 'archived' ? 'No archived epics' : shelf === 'completed' ? 'No completed epics' : 'No open epics'}
            hint={
              shelf === 'archived'
                ? 'An epic you archive lands here, with everything it holds.'
                : shelf === 'completed'
                  ? `An epic you complete lands here once its work is on ${baseWords(threads.find((t) => t.baseBranch)?.baseBranch)}.`
                  : 'Start one with New, or reopen one from Completed.'
            }
            className="mt-12"
          />
        ) : groups.length === 0 ? (
          <EmptyState compact icon={<IconSearch />} title="No epic matches" hint={`Nothing titled “${q}”.`} className="mt-8" />
        ) : (
          <div className="mt-8 flex flex-col gap-7">
            {groups.map(({ group, rows }, i) => {
              const active = group === 'Active'
              return (
                <section
                  key={group}
                  aria-label={group}
                  style={{ '--i': i } as CSSProperties}
                  className={cx(
                    'grid animate-rise-in grid-cols-1 gap-1 [animation-delay:calc(var(--i)*40ms)] @min-[1000px]:-ml-30 @min-[1000px]:grid-cols-[120px_minmax(0,1fr)] @min-[1000px]:gap-0',
                    !active && 'border-t border-border pt-2',
                  )}
                >
                  <h2
                    className={cx(
                      'm-0 self-start px-2.5 text-xs font-medium @min-[1000px]:sticky @min-[1000px]:top-4 @min-[1000px]:px-0 @min-[1000px]:leading-10',
                      active ? 'text-text-secondary' : 'text-text-tertiary',
                    )}
                  >
                    {group}
                  </h2>
                  <div
                    className={cx(
                      'flex min-w-0 flex-col',
                      active && 'card relative rounded-lg p-1',
                      active && working > 0 && 'orbit-light',
                    )}
                  >
                    {rows.map((t, r) => (
                      <Fragment key={t.id}>
                        {r > 0 && <span aria-hidden className="mr-2.5 ml-9 h-px bg-border" />}
                        <ConversationRow
                          thread={t}
                          now={now}
                          query={q}
                          onOpen={onOpen}
                          actions={actionsFor?.(t) ?? []}
                          selecting={selecting}
                          selected={!!selected?.has(t.id)}
                          blocked={blocked(t)}
                          onToggle={() => toggle(t.id)}
                        />
                      </Fragment>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}
        {selecting && bulk && (
          <SelectionBar
            count={ticked.length}
            tickable={tickable.length}
            shelf={shelf}
            onAll={() => setSelected(new Set(tickable))}
            onAct={(act) => {
              bulk[act](ticked)
              done()
            }}
            onCancel={done}
          />
        )}
      </Page>
    </div>
  )
}
