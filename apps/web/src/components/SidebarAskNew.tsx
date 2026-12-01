import type { CSSProperties } from 'react'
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
 * Its look (the-new-slide-plays-only-on-a-click decisions 2, 3, approved on
 * `preview/ask-box.html`): an epic card's grey, with a fine grid fading in from
 * the right and a pen nib on the left, which set it apart from an epic. Hover
 * never lightens the card; the grid drifts left instead. No slide when New
 * opens or closes: while New is open the box is simply not there.
 *
 * A New chat still routing (decision 15) takes the box's face: its first
 * words, and "Waiting for you · where it goes". A click opens that chat; a
 * typed key or a paste still opens a fresh New screen.
 */
/** The fine grid on the box's right, fading out leftward. Inline: two gradients make a poor class. */
const GRID: CSSProperties = {
  backgroundImage:
    'linear-gradient(to right, color-mix(in oklab, var(--color-text) 9%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--color-text) 9%, transparent) 1px, transparent 1px)',
  backgroundSize: '10px 10px',
  maskImage: 'linear-gradient(to left, black, transparent)',
}

/** A fountain pen's nib, pointing down-left: the mark of writing something new. */
function Nib({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      width={14}
      height={14}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M9.6 2.4 13.6 6.4 8.2 11.4 3 13 4.6 7.8z" />
      <path d="M3 13 6.6 9.4" />
      <circle cx="7.6" cy="8.4" r="0.9" />
    </svg>
  )
}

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
          'card group/ask relative isolate flex w-full shrink-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg px-3 text-left',
          under ? 'py-2' : 'h-10',
        )}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-3/5 motion-safe:group-hover/ask:animate-ask-drift"
          style={GRID}
        />
        {!under && (
          <Nib className="shrink-0 text-text-tertiary transition-colors duration-(--dur-2) ease-app group-hover/ask:text-text-secondary" />
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cx(
              'truncate text-md',
              unsent || waiting
                ? 'text-text'
                : 'text-text-secondary transition-colors duration-(--dur-2) ease-app group-hover/ask:text-text',
            )}
          >
            {unsent || waiting?.title || 'What are we building?'}
          </span>
          {under && <span className="flex h-4 min-w-0 items-center gap-1.5 text-xs text-text-tertiary">{under}</span>}
        </span>
      </button>
    </div>
  )
}
