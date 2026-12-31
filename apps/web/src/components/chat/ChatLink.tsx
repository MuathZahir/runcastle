import { createContext, useContext, type MouseEvent, type ReactNode } from 'react'
import type { FeatureListItem } from '../../lib/api'
import { parseChatLink } from '../../lib/chat-links'
import { usePrefetchProps, usePrefetchThreadProps, type PrefetchProps } from '../../lib/prefetch-feature'
import { pathFor } from '../../lib/routes'
import { THREAD_PARAM } from '../../lib/use-history-sync'
import { BARE_BUTTON, LINK } from '../../ui/button'
import { cx } from '../../ui'

/** Where a worker's chat lives: its feature, by id and slug. */
export interface WorkerPlace {
  featureId: string
  slug: string
}

/**
 * What a `feature:` or `worker:` link in an agent's chat resolves against and
 * opens with (chats-link-to-what-they-name). The project shell provides it, so
 * every chat under it shares the sidebar's way of opening a feature (decision
 * 3). A chat outside a shell (a scenario page) has none: its links read as
 * their words.
 */
export interface ChatLinks {
  projectId: string
  /** Every feature of the project, whatever its state (decision 7). */
  features: readonly Pick<FeatureListItem, 'id' | 'slug'>[]
  /** Open a feature as a sidebar click does, or on its Details or Design tab. */
  openFeature: (featureId: string, view?: 'details' | 'design') => void
  /** Open a worker's chat in its feature. */
  openWorker: (featureId: string, workerId: string) => void
  /** A hook: the worker's feature in this project, or null while it loads and for an id that names no feature's worker here. */
  useWorkerPlace: (projectId: string, workerId: string) => WorkerPlace | null
  /** The project's chats, for an `epic:` link; empty until read. */
  epics?: readonly { id: string }[]
  /** Open an epic's chat: an `epic:` link. */
  openEpic?: (chatId: string) => void
  /** Open the orchestrator with these words in its message box: a `new:` link (new-work-finds-its-own-home decision 3). */
  openNew?: (words: string) => void
}

export const ChatLinksContext = createContext<ChatLinks | null>(null)

/**
 * A plain left click opens in place, through the shell, so Back returns
 * (decision 8); a modified or middle click is the browser's (a new tab).
 */
export function inPlace(open: () => void) {
  return (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    open()
  }
}

/** `ahead` loads the chat it opens as it is hovered or clicked (chats-open-in-an-instant decision 2). */
function Resolved({ href, open, ahead, children }: { href: string; open: () => void; ahead?: Partial<PrefetchProps>; children: ReactNode }) {
  return (
    <a className={LINK} href={href} onClick={inPlace(open)} {...ahead}>
      {children}
    </a>
  )
}

function WorkerLink({ links, id, children }: { links: ChatLinks; id: string; children: ReactNode }) {
  const place = links.useWorkerPlace(links.projectId, id)
  const prefetch = usePrefetchThreadProps()
  if (!place) return <>{children}</>
  const path = pathFor({ kind: 'feature', projectId: links.projectId, featureSlug: place.slug, view: 'chat' })
  return (
    <Resolved href={`${path}?${new URLSearchParams({ [THREAD_PARAM]: id })}`} open={() => links.openWorker(place.featureId, id)} ahead={prefetch(id)}>
      {children}
    </Resolved>
  )
}

function EpicLink({ links, id, children }: { links: ChatLinks; id: string; children: ReactNode }) {
  const prefetch = usePrefetchThreadProps()
  const { openEpic } = links
  if (!openEpic || !links.epics?.some((e) => e.id === id)) return <>{children}</>
  const path = pathFor({ kind: 'chat', projectId: links.projectId })
  return (
    <Resolved href={`${path}?${new URLSearchParams({ [THREAD_PARAM]: id })}`} open={() => openEpic(id)} ahead={prefetch(id)}>
      {children}
    </Resolved>
  )
}

/**
 * A runcastle link in an agent's chat: the app's one link look, with the
 * target's real address, when it resolves; its words in plain text when it
 * does not, is malformed, or has no links to resolve against (decision 4).
 */
export function ChatLink({ href, children }: { href: string; children: ReactNode }) {
  const links = useContext(ChatLinksContext)
  const prefetch = usePrefetchProps()
  const target = parseChatLink(href)
  if (!links || !target) return <>{children}</>
  if (target.kind === 'worker') return <WorkerLink links={links} id={target.id}>{children}</WorkerLink>
  if (target.kind === 'epic') return <EpicLink links={links} id={target.id}>{children}</EpicLink>
  if (target.kind === 'new') {
    const { openNew } = links
    if (!openNew) return <>{children}</>
    const { words } = target
    // No address to name: the words travel in the message box, not the URL.
    return (
      <button type="button" title="Open the orchestrator with these words" className={cx(BARE_BUTTON, LINK, 'cursor-pointer')} onClick={() => openNew(words)}>
        {children}
      </button>
    )
  }
  const feature = links.features.find((f) => f.slug === target.slug)
  if (!feature) return <>{children}</>
  const { view } = target
  const path = pathFor({
    kind: 'feature',
    projectId: links.projectId,
    featureSlug: feature.slug,
    ...(view ? { view } : {}),
  })
  return (
    <Resolved href={path} open={() => links.openFeature(feature.id, view)} {...(view ? {} : { ahead: prefetch(feature.id) })}>
      {children}
    </Resolved>
  )
}
