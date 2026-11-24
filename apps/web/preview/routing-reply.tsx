import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { BARE_BUTTON, Button, cx, IconButton, Kbd } from '../src/ui'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '../src/ui/select'
import { EpicGlyph } from '../src/components/SidebarEpics'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { DOCK } from '../src/components/chat/thread/AskDock'
import { INSET, WELL } from '../src/components/chat/thread/surfaces'
import {
  IconCheck,
  IconChevronRight,
  IconList,
  IconMore,
  IconPanelRight,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSparkle,
  IconUndo,
  IconX,
} from '../src/icons'
import { CollapseSidebarButton } from '../src/components/Frame'
import { AllFeaturesRow, SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { shortcut } from '../src/lib/platform'
import type { ThreadEntry, ThreadItem } from '../src/lib/chat-thread'
import type { EpicColor, EpicIconId } from '../src/lib/epic-look'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { now, TOTAL_EPICS, type Project } from './epics-hold-work-data'
import { lone, sidebarGroups, withLone } from './lone-features-data'
import { renderAsk } from './new-ask-box'
import { DoorStyles, EMPTY_DRAFT, NewScreen, toAttachments, type Door, type NewDraft } from './new-door'

/**
 * New work finds its own home, decision 11: the New chat's agent proposes
 * where the work goes as a card, one row per piece of work. A row opens to
 * show what will be sent; its picker moves it to any open epic, a quick
 * feature or a new epic. Accept routes every row at once. Decision 12: notes
 * triage is the same card, one row per note.
 *
 * After accepting: one place, and you land there; several, and you land on a
 * fresh New screen with a pop-up of where each went, the places glowing in the
 * sidebar. The New chat closes.
 *
 * States: ?state=one | split | notes.
 */

applyStoredTheme()
installSilentEventSource()

// ---- homes ----

type Epic = { id: string; title: string; color: EpicColor; icon: EpicIconId; doing: string }

const EPICS: Epic[] = [
  { id: 'sidebar', title: 'Sidebar Cut', color: 'violet', icon: 'layout', doing: 'Reworking the sidebar list and search' },
  { id: 'status', title: 'Agent Status Display', color: 'rose', icon: 'bot', doing: 'What the header says while agents work' },
  { id: 'handoff', title: 'Worker Handoff Visibility', color: 'teal', icon: 'workflow', doing: 'Showing what workers hand back' },
  { id: 'tour', title: 'Onboarding Tour', color: 'blue', icon: 'compass', doing: 'The first-run tour’s steps' },
  { id: 'billing', title: 'Billing Export', color: 'amber', icon: 'credit-card', doing: 'Exporting usage as invoices' },
  { id: 'rail', title: 'Epic Rail Polish', color: 'green', icon: 'palette', doing: 'The rail’s colours and icons' },
]

/** Where a row goes: `epic:<id>`, `quick`, `new`, or `dismiss` (a note only). */
type HomeKey = string

const epicOf = (home: HomeKey) => EPICS.find((e) => `epic:${e.id}` === home)

function homeName(home: HomeKey, newEpic?: string): string {
  const epic = epicOf(home)
  if (epic) return epic.title
  if (home === 'quick') return 'Quick feature'
  if (home === 'new') return newEpic ? `New epic: ${newEpic}` : 'New epic'
  return 'Dismiss note'
}

function HomeMark({ home, large = false }: { home: HomeKey; large?: boolean }) {
  const epic = epicOf(home)
  if (epic) return <EpicGlyph small={!large} color={epic.color} icon={epic.icon} />
  const box = cx('grid shrink-0 place-items-center rounded-sm text-icon', large ? 'size-5' : 'size-4')
  if (home === 'quick')
    return (
      <span className={box}>
        <span className={cx('rounded-full border-[1.5px] border-current', large ? 'size-2.5' : 'size-2')} />
      </span>
    )
  if (home === 'new')
    return (
      <span className={cx(box, 'border border-dashed border-border-strong')}>
        <IconPlus size={large ? 12 : 10} />
      </span>
    )
  return (
    <span className={box}>
      <IconX size={large ? 13 : 11} />
    </span>
  )
}

/** The row's picker: every open epic, then a quick feature or a new epic. */
function HomePicker({ value, onChange, note, newEpic }: { value: HomeKey; onChange: (h: HomeKey) => void; note: boolean; newEpic?: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger marked="sm" aria-label={`Goes to ${homeName(value, newEpic)}`} className="max-w-56">
        <HomeMark home={value} />
        <span className="truncate">{homeName(value, newEpic)}</span>
      </SelectTrigger>
      <SelectContent align="end" className="w-72">
        <SelectGroup>
          <SelectLabel>Open epics</SelectLabel>
          {EPICS.map((e) => (
            <SelectItem key={e.id} value={`epic:${e.id}`} mark={<HomeMark home={`epic:${e.id}`} large />} description={e.doing}>
              {e.title}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectGroup>
          <SelectLabel>Or</SelectLabel>
          <SelectItem value="quick" mark={<HomeMark home="quick" large />} description="One feature, no epic">
            Quick feature
          </SelectItem>
          <SelectItem value="new" mark={<HomeMark home="new" large />} description="Its own epic, cut into features">
            New epic
          </SelectItem>
          {note && (
            <SelectItem value="dismiss" mark={<HomeMark home="dismiss" large />} description="Nothing to build">
              Dismiss note
            </SelectItem>
          )}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

// ---- pieces ----

type Piece = {
  id: string
  /** The agent's short name for this piece. */
  title: string
  /** Why the agent picked its home, one line. */
  why: string
  /** The human's own words for it: what an epic receives as their message. */
  words: string
  /** The brief a quick feature would start with. */
  brief: string
  /** The name a new epic would take. */
  epicName: string
  home: HomeKey
}

type StateKey = 'one' | 'split' | 'notes'

const SLUGS: Piece = {
  id: 'slugs',
  title: 'Sidebar search matches slugs',
  why: 'Sidebar Cut is reworking the rows search looks through.',
  words: 'The sidebar search should also match feature slugs, not just titles. I keep typing the branch name and getting nothing.',
  brief: 'Sidebar search also matches a feature’s slug and branch name, not just its title. Same ranking: a title match still comes first.',
  epicName: 'Sidebar Search',
  home: 'epic:sidebar',
}
const TYPOS: Piece = {
  id: 'typos',
  title: 'Fix the settings typos',
  why: 'One small change, and no open epic is about settings.',
  words: 'Settings page has typos: "Recieve notifications" and "Seperate worktrees".',
  brief: 'Fix "Recieve notifications" and "Seperate worktrees" on the settings page. Nothing else on the page changes.',
  epicName: 'Settings Copy',
  home: 'quick',
}
const SHARED: Piece = {
  id: 'shared',
  title: 'Shared projects',
  why: 'Invites, roles, and who is where each need their own work. No open epic covers it.',
  words:
    'Let people work on one project together: invite someone by email, give them a role (can drive, can only read), and show who is in which chat.',
  brief: 'Invite people to a project by email, with a role each, and show who is in which chat.',
  epicName: 'Shared Projects',
  home: 'new',
}

const note = (id: string, title: string, words: string, home: HomeKey, why: string, brief = words, epicName = title): Piece => ({
  id,
  title,
  why,
  words,
  brief,
  epicName,
  home,
})

const NOTES: Piece[] = [
  note(
    'n1',
    'Header says “Working” with no name',
    'header just says Working while a worker runs — which one??',
    'epic:status',
    'Agent Status Display is settling what the header says.',
  ),
  note(
    'n2',
    'Handoff summary cut off',
    'worker handoff summary gets cut off after 2 lines on the card, can’t read the end',
    'epic:handoff',
    'Worker Handoff Visibility owns the handoff card.',
  ),
  note(
    'n3',
    'Tour skips the drive step',
    'onboarding tour never shows the test drive, new people won’t find it',
    'epic:tour',
    'Onboarding Tour is choosing the tour’s steps.',
  ),
  note(
    'n4',
    'Rail colours too close',
    'violet and blue epics look the same on the rail in dark mode',
    'epic:rail',
    'Epic Rail Polish is tuning the rail’s colours.',
  ),
  note(
    'n5',
    'Copy link on note rows',
    'want a copy link on note rows like features have',
    'quick',
    'One small change, and no open epic is about notes.',
    'Note rows get a “Copy link” action, as feature rows have. It copies a link that opens the note in the inbox.',
  ),
  note('n6', 'Test note', 'test from phone', 'dismiss', 'A test of capture from the phone; nothing to build.'),
]

const STATES: { key: StateKey; label: string; hint: string; chat: string; asked: string; reply: string; pieces: Piece[]; notes?: boolean }[] = [
  {
    key: 'one',
    label: 'One piece',
    hint: 'One piece of work that fits an open epic. Accept sends it there and opens the epic.',
    chat: 'New',
    asked: SLUGS.words,
    reply: 'This fits **Sidebar Cut**, which is reworking the rows search looks through. Open the row to see what I’d send.',
    pieces: [SLUGS],
  },
  {
    key: 'split',
    label: 'Split three ways',
    hint: 'One message with three pieces of work, each to its own home. Accept routes all three and lands you on a fresh New screen.',
    chat: 'New',
    asked: `${SLUGS.words}\n\nAlso: ${TYPOS.words}\n\nAnd bigger, for later: ${SHARED.words}`,
    reply: 'That’s three separate pieces of work, so I’d send each one somewhere different.',
    pieces: [SLUGS, TYPOS, SHARED],
  },
  {
    key: 'notes',
    label: 'Notes triage',
    hint: '“Triage notes” opens a New chat with your six open notes: one row each. Accept routes them, marks each handled, and lands you on a fresh New screen.',
    chat: 'Triage notes',
    asked: 'Triage my 6 open notes.',
    reply: 'Four notes fit open epics, one is a small change on its own, and one is a test from your phone.',
    pieces: NOTES,
    notes: true,
  },
]

// ---- the card ----

function RouteRow({
  piece,
  home,
  onHome,
  open,
  onToggle,
  note: isNote,
}: {
  piece: Piece
  home: HomeKey
  onHome: (h: HomeKey) => void
  open: boolean
  onToggle: () => void
  note: boolean
}) {
  const changed = home !== piece.home
  const sent =
    home === 'quick' ? (
      <>
        <span className="text-xs text-text-tertiary">Starts a quick feature with this brief</span>
        <span className="text-sm text-text">{piece.brief}</span>
      </>
    ) : home === 'dismiss' ? (
      <>
        <span className="text-xs text-text-tertiary">The note is marked handled; nothing is built</span>
        <span className="text-sm text-text-secondary">“{piece.words}”</span>
      </>
    ) : (
      <>
        <span className="text-xs text-text-tertiary">
          {home === 'new' ? `Starts the epic “${piece.epicName}” with your words` : `Sent to ${homeName(home)} as your message`}
        </span>
        <span className="text-sm whitespace-pre-wrap text-text">{piece.words}</span>
      </>
    )
  return (
    <div className={cx('rounded-md transition-colors duration-(--dur-1) ease-app', open ? 'bg-surface-hover/60' : 'hover:bg-surface-hover')}>
      <div className="flex min-w-0 items-start gap-1.5 py-1.5 pr-1.5 pl-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className={cx(BARE_BUTTON, 'group/row flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 text-left')}
        >
          <IconChevronRight
            size={14}
            className={cx('mt-0.5 shrink-0 text-icon transition-transform duration-(--dur-1) ease-app', open && 'rotate-90')}
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span
              className={cx('text-sm font-medium', home === 'dismiss' ? 'text-text-tertiary line-through decoration-text-tertiary/60' : 'text-text')}
            >
              {piece.title}
            </span>
            <span className="text-xs text-text-tertiary">{changed ? 'You changed this' : piece.why}</span>
          </span>
        </button>
        <span className="flex shrink-0 items-center gap-0.5">
          {changed && <IconButton size="sm" label="Back to the suggestion" icon={<IconUndo />} onClick={() => onHome(piece.home)} />}
          <HomePicker value={home} onChange={onHome} note={isNote} newEpic={piece.epicName} />
        </span>
      </div>
      {open && (
        <div className="pr-2.5 pb-2.5" style={{ paddingLeft: 26 }}>
          <div className={cx(INSET, 'flex animate-fade-in flex-col gap-1 px-3 py-2.5')}>{sent}</div>
        </div>
      )}
    </div>
  )
}

function RoutingCard({
  pieces,
  notes,
  onAccept,
  onSay,
}: {
  pieces: Piece[]
  notes: boolean
  onAccept: (homes: Record<string, HomeKey>) => void
  onSay: (words: string) => void
}) {
  const [homes, setHomes] = useState<Record<string, HomeKey>>(() => Object.fromEntries(pieces.map((p) => [p.id, p.home])))
  const [open, setOpen] = useState<string | null>(pieces.length === 1 ? pieces[0]!.id : null)
  const [words, setWords] = useState('')
  const accept = () => onAccept(homes)
  const n = pieces.length
  return (
    <div
      role="group"
      aria-label="Where this goes"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) accept()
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
              home={homes[p.id]!}
              onHome={(h) => setHomes((all) => ({ ...all, [p.id]: h }))}
              open={open === p.id}
              onToggle={() => setOpen(open === p.id ? null : p.id)}
              note={notes}
            />
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-border-subtle py-2 pr-2 pl-4">
        <input
          value={words}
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
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-text-tertiary">
          <Kbd>⌘</Kbd> <Kbd>Enter</Kbd>
        </span>
        <Button variant="primary" size="sm" icon={<IconCheck />} onClick={accept}>
          {n === 1
            ? homes[pieces[0]!.id] === 'quick'
              ? 'Create it'
              : homes[pieces[0]!.id] === 'new'
                ? 'Start the epic'
                : 'Send it'
            : `Route all ${n}`}
        </Button>
      </div>
    </div>
  )
}

// ---- where things went ----

/** Where you can stand after routing: a fresh New screen, an epic's chat, or a feature's page. */
type Place = { kind: 'new' } | { kind: 'chat'; id: string } | { kind: 'feature'; id: string }

const placeKey = (p: Place) => (p.kind === 'new' ? 'new' : `${p.kind}:${p.id}`)
const newChatId = (p: Piece) => `chat_new_${p.id}`
const quickId = (p: Piece) => `lone_new_${p.id}`

function placeOf(p: Piece, home: HomeKey, chats: ThreadEntry[]): Place | null {
  const epic = epicOf(home)
  if (epic) return { kind: 'chat', id: chats.find((t) => t.title === epic.title)!.id }
  if (home === 'new') return { kind: 'chat', id: newChatId(p) }
  if (home === 'quick') return { kind: 'feature', id: quickId(p) }
  return null
}

/** The project as the sidebar shows it once the card is accepted: new epics and quick features in, receiving epics at work. */
function routedProject(pieces: Piece[], homes: Record<string, HomeKey> | null): Project {
  const P = withLone('mixed')
  if (!homes) return P
  const busy = new Set(pieces.map((p) => epicOf(homes[p.id]!)?.title))
  const chats = P.chats.map((t): ThreadEntry => (busy.has(t.title) ? { ...t, state: 'working' } : t))
  const born = pieces
    .filter((p) => homes[p.id] === 'new')
    .map((p): ThreadEntry => ({
      id: newChatId(p),
      title: p.epicName,
      role: 'project',
      state: 'working',
      createdAt: now,
      updatedAt: now,
      runtime: 'claude-code',
      epicNamed: true,
      need: null,
      color: 'blue',
      icon: 'rocket',
    }))
  const quick = pieces.filter((p) => homes[p.id] === 'quick').map((p) => lone(quickId(p), p.title, 'working', 0))
  return { chats: [...born, ...chats], features: [...quick, ...P.features] }
}

type Routed = { piece: Piece; home: HomeKey; place: Place | null }

/** The places that just got work glow twice in the sidebar, so you see where each one sits. */
function Flash({ places }: { places: Place[] }) {
  const sel = places
    .map((p) => (p.kind === 'chat' ? `.card:has(> [data-epic="${p.id}"])` : p.kind === 'feature' ? `[data-feature-row="${p.id}"]` : ''))
    .filter(Boolean)
    .join(',')
  if (!sel) return null
  return (
    <style>{`
@keyframes rrFlash { 0%, 100% { outline-color: transparent } 25%, 55% { outline-color: var(--color-accent) } }
${sel} { outline: 1.5px solid transparent; outline-offset: 1px; animation: rrFlash 1.4s ease-in-out 450ms 2 }
@media (prefers-reduced-motion: reduce) { ${sel} { animation: none } }
`}</style>
  )
}

/** The pop-up after routing to several places: one row per piece, each opening where it went. */
function RoutedPopup({ rows, notes, onOpen, onClose }: { rows: Routed[]; notes: boolean; onOpen: (p: Place) => void; onClose: () => void }) {
  const [hover, setHover] = useState(false)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (hover) return
    const t = setTimeout(() => close.current(), 10_000)
    return () => clearTimeout(t)
  }, [hover])
  const did = (r: Routed) => {
    const e = epicOf(r.home)
    return e ? `Sent to ${e.title}` : r.home === 'quick' ? 'Quick feature created' : r.home === 'new' ? 'Epic started' : 'Note dismissed'
  }
  return (
    <div
      role="status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="fixed right-4 bottom-28 z-[400] flex w-[360px] animate-toast-in flex-col gap-0.5 rounded-lg bg-surface-raised p-1.5 shadow-popover"
    >
      <div className="flex items-center gap-2 py-0.5 pr-0.5 pl-2">
        <IconCheck size={16} className="shrink-0 text-success" />
        <span className="text-sm text-text">{notes ? `${rows.length} notes routed` : `${rows.length} pieces routed`}</span>
        <span className="ml-auto">
          <IconButton size="sm" label="Close" icon={<IconX />} onClick={onClose} />
        </span>
      </div>
      {rows.map((r) => {
        const place = r.place
        return (
          <button
            key={r.piece.id}
            type="button"
            disabled={!place}
            onClick={() => place && onOpen(place)}
            className={cx(
              BARE_BUTTON,
              'group/row flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left',
              place ? 'cursor-pointer hover:bg-surface-hover' : 'cursor-default',
            )}
          >
            <HomeMark home={r.home} large />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx('truncate text-sm', place ? 'text-text' : 'text-text-tertiary')}>
                {r.home === 'new' ? r.piece.epicName : r.piece.title}
              </span>
              <span className="truncate text-xs text-text-tertiary">{did(r)}</span>
            </span>
            {place && (
              <IconChevronRight size={14} className="shrink-0 text-icon transition-transform duration-(--dur-1) group-hover/row:translate-x-0.5" />
            )}
          </button>
        )
      })}
    </div>
  )
}

// ---- the main area ----

function Main({ title, mark, children }: { title: string; mark?: ReactNode; children: ReactNode }) {
  return (
    <section className="my-2 mr-2 flex min-w-0 flex-1 animate-fade-in flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle px-3 text-sm text-text-secondary">
        {mark}
        <span className="truncate">{title}</span>
        <span className="ml-auto flex items-center gap-1">
          <IconButton size="md" label="More" icon={<IconMore />} />
          <IconButton size="md" label="Panel" icon={<IconPanelRight />} />
        </span>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  )
}

const looked: ThreadItem = {
  kind: 'work',
  id: 'w1',
  seconds: 5,
  steps: [{ kind: 'thought', id: 'th1', seconds: 3, text: 'Read the six open epics and what each is doing, then decide where each piece belongs.' }],
}

const live = (text: string): ThreadItem => ({
  kind: 'work',
  id: 'live',
  seconds: 0,
  live: true,
  steps: [{ kind: 'thought', id: 'lth', seconds: 2, text }],
})

/** A chat at work, with a composer under it. */
function WorkingChat({ items }: { items: ThreadItem[] }) {
  const [text, setText] = useState('')
  return (
    <ChatThread
      items={items}
      state="working"
      footer={<Composer value={text} onChange={setText} state="working" placeholder="Reply…" onSend={() => setText('')} onStop={() => {}} />}
    />
  )
}

/** The New chat with its card: nothing moves until you accept. */
function RoutingChat({ s, onAccept }: { s: (typeof STATES)[number]; onAccept: (homes: Record<string, HomeKey>) => void }) {
  const [said, setSaid] = useState<string[]>([])
  const items: ThreadItem[] = [
    { kind: 'user', id: 'u1', text: s.asked },
    looked,
    { kind: 'agent', id: 'a1', model: 'Opus 5.5', text: s.reply },
    ...said.map((w, i): ThreadItem => ({ kind: 'user', id: `s${i}`, text: w })),
  ]
  return (
    <Main title={s.chat}>
      <ChatThread
        items={items}
        state="waiting"
        footer={
          <div className="flex flex-col gap-1.5">
            <RoutingCard key={s.key} pieces={s.pieces} notes={!!s.notes} onAccept={onAccept} onSay={(w) => setSaid((all) => [...all, w])} />
            <span className="px-4 text-xs text-text-tertiary">Nothing moves until you accept</span>
          </div>
        }
      />
    </Main>
  )
}

// ---- the page ----

const noop = () => {}
const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]

function useRail(): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle', initials: 'R', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: true, shortcut: 2 },
      ],
      currentId,
      enter: setCurrent,
      goHome: () => setCurrent(null),
      open: noop,
      reorder: noop,
    }),
    [currentId],
  )
}

function DesignSidebar({ P, here, onGo, door }: { P: Project; here: Place; onGo: (p: Place) => void; door: Door }) {
  const theme = useTheme()
  const { epics, lone: quick } = sidebarGroups(P)
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      <SidebarHead name="runcastle" phone={false}>
        <IconButton label="Search or jump to" kbd={shortcut('K')} size="sm" icon={<IconSearch />} tooltipSide="bottom" />
        <IconButton label="Create" size="sm" icon={<IconPencil />} tooltipSide="bottom" />
        <CollapseSidebarButton />
      </SidebarHead>
      <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
        <SidebarEpics
          epics={epics}
          lone={quick}
          renderNew={renderAsk(epics, door)}
          total={TOTAL_EPICS}
          currentChat={here.kind === 'chat' ? here.id : null}
          currentFeature={here.kind === 'feature' ? here.id : null}
          onOpenEpic={(id) => onGo({ kind: 'chat', id })}
          onSelectFeature={(id) => onGo({ kind: 'feature', id })}
          onAllEpics={noop}
          featureActions={featureActions}
          onNewEpic={() => onGo({ kind: 'new' })}
          newEpicOpen={here.kind === 'new'}
          onShipped={noop}
          onMoreParked={noop}
          now={Date.now()}
        />
        <div className="flex flex-col">
          <AllFeaturesRow icon={<IconList />} current={false} onOpen={noop} />
        </div>
      </div>
      <div className="flex shrink-0 flex-col gap-2 pt-2">
        <SidebarStatusLine
          healthTone="success"
          healthTip="Server ok — live updates streaming"
          notify={{ state: 'on', title: '', onToggle: noop }}
          theme={theme.resolved}
          onToggleTheme={theme.toggle}
          onOpenSettings={noop}
        />
      </div>
    </nav>
  )
}

function DesignPanel({ state, onPick }: { state: StateKey; onPick: (s: StateKey) => void }) {
  const theme = useTheme()
  const [open, setOpen] = useState(true)
  const pill = (on: boolean) =>
    cx(
      'h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap',
      on ? 'bg-surface-selected text-text' : 'hover:bg-surface-hover hover:text-text-secondary',
    )
  if (!open)
    return (
      <button
        type="button"
        data-design-panel
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, top: 56, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  return (
    <div
      data-design-panel
      style={{ position: 'fixed', right: 12, top: 56, width: 240, zIndex: 1000 }}
      className="flex flex-col gap-1 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={() => setOpen(false)} className={cx(pill(false), 'ml-auto')}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATES.map((x) => (
          <button key={x.key} type="button" aria-pressed={x.key === state} onClick={() => onPick(x.key)} className={pill(x.key === state)}>
            {x.label}
          </button>
        ))}
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
      <p className="m-0 px-2 pb-0.5 leading-4">{STATES.find((x) => x.key === state)!.hint} Open a row, change its home, then accept.</p>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  useDesignReport(state)
  const s = STATES.find((x) => x.key === state)!
  const [homes, setHomes] = useState<Record<string, HomeKey> | null>(null)
  /** A place you opened yourself after the card: from the pop-up, the sidebar, or the Ask box. */
  const [opened, setOpened] = useState<Place | null>(null)
  const [popup, setPopup] = useState(false)
  const [draft, setDraft] = useState<NewDraft>(EMPTY_DRAFT)
  const rail = useRail()
  const P = useMemo(() => routedProject(s.pieces, homes), [s, homes])

  const routed: Routed[] = homes ? s.pieces.map((p) => ({ piece: p, home: homes[p.id]!, place: placeOf(p, homes[p.id]!, P.chats) })) : []
  const places = [...new Map(routed.flatMap((r) => (r.place ? [[placeKey(r.place), r.place] as const] : []))).values()]
  // One place: you land there. Several, or none: a fresh New screen, with the pop-up.
  const landing: Place | null = !homes ? null : places.length === 1 ? places[0]! : { kind: 'new' }
  const here: Place = opened ?? landing ?? { kind: 'new' }

  const reset = () => {
    setHomes(null)
    setOpened(null)
    setPopup(false)
    setDraft(EMPTY_DRAFT)
  }
  const accept = (h: Record<string, HomeKey>) => {
    setHomes(h)
    setPopup(new Set(Object.values(h)).size > 1 || s.pieces.length > 1)
  }
  const go = (p: Place) => {
    setOpened(p)
    setPopup(false)
    if (p.kind === 'new') setDraft(EMPTY_DRAFT)
  }
  const door: Door = {
    draft: draft.text,
    open: (seed, images) => {
      setDraft({ text: draft.text + seed, attachments: [...draft.attachments, ...toAttachments(images)], sent: null })
      setOpened({ kind: 'new' })
      setPopup(false)
    },
  }

  let main: ReactNode
  const onlyPiece = s.pieces.length === 1 ? s.pieces[0]! : null
  if (!homes && !opened) main = <RoutingChat s={s} onAccept={accept} />
  else if (here.kind === 'new')
    main = (
      <Main title="New">
        <NewScreen key={homes ? 'landed' : 'fresh'} draft={draft} setDraft={setDraft} />
      </Main>
    )
  else if (here.kind === 'feature') {
    const r = routed.find((x) => x.place && placeKey(x.place) === placeKey(here))
    const f = P.features.find((x) => x.id === here.id)
    main = (
      <Main title={f?.title ?? 'Feature'} mark={<HomeMark home="quick" />}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center text-sm text-pretty text-text-tertiary">
          <span>The quick feature’s page. Its lead starts from the brief you accepted:</span>
          {r && <span className={cx(INSET, 'max-w-[52ch] px-3 py-2.5 text-left text-text')}>{r.piece.brief}</span>}
          <span>Its Details link to the New chat it started in (“Where this started”).</span>
        </div>
      </Main>
    )
  } else {
    const chat = P.chats.find((t) => t.id === here.id)!
    const sent = routed.filter((r) => r.place && placeKey(r.place) === placeKey(here)).map((r) => r.piece)
    const born = chat.id.startsWith('chat_new_')
    // A lone new epic keeps the conversation: this New chat becomes the epic.
    const items: ThreadItem[] =
      born && onlyPiece
        ? [
            { kind: 'user', id: 'u1', text: s.asked },
            looked,
            { kind: 'agent', id: 'a1', model: 'Opus 5.5', text: s.reply },
            live(`Cutting “${chat.title}” into features.`),
          ]
        : born
          ? [...sent.map((p, i): ThreadItem => ({ kind: 'user', id: `e${i}`, text: p.words })), live(`Cutting “${chat.title}” into features.`)]
          : [
              ...(chat.title === 'Sidebar Cut'
                ? [
                    {
                      kind: 'agent',
                      id: 'e0',
                      model: 'Opus 5.5',
                      text: 'Both features are cut. “Sidebar rows by state” is building; “Search the sidebar” waits on it.',
                    } satisfies ThreadItem,
                  ]
                : []),
              ...sent.map((p, i): ThreadItem => ({ kind: 'user', id: `e${i}`, text: p.words })),
              ...(sent.length ? [live('Where does this fit among the features already cut?')] : []),
            ]
    main = (
      <Main key={chat.id} title={chat.title} mark={<EpicGlyph small color={chat.color ?? 'blue'} icon={chat.icon ?? 'rocket'} />}>
        {items.length ? (
          <WorkingChat items={items} />
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-text-tertiary">The epic’s chat</div>
        )}
      </Main>
    )
  }

  return (
    <ProjectRailContext.Provider value={rail}>
      <div className="flex h-dvh bg-canvas">
        <div className="relative isolate flex h-full shrink-0">
          <SidebarBackdrop />
          <DesktopRail />
          <SidebarBackdropDrawn.Provider value>
            <div className="flex h-full shrink-0 flex-col" style={{ width: 300 }}>
              <DesignSidebar key={state} P={P} here={here} onGo={go} door={door} />
            </div>
          </SidebarBackdropDrawn.Provider>
        </div>
        {main}
      </div>
      {homes && <Flash key={JSON.stringify(homes)} places={places} />}
      {homes && popup && <RoutedPopup rows={routed} notes={!!s.notes} onOpen={go} onClose={() => setPopup(false)} />}
      {homes || opened ? (
        <button
          type="button"
          onClick={reset}
          className="fixed top-3 left-1/2 z-[1000] -translate-x-1/2 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 py-1 font-mono text-xs text-text-tertiary shadow-popover"
        >
          Design · back to the card
        </button>
      ) : (
        <DesignPanel
          state={state}
          onPick={(next) => {
            reset()
            setState(next)
            writeState(next)
          }}
        />
      )}
      <DoorStyles />
    </ProjectRailContext.Provider>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
