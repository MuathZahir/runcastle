import { AGENT_RUNTIMES, EffortLevel, MODEL_STEP_LABEL, MODEL_STEPS, modelName } from '@runcastle/core'
import type { AgentRuntime, ModelRow, ModelRowKey } from '@runcastle/core'
import type { RowSetting, TableModel, TableRow } from '../components/settings/ModelTable'
import type { OfferedModel } from '../components/settings/OfferedModels'
import type { ModelTableView } from './api'
import { relativeAge } from './prep-findings'
import { RUNTIME_LABEL } from './settings'

/**
 * The model table's data, as its components take it (a-models-page-you-can-scan):
 * the server's `settings.modelTable` turned into rows, pickable models, the
 * models agents choose from and the sources line. Pure, so the two pages stay
 * thin views over this module.
 */

/** The kinds of work, in table order, each named for what it is (decision 19). */
export const MODEL_KINDS: readonly { key: ModelRowKey; label: string; description: string }[] = MODEL_STEPS.map((step) => ({
  key: step,
  ...MODEL_STEP_LABEL[step],
}))

/** A stored row as the table's cells: each unset cell `null`. */
function cells(row: ModelRow | undefined): RowSetting {
  return { model: row?.model ?? null, effort: row?.effort ?? null, fast: row?.fast ?? null }
}

/** "15 Dec", or the date as the runtime wrote it when it is not one. */
function shortDate(at: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Every model this machine offers, readable, with its note and a quiet hint (decision 14). */
export function tableModels(view: ModelTableView): TableModel[] {
  const byId = new Map(view.models.map((m) => [m.id, m]))
  return view.models.map((m) => {
    const replacement = m.retires ? (byId.get(m.retires.replacement)?.label ?? modelName(m.retires.replacement, m.runtime)) : null
    const hint = m.retires ? `Retires ${shortDate(m.retires.at)} → ${replacement}` : m.isNew ? 'New' : undefined
    return {
      id: m.id,
      label: m.label,
      runtime: m.runtime,
      ...(m.note ? { note: m.note } : {}),
      efforts: m.efforts,
      fast: m.fast,
      ...(hint ? { hint } : {}),
    }
  })
}

/** What one kind of work resolves to globally, cell by cell: its own, else the Default row's. */
function resolvedGlobal(view: ModelTableView, key: ModelRowKey): { model: string; effort: string | null; fast: boolean } {
  const def = view.global.default
  const own = key === 'default' ? def : view.global[key]
  return {
    model: own?.model ?? def.model ?? '',
    effort: own?.effort ?? def.effort ?? null,
    fast: own?.fast ?? def.fast ?? false,
  }
}

/** Settings → Models: the Default row, then every kind of work following it until set (decision 10). */
export function globalTableRows(view: ModelTableView): TableRow[] {
  const def = resolvedGlobal(view, 'default')
  const follows = { from: 'Default', ...def }
  return [
    { key: 'default', label: 'Default', description: 'Any work below you leave unset', own: cells(view.global.default) },
    ...MODEL_KINDS.map((k) => ({ ...k, own: cells(view.global[k.key]), follows })),
  ]
}

/**
 * This project's table (decision 13): its own row, then its own Default, then
 * the global row, then the global Default. Each unset cell names where its
 * value comes from.
 */
export function projectTableRows(view: ModelTableView): TableRow[] {
  const rows = view.project?.rows ?? {}
  const pdef = cells(rows.default)
  const defaultRow: TableRow = {
    key: 'default',
    label: 'Default',
    description: 'Any work below this project leaves unset',
    own: pdef,
    follows: { from: 'Global', ...resolvedGlobal(view, 'default') },
  }
  return [
    defaultRow,
    ...MODEL_KINDS.map((k) => {
      const g = resolvedGlobal(view, k.key)
      return {
        ...k,
        own: cells(rows[k.key]),
        follows: {
          from: pdef.model !== null ? 'Project default' : 'Global',
          effortFrom: pdef.effort !== null ? 'Project default' : 'Global',
          model: pdef.model ?? g.model,
          effort: pdef.effort ?? g.effort,
          fast: pdef.fast ?? g.fast,
        },
      }
    }),
  ]
}

/** The models agents choose from, on the global page: every model with a note. */
export function offeredGlobal(view: ModelTableView): OfferedModel[] {
  return view.models.flatMap((m) => (m.note ? [{ id: m.id, note: m.note }] : []))
}

/**
 * The models agents choose from in a project (decision 20): each global one
 * following its global note until the project writes its own or stops offering
 * it, then the models offered only here.
 */
export function offeredProject(view: ModelTableView): OfferedModel[] {
  const notes = view.project?.notes ?? {}
  const global = view.models.filter((m) => m.note)
  const globalIds = new Set(global.map((m) => m.id))
  return [
    ...global.map((m) => ({ id: m.id, note: notes[m.id]?.note ?? '', inherited: m.note as string, hidden: notes[m.id]?.hidden ?? false })),
    ...Object.entries(notes).flatMap(([id, n]) => (!globalIds.has(id) && n.note ? [{ id, note: n.note }] : [])),
  ]
}

/** Whether a model is offered globally, so a project hides it rather than dropping its own note. */
export function offeredGlobally(view: ModelTableView, id: string): boolean {
  return view.models.some((m) => m.id === id && !!m.note)
}

/** The models added by hand, for the sources line's chips. */
export function addedByHand(view: ModelTableView): { id: string; label: string }[] {
  return view.models.filter((m) => m.custom).map((m) => ({ id: m.id, label: m.label }))
}

/**
 * Where the models come from, one quiet item per runtime: its count, or why it
 * could not list them and when it last did (decision 5).
 */
export function sourceLines(view: ModelTableView, now = Date.now()): { runtime: AgentRuntime; text: string; trouble?: boolean }[] {
  return AGENT_RUNTIMES.map((runtime) => {
    const source = view.discovery.sources[runtime]
    const name = RUNTIME_LABEL[runtime]
    if (source.status === 'failed') {
      const since = source.lastSuccessAt === undefined ? '' : ` · last listed ${relativeAge(source.lastSuccessAt, now)}`
      return { runtime, text: `${name}: can’t list models, ${source.error ?? 'unknown error'}${since}`, trouble: true }
    }
    if (source.status === 'never') return { runtime, text: `${name}: not listed yet` }
    const count = view.models.filter((m) => m.runtime === runtime).length
    return { runtime, text: `${name}: ${count} ${count === 1 ? 'model' : 'models'}` }
  })
}

/**
 * Each runtime that cannot list its models while a row runs on it, with those
 * rows (decision 5): the orange line under the table. A runtime no row uses
 * stays a grey item in the sources line.
 */
export function runtimeTroubles(view: ModelTableView, rows: readonly TableRow[]): { runtime: AgentRuntime; rows: string[]; error: string }[] {
  const runtimeOf = new Map(view.models.map((m) => [m.id, m.runtime]))
  return AGENT_RUNTIMES.flatMap((runtime) => {
    const source = view.discovery.sources[runtime]
    if (source.status !== 'failed') return []
    const using = rows.filter((r) => runtimeOf.get(r.own.model ?? r.follows?.model ?? '') === runtime).map((r) => r.label)
    return using.length > 0 ? [{ runtime, rows: using, error: source.error ?? 'unknown error' }] : []
  })
}


/** The view with one row change applied, as the page shows it before the write's answer. */
export function withRowChange(view: ModelTableView, row: ModelRowKey, change: Partial<RowSetting> | 'reset'): ModelTableView {
  const apply = (own: ModelRow | undefined, keepModel: boolean): ModelRow => {
    if (change === 'reset') return keepModel && own?.model ? { model: own.model } : {}
    const next: Record<string, unknown> = { ...own }
    for (const key of ['model', 'effort', 'fast'] as const) {
      if (!(key in change)) continue
      const value = change[key]
      if (value === null || value === undefined) delete next[key]
      else next[key] = value
    }
    return next as ModelRow
  }
  if (view.project) {
    return { ...view, project: { ...view.project, rows: { ...view.project.rows, [row]: apply(view.project.rows[row], false) } } }
  }
  // The global Default row always keeps its model.
  return { ...view, global: { ...view.global, [row]: apply(view.global[row], row === 'default') } }
}

/** A row change as the server takes it: an effort the picker offered is one of the levels models report. */
export type RowWrite = 'reset' | { model?: string | null; effort?: EffortLevel | null; fast?: boolean | null }

export function rowWrite(change: Partial<RowSetting> | 'reset'): RowWrite {
  if (change === 'reset') return change
  const { effort, ...rest } = change
  if (effort === undefined) return rest
  const level = EffortLevel.safeParse(effort)
  return { ...rest, effort: effort === null || !level.success ? null : level.data }
}
