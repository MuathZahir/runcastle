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
import { LogoSetting, type LogoSource } from '../src/components/settings/LogoSetting'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'
import { SettingsFrame } from './models-page-data'
import { logoOf } from './project-logos-data'

/**
 * Settings → This project, its Logo row (projects-show-their-own-logo decision
 * 7), first on the page. The buttons work: choose an image and it shows.
 *
 * States: ?state=found | chosen | agent | letters | none | refused.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'found' | 'chosen' | 'agent' | 'letters' | 'none' | 'refused'

const REPO_PATH = 'apps/web/public/icon-192.png'
const STATES: { key: StateKey; label: string; hint: string; source: LogoSource; inRepo: boolean; logo: string | null; error?: string }[] = [
  { key: 'found', label: 'Found', hint: 'Runcastle found it in the repo.', source: { kind: 'repo', path: REPO_PATH }, inRepo: true, logo: logoOf('runcastle') },
  { key: 'chosen', label: 'Your image', hint: 'You chose an image; the repo has one too.', source: { kind: 'chosen', by: 'human' }, inRepo: true, logo: logoOf('peelpop') },
  { key: 'agent', label: 'Set by an agent', hint: 'You asked an agent for one; the repo has none.', source: { kind: 'chosen', by: 'agent' }, inRepo: false, logo: logoOf('JanaLearn_Updated') },
  { key: 'letters', label: 'Letters', hint: 'You chose the letters over the repo’s logo.', source: { kind: 'letters' }, inRepo: true, logo: null },
  { key: 'none', label: 'None found', hint: 'Nothing chosen and nothing in the repo.', source: { kind: 'none' }, inRepo: false, logo: null },
  { key: 'refused', label: 'Refused', hint: 'The chosen file could not be used; what showed before stays.', source: { kind: 'repo', path: REPO_PATH }, inRepo: true, logo: logoOf('runcastle'), error: 'That file is 12 MB. Choose an image under 5 MB.' },
]

const pickState = (): StateKey => STATES.find((s) => s.key === new URLSearchParams(location.search).get('state'))?.key ?? 'found'

function Row({ state }: { state: StateKey }) {
  const start = STATES.find((s) => s.key === state)!
  const [now, setNow] = useState<{ source: LogoSource; logo: string | null; error?: string }>(start)
  return (
    <SettingsFrame page="project" title="This project" subtitle="Values this project sets for itself. Unset fields follow the global value, shown in grey.">
      <SettingSection title="Look">
        <LogoSetting
          name="runcastle"
          logo={now.logo}
          source={now.source}
          repoLogo={start.inRepo ? REPO_PATH : null}
          error={now.error ?? null}
          onChoose={(file) => setNow({ source: { kind: 'chosen', by: 'human' }, logo: URL.createObjectURL(file) })}
          onLetters={() => setNow({ source: { kind: 'letters' }, logo: null })}
          onRepo={() => setNow({ source: { kind: 'repo', path: REPO_PATH }, logo: logoOf('runcastle') })}
        />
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
