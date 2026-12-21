import * as z from 'zod'

/**
 * Runtime configuration schema. This module is PURE — no IO and no `node:`
 * imports — so it is safe to include in the browser-facing core barrel
 * (`index.ts`). The file-reading loader (`loadConfig`) lives in `./config-load`,
 * which pulls in `node:fs` + `./paths` and is therefore node-only; import it
 * directly via `@runcastle/core/config-load`, never through the barrel.
 */

/**
 * The kinds of work a model is chosen for (a-models-page-you-can-scan,
 * decisions 9 and 19), in the order Settings → Models lists them:
 *
 * - `project`: epics, which turn the human's requests into features (Planning).
 * - `chat`: each feature's lead and its side chats (Running a feature).
 * - `worker`: the workers a lead starts, unless it picks a noted model (Building parts).
 * - `review`: review workers (Reviewing).
 * - `prepare`: drive workers, scenario setup and drive fixes (Test drives).
 *
 * The names stay the ones the config file and the code already use; what a
 * person reads is {@link MODEL_STEP_LABEL}.
 */
export const MODEL_STEPS = ['project', 'chat', 'worker', 'review', 'prepare'] as const
export const ModelStep = z.enum(MODEL_STEPS)
export type ModelStep = z.infer<typeof ModelStep>

/** Each kind of work as a person reads it (decision 19): what it is, and the app's own word for it. */
export const MODEL_STEP_LABEL: Record<ModelStep, { label: string; description: string }> = {
  project: { label: 'Planning', description: 'Epics, which turn your requests into features' },
  chat: { label: 'Running a feature', description: 'The agent you talk with in each feature’s chat' },
  worker: { label: 'Building parts', description: 'Workers a feature’s agent starts for parts of it' },
  review: { label: 'Reviewing', description: 'Checks a feature before you try it' },
  prepare: { label: 'Test drives', description: 'Gets the app ready for you to try it' },
}

/** A row of the model table: the Default row, then each kind of work. */
export const MODEL_ROW_KEYS = ['default', ...MODEL_STEPS] as const
export const ModelRowKey = z.enum(MODEL_ROW_KEYS)
export type ModelRowKey = z.infer<typeof ModelRowKey>

/**
 * How hard a model thinks: every level a runtime's models report (decision 16).
 * A model offers some of them; which, it says in its own session's options.
 */
export const EFFORT_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export const EffortLevel = z.enum(EFFORT_LEVELS)
export type EffortLevel = z.infer<typeof EffortLevel>

/**
 * One row of the model table, as set: each cell on its own, and a cell left
 * out follows the row above it in {@link resolveModelRun}'s order (decision 10).
 */
export const ModelRow = z.object({
  model: z.string().min(1).optional(),
  effort: EffortLevel.optional(),
  fast: z.boolean().optional(),
})
export type ModelRow = z.infer<typeof ModelRow>

/** The kinds of work's own rows, global or a project's; a project's may also set `default`. */
export const ModelRows = z.partialRecord(ModelRowKey, ModelRow)
export type ModelRows = z.infer<typeof ModelRows>

/**
 * A project's change to the models agents choose from (decision 20), per model
 * id: a note of its own (a reworded global note, or a model offered only in
 * this project), or `hidden` for a globally offered model it does not offer.
 */
export const ModelNoteChange = z.object({
  note: z.string().optional(),
  hidden: z.boolean().optional(),
})
export type ModelNoteChange = z.infer<typeof ModelNoteChange>
export const ModelNotes = z.record(z.string(), ModelNoteChange)
export type ModelNotes = z.infer<typeof ModelNotes>

/**
 * The agent runtimes a model can run on. Runtime is a property of the MODEL, not
 * a separate knob: whichever model wins the {@link resolveModel} chain decides
 * which CLI a session or burn launches.
 */
export const AGENT_RUNTIMES = ['claude-code', 'codex'] as const
export const AgentRuntime = z.enum(AGENT_RUNTIMES)
export type AgentRuntime = z.infer<typeof AgentRuntime>

/**
 * The runtime a model id with no roster entry runs on. Every model was a Claude
 * model before Codex support existed, so a bare id stored by an older runcastle
 * — or typed as free text without a declared runtime — must keep launching
 * Claude Code. Never infer a runtime from the id string: pattern matching fails
 * silently on proxies, local models, and unguessable future ids, and the failure
 * mode is launching the wrong CLI.
 */
export const DEFAULT_RUNTIME: AgentRuntime = 'claude-code'

/** One model offered in the settings UI's model dropdowns. */
export const ModelEntry = z.object({
  id: z.string().min(1),
  runtime: AgentRuntime,
  /**
   * When agents should use it ("Use for simpler, more mechanical work"). The
   * note is what offers a model to agents (decision 4): an epic choosing for a
   * feature, a lead choosing for a worker. A model without one runs only where
   * the human set it in the table.
   */
  note: z.string().optional(),
})
export type ModelEntry = z.infer<typeof ModelEntry>

/** A runtime's curated flagship, cheap and review defaults. */
export interface ModelDefaultPair {
  flagship: string
  smoke: string
  /**
   * The model reviews ran on before the Reviewing row followed Default: the
   * one-time upgrade pins it there, so no review changes model the day the
   * table ships.
   */
  review: string
}

/**
 * The curated default pair per runtime, so onboarding can seed the global
 * default model from whichever runtime the operator actually authed —
 * hardcoded Claude defaults are dead values for a Codex-only user. Thereafter
 * they are ordinary settings values, not magic that keeps re-deciding.
 */
export const RUNTIME_DEFAULT_MODELS: Record<AgentRuntime, ModelDefaultPair> = {
  'claude-code': { flagship: 'claude-opus-5', smoke: 'claude-haiku-4-5', review: 'claude-sonnet-5-5' },
  codex: { flagship: 'gpt-5.6-sol', smoke: 'gpt-5.6-luna', review: 'gpt-5.6-terra' },
}

/**
 * The curated model list surfaced by the settings UI (issue #48). Lives in core
 * so server and web share one source of truth (web's hardcoded constant is
 * retired). Any model id not in this list is still accepted as free text — with
 * an explicitly declared runtime, stored in the config's `models` roster.
 *
 * The `[1m]` suffix is a Claude Code model-id modifier that opts the session
 * into the 1M-token context window; a bare id runs at the model's default
 * window. It is NOT part of the Anthropic API model id — it is consumed by the
 * CLI's `--model` flag, which is the only place runcastle uses these ids. Two
 * caveats, both verified against the CLI:
 *   - `[1m]` on a model without a 1M tier (e.g. Haiku 4.5) fails the launch
 *     with `400 The long context beta is not yet available for this
 *     subscription`, so no 1M entry is offered for it.
 *   - some plans meter 1M separately and fail with `Usage credits required for
 *     1M context`, which is why the default below stays on a bare id.
 */
export const CURATED_MODELS: readonly ModelEntry[] = [
  { id: 'claude-opus-5', runtime: 'claude-code' },
  { id: 'claude-opus-5[1m]', runtime: 'claude-code' },
  { id: 'claude-sonnet-5', runtime: 'claude-code' },
  { id: 'claude-sonnet-5-5', runtime: 'claude-code' },
  { id: 'claude-sonnet-5[1m]', runtime: 'claude-code' },
  { id: 'claude-fable-5', runtime: 'claude-code' },
  { id: 'claude-fable-5[1m]', runtime: 'claude-code' },
  { id: 'claude-opus-4-8', runtime: 'claude-code' },
  { id: 'claude-haiku-4-5', runtime: 'claude-code' },
  { id: 'gpt-5.6-sol', runtime: 'codex' },
  { id: 'gpt-5.6-terra', runtime: 'codex' },
  { id: 'gpt-5.6-luna', runtime: 'codex' },
]

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * The one-time upgrade from a step-model config to the model table
 * (a-models-page-you-can-scan, decision 9). Pure and idempotent: a config that
 * already has `steps` only loses keys nothing reads.
 *
 * Before, `stepModels` held one model id per step, `implement` and `smoke` named
 * steps nothing launched, workers ran on the `chat` step's model, and an unset
 * `review` ran on its runtime's review default. So the upgrade copies each
 * step's model to its row, the feature chat's to the Building parts row, and
 * pins Reviewing on the model reviews ran on, so no worker or review changes
 * model the day this ships. A fresh install (no keys at all) is left alone and
 * follows Default everywhere.
 */
export const upgradeModelConfig = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const obj = { ...raw }
  // Steps nothing launches any more go: `smoke` (and its older `smokeModel`),
  // `implement`, and mapped ideation's (ADR-0012), by being left out of `steps`.
  delete obj.smokeModel
  const old = isRecord(obj.stepModels) ? obj.stepModels : undefined
  delete obj.stepModels
  if (isRecord(obj.steps)) return obj
  if (Object.keys(raw).length === 0) return obj
  const steps: Record<string, ModelRow> = {}
  const modelOf = (step: string) => (typeof old?.[step] === 'string' && old[step] !== '' ? (old[step] as string) : undefined)
  for (const step of MODEL_STEPS) {
    const model = modelOf(step)
    if (model) steps[step] = { model }
  }
  const chat = modelOf('chat')
  if (chat) steps.worker = { model: chat }
  if (!steps.review) {
    const model = typeof obj.model === 'string' && obj.model !== '' ? obj.model : RUNTIME_DEFAULT_MODELS[DEFAULT_RUNTIME].flagship
    const models = Array.isArray(obj.models) ? (obj.models as ModelEntry[]) : []
    steps.review = { model: RUNTIME_DEFAULT_MODELS[modelEntryFor(model, { models, discovered: [] }).runtime].review }
  }
  obj.steps = steps
  return obj
}

/** @deprecated The old name of {@link upgradeModelConfig}, kept for callers outside core. */
export const foldLegacyModelConfig = upgradeModelConfig

export const RuncastleConfig = z.preprocess(
  upgradeModelConfig,
  z.object({
    serverPort: z.number().default(4512),
    /**
     * Default model every step inherits unless overridden (issue #48). A bare
     * id, not `claude-opus-5[1m]`: 1M context is metered separately on some
     * plans, so a 1M default would fail the very first launch for those
     * operators. Pick a `(1M context)` entry in settings to opt in.
     */
    model: z.string().default(RUNTIME_DEFAULT_MODELS[DEFAULT_RUNTIME].flagship),
    /** The Default row's effort; unset, each model starts on its own level. */
    effort: EffortLevel.optional(),
    /** The Default row's fast mode; unset, fast mode is left as the runtime has it. */
    fast: z.boolean().optional(),
    /**
     * The kinds of work's own rows (a-models-page-you-can-scan): each cell
     * unset follows the Default row (`model`, `effort`, `fast`) on its own.
     */
    steps: z.partialRecord(ModelStep, ModelRow).default({}),
    /**
     * The operator's own model roster, merged OVER {@link CURATED_MODELS} by id.
     * This is where the settings UI writes a free-text model id together with
     * the runtime the operator declared for it and an optional use-case note,
     * and where annotating a curated entry with a note lands.
     */
    models: z.array(ModelEntry).default([]),
    /**
     * Whether a launched terminal also sees the human's OWN MCP servers.
     *
     * `inherit` (default) passes runcastle's `mcp.json` via `--mcp-config` and
     * stops there, so Claude Code merges it with every other MCP source it
     * normally loads — user `~/.claude.json`, the target repo's `.mcp.json`,
     * and any servers contributed by the human's installed plugins.
     *
     * `runcastleOnly` additionally passes `--strict-mcp-config`, documented as
     * *"Only use MCP servers from --mcp-config, ignoring all other MCP
     * configurations"*. That word "all" is total: it drops the human's own
     * connections AND their plugins' servers, which is why it is no longer the
     * default. Sessions are the human's working terminal, not a hermetic
     * environment. Choose
     * `runcastleOnly` when you want a session's tool surface to be exactly
     * reproducible, or to keep a heavy personal MCP set out of the context
     * window.
     */
    sessionMcp: z.enum(['inherit', 'runcastleOnly']).default('inherit'),
    /**
     * The usage ping: the boot update check that also counts this install as
     * active (a random install ID, the version, the platform). `on` pings, `off`
     * asks npm for the update banner instead. Unset counts as `on`: the ping is
     * on by default and nobody is asked (the-orchestrator-prepares-the-project
     * decision 16). `DO_NOT_TRACK` beats either value.
     */
    usageSignal: z.enum(['on', 'off']).optional(),
    /**
     * Carry on when the usage limit resets (agents-are-woken-only-when-it-matters
     * decision 25): `on` wakes every chat the provider's usage limit stopped once,
     * at the reset the runtime reports. `off` by default, so nobody's weekly
     * limit is spent without their say.
     */
    carryOnAfterLimit: z.enum(['on', 'off']).default('off'),
    /**
     * The context size, in tokens, at which an orchestrator (epic) chat or a
     * feature lead's chat compacts on its own inside a long turn
     * (chats-compact-later-by-kind). `0` leaves the runtime's own ceiling.
     */
    chatCompactTokens: z.number().int().min(0).default(300_000),
    /**
     * The same ceiling for every worker: builders, Review and drive workers
     * (chats-compact-later-by-kind). `0` leaves the runtime's own ceiling.
     */
    workerCompactTokens: z.number().int().min(0).default(400_000),
    /**
     * Command run in a worker's own folder on the host before the agent
     * starts, overriding lockfile-based detection. Leave
     * unset to auto-detect from the target repo (`packageManager` field, then
     * lockfiles — a root install covers JS workspaces/monorepos). Set it for
     * non-JS projects or bespoke bootstraps (e.g. `make deps`).
     *
     * Also the place to pre-warm generated artifacts. Burn measurements put
     * ~51 minutes across 204 calls into build/codegen steps that are the same
     * boilerplate every ticket — agents discovering mid-run that they need a
     * contracts build or an ORM client generated. Chaining those here runs them
     * once per worker folder, before the agent starts, e.g.
     * `corepack pnpm install --frozen-lockfile && pnpm contracts:build && pnpm prisma:generate`.
     * Note that overriding this replaces install detection entirely, so the
     * install command must be included explicitly.
     */
    setupCommand: z.string().optional(),
    /**
     * The exact commands a burn agent should use to verify its work — typecheck,
     * unit tests, lint — one per line, free text, rendered verbatim into the
     * burner prompt's verification section.
     *
     * Unset means the agent derives them from the repo, which real burn logs
     * show is expensive in exactly one way: it guesses workspace filter names.
     * A single ticket burned two full monorepo suite runs discovering that
     * `--filter helix-frontend` and `--filter helix` were both wrong. One line
     * here (`pnpm --filter @acme/web test`) removes that class of waste for
     * every ticket of every feature.
     */
    verifyCommands: z.string().optional(),
    /**
     * Tests already failing on the target repo's main branch, free text (a count
     * plus the suite names is enough), rendered into the burner prompt.
     *
     * Burn agents must distinguish their own breakage from the repo's existing
     * breakage, and with nothing to go on every one of them re-derives it the
     * only way available: run the whole suite before touching anything, then
     * again after. Stating the baseline here retires the pre-work run — the
     * single most repeated expensive command in the logs.
     */
    knownFailures: z.string().optional(),
  }),
)
export type RuncastleConfig = z.infer<typeof RuncastleConfig>

/**
 * The three burn-facing prepared fields, resolved `project ?? global`. Pure.
 *
 * These live on `RuncastleConfig` for historical reasons (they landed before
 * multi-project), but every one of them describes a REPO — its install command,
 * its verify commands, which of its tests are already red. A machine-wide value
 * is wrong as soon as a second project is opened, so a project's own value
 * always wins; the global stays as the inherited fallback so an operator who
 * already set one keeps it.
 *
 * Empty strings are treated as unset: a cleared textarea in the settings UI
 * arrives as `''`, and `''` must inherit rather than mean "no commands".
 */
export function resolvePreparedSettings(
  config: Pick<RuncastleConfig, 'setupCommand' | 'verifyCommands' | 'knownFailures'>,
  project?: {
    setupCommand?: string | null
    verifyCommands?: string | null
    knownFailures?: string | null
  } | null,
): { setupCommand?: string; verifyCommands?: string; knownFailures?: string } {
  const pick = (a: string | null | undefined, b: string | undefined): string | undefined => {
    const own = a?.trim()
    if (own) return own
    const inherited = b?.trim()
    return inherited || undefined
  }
  return {
    setupCommand: pick(project?.setupCommand, config.setupCommand),
    verifyCommands: pick(project?.verifyCommands, config.verifyCommands),
    knownFailures: pick(project?.knownFailures, config.knownFailures),
  }
}

/**
 * The model config the resolver reads: the Default row, the kinds of work's
 * rows and the roster. `models` is optional so a caller holding only the table
 * still typechecks; an absent roster simply means "curated only".
 */
export type ModelConfig = Pick<RuncastleConfig, 'model' | 'steps'> &
  Partial<Pick<RuncastleConfig, 'effort' | 'fast'>> & {
    models?: readonly ModelEntry[]
    discovered: readonly ModelEntry[]
  }

/** What a config knows about models: its own roster, or none. */
export type ModelRosterConfig = {
  models?: readonly ModelEntry[]
  discovered: readonly ModelEntry[]
}

/**
 * Upsert `overrides` into `base` by model id, preserving `base`'s order and
 * appending genuinely new entries. Pure — used both to merge an operator's
 * roster over the curated one and to add a single entry to that roster.
 */
export function mergeModelEntries(
  base: readonly ModelEntry[],
  overrides: readonly ModelEntry[],
): ModelEntry[] {
  const byId = new Map(overrides.map((m) => [m.id, m]))
  const merged = base.map((m) => byId.get(m.id) ?? m)
  const seen = new Set(base.map((m) => m.id))
  return [...merged, ...overrides.filter((m) => !seen.has(m.id))]
}

/** Every model the UI offers: curated, then discovered, then the operator's roster. */
export function modelRoster(config: ModelRosterConfig): ModelEntry[] {
  // The field is required for typed callers, but tolerate older persisted/test
  // shapes crossing a runtime boundary during an upgrade.
  return mergeModelEntries(
    mergeModelEntries(CURATED_MODELS, config.discovered ?? []),
    config.models ?? [],
  )
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * A roster id as its adapter would name the model: Claude's
 * `claude-opus-4-8` → "Opus 4.8" (a dated snapshot without its date, a `[1m]`
 * id as "(1M)"); Codex's `gpt-5.6-sol` → "5.6 Sol", as codex-acp writes them.
 * Lives in core so Settings names models as the chats' picker does.
 */
export function rosterLabel(id: string, runtime: AgentRuntime): string {
  if (runtime === 'codex') {
    if (!/^gpt-/i.test(id)) return id
    return id.replace(/^gpt-/i, '').split(/[-/]+/).filter(Boolean).map(capitalize).join(' ')
  }
  const claude = /^claude-([a-z]+)-(\d+(?:-\d{1,2})*)(?:-\d{8})?(\[1m\])?$/i.exec(id)
  if (!claude) return id
  const [, family, version, long] = claude
  return `${capitalize(family.toLowerCase())} ${version.replaceAll('-', '.')}${long ? ' (1M)' : ''}`
}

/** A model's readable name in Settings (decision 3): "Opus 5.5 · 1M", never the raw id. */
export function modelName(id: string, runtime: AgentRuntime): string {
  return rosterLabel(id, runtime).replace(/ \(1M\)$/, ' · 1M')
}

/**
 * Models known to offer fast mode before any chat has run them (decision 12):
 * a short built-in list. Runcastle learns the rest from the chats that run them.
 */
export const FAST_MODE_MODELS: readonly string[] = ['claude-opus-5-5', 'claude-opus-5-5[1m]']

/** Flatten a discovery snapshot to roster entries in canonical runtime order. */
export function discoveredEntries(
  snapshot: import('./schemas').DiscoverySnapshot,
): ModelEntry[] {
  return AGENT_RUNTIMES.flatMap((runtime) =>
    snapshot.sources[runtime].models.map(({ id }) => ({ id, runtime })),
  )
}

/**
 * The roster entry for a model id — the operator's declaration when there is
 * one, else the curated entry, else a {@link DEFAULT_RUNTIME} entry. Pure.
 */
export function modelEntryFor(id: string, config: ModelRosterConfig): ModelEntry {
  return modelRoster(config).find((m) => m.id === id) ?? { id, runtime: DEFAULT_RUNTIME }
}

/**
 * Every runtime some CONFIGURED model resolves to — the Default row, every
 * kind of work's row, and whatever extra ids the caller holds (a project's
 * rows, a lead's pick). Pure.
 *
 * This is what makes a runtime's readiness conditional: a host with no `codex`
 * binary is perfectly healthy until some model the operator actually configured
 * runs on Codex, at which point the missing CLI is a real, fixable error. Blank
 * ids are ignored (an unset cell follows rather than selecting a runtime),
 * and the result is ordered by {@link AGENT_RUNTIMES} so a report's runtime
 * sections never shuffle between calls.
 */
export function configuredRuntimes(
  config: ModelConfig,
  extraModelIds: readonly (string | null | undefined)[] = [],
): AgentRuntime[] {
  const ids = [config.model, ...Object.values(config.steps).map((row) => row?.model), ...extraModelIds]
  const found = new Set<AgentRuntime>()
  for (const id of ids) {
    if (id) found.add(modelEntryFor(id, config).runtime)
  }
  return AGENT_RUNTIMES.filter((r) => found.has(r))
}

/** What a kind of work runs on: the model (with its runtime), and the effort and fast mode to apply, if any. */
export interface ModelRun {
  id: string
  runtime: AgentRuntime
  /** Unset: the model starts on its own level. */
  effort?: EffortLevel
  /** Unset: fast mode is left as the runtime has it. */
  fast?: boolean
}

/** A pick for one feature or one worker, which wins over every row: an epic's for its feature, a lead's for a worker. */
export interface ModelPick {
  model?: string | null
  effort?: EffortLevel | null
}

/**
 * What one kind of work runs on in a project (a-models-page-you-can-scan,
 * decisions 10 and 13). Pure. Each cell — model, effort, fast — resolves on its
 * own, the first set of:
 *
 * 1. `pick`: a feature's own model and effort (the epic's pick), a worker's model (the lead's);
 * 2. the project's own row for this kind of work;
 * 3. the project's Default row;
 * 4. the global row for this kind of work;
 * 5. the global Default row (whose model is always set).
 *
 * So a project that sets only its Default runs everything on it, as a
 * project's single model did before. An effort the landed model does not offer
 * (`effortsOf` says which it does, when known) is dropped, so the model starts
 * on its own default level.
 */
export function resolveModelRun(
  kind: ModelStep,
  config: ModelConfig,
  project?: { modelRows?: ModelRows | null } | null,
  opts: { pick?: ModelPick | null; effortsOf?: (entry: ModelEntry) => readonly string[] | undefined } = {},
): ModelRun {
  const own = project?.modelRows ?? {}
  const layers: (ModelRow | undefined)[] = [
    {
      ...(opts.pick?.model ? { model: opts.pick.model } : {}),
      ...(opts.pick?.effort ? { effort: opts.pick.effort } : {}),
    },
    own[kind],
    own.default,
    config.steps[kind],
    { model: config.model, ...(config.effort ? { effort: config.effort } : {}), ...(config.fast !== undefined ? { fast: config.fast } : {}) },
  ]
  const first = <K extends keyof ModelRow>(key: K): ModelRow[K] => layers.find((l) => l?.[key] !== undefined)?.[key]
  const entry = modelEntryFor(first('model') ?? config.model, config)
  const effort = first('effort')
  const offered = effort ? opts.effortsOf?.(entry) : undefined
  const fast = first('fast')
  return {
    id: entry.id,
    runtime: entry.runtime,
    ...(effort && (!offered || offered.includes(effort)) ? { effort } : {}),
    ...(fast !== undefined ? { fast } : {}),
  }
}

/**
 * The models agents choose from in a project (decisions 4 and 20), in roster
 * order: every model with a global note, minus those the project does not
 * offer, each with the project's own note where it wrote one; then the models
 * the project offers only itself. A blank note is no note. Pure.
 */
export function offeredModels(
  config: ModelRosterConfig,
  projectNotes?: ModelNotes | null,
): { id: string; runtime: AgentRuntime; note: string }[] {
  const changes = projectNotes ?? {}
  const roster = modelRoster(config)
  const global = roster.flatMap((m) => (m.note?.trim() ? [{ id: m.id, runtime: m.runtime, note: m.note.trim() }] : []))
  const globalIds = new Set(global.map((m) => m.id))
  const kept = global.flatMap((m) => {
    const change = changes[m.id]
    if (change?.hidden) return []
    const note = change?.note?.trim()
    return [note ? { ...m, note } : m]
  })
  const own = Object.entries(changes).flatMap(([id, change]) => {
    const note = change.note?.trim()
    if (globalIds.has(id) || change.hidden || !note) return []
    return [{ id, runtime: modelEntryFor(id, config).runtime, note }]
  })
  return [...kept, ...own]
}
