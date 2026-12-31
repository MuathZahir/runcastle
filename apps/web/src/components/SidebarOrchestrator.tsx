import type { CSSProperties } from 'react'
import { usageLimitWords } from '@runcastle/core'
import { cx } from '../ui'
import type { ThreadEntry } from '../lib/chat-thread'
import { standingNeed } from '../lib/feature-ui/sidebar'
import { usePrefetchThreadProps } from '../lib/prefetch-feature'
import { LONE_NEED_VARS, NeedDot } from './SidebarEpicFeatures'

/** The fine grid on the box's right, fading out leftward. Inline: two gradients make a poor class. */
const GRID: CSSProperties = {
  backgroundImage:
    'linear-gradient(to right, color-mix(in oklab, var(--color-text) 9%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--color-text) 9%, transparent) 1px, transparent 1px)',
  backgroundSize: '10px 10px',
  maskImage: 'linear-gradient(to left, black, transparent)',
}

/** A fountain pen's nib, pointing down-left: the mark of writing something new. */
export function Nib({ className }: { className?: string }) {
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

/** The project's one lasting chat, as the header and the box name it. */
export const ORCHESTRATOR_NAME = 'Orchestrator'

/** What the box says while nothing is going on: the New screen's own question. */
const RESTING = 'What are we building?'

/**
 * The project's orchestrator at the top of the sidebar (one-lasting-orchestrator-chat
 * decision 1): the one lasting chat, in the box New used to be. A click opens
 * its conversation; a typed key or a paste opens it with that already in the
 * message box. It keeps its place while you are in it, as an epic's card does.
 *
 * Its second line is the state, one at a time: what it waits on you for, then
 * working, then words you left unsent, then the question it is here for. Its
 * look is the Ask box's (the-new-slide-plays-only-on-a-click decisions 2, 3):
 * an epic card's grey, the fine grid drifting on hover, the pen nib.
 */
export function SidebarOrchestrator({
  chat,
  active,
  draft = '',
  onOpen,
}: {
  /** Its chat; none until the first message starts it. */
  chat?: ThreadEntry | undefined
  /** It is in front. */
  active: boolean
  /** Words left unsent in its message box. */
  draft?: string
  /** Open it, carrying a typed key or a paste (words and pictures). */
  onOpen: (seed: string, images: File[]) => void
}) {
  const prefetch = usePrefetchThreadProps()
  const need = standingNeed(chat?.need)
  const working = chat?.state === 'working'
  const unsent = active ? '' : (draft.trim().split('\n')[0] ?? '')
  const held = chat?.limitUntil !== undefined
  const line = need
    ? `Waiting for you · ${need.why}`
    : working
      ? 'Working'
      : held
        ? usageLimitWords(chat.limitUntil)
        : unsent
          ? `Not sent · ${unsent}`
          : RESTING
  return (
    <div data-orchestrator="">
      <button
        type="button"
        aria-label={`${ORCHESTRATOR_NAME}: ${line}`}
        aria-current={active ? 'page' : undefined}
        title={line}
        {...(chat ? prefetch(chat.id) : {})}
        onClick={() => onOpen('', [])}
        onKeyDown={(e) => {
          // A printable key opens it with that key already typed there.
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
        className="card group/ask relative isolate flex w-full shrink-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg px-3 py-2 text-left"
      >
        {/* In front, the card's ground steps up a shade, as an open epic's wash does. */}
        {active && <span aria-hidden className="pointer-events-none absolute inset-0 -z-20 bg-fill-strong" />}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-3/5 motion-safe:group-hover/ask:animate-ask-drift"
          style={GRID}
        />
        <Nib
          className={cx(
            'shrink-0 transition-colors duration-(--dur-2) ease-app group-hover/ask:text-text-secondary',
            active ? 'text-text-secondary' : 'text-text-tertiary',
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-md font-semibold tracking-tight text-text">{ORCHESTRATOR_NAME}</span>
            {need && (
              // The dot an epic's name wears, in the accent: the orchestrator has no colour of its own.
              <span className={cx('inline-flex size-4 shrink-0 items-center justify-center', LONE_NEED_VARS)}>
                <NeedDot label="Asks you" seen={!!need.seen} />
              </span>
            )}
          </span>
          <span
            className={cx(
              'truncate text-xs',
              need || active ? 'text-text-secondary' : 'text-text-tertiary',
              working && !need && 'text-shimmer',
            )}
          >
            {line}
          </span>
        </span>
      </button>
    </div>
  )
}
