import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx, IconButton, Switch } from '../src/ui'
import { CollapseSidebarButton } from '../src/components/Frame'
import { SidebarBackdrop, SidebarBackdropDrawn, SidebarBacklogRow, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { AllFeaturesPage, type FeatureShelf } from '../src/components/project/AllFeaturesPage'
import { PhoneChatBar } from '../src/components/phone/PhoneChatBar'
import { IconPencil, IconSearch } from '../src/icons'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { epicsFrom, isParked } from '../src/lib/feature-ui/epics'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'
import { now, type Project } from './epics-hold-work-data'
import { backlogProject, emptyBacklog } from './backlog-data'

/**
 * The Backlog (docs/features/a-backlog-you-can-see): its row in the sidebar,
 * pinned under the list, and the page it opens, parked features under the epic
 * they came from. The real components over the sample project; every door works
 * between the two.
 *
 * States: ?state=backlog | filtered | one-epic | shipped | elsewhere | empty | phone-list | phone-backlog.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}

type StateKey = 'backlog' | 'filtered' | 'one-epic' | 'shipped' | 'elsewhere' | 'empty' | 'phone-list' | 'phone-backlog'
type Went = { kind: 'page'; shelf: FeatureShelf; epicId: string | null } | { kind: 'epic'; id: string } | { kind: 'feature'; id: string } | { kind: 'words'; words: string }

const P = backlogProject()
const NONE = emptyBacklog()
const HANDOFF = P.chats.find((t) => t.title === 'Worker Handoff Visibility')!.id
const BACKLOG: Went = { kind: 'page', shelf: 'backlog', epicId: null }

const STATES: { key: StateKey; label: string; hint: string; start: Went | null; phone?: boolean; project?: Project; query?: string }[] = [
  { key: 'backlog', label: 'Backlog', hint: 'The Backlog row pressed. An epic’s name opens its chat; two of these epics are completed.', start: BACKLOG },
  { key: 'filtered', label: 'Filtered', hint: 'The filter matches a feature’s title or an epic’s name.', start: BACKLOG, query: 'phone' },
  { key: 'one-epic', label: 'One epic', hint: '“N more in All features” pressed on an epic’s card. × shows every epic again.', start: { kind: 'page', shelf: 'backlog', epicId: HANDOFF } },
  { key: 'shipped', label: 'Quick features pressed', hint: 'The “Quick features” heading now opens Shipped, so the Backlog row is the only door to the backlog.', start: { kind: 'page', shelf: 'shipped', epicId: null } },
  { key: 'elsewhere', label: 'Elsewhere', hint: 'Another page open: the Backlog row at rest.', start: { kind: 'epic', id: HANDOFF } },
  { key: 'empty', label: 'Nothing parked', hint: 'The row stays, without a number.', start: BACKLOG, project: NONE },
  { key: 'phone-list', label: 'Phone list', hint: 'The phone’s list at 390px. Tap Backlog.', start: null, phone: true },
  { key: 'phone-backlog', label: 'Phone backlog', hint: 'The backlog on the phone.', start: BACKLOG, phone: true },
]

const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]
const epicActions = (): FeatureAction[] => [{ key: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: noop }]

function useRail(): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle-demo', initials: 'RD', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: true, shortcut: 2 },
        { id: 'proj_3', name: 'Trailwise', initials: 'TW', needsYou: false, shortcut: 3 },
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

function DesignSidebar({ project, phone, went, onGo }: { project: Project; phone: boolean; went: Went | null; onGo: (w: Went) => void }) {
  const theme = useTheme()
  const { epics, other } = useMemo(() => {
    // Three epics listed: one asking, two working.
    const listed = new Set(project.chats.slice(0, 3).map((t) => t.id))
    return epicsFrom(project.chats, project.features, (t) => listed.has(t.id))
  }, [project])
  const shelf = went?.kind === 'page' ? went.shelf : null
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      {phone && <PhoneRail />}
      <SidebarHead name="runcastle-demo" phone={phone}>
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
          lone={other}
          routing={[]}
          total={9}
          currentChat={went?.kind === 'epic' ? went.id : null}
          currentFeature={went?.kind === 'feature' ? went.id : null}
          onOpenEpic={(id) => onGo({ kind: 'epic', id })}
          onSelectFeature={(id) => onGo({ kind: 'feature', id })}
          onAllEpics={() => onGo({ kind: 'words', words: 'All epics' })}
          onAllFeatures={() => onGo({ kind: 'page', shelf: 'shipped', epicId: null })}
          allFeaturesCurrent={shelf === 'shipped' || shelf === 'archived'}
          {...(phone ? {} : { epicActions })}
          featureActions={featureActions}
          onNewEpic={() => onGo({ kind: 'words', words: 'The New screen' })}
          newEpicOpen={false}
          newDraft=""
          onShipped={(id) => onGo({ kind: 'page', shelf: 'shipped', epicId: id })}
          onMoreParked={(id) => onGo({ kind: 'page', shelf: 'backlog', epicId: id })}
          now={now}
        />
      </div>
      <SidebarBacklogRow count={project.features.filter(isParked).length} current={shelf === 'backlog'} onOpen={() => onGo(BACKLOG)} />
      {phone ? (
        // The real Notifications row asks the browser and the server; this stands in for it.
        <div className="flex min-h-13 shrink-0 items-center gap-3 border-t border-border px-2.5 py-2">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-text">Notifications</div>
            <div className="text-xs text-text-tertiary">When an agent needs you</div>
          </div>
          <Switch aria-label="Notifications" checked={false} onChange={noop} />
        </div>
      ) : (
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

function Content({ project, went, phone, query, onGo }: { project: Project; went: Went | null; phone: boolean; query?: string | undefined; onGo: (w: Went | null) => void }) {
  // "Filtered": type into the page's own filter, as a person would.
  useEffect(() => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Filter features"]')
    if (!query || !input) return
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, [query])
  if (went?.kind === 'page')
    return (
      <>
        {phone && <PhoneChatBar title="All features" onBack={() => onGo(null)} />}
        <AllFeaturesPage
          features={project.features}
          chats={project.chats}
          shelf={went.shelf}
          onShelf={(shelf) => onGo({ ...went, shelf })}
          epicId={went.epicId}
          onEpic={(epicId) => onGo({ ...went, epicId })}
          onOpen={(id) => onGo({ kind: 'feature', id })}
          onOpenEpic={(id) => onGo({ kind: 'epic', id })}
          {...(phone ? {} : { actionsFor: featureActions })}
          now={now}
        />
      </>
    )
  const words =
    went?.kind === 'epic'
      ? `The chat of ${project.chats.find((t) => t.id === went.id)?.title}`
      : went?.kind === 'feature'
        ? `The page of ${project.features.find((f) => f.id === went.id)?.title}`
        : (went?.words ?? '')
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center text-sm text-text-tertiary">
      {words}
      <button type="button" onClick={() => onGo(phone ? null : BACKLOG)} className="cursor-pointer text-xs underline">
        {phone ? 'Back to the list' : 'Back to the backlog'}
      </button>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [went, setWent] = useState<Went | null>(s.start)
  const isPhone = useIsPhone()
  const rail = useRail()
  const project = s.project ?? P
  const go = (next: StateKey) => {
    setState(next)
    setWent(STATES.find((x) => x.key === next)!.start)
    writeState(next)
  }
  return (
    <ProjectRailContext.Provider value={rail}>
      {s.phone || isPhone ? (
        <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
          <div
            className={cx('flex h-full flex-col overflow-hidden bg-canvas', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
            style={{ width: isPhone ? '100%' : 390 }}
          >
            {went ? (
              <section key={state} className="flex min-h-0 flex-1 flex-col bg-surface">
                <Content project={project} went={went} phone query={s.query} onGo={setWent} />
              </section>
            ) : (
              <DesignSidebar key={state} project={project} phone went={went} onGo={setWent} />
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-dvh bg-canvas">
          <div className="relative isolate flex h-full shrink-0">
            <SidebarBackdrop />
            <DesktopRail />
            <SidebarBackdropDrawn.Provider value>
              <div className="flex h-full shrink-0 flex-col" style={{ width: 300 }}>
                <DesignSidebar project={project} phone={false} went={went} onGo={setWent} />
              </div>
            </SidebarBackdropDrawn.Provider>
          </div>
          <section key={state} className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
            <Content project={project} went={went} phone={false} query={s.query} onGo={setWent} />
          </section>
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
