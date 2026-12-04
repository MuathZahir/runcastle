import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { Need } from '@runcastle/core'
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
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { makeDeadEnd } from './project-switching/design-panel'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { withLone } from './lone-features-data'

/**
 * Dots go when you've seen them (docs/features/dots-go-when-you-ve-seen-them):
 * the real sidebar, where opening the chat that needs you clears what it lit
 * on its epic's head and on the project in the rail; an epic's own question is
 * the same small dot a feature row wears; a chat whose turn runs reads Working.
 * Once seen, a chat's own dot turns gray (the human's pick).
 *
 * Click a row or an epic's head to open it: its question becomes seen.
 *
 * States: ?state=new | some | seen | working | phone.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const SIDEBAR_W = 300
const TOTAL = 6

type StateKey = 'new' | 'some' | 'seen' | 'working' | 'phone'

/** The three things that need you in the sample: the epic's own question, a feature in it, a quick feature. */
const EPIC_ASKS = 'chat_1' // Agent Status Display
const FEATURE_ASKS = 'Status chip in the header'
const LONE_ASKS = 'lone_timeout' // Drive start timeout is too short · Ready to test

const STATES: { key: StateKey; label: string; hint: string; seen: string[]; busy?: boolean }[] = [
  {
    key: 'new',
    label: 'Not opened yet',
    hint: 'Three things need you: Agent Status Display’s own chat (its dot, where the chat icon was), one of its features (the “1” on its head), and a quick feature ready to test. JanaLearn has a question too: its dot in the rail. Click any of them to open it.',
    seen: [],
  },
  {
    key: 'some',
    label: 'Opened two',
    hint: 'You opened Agent Status Display’s chat and its feature: their own dots turn gray, and the epic’s “1” is gone. The quick feature, not opened yet, keeps its full dot.',
    seen: [EPIC_ASKS, FEATURE_ASKS],
  },
  {
    key: 'seen',
    label: 'Opened all',
    hint: 'Every question opened, JanaLearn’s too: nothing is lit on the epic or the rail. Only each chat’s own gray dot is left. Rows keep their places.',
    seen: [EPIC_ASKS, FEATURE_ASKS, LONE_ASKS, 'proj_2'],
  },
  {
    key: 'working',
    label: 'Working on it',
    hint: 'Runcastle woke Agent Status Display’s chat and the Status chip feature while their questions are still open: both read Working, no dot. When the turn ends with the question still open, the dot comes back.',
    seen: [],
    busy: true,
  },
  { key: 'phone', label: 'Phone', hint: 'The phone list at 390px, two opened, the quick feature not yet.', seen: [EPIC_ASKS, FEATURE_ASKS] },
]

const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]
const epicActions = (): FeatureAction[] => [{ key: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: noop }]

function useRail(seen: ReadonlySet<string>): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle-demo', initials: 'RD', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: !seen.has('proj_2'), shortcut: 2 },
        { id: 'proj_3', name: 'Trailwise', initials: 'TW', needsYou: false, shortcut: 3 },
      ],
      currentId,
      enter: setCurrent,
      goHome: () => setCurrent(null),
      open: noop,
      reorder: noop,
    }),
    [currentId, seen],
  )
}

const mark = (need: Need | null | undefined, seen: boolean, busy: boolean): Need | null =>
  need ? { ...need, ...(seen ? { seen: true } : {}), ...(busy ? { busy: true } : {}) } : null

/** The sample project with each question marked seen or busy as the state says. */
function sample(seen: ReadonlySet<string>, busy: boolean) {
  const p = withLone('mixed')
  const chats: ThreadEntry[] = p.chats.map((c) =>
    c.id === EPIC_ASKS ? { ...c, state: busy ? 'working' : c.state, need: mark(c.need, seen.has(c.id), busy) } : c,
  )
  const features: FeatureListItem[] = p.features.map((f) => {
    if (f.title === FEATURE_ASKS)
      return { ...f, working: busy || f.working, need: mark(f.need, seen.has(f.title), busy) }
    if (f.id === LONE_ASKS) return { ...f, need: mark(f.need, seen.has(f.id), false) }
    return f
  })
  const listed = new Set(chats.slice(0, 3).filter((_, i) => i !== 1).map((t) => t.id))
  const { epics, other } = epicsFrom(chats, features, (t) => listed.has(t.id))
  return { epics, lone: other, titleOf: (id: string) => features.find((f) => f.id === id)?.title ?? id }
}

function DesignSidebar({
  seen,
  busy,
  phone,
  current,
  onOpen,
}: {
  seen: ReadonlySet<string>
  busy: boolean
  phone: boolean
  current: string | null
  onOpen: (key: string, id: string) => void
}) {
  const theme = useTheme()
  const { epics, lone, titleOf } = useMemo(() => sample(seen, busy), [seen, busy])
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
          routing={[]}
          total={TOTAL}
          currentChat={current}
          currentFeature={current}
          onOpenEpic={(id) => onOpen(id, id)}
          onSelectFeature={(id) => onOpen(id === LONE_ASKS ? id : titleOf(id), id)}
          onAllEpics={noop}
          onAllFeatures={noop}
          {...(phone ? {} : { epicActions })}
          featureActions={featureActions}
          onNewEpic={noop}
          newDraft=""
          onShipped={noop}
          onMoreParked={noop}
          now={Date.now()}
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

/** "Design · states". */
function DesignPanel({
  state,
  onPick,
}: {
  state: StateKey
  onPick: (s: StateKey) => void
}) {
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
      style={{ position: 'fixed', right: 12, bottom: 12, width: 440, zIndex: 1000 }}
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
  const preset = STATES.find((s) => s.key === state)!
  const [opened, setOpened] = useState<{ keys: string[]; current: string | null }>({ keys: [], current: null })
  const seen = useMemo(() => new Set([...preset.seen, ...opened.keys]), [preset, opened])
  const rail = useRail(seen)
  const isPhone = useIsPhone()
  const go = (next: StateKey) => {
    setState(next)
    setOpened({ keys: [], current: null })
    writeState(next)
  }
  const open = (key: string, id: string) => setOpened((o) => ({ keys: [...o.keys, key], current: id }))
  const phoneFrame = state === 'phone' || isPhone
  const sidebar = (phone: boolean) => (
    <DesignSidebar key={state} seen={seen} busy={!!preset.busy} phone={phone} current={opened.current} onOpen={open} />
  )
  return (
    <>
      <ProjectRailContext.Provider value={rail}>
        {phoneFrame ? (
          <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
            <div
              className={cx('flex h-full flex-col overflow-hidden bg-canvas', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
              style={{ width: isPhone ? '100%' : 390 }}
            >
              {sidebar(true)}
            </div>
          </div>
        ) : (
          <div className="flex h-dvh bg-canvas">
            <div className="relative isolate flex h-full shrink-0">
              <SidebarBackdrop />
              <DesktopRail />
              <SidebarBackdropDrawn.Provider value>
                <div className="flex h-full shrink-0 flex-col" style={{ width: SIDEBAR_W }}>
                  {sidebar(false)}
                </div>
              </SidebarBackdropDrawn.Provider>
            </div>
            <section className="my-2 mr-2 flex min-w-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-border bg-surface px-8 text-center text-sm text-pretty text-text-tertiary">
              {opened.current ? 'The chat you opened. Its question now counts as seen.' : 'Click a row or an epic’s head that needs you to open it.'}
              <button type="button" onClick={() => go(state)} className="cursor-pointer text-xs underline">
                Start over
              </button>
            </section>
          </div>
        )}
        <DesignPanel state={state} onPick={go} />
      </ProjectRailContext.Provider>
    </>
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
