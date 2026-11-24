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
import { ModelTable } from '../src/components/settings/ModelTable'
import { OfferedRows, type OfferedModel } from '../src/components/settings/OfferedModels'
import { SettingSection } from '../src/components/settings/SettingRow'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'
import { applyChange, LIST, projectRows, SettingsFrame, tableModels, type Settings } from './models-page-data'

/**
 * Settings → This project, its Model section (a-models-page-you-can-scan,
 * decisions 6, 13 and 21): the same table as Models, every row following the
 * global one until this project sets it. Its own Default beats the global rows.
 * The models agents choose from follow the global notes the same way: a project
 * can reword a note, stop offering a model here, or offer one of its own.
 *
 * States: ?state=follows | own.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'follows' | 'own'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'follows', label: 'Follows global', hint: 'Nothing set for this project: each row and each note shows the global value it follows, in grey.' },
  { key: 'own', label: 'Project sets some', hint: 'Sonnet by default, Reviewing on Opus 5.5 · 1M. Sonnet’s note reworded, Haiku not offered here, Fable 5.2 offered only here.' },
]

const params = new URLSearchParams(location.search)
const pickState = (): StateKey => STATES.find((s) => s.key === params.get('state'))?.key ?? 'follows'

/** The global table these rows follow: the "Some rows set" state of the Models page. */
const GLOBAL: Settings = {
  default: { model: 'claude-opus-5-5[1m]', effort: 'high', fast: false },
  project: { model: 'claude-opus-5-5', effort: 'xhigh', fast: true },
  worker: { model: 'claude-sonnet-5-5', effort: null, fast: null },
  prepare: { model: 'claude-haiku-4-5', effort: null, fast: null },
}
/** A project's own notes: a reworded one, a hidden one, one of its own. */
type Notes = Record<string, { note: string; hidden?: boolean }>
const OWN_NOTES: Notes = {
  'claude-sonnet-5-5': { note: 'Use for anything except the parser, which needs Opus' },
  'claude-haiku-5-5': { note: '', hidden: true },
  'claude-fable-5-2': { note: 'Use for writing docs and copy' },
}

const OWN: Settings = {
  default: { model: 'claude-sonnet-5-5', effort: 'medium', fast: null },
  review: { model: 'claude-opus-5-5[1m]', effort: 'high', fast: null },
}

function ProjectBody({ state }: { state: StateKey }) {
  const [project, setProject] = useState<Settings>(() => (state === 'own' ? OWN : {}))
  const [notes, setNotes] = useState<Notes>(() => (state === 'own' ? OWN_NOTES : {}))
  const [saved, setSaved] = useState<string | null>(null)
  const flash = (key: string) => {
    setSaved(key)
    setTimeout(() => setSaved(null), 1400)
  }
  const global = LIST.filter((m) => m.note !== '')
  const globalIds = new Set(global.map((m) => m.id))
  const offered: OfferedModel[] = [
    ...global.map((m) => ({ id: m.id, note: notes[m.id]?.note ?? '', inherited: m.note, hidden: notes[m.id]?.hidden ?? false })),
    ...Object.entries(notes)
      .filter(([id, n]) => !globalIds.has(id) && n.note !== '')
      .map(([id, n]) => ({ id, note: n.note })),
  ]
  const setNote = (id: string, n: { note: string; hidden?: boolean } | null) =>
    setNotes((all) => {
      const next = { ...all }
      if (n === null) delete next[id]
      else next[id] = n
      return next
    })
  return (
    <SettingsFrame
      page="project"
      title="This project"
      subtitle="Values this project sets for itself. Unset fields follow the global value, shown in grey."
    >
      <SettingSection title="Model" description="Anything left unset follows Models. This project’s Default covers every row it does not set.">
        <div className="mt-2">
          <ModelTable
            rows={projectRows(GLOBAL, project)}
            models={tableModels(LIST)}
            saved={saved}
            onChange={(row, change) => {
              setProject((s) => applyChange(s, row, change))
              flash(row)
            }}
          >
            <OfferedRows
              offered={offered}
              models={tableModels(LIST)}
              saved={saved}
              description="The global list, with this project’s changes. Reword a note, stop offering a model here, or offer one only here."
              onNote={(id, note) => (setNote(id, { note }), flash(id))}
              onRemove={(id) => setNote(id, globalIds.has(id) ? { note: '', hidden: true } : null)}
              onReset={(id) => setNote(id, null)}
              onAdd={(e) => (setNote(e.id, { note: e.note }), flash(e.id))}
            />
          </ModelTable>
        </div>
      </SettingSection>
      <SettingSection title="Commands">
        <p className="m-0 py-4 text-xs text-text-disabled">The rest of the page is unchanged.</p>
      </SettingSection>
    </SettingsFrame>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(pickState)
  useDesignReport(state)
  const go = (k: StateKey) => {
    setState(k)
    history.replaceState(null, '', `?state=${k}`)
  }
  return (
    <div className={cx('min-h-dvh bg-canvas', DESIGN_PANEL_CLEARANCE)}>
      <ProjectBody key={state} state={state} />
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
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
