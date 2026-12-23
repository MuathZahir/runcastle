import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx } from '../src/ui'
import { applyStoredTheme } from '../src/lib/theme'
import { SettingSection } from '../src/components/settings/SettingRow'
import { IconSetting } from '../src/components/settings/IconSetting'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'
import { SettingsFrame } from './models-page-data'
import { iconOf } from './project-logos-data'

/**
 * Settings → This project, its Icon row (projects-show-their-own-logo), first
 * on the page. "Use letters" and "Use the icon" work; the draw button would
 * open a project chat, so here it does nothing.
 *
 * States: ?state=icon | asked | letters | none.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'icon' | 'asked' | 'letters' | 'none'

const STATES: { key: StateKey; label: string; hint: string; icon: string | null; drawnFrom?: string; letters: boolean }[] = [
  { key: 'icon', label: 'Icon', hint: 'An agent drew it from the logo in the repo.', icon: iconOf('runcastle'), drawnFrom: 'apps/web/public/icon-192.png', letters: false },
  { key: 'asked', label: 'Drawn on request', hint: 'You asked a project chat for one, with no logo in the repo.', icon: iconOf('life-os'), letters: false },
  { key: 'letters', label: 'Letters', hint: 'You chose the letters. The icon is kept, one click away.', icon: iconOf('runcastle'), letters: true },
  { key: 'none', label: 'No icon', hint: 'No logo in the repo, so nothing was drawn.', icon: null, letters: false },
]

const pickState = (): StateKey => STATES.find((s) => s.key === new URLSearchParams(location.search).get('state'))?.key ?? 'icon'

function Row({ state }: { state: StateKey }) {
  const start = STATES.find((s) => s.key === state)!
  const [letters, setLetters] = useState(start.letters)
  return (
    <SettingsFrame page="project" title="This project" subtitle="Values this project sets for itself. Unset fields follow the global value, shown in grey.">
      <SettingSection title="Look">
        <IconSetting name="runcastle" icon={start.icon} drawnFrom={start.drawnFrom} letters={letters} onLetters={() => setLetters(true)} onIcon={() => setLetters(false)} onDraw={() => {}} />
      </SettingSection>
      <SettingSection title="Model">
        <p className="m-0 py-4 text-xs text-text-disabled">The rest of the page is unchanged.</p>
      </SettingSection>
    </SettingsFrame>
  )
}

function Root() {
  const [state, setState] = useState<StateKey>(pickState)
  useDesignReport(state)
  return (
    <div className={cx('min-h-dvh bg-canvas', DESIGN_PANEL_CLEARANCE)}>
      <Row key={state} state={state} />
      <DesignPanel
        states={STATES}
        state={state}
        onPick={(k) => {
          setState(k)
          history.replaceState(null, '', `?state=${k}`)
        }}
      />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Root />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
