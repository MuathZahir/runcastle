import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider, useToast } from '../src/lib/toast'
import { ConversationsPage } from '../src/components/project/ConversationsPage'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { EpicShelf } from '../src/lib/feature-ui/epic-shelf'
import { epicMenu } from '../src/components/epic-actions'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { now } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'
import { blockedReason, epics } from './close-epics-data'

/**
 * The All epics page once Complete replaces Close and Archive replaces Delete
 * (docs/features/an-epic-has-its-own-branch): the real page over 15 open, 50
 * completed and 40 archived epics. The switch is Open · Completed · Archived;
 * an archived row's "…" offers Unarchive epic; the bar completes or archives
 * on Open, reopens or archives on Completed, and unarchives on Archived.
 * Nothing deletes. Every action changes the sample; rows open nothing.
 *
 * States: ?state=open | completed | archived | select | narrow.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const DAY = 24 * 3_600_000

type StateKey = 'open' | 'completed' | 'archived' | 'select' | 'narrow'

const S = epics()
/** The forty oldest closed epics were archived a while after they were completed. */
const CHATS: ThreadEntry[] = (() => {
  const closed = S.chats.filter((t) => t.closedAt !== undefined)
  const archived = new Set(closed.slice(-40).map((t) => t.id))
  return S.chats.map((t, i) => (archived.has(t.id) ? { ...t, archivedAt: Math.min(now - DAY, t.closedAt! + ((i % 9) + 1) * DAY) } : t))
})()
const open = CHATS.filter((t) => t.closedAt === undefined)
// Everything idle and older than a week, ticked.
const stale = open.filter((t) => !blockedReason(t, S) && now - t.updatedAt > 7 * DAY).map((t) => t.id)

const STATES: { key: StateKey; label: string; hint: string; shelf: EpicShelf; selection?: string[]; width?: number }[] = [
  {
    key: 'open',
    label: 'Open',
    hint: 'What "All N epics" opens: the open ones. Hover a row for its "…": Rename, Colour and icon, Export, Complete epic, Archive epic — greyed with why on a busy one.',
    shelf: 'open',
  },
  { key: 'completed', label: 'Completed', hint: 'The switch on Completed: dimmed, grouped by when each was completed. "…" reads Reopen epic and Archive epic.', shelf: 'completed' },
  {
    key: 'archived',
    label: 'Archived',
    hint: 'The switch on Archived: hidden from the sidebar, everything kept, grouped by when each was archived. "…" offers Unarchive epic, nothing else.',
    shelf: 'archived',
  },
  {
    key: 'select',
    label: 'Select',
    hint: 'Select on Open, every idle one older than a week ticked; busy ones greyed with why. The bar: Archive, then Complete as the one primary. No Delete anywhere.',
    shelf: 'open',
    selection: stale,
  },
  {
    key: 'narrow',
    label: 'Narrow',
    hint: 'A 640px panel, selecting on Archived: the dates sit over their rows; the bar has only Unarchive.',
    shelf: 'archived',
    selection: CHATS.filter((t) => t.archivedAt !== undefined).slice(0, 4).map((t) => t.id),
    width: 640,
  },
]

function Page() {
  const toast = useToast()
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [chats, setChats] = useState<ThreadEntry[]>(CHATS)
  const go = (next: StateKey) => {
    setState(next)
    setChats(CHATS)
    writeState(next)
  }
  const change = (ids: string[], f: (t: ThreadEntry) => ThreadEntry) => setChats((cs) => cs.map((t) => (ids.includes(t.id) ? f(t) : t)))
  const many = (ids: string[]) => (ids.length === 1 ? chats.find((t) => t.id === ids[0])!.title : `${ids.length} epics`)
  const complete = (ids: string[]) => {
    change(ids, (t) => ({ ...t, closedAt: Date.now() }))
    toast.push(`${many(ids)} completed — the rest of their work merged to main`, 'success')
  }
  const reopen = (ids: string[]) => change(ids, ({ closedAt: _, ...t }) => t)
  const archive = (ids: string[]) => {
    change(ids, (t) => ({ ...t, archivedAt: Date.now() }))
    toast.push(`${many(ids)} archived — out of the sidebar, everything kept`)
  }
  const unarchive = (ids: string[]) => change(ids, ({ archivedAt: _, ...t }) => t)
  const actionsFor = (t: ThreadEntry) =>
    epicMenu(t, blockedReason(t, S), {
      rename: noop,
      look: noop,
      exportMarkdown: noop,
      complete: () => complete([t.id]),
      reopen: () => reopen([t.id]),
      archive: () => archive([t.id]),
      unarchive: () => unarchive([t.id]),
    })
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
          bulk={{ complete, reopen, archive, unarchive }}
          defaultShelf={s.shelf}
          {...(s.selection ? { defaultSelection: s.selection } : {})}
        />
      </section>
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
