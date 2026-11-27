import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { Involvement } from '@runcastle/core'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { Button, IconButton, ShrinkingLabel, SplitButton, cx } from '../src/ui'
import { PageTopbar } from '../src/ui/page'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../src/ui/dropdown-menu'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { FeatureStatusLine } from '../src/components/workspace/FeatureStatusLine'
import { FeatureActionsMenu, type FeatureAction } from '../src/components/FeatureActionsMenu'
import { PanelToggle } from '../src/components/workspace/FeaturePanel'
import { ACTION_ICON } from '../src/components/workspace/NextStepBar'
import { ScenarioPickerContent } from '../src/components/review/ScenarioPicker'
import { EpicGlyph, epicCrumb } from '../src/components/SidebarEpics'
import { InvolvementMenuLine, SetAllMenuLine } from '../src/components/involvement/Involvement'
import { IconMore, IconPlay, ProgressIcon } from '../src/icons'
import { applyStoredTheme } from '../src/lib/theme'
import { scenarioMenu, testDriveLabel } from '../src/lib/feature-ui/scenarios'
import type { FeatureStatus } from '../src/lib/feature-ui/status-line'
import type { ThreadEntry, ThreadItem } from '../src/lib/chat-thread'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'
import { SCENARIOS } from './drive-data'
import { STATES as PACKAGES } from './review-package-data'

/**
 * The feature chat's top bar, cut to the title, a short status, one main
 * button, Merge and "⋯" (docs/features/a-simpler-feature-top-bar). The real
 * bar, status, buttons, menus and thread over sample data. Hover the status
 * for its reason; click it to go where it points. "Involve me in" is the
 * first line of "⋯"; the epic's "Set all 4 features to…" is in its own "⋯".
 *
 * States: ?state=needs-you | ready | menu | working | second-chat | merged | epic.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'needs-you' | 'ready' | 'menu' | 'working' | 'second-chat' | 'merged' | 'epic'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'needs-you', label: 'Needs you', hint: 'The lead asked a question. Hover the status for the question’s line; click it to land on the question.' },
  { key: 'ready', label: 'Ready to test', hint: 'The lead declared ready. Click the status to land on the newest review package; the main button is Test drive, as today.' },
  { key: 'menu', label: '“⋯” open', hint: 'The menu: “Involve me in” first, its level on the right, the four levels beside it. Then the feature’s own actions.' },
  { key: 'working', label: 'Working', hint: 'Workers are building: Stop is the main button. The status is plain text, nothing to click.' },
  { key: 'second-chat', label: 'Second chat', hint: 'A second chat in front: its name shows after the title, the one place a chat name appears.' },
  { key: 'merged', label: 'Merged', hint: 'Merged: no main button, no Merge. In “⋯”, “Involve me in” is greyed out with the level it had.' },
  { key: 'epic', label: 'Epic', hint: 'The epic’s bar: “Set all 4 features to…” has left the bar for its “⋯”, showing the level they share, or Mixed.' },
]

const params = new URLSearchParams(location.search)
const initial: StateKey = STATES.find((s) => s.key === params.get('state'))?.key ?? 'needs-you'

// The review package card reads its pass from a faked route.
const PACK = PACKAGES.ready.pack
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input)
  if (url.includes('/package.json')) return Promise.resolve(Response.json(PACK))
  if (url.includes('/api/reviews/')) return Promise.resolve(Response.json([]))
  return realFetch(input, init)
}

const now = Date.now()
const EPIC_CHAT: ThreadEntry = {
  id: 'chat_checkout',
  title: 'Checkout flow',
  role: 'project',
  state: 'idle',
  createdAt: now - 7 * 3_600_000,
  updatedAt: now - 60_000,
  runtime: 'claude-code',
  epicNamed: true,
  need: null,
  color: 'violet',
  icon: 'credit-card',
}
const FEATURE = 'Saved cards'
const QUESTION =
  'One question before I build the card list. When a saved card expires, should it stay in the list greyed out with “Expired”, or disappear?\n\nMy pick: keep it, greyed out, so people see why their usual card is missing and can update it.'
const menuOfScenarios = scenarioMenu(SCENARIOS, { withOwnSection: true, runnerConfigured: true })
const DEFAULT_SCENARIO = menuOfScenarios.defaultScenario?.name ?? ''
const TEST_DRIVE_LEAD = testDriveLabel(menuOfScenarios.defaultScenario, '').slice(0, -DEFAULT_SCENARIO.length)
const noop = () => {}

let n = 0
const tool = (title: string): ThreadItem => ({
  kind: 'work',
  id: `w${++n}`,
  seconds: 120 + n * 30,
  steps: [{ kind: 'tools', id: `t${n}`, calls: [{ id: `c${n}`, kind: 'other', title, status: 'completed' }] }],
})

function threadFor(state: StateKey): ThreadItem[] {
  const start: ThreadItem[] = [
    { kind: 'user', id: 'u1', text: 'Go ahead: saved cards at checkout, as the brief says.' },
    tool('Read docs/features/saved-cards/brief.md'),
  ]
  if (state === 'needs-you') return [...start, { kind: 'agent', id: 'q1', model: 'Opus 5.5', text: QUESTION }]
  if (state === 'second-chat')
    return [
      { kind: 'user', id: 'u2', text: 'The expiry check reads the month as zero-based. Fix it here, separately from the main chat.' },
      tool('Edit src/payments/expiry.ts'),
    ]
  const built: ThreadItem[] = [
    ...start,
    { kind: 'agent', id: 'a1', model: 'Opus 5.5', text: 'Building it with two workers: the card list, and the checkout picker.' },
    tool('start_worker'),
  ]
  if (state === 'working') return built
  return [
    ...built,
    tool('start_review'),
    { kind: 'review_package', id: 'p1', ticketId: PACK.ticketId, older: true },
    { kind: 'agent', id: 'a2', model: 'Opus 5.5', text: 'The review found one defect: an expired card could still be picked at checkout. Fixed it.' },
    tool('declare_ready'),
    { kind: 'agent', id: 'a3', model: 'Opus 5.5', text: 'Saved cards is ready to test. Test drive opens the checkout with one saved card that expired last month.' },
    { kind: 'review_package', id: 'p2', ticketId: PACK.ticketId },
  ]
}

function statusFor(state: StateKey): FeatureStatus {
  switch (state) {
    case 'needs-you':
      return { kind: 'needsYou', label: 'Needs you', why: 'Expired cards: keep or hide?', threadId: 'lead' }
    case 'ready':
    case 'menu':
      return { kind: 'needsYou', label: 'Ready to test', why: 'Test drive opens: Saved card at checkout', threadId: 'lead' }
    case 'working':
    case 'second-chat':
      return { kind: 'working', label: 'Working' }
    case 'merged':
      return { kind: 'merged', label: 'Merged' }
    case 'epic':
      return { kind: 'idle', label: 'Idle' }
  }
}

/**
 * Where a status click lands: the newest full review package, else the lead's
 * newest message. Its top comes to the top of the chat (a centred card would
 * sink behind the composer), then the whole card glows. The glow is an outline,
 * so the card's clipped corners and its own inset edge stay as they are.
 */
function goToWhatItMeans(state: StateKey) {
  const packages = document.querySelectorAll<HTMLElement>('[aria-label="Open the review package"]')
  // The lead's message: the block holding all its paragraphs.
  const lead = [...document.querySelectorAll<HTMLElement>('section p')]
    .filter((p) => p.textContent?.includes(state === 'needs-you' ? 'One question' : 'ready to test'))
    .map((p) => p.parentElement)
  const card = packages[packages.length - 1]?.parentElement
  const target = state === 'needs-you' ? lead[lead.length - 1] : (card ?? lead[lead.length - 1])
  if (!target) return
  target.style.scrollMarginTop = '24px'
  target.scrollIntoView({ block: 'start', behavior: 'smooth' })
  // A card has its own corners; bare text gets a little air and a rounded ring.
  const ring: Keyframe = target === card ? { outlineOffset: '3px' } : { outlineOffset: '8px', borderRadius: '6px' }
  target.animate(
    [
      { outline: '2px solid var(--color-accent)', ...ring },
      { outline: '2px solid transparent', ...ring },
    ],
    { duration: 1600, easing: 'ease-in', delay: 300 },
  )
}

const OWN_ACTIONS: FeatureAction[] = [
  { key: 'copy-link', label: 'Copy link', onSelect: noop },
  { key: 'copy-branch', label: 'Copy branch name', onSelect: noop },
  { key: 'archive', label: 'Archive', onSelect: noop },
  { key: 'delete', label: 'Delete…', danger: true, onSelect: noop },
]

function FeatureBar({ state, level, onLevel }: { state: StateKey; level: Involvement; onLevel: (l: Involvement) => void }) {
  const status = statusFor(state)
  const merged = state === 'merged'
  const clickable = status.kind === 'needsYou'
  const merge = !merged && (
    <Button size="sm" variant="secondary" icon={ACTION_ICON.merge} onClick={noop}>
      <span className="@max-[480px]/topbar:sr-only">Merge</span>
    </Button>
  )
  const main =
    state === 'ready' || state === 'menu' ? (
      <SplitButton
        size="sm"
        variant="primary"
        icon={ACTION_ICON.testDriveStart}
        onClick={noop}
        menuLabel="Choose a scenario"
        picker={<ScenarioPickerContent menu={menuOfScenarios} onPick={noop} align="end" />}
        shrinks
      >
        {/* In a narrow window the scenario's name truncates before the title does. */}
        <ShrinkingLabel lead={TEST_DRIVE_LEAD} tail={DEFAULT_SCENARIO} />
      </SplitButton>
    ) : state === 'working' || state === 'second-chat' ? (
      <Button size="sm" variant="danger" icon={ACTION_ICON.stopAgent} onClick={noop}>
        Stop
      </Button>
    ) : null
  const levelLine = <InvolvementMenuLine value={level} onChange={onLevel} disabled={merged} />
  return (
    <PageTopbar
      crumbs={[
        { ...epicCrumb({ chatId: EPIC_CHAT.id }, [EPIC_CHAT], noop)!, floor: 'min-w-0', narrow: true },
        {
          label: FEATURE,
          shrink: true,
          floor: 'min-w-22',
          icon: <ProgressIcon state={merged ? 'shipped' : 'active'} progress={state === 'needs-you' ? 0.1 : 0.7} size={14} label="" />,
        },
        ...(state === 'second-chat' ? [{ label: 'Fix the expiry check', shrink: true, floor: 'min-w-12' }] : []),
      ]}
      trail={state === 'second-chat'}
      actionsGiveWay
      status={<FeatureStatusLine status={status} {...(clickable ? { onOpen: () => goToWhatItMeans(state) } : {})} />}
      actions={
        <>
          {(main || merge) && (
            <span className="mr-1 flex gap-1.5">
              {main}
              {merge}
            </span>
          )}
          <FeatureActionsMenu actions={merged ? OWN_ACTIONS.filter((a) => a.key !== 'delete' && a.key !== 'archive') : OWN_ACTIONS} size="md" choices={levelLine} />
          <PanelToggle open={false} views={['work', 'design', 'details']} dot={state === 'ready'} onToggle={noop} />
        </>
      }
    />
  )
}

const EPIC_LEVELS: Involvement[] = ['designsAndResult', 'designsAndResult', 'everything', 'resultOnly']

function EpicBar() {
  const [levels, setLevels] = useState(EPIC_LEVELS)
  const setAll = (l: Involvement) => setLevels(levels.map(() => l))
  return (
    <PageTopbar
      crumbs={[{ label: EPIC_CHAT.title, icon: <EpicGlyph color={EPIC_CHAT.color} icon={EPIC_CHAT.icon} /> }]}
      trail
      actions={
        <>
          <SplitButton
            size="sm"
            variant="ghost"
            icon={<IconPlay />}
            className="mr-1"
            onClick={noop}
            menuLabel="Choose a scenario"
            picker={<ScenarioPickerContent menu={menuOfScenarios} onPick={noop} align="end" />}
          >
            Test drive
          </SplitButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label="Epic actions" size="md" icon={<IconMore />} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 font-sans">
              <SetAllMenuLine levels={levels} onSetAll={setAll} />
            </DropdownMenuContent>
          </DropdownMenu>
          <PanelToggle open={false} views={['drive', 'details']} badge={2} onToggle={noop} />
        </>
      }
    />
  )
}

/**
 * A state behind a click is reached the way a person reaches it: open "⋯",
 * then rest the pointer on its first line. A hover, not the right arrow: the
 * arrow would light the first level in the side list, which reads as picked.
 */
function useOpenMenu(state: StateKey) {
  useEffect(() => {
    if (state !== 'menu' && state !== 'epic') return
    const timers: ReturnType<typeof setTimeout>[] = []
    timers.push(
      setTimeout(() => {
        const trigger = document.querySelector<HTMLElement>(`[aria-label="${state === 'epic' ? 'Epic actions' : 'Feature actions'}"]`)
        if (!trigger) return
        trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
        timers.push(
          setTimeout(() => {
            const line = document.querySelector<HTMLElement>('[role="menu"] [aria-haspopup="menu"]')
            if (!line) return
            line.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
          }, 200),
        )
      }, 400),
    )
    return () => timers.forEach(clearTimeout)
  }, [state])
}

const client = new QueryClient()

function Page() {
  const [state, setState] = useState<StateKey>(initial)
  const [level, setLevel] = useState<Involvement>('designsAndResult')
  const [draft, setDraft] = useState('')
  useDesignReport(state)
  useOpenMenu(state)
  const go = (k: StateKey) => {
    setState(k)
    history.replaceState(null, '', `?state=${k}`)
  }
  const epic = state === 'epic'
  const epicItems: ThreadItem[] = [
    { kind: 'user', id: 'e1', text: 'Checkout needs saved cards, Apple Pay and a cleaner receipt.' },
    { kind: 'agent', id: 'e2', model: 'Opus 5.5', text: 'Four features, then: Saved cards, Apple Pay, Receipt email and Order summary. Saved cards is ready to test; the rest are building.' },
  ]
  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <div className={cx('flex min-h-0 flex-1 p-3', DESIGN_PANEL_CLEARANCE)}>
        <section className="flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border-subtle bg-canvas" aria-label={epic ? EPIC_CHAT.title : FEATURE}>
          {epic ? <EpicBar key={state} /> : <FeatureBar key={state} state={state} level={level} onLevel={setLevel} />}
          <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
            <ChatThread
              key={state}
              items={epic ? epicItems : threadFor(state)}
              state={state === 'working' || state === 'second-chat' ? 'working' : 'idle'}
              footer={<Composer value={draft} onChange={setDraft} state="idle" onSend={() => setDraft('')} placeholder={epic ? 'Message the epic' : 'Message the lead'} />}
            />
          </div>
        </section>
      </div>
      <DesignPanel states={STATES} state={state} onPick={go} />
    </div>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ToastProvider>
          <Page />
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
