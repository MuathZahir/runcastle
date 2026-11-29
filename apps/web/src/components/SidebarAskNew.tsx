import { cx } from '../ui'
import type { ThreadEntry } from '../lib/chat-thread'
import type { Epic } from '../lib/feature-ui/epics'
import { NeedMark } from './SidebarEpicFeatures'

/**
 * "New" as the Ask box (new-work-finds-its-own-home decisions 8, 9): the New
 * screen's question, "What are we building?", in a plain box at the top of the
 * sidebar. It is a door, never a field: a click, a typed key or a paste opens
 * the New screen with its full composer, carrying the key or the paste over.
 * Words left unsent on the New screen wait in it once you leave.
 *
 * Plain (a-calmer-sidebar-again): no blinking caret, no examples typed on
 * hover, no line under the question, and no slide when New opens or closes.
 * While New is open the box is simply not there.
 *
 * A New chat still routing (decision 15) takes the box's face: its first
 * words, and "Waiting for you · where it goes". A click opens that chat; a
 * typed key or a paste still opens a fresh New screen.
 */
export function SidebarAskNew({
  open,
  draft = '',
  routing = [],
  onOpen,
  onOpenRouting,
}: {
  /** The listed epics. Unused since the box went plain; kept so callers need not change. */
  epics?: readonly Epic[]
  /** The New screen is in front: the box steps out of the list. */
  open: boolean
  /** Words left unsent on the New screen: the box shows them until you go back. */
  draft?: string
  /** New chats still routing, newest first: the newest takes the box's face (decision 15). */
  routing?: readonly ThreadEntry[]
  /** Open the New screen, carrying a typed key or a paste (words and pictures). */
  onOpen: (seed: string, images: File[]) => void
  /** Open a New chat still routing: a plain click on the box while one waits. */
  onOpenRouting?: (chatId: string) => void
}) {
  if (open) return null
  const unsent = draft.trim().split('\n')[0] ?? ''
  // Words you were typing were the last thing you did: they keep the face over a chat waiting to be routed.
  const waiting = unsent || !onOpenRouting ? undefined : routing[0]
  const more = waiting ? routing.length - 1 : 0
  const under = waiting ? (
    <>
      {waiting.state === 'working' ? (
        <span className="truncate text-shimmer" title="Finding where it goes">
          Finding where it goes
        </span>
      ) : (
        <span className="truncate" title="Waiting for you · where it goes">
          Waiting for you · where it goes
        </span>
      )}
      {more > 0 && <span className="shrink-0">· +{more} more</span>}
      {waiting.need && (
        <span className="ml-auto inline-flex shrink-0">
          <NeedMark kind="question" soft />
        </span>
      )}
    </>
  ) : unsent ? (
    <span className="truncate">Not sent yet</span>
  ) : null
  return (
    <div data-ask-new="">
      <button
        type="button"
        aria-label={
          unsent
            ? `New: ${unsent} (not sent yet)`
            : waiting
              ? `New: ${waiting.title} (waiting for you to route it)`
              : 'New: What are we building?'
        }
        data-routing={waiting?.id}
        onClick={() => (waiting && onOpenRouting ? onOpenRouting(waiting.id) : onOpen('', []))}
        onKeyDown={(e) => {
          // A printable key opens New with that key already typed there.
          if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault()
            onOpen(e.key, [])
          }
        }}
        onPaste={(e) => {
          e.preventDefault()
          onOpen(
            e.clipboardData.getData('text'),
            [...e.clipboardData.files].filter((f) => f.type.startsWith('image/')),
          )
        }}
        className={cx(
          'group/ask flex w-full shrink-0 cursor-text flex-col justify-center gap-0.5 rounded-lg border border-border bg-surface-inset px-3 text-left',
          'transition-colors duration-(--dur-1) ease-app hover:border-border-strong focus-visible:border-border-strong',
          under ? 'py-2' : 'h-9',
        )}
      >
        <span
          className={cx(
            'truncate text-md',
            unsent || waiting ? 'text-text' : 'text-text-tertiary group-hover/ask:text-text-secondary',
          )}
        >
          {unsent || waiting?.title || 'What are we building?'}
        </span>
        {under && <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-text-tertiary">{under}</span>}
      </button>
    </div>
  )
}
