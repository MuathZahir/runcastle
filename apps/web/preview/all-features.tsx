import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { AllFeaturesPage, type FeatureShelf } from '../src/components/project/AllFeaturesPage'
import { IconArchive, IconTrash, IconUndo } from '../src/icons'
import type { FeatureListItem } from '../src/lib/api'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { project } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'

/**
 * The All features page (docs/features/epics-hold-their-own-work decisions 2,
 * 5, 7): where the Backlog, Shipped and Archived shelves went. The real page
 * over the sample project at the human's size: 245 shipped, the drafts of
 * every epic and those of none, 5 archived. Rows open nothing here.
 *
 * States: ?state=backlog | shipped | narrowed | archived | empty | loading | narrow.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}

type StateKey = 'backlog' | 'shipped' | 'narrowed' | 'archived' | 'empty' | 'loading' | 'narrow'

const P = project()
const billing = P.chats.find((t) => t.title === 'Billing Export')!.id
const sidebarCut = P.chats.find((t) => t.title === 'Sidebar Cut')!.id

const STATES: { key: StateKey; label: string; hint: string; shelf: FeatureShelf; epic: string | null; width?: number; pending?: boolean }[] = [
  { key: 'backlog', label: 'Backlog', hint: 'What the "All features" row opens: every draft, of every epic and of none, newest moved first.', shelf: 'backlog', epic: null },
  { key: 'shipped', label: 'Shipped', hint: '245 shipped, grouped by when they merged; the filter matches titles and epic names.', shelf: 'shipped', epic: null },
  { key: 'narrowed', label: 'One epic', hint: 'Billing Export\'s "28 shipped" pressed in the sidebar: Shipped, narrowed to that epic. × clears it.', shelf: 'shipped', epic: billing },
  { key: 'archived', label: 'Archived', hint: 'The five archived; "…" restores or deletes one.', shelf: 'archived', epic: null },
  { key: 'empty', label: 'Empty', hint: 'An epic with nothing on this shelf: Sidebar Cut has no drafts.', shelf: 'backlog', epic: sidebarCut },
  { key: 'loading', label: 'Loading', hint: 'The first fetch, before the list arrives.', shelf: 'backlog', epic: null, pending: true },
  { key: 'narrow', label: 'Narrow', hint: 'A 640px panel: the dates sit over their rows and the epic names give way first.', shelf: 'shipped', epic: null, width: 640 },
]

const actionsFor = (f: FeatureListItem): FeatureAction[] =>
  f.status === 'archived'
    ? [
        { key: 'unarchive', label: 'Restore', icon: <IconUndo />, onSelect: noop },
        { key: 'delete', label: 'Delete…', icon: <IconTrash />, onSelect: noop, danger: true },
      ]
    : f.status === 'draft'
      ? [
          { key: 'copy-link', label: 'Copy link', onSelect: noop },
          { key: 'archive', label: 'Archive', icon: <IconArchive />, onSelect: noop },
        ]
      : [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [shelf, setShelf] = useState<FeatureShelf>(s.shelf)
  const [epic, setEpic] = useState<string | null>(s.epic)
  const go = (next: StateKey) => {
    const n = STATES.find((x) => x.key === next)!
    setState(next)
    setShelf(n.shelf)
    setEpic(n.epic)
    writeState(next)
  }
  return (
    <div className="flex h-dvh justify-center bg-canvas p-2">
      <section
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface"
        style={s.width ? { maxWidth: s.width } : undefined}
      >
        <AllFeaturesPage
          key={state}
          features={P.features}
          chats={P.chats}
          pending={!!s.pending}
          shelf={shelf}
          onShelf={setShelf}
          epicId={epic}
          onEpic={setEpic}
          onOpen={noop}
          actionsFor={actionsFor}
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
