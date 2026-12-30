import {
  AGENT_RUNTIMES,
  CURATED_MODELS,
  DEFAULT_DOCS_COMMIT_PREFIX,
  EMPTY_DISCOVERY_SNAPSHOT,
  MODEL_STEP_LABEL,
  MODEL_STEPS,
  ModelEntry,
  discoveredEntries,
  modelRoster,
} from '@runcastle/core'
import type { AgentRuntime } from '@runcastle/core'
import type { SettingField, SettingsView } from './api'
import {
  describeFinding,
  isStale,
  isVerifiable,
  relativeAge,
  type FindingLike,
} from './prep-findings'

/**
 * Settings presentation logic. `settings.get` returns the per-field
 * value/source/editable contract; these pure helpers turn it into everything the
 * settings dialog renders — which page a field belongs on, its label /
 * placeholder / tooltip, the chips that say where a value came from, and the
 * filter — so every component stays a thin view over this module. The model
 * table's own data lives in `./model-table`.
 *
 * Prepared-field provenance lives in `./prep-findings`, which this module reads
 * and never writes to.
 */

/** Env var backing each field, mirroring the server's DESCRIPTORS (issue #46). */
export const FIELD_ENV_VAR: Record<string, string> = {
  serverPort: 'RUNCASTLE_SERVER_PORT',
  model: 'RUNCASTLE_MODEL',
  sessionMcp: 'RUNCASTLE_SESSION_MCP',
  usageSignal: 'RUNCASTLE_USAGE_SIGNAL',
  carryOnAfterLimit: 'RUNCASTLE_CARRY_ON_AFTER_LIMIT',
  chatCompactTokens: 'RUNCASTLE_CHAT_COMPACT_TOKENS',
  workerCompactTokens: 'RUNCASTLE_WORKER_COMPACT_TOKENS',
  setupCommand: 'RUNCASTLE_SETUP_COMMAND',
  verifyCommands: 'RUNCASTLE_VERIFY_COMMANDS',
  knownFailures: 'RUNCASTLE_KNOWN_FAILURES',
}

/** How each runtime is named to a human. */
export const RUNTIME_LABEL: Record<AgentRuntime, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
}

// ---------------------------------------------------------------------------
// Where a setting lives
// ---------------------------------------------------------------------------

/**
 * The dialog's three task pages (decision 3). Cut by what the human came to do,
 * not by the config file's global/project split — that split is expressed inside
 * "This project" by a source chip, never by a page.
 */
export type SettingsPage = 'general' | 'models' | 'project'

/** A section within a page. */
export type SettingsGroup =
  | 'server'
  | 'sessions'
  | 'default'
  | 'width'
  | 'model'
  | 'commands'
  | 'chat'

/** Each page's groups in render order; `pageRows` sorts its rows by it. */
const PAGE_GROUPS: Record<SettingsPage, readonly SettingsGroup[]> = {
  general: ['server', 'sessions'],
  models: ['default'],
  project: ['model', 'commands', 'chat'],
}

/**
 * Somewhere in settings: a page, and optionally a field (a setting key) to
 * scroll to and highlight. Anything
 * that points at settings — the titlebar, the palette, an error message — hands
 * one of these over so the human lands on the row rather than on the dialog.
 */
export interface SettingsLocation {
  page: SettingsPage
  field?: string
}

// ---------------------------------------------------------------------------
// The model roster
// ---------------------------------------------------------------------------

/** One `<optgroup>` of the model dropdown: every model of a single runtime. */
export interface ModelOptionGroup {
  runtime: AgentRuntime
  label: string
  entries: ModelEntry[]
}

/**
 * The operator's OWN roster entries as stored in the global `models` setting —
 * what a roster write must be merged into, as distinct from the curated list it
 * is merged over. Malformed entries (a hand-edited config file) are dropped
 * rather than allowed to break the dropdown.
 */
export function customModelsFromView(view: SettingsView | undefined): ModelEntry[] {
  const raw = view?.fields.find((f) => f.key === 'models')?.value
  if (!Array.isArray(raw)) return []
  return raw.flatMap((e) => {
    const parsed = ModelEntry.safeParse(e)
    return parsed.success ? [parsed.data] : []
  })
}

/** Every model this view offers: the curated list with the operator's roster over it. */
export function rosterFromView(view: SettingsView | undefined): ModelEntry[] {
  return modelRoster({
    discovered: discoveredEntries(view?.discovery ?? EMPTY_DISCOVERY_SNAPSHOT),
    models: customModelsFromView(view),
  })
}

/**
 * The dropdown's runtime groups, in the canonical runtime order. A runtime with
 * no models is left out entirely rather than rendered as an empty group.
 */
export function modelOptionGroups(roster: readonly ModelEntry[]): ModelOptionGroup[] {
  return AGENT_RUNTIMES.map((runtime) => ({
    runtime,
    label: RUNTIME_LABEL[runtime],
    entries: roster.filter((m) => m.runtime === runtime),
  })).filter((g) => g.entries.length > 0)
}

// ---------------------------------------------------------------------------
// Field metadata
// ---------------------------------------------------------------------------

/** `switch` is an on/off value, written as a boolean the moment it is flipped. */
export type ControlKind = 'text' | 'number' | 'select' | 'textarea' | 'switch'

interface FieldMeta {
  label: string
  /** The full explanation, shown on demand behind the row's ⓘ (decision 5). */
  tooltip: string
  control: ControlKind
  /** Where the field renders when it is a machine-wide value. */
  page: SettingsPage
  group: SettingsGroup
  /** Example value shown in the empty control. */
  placeholder?: string
  /** The one short line shown always, where the label alone is ambiguous. */
  shortHelp?: string
  /** What the number counts, printed beside a numeric input. */
  unit?: string
  options?: string[]
  /**
   * Human wording for an option whose stored value is a config identifier.
   * `runcastleOnly` and `inherit` are what the file holds; they are not what a
   * dropdown should read out (findings F17.7).
   */
  optionLabels?: Record<string, string>
  /** A word tagged beside the label: what the field *is* (`experimental`). */
  tag?: string
  /**
   * For a `switch` whose stored value is not a boolean: the two values it
   * writes. Anything but `off` (unset included) reads as on.
   */
  switchValues?: SwitchValues
  /** More words the filter box finds this row by, beyond its label and tooltip. */
  searchTerms?: string[]
}

/** The two stored values a non-boolean switch writes. */
export interface SwitchValues {
  on: string
  off: string
}

/**
 * What the usage ping sends, in one line — the Settings row, the wizard and the
 * one-time notice all say it, so they cannot drift apart.
 */
export const USAGE_PING_SENDS =
  'It sends a random install ID, the version and the platform. Nothing about your projects or code.'

/**
 * What drive instructions may and may not license, in one line (decision 7).
 *
 * The field is free text an operator writes to pre-authorise a driving agent —
 * "use the sample project, change anything in it" — and the risk is that the
 * permission is read wider than the app under test. So the scope rides beside
 * the field wherever it is read: here under the settings textarea, on the review
 * page's block, and in the fixed prose the burner template wraps the value in.
 * It is prose, never validation — the text is the operator's own.
 */
export const DRIVE_INSTRUCTIONS_SCOPE_NOTE =
  'Applies inside the app under test only — it changes no review rule and permits no edit to the repo under review.'

const FIELD_META: Record<string, FieldMeta> = {
  serverPort: {
    label: 'Server port',
    tooltip:
      'The port the runcastle server listens on. Changing it takes effect at the next server restart.',
    control: 'number',
    page: 'general',
    group: 'server',
  },
  model: {
    label: 'Default model',
    tooltip: 'Runs every kind of work that has no model of its own, and every project that has not set one.',
    control: 'select',
    page: 'models',
    group: 'default',
  },
  sessionMcp: {
    label: 'MCP servers in chats',
    tooltip:
      'Inherit mine — chats see your own MCP servers (user, project and plugin) alongside runcastle’s. runcastle only — chats see runcastle’s server and nothing else; use it for a reproducible tool surface or to keep a heavy personal MCP set out of the context window.',
    control: 'select',
    page: 'general',
    group: 'sessions',
    options: ['inherit', 'runcastleOnly'],
    optionLabels: {
      inherit: 'Inherit mine — my servers alongside runcastle’s',
      runcastleOnly: 'runcastle only — nothing else',
    },
  },
  usageSignal: {
    label: 'Usage ping',
    tooltip: `At each boot runcastle checks for a newer version and counts this install as active. ${USAGE_PING_SENDS} Off, the update check asks npm instead. DO_NOT_TRACK=1 turns it off whatever this says.`,
    control: 'switch',
    page: 'general',
    group: 'server',
    switchValues: { on: 'on', off: 'off' },
    searchTerms: ['usage', 'ping', 'telemetry', 'tracking', 'analytics', 'privacy'],
  },
  carryOnAfterLimit: {
    label: 'Carry on when the usage limit resets',
    tooltip:
      'When your usage limit stops a chat mid-turn, wake it once at the reset to carry on, turns you started included. Off, nothing wakes at the reset: what runcastle had to say waits for your next message. On spends the new window without asking.',
    control: 'switch',
    page: 'general',
    group: 'sessions',
    switchValues: { on: 'on', off: 'off' },
    searchTerms: ['usage', 'limit', 'reset', 'continue', 'carry on', 'resume', 'weekly'],
  },
  chatCompactTokens: {
    label: 'Epic and feature chats compact at',
    tooltip:
      'The context size, in tokens, at which an epic or feature chat compacts on its own. Past half of it, the agent may also compact when it finishes a piece of work. Higher keeps more of the chat in view and spends more tokens. Reaches the next chat that starts. 0 leaves the runtime’s own.',
    control: 'number',
    page: 'general',
    group: 'sessions',
    unit: 'tokens',
    searchTerms: ['compact', 'context', 'tokens', 'window', 'lead', 'epic', 'feature'],
  },
  workerCompactTokens: {
    label: 'Workers compact at',
    tooltip:
      'The same ceiling for every worker, Review and drive workers included. Workers read a lot before they build, so theirs sits higher. Reaches the next worker that starts. 0 leaves the runtime’s own.',
    control: 'number',
    page: 'general',
    group: 'sessions',
    unit: 'tokens',
    searchTerms: ['compact', 'context', 'tokens', 'window', 'worker'],
  },
  // The five keys with a global twin render ONCE, on "This project", where a
  // source chip says whether the value came from here or from the global
  // default (decision 7) — the old surface listed each of them twice.
  setupCommand: {
    label: 'Setup',
    tooltip:
      'Takes a clean checkout to a buildable state in a worker’s own folder — dependency install plus any codegen. Runs in bash (Git Bash on Windows). Never write keys into it. Blank runs nothing.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. pnpm install --frozen-lockfile && pnpm prisma:generate',
  },
  verifyCommands: {
    label: 'Verify',
    tooltip:
      'The exact typecheck / test / lint commands, one per line. Every worker is told to run them, and the Review worker runs them before the feature is ready.',
    control: 'textarea',
    page: 'project',
    group: 'commands',
    placeholder: 'one per line, e.g.\npnpm --filter @acme/web test',
  },
  knownFailures: {
    label: 'Known failing tests',
    tooltip:
      'Tests already red on the base branch — a count plus suite names is enough. Saves every worker a full pre-work run to establish its own baseline.',
    control: 'textarea',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. 2 failing: dev-pane.test.ts (Windows only)',
  },
  devCommand: {
    label: 'Dev server',
    tooltip:
      'Starts this project’s dev server for a test drive. The URL it prints becomes the “Open app” link.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. pnpm dev',
  },
  driveSetupCommand: {
    label: 'Before a test drive',
    tooltip:
      'Runs on your machine before the dev server starts a test drive — bring up services, apply schema. A failure is reported, never fatal.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. docker compose up -d && pnpm db:migrate',
  },
  driveStopCommand: {
    label: 'After a test drive',
    tooltip:
      'Runs when a test drive stops, while the feature branch is still checked out — stop services, drop the branch database.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. docker compose down',
  },
  scenarioRunner: {
    label: 'Scenario runner',
    tooltip: 'Runs one drive scenario. {file} is the scenario’s path under .runcastle/scenarios/.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. bun {file}',
  },
  dbResetCommand: {
    label: 'Reset dev database',
    tooltip:
      'Rebuilds the dev database from the migrations in the working tree. Offered — never run automatically — after a test drive whose branch carried migrations this one does not have.',
    control: 'text',
    page: 'project',
    group: 'commands',
    placeholder: 'e.g. pnpm db:reset',
  },
  driveInstructions: {
    label: 'How to drive this app',
    tooltip:
      'How to exercise this app once it is up: the sample project or scratch data a driver should use and may change, how to reach the states worth reviewing, and what to leave alone. Written by an epic, edited here, and injected verbatim into every drive-mode review and verification prompt.',
    control: 'textarea',
    page: 'project',
    group: 'commands',
    shortHelp: DRIVE_INSTRUCTIONS_SCOPE_NOTE,
    placeholder:
      'e.g. drive the sample project at ./examples/demo — change anything inside it freely',
  },
  docsCommitPrefix: {
    label: 'Docs commit prefix',
    tooltip:
      'Prefix for checkpoint commits runcastle creates from feature docs. Use a form accepted by this repository’s commit message policy.',
    control: 'text',
    page: 'project',
    group: 'chat',
    placeholder: DEFAULT_DOCS_COMMIT_PREFIX,
  },
  sessionBranch: {
    label: 'Branch for new work',
    tooltip:
      'The branch new epics and quick features start from and merge back to. An epic keeps the branch it started from, so changing this only affects work started later.',
    control: 'text',
    page: 'project',
    group: 'chat',
    placeholder: 'e.g. main',
  },
}

/** Field order within a group — the order they are declared above. */
const FIELD_ORDER = Object.keys(FIELD_META)

/**
 * How a key that appears on BOTH a global page and "This project" reads in
 * project scope. None does today: a project's model is its model table.
 */
const PROJECT_META: Record<string, Partial<FieldMeta>> = {}

/**
 * The keys a project can override that also have a global default. Only
 * these carry a `Global` / `This project` chip; a project-only key has no twin
 * to inherit from, so a chip would be answering a question nobody asked.
 */
const TWIN_KEYS = new Set([
  'setupCommand',
  'verifyCommands',
  'knownFailures',
])

/** Meta for a field. */
function metaFor(key: string, scope: SettingField['scope'] = 'global'): FieldMeta {
  const base = FIELD_META[key] ?? {
    label: key,
    tooltip: '',
    control: 'text' as const,
    page: 'general' as const,
    group: 'server' as const,
  }
  return scope === 'project' ? { ...base, ...PROJECT_META[key] } : base
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** Where the value on screen came from, as a chip beside the control. */
export type SourceChip = 'global' | 'project' | 'env'

/** The provenance chip on a prepared field; clicking it opens the evidence. */
export interface ProvenanceChip {
  text: string
  tone: 'ok' | 'muted' | 'warn'
  evidence?: string
}

/** One field ready to render in the settings dialog. */
export interface SettingRow {
  key: string
  label: string
  /** A word tagged beside the label (`experimental`). */
  tag?: string
  /** The full explanation, behind the row's ⓘ. */
  tooltip: string
  /** The one short line shown always, where the label alone is ambiguous. */
  shortHelp?: string
  /** Example value for the empty control ('' when the label says enough). */
  placeholder: string
  /** What a numeric value counts, printed beside the input. */
  unit?: string
  /** Which page and section this row renders on, in this field's scope. */
  page: SettingsPage
  group: SettingsGroup
  /** Effective value as a display string ('' for null). */
  value: string
  control: ControlKind
  /** Choices for a `select` control (empty otherwise). */
  options: string[]
  /** Human wording per option value; an option absent here renders verbatim. */
  optionLabels: Record<string, string>
  /** Not editable — env-locked or git-detected. */
  readOnly: boolean
  /** Changing this needs a server restart (serverPort). */
  restartRequired: boolean
  /** This project overrides the global (project scope, source `project`). */
  overridden: boolean
  source: SettingField['source']
  /** One-line status note under the field, or null. */
  note: string | null
  /**
   * The inherited global value, for an unset project-scope field with a global
   * twin: the control renders EMPTY with this as its ghost placeholder (a select
   * as a first "Use global (<value>)" option), so what will actually run is on
   * screen without a second copy of the field (decision 7).
   */
  ghostValue?: string
  /** Where this value came from, as a chip. Absent when there is nothing to say. */
  sourceChip?: SourceChip
  /** Who established a prepared value, and the evidence behind the chip. */
  provenanceChip?: ProvenanceChip
  /** A `select` may also accept a free-text model id (the Default-model combobox). */
  allowCustom: boolean
  /** `options` grouped by runtime — model rows only, empty for every other control. */
  modelGroups: ModelOptionGroup[]
  /** What preparation observed to justify this value, when it established it. */
  evidence?: string
  /** The repo has moved far enough since this was measured to be worth a nudge. */
  stale: boolean
  /** A non-boolean switch's two stored values (see {@link switchWrite}). */
  switchValues?: SwitchValues
  /** More words the filter box finds this row by. */
  searchTerms?: string[]
}

/** What flipping a switch row writes: its mapped value, or the boolean itself. */
export function switchWrite(row: Pick<SettingRow, 'switchValues'>, on: boolean): string | boolean {
  if (!row.switchValues) return on
  return on ? row.switchValues.on : row.switchValues.off
}

/**
 * A switch row's value as the control reads it (`'true'`/`'false'`). A mapped
 * switch is on unless its value is the `off` one, so an unset value reads as
 * the default it stands for.
 */
function switchDisplay(value: unknown, values: SwitchValues): string {
  return value === values.off ? 'false' : 'true'
}

function toDisplay(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value)
}

/**
 * What leaving a field commits: the value to write, or the inline error to show
 * instead of writing anything. `null` clears the setting.
 */
export type FieldCommit = { value: string | number | null } | { error: string }

/**
 * The value a settings field commits for what was typed into it.
 *
 * Numeric fields used to go through a bare `Number(trimmed)`, and `Number('')`
 * is `0`: blanking a number to unset it wrote a zero the server's
 * `z.number().positive()` then rejected, and anything non-numeric wrote `NaN`. A blank numeric field means "unset this"; anything
 * that is not a number is a question for the human, not a value to send.
 */
export function fieldCommit(control: ControlKind, raw: string): FieldCommit {
  const trimmed = raw.trim()
  // Emptying a multiline field means "unset this", exactly as a blank number
  // does: every string setting is `z.string().min(1)` server-side, so an empty
  // string is refused rather than stored — and for a prepared field like the
  // drive instructions, clearing it is how you hand it back to preparation.
  if (control === 'textarea' && trimmed === '') return { value: null }
  if (control !== 'number') return { value: trimmed }
  if (trimmed === '') return { value: null }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { error: 'Enter a number, or leave it blank to unset it.' }
  return { value: parsed }
}

/** Whether a field's value is a model id — the rows that offer the runtime groups. */
function isModelKey(key: string): boolean {
  return key === 'model'
}

/**
 * The inherited global value for an unset project-scope twin, or undefined.
 *
 * `env` is excluded deliberately: an env-locked field is not inheriting the
 * global default, it is overriding everything, and a ghost would read as "this
 * is what you would get" when it is not.
 */
function ghostValueFor(field: SettingField): string | undefined {
  if (field.scope !== 'project') return undefined
  if (!TWIN_KEYS.has(field.key)) return undefined
  if (field.source !== 'file' && field.source !== 'default') return undefined
  return toDisplay(field.value) || undefined
}

/** Which of the three chips a row shows for where its value came from. */
function sourceChipFor(field: SettingField): SourceChip | undefined {
  if (field.source === 'env') return 'env'
  if (field.scope !== 'project' || !TWIN_KEYS.has(field.key)) return undefined
  return field.source === 'project' ? 'project' : 'global'
}

/**
 * The provenance chip for a prepared value — who established it, how long ago,
 * how far main has moved, and whether a dry run ever proved it. The evidence
 * that justified it rides along for the popover; it is never rendered inline
 * (decision 5), because it runs to thousands of words.
 */
function provenanceChipFor(f: FindingLike): ProvenanceChip {
  const who =
    f.source === 'human'
      ? 'You'
      : f.source === 'session'
        ? 'Set in a chat'
        : f.source === 'build'
          ? 'Built by runcastle'
          : 'Prepared'
  const parts = [who, relativeAge(f.establishedAt)]
  // Distance from main is meaningless for a value the human owns — nothing
  // measured it, so nothing about it has rotted.
  if (f.source !== 'human' && f.staleCommits) parts.push(`base +${f.staleCommits}`)
  const dryRun = isVerifiable(f.key)
    ? f.verifiedAt === undefined
      ? 'unverified'
      : `verified by a dry run ${relativeAge(f.verifiedAt)}`
    : null
  if (dryRun) parts.push(dryRun)
  return {
    text: parts.join(' · '),
    tone: isStale(f) ? 'warn' : dryRun === 'unverified' ? 'muted' : 'ok',
    ...(f.evidence ? { evidence: f.evidence } : {}),
  }
}

/**
 * Turn one resolved `settings.get` field into a render row. A `finding` (for
 * prepared fields) adds real provenance — who established the value and how far
 * the repo has moved since — because "where did this come from" is the question
 * that decides whether to trust it.
 */
export function describeField(
  field: SettingField,
  finding?: FindingLike,
  roster: readonly ModelEntry[] = CURATED_MODELS,
): SettingRow {
  const meta = metaFor(field.key, field.scope)
  const isModel = isModelKey(field.key)
  const readOnly = !field.editable
  const overridden = field.source === 'project'

  const unit = meta.unit
  const ghostValue = ghostValueFor(field)
  const sourceChip = sourceChipFor(field)
  // A deliberate none (the-orchestrator-prepares-the-project decision 2): a
  // finding with nothing to run, so the key was decided empty rather than left
  // unset. It reads "None", with its evidence behind the chip as any value's.
  const none = !!finding && !overridden && !ghostValue && toDisplay(field.value) === ''

  let note: string | null = null
  if (field.source === 'env') {
    note = `Set by ${FIELD_ENV_VAR[field.key] ?? 'the environment'}`
  } else if (finding && none) {
    note = `None, on purpose. ${describeFinding(finding)}`
  } else if (finding && overridden) {
    note = describeFinding(finding)
  } else if (field.scope === 'project') {
    note = overridden ? 'Overridden for this project' : 'Inherited from global'
  }

  return {
    key: field.key,
    label: meta.label,
    ...(meta.tag ? { tag: meta.tag } : {}),
    tooltip: meta.tooltip,
    ...(meta.shortHelp ? { shortHelp: meta.shortHelp } : {}),
    placeholder: none ? 'None' : (meta.placeholder ?? ''),
    ...(unit ? { unit } : {}),
    page: meta.page,
    group: meta.group,
    value: meta.switchValues ? switchDisplay(field.value, meta.switchValues) : toDisplay(field.value),
    control: meta.control,
    ...(meta.switchValues ? { switchValues: meta.switchValues } : {}),
    ...(meta.searchTerms ? { searchTerms: meta.searchTerms } : {}),
    // A model row's choices are the roster (curated + the operator's own), so a
    // custom id they added is a pick rather than something to retype.
    options: isModel ? roster.map((m) => m.id) : (meta.options ?? []),
    modelGroups: isModel ? modelOptionGroups(roster) : [],
    optionLabels: meta.optionLabels ?? {},
    readOnly,
    restartRequired: field.restartRequired,
    overridden,
    source: field.source,
    note,
    ...(ghostValue ? { ghostValue } : {}),
    // A none was decided for this project; a Global chip would say it was inherited.
    ...(sourceChip && !none ? { sourceChip } : {}),
    ...(finding ? { provenanceChip: provenanceChipFor(finding) } : {}),
    ...(finding?.evidence ? { evidence: finding.evidence } : {}),
    stale: finding ? isStale(finding) : false,
    // The Default-model dropdown and each per-step override accept a roster
    // choice OR a free-text model id (issue #48).
    allowCustom: isModel,
  }
}

/**
 * Settings an older server may still report that govern nothing a human runs
 * any more: the sandbox on/off switch (burns-become-workers decision 18) and the
 * container settings that went with the sandboxes (sandboxes-are-removed). They
 * render nowhere.
 */
const RETIRED_KEYS: ReadonlySet<string> = new Set([
  'sandbox',
  'sandboxImage',
  'burnCpus',
  'burnGuard',
  'burnCache',
])

/**
 * A field that renders as a row — not the model table's (the Default model, the
 * roster, a step model an older server reports), not a retired setting.
 */
function isRowKey(key: string): boolean {
  return key !== 'model' && key !== 'models' && !key.startsWith('stepModels.') && !RETIRED_KEYS.has(key)
}

/**
 * The rows of one page, in group order.
 *
 * `general` is machine-wide and reads the GLOBAL view; `project`
 * reads the project-scoped view and takes exactly the fields a project can
 * override. `models` has no rows — it renders the model table.
 */
export function pageRows(
  view: SettingsView,
  page: SettingsPage,
  findings: readonly FindingLike[] = [],
): SettingRow[] {
  const byKey = new Map(findings.map((f) => [f.key, f]))
  const roster = rosterFromView(view)
  const groups = PAGE_GROUPS[page]
  return view.fields
    .filter((f) => {
      if (!isRowKey(f.key)) return false
      return page === 'project'
        ? f.scope === 'project'
        : f.scope !== 'project' && metaFor(f.key).page === page
    })
    .map((f) => describeField(f, byKey.get(f.key), roster))
    .sort(
      (a, b) =>
        groups.indexOf(a.group) - groups.indexOf(b.group) ||
        FIELD_ORDER.indexOf(a.key) - FIELD_ORDER.indexOf(b.key),
    )
}

/**
 * Rows for the Global section — the flat fields, EXCLUDING the model table's,
 * which render in the table rather than as rows of their own.
 */
export function globalRows(view: SettingsView): SettingRow[] {
  const roster = rosterFromView(view)
  // Not `.map(describeField)` — `describeField`'s optional second parameter
  // would bind to Array#map's index argument.
  return view.fields.filter((f) => isRowKey(f.key)).map((f) => describeField(f, undefined, roster))
}

/**
 * Rows for the This-project section — only fields a project can override.
 * `findings` (keyed by field key) attaches provenance to prepared fields.
 */
export function projectRows(
  view: SettingsView,
  findings: readonly FindingLike[] = [],
): SettingRow[] {
  const byKey = new Map(findings.map((f) => [f.key, f]))
  const roster = rosterFromView(view)
  return view.fields
    .filter((f) => f.scope === 'project' && isRowKey(f.key))
    .map((f) => describeField(f, byKey.get(f.key), roster))
}

// ---------------------------------------------------------------------------
// Filtering and deep links
// ---------------------------------------------------------------------------

/** The model table's rows as the filter box knows them: `models:<row>`. */
export const MODEL_TABLE_IDS: Record<'default' | (typeof MODEL_STEPS)[number], string> = Object.fromEntries(
  (['default', ...MODEL_STEPS] as const).map((key) => [key, `models:${key}`]),
) as Record<'default' | (typeof MODEL_STEPS)[number], string>

/** Something the filter box can match: a row, a roster model, a step, a probe. */
export interface SearchableSetting {
  /** Stable id — a setting key, a model id, a step key, or a doctor probe id. */
  id: string
  page: SettingsPage
  /** Everything a query may match: label, key, tooltip, and anything else. */
  terms: readonly string[]
}

export interface SettingsFilter {
  /** Hits per page, shown beside each name in the rail. Zero for an empty query. */
  counts: Record<SettingsPage, number>
  /** The ids still on screen. Everything, for an empty query. */
  matches: Set<string>
}

/** What a settings row offers the filter box. */
export function rowSearchTerms(row: SettingRow): string[] {
  return [row.label, row.key, row.tooltip, ...(row.searchTerms ?? [])]
}

/**
 * Everything on one page the filter box can match. Most pages are only their
 * rows; the Models page is its table, whose rows (the kinds of work) and the
 * models agents choose from are things a reader searches for by name and which
 * no `settings.get` field describes — so they contribute their own items here
 * rather than being unreachable by the filter.
 */
export function pageSearchItems(view: SettingsView, page: SettingsPage): SearchableSetting[] {
  const rows: SearchableSetting[] = pageRows(view, page).map((row) => ({
    id: row.key,
    page,
    terms: rowSearchTerms(row),
  }))
  if (page !== 'models') return rows
  return [
    ...rows,
    { id: MODEL_TABLE_IDS.default, page, terms: ['Default', 'Default model', 'effort', 'fast mode'] },
    ...MODEL_STEPS.map((step) => ({
      id: MODEL_TABLE_IDS[step],
      page,
      terms: [MODEL_STEP_LABEL[step].label, MODEL_STEP_LABEL[step].description, step, 'model', 'effort', 'fast mode'],
    })),
    ...rosterFromView(view).map((model) => ({
      id: `models:${model.id}`,
      page,
      terms: [model.id, model.note ?? '', RUNTIME_LABEL[model.runtime], 'Models agents choose from'],
    })),
  ]
}

/**
 * Filter every page at once: a case-insensitive substring over each item's
 * terms. An empty query matches everything and counts nothing — the rail shows
 * no numbers until someone is actually searching.
 */
export function filterSettings(
  query: string,
  items: readonly SearchableSetting[],
): SettingsFilter {
  const counts: Record<SettingsPage, number> = { general: 0, models: 0, project: 0 }
  const needle = query.trim().toLowerCase()
  if (needle === '') return { counts, matches: new Set(items.map((i) => i.id)) }

  const matches = new Set<string>()
  for (const item of items) {
    if (!item.terms.some((t) => t.toLowerCase().includes(needle))) continue
    matches.add(item.id)
    counts[item.page] += 1
  }
  return { counts, matches }
}

/** One `settings.update` call: `projectId` writes that project's override, else the global. */
export interface SettingWrite {
  projectId?: string
  key: string
  value: unknown
}

/**
 * A settings view with one write applied as the server will resolve it: what
 * the field shows while the write is out (clicks-respond-at-once decision 6).
 * A project override takes the value; dropping it (a null) shows the global's
 * value from `global`, the global view (an empty override is no override). A global write shows in the global
 * field and in every project twin still inheriting it. What only the server can
 * resolve — a global unset, whose default this view does not hold, or a dropped
 * override with no global view to read — leaves the view as it was, and an
 * env-locked field never changes.
 */
export function withSettingWritten(view: SettingsView, write: SettingWrite, global?: SettingsView): SettingsView {
  const unset = write.value === null || write.value === ''
  let changed = false
  const fields = view.fields.map((f): SettingField => {
    if (f.key !== write.key || f.source === 'env') return f
    if (write.projectId && f.scope === 'project') {
      if (view.projectId !== write.projectId) return f
      if (!unset) {
        changed = true
        return { ...f, value: write.value, source: 'project' }
      }
      const inherited = global?.fields.find((g) => g.key === write.key)
      if (!inherited || inherited.source === 'env') return f
      changed = true
      return { ...f, value: inherited.value, source: inherited.source === 'default' ? 'default' : 'file' }
    }
    if (write.value === null || (f.scope === 'project' && f.source === 'project')) return f
    changed = true
    return { ...f, value: write.value, source: 'file' }
  })
  return changed ? { ...view, fields } : view
}
