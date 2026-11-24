import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { cx } from '../src/ui'
import { EpicGlyph } from '../src/components/SidebarEpics'
import { IconArrowRight, IconBranch, IconPlus } from '../src/icons'
import { epicStyle } from '../src/lib/epic-look'
import type { Epic } from '../src/lib/feature-ui/epics'
import { MOTION, type Door } from './new-door'

/**
 * "New" as the Ask box (new-work-finds-its-own-home decision 9): the New
 * screen's question in a small box. Hovered, it types a few real-sounding
 * requests and shows where each would land; clicked, typed or pasted into,
 * it is a door to New (`new-door.tsx`). Design page only.
 */

/** The box's keyframes; scoped names so they never meet the app's. */
const KEYFRAMES = `
@keyframes nbCaret { 0%, 45% { opacity: 1 } 55%, 100% { opacity: 0 } }
@keyframes nbLand { from { opacity: 0; transform: translateX(-6px) scale(.96) } to { opacity: 1; transform: none } }
@media (prefers-reduced-motion: reduce) {
  [data-nb] *, [data-nb] { animation: none !important; transition: none !important }
}
`

function Keyframes() {
  return <style>{KEYFRAMES}</style>
}

type Dest = { kind: 'quick' } | { kind: 'epic'; epic: Epic } | { kind: 'new' }

/** Where a request lands, as the Ask look shows it. */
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

/** The Ask box: the New screen's question, and — hovered — a few requests finding their home. */
function AskNew({ epics, open, onClick, door }: { epics: readonly Epic[]; open: boolean; onClick: () => void; door?: Door | undefined }) {
  const fits = epics.find((e) => e.features.length > 0) ?? epics[0]
  const examples: { words: string; to: Dest }[] = [
    { words: 'Fix the typos on the settings page', to: { kind: 'quick' } },
    ...(fits
      ? [
          {
            words: 'Show the status in the phone header too',
            to: { kind: 'epic' as const, epic: fits },
          },
        ]
      : []),
    { words: 'Teams: invites, roles and shared billing', to: { kind: 'new' } },
  ]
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
        }, 1700)
      : setTimeout(() => setTyped((n) => n + 1), 34)
    return () => clearTimeout(t)
  }, [hover, typed, done])
  // Words left unsent in New wait in the box, so leaving New loses nothing.
  const draft = door?.draft.trim().split('\n')[0] ?? ''
  const showing = hover && typed > 0 && !draft
  const box = useRef<HTMLButtonElement | null>(null)
  const [height, setHeight] = useState(66)
  const opening = (seed: string, images: File[] = []) => {
    if (box.current) setHeight(box.current.offsetHeight)
    setHover(false)
    if (door) door.open(seed, images)
    else onClick()
  }
  // Back from New: the slot opens and the box glides in from the right.
  // Set before paint, so no frame shows it already in place.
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
  const size = { '--h': `${height}px` } as CSSProperties
  const face = (
    <>
      <span className="flex min-w-0 items-center text-md">
        <span className={cx('truncate', showing || draft ? 'text-text' : 'text-text-tertiary')}>
          {showing ? ex.words.slice(0, typed) : draft || 'What are we building?'}
        </span>
        <span
          aria-hidden
          className="ml-px h-4 w-[1.5px] shrink-0 rounded-full bg-accent"
          style={{ animation: showing && !done ? 'none' : 'nbCaret 1.1s steps(1) infinite' }}
        />
      </span>
      <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
        {draft ? (
          <span className="truncate">Not sent yet</span>
        ) : showing && done ? (
          <span key={i} className="flex min-w-0 items-center gap-1.5" style={{ animation: 'nbLand var(--dur-3) var(--ease-out-app) both' }}>
            <IconArrowRight size={12} className="shrink-0 text-icon" />
            <Landing to={ex.to} />
          </span>
        ) : (
          <>
            <span className="truncate">It finds its own home</span>
            <span className="ml-auto flex shrink-0 items-center gap-1 opacity-70">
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
      <div aria-hidden data-door style={{ ...size, height: 0, marginBottom: -10, animation: `ndCollapse ${MOTION.collapse}` }}>
        <Keyframes />
        <div className={cx(shell, lit)} style={{ animation: `ndExitRight ${MOTION.exit}` }}>
          {face}
        </div>
      </div>
    )
  return (
    <div data-door style={returning ? { ...size, animation: `ndExpand ${MOTION.expand}` } : undefined}>
      <Keyframes />
      <button
        ref={box}
        type="button"
        onClick={() => opening('')}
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
        style={returning ? { animation: `ndBackFromRight ${MOTION.back}` } : undefined}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className={cx(shell, 'group/ask cursor-text transition-[border-color,box-shadow] duration-(--dur-2) ease-app', hover ? lit : 'border-border')}
      >
        {face}
      </button>
    </div>
  )
}

/** The New slot as the Ask box. */
export function renderAsk(epics: readonly Epic[], door?: Door) {
  return (open: boolean, onClick: () => void) => <AskNew epics={epics} open={open} onClick={onClick} door={door} />
}
