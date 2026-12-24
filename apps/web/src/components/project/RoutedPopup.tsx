import { useEffect, useRef, useState } from 'react'
import type { RoutedPiece } from '@runcastle/core'
import { usePrefetchProps, usePrefetchThreadProps } from '../../lib/prefetch-feature'
import { BARE_BUTTON, cx, IconButton } from '../../ui'
import { IconCheck, IconChevronRight, IconX } from '../../icons'
import { HomeMark, type RouteEpic } from '../chat/thread/RoutingCard'

/**
 * After a routing card sent work to several places (or nowhere, every note
 * dismissed), you land on a fresh New screen with this pop-up
 * (new-work-finds-its-own-home decision 13): "3 pieces routed", one row per
 * piece and where it went, each opening its place. It fades after about ten
 * seconds unless the pointer rests on it. Reference: `preview/routing-reply.html`.
 */

/** How long the pop-up stays without a pointer on it. */
export const ROUTED_POPUP_MS = 10_000
/** Its fade, before it goes. */
const FADE_MS = 300

/** The pop-up's title: "3 pieces routed", "6 notes routed", "1 note routed". */
export function routedTitle(count: number, notes: boolean): string {
  const noun = notes ? 'note' : 'piece'
  return `${count} ${noun}${count === 1 ? '' : 's'} routed`
}

/** What happened to one piece: "Sent to Sidebar Cut", "Quick feature created", "Epic started", "Note dismissed". */
export function routedWords(r: RoutedPiece, epics: readonly RouteEpic[]): string {
  if (r.home.kind === 'epic') {
    const { chatId } = r.home
    return `Sent to ${epics.find((e) => e.id === chatId)?.title ?? 'its epic'}`
  }
  return r.home.kind === 'quick' ? 'Quick feature created' : r.home.kind === 'new' ? 'Epic started' : 'Note dismissed'
}

export function RoutedPopup({
  routed,
  notes,
  epics,
  onOpenChat,
  onOpenFeature,
  onClose,
}: {
  routed: readonly RoutedPiece[]
  notes: boolean
  /** The epics, for each one's name and mark. */
  epics: readonly RouteEpic[]
  onOpenChat: (chatId: string) => void
  onOpenFeature: (featureId: string) => void
  onClose: () => void
}) {
  const featureAhead = usePrefetchProps()
  const threadAhead = usePrefetchThreadProps()
  const [hover, setHover] = useState(false)
  const [fading, setFading] = useState(false)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (hover) {
      setFading(false)
      return
    }
    const fade = setTimeout(() => setFading(true), ROUTED_POPUP_MS - FADE_MS)
    const gone = setTimeout(() => close.current(), ROUTED_POPUP_MS)
    return () => {
      clearTimeout(fade)
      clearTimeout(gone)
    }
  }, [hover])
  return (
    <div
      role="status"
      aria-label={routedTitle(routed.length, notes)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className={cx(
        'fixed right-4 bottom-28 z-[250] flex w-[360px] max-w-[calc(100vw-2rem)] animate-toast-in flex-col gap-0.5 rounded-lg bg-surface-raised p-1.5 shadow-popover transition-opacity duration-300 ease-app',
        fading && 'opacity-0',
      )}
    >
      <div className="flex items-center gap-2 py-0.5 pr-0.5 pl-2">
        <IconCheck size={16} className="shrink-0 text-success" />
        <span className="text-sm text-text">{routedTitle(routed.length, notes)}</span>
        <span className="ml-auto">
          <IconButton size="sm" label="Close" icon={<IconX />} onClick={onClose} />
        </span>
      </div>
      {routed.map((r) => {
        const open = r.featureId ? () => onOpenFeature(r.featureId!) : r.chatId ? () => onOpenChat(r.chatId!) : null
        return (
          <button
            key={r.pieceId}
            type="button"
            disabled={!open}
            onClick={() => open?.()}
            {...(r.featureId ? featureAhead(r.featureId) : r.chatId ? threadAhead(r.chatId) : {})}
            className={cx(
              BARE_BUTTON,
              'group/row flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left',
              open ? 'cursor-pointer hover:bg-fill' : 'cursor-default',
            )}
          >
            <HomeMark home={r.home} epics={epics} large />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx('truncate text-sm', open ? 'text-text' : 'text-text-tertiary')}>{r.title}</span>
              <span className="truncate text-xs text-text-tertiary">{routedWords(r, epics)}</span>
            </span>
            {open && (
              <IconChevronRight size={14} className="shrink-0 text-icon transition-transform duration-(--dur-1) group-hover/row:translate-x-0.5" />
            )}
          </button>
        )
      })}
    </div>
  )
}
