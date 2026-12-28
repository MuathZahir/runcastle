import { useState } from 'react'
import type { RouteHome, RoutePiece } from '@runcastle/core'
import { BARE_BUTTON, BranchMenu, Button, cx, IconButton } from '../../../ui'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '../../../ui/select'
import { IconCheck, IconChevronRight, IconPlus, IconSparkle, IconStop, IconUndo, IconX } from '../../../icons'
import type { EpicColor, EpicIconId } from '../../../lib/epic-look'
import { isMacLike } from '../../../lib/platform'
import { Markdown } from '../../Markdown'
import { EpicGlyph } from '../../SidebarEpics'
import { DOCK } from './AskDock'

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
      className={cx('rounded-md transition-colors duration-(--dur-1) ease-app', open ? 'bg-fill' : 'hover:bg-fill')}
    >
      <div className="flex min-w-0 items-center gap-3 py-2.5 pr-1 pl-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={cx(BARE_BUTTON, 'flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-left')}
        >
          <IconChevronRight
            size={16}
            className={cx('mt-0.5 shrink-0 text-icon transition-transform duration-(--dur-1) ease-app', open && 'rotate-90')}
          />
          <span className="flex min-w-0 flex-col gap-1">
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
        <div className="flex animate-fade-in flex-col gap-1.5 pr-4 pb-3 pl-8">{sent}</div>
      )}
    </div>
  )
}

/** The branch new work on this card starts from and merges back to, and what the menu offers. */
export interface RouteBranch {
  /** The project's branch for new work, or null while the human owes a pick. */
  value: string | null
  /** A remembered branch this repo no longer has: a pick is owed. */
  gone?: string
  /** Every local branch, or undefined while the list is in flight. */
  branches: string[] | undefined
  /** Branches only a remote has, as `origin/<name>`: accepting one makes its local branch. */
  remoteBranches?: string[]
  /** The repo's main line. */
  detected?: string
  /** The branch the human's checkout is on, when it is one a human works on. */
  checkout?: string
  /** The menu is opening: read the branches again. */
  onOpen?: () => void
  /** The remote is being asked for newer branches. */
  checking?: boolean
}

/** Whether a card starts new work: a new epic or a quick feature. Only then does a branch matter. */
export function startsWork(pieces: readonly RoutePiece[], homes: Readonly<Record<string, RouteHome>>): boolean {
  return pieces.some((p) => {
    const kind = (homes[p.id] ?? p.home).kind
    return kind === 'new' || kind === 'quick'
  })
}

/**
 * The card's branch (you-choose-the-branch-when-work-starts decisions 1, 5, 9,
 * 12): `from dev`, a menu beside the accept button it is an argument to, as a
 * draft's Start has. While a pick is owed it reads "Pick a branch" in the
 * warning colour and the card cannot be accepted.
 */
function RouteBranchMenu({ branch, value, onPick }: { branch: RouteBranch; value: string | null; onPick: (b: string) => void }) {
  // Work merges back to the local branch a remote pick makes.
  const local = value && branch.remoteBranches?.includes(value) ? value.replace(/^[^/]+\//, '') : value
  return (
    <span
      data-route-branch
      className="flex min-w-0 shrink items-center"
      title={value ? `Starts from ${value}, merges back to ${local}` : branch.gone ? `${branch.gone} no longer exists` : 'Pick the branch this starts from and merges back to'}
    >
      <BranchMenu
        prefix="from"
        size="sm"
        {...(value ? {} : { label: branch.gone ? `${branch.gone} is gone. Pick a branch` : 'Pick a branch' })}
        value={value}
        branches={branch.branches}
        {...(branch.remoteBranches ? { remoteBranches: branch.remoteBranches } : {})}
        {...(branch.onOpen ? { onOpen: branch.onOpen } : {})}
        checking={branch.checking ?? false}
        {...(branch.detected ? { detected: branch.detected } : {})}
        checkout={branch.checkout ?? ''}
        missing={!value}
        onPick={onPick}
      />
    </span>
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
  starting = false,
  onStop,
  branch,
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
  /**
   * It starts by itself once the agent's turn ends (a-one-piece-routing-starts-without-a-click):
   * nothing on it can be changed, and Accept reads "Starting…".
   */
  starting?: boolean
  /** Call a card that starts by itself off before it starts: stops the agent's turn, and the ordinary card comes back. */
  onStop?: () => void
  /** The branch new work starts from; the line shows only when a row starts new work. */
  branch?: RouteBranch
  /** Accept: the homes the human changed, by piece id, and the branch new work starts from. */
  onRoute: (homes: Record<string, RouteHome>, branch?: string) => void
  /** Words for the agent instead: "put the second one in Billing". */
  onSay: (words: string) => void
}) {
  const [homes, setHomes] = useState<Record<string, RouteHome>>(() => Object.fromEntries(pieces.map((p) => [p.id, p.home])))
  const [open, setOpen] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const branchLine = branch !== undefined && startsWork(pieces, homes)
  const from = branchLine ? (picked ?? branch.value) : null
  // A card that starts new work with no branch chosen cannot be accepted.
  const owed = branchLine && !from
  const accept = () => {
    if (routing || starting || owed) return
    if (from) onRoute(changedHomes(pieces, homes), from)
    else onRoute(changedHomes(pieces, homes))
  }
  const n = pieces.length
  const mac = typeof navigator !== 'undefined' && isMacLike(navigator.platform, navigator.userAgent)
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
      <div className="flex flex-col px-2 pt-4 pb-2">
        <span className="mb-3 flex items-center gap-2 px-2 text-base font-medium text-text">
          <IconSparkle size={16} className="shrink-0 text-icon" />
          {n === 1 ? 'Here’s where I’d send it' : notes ? `Where each of your ${n} notes goes` : `Where each of the ${n} pieces goes`}
        </span>
        <div inert={starting} className="flex max-h-[46vh] min-h-0 flex-col gap-1 overflow-y-auto">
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
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border py-3 pr-3 pl-4">
        <input
          disabled={starting}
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
          className="h-7 min-w-56 flex-1 border-0 bg-transparent p-0 font-sans text-sm text-text outline-none placeholder:text-text-tertiary"
        />
        <div className="ml-auto flex min-w-0 items-center gap-3">
          {starting && onStop && (
            <Button variant="secondary" size="sm" icon={<IconStop />} onClick={onStop}>
              Stop
            </Button>
          )}
          {branchLine && !starting && <RouteBranchMenu branch={branch} value={from} onPick={setPicked} />}
          <Button variant="primary" size="sm" icon={<IconCheck />} loading={routing || starting} disabled={owed} title={`${mac ? '⌘' : 'Ctrl'} Enter`} onClick={accept}>
            {starting ? 'Starting…' : routeLabel(pieces, homes)}
          </Button>
        </div>
      </div>
    </div>
  )
}
