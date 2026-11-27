import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { Involvement } from '@runcastle/core'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { Button, IconButton, cx } from '../src/ui'
import { PageTopbar } from '../src/ui/page'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../src/ui/dropdown-menu'
import { FeatureStatusLine } from '../src/components/workspace/FeatureStatusLine'
import { FeatureActionsMenu, type FeatureAction } from '../src/components/FeatureActionsMenu'
import { PanelToggle } from '../src/components/workspace/FeaturePanel'
import { ACTION_ICON } from '../src/components/workspace/NextStepBar'
import { FeaturesCard, type FeatureActionRow } from '../src/components/chat/thread/FeatureCards'
import { PhoneChatBar } from '../src/components/phone/PhoneChatBar'
import { EpicGlyph } from '../src/components/SidebarEpics'
import { InvolvementMenuLine, SetAllMenuLine } from '../src/components/involvement/Involvement'
import { IconMore, ProgressIcon } from '../src/icons'
import { THEME_STORAGE_KEY, applyStoredTheme } from '../src/lib/theme'
import type { FeatureListItem } from '../src/lib/api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { listItem } from '../test/fixtures'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'

/**
 * "Involve me in", its level marks (a-simpler-feature-top-bar decision 13):
 * bare on the row, no tinted tile, and "Nothing" a lightning bolt. Every place
 * the levels show, from the real components: the feature's "⋯", a feature
 * card's picker in the chat, the epic's "Set all", the phone's sheet.
 *
 * States: ?state=menu | nothing | cards | picker | epic | phone.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'menu' | 'nothing' | 'cards' | 'picker' | 'epic' | 'phone'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'menu', label: 'Feature “⋯”', hint: 'The feature’s menu, the four levels beside it. The marks climb toward the bolt as you step back.' },
  { key: 'nothing', label: 'At Nothing', hint: 'The feature set to Nothing: the bolt on the menu’s line and in the list.' },
  { key: 'cards', label: 'Feature cards', hint: 'The epic’s card of new features, one at each level: the closed pickers side by side.' },
  { key: 'picker', label: 'Card picker open', hint: 'A card’s picker open: the four levels with their meanings.' },
  { key: 'epic', label: 'Epic “Set all”', hint: 'The epic’s “Set all 4 features to…”, its features at mixed levels.' },
  { key: 'phone', label: 'Phone', hint: 'The phone’s sheet of the four levels.' },
]

const params = new URLSearchParams(location.search)
const initial: StateKey = STATES.find((s) => s.key === params.get('state'))?.key ?? 'menu'
/**
 * The phone state draws the phone in an iframe 390px wide, so its sheet (a
 * dialog on the whole viewport) rises in the phone's own frame. `frame=1` is
 * that inner page: the phone bar alone, the look passed in the address.
 */
const inFrame = params.get('frame') === '1'
const noop = () => {}

let n = 0
function feature(title: string, over: Partial<FeatureListItem> = {}): FeatureListItem {
  n += 1
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id: `feat_${n}`, slug, ...over }), branch: `feature/${slug}`, title, ...over } as FeatureListItem
}
const live = { liveSession: { status: 'live', awaitingInput: false } } as Partial<FeatureListItem>
const CARD_FEATURES = [feature('Checkout page', live), feature('Saved cards', live), feature('Receipt emails', live), feature('Order history', live)]
const ROWS: FeatureActionRow[] = CARD_FEATURES.map((f) => ({ featureId: f.id, feature: f, title: f.title, actions: ['created', 'started'] }))
const CARD_LEVELS: Involvement[] = ['everything', 'designsAndResult', 'resultOnly', 'nothing']

const OWN_ACTIONS: FeatureAction[] = [
  { key: 'copy-link', label: 'Copy link', onSelect: noop },
  { key: 'copy-branch', label: 'Copy branch name', onSelect: noop },
  { key: 'archive', label: 'Archive', onSelect: noop },
  { key: 'delete', label: 'Delete…', danger: true, onSelect: noop },
]

function FeatureBar({ level, onLevel }: { level: Involvement; onLevel: (l: Involvement) => void }) {
  return (
    <PageTopbar
      crumbs={[{ label: 'Saved cards', shrink: true, icon: <ProgressIcon state="active" progress={0.6} size={14} label="" /> }]}
      status={<FeatureStatusLine status={{ kind: 'working', label: 'Working' }} />}
      actions={
        <>
          <span className="mr-1 flex gap-1.5">
            <Button size="sm" variant="secondary" icon={ACTION_ICON.merge} onClick={noop}>
              Merge
            </Button>
          </span>
          <FeatureActionsMenu actions={OWN_ACTIONS} size="md" choices={<InvolvementMenuLine value={level} onChange={onLevel} />} />
          <PanelToggle open={false} views={['work', 'design', 'details']} onToggle={noop} />
        </>
      }
    />
  )
}

function EpicBar() {
  const [levels, setLevels] = useState<Involvement[]>(['designsAndResult', 'everything', 'resultOnly', 'nothing'])
  return (
    <PageTopbar
      crumbs={[{ label: 'Checkout flow', icon: <EpicGlyph color="violet" icon="credit-card" /> }]}
      trail
      actions={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton label="Epic actions" size="md" icon={<IconMore />} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 font-sans">
              <SetAllMenuLine levels={levels} onSetAll={(l) => setLevels(levels.map(() => l))} />
            </DropdownMenuContent>
          </DropdownMenu>
          <PanelToggle open={false} views={['drive', 'details']} onToggle={noop} />
        </>
      }
    />
  )
}

/** States behind a click are reached as a person reaches them: the click, then a hover on the line. */
function useOpen(state: StateKey | null) {
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    const later = (ms: number, f: () => void) => timers.push(setTimeout(f, ms))
    const press = (el: HTMLElement | null | undefined) =>
      el?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    if (state === 'menu' || state === 'nothing' || state === 'epic') {
      later(400, () => {
        press(document.querySelector<HTMLElement>(`[aria-label="${state === 'epic' ? 'Epic actions' : 'Feature actions'}"]`))
        later(200, () =>
          document
            .querySelector<HTMLElement>('[role="menu"] [aria-haspopup="menu"]')
            ?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })),
        )
      })
    }
    if (state === 'picker') later(400, () => press(document.querySelectorAll<HTMLElement>('[role="combobox"]')[1]))
    if (state === 'phone')
      later(300, () => {
        document.querySelector<HTMLElement>('[aria-label="More"]')?.click()
        later(250, () => [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.startsWith('Involve me in'))?.click())
      })
    return () => timers.forEach(clearTimeout)
  }, [state])
}

function PhoneBar() {
  const [level, setLevel] = useState<Involvement>('designsAndResult')
  return (
    <div className="flex h-dvh flex-col bg-surface">
      <PhoneChatBar title="Saved cards" status={{ words: 'Working', tone: 'working' }} onBack={noop} involvement={{ value: level, onChange: setLevel }} />
      <div className="flex-1" />
    </div>
  )
}

/** The inner page of the phone state: the theme follows the outer page's toggle. */
function PhoneFrame() {
  useOpen('phone')
  useEffect(() => {
    const follow = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) applyStoredTheme()
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [])
  return <PhoneBar />
}

function Page() {
  const [state, setState] = useState<StateKey>(initial)
  const [level, setLevel] = useState<Involvement>(initial === 'nothing' ? 'nothing' : 'designsAndResult')
  const [cardLevels, setCardLevels] = useState(CARD_LEVELS)
  useDesignReport(state)
  useOpen(state === 'phone' ? null : state)
  const go = (k: StateKey) => {
    setState(k)
    setLevel(k === 'nothing' ? 'nothing' : 'designsAndResult')
    history.replaceState(null, '', `?state=${k}`)
  }
  const body =
    state === 'cards' || state === 'picker' ? (
      <div className="flex flex-1 justify-center overflow-auto bg-surface px-6 pt-10">
        <div className="w-full max-w-(--content-max)">
          <FeaturesCard
            rows={ROWS}
            onOpen={noop}
            involvement={{
              levelOf: (r) => cardLevels[ROWS.indexOf(r)] ?? null,
              onChange: (id, l) => setCardLevels(cardLevels.map((c, i) => (ROWS[i]!.featureId === id ? l : c))),
            }}
          />
        </div>
      </div>
    ) : (
      <div className="flex-1 bg-surface" />
    )
  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <div className={cx('flex min-h-0 flex-1 justify-center p-3', DESIGN_PANEL_CLEARANCE)}>
        {state === 'phone' ? (
          <iframe
            title="Saved cards on a phone"
            src="?state=phone&frame=1"
            className="h-full max-h-[844px] w-[390px] rounded-lg border border-border-subtle bg-surface"
          />
        ) : (
          <section className="flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border-subtle bg-canvas" aria-label="Saved cards">
            {state === 'epic' ? <EpicBar key={state} /> : state === 'cards' || state === 'picker' ? <EpicBar key={state} /> : <FeatureBar key={state} level={level} onLevel={setLevel} />}
            {body}
          </section>
        )}
      </div>
      <DesignPanel states={STATES} state={state} onPick={go} />
    </div>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        {inFrame ? <PhoneFrame /> : <Page />}
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
