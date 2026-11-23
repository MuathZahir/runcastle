import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx, IconButton } from '../src/ui'
import { CollapseSidebarButton } from '../src/components/Frame'
import { AllFeaturesRow, SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { EpicGlyph, SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { IconArchive, IconDoc, IconList, IconMore, IconPanelRight, IconPencil, IconSearch } from '../src/icons'
import { EpicIcon } from '../src/lib/epic-look'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { project, sidebarEpics, TOTAL_EPICS } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'

/**
 * Epics hold their own work (docs/features/epics-hold-their-own-work): the
 * sidebar column with no shelves. Each epic carries "2 parked · 3 shipped": a
 * busy card in a foot line under its features, an idle slim row in its facts.
 * "2 parked" opens that epic's drafts in place; "3 shipped" and "N more in All
 * features" open the All features page (shown here as the panel's words). The
 * shelves are one "All features" row under the epic list. The real rail, head,
 * epic list and row, over the sample project.
 *
 * States: ?state=closed | working-open | many-parked | billing-open | narrow | page-open | phone.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const SIDEBAR_W = 400

type StateKey = 'closed' | 'working-open' | 'many-parked' | 'billing-open' | 'narrow' | 'page-open' | 'phone'

const P = project()
const byTitle = (title: string) => P.chats.find((t) => t.title === title)!.id

type Open = [title: string, drawer: 'motion' | 'parked']

/** Each state: which epics have which drawer open, and how wide the sidebar is. */
const STATES: { key: StateKey; label: string; hint: string; open: Open[]; width?: number }[] = [
  {
    key: 'closed',
    label: 'All shut',
    hint: 'A fresh browser: every drawer shut. Each busy card ends in its tray, "2 working · 9 parked · 30 shipped"; idle rows carry the same marks, counts only.',
    open: [],
  },
  {
    key: 'working-open',
    label: 'Working open',
    hint: 'The working token pressed on Worker Handoff Visibility: the features in motion open above the tray, the token lit.',
    open: [['Worker Handoff Visibility', 'motion']],
  },
  {
    key: 'many-parked',
    label: 'Parked open',
    hint: 'Worker Handoff Visibility has nine parked: five show with the dashed ring, then "4 more in All features".',
    open: [['Worker Handoff Visibility', 'parked']],
  },
  {
    key: 'billing-open',
    label: 'Idle epic parked',
    hint: 'The parked mark pressed on Billing Export, an epic at rest: its drafts open under the slim row, in the same card.',
    open: [['Billing Export', 'parked']],
  },
  {
    key: 'narrow',
    label: 'Default width',
    hint: 'The sidebar at its default 248px: the tokens drop their words and keep mark and count; the hover says the rest.',
    open: [['Agent Status Display', 'parked']],
    width: 248,
  },
  {
    key: 'page-open',
    label: 'All features open',
    hint: 'The All features page in front: its row is lit, where the three shelves were.',
    open: [],
  },
  { key: 'phone', label: 'Phone', hint: 'The phone list at 390px, Billing Export opened.', open: [['Billing Export', 'parked']] },
]

/** Set the remembered drawers for a state before the list reads them. */
function seedFolds(state: StateKey) {
  for (const t of P.chats) {
    localStorage.removeItem(`runcastle.sidebar.epicDrawer:${t.id}`)
    localStorage.removeItem(`runcastle.sidebar.epicOpen:${t.id}`)
    localStorage.removeItem(`runcastle.sidebar.parkedOpen:${t.id}`)
  }
  for (const [title, drawer] of STATES.find((s) => s.key === state)!.open)
    localStorage.setItem(`runcastle.sidebar.epicDrawer:${byTitle(title)}`, drawer)
}

const featureActions = (f: FeatureListItem): FeatureAction[] =>
  f.status === 'draft'
    ? [
        { key: 'copy-link', label: 'Copy link', onSelect: noop },
        { key: 'archive', label: 'Archive', icon: <IconArchive />, onSelect: noop },
      ]
    : [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]
const epicActions = (): FeatureAction[] => [
  { key: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: noop },
  { key: 'look', label: 'Colour and icon…', icon: <EpicIcon icon="palette" size={14} />, onSelect: noop },
  { key: 'export', label: 'Export as Markdown', icon: <IconDoc />, onSelect: noop },
]

function useRail(): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle', initials: 'R', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: true, shortcut: 2 },
        { id: 'proj_3', name: 'tiny-notes', initials: 'TN', needsYou: false, shortcut: 3 },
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

/** Where a click would go: the panel says so, since the page is a dead end. */
type Went = { kind: 'epic'; chat: ThreadEntry } | { kind: 'feature'; f: FeatureListItem } | { kind: 'page'; words: string }

function DesignSidebar({ phone, pageOpen, onGo }: { phone: boolean; pageOpen: boolean; onGo: (w: Went) => void }) {
  const theme = useTheme()
  const { epics, other } = sidebarEpics(P)
  const chatOf = (id: string) => P.chats.find((t) => t.id === id)!
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      {phone && <PhoneRail />}
      <SidebarHead name="runcastle" phone={phone}>
        {!phone && (
          <>
            <IconButton label="Search or jump to" kbd={shortcut('K')} size="sm" icon={<IconSearch />} tooltipSide="bottom" />
            <IconButton label="Create" size="sm" icon={<IconPencil />} tooltipSide="bottom" />
            <CollapseSidebarButton />
          </>
        )}
      </SidebarHead>
      <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
        <SidebarEpics
          epics={epics}
          other={other}
          total={TOTAL_EPICS}
          currentChat={phone || pageOpen ? null : byTitle('Worker Handoff Visibility')}
          currentFeature={null}
          onOpenEpic={(id) => onGo({ kind: 'epic', chat: chatOf(id) })}
          onSelectFeature={(id) => onGo({ kind: 'feature', f: P.features.find((f) => f.id === id)! })}
          onAllEpics={() => onGo({ kind: 'page', words: 'All epics' })}
          {...(phone ? {} : { epicActions })}
          featureActions={featureActions}
          onNewEpic={noop}
          onShipped={(id) => onGo({ kind: 'page', words: `All features · Shipped · ${chatOf(id).title}` })}
          onMoreParked={(id) => onGo({ kind: 'page', words: `All features · Backlog · ${chatOf(id).title}` })}
          now={Date.now()}
        />
        <div className="flex flex-col">
          <AllFeaturesRow icon={<IconList />} current={pageOpen} onOpen={() => onGo({ kind: 'page', words: 'All features · Backlog' })} />
        </div>
      </div>
      {!phone && (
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
      )}
    </nav>
  )
}

/** The panel stand-in: what the last click would open. */
function Panel({ went }: { went: Went | null }) {
  return (
    <section className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle px-3 text-sm text-text-secondary">
        {went?.kind === 'epic' && <EpicGlyph small color={went.chat.color} icon={went.chat.icon} />}
        <span className="truncate">
          {went?.kind === 'epic' ? went.chat.title : went?.kind === 'feature' ? went.f.title : went?.kind === 'page' ? went.words : 'Worker Handoff Visibility'}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <IconButton size="md" label="More" icon={<IconMore />} />
          <IconButton size="md" label="Panel" icon={<IconPanelRight />} />
        </span>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-1 px-8 text-center text-sm text-pretty text-text-tertiary">
        {went?.kind === 'page' ? (
          <>
            <span className="text-text-secondary">Opens {went.words}</span>
            <span>The page itself is the All features design.</span>
          </>
        ) : went?.kind === 'feature' ? (
          'The feature’s page'
        ) : (
          'The epic’s chat'
        )}
      </div>
    </section>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => {
    const s = stateFromAddress(STATES)
    seedFolds(s)
    return s
  })
  const [went, setWent] = useState<Went | null>(null)
  const isPhone = useIsPhone()
  const rail = useRail()
  const go = (next: StateKey) => {
    seedFolds(next)
    setState(next)
    setWent(null)
    writeState(next)
  }
  const pageOpen = state === 'page-open' || went?.kind === 'page'
  const phoneFrame = state === 'phone' || isPhone
  return (
    <ProjectRailContext.Provider value={rail}>
      {phoneFrame ? (
        <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
          <div
            className={cx('flex h-full flex-col overflow-hidden bg-canvas', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
            style={{ width: isPhone ? '100%' : 390 }}
          >
            <DesignSidebar key={state} phone pageOpen={false} onGo={setWent} />
          </div>
        </div>
      ) : (
        <div className="flex h-dvh bg-canvas">
          <div className="relative isolate flex h-full shrink-0">
            <SidebarBackdrop />
            <DesktopRail />
            <SidebarBackdropDrawn.Provider value>
              <div className="flex h-full shrink-0 flex-col" style={{ width: STATES.find((x) => x.key === state)!.width ?? SIDEBAR_W }}>
                <DesignSidebar key={state} phone={false} pageOpen={pageOpen} onGo={setWent} />
              </div>
            </SidebarBackdropDrawn.Provider>
          </div>
          <Panel went={state === 'page-open' && !went ? { kind: 'page', words: 'All features · Backlog' } : went} />
        </div>
      )}
      <StatesPanel states={STATES} state={state} onPick={go} />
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
