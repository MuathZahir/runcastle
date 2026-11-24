import { useRef, type ReactNode } from 'react'
import { filterSettings, type SettingsPage } from '../src/lib/settings'
import { SettingsRail } from '../src/components/settings/SettingsRail'
import type { AgentRuntime } from '@runcastle/core'
import type { RowSetting, TableModel, TableRow } from '../src/components/settings/ModelTable'

/**
 * Sample data and the dialog frame for the a-models-page-you-can-scan design
 * pages: Settings → Models and the model part of "This project".
 */

const OPUS = ['low', 'medium', 'high', 'xhigh', 'max']
const CLAUDE = ['low', 'medium', 'high', 'max']

/** A model this machine offers, with the note that offers it to agents. */
export interface ListModel {
  id: string
  label: string
  runtime: AgentRuntime
  note: string
  /** Added by hand, so it can be removed. */
  custom: boolean
  isNew?: boolean
  retires?: string
}

/** Every model this sample machine offers, with readable names. */
export const LIST: ListModel[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', runtime: 'claude-code', note: '', custom: false },
  { id: 'claude-opus-5-5[1m]', label: 'Opus 5.5 · 1M', runtime: 'claude-code', note: 'Use for more involved, complex work + any UI/UX work', custom: false },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', runtime: 'claude-code', note: 'Use for most non-UI medium difficulty tasks', custom: false },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', runtime: 'claude-code', note: 'Use for simpler, more mechanical work', custom: false },
  { id: 'claude-fable-5-2', label: 'Fable 5.2', runtime: 'claude-code', note: '', custom: false, isNew: true },
  { id: 'claude-opus-5', label: 'Opus 5', runtime: 'claude-code', note: '', custom: false },
  { id: 'claude-sonnet-5', label: 'Sonnet 5', runtime: 'claude-code', note: '', custom: false },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', runtime: 'claude-code', note: '', custom: false },
  { id: 'claude-opus-4-8', label: 'Opus 4.8', runtime: 'claude-code', note: '', custom: true },
  { id: 'gpt-5.6-sol', label: '5.6 Sol', runtime: 'codex', note: '', custom: false },
  { id: 'gpt-5.6-mini', label: '5.6 Mini', runtime: 'codex', note: '', custom: false },
  { id: 'gpt-5.5-sol', label: '5.5 Sol', runtime: 'codex', note: '', custom: false, retires: '2026-12-15 → 5.6 Sol' },
  { id: 'gpt-5.5-codex', label: '5.5 Codex', runtime: 'codex', note: '', custom: false },
]

const EFFORTS: Record<string, string[]> = {
  'claude-opus-5-5': OPUS,
  'claude-opus-5-5[1m]': OPUS,
  'claude-sonnet-5-5': CLAUDE,
  'claude-haiku-5-5': CLAUDE,
  'claude-fable-5-2': OPUS,
  'claude-opus-5': CLAUDE,
  'claude-sonnet-5': CLAUDE,
  'claude-haiku-4-5': [],
  'claude-opus-4-8': CLAUDE,
  'gpt-5.6-sol': ['low', 'medium', 'high', 'xhigh'],
  'gpt-5.6-mini': ['low', 'medium', 'high'],
  'gpt-5.5-sol': ['low', 'medium', 'high'],
  'gpt-5.5-codex': ['low', 'medium', 'high'],
}
const FAST = new Set(['claude-opus-5-5', 'claude-opus-5-5[1m]'])

export const tableModels = (list: ListModel[]): TableModel[] =>
  list.map((m) => ({
    id: m.id,
    label: m.label,
    runtime: m.runtime,
    ...(m.note ? { note: m.note } : {}),
    efforts: EFFORTS[m.id] ?? CLAUDE,
    fast: FAST.has(m.id),
    ...(m.retires ? { hint: `Retires ${m.retires}` } : m.isNew ? { hint: 'New' } : {}),
  }))

/**
 * The kinds of work, in table order (decisions 9 and 19): each named for what
 * it does, with the app's own word for it in the description.
 */
export const KINDS: { key: string; label: string; description: string }[] = [
  { key: 'project', label: 'Planning', description: 'Epics, which turn your requests into features' },
  { key: 'chat', label: 'Running a feature', description: 'The agent you talk with in each feature’s chat' },
  { key: 'worker', label: 'Building parts', description: 'Workers a feature’s agent starts for parts of it' },
  { key: 'review', label: 'Reviewing', description: 'Checks a feature before you try it' },
  { key: 'prepare', label: 'Test drives', description: 'Gets the app ready for you to try it' },
]

export const UNSET: RowSetting = { model: null, effort: null, fast: null }

export type Settings = Record<string, RowSetting>

/** The global table: a Default row, then every kind following it until set. */
export function globalRows(s: Settings): TableRow[] {
  const def = s.default ?? UNSET
  const follows = { from: 'Default', model: def.model ?? 'claude-opus-5-5', effort: def.effort, fast: def.fast ?? false }
  return [
    { key: 'default', label: 'Default', description: 'Any work below you leave unset', own: def },
    ...KINDS.map((k) => ({ ...k, own: s[k.key] ?? UNSET, follows })),
  ]
}

/** What a global row resolves to, cell by cell. */
function resolved(s: Settings, key: string) {
  const def = s.default ?? UNSET
  const own = s[key] ?? UNSET
  return {
    model: own.model ?? def.model ?? 'claude-opus-5-5',
    effort: own.effort ?? def.effort,
    fast: own.fast ?? def.fast ?? false,
  }
}

/**
 * The project's table (decision 13): its own row, then its own Default, then
 * the global row, then the global Default.
 */
export function projectRows(global: Settings, project: Settings): TableRow[] {
  const pdef = project.default ?? UNSET
  const gdef = resolved(global, 'default')
  const defaultRow: TableRow = {
    key: 'default',
    label: 'Default',
    description: 'Any work below this project leaves unset',
    own: pdef,
    follows: { from: 'Global', ...gdef },
  }
  return [
    defaultRow,
    ...KINDS.map((k) => {
      const g = resolved(global, k.key)
      const pick = <T,>(own: T | null, fallback: T): [T, boolean] => (own !== null ? [own, true] : [fallback, false])
      const [model, m] = pick(pdef.model, g.model)
      const [effort] = pick(pdef.effort, g.effort)
      const [fast] = pick(pdef.fast, g.fast)
      return {
        ...k,
        own: project[k.key] ?? UNSET,
        follows: { from: m ? 'Project default' : 'Global', model, effort, fast },
      }
    }),
  ]
}

/** The settings dialog around a page: the real rail, the page header, a scrolling body. */
export function SettingsFrame({
  page,
  title,
  subtitle,
  children,
}: {
  page: SettingsPage
  title: string
  subtitle: string
  children: ReactNode
}) {
  const filterRef = useRef<HTMLInputElement>(null)
  const filter = { query: '', ...filterSettings('', []) }
  return (
    <div className="mx-auto my-6 w-[min(1040px,calc(100vw-48px))] overflow-hidden rounded-lg border border-border bg-surface-raised shadow-dialog">
      <div className="grid h-[min(760px,88vh)] grid-cols-[208px_minmax(0,1fr)]">
        <SettingsRail page={page} filter={filter} filterRef={filterRef} projectName="runcastle" onFilter={() => {}} onSelect={() => {}} />
        <section className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)] bg-surface">
          <div className="min-h-0 overflow-x-hidden overflow-y-auto px-8 pt-9 pb-12 [scrollbar-width:thin]">
            <header className="mb-8">
              <h2 className="m-0 text-lg font-semibold text-text">{title}</h2>
              <p className="mt-1 mb-0 text-sm text-text-tertiary">{subtitle}</p>
            </header>
            {children}
          </div>
        </section>
      </div>
    </div>
  )
}

/** Apply one row change to a settings map. */
export function applyChange(s: Settings, row: string, change: Partial<RowSetting> | 'reset'): Settings {
  if (change === 'reset') return { ...s, [row]: UNSET }
  const own = { ...(s[row] ?? UNSET), ...change }
  return { ...s, [row]: own }
}
