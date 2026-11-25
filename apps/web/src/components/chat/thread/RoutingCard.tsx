import { useState } from 'react'
import type { RouteHome, RoutePiece } from '@runcastle/core'
import { BARE_BUTTON, Button, cx, IconButton, Kbd } from '../../../ui'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '../../../ui/select'
import { IconCheck, IconChevronRight, IconPlus, IconSparkle, IconUndo, IconX } from '../../../icons'
import type { EpicColor, EpicIconId } from '../../../lib/epic-look'
import { isMacLike } from '../../../lib/platform'
import { useIsPhone } from '../../../lib/use-phone'
import { Markdown } from '../../Markdown'
import { EpicGlyph } from '../../SidebarEpics'
import { DOCK } from './AskDock'
import { INSET } from './surfaces'

/**
 * The routing card (new-work-finds-its-own-home decisions 11, 12): the New
 * chat's agent proposes where the work goes, one row per piece of work (or per
 * note, when it triages notes). A row opens to show what will be sent; its
 * picker moves it to any open epic, a quick feature, a new epic, or, for a
 * note, nowhere. Nothing moves until the human accepts, which routes every row
 * at once. Docked where the composer is, as an ask is.
 * Reference: `preview/routing-reply.html`.
 */

/** An open epic a piece can go to. */
export interface RouteEpic {
  id: string
  title: string
  color?: EpicColor | null | undefined
  icon?: EpicIconId | null | undefined
  /** One quiet line under its name in the picker. */
  line?: string
}

/** A home as one string, for the picker: `epic:<chatId>`, `quick`, `new`, `dismiss`. */
export function homeKey(home: RouteHome): string {
  return home.kind === 'epic' ? `epic:${home.chatId}` : home.kind
}

export function homeOf(key: string): RouteHome {
  if (key.startsWith('epic:')) return { kind: 'epic', chatId: key.slice('epic:'.length) }
  if (key === 'quick' || key === 'new' || key === 'dismiss') return { kind: key }
  return { kind: 'quick' }
}

/** What a home is called: the epic's name, "Quick feature", "New epic" (with its name), "Dismiss note". */
export function homeName(home: RouteHome, epics: readonly RouteEpic[], newEpic?: string): string {
  if (home.kind === 'epic') return epics.find((e) => e.id === home.chatId)?.title ?? 'An epic'
  if (home.kind === 'quick') return 'Quick feature'
  if (home.kind === 'new') return newEpic ? `New epic: ${newEpic}` : 'New epic'
  return 'Dismiss note'
}

/** A home's mark: the epic's glyph, a quick feature's ring, a new epic's dotted plus, a dismissed note's cross. */
export function HomeMark({ home, epics, large = false }: { home: RouteHome; epics: readonly RouteEpic[]; large?: boolean }) {
  if (home.kind === 'epic') {
    const epic = epics.find((e) => e.id === home.chatId)
    return <EpicGlyph small={!large} color={epic?.color} icon={epic?.icon} />
  }
  const box = cx('grid shrink-0 place-items-center rounded-sm text-icon', large ? 'size-5' : 'size-4')
  if (home.kind === 'quick')
    return (
      <span aria-hidden className={box}>
        <span className={cx('rounded-full border-[1.5px] border-current', large ? 'size-2.5' : 'size-2')} />
      </span>
    )
  if (home.kind === 'new')
    return (
      <span aria-hidden className={cx(box, 'border border-dashed border-border-strong')}>
        <IconPlus size={large ? 12 : 10} />
      </span>
    )
  return (
    <span aria-hidden className={box}>
      <IconX size={large ? 13 : 11} />
    </span>
  )
}

/** A row's picker: every open epic, then a quick feature or a new epic, and for a note, Dismiss. */
function HomePicker({
  value,
  onChange,
  epics,
  note,
  newEpic,
  title,
}: {
  value: RouteHome
  onChange: (h: RouteHome) => void
  epics: readonly RouteEpic[]
  note: boolean
  newEpic: string
  title: string
}) {
  const name = homeName(value, epics, newEpic)
  return (
    <Select value={homeKey(value)} onValueChange={(k) => onChange(homeOf(k))}>
      <SelectTrigger marked="sm" aria-label={`${title}: goes to ${name}`} className="max-w-56">
        <HomeMark home={value} epics={epics} />
        <span className="truncate">{name}</span>
      </SelectTrigger>
      <SelectContent align="end" className="w-72">
        {epics.length > 0 && (
          <SelectGroup>
            <SelectLabel>Open epics</SelectLabel>
            {epics.map((e) => (
              <SelectItem
                key={e.id}
                value={`epic:${e.id}`}
                mark={<HomeMark home={{ kind: 'epic', chatId: e.id }} epics={epics} large />}
                {...(e.line ? { description: e.line } : {})}
              >
                {e.title}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        <SelectGroup>
          <SelectLabel>Or</SelectLabel>
          <SelectItem value="quick" mark={<HomeMark home={{ kind: 'quick' }} epics={epics} large />} description="One feature, no epic">
            Quick feature
          </SelectItem>
          <SelectItem value="new" mark={<HomeMark home={{ kind: 'new' }} epics={epics} large />} description="Its own epic, cut into features">
            New epic
          </SelectItem>
          {note && (
            <SelectItem value="dismiss" mark={<HomeMark home={{ kind: 'dismiss' }} epics={epics} large />} description="Nothing to build">
              Dismiss note
            </SelectItem>
          )}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

const same = (a: RouteHome, b: RouteHome) => homeKey(a) === homeKey(b)

/** One piece: its title and why, its home, and opened, what that home receives. */
function RouteRow({
  piece,
  home,
  onHome,
  open,
  onToggle,
  epics,
  note,
}: {
  piece: RoutePiece
  home: RouteHome
  onHome: (h: RouteHome) => void
  open: boolean
  onToggle: () => void
  epics: readonly RouteEpic[]
  note: boolean
}) {
  const changed = !same(home, piece.home)
  const sent =
    home.kind === 'quick' ? (
      <>
        <span className="text-xs text-text-tertiary">Starts a quick feature with this brief</span>
        <Markdown source={piece.brief} size="sm" tone="primary" />
      </>
    ) : home.kind === 'dismiss' ? (
      <>
        <span className="text-xs text-text-tertiary">The note is marked handled; nothing is built</span>
        <span className="text-sm whitespace-pre-wrap text-text-secondary">“{piece.words}”</span>
      </>
    ) : (
      <>
        <span className="text-xs text-text-tertiary">
          {home.kind === 'new' ? `Starts the epic “${piece.epicName}” with your words` : `Sent to ${homeName(home, epics)} as your message`}
        </span>
        <span className="text-sm whitespace-pre-wrap text-text">{piece.words}</span>
      </>
    )
  return (
    <div
      data-route-row={piece.id}
      className={cx('rounded-md transition-colors duration-(--dur-1) ease-app', open ? 'bg-surface-hover' : 'hover:bg-surface-hover')}
    >
      <div className="flex min-w-0 items-start gap-1.5 py-1.5 pr-1.5 pl-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={cx(BARE_BUTTON, 'flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 text-left')}
        >
          <IconChevronRight
            size={14}
            className={cx('mt-0.5 shrink-0 text-icon transition-transform duration-(--dur-1) ease-app', open && 'rotate-90')}
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className={cx('text-sm font-medium', home.kind === 'dismiss' ? 'text-text-tertiary line-through' : 'text-text')}>{piece.title}</span>
            <span className="text-xs text-text-tertiary">{changed ? 'You changed this' : piece.why}</span>
          </span>
        </button>
        <span className="flex shrink-0 items-center gap-0.5">
          {changed && <IconButton size="sm" label="Back to the suggestion" icon={<IconUndo />} onClick={() => onHome(piece.home)} />}
          <HomePicker value={home} onChange={onHome} epics={epics} note={note} newEpic={piece.epicName} title={piece.title} />
        </span>
      </div>
      {open && (
        <div className="pr-2.5 pb-2.5 pl-[26px]">
          <div className={cx(INSET, 'flex animate-fade-in flex-col gap-1 px-3 py-2.5')}>{sent}</div>
        </div>
      )}
    </div>
  )
}

/** The accept button's words: what one piece does, or "Route all N". */
export function routeLabel(pieces: readonly RoutePiece[], homes: Readonly<Record<string, RouteHome>>): string {
  if (pieces.length !== 1) return `Route all ${pieces.length}`
  const home = homes[pieces[0]!.id] ?? pieces[0]!.home
  return home.kind === 'quick' ? 'Create it' : home.kind === 'new' ? 'Start the epic' : home.kind === 'dismiss' ? 'Dismiss it' : 'Send it'
}

/** The homes the human changed, by piece id: what `thread.route` takes (absent = as proposed). */
export function changedHomes(pieces: readonly RoutePiece[], homes: Readonly<Record<string, RouteHome>>): Record<string, RouteHome> {
  const out: Record<string, RouteHome> = {}
  for (const p of pieces) {
    const h = homes[p.id]
    if (h && !same(h, p.home)) out[p.id] = h
  }
  return out
}

export function RoutingCard({
  pieces,
  notes,
  epics,
  routing = false,
  onRoute,
  onSay,
}: {
  pieces: readonly RoutePiece[]
  /** The pieces are notes (Triage notes): each can be dismissed. */
  notes: boolean
  /** Every open epic, for the pickers. */
  epics: readonly RouteEpic[]
  /** The accept is on its way. */
  routing?: boolean
  /** Accept: the homes the human changed, by piece id. */
  onRoute: (homes: Record<string, RouteHome>) => void
  /** Words for the agent instead: "put the second one in Billing". */
  onSay: (words: string) => void
}) {
  const [homes, setHomes] = useState<Record<string, RouteHome>>(() => Object.fromEntries(pieces.map((p) => [p.id, p.home])))
  const [open, setOpen] = useState<string | null>(pieces.length === 1 ? pieces[0]!.id : null)
  const [words, setWords] = useState('')
  const accept = () => {
    if (!routing) onRoute(changedHomes(pieces, homes))
  }
  const n = pieces.length
  const mac = typeof navigator !== 'undefined' && isMacLike(navigator.platform, navigator.userAgent)
  // A phone has no keyboard chord to show.
  const phone = useIsPhone()
  return (
    <div
      role="group"
      aria-label="Where this goes"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          accept()
        }
      }}
      className={cx(DOCK, 'outline-none')}
    >
      <div className="flex flex-col gap-0.5 px-2 pt-3 pb-1">
        <div className="mb-1 flex flex-col gap-0.5 px-2">
          <span className="flex items-center gap-1.5 text-xs font-medium text-text-tertiary">
            <IconSparkle size={12} className="text-icon" />
            Where it goes
          </span>
          <span className="text-base text-text">
            {n === 1 ? 'Here’s where I’d send it' : notes ? `Where each of your ${n} notes goes` : `Where each of the ${n} pieces goes`}
          </span>
        </div>
        <div className="flex max-h-[46vh] min-h-0 flex-col gap-0.5 overflow-y-auto">
          {pieces.map((p) => (
            <RouteRow
              key={p.id}
              piece={p}
              home={homes[p.id] ?? p.home}
              onHome={(h) => setHomes((all) => ({ ...all, [p.id]: h }))}
              open={open === p.id}
              onToggle={() => setOpen(open === p.id ? null : p.id)}
              epics={epics}
              note={notes}
            />
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-border-subtle py-2 pr-2 pl-4">
        <input
          value={words}
          aria-label="Tell the agent what to change"
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey) && words.trim()) {
              e.stopPropagation()
              onSay(words.trim())
              setWords('')
            }
          }}
          placeholder="Or tell the agent what to change"
          className="h-7 min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-sm text-text outline-none placeholder:text-text-tertiary"
        />
        {!phone && (
          <span aria-hidden className="inline-flex shrink-0 items-center gap-0.5 text-xs text-text-tertiary">
            <Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd> <Kbd>Enter</Kbd>
          </span>
        )}
        <Button variant="primary" size="sm" icon={<IconCheck />} loading={routing} onClick={accept}>
          {routeLabel(pieces, homes)}
        </Button>
      </div>
    </div>
  )
}
