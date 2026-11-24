import { eq } from 'drizzle-orm'
import {
  CURATED_MODELS,
  MODEL_STEP_LABEL,
  MODEL_STEPS,
  ModelNotes,
  ModelRows,
  modelEntryFor,
  modelName,
  modelRoster,
  offeredModels,
  resolveModelRun,
  type AgentRuntime,
  type DiscoverySnapshot,
  type EffortLevel,
  type Feature,
  type ModelEntry,
  type ModelNoteChange,
  type ModelPick,
  type ModelRow,
  type ModelRowKey,
  type ModelRun,
  type ModelStep,
  type Project,
  type RuncastleConfig,
} from '@runcastle/core'
import { configPath } from '@runcastle/core/paths'
import type { AppCtx } from '../db/types'
import { projects } from '../db/schema'
import { InvalidInputError } from '../errors'
import { modelControls } from '../threads/model-catalog'
import { emitProject } from './events'
import { discoverySnapshot, rosterConfig } from './model-discovery'
import { allProjects, requireProjectById } from './repo'
import { GLOBAL_EVENT_KEY, readRawConfig, saveRawConfig, type SettingsIO } from './settings'

/**
 * The model table (a-models-page-you-can-scan): which model, effort and fast
 * mode each kind of work runs on, globally and per project, and the models
 * agents choose from. The reads Settings → Models and "This project" render,
 * the writes they make (each emits `settings.updated`), and what every launch
 * resolves through.
 */

// ---- what a launch runs on ----

/**
 * What a kind of work runs on in `project` now: the table's model, effort and
 * fast mode (`resolveModelRun`), an effort the model does not offer dropped so
 * it starts on its own. `pick` is a feature's or a worker's own model, which
 * wins over every row.
 */
export function modelRunFor(ctx: AppCtx, kind: ModelStep, project: Project | null, pick?: ModelPick | null): ModelRun {
  const config = rosterConfig(ctx)
  const roster = modelRoster(config)
  return resolveModelRun(kind, config, project, {
    pick: pick ?? null,
    effortsOf: (entry) => modelControls(entry.runtime, roster, entry.id).efforts,
  })
}

/**
 * A feature's own model and effort (the epic's pick, decision 8): what its lead
 * and side chats start on before the Running a feature row. Never its workers'.
 */
export function featurePick(feature: Pick<Feature, 'model' | 'effort'>): ModelPick {
  return { model: feature.model, effort: feature.effort }
}

// ---- the models agents choose from ----

/** One model agents may choose, with the note that says when. */
export interface AnnotatedModel {
  id: string
  runtime: AgentRuntime
  note: string
}

/**
 * The models agents choose from in a project (decisions 4 and 20): the global
 * notes with the project's changes applied. This is the whole set a lead may
 * give a worker ({@link requireAnnotatedModels}) and an epic a feature; with no
 * project, the global notes alone.
 */
export function annotatedModels(ctx: AppCtx, project: Pick<Project, 'modelNotes'> | null): AnnotatedModel[] {
  return offeredModels(rosterConfig(ctx), project?.modelNotes)
}

/**
 * Refuse any agent-chosen model outside the project's noted models. A model
 * without a note is on the roster, but an agent has no stated reason to pick
 * it. Blank still clears, so it passes. The message names the noted models so
 * the agent can correct itself in one step.
 */
export function requireAnnotatedModels(
  ctx: AppCtx,
  project: Pick<Project, 'modelNotes'> | null,
  values: readonly (string | null | undefined)[],
): void {
  const ids = values.flatMap((v) => v?.trim() || [])
  if (ids.length === 0) return
  const allowed = annotatedModels(ctx, project).map((m) => m.id)
  const refused = ids.find((id) => !allowed.includes(id))
  if (refused === undefined) return
  throw new InvalidInputError(
    allowed.length === 0
      ? `model "${refused}" has no note in Settings → Models, so agents may not pick it — no model has one, so omit \`model\``
      : `model "${refused}" has no note in Settings → Models, so agents may not pick it — pick one of ${allowed.join(', ')} or omit \`model\``,
  )
}

// ---- the table, as Settings reads it ----

/** A model the table's pickers offer, readable, with what it supports. */
export interface TableModelView {
  id: string
  /** "Opus 5.5 · 1M", never the raw id. */
  label: string
  runtime: AgentRuntime
  /** The global note, when it has one. */
  note?: string
  efforts: EffortLevel[]
  fast: boolean
  /** Its runtime's latest listing found it for the first time. */
  isNew: boolean
  /** A notice the runtime carries: when it retires, and what replaces it. */
  retires?: { at: string; replacement: string }
  /** Added by hand, so it can be removed. */
  custom: boolean
}

export interface ModelTableView {
  /** The global table: the Default row (its model always set) and each kind of work's own cells. */
  global: Record<ModelRowKey, ModelRow>
  /** The project's own rows and note changes; null on the global page. */
  project: { rows: ModelRows; notes: ModelNotes } | null
  models: TableModelView[]
  /** Where the models came from, per runtime. */
  discovery: DiscoverySnapshot
  /** The Default model is set by an environment variable, so the page cannot change it. */
  modelLockedBy?: string
}

/** The models the operator added by hand: on no runtime's list and not curated. */
function handAdded(config: RuncastleConfig, discovery: DiscoverySnapshot): ModelEntry[] {
  const curated = new Set(CURATED_MODELS.map((m) => m.id))
  const listed = new Set(Object.values(discovery.sources).flatMap((s) => s.models.map((m) => m.id)))
  return config.models.filter((m) => !curated.has(m.id) && !listed.has(m.id))
}

/**
 * Two models whose readable names collide (a dated snapshot beside its plain
 * id: both "Haiku 4.5") keep apart in the pickers: the dated one gains its
 * date, and any still alike show their id.
 */
function distinctLabels(models: TableModelView[]): TableModelView[] {
  const count = (list: TableModelView[]) => list.reduce((n, m) => n.set(m.label, (n.get(m.label) ?? 0) + 1), new Map<string, number>())
  const dated = (m: TableModelView) => {
    const d = /-(\d{4})(\d{2})(\d{2})(?:\[1m\])?$/.exec(m.id)
    return d ? { ...m, label: `${m.label} · ${d[1]}-${d[2]}-${d[3]}` } : m
  }
  const first = count(models)
  const withDates = models.map((m) => ((first.get(m.label) ?? 0) > 1 ? dated(m) : m))
  const second = count(withDates)
  return withDates.map((m) => ((second.get(m.label) ?? 0) > 1 ? { ...m, label: m.id } : m))
}

/** Everything the model table shows, globally or for one project. */
export function modelTable(ctx: AppCtx, projectId?: string, io: SettingsIO = {}): ModelTableView {
  const env = io.env ?? process.env
  const config = ctx.config
  const discovery = discoverySnapshot(ctx)
  const roster = modelRoster(rosterConfig(ctx))
  const custom = new Set(handAdded(config, discovery).map((m) => m.id))
  const found = new Map(
    Object.values(discovery.sources).flatMap((source) =>
      source.models.map((m) => [m.id, { model: m, isNew: source.newIds.includes(m.id) }] as const),
    ),
  )
  const models = distinctLabels(roster.map((m): TableModelView => {
    const listed = found.get(m.id)
    const controls = modelControls(m.runtime, roster, m.id)
    return {
      id: m.id,
      label: modelName(m.id, m.runtime),
      runtime: m.runtime,
      ...(m.note?.trim() ? { note: m.note.trim() } : {}),
      efforts: controls.efforts,
      fast: controls.fast,
      isNew: listed?.isNew ?? false,
      ...(listed?.model.retirement ? { retires: listed.model.retirement } : {}),
      custom: custom.has(m.id),
    }
  }))
  const global = {
    default: { model: config.model, ...(config.effort ? { effort: config.effort } : {}), ...(config.fast !== undefined ? { fast: config.fast } : {}) },
    ...Object.fromEntries(MODEL_STEPS.map((step) => [step, config.steps[step] ?? {}])),
  } as Record<ModelRowKey, ModelRow>
  const project = projectId === undefined ? null : requireProjectById(ctx, projectId)
  const locked = env.RUNCASTLE_MODEL ? 'RUNCASTLE_MODEL' : undefined
  return {
    global,
    project: project ? { rows: project.modelRows ?? {}, notes: project.modelNotes ?? {} } : null,
    models,
    discovery,
    ...(locked ? { modelLockedBy: locked } : {}),
  }
}

// ---- writes ----

/** One change to a row: a cell set (a value) or cleared to follow (`null`), or the whole row reset. */
export type RowChange = { model?: string | null; effort?: EffortLevel | null; fast?: boolean | null } | 'reset'

/** A row's cells with `change` applied; a cell cleared is left out, so it follows. */
function applyRowChange(own: ModelRow, change: RowChange): ModelRow {
  if (change === 'reset') return {}
  const next: Record<string, unknown> = { ...own }
  for (const key of ['model', 'effort', 'fast'] as const) {
    if (!(key in change)) continue
    const value = change[key]
    if (value === null || value === undefined) delete next[key]
    else next[key] = value
  }
  return next as ModelRow
}

/** A row's name, as a person reads it. */
function rowName(row: ModelRowKey): string {
  return row === 'default' ? 'Default' : MODEL_STEP_LABEL[row].label
}

/** Refuse a model the machine does not offer: the table only picks from the roster. */
function requireOffered(ctx: AppCtx, id: string): void {
  if (!modelRoster(rosterConfig(ctx)).some((m) => m.id === id)) {
    throw new InvalidInputError(`model "${id}" is not one this machine offers — add it by id first`)
  }
}

function describeChange(change: RowChange): string {
  if (change === 'reset') return 'reset'
  return Object.entries(change)
    .map(([key, value]) => `${key} ${value === null ? 'follows' : `set to ${String(value)}`}`)
    .join(', ')
}

/**
 * Write one row of the table: the global one, or a project's (`projectId`).
 * The global Default row always has a model, so clearing it is refused, and
 * resetting it clears only its effort and fast mode. Write-through, as every
 * global setting: the config file and `ctx.config` in place, so the next
 * launch runs on it.
 */
export function setModelRow(
  ctx: AppCtx,
  input: { projectId?: string; row: ModelRowKey; change: RowChange },
  io: SettingsIO = {},
): void {
  const { row, change } = input
  if (change !== 'reset' && change.model) requireOffered(ctx, change.model)
  const message = `${rowName(row)}: ${describeChange(change)}`

  if (input.projectId !== undefined) {
    const project = requireProjectById(ctx, input.projectId)
    const rows: ModelRows = { ...(project.modelRows ?? {}) }
    const next = applyRowChange(rows[row] ?? {}, change)
    if (Object.keys(next).length === 0) delete rows[row]
    else rows[row] = next
    ctx.db
      .update(projects)
      .set({ modelRows: Object.keys(rows).length ? ModelRows.parse(rows) : null })
      .where(eq(projects.id, project.id))
      .run()
    emitProject(ctx, project.id, { type: 'settings.updated', message, data: { key: `modelRows.${row}`, scope: 'project', value: next } })
    return
  }

  const env = io.env ?? process.env
  const configFile = io.configFile ?? configPath()
  const raw = readRawConfig(configFile)
  const config = ctx.config as Record<string, unknown>
  if (row === 'default') {
    if (change !== 'reset' && change.model === null) throw new InvalidInputError('the Default row always has a model')
    if (change !== 'reset' && change.model && env.RUNCASTLE_MODEL) {
      throw new InvalidInputError('the Default model is set by environment variable RUNCASTLE_MODEL; unset it to edit')
    }
    const own: ModelRow = {
      model: (raw.model as string | undefined) ?? ctx.config.model,
      ...(typeof raw.effort === 'string' ? { effort: raw.effort as EffortLevel } : {}),
      ...(typeof raw.fast === 'boolean' ? { fast: raw.fast } : {}),
    }
    const next = applyRowChange(own, change)
    for (const key of ['effort', 'fast'] as const) {
      if (next[key] === undefined) {
        delete raw[key]
        delete config[key]
      } else {
        raw[key] = next[key]
        config[key] = next[key]
      }
    }
    if (next.model && change !== 'reset' && change.model) {
      raw.model = next.model
      config.model = next.model
    }
    saveRawConfig(configFile, raw)
    emitProject(ctx, GLOBAL_EVENT_KEY, { type: 'settings.updated', message, data: { key: 'modelRows.default', scope: 'global', value: next } })
    return
  }

  const steps = { ...((raw.steps as Record<string, ModelRow> | undefined) ?? {}) }
  const next = applyRowChange(steps[row] ?? {}, change)
  if (Object.keys(next).length === 0) delete steps[row]
  else steps[row] = next
  raw.steps = steps
  saveRawConfig(configFile, raw)
  config.steps = { ...ctx.config.steps, [row]: next }
  if (Object.keys(next).length === 0) delete (config.steps as Record<string, unknown>)[row]
  emitProject(ctx, GLOBAL_EVENT_KEY, { type: 'settings.updated', message, data: { key: `modelRows.${row}`, scope: 'global', value: next } })
}

/** Write the roster (the operator's own entries), file and `ctx.config` both. */
function writeModels(ctx: AppCtx, models: ModelEntry[], io: SettingsIO): void {
  const configFile = io.configFile ?? configPath()
  const raw = readRawConfig(configFile)
  raw.models = models
  saveRawConfig(configFile, raw)
  ;(ctx.config as Record<string, unknown>).models = models
}

/**
 * Offer a model to agents with a note, change its note, or stop offering it
 * (`note` null or blank). Globally the note lives on the model's roster entry;
 * an entry kept only for its note goes with it. In a project (decision 20),
 * `note` is the project's own, `hidden` stops offering a globally offered
 * model there, and `null` with neither goes back to the global note.
 */
export function setModelNote(
  ctx: AppCtx,
  input: { projectId?: string; id: string; note: string | null; hidden?: boolean },
  io: SettingsIO = {},
): void {
  const id = input.id.trim()
  const note = input.note?.trim() ?? ''
  if (note) requireOffered(ctx, id)
  const label = modelName(id, modelEntryFor(id, rosterConfig(ctx)).runtime)

  if (input.projectId !== undefined) {
    const project = requireProjectById(ctx, input.projectId)
    const notes: ModelNotes = { ...(project.modelNotes ?? {}) }
    const change: ModelNoteChange | null = input.hidden ? { hidden: true } : note ? { note } : null
    if (change) notes[id] = change
    else delete notes[id]
    ctx.db
      .update(projects)
      .set({ modelNotes: Object.keys(notes).length ? ModelNotes.parse(notes) : null })
      .where(eq(projects.id, project.id))
      .run()
    const message = input.hidden ? `${label} not offered in this project` : note ? `${label} offered: ${note}` : `${label} follows the global note`
    emitProject(ctx, project.id, { type: 'settings.updated', message, data: { key: `modelNotes.${id}`, scope: 'project', value: change } })
    return
  }

  const config = rosterConfig(ctx)
  const discovery = discoverySnapshot(ctx)
  const custom = new Set(handAdded(ctx.config, discovery).map((m) => m.id))
  const runtime = modelEntryFor(id, config).runtime
  const own = ctx.config.models.filter((m) => m.id !== id)
  const at = ctx.config.models.findIndex((m) => m.id === id)
  const kept = note ? { id, runtime, note } : custom.has(id) ? { id, runtime } : null
  const models = kept ? (at < 0 ? [...own, kept] : [...own.slice(0, at), kept, ...own.slice(at)]) : own
  writeModels(ctx, models, io)
  const message = note ? `${label} offered to agents: ${note}` : `${label} no longer offered to agents`
  emitProject(ctx, GLOBAL_EVENT_KEY, { type: 'settings.updated', message, data: { key: `modelNotes.${id}`, scope: 'global', value: note || null } })
}

/** Add a model by id, with the runtime it runs on (never guessed from the id). */
export function addModel(ctx: AppCtx, input: { id: string; runtime: AgentRuntime }, io: SettingsIO = {}): void {
  const id = input.id.trim()
  if (!id) throw new InvalidInputError('enter a model id')
  if (modelRoster(rosterConfig(ctx)).some((m) => m.id === id)) throw new InvalidInputError(`${id} is already offered`)
  writeModels(ctx, [...ctx.config.models, { id, runtime: input.runtime }], io)
  emitProject(ctx, GLOBAL_EVENT_KEY, {
    type: 'settings.updated',
    message: `${id} added`,
    data: { key: 'models', scope: 'global', value: { id, runtime: input.runtime } },
  })
}

/** The rows that run on `id`, named for a person: the global ones, then each project's. */
export function rowsUsing(ctx: AppCtx, id: string): string[] {
  const used: string[] = []
  if (ctx.config.model === id) used.push('Default')
  for (const step of MODEL_STEPS) if (ctx.config.steps[step]?.model === id) used.push(MODEL_STEP_LABEL[step].label)
  for (const project of allProjects(ctx)) {
    for (const [row, cells] of Object.entries(project.modelRows ?? {})) {
      if (cells?.model === id) used.push(`${rowName(row as ModelRowKey)} in ${project.name}`)
    }
  }
  return used
}

/**
 * Remove a model added by hand (decision 14). Refused while a row runs on it,
 * naming the rows, since removing it would leave them on a model the machine no
 * longer offers.
 */
export function removeModel(ctx: AppCtx, input: { id: string }, io: SettingsIO = {}): void {
  const id = input.id
  const custom = handAdded(ctx.config, discoverySnapshot(ctx))
  if (!custom.some((m) => m.id === id)) throw new InvalidInputError(`${id} was not added by hand, so it cannot be removed`)
  const used = rowsUsing(ctx, id)
  if (used.length > 0) {
    const rows = used.length === 1 ? used[0] : `${used.slice(0, -1).join(', ')} and ${used.at(-1)}`
    throw new InvalidInputError(`${rows} ${used.length === 1 ? 'runs' : 'run'} on ${id}: pick another model there first`)
  }
  writeModels(ctx, ctx.config.models.filter((m) => m.id !== id), io)
  emitProject(ctx, GLOBAL_EVENT_KEY, { type: 'settings.updated', message: `${id} removed`, data: { key: 'models', scope: 'global', value: { removed: id } } })
}
