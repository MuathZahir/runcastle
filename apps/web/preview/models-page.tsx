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
import { ModelTable, RuntimeTrouble } from '../src/components/settings/ModelTable'
import { ModelSources, OfferedRows } from '../src/components/settings/OfferedModels'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DESIGN_PANEL_CLEARANCE, DesignPanel, makeDeadEnd } from './design-panel-kit'
import { applyChange, globalRows, LIST, SettingsFrame, tableModels, UNSET, type Settings } from './models-page-data'

/**
 * Settings → Models (a-models-page-you-can-scan): one table of model, effort
 * and fast mode per kind of work under a Default row, then, in the same table,
 * the models agents choose from, each beside its note. Where the models come
 * from is one quiet line under it.
 *
 * States: ?state=fresh | set | add-by-id | codex-trouble.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'fresh' | 'set' | 'add-by-id' | 'codex-trouble'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'fresh', label: 'Nothing set', hint: 'A new install: every row follows Default, shown in grey, and no model is offered to agents yet.' },
  { key: 'set', label: 'Some rows set', hint: 'Planning on Opus 5.5 extra high with fast mode; Building parts on Sonnet; Test drives on a model with no effort levels. Three models offered to agents.' },
  { key: 'add-by-id', label: 'Adding a model by id', hint: 'Add by id opened under the table; one model already added by hand.' },
  { key: 'codex-trouble', label: 'Codex can’t list models', hint: 'Review runs on a Codex model while Codex is logged out: the error shows in orange under the table.' },
]

const params = new URLSearchParams(location.search)
const pickState = (): StateKey => STATES.find((s) => s.key === params.get('state'))?.key ?? 'fresh'

const FRESH: Settings = { default: { model: 'claude-opus-5-5', effort: null, fast: false } }
const SET: Settings = {
  default: { model: 'claude-opus-5-5[1m]', effort: 'high', fast: false },
  project: { model: 'claude-opus-5-5', effort: 'xhigh', fast: true },
  worker: { model: 'claude-sonnet-5-5', effort: null, fast: null },
  prepare: { model: 'claude-haiku-4-5', effort: null, fast: null },
}
const TROUBLE: Settings = { ...SET, review: { model: 'gpt-5.6-sol', effort: 'high', fast: null } }

const startFor = (state: StateKey): Settings => (state === 'fresh' ? FRESH : state === 'codex-trouble' ? TROUBLE : SET)

const CLAUDE_LINE = { runtime: 'claude-code' as const, text: 'Claude Code: 9 models' }

function ModelsBody({ state }: { state: StateKey }) {
  const [settings, setSettings] = useState<Settings>(() => startFor(state))
  const [list, setList] = useState(() => (state === 'fresh' ? LIST.map((m) => ({ ...m, note: '' })) : LIST))
  const [saved, setSaved] = useState<string | null>(null)
  const trouble = state === 'codex-trouble'
  const codexLine = trouble
    ? { runtime: 'codex' as const, text: 'Codex: can’t list models, log in to Codex · last listed 3 days ago', trouble: true }
    : { runtime: 'codex' as const, text: 'Codex: 4 models' }
  // The orange line names only rows that run on Codex (decision 5).
  const codexRows = trouble
    ? globalRows(settings)
        .filter((r) => (r.own.model ?? r.follows?.model ?? '').startsWith('gpt-'))
        .map((r) => r.label)
    : []
  const flash = (key: string) => {
    setSaved(key)
    setTimeout(() => setSaved(null), 1400)
  }
  const setNote = (id: string, note: string) => setList((l) => l.map((m) => (m.id === id ? { ...m, note } : m)))
  const models = tableModels(list)
  return (
    <SettingsFrame page="models" title="Models" subtitle="Which model does each kind of work, and which models agents may choose.">
      <ModelTable
        rows={globalRows(settings)}
        models={models}
        saved={saved}
        onChange={(row, change) => {
          setSettings((s) => (row === 'default' && change === 'reset' ? { ...s, default: { ...UNSET, model: 'claude-opus-5-5' } } : applyChange(s, row, change)))
          flash(row)
        }}
        notice={
          codexRows.length > 0 && (
            <RuntimeTrouble runtime="codex" rows={codexRows} error="no Codex models cache, log in to Codex" />
          )
        }
      >
        <OfferedRows
          offered={list.filter((m) => m.note !== '').map((m) => ({ id: m.id, note: m.note }))}
          models={models}
          saved={saved}
          onNote={(id, note) => (setNote(id, note), flash(id))}
          onRemove={(id) => setNote(id, '')}
          onAdd={(e) => (setNote(e.id, e.note), flash(e.id))}
        />
      </ModelTable>
      <ModelSources
        lines={[CLAUDE_LINE, codexLine]}
        added={list.filter((m) => m.custom).map((m) => ({ id: m.id, label: m.label }))}
        addOpen={state === 'add-by-id'}
        onRefresh={() => {}}
        onAddById={(e) => setList((l) => [...l, { ...e, label: e.id, note: '', custom: true }])}
        onRemove={(id) => setList((l) => l.filter((m) => m.id !== id))}
      />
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
      <ModelsBody key={state} state={state} />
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
