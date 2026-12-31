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
import { SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { IconPencil, IconSearch } from '../src/icons'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { triageOf } from '../src/lib/feature-ui/sidebar'
import type { FeatureWorkers } from '../src/components/SidebarParts'
import { workerEntry } from '../src/lib/workers'
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { makeDeadEnd } from './project-switching/design-panel'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { now } from './epics-hold-work-data'
import { withLone } from './lone-features-data'

/**
 * A calmer sidebar, again (docs/features/a-calmer-sidebar-again): the sidebar
 * with the plain "What are we building?" box (the real component). The
 * headings are the doors to All epics and All features; no icon sits on a
 * tile; a feature row has a dot, never an icon; an epic's foot is marks and counts.
 *
 * States: ?state=busy | few | held | asks | unsent | phone.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const SIDEBAR_W = 300

type StateKey = 'busy' | 'few' | 'held' | 'asks' | 'unsent' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'busy', label: 'Busy', hint: 'Like your screenshot: two epics, six quick features (one needs you, two working, two idle, one up next).' },
  { key: 'few', label: 'Quiet day', hint: 'Two epics, one quick feature working, one idle.' },
  {
    key: 'held',
    label: 'Held by the limit',
    hint: 'The usage limit holds a quick feature, and under Sidebar Cut a feature and its worker: a still pause, not “idle”. Hover a row for when it resumes.',
  },
  { key: 'asks', label: 'It asks you', hint: 'The orchestrator waits for you: its box says what for.' },
  { key: 'unsent', label: 'Not sent', hint: 'Words left unsent on the New screen wait in the box.' },
  { key: 'phone', label: 'Phone', hint: 'The phone list at 390px, busy.' },
]

/** Every epic the human has, listed or not: their real "All 6 epics". */
const TOTAL = 6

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

/** When the held things resume: an hour and a half from now, on the minute. */
const RESUMES = Math.ceil((now + 90 * 60_000) / 60_000) * 60_000
/** The quick feature, and Sidebar Cut's feature, the usage limit holds in "Held by the limit". */
const HELD_LONE = 'lone_copy'
const HELD_TITLE = 'Close and delete epics'
/** Sidebar Cut's feature the lead is at, quiet in this state so the epic's foot shows the pause. */
const QUIETED_TITLE = 'Epics hold their own work'

/** The sidebar's remembered folds this page sets: Sidebar Cut's features drawer and the held feature's workers. */
const drawerKey = (epicId: string) => `runcastle.sidebar.epicDrawer:${epicId}`
const workersKey = (featureId: string) => `runcastle.sidebar.workersOpen:${featureId}`

/** The usage limit holds the quick feature, and Sidebar Cut's feature with its worker; their folds open. */
function holdForLimit(p: ReturnType<typeof withLone>): ReturnType<typeof withLone> {
  const features = p.features.map((f) =>
    f.id === HELD_LONE || f.title === HELD_TITLE
      ? { ...f, working: false, liveSession: null, limitUntil: RESUMES }
      : f.title === QUIETED_TITLE
        ? { ...f, working: false, liveSession: null }
        : f,
  )
  return { ...p, features }
}

/** The held worker under Sidebar Cut's held feature. */
function heldWorkers(features: readonly FeatureListItem[]): (f: FeatureListItem) => FeatureWorkers | undefined {
  const held = features.find((f) => f.title === HELD_TITLE)
  const entry = workerEntry({
    id: 'w_close_menu',
    label: 'Close menu',
    purpose: 'The epic’s “…” gets Close and Delete',
    kind: 'on-its-own',
    goal: null,
    doneWhen: null,
    model: 'claude-opus-5-5',
    startedBy: 'lead',
    status: 'working',
    failure: null,
    createdAt: now - 3 * 3_600_000,
    updatedAt: now - 20 * 60_000,
    turnRunning: false,
    limitUntil: RESUMES,
  })
  return (f) => (f.id === held?.id ? { entries: [entry], current: null, onOpen: noop, actionsFor: () => [] } : undefined)
}

/** The project a state shows: two listed epics, like the human's screenshot, and its quick features. */
function sample(state: StateKey) {
  const base = withLone(state === 'few' ? 'mixed' : 'many')
  const p = state === 'held' ? holdForLimit(base) : base
  // Two epics listed: one asking, one working, as on the human's screen.
  const listed = new Set(p.chats.slice(0, 3).filter((_, i) => i !== 1).map((t) => t.id))
  const { epics, other } = epicsFrom(p.chats, p.features, (t) => listed.has(t.id))
  // "Held by the limit" opens Sidebar Cut's features and the held feature's workers; every other state leaves them shut.
  const cut = p.chats[2]!.id
  const heldFeature = p.features.find((f) => f.title === HELD_TITLE)?.id
  try {
    localStorage.removeItem(drawerKey(cut))
    if (heldFeature) localStorage.removeItem(workersKey(heldFeature))
    if (state === 'held') {
      localStorage.setItem(drawerKey(cut), 'motion')
      if (heldFeature) localStorage.setItem(workersKey(heldFeature), '1')
    }
  } catch {
    // No localStorage (private mode): the folds stay shut.
  }
  const lone = state === 'few' ? other.filter((f) => f.id !== 'lone_timeout') : other
  return { epics, lone, workersFor: state === 'held' ? heldWorkers(p.features) : undefined }
}

type Went = { kind: 'epic'; id: string } | { kind: 'feature'; id: string } | { kind: 'page'; words: string } | { kind: 'new' }

function DesignSidebar({ state, phone, went, onGo }: { state: StateKey; phone: boolean; went: Went | null; onGo: (w: Went) => void }) {
  const theme = useTheme()
  const { epics, lone, workersFor } = useMemo(() => sample(state), [state])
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
          lone={lone}
          {...(workersFor ? { workersFor } : {})}
          total={TOTAL}
          currentChat={went?.kind === 'epic' ? went.id : null}
          currentFeature={went?.kind === 'feature' ? went.id : null}
          onOpenEpic={(id) => onGo({ kind: 'epic', id })}
          onSelectFeature={(id) => onGo({ kind: 'feature', id })}
          onAllEpics={() => onGo({ kind: 'page', words: 'All epics' })}
          onAllFeatures={() => onGo({ kind: 'page', words: 'All features' })}
          allFeaturesCurrent={went?.kind === 'page' && went.words.startsWith('All features')}
          {...(phone ? {} : { epicActions })}
          featureActions={featureActions}
          {...(state === 'asks'
            ? {
                orchestrator: {
                  ...epics[0]!.chat,
                  id: 'chat_orchestrator',
                  title: 'Orchestrator',
                  orchestrator: true,
                  state: 'waiting',
                  need: { why: 'Which branch should new work start from?', since: now, threadId: 'chat_orchestrator', by: 'agent' },
                },
              }
            : {})}
          onNewEpic={() => onGo({ kind: 'new' })}
          newEpicOpen={went?.kind === 'new'}
          newDraft={state === 'unsent' ? 'Export the feed as CSV\nwith dates' : ''}
          onShipped={() => onGo({ kind: 'page', words: 'All features · Shipped' })}
          onMoreParked={() => onGo({ kind: 'page', words: 'All features · Backlog' })}
          now={now}
        />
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

function Panel({ went, onBack }: { went: Went | null; onBack: () => void }) {
  const words =
    went?.kind === 'new'
      ? 'The New screen. The box steps out of the sidebar while it is open.'
      : went?.kind === 'page'
        ? `Opens ${went.words}`
        : went?.kind === 'epic'
          ? 'The epic’s chat'
          : went?.kind === 'feature'
            ? 'The feature’s page'
            : 'Click “Epics” or “Quick features” to open the page that lists them all.'
  return (
    <section className="my-2 mr-2 flex min-w-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-border bg-surface px-8 text-center text-sm text-pretty text-text-tertiary">
      {words}
      {went && (
        <button type="button" onClick={onBack} className="cursor-pointer text-xs underline">
          Back
        </button>
      )}
    </section>
  )
}

/** "Design · states". */
function DesignPanel({ state, onPick }: { state: StateKey; onPick: (s: StateKey) => void }) {
  const theme = useTheme()
  const phone = useIsPhone()
  const [open, setOpen] = useState(!phone)
  const pill = (on: boolean) =>
    cx('h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap', on ? 'bg-fill-strong text-text' : 'hover:bg-fill hover:text-text-secondary')
  if (!open)
    return (
      <button
        type="button"
        data-design-panel
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  return (
    <div
      data-design-panel
      style={{ position: 'fixed', right: 12, bottom: 12, width: 420, zIndex: 1000 }}
      className="flex flex-col gap-1.5 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={pill(false)}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={s.key === state} onClick={() => onPick(s.key)} className={pill(s.key === state)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="m-0 px-2 leading-4">{STATES.find((s) => s.key === state)!.hint}</p>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  useDesignReport(state)
  const [went, setWent] = useState<Went | null>(null)
  const isPhone = useIsPhone()
  const rail = useRail()
  const go = (next: StateKey) => {
    setState(next)
    setWent(null)
    writeState(next)
  }
  const phoneFrame = state === 'phone' || isPhone
  return (
    <ProjectRailContext.Provider value={rail}>
      {phoneFrame ? (
        <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
          <div
            className={cx('flex h-full flex-col overflow-hidden bg-canvas', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
            style={{ width: isPhone ? '100%' : 390 }}
          >
            <DesignSidebar key={state} state={state} phone went={went} onGo={setWent} />
          </div>
        </div>
      ) : (
        <div className="flex h-dvh bg-canvas">
          <div className="relative isolate flex h-full shrink-0">
            <SidebarBackdrop />
            <DesktopRail />
            <SidebarBackdropDrawn.Provider value>
              <div className="flex h-full shrink-0 flex-col" style={{ width: SIDEBAR_W }}>
                <DesignSidebar key={state} state={state} phone={false} went={went} onGo={setWent} />
              </div>
            </SidebarBackdropDrawn.Provider>
          </div>
          <Panel went={went} onBack={() => setWent(null)} />
        </div>
      )}
      <DesignPanel state={state} onPick={go} />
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
