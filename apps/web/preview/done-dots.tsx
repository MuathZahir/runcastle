import { StrictMode, useMemo, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { EpicColor, Need } from '@runcastle/core'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx, DoneDot, IconButton, StatusDot } from '../src/ui'
import { CollapseSidebarButton } from '../src/components/Frame'
import { SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { LONE_NEED_VARS, NeedDot } from '../src/components/SidebarEpicFeatures'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { IconPencil, IconSearch } from '../src/icons'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { epicStyle } from '../src/lib/epic-look'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { makeDeadEnd } from './project-switching/design-panel'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { lone, withLone } from './lone-features-data'
import { now } from './epics-hold-work-data'

/**
 * A green dot when work is done (docs/features/a-green-dot-when-work-is-done):
 * a feature ready to test and an epic that offered to complete show a green
 * disc with a check, so "finished, come and look" reads apart from "I have a
 * question" (the epic-coloured plain dot) by shape as well as hue.
 *
 * States: ?state=all-dots | sidebar | seen | phone.
 */

const pane = new URLSearchParams(location.search).get('pane')
if (pane === 'dark' || pane === 'light') document.documentElement.dataset.theme = pane
else applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const SIDEBAR_W = 300
const TOTAL = 6
const MIN = 60_000

type StateKey = 'all-dots' | 'sidebar' | 'seen' | 'phone'

/** What waits in the sample. */
const STATUS_EPIC = 'chat_1' // Agent Status Display: one feature done, one asks → its count stays rose
const HANDOFF_EPIC = 'chat_2' // Worker Handoff Visibility: offered to complete, one feature done → green
const Q_FEATURE = 'Status chip in the header'
const DONE_IN_MIXED = 'Idle timer on rows'
const DONE_IN_HANDOFF = 'Handoff notes in the chat'
const LONE_DONE = 'lone_timeout'
const LONE_ASKS = 'lone_ask'

const ALL_KEYS = [Q_FEATURE, DONE_IN_MIXED, DONE_IN_HANDOFF, LONE_DONE, LONE_ASKS, 'proj_2', 'proj_3', HANDOFF_EPIC]

const STATES: { key: StateKey; label: string; hint: string; seen: string[] }[] = [
  {
    key: 'all-dots',
    label: 'Every dot',
    hint: 'Every mark a row, an epic head or the rail can wear, dark on the left, light on the right. The new one is the green disc with a check.',
    seen: [],
  },
  {
    key: 'sidebar',
    label: 'Sidebar',
    hint: 'Agent Status Display: one feature asks, one is done, so its count stays rose (a question wins). Worker Handoff Visibility offered to complete and its only waiting feature is done: green check on its head, green count. The two quick features: one done (green check), one asks (plain dot). In the rail JanaLearn only has done work (green), Trailwise has a question (amber). Click anything to open it.',
    seen: [],
  },
  {
    key: 'seen',
    label: 'Opened all',
    hint: 'Everything opened: every mark goes the same quiet gray, but a done one keeps its check, so you still see it is finished and waiting for a merge. The counts and rail dots are gone.',
    seen: ALL_KEYS,
  },
  { key: 'phone', label: 'Phone', hint: 'The phone list at 390px, nothing opened yet.', seen: [] },
]

const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]
const epicActions = (): FeatureAction[] => [{ key: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: noop }]

function useRail(seen: ReadonlySet<string>): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle-demo', initials: 'RD', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: !seen.has('proj_2'), done: true, shortcut: 2 },
        { id: 'proj_3', name: 'Trailwise', initials: 'TW', needsYou: !seen.has('proj_3'), shortcut: 3 },
      ],
      currentId,
      enter: (id: string) => setCurrent(id),
      goHome: () => setCurrent(null),
      open: noop,
      reorder: noop,
    }),
    [currentId, seen],
  )
}

const need = (why: string, seen: boolean): Need => ({ why, since: now - 12 * MIN, threadId: 'lead', by: 'agent', ...(seen ? { seen: true } : {}) })

/** The sample project, each waiting thing marked seen as the state says. */
function sample(seen: ReadonlySet<string>) {
  const p = withLone('mixed')
  const chats: ThreadEntry[] = p.chats.map((c) => {
    if (c.id === STATUS_EPIC) return { ...c, need: null, state: 'idle' }
    if (c.id === HANDOFF_EPIC) return { ...c, state: 'idle', closeOfferedAt: now - 5 * MIN, ...(seen.has(HANDOFF_EPIC) ? { closeOfferSeen: true } : {}) }
    return c
  })
  const asks = lone(LONE_ASKS, 'Rename “parked” to “later”', 'needs', 4 * 60 * MIN)
  const features: FeatureListItem[] = [asks, ...p.features].map((f) => {
    if (f.title === Q_FEATURE) return { ...f, need: need('Which header chip reads better?', seen.has(Q_FEATURE)) }
    if (f.title === DONE_IN_MIXED) return { ...f, working: false, liveSession: null, need: need('Ready to test', seen.has(DONE_IN_MIXED)) }
    if (f.title === DONE_IN_HANDOFF) return { ...f, working: false, liveSession: null, need: need('Ready to test · Feature at review', seen.has(DONE_IN_HANDOFF)) }
    if (f.id === LONE_DONE) return { ...f, need: need('Ready to test', seen.has(LONE_DONE)) }
    if (f.id === LONE_ASKS) return { ...f, need: need('Should “later” also hide the row?', seen.has(LONE_ASKS)) }
    return f
  })
  const listed = new Set(chats.slice(0, 3).map((t) => t.id))
  const { epics, other } = epicsFrom(chats, features, (t) => listed.has(t.id))
  return { epics, lone: other }
}

function DesignSidebar({ seen, phone, current, onOpen }: { seen: ReadonlySet<string>; phone: boolean; current: string | null; onOpen: (key: string, id: string) => void }) {
  const theme = useTheme()
  const { epics, lone: loneFeatures } = useMemo(() => sample(seen), [seen])
  const titleOf = (id: string) => epics.flatMap((e) => e.features).find((x) => x.feature.id === id)?.feature.title ?? id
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
          lone={loneFeatures}
          routing={[]}
          total={TOTAL}
          currentChat={current}
          currentFeature={current}
          onOpenEpic={(id) => onOpen(id, id)}
          onSelectFeature={(id) => onOpen(id.startsWith('lone_') ? id : titleOf(id), id)}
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

/** One catalogue line: the mark, what it means, where it shows. */
function Line({ mark, name, where, style, className }: { mark: ReactNode; name: string; where: string; style?: React.CSSProperties; className?: string }) {
  return (
    <div className="flex items-center gap-3 py-1.5" style={style}>
      <span className={cx('inline-flex h-5 w-8 shrink-0 items-center justify-center', className)}>{mark}</span>
      <span className="min-w-0 flex-1 text-sm text-text">{name}</span>
      <span className="text-xs text-text-tertiary">{where}</span>
    </div>
  )
}

const QUESTION_COLOURS: EpicColor[] = ['rose', 'teal', 'green', 'violet']

/** Every dot, in one theme (the iframe's `?pane=`). */
function Catalogue() {
  const spin = (
    <span className="size-2.5 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--color-text-tertiary)_30%,transparent)] border-t-text-tertiary [animation:spin_1.1s_linear_infinite]" />
  )
  const head = (t: string) => <div className="mt-3 mb-0.5 font-mono text-xs text-text-tertiary uppercase">{t}</div>
  return (
    <div className="min-h-dvh bg-canvas p-4">
      <div className="mb-2 font-mono text-xs text-text-secondary">{pane === 'light' ? 'Light theme' : 'Dark theme'}</div>
      {head('New: done, come and look')}
      <Line mark={<DoneDot label="Ready to test" />} name="Ready to test" where="feature row" />
      <Line mark={<DoneDot label="Ready to complete" />} name="Offers to complete" where="epic head" />
      <Line mark={<span className="inline-flex h-4 min-w-4 items-center justify-center gap-1 rounded-full bg-success px-1.5 text-xs font-semibold text-canvas"><svg viewBox="0 0 10 10" className="size-2.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.4 5.3 4.2 7.1 7.6 3.3" /></svg>2</span>} name="All waiting work is done" where="epic count" />
      <Line mark={<span className="relative inline-flex size-6 items-center justify-center rounded-md bg-fill text-[10px] text-text-secondary">JL<DoneDot className="absolute -top-0.5 -right-0.5 ring-2 ring-canvas" /></span>} name="Only done work waits" where="rail, Home, phone" />
      <Line mark={<DoneDot label="Ready to test" seen />} name="Done, seen" where="feature row, epic head" />
      {head('Asks you (unchanged), in four epic colours')}
      {QUESTION_COLOURS.map((c) => (
        <Line key={c} style={epicStyle(c)} className="[--need:var(--epic)]" mark={<NeedDot label="Asks you" seen={false} />} name={`Asks you · ${c} epic`} where="feature row, epic head" />
      ))}
      <Line className={LONE_NEED_VARS} mark={<NeedDot label="Asks you" seen={false} />} name="Asks you · no epic" where="quick feature" />
      <Line mark={<span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-(--epic) px-1 text-xs font-semibold text-canvas" style={epicStyle('teal')}>2</span>} name="A question waits (teal epic)" where="epic count" />
      <Line mark={<span className="relative inline-flex size-6 items-center justify-center rounded-md bg-fill text-[10px] text-text-secondary">TW<span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-warning ring-2 ring-canvas" /></span>} name="Something asks you" where="rail, Home, phone" />
      <Line mark={<NeedDot label="Asks you" seen />} name="Asks you, seen" where="feature row, epic head" />
      {head('Other states (unchanged)')}
      <Line mark={spin} name="Working" where="feature row" />
      <Line mark={<span className="size-1.5 rounded-full bg-danger" />} name="Failed or can’t start" where="feature row" />
      <Line mark={<span className="size-1.5 rounded-full border border-icon" />} name="Parked" where="feature row" />
      <Line mark={<StatusDot tone="live" />} name="Live" where="sessions" />
    </div>
  )
}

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
      style={{ position: 'fixed', right: 12, bottom: 12, width: 440, zIndex: 1000 }}
      className="flex flex-col gap-1.5 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        {state !== 'all-dots' && (
          <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
            {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className={cx(pill(false), state === 'all-dots' && 'ml-auto')}>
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
  const sidebar = (phone: boolean) => <DesignSidebar key={state} seen={seen} phone={phone} current={opened.current} onOpen={open} />
  let body: ReactNode
  if (state === 'all-dots')
    body = (
      <div className="flex h-dvh gap-2 bg-canvas p-2">
        {(['dark', 'light'] as const).map((t) => (
          <iframe key={t} title={`Every dot, ${t}`} src={`${location.pathname}?pane=${t}`} className="h-full min-w-0 flex-1 rounded-lg border border-border" />
        ))}
      </div>
    )
  else if (state === 'phone' || isPhone)
    body = (
      <div className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}>
        <div
          className={cx('flex h-full flex-col overflow-hidden bg-canvas', !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
          style={{ width: isPhone ? '100%' : 390 }}
        >
          {sidebar(true)}
        </div>
      </div>
    )
  else
    body = (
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
          {opened.current ? 'The chat you opened. What it waited on now counts as seen.' : 'Click a row or an epic’s head to open it.'}
          <button type="button" onClick={() => go(state)} className="cursor-pointer text-xs underline">
            Start over
          </button>
        </section>
      </div>
    )
  return (
    <ProjectRailContext.Provider value={rail}>
      {body}
      <DesignPanel state={state} onPick={go} />
    </ProjectRailContext.Provider>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>{pane ? <Catalogue /> : <Page />}</ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
