import type { ReactNode } from 'react'
import { isReadyToTestWhy } from '@runcastle/core'
import { relTimeAgo } from '../../lib/format'
import { usePrefetchProps, usePrefetchThreadProps, type PrefetchProps } from '../../lib/prefetch-feature'
import type { HomeGroup, HomeGroupKey, HomeItem } from '../../lib/home-groups'
import { IconChevronRight } from '../../icons'
import { Button, cx } from '../../ui'
import { EpicGlyph } from '../SidebarEpics'
import { NeedMark } from '../SidebarEpicFeatures'

export interface HomeOpeners {
  onOpenFeature: (featureId: string) => void
  /** A feature's chat that waits: its lead's, or a worker's. */
  onOpenFeatureChat: (featureId: string, threadId: string) => void
  onOpenChat: (threadId: string) => void
  onOpenNotes: () => void
  /** Start a chat that sorts the open notes into work. */
  onTriage: () => void
  /** A group's "View all": its full list. */
  onOpenAll: (group: HomeGroupKey) => void
}

/**
 * The home's quick access (a-home-screen-worth-opening decisions 2, 9–13, 16):
 * one solid panel, so the dot field never shows through the rows, with a cell
 * for what waits on the human and a cell for their open notes, each only while
 * it has something. Side by side on a computer, stacked on a phone.
 */
export function HomeQuickAccess({
  groups,
  phone = false,
  inPanel = false,
  ...open
}: { groups: HomeGroup[]; phone?: boolean; /** In the side panel: one see-through card, as {@link CatchUp}'s. */ inPanel?: boolean } & HomeOpeners) {
  if (groups.length === 0) return null
  const two = !phone && groups.length > 1
  return (
    <nav
      aria-label="Quick access"
      // The 1px gap shows the rule colour beneath: a hairline between the cells.
      className={cx(
        'grid animate-rise-in gap-px overflow-hidden rounded-lg [animation-delay:var(--dur-2)]',
        inPanel ? 'card' : 'border border-border bg-border bg-clip-padding',
        two && !inPanel && 'grid-cols-2',
      )}
    >
      {groups.map((g) => (
        <Cell
          key={g.key}
          group={g}
          className={!inPanel && 'bg-surface'}
          onOpenAll={() => open.onOpenAll(g.key)}
          action={
            g.key === 'notes' ? (
              <Button size="sm" onClick={open.onTriage}>
                Triage
              </Button>
            ) : undefined
          }
        >
          {g.items.map((item) => (
            <HomeRow key={item.id} item={item} {...open} />
          ))}
        </Cell>
      ))}
    </nav>
  )
}

function Cell({
  group,
  className,
  action,
  onOpenAll,
  children,
}: {
  group: HomeGroup
  className?: string | false
  action?: ReactNode
  onOpenAll: () => void
  children: ReactNode
}) {
  return (
    <section aria-label={group.label} className={cx('flex min-w-0 flex-col px-2 pt-1 pb-2', className)}>
      <header className="flex h-9 items-center gap-2 px-2 text-xs">
        <h3 className="m-0 text-xs font-medium text-text-secondary">{group.label}</h3>
        <span className="ml-auto flex items-center gap-2">
          {!action && group.total > group.items.length && (
            <button
              type="button"
              onClick={onOpenAll}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-sm text-xs text-text-tertiary hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
            >
              View all
              <IconChevronRight size={12} />
            </button>
          )}
          {action}
        </span>
      </header>
      <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
    </section>
  )
}

/** One line a row: mark, title, and at its end what it waits on or how old it is. */
function Row({
  mark,
  title,
  end,
  onClick,
  prefetch,
}: {
  mark?: ReactNode
  title: string
  end?: ReactNode
  onClick: () => void
  /** What loads the row's chat ahead of the click. */
  prefetch?: Partial<PrefetchProps>
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        {...prefetch}
        className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm text-text hover:bg-fill focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        {mark && <span className="inline-flex size-5 shrink-0 items-center justify-center text-icon">{mark}</span>}
        <span className="min-w-0 flex-[1_1_auto] truncate">{title}</span>
        {end && <span className="max-w-[40%] shrink-0 truncate text-xs text-text-tertiary tabular-nums">{end}</span>}
      </button>
    </li>
  )
}

function HomeRow({ item, ...open }: { item: HomeItem } & HomeOpeners) {
  const feature = usePrefetchProps()
  const thread = usePrefetchThreadProps()
  switch (item.kind) {
    case 'feature':
      return (
        <Row
          mark={<NeedMark kind={isReadyToTestWhy(item.why) ? 'ready' : 'question'} />}
          title={item.feature.title}
          end={item.why}
          prefetch={feature(item.feature.id)}
          onClick={() =>
            item.threadId ? open.onOpenFeatureChat(item.feature.id, item.threadId) : open.onOpenFeature(item.feature.id)
          }
        />
      )
    case 'chat':
      return (
        <Row
          mark={<EpicGlyph small color={item.chat.color} icon={item.chat.icon} />}
          title={item.chat.title}
          end={item.why || (item.chat.lastHumanAt ? relTimeAgo(item.chat.lastHumanAt) : undefined)}
          prefetch={thread(item.chat.id)}
          onClick={() => open.onOpenChat(item.chat.id)}
        />
      )
    case 'note':
      return <Row title={item.text} end={relTimeAgo(item.at)} onClick={open.onOpenNotes} />
  }
}
