import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { cx } from '../ui'
import { IconArrowRight, IconBranch, IconPlus } from '../icons'
import type { ThreadEntry } from '../lib/chat-thread'
import { epicStyle } from '../lib/epic-look'
import type { Epic } from '../lib/feature-ui/epics'
import { EpicGlyph } from './SidebarEpics'
import { NeedMark } from './SidebarEpicFeatures'

/**
 * "New" as the Ask box (new-work-finds-its-own-home decisions 8, 9): the New
 * screen's question, "What are we building?", in a small box at the top of the
 * sidebar. Hovered, it types a few example requests and shows where each would
 * land. It is a door, never a field: a click, a typed key or a paste opens the
 * New screen with its full composer, carrying the key or the paste over. Words
 * left unsent on the New screen wait in it once you leave.
 *
 * While New is open the box leaves through the sidebar's edge and its slot
 * closes; back from New, the slot opens and the box glides in again.
 *
 * A New chat still routing (decision 15) takes the box's face: its first
 * words, and "Waiting for you · where it goes". A click opens that chat; a
 * typed key or a paste still opens a fresh New screen.
 * Reference: `preview/lone-features.html`.
 */

type Dest = { kind: 'quick' } | { kind: 'epic'; epic: Epic } | { kind: 'new' }

/** How fast a hovered example types, and how long it rests once typed. */
export const ASK_TYPE_MS = 34
export const ASK_REST_MS = 1700

/** Where an example request lands. */
function Landing({ to }: { to: Dest }) {
  const base = 'inline-flex h-5 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium'
  if (to.kind === 'epic')
    return (
      <span style={epicStyle(to.epic.color)} className={cx(base, 'bg-[color-mix(in_oklab,var(--epic)_12%,transparent)] pl-0.5 text-(--epic-text)')}>
        <EpicGlyph small color={to.epic.color} icon={to.epic.icon} />
        <span className="truncate">{to.epic.chat.title}</span>
      </span>
    )
  if (to.kind === 'quick')
    return (
      <span className={cx(base, 'bg-[color-mix(in_oklab,var(--color-accent)_14%,transparent)] text-accent-text')}>
        <IconBranch size={12} />
        Quick feature
      </span>
    )
  return (
    <span className={cx(base, 'border border-dashed border-border-strong text-text-secondary')}>
      <IconPlus size={11} />
      New epic
    </span>
  )
}

/** The examples the box types while hovered: a quick feature, an epic you have (when one holds work), a new epic. */
export function askExamples(epics: readonly Epic[]): { words: string; to: Dest }[] {
  const fits = epics.find((e) => e.features.length > 0) ?? epics[0]
  return [
    { words: 'Fix the typos on the settings page', to: { kind: 'quick' } },
    ...(fits ? [{ words: 'Show the status in the phone header too', to: { kind: 'epic' as const, epic: fits } }] : []),
    { words: 'Teams: invites, roles and shared billing', to: { kind: 'new' } },
  ]
}

export function SidebarAskNew({
  epics,
  open,
  draft = '',
  routing = [],
  onOpen,
  onOpenRouting,
}: {
  /** The listed epics: the example that fits one, and the dots under the question. */
  epics: readonly Epic[]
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
  const examples = askExamples(epics)
  const [hover, setHover] = useState(false)
  const [i, setI] = useState(0)
  const [typed, setTyped] = useState(0)
  const ex = examples[i % examples.length]!
  const done = typed >= ex.words.length
  useEffect(() => {
    if (!hover) {
      setTyped(0)
      return
    }
    const t = done
      ? setTimeout(() => {
          setI((n) => n + 1)
          setTyped(0)
        }, ASK_REST_MS)
      : setTimeout(() => setTyped((n) => n + 1), ASK_TYPE_MS)
    return () => clearTimeout(t)
  }, [hover, typed, done])
  const unsent = draft.trim().split('\n')[0] ?? ''
  // Words you were typing were the last thing you did: they keep the face over a chat waiting to be routed.
  const waiting = unsent || !onOpenRouting ? undefined : routing[0]
  const more = waiting ? routing.length - 1 : 0
  const showing = hover && typed > 0 && !unsent && !waiting
  const box = useRef<HTMLButtonElement | null>(null)
  const [height, setHeight] = useState(66)
  const opening = (seed: string, images: File[] = []) => {
    if (box.current) setHeight(box.current.offsetHeight)
    setHover(false)
    onOpen(seed, images)
  }
  // Back from New: the slot opens and the box glides in from the right, set
  // before paint so no frame shows it already in place.
  const wasOpen = useRef(open)
  const [returning, setReturning] = useState(false)
  useLayoutEffect(() => {
    if (wasOpen.current && !open) setReturning(true)
    wasOpen.current = open
  }, [open])
  useEffect(() => {
    if (!returning) return
    const t = setTimeout(() => setReturning(false), 700)
    return () => clearTimeout(t)
  }, [returning])
  const slot = { '--slot-h': `${height}px` } as CSSProperties
  const face = (
    <>
      <span className="flex min-w-0 items-center text-md">
        <span className={cx('truncate', showing || unsent || waiting ? 'text-text' : 'text-text-tertiary')}>
          {showing ? ex.words.slice(0, typed) : unsent || waiting?.title || 'What are we building?'}
        </span>
        {!waiting && (
          <span aria-hidden className={cx('ml-px h-4 w-[1.5px] shrink-0 rounded-full bg-accent', !(showing && !done) && 'animate-caret')} />
        )}
      </span>
      <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
        {waiting ? (
          <>
            {waiting.state === 'working' ? (
              <span className="truncate text-shimmer">Finding where it goes</span>
            ) : (
              <span className="truncate">Waiting for you · where it goes</span>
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
        ) : showing && done ? (
          <span key={i} className="flex min-w-0 animate-land-in items-center gap-1.5">
            <IconArrowRight size={12} className="shrink-0 text-icon" />
            <Landing to={ex.to} />
          </span>
        ) : (
          <>
            <span className="truncate">It finds its own home</span>
            <span aria-hidden className="ml-auto flex shrink-0 items-center gap-1 opacity-70">
              {epics.slice(0, 3).map((e) => (
                <span key={e.chat.id} style={epicStyle(e.color)} className="size-1.5 rounded-full bg-(--epic)" />
              ))}
              <span className="size-1.5 rounded-full bg-accent" />
            </span>
          </>
        )}
      </span>
    </>
  )
  const shell = 'relative flex w-full shrink-0 flex-col gap-1.5 overflow-hidden rounded-lg border bg-surface-inset px-3 pt-2.5 pb-2 text-left'
  const lit =
    'border-[color-mix(in_oklab,var(--color-accent)_50%,transparent)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_12%,transparent)]'
  // New is open: the box leaves through the sidebar's right edge (the list
  // clips it there), then its slot closes and the list slides up.
  if (open)
    return (
      <div aria-hidden data-ask-new="open" className="h-0 -mb-2.5 animate-slot-close" style={slot}>
        <div className={cx(shell, lit, 'animate-door-out')}>{face}</div>
      </div>
    )
  return (
    <div data-ask-new="" className={cx(returning && 'animate-slot-open')} style={returning ? slot : undefined}>
      <button
        ref={box}
        type="button"
        aria-label={
          unsent
            ? `New: ${unsent} (not sent yet)`
            : waiting
              ? `New: ${waiting.title} (waiting for you to route it)`
              : 'New: What are we building?'
        }
        data-routing={waiting?.id}
        onClick={() => (waiting && onOpenRouting ? onOpenRouting(waiting.id) : opening(''))}
        onKeyDown={(e) => {
          // A printable key opens New with that key already typed there.
          if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault()
            opening(e.key)
          }
        }}
        onPaste={(e) => {
          e.preventDefault()
          opening(
            e.clipboardData.getData('text'),
            [...e.clipboardData.files].filter((f) => f.type.startsWith('image/')),
          )
        }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className={cx(
          shell,
          'cursor-text transition-[border-color,box-shadow] duration-(--dur-2) ease-app',
          hover ? lit : 'border-border',
          returning && 'animate-door-back',
        )}
      >
        {face}
      </button>
    </div>
  )
}
