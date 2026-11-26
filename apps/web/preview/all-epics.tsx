import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { ConversationsPage, type EpicShelf } from '../src/components/project/ConversationsPage'
import { DeleteEpicsDialog } from '../src/components/DeleteEpicsDialog'
import { IconArchive, IconDoc, IconTrash, IconUndo } from '../src/icons'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { now } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'
import { blockedReason, epics } from './close-epics-data'

/**
 * The All epics page with close and delete (docs/features/close-and-delete-epics
 * decisions 3, 4, 5, 7, 9): the real page over 15 open and 90 closed epics.
 * Close, reopen and delete work here on the sample, so the cleanup can be felt;
 * rows open nothing.
 *
 * States: ?state=open | closed | cleanup | delete | delete-one | narrow.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}

type StateKey = 'open' | 'closed' | 'cleanup' | 'delete' | 'delete-one' | 'narrow'

const S = epics()
const open = S.chats.filter((t) => t.closedAt === undefined)
const closed = S.chats.filter((t) => t.closedAt !== undefined)
const allOpen = S.chats.map(({ closedAt: _, ...t }) => t)
// The cleanup: everything idle and older than a week, ticked.
const stale = allOpen.filter((t) => !blockedReason(t, S) && now - t.updatedAt > 7 * 24 * 3_600_000).map((t) => t.id)

const STATES: {
  key: StateKey
  label: string
  hint: string
  chats: ThreadEntry[]
  shelf: EpicShelf
  selection?: string[]
  dialog?: string[]
  width?: number
}[] = [
  { key: 'open', label: 'Open', hint: 'What "All N epics" opens: the open ones. Hover a row for its "…": Rename, Colour and icon, Export, Close epic, Delete epic….', chats: S.chats, shelf: 'open' },
  { key: 'closed', label: 'Closed', hint: 'The switch on Closed: dimmed, grouped by when each was closed. "…" reads Reopen epic.', chats: S.chats, shelf: 'closed' },
  {
    key: 'cleanup',
    label: 'First cleanup',
    hint: 'Today, before anything is closed: no switch yet. Select, every idle one older than a week ticked; the working ones are greyed with why. Close moves them to Closed.',
    chats: allOpen,
    shelf: 'open',
    selection: stale,
  },
  { key: 'delete', label: 'Delete several', hint: 'Delete… from the bar over 12 closed epics: once, with the totals, no typing.', chats: S.chats, shelf: 'closed', selection: closed.slice(0, 12).map((t) => t.id), dialog: closed.slice(0, 12).map((t) => t.id) },
  { key: 'delete-one', label: 'Delete one', hint: 'Delete epic… from one row\'s "…": the same dialog, for one.', chats: S.chats, shelf: 'open', dialog: [open.find((t) => t.title === 'Billing Export')!.id] },
  { key: 'narrow', label: 'Narrow', hint: 'A 640px panel, selecting: the dates sit over their rows; a greyed row shows its reason where the time was; under 560px only on hover.', chats: allOpen, shelf: 'open', selection: stale.slice(0, 5), width: 640 },
]

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [chats, setChats] = useState<ThreadEntry[]>(s.chats)
  const [dialog, setDialog] = useState<string[] | null>(s.dialog ?? null)
  const go = (next: StateKey) => {
    const n = STATES.find((x) => x.key === next)!
    setState(next)
    setChats(n.chats)
    setDialog(n.dialog ?? null)
    writeState(next)
  }
  const close = (ids: string[]) => setChats((cs) => cs.map((t) => (ids.includes(t.id) ? { ...t, closedAt: Date.now() } : t)))
  const reopen = (ids: string[]) => setChats((cs) => cs.map(({ closedAt, ...t }) => (ids.includes(t.id) ? t : { ...t, ...(closedAt !== undefined ? { closedAt } : {}) })))
  const actionsFor = (t: ThreadEntry): FeatureAction[] => {
    const blocked = blockedReason(t, S)
    const isClosed = t.closedAt !== undefined
    return [
      { key: 'rename', label: 'Rename…', onSelect: noop },
      { key: 'look', label: 'Colour and icon…', onSelect: noop },
      { key: 'export', label: 'Export as Markdown', icon: <IconDoc />, onSelect: noop, ruleAfter: true },
      isClosed
        ? { key: 'reopen', label: 'Reopen epic', icon: <IconUndo />, onSelect: () => reopen([t.id]) }
        : { key: 'close', label: 'Close epic', icon: <IconArchive />, onSelect: () => close([t.id]), ...(blocked ? { disabled: blocked } : {}) },
      { key: 'delete', label: 'Delete epic…', icon: <IconTrash />, danger: true, onSelect: () => setDialog([t.id]), ...(blocked ? { disabled: blocked } : {}) },
    ]
  }
  const picked = dialog ? chats.filter((t) => dialog.includes(t.id)) : []
  const sum = (k: 'drafts' | 'shipped') => picked.reduce((n, t) => n + (S.counts.get(t.id)?.[k] ?? 0), 0)
  return (
    <div className="flex h-dvh justify-center bg-canvas p-2">
      <section
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface"
        style={s.width ? { maxWidth: s.width } : undefined}
      >
        <ConversationsPage
          key={state}
          threads={chats}
          onOpen={noop}
          now={now}
          actionsFor={actionsFor}
          blockedFor={(t) => blockedReason(t, S)}
          bulk={{ close, reopen, delete: (ids) => setDialog(ids) }}
          defaultShelf={s.shelf}
          {...(s.selection ? { defaultSelection: s.selection } : {})}
        />
      </section>
      {dialog && (
        <DeleteEpicsDialog
          titles={picked.map((t) => t.title)}
          drafts={sum('drafts')}
          shipped={sum('shipped')}
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setChats((cs) => cs.filter((t) => !dialog.includes(t.id)))
            setDialog(null)
          }}
        />
      )}
      <StatesPanel states={STATES} state={state} onPick={go} />
    </div>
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
