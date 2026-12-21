import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { RuncastleConfig, SettingField, SettingsUpdateInput, SettingsView } from '@runcastle/core'
import {
  ModelEntry,
  DEFAULT_DOCS_COMMIT_PREFIX,
  RuncastleConfig as RuncastleConfigSchema,
  upgradeModelConfig,
} from '@runcastle/core'
import { migrateCollapsedModelSteps } from '@runcastle/core/config-load'
import { configPath } from '@runcastle/core/paths'
import * as z from 'zod'
import { eq } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { discoverySnapshot } from './model-discovery'
import { projects } from '../db/schema'
import { InvalidInputError } from '../errors'
import { type EmitInput, emitProject } from './events'
import { recordHuman } from './findings'
import { allProjects, requireProjectById } from './repo'

/**
 * Settings backend (issue #46, SPEC §4). Two stores: global defaults in the
 * machine config file (`~/.runcastle/config.json`), per-project overrides
 * (model, devCommand) on project rows. Resolution is `project ??
 * global`, with `env` always winning (it locks the field). A global write is
 * write-through: it persists to the config file AND refreshes the in-memory
 * `ctx.config` IN PLACE, so the next session launch (reads `ctx.config`) and the
 * next run (fresh `loadConfig()` off the file) both pick up the change without a
 * server restart — while in-flight work keeps the config snapshot it started
 * with. Every mutation emits a `settings.updated` event.
 */

/**
 * Global (non-project) settings writes are machine-wide and belong to no
 * project, but issue #44 requires every event to carry a project id. They emit
 * under this sentinel project id (their own timeline), leaving `featureId` null.
 */
export const GLOBAL_EVENT_KEY = 'global'

/** Which override column a project-overridable field maps to. */
type ProjectColumn =
  | 'sessionBranch'
  | 'devCommand'
  | 'setupCommand'
  | 'verifyCommands'
  | 'knownFailures'
  | 'dbResetCommand'
  | 'driveSetupCommand'
  | 'driveStopCommand'
  | 'driveInstructions'
  | 'scenarioRunner'
  | 'docsCommitPrefix'

interface FieldDescriptor {
  key: string
  /** Global backing in the config file / schema; absent for project-only fields (devCommand). */
  configKey?: keyof RuncastleConfig
  /** Env var that, when set, wins and locks the field. */
  envVar?: string
  /** Project override column; absent for global-only fields (serverPort, …). */
  projectColumn?: ProjectColumn
  restartRequired: boolean
  /** Validates a written value; env strings are coerced first via `parseEnv`. */
  valueSchema: z.ZodType
  /** Coerce an env-var string to the field's value type (default: identity). */
  parseEnv: (raw: string) => unknown
  /** Product fallback for a project-only field. */
  defaultValue?: unknown
}

const idEnv = (raw: string): unknown => raw

const DESCRIPTORS: FieldDescriptor[] = [
  {
    key: 'serverPort',
    configKey: 'serverPort',
    envVar: 'RUNCASTLE_SERVER_PORT',
    restartRequired: true,
    valueSchema: z.number().int().positive(),
    parseEnv: (raw) => Number(raw),
  },
  // The Default row's model. A project's own lives in its model table
  // (`services/model-settings.ts`), with the rest of the table's writes.
  {
    key: 'model',
    configKey: 'model',
    envVar: 'RUNCASTLE_MODEL',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  // The operator's model roster: custom ids with the runtime they declared and
  // an optional use-case note, merged over core's curated list. Global-only and
  // written whole — there is no env var, because a roster is not a scalar.
  {
    key: 'models',
    configKey: 'models',
    restartRequired: false,
    valueSchema: z.array(ModelEntry),
    parseEnv: idEnv,
  },
  {
    key: 'sessionMcp',
    configKey: 'sessionMcp',
    envVar: 'RUNCASTLE_SESSION_MCP',
    restartRequired: false,
    valueSchema: z.enum(['inherit', 'runcastleOnly']),
    parseEnv: idEnv,
  },
  // The usage ping's switch. Read by the update check on each check (not
  // cached at boot), so no restart is needed.
  {
    key: 'usageSignal',
    configKey: 'usageSignal',
    envVar: 'RUNCASTLE_USAGE_SIGNAL',
    restartRequired: false,
    valueSchema: z.enum(['on', 'off']),
    parseEnv: idEnv,
  },
  // Read by the thread host when the usage limit stops a turn and again when the
  // reset comes, so no restart is needed (agents-are-woken-only-when-it-matters decision 25).
  {
    key: 'carryOnAfterLimit',
    configKey: 'carryOnAfterLimit',
    envVar: 'RUNCASTLE_CARRY_ON_AFTER_LIMIT',
    restartRequired: false,
    valueSchema: z.enum(['on', 'off']),
    parseEnv: idEnv,
  },
  // The two auto-compact ceilings (chats-compact-later-by-kind). Read at each
  // launch, so a change reaches the next chat or worker that starts.
  {
    key: 'chatCompactTokens',
    configKey: 'chatCompactTokens',
    envVar: 'RUNCASTLE_CHAT_COMPACT_TOKENS',
    restartRequired: false,
    valueSchema: z.number().int().min(0),
    parseEnv: (raw) => Number(raw),
  },
  {
    key: 'workerCompactTokens',
    configKey: 'workerCompactTokens',
    envVar: 'RUNCASTLE_WORKER_COMPACT_TOKENS',
    restartRequired: false,
    valueSchema: z.number().int().min(0),
    parseEnv: (raw) => Number(raw),
  },
  // The three prepared burn fields. Each keeps its global config twin (an
  // operator who set one machine-wide keeps it as the inherited fallback) and
  // gains a per-project override, because every one of them describes a REPO,
  // not a machine — "which tests are already red" cannot be a global answer
  // once a second project is open. Project preparation writes the override.
  {
    key: 'setupCommand',
    configKey: 'setupCommand',
    envVar: 'RUNCASTLE_SETUP_COMMAND',
    projectColumn: 'setupCommand',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  {
    key: 'verifyCommands',
    configKey: 'verifyCommands',
    envVar: 'RUNCASTLE_VERIFY_COMMANDS',
    projectColumn: 'verifyCommands',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  {
    key: 'knownFailures',
    configKey: 'knownFailures',
    envVar: 'RUNCASTLE_KNOWN_FAILURES',
    projectColumn: 'knownFailures',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  {
    key: 'devCommand',
    projectColumn: 'devCommand',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  // Project-only, and deliberately without a global twin or an env var: where
  // the orchestrator's commits land is a fact about ONE repo, and a machine
  // -wide default is exactly the silent state this field exists to replace.
  // Null means "not picked" — `git.resolveSessionBranch` detects at read time —
  // and only a write through here ever fills it.
  {
    key: 'sessionBranch',
    projectColumn: 'sessionBranch',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  {
    key: 'docsCommitPrefix',
    projectColumn: 'docsCommitPrefix',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
    defaultValue: DEFAULT_DOCS_COMMIT_PREFIX,
  },
  // Project-only (no global twin): the command that rebuilds this repo's dev
  // database from its migrations. Test drive offers it after a drive whose
  // branch carried migrations the branch you return to does not have — git
  // switches files, not databases, so the schema the drive applied outlives it.
  {
    key: 'dbResetCommand',
    projectColumn: 'dbResetCommand',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  // Project-only test-drive hooks. Deliberately opaque shell strings rather than
  // structured "services"/"migrate" fields: what it takes to bring a project up
  // is the part that differs most between stacks, and any schema we invented
  // here would encode one database's idea of the world into every other's.
  {
    key: 'driveSetupCommand',
    projectColumn: 'driveSetupCommand',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  {
    key: 'driveStopCommand',
    projectColumn: 'driveStopCommand',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  // Project-only (no global twin, no env var): how to EXERCISE this app once it
  // is up. Free text, injected verbatim into the test-drive review prompts — how
  // to drive an app is a fact about one repo, so a machine-wide value could only
  // ever describe somebody else's.
  {
    key: 'driveInstructions',
    projectColumn: 'driveInstructions',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
  // Project-only (no global twin, no env var): the drive-scenario runner, one
  // command with a `{file}` placeholder. Opaque like the drive hooks — runcastle
  // substitutes the path, runs it, and reads `ENTRY_URL=` from what it prints.
  {
    key: 'scenarioRunner',
    projectColumn: 'scenarioRunner',
    restartRequired: false,
    valueSchema: z.string().min(1),
    parseEnv: idEnv,
  },
]

const DEFAULTS = RuncastleConfigSchema.parse({})

/**
 * The settings that hold a command, by the label the settings page gives them.
 * A change to one is named by this label and never carries the value: a project
 * may write keys into its commands (the-event-log-holds-no-command-text decision 2).
 */
export const COMMAND_SETTING_LABELS: Readonly<Record<string, string>> = {
  setupCommand: 'Setup',
  verifyCommands: 'Verify',
  devCommand: 'Dev server',
  driveSetupCommand: 'Before a test drive',
  driveStopCommand: 'After a test drive',
  scenarioRunner: 'Scenario runner',
  dbResetCommand: 'Reset dev database',
}

/** A command setting's change, as event text: `the "Setup" command changed`. */
export function commandSettingChange(key: string, change: 'changed' | 'cleared'): string | undefined {
  const label = COMMAND_SETTING_LABELS[key]
  return label === undefined ? undefined : `the "${label}" command ${change}`
}

/**
 * The `settings.updated` event for one write (`value` null: cleared). A command
 * setting's names the setting and drops the value; any other keeps `message`.
 */
function settingEvent(key: string, scope: 'project' | 'global', value: unknown, message: string): EmitInput {
  const command = commandSettingChange(key, value === null ? 'cleared' : 'changed')
  return {
    type: 'settings.updated',
    message: command ?? message,
    data: command ? { key, scope } : { key, scope, value },
  }
}

export interface SettingsIO {
  /** Env source (default `process.env`); tests inject a fake map. */
  env?: Record<string, string | undefined>
  /** Config-file path (default `~/.runcastle/config.json`); tests inject a temp file. */
  configFile?: string
}

/**
 * Read the raw config JSON, upgraded the way `loadConfig` upgrades it: the
 * collapsed `ideation`/`qa`/`revisit` steps into `chat`, then step models into
 * the model table (`upgradeModelConfig`). So the settings VIEW and a
 * write-through (which reads-modifies-writes this shape) see what a launch
 * sees, and the next write persists the upgrade for good.
 */
export function readRawConfig(configFile: string): Record<string, unknown> {
  if (!existsSync(configFile)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(configFile, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null) return {}
    return upgradeModelConfig(migrateCollapsedModelSteps(parsed)) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** The per-project override columns for one project (raw row, override-null = inherit). */
function projectOverrides(ctx: AppCtx, projectId: string): Record<ProjectColumn, string | null> {
  const row = ctx.db
    .select({
      sessionBranch: projects.sessionBranch,
      devCommand: projects.devCommand,
      setupCommand: projects.setupCommand,
      verifyCommands: projects.verifyCommands,
      knownFailures: projects.knownFailures,
      dbResetCommand: projects.dbResetCommand,
      driveSetupCommand: projects.driveSetupCommand,
      driveStopCommand: projects.driveStopCommand,
      driveInstructions: projects.driveInstructions,
      scenarioRunner: projects.scenarioRunner,
      docsCommitPrefix: projects.docsCommitPrefix,
    })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get()
  return {
    sessionBranch: row?.sessionBranch ?? null,
    devCommand: row?.devCommand ?? null,
    setupCommand: row?.setupCommand ?? null,
    verifyCommands: row?.verifyCommands ?? null,
    knownFailures: row?.knownFailures ?? null,
    dbResetCommand: row?.dbResetCommand ?? null,
    driveSetupCommand: row?.driveSetupCommand ?? null,
    driveStopCommand: row?.driveStopCommand ?? null,
    driveInstructions: row?.driveInstructions ?? null,
    scenarioRunner: row?.scenarioRunner ?? null,
    docsCommitPrefix: row?.docsCommitPrefix ?? null,
  }
}

function resolveField(
  desc: FieldDescriptor,
  layers: {
    env: Record<string, string | undefined>
    fileRaw: Record<string, unknown>
    overrides: Record<ProjectColumn, string | null> | null
    defaults: RuncastleConfig
  },
): SettingField {
  const scoped = layers.overrides !== null
  const scope: SettingField['scope'] = scoped && desc.projectColumn ? 'project' : 'global'
  const base = { key: desc.key, restartRequired: desc.restartRequired, scope }

  // 1. env always wins and locks the field.
  if (desc.envVar) {
    const raw = layers.env[desc.envVar]
    if (raw !== undefined && raw !== '') {
      return { ...base, value: desc.parseEnv(raw), source: 'env', editable: false }
    }
  }

  // 2. per-project override.
  if (layers.overrides && desc.projectColumn) {
    const ov = layers.overrides[desc.projectColumn]
    if (ov !== null && ov !== '') {
      return { ...base, value: ov, source: 'project', editable: true }
    }
  }

  // 3. config-file value.
  if (desc.configKey && Object.prototype.hasOwnProperty.call(layers.fileRaw, desc.configKey)) {
    return { ...base, value: layers.fileRaw[desc.configKey], source: 'file', editable: true }
  }

  // 4. schema default (or null for a project-only field with no default).
  const value = desc.configKey ? (layers.defaults[desc.configKey] ?? null) : (desc.defaultValue ?? null)
  return { ...base, value, source: 'default', editable: true }
}

/**
 * Resolve the settings surface. Without `projectId` returns the global defaults
 * (project-only fields like devCommand are omitted); with a `projectId` returns
 * every field resolved `project ?? global`.
 */
export function getSettings(ctx: AppCtx, projectId?: string, io: SettingsIO = {}): SettingsView {
  const env = io.env ?? process.env
  const fileRaw = readRawConfig(io.configFile ?? configPath())
  const overrides = projectId !== undefined ? projectOverrides(ctx, projectId) : null

  const defaults = DEFAULTS

  const visible = DESCRIPTORS.filter((d) => projectId !== undefined || d.configKey !== undefined)
  const fields = visible.map((d) => resolveField(d, { env, fileRaw, overrides, defaults }))
  return { projectId, fields, discovery: discoverySnapshot(ctx) }
}

/**
 * Write a setting. With `projectId` (and a project-overridable field) writes the
 * project override — a `null` value clears it; otherwise writes the global
 * default write-through (config file + in-place `ctx.config` refresh). A `null`
 * write at global scope removes the key from the config file,  Rejects env-locked fields,
 * unknown keys, and type-invalid values. Returns the resolved field after the
 * write.
 */
export function updateSettings(
  ctx: AppCtx,
  input: SettingsUpdateInput,
  io: SettingsIO = {},
): SettingField {
  const env = io.env ?? process.env
  const configFile = io.configFile ?? configPath()

  const desc = DESCRIPTORS.find((d) => d.key === input.key)
  if (!desc) throw new InvalidInputError(`unknown setting: ${input.key}`)

  // env always wins → the field is locked.
  if (desc.envVar) {
    const raw = env[desc.envVar]
    if (raw !== undefined && raw !== '') {
      throw new InvalidInputError(
        `${desc.key} is set by environment variable ${desc.envVar}; unset it to edit`,
      )
    }
  }

  const toProject = input.projectId !== undefined && desc.projectColumn !== undefined

  if (input.value === null) {
    if (!toProject) throw new InvalidInputError(`${desc.key} cannot be cleared`)
    const project = requireProjectById(ctx, input.projectId as string)
    ctx.db
      .update(projects)
      .set({ [desc.projectColumn as ProjectColumn]: null })
      .where(eq(projects.id, project.id))
      .run()
    // Clearing a prepared field drops its provenance too, which deliberately
    // makes it prep-writable again: clearing IS how you ask prep to re-derive.
    recordHuman(ctx, project.id, desc.key, null)
    emitProject(ctx, project.id, settingEvent(desc.key, 'project', null, `${desc.key} override cleared`))
    return field(getSettings(ctx, input.projectId, io), desc.key)
  }

  const parsed = desc.valueSchema.safeParse(input.value)
  if (!parsed.success) {
    throw new InvalidInputError(`invalid value for ${desc.key}: ${parsed.error.issues[0]?.message}`)
  }
  const value = parsed.data

  if (toProject) {
    const project = requireProjectById(ctx, input.projectId as string)
    ctx.db
      .update(projects)
      .set({ [desc.projectColumn as ProjectColumn]: String(value) })
      .where(eq(projects.id, project.id))
      .run()
    // Stamp it human so no later preparation run overwrites what was typed here.
    recordHuman(ctx, project.id, desc.key, String(value))
    emitProject(ctx, project.id, settingEvent(desc.key, 'project', value, `${desc.key} override set to ${String(value)}`))
    return field(getSettings(ctx, input.projectId, io), desc.key)
  }

  // Global write. Project-only fields (devCommand) have no global store.
  if (!desc.configKey) {
    throw new InvalidInputError(`${desc.key} is a per-project setting; provide a projectId`)
  }
  writeGlobal(configFile, desc.configKey, value)
  // In-place refresh: `ctx.config` is the shared object the launcher reads at
  // each launch, so the next launch sees the new value with no restart.
  ;(ctx.config as Record<string, unknown>)[desc.configKey] = value
  emitProject(ctx, GLOBAL_EVENT_KEY, settingEvent(desc.key, 'global', value, `${desc.key} set to ${describeValue(value)}`))
  return field(getSettings(ctx, input.projectId, io), desc.key)
}

/**
 * A written value as event-message text. Every field but the `models` roster is
 * a scalar `String()` renders fine; the roster is an array, which `String()`
 * would flatten to `[object Object]` — an event that says nothing about what
 * changed.
 */
function describeValue(value: unknown): string {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)
}

/** Merge one key into the config file, preserving the rest. */
function writeGlobal(configFile: string, configKey: keyof RuncastleConfig, value: unknown): void {
  const raw = readRawConfig(configFile)
  raw[configKey] = value
  saveRawConfig(configFile, raw)
}

/**
 * Write the raw config. It always carries `steps`, the model table's mark: a
 * file written now is never mistaken for one from before the table and
 * upgraded again (`upgradeModelConfig`).
 */
export function saveRawConfig(configFile: string, raw: Record<string, unknown>): void {
  if (raw.steps === undefined) raw.steps = {}
  mkdirSync(dirname(configFile), { recursive: true })
  writeFileSync(configFile, `${JSON.stringify(raw, null, 2)}\n`)
}

function field(view: SettingsView, key: string): SettingField {
  const f = view.fields.find((x) => x.key === key)
  if (!f) throw new InvalidInputError(`setting ${key} not visible in this scope`)
  return f
}
