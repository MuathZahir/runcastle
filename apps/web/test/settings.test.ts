import { describe, expect, it } from 'vitest'
import { EMPTY_DISCOVERY_SNAPSHOT } from '@runcastle/core'
import {
  customModelsFromView,
  describeField,
  DRIVE_INSTRUCTIONS_SCOPE_NOTE,
  fieldCommit,
  filterSettings,
  globalRows,
  modelOptionGroups,
  pageRows,
  projectRows,
  rosterFromView,
  rowSearchTerms,
  type SettingRow,
} from '../src/lib/settings'
import type { FindingLike } from '../src/lib/prep-findings'
import type { SettingField, SettingsView } from '../src/lib/api'

/**
 * Issue #47 — the settings overlay's pure presentation logic. `settings.get`
 * hands back the per-field value/source/editable contract; these helpers turn
 * that into the rows the overlay renders (labels, control kind, read-only /
 * restart / env-lock / override notes) with no DOM.
 */

const field = (over: Partial<SettingField>): SettingField =>
  ({
    key: 'model',
    value: 'claude',
    source: 'default',
    editable: true,
    restartRequired: false,
    scope: 'global',
    ...over,
  }) as SettingField

describe('describeField', () => {
  it('locks an env-driven field and names the variable that set it', () => {
    const row = describeField(field({ key: 'model', source: 'env', editable: false }))
    expect(row.readOnly).toBe(true)
    expect(row.note).toBe('Set by RUNCASTLE_MODEL')
  })

  /**
   * A deliberate none (the-orchestrator-prepares-the-project decision 2): the
   * key has a finding but no value, so it was decided empty — not left unset.
   */
  it('reads a prepared key recorded as none as None, with its evidence', () => {
    const none = describeField(field({ key: 'dbResetCommand', scope: 'project', value: null }), {
      key: 'dbResetCommand',
      source: 'session',
      evidence: 'this repo has no database',
      establishedAt: Date.now(),
    })
    expect(none.value).toBe('')
    expect(none.placeholder).toBe('None')
    expect(none.note).toMatch(/^None, on purpose\. Established in a chat on this machine/)
    expect(none.evidence).toBe('this repo has no database')

    const unset = describeField(field({ key: 'dbResetCommand', scope: 'project', value: null }))
    expect(unset.placeholder).not.toBe('None')
  })

  it('shows no Global chip on a none for a key with a global twin', () => {
    const none = describeField(field({ key: 'knownFailures', scope: 'project', value: null, source: 'default' }), {
      key: 'knownFailures',
      source: 'session',
      evidence: 'the suite is green on main',
      establishedAt: Date.now(),
    })
    expect(none.placeholder).toBe('None')
    expect(none.sourceChip).toBeUndefined()
  })

  it('flags serverPort as restart-required and renders it as a number control', () => {
    const row = describeField(
      field({ key: 'serverPort', value: 4512, restartRequired: true }),
    )
    expect(row.control).toBe('number')
    expect(row.restartRequired).toBe(true)
    expect(row.value).toBe('4512')
  })

  /**
   * Findings F17.7 — the overlay read out config identifiers and one raw
   * camelCase key amid otherwise humanized labels.
   */
  it('reads out what a config identifier means rather than the identifier', () => {
    const mcp = describeField(field({ key: 'sessionMcp', value: 'inherit' }))
    expect(mcp.optionLabels.inherit).not.toBe('inherit')
    expect(mcp.optionLabels.runcastleOnly).not.toBe('runcastleOnly')
  })

  it('shows "Carry on when the usage limit resets" off at its default, on only when set on', () => {
    expect(describeField(field({ key: 'carryOnAfterLimit', value: 'off' })).value).toBe('false')
    expect(describeField(field({ key: 'carryOnAfterLimit', value: 'on' })).value).toBe('true')
  })

  it('labels every option a select offers', () => {
    const row = describeField(field({ key: 'sessionMcp', value: '' }))
    for (const opt of row.options) expect(row.optionLabels[opt]).toBeTruthy()
  })

  it('leaves model ids to speak for themselves', () => {
    expect(describeField(field({ key: 'model', value: 'claude-opus-5' })).optionLabels).toEqual({})
  })

  it('renders the server port as an editable number control with an env-lock note when locked', () => {
    const row = describeField(field({ key: 'serverPort', value: 4512 }))
    expect(row.label).toBe('Server port')
    expect(row.control).toBe('number')
    expect(row.value).toBe('4512')
    expect(row.readOnly).toBe(false)

    const locked = describeField(field({ key: 'serverPort', value: 4600, source: 'env', editable: false }))
    expect(locked.readOnly).toBe(true)
    expect(locked.note).toBe('Set by RUNCASTLE_SERVER_PORT')
  })

  it('has no Workers and reviews at once row: the limit is gone', () => {
    const rows = pageRows(globalView(), 'general')
    expect(rows.map((r) => r.label)).not.toContain('Workers and reviews at once')
  })

  it('leaves every unset global field without a note', () => {
    expect(describeField(field({ key: 'serverPort', value: 4512 })).note).toBeNull()
    expect(describeField(field({ key: 'model', value: 'claude-opus-5' })).note).toBeNull()
  })

  it('marks a project-sourced field as overridden', () => {
    const row = describeField(field({ key: 'model', source: 'project', scope: 'project' }))
    expect(row.overridden).toBe(true)
    expect(row.note).toBe('Overridden for this project')
  })

  it('marks an inherited project-scope field as inherited from global', () => {
    const row = describeField(field({ key: 'model', source: 'file', scope: 'project' }))
    expect(row.overridden).toBe(false)
    expect(row.note).toBe('Inherited from global')
  })

  it('coerces a null value to an empty display string', () => {
    const row = describeField(field({ key: 'devCommand', value: null, scope: 'project' }))
    expect(row.value).toBe('')
  })

  it('renders the default model as a curated combobox (issue #48)', () => {
    const row = describeField(field({ key: 'model', value: 'claude-opus-4-8' }))
    expect(row.control).toBe('select')
    expect(row.allowCustom).toBe(true)
    expect(row.options).toContain('claude-opus-4-8')
  })

  it('describes the default model without naming one runtime', () => {
    const row = describeField(field({ key: 'model', value: 'claude-opus-5' }))
    expect(row.tooltip).not.toContain('Claude')
  })
})

/**
 * The model dropdowns are grouped by runtime (decision 3): the runtime a session
 * or burn launches with is a property of the model chosen, so the choice has to
 * read that way. A custom id the operator added carries the runtime they
 * declared for it — nothing is ever inferred from the id string.
 */
describe('model dropdown — runtime groups', () => {
  const rosterView = (models: unknown) =>
    view([{ key: 'model', value: 'claude-opus-5' }, { key: 'models', value: models }])

  it('groups the curated roster by runtime, each group labelled', () => {
    const groups = modelOptionGroups(rosterFromView(view([])))
    expect(groups.map((g) => g.runtime)).toEqual(['claude-code', 'codex'])
    expect(groups.map((g) => g.label)).toEqual(['Claude Code', 'Codex'])
    expect(groups[0]?.entries.map((m) => m.id)).toContain('claude-opus-5')
    expect(groups[1]?.entries.map((m) => m.id)).toContain('gpt-5.6-sol')
    // no id lands in the wrong group
    expect(groups[1]?.entries.every((m) => m.runtime === 'codex')).toBe(true)
  })

  it('offers a custom entry in the group of the runtime it declared', () => {
    const roster = rosterFromView(
      rosterView([{ id: 'my-proxy/gpt', runtime: 'codex', note: 'mechanical refactors' }]),
    )
    const codex = modelOptionGroups(roster).find((g) => g.runtime === 'codex')
    expect(codex?.entries.map((m) => m.id)).toContain('my-proxy/gpt')
    expect(codex?.entries.find((m) => m.id === 'my-proxy/gpt')?.note).toBe('mechanical refactors')
  })

  it('includes provider-discovered ids from the settings view', () => {
    const discovered = {
      ...rosterView([]),
      discovery: {
        sources: {
          'claude-code': { status: 'never' as const, models: [], newIds: [], knownIds: [] },
          codex: {
            status: 'ok' as const,
            models: [{ id: 'gpt-next', runtime: 'codex' as const, displayName: 'GPT Next' }],
            newIds: ['gpt-next'],
            knownIds: ['gpt-next'],
          },
        },
      },
    }
    expect(rosterFromView(discovered).find((m) => m.id === 'gpt-next')).toEqual({
      id: 'gpt-next',
      runtime: 'codex',
    })
  })

  it('drops a malformed roster entry rather than breaking the dropdown', () => {
    const roster = rosterFromView(rosterView([{ id: 'no-runtime' }, 'nonsense', null]))
    expect(roster.map((m) => m.id)).not.toContain('no-runtime')
    expect(roster.map((m) => m.id)).toContain('claude-opus-5')
    expect(rosterFromView(rosterView('not-an-array')).map((m) => m.id)).toContain('gpt-5.6-sol')
  })

  it('reads back only the operator’s own entries for a roster write', () => {
    const custom = [{ id: 'my-proxy/gpt', runtime: 'codex', note: 'cheap' }]
    expect(customModelsFromView(rosterView(custom))).toEqual(custom)
    expect(customModelsFromView(view([]))).toEqual([])
  })

  it('never renders the model table’s fields as settings rows: the table renders them', () => {
    expect(globalRows(rosterView([]))).toEqual([])
    expect(globalRows(view([{ key: 'stepModels.chat', value: 'x' }]))).toEqual([])
  })
})

const view = (fields: Partial<SettingField>[], projectId?: string): SettingsView => ({
  projectId,
  fields: fields.map(field),
  discovery: EMPTY_DISCOVERY_SNAPSHOT,
})

describe('globalRows', () => {
  it('maps every field in the global view to a row', () => {
    const rows = globalRows(view([{ key: 'serverPort' }, { key: 'sessionMcp' }]))
    expect(rows.map((r) => r.key)).toEqual(['serverPort', 'sessionMcp'])
  })

  it('drops the retired sandbox keys an older server still sends', () => {
    const rows = globalRows(
      view([
        { key: 'serverPort' },
        { key: 'sandbox' },
        { key: 'sandboxImage' },
        { key: 'burnCpus' },
        { key: 'burnGuard' },
        { key: 'burnCache' },
      ]),
    )
    expect(rows.map((r) => r.key)).toEqual(['serverPort'])
  })
})

describe('projectRows', () => {
  it('keeps only the fields a project can override', () => {
    const rows = projectRows(
      view(
        [
          { key: 'serverPort', scope: 'global' },
          { key: 'setupCommand', scope: 'project' },
          { key: 'sandboxImage', scope: 'project' },
          { key: 'devCommand', scope: 'project' },
        ],
        'proj_1',
      ),
    )
    expect(rows.map((r) => r.key)).toEqual(['setupCommand', 'devCommand'])
  })
})

/**
 * REPORT 1.20 — the overlay fed every numeric field through `Number(raw)`, and
 * `Number('') === 0`. Blanking "Burn CPU limit" (the documented way to
 * unconstrain it) sent a 0 that `z.number().positive()` rejects, and typing
 * anything non-numeric sent `NaN`.
 */
describe('fieldCommit', () => {
  it('sends a blank numeric field as an unset, not as zero', () => {
    expect(fieldCommit('number', '')).toEqual({ value: null })
    expect(fieldCommit('number', '   ')).toEqual({ value: null })
  })

  it('refuses a non-numeric value instead of sending NaN', () => {
    expect(fieldCommit('number', 'lots')).toEqual({
      error: 'Enter a number, or leave it blank to unset it.',
    })
    expect(fieldCommit('number', '1.2.3')).toEqual({
      error: 'Enter a number, or leave it blank to unset it.',
    })
  })

  it('commits the number a numeric field holds', () => {
    expect(fieldCommit('number', '4')).toEqual({ value: 4 })
    expect(fieldCommit('number', ' 1.5 ')).toEqual({ value: 1.5 })
  })

  it('leaves text fields as trimmed strings, blank included', () => {
    expect(fieldCommit('text', ' main ')).toEqual({ value: 'main' })
    expect(fieldCommit('text', '')).toEqual({ value: '' })
    expect(fieldCommit('textarea', 'bun test\nbun run typecheck')).toEqual({
      value: 'bun test\nbun run typecheck',
    })
  })

  // Emptying a multiline field is how it is unset: every string setting is
  // `z.string().min(1)` server-side, so '' would come back as a refusal rather
  // than as the clear the human just made.
  it('sends an emptied multiline field as an unset, not as an empty string', () => {
    expect(fieldCommit('textarea', '')).toEqual({ value: null })
    expect(fieldCommit('textarea', '  \n ')).toEqual({ value: null })
  })
})

/**
 * The redesign (flow-redesign-settings). Settings is four task pages in one
 * dialog, and every derivation those pages need lives here: which page a field
 * is on, the chips that say where a value came from, the roster and per-step
 * tables, the filter, and the deep link an error message resolves to.
 */

const DAY = 24 * 3600_000

/** Every field the GLOBAL settings view carries, in the server's own order. */
const globalView = (): SettingsView =>
  view([
    { key: 'serverPort', value: 4512 },
    { key: 'model', value: 'claude-opus-5' },
    { key: 'models', value: [] },
    { key: 'sandbox', value: 'docker' },
    { key: 'sandboxImage', value: null },
    { key: 'sessionMcp', value: 'inherit' },
    { key: 'burnCpus', value: null },
    { key: 'setupCommand', value: null },
    { key: 'verifyCommands', value: null },
    { key: 'knownFailures', value: null },
    { key: 'stepModels.smoke', value: 'claude-haiku-4-5', source: 'file' },
  ])

/**
 * Every field a project can override, as the project-scoped view reports them.
 * `over` patches a field in place, keyed by its settings key.
 */
const projectView = (over: Record<string, Partial<SettingField>> = {}): SettingsView =>
  view(
    (
      [
        { key: 'serverPort', value: 4512, scope: 'global' },
        { key: 'model', value: 'claude-opus-5', scope: 'project', source: 'file' },
        { key: 'sandbox', value: 'docker', scope: 'project', source: 'default' },
        { key: 'sandboxImage', value: null, scope: 'project', source: 'default' },
        { key: 'setupCommand', value: 'bun install', scope: 'project', source: 'project' },
        { key: 'verifyCommands', value: 'bun test', scope: 'project', source: 'project' },
        { key: 'knownFailures', value: null, scope: 'project', source: 'default' },
        { key: 'devCommand', value: 'bun dev', scope: 'project', source: 'project' },
        { key: 'sessionBranch', value: null, scope: 'project', source: 'default' },
        { key: 'dbResetCommand', value: null, scope: 'project', source: 'default' },
        { key: 'driveSetupCommand', value: null, scope: 'project', source: 'default' },
        { key: 'driveStopCommand', value: null, scope: 'project', source: 'default' },
        { key: 'scenarioRunner', value: null, scope: 'project', source: 'default' },
        { key: 'driveInstructions', value: null, scope: 'project', source: 'default' },
        { key: 'docsCommitPrefix', value: 'runcastle:', scope: 'project', source: 'default' },
      ] satisfies Partial<SettingField>[]
    ).map((f) => ({ ...f, ...over[f.key] })),
    'proj_1',
  )

describe('pageRows — one page per task', () => {
  it('puts the machine-wide fields on General, grouped Server then Sessions', () => {
    const rows = pageRows(globalView(), 'general')
    expect(rows.map((r) => r.key)).toEqual(['serverPort', 'sessionMcp'])
    expect(rows.map((r) => r.group)).toEqual(['server', 'sessions'])
  })

  it('gives Models no rows of its own — the page is the model table', () => {
    expect(pageRows(globalView(), 'models')).toEqual([])
  })


  it('renders the retired sandbox keys on no page', () => {
    const retired = ['sandbox', 'sandboxImage', 'burnCpus', 'burnGuard', 'burnCache']
    const shown = (['general', 'models'] as const).flatMap((page) => pageRows(globalView(), page).map((r) => r.key))
    const project = pageRows(projectView(), 'project').map((r) => r.key)
    for (const key of retired) {
      expect(shown).not.toContain(key)
      expect(project).not.toContain(key)
    }
  })

  it('groups This project as commands, then project chat, after its model table', () => {
    const rows = pageRows(projectView(), 'project')
    expect(rows.map((r) => r.key)).toEqual([
      'setupCommand',
      'verifyCommands',
      'knownFailures',
      'devCommand',
      'driveSetupCommand',
      'driveStopCommand',
      'scenarioRunner',
      'dbResetCommand',
      'driveInstructions',
      'docsCommitPrefix',
      'sessionBranch',
    ])
    expect(rows.map((r) => r.group)).toEqual([
      'commands',
      'commands',
      'commands',
      'commands',
      'commands',
      'commands',
      'commands',
      'commands',
      'commands',
      'chat',
      'chat',
    ])
  })

  /**
   * How to drive this app is prose, not a command: a multiline control, and the
   * one short line that says how far the operator's standing permission reaches
   * — the field is read by an agent about to act on it (decision 7).
   */
  it('gives the drive instructions a textarea and the scope note under it', () => {
    const row = pageRows(projectView(), 'project').find((r) => r.key === 'driveInstructions')
    expect(row?.control).toBe('textarea')
    expect(row?.shortHelp).toBe(DRIVE_INSTRUCTIONS_SCOPE_NOTE)
    expect(DRIVE_INSTRUCTIONS_SCOPE_NOTE).toBe(
      'Applies inside the app under test only — it changes no review rule and permits no edit to the repo under review.',
    )
    // Project-only: there is no machine-wide twin to inherit from, so no chip
    // and no ghost — how to drive an app is a fact about one repo.
    expect(row?.sourceChip).toBeUndefined()
    expect(row?.ghostValue).toBeUndefined()
  })

  it('gives every command field a mono example to type over', () => {
    const rows = pageRows(projectView(), 'project')
    const placeholder = (key: string) => rows.find((r) => r.key === key)?.placeholder
    expect(placeholder('setupCommand')).toBe(
      'e.g. pnpm install --frozen-lockfile && pnpm prisma:generate',
    )
    expect(placeholder('devCommand')).toBe('e.g. pnpm dev')
    expect(placeholder('driveSetupCommand')).toBe('e.g. docker compose up -d && pnpm db:migrate')
    expect(placeholder('driveStopCommand')).toBe('e.g. docker compose down')
    expect(placeholder('scenarioRunner')).toBe('e.g. bun {file}')
    expect(placeholder('dbResetCommand')).toBe('e.g. pnpm db:reset')
    expect(placeholder('driveInstructions')).toContain('e.g. drive the sample project')
    expect(placeholder('sessionBranch')).toBe('the base branch (detected)')
  })

  it('gives every row a tooltip to hold the explanation the row does not print', () => {
    for (const page of ['general', 'models'] as const) {
      for (const row of pageRows(globalView(), page)) expect(row.tooltip).not.toBe('')
    }
    for (const row of pageRows(projectView(), 'project')) expect(row.tooltip).not.toBe('')
  })

  // General is machine-wide: it reads the global view, so a project-scoped
  // copy of a field never doubles up there (decision 7).
  it('never renders a project-scoped field on a machine-wide page', () => {
    expect(pageRows(projectView(), 'general').map((r) => r.key)).not.toContain('setupCommand')
  })
})

describe('describeField — where a value came from', () => {
  const twin = (over: Partial<SettingField>) =>
    describeField(field({ key: 'setupCommand', scope: 'project', ...over }))

  it('shows the inherited global as a ghost with a Global chip while unset', () => {
    const row = twin({ value: 'bun install', source: 'file' })
    expect(row.ghostValue).toBe('bun install')
    expect(row.sourceChip).toBe('global')
  })

  it('flips the chip to This project once the project sets its own', () => {
    const row = twin({ value: 'pnpm install', source: 'project' })
    expect(row.ghostValue).toBeUndefined()
    expect(row.sourceChip).toBe('project')
  })

  it('leaves a project-only key without a chip — it has no global to inherit', () => {
    const row = describeField(field({ key: 'devCommand', value: 'bun dev', scope: 'project' }))
    expect(row.sourceChip).toBeUndefined()
    expect(row.ghostValue).toBeUndefined()
  })

  it('says Env on a locked field, and never offers it a global to fall back to', () => {
    const row = twin({ value: 'bun install', source: 'env', editable: false })
    expect(row.sourceChip).toBe('env')
    expect(row.ghostValue).toBeUndefined()
    expect(row.readOnly).toBe(true)
  })

  it('leaves a machine-wide row unchipped — there is no second scope to name', () => {
    const row = describeField(field({ key: 'serverPort', value: 4512 }))
    expect(row.sourceChip).toBeUndefined()
    expect(row.ghostValue).toBeUndefined()
  })
})

/**
 * The provenance chip replaces the sentence under a prepared field: who
 * established the value, how long ago, how far the base branch has moved, and whether a dry
 * run ever proved it. The evidence rides along for the popover — never inline.
 */
describe('describeField — the provenance chip', () => {
  const chip = (over: Partial<FindingLike>) =>
    describeField(
      field({ key: over.key ?? 'setupCommand', scope: 'project', source: 'project' }),
      {
        key: 'setupCommand',
        source: 'prep',
        establishedAt: Date.now() - 11 * DAY,
        ...over,
      },
    ).provenanceChip

  it('names preparation and how far the base branch has moved since', () => {
    expect(chip({ staleCommits: 12 })).toEqual({
      text: 'Prepared · 11d ago · base +12',
      tone: 'ok',
    })
  })

  it('drops the distance when the base branch has not moved', () => {
    expect(chip({ staleCommits: 0 })?.text).toBe('Prepared · 11d ago')
    expect(chip({})?.text).toBe('Prepared · 11d ago')
  })

  it('stamps a session value that a dry run proved', () => {
    expect(
      chip({ key: 'devCommand', source: 'session', verifiedAt: Date.now() - 10 * DAY }),
    ).toEqual({
      text: 'Set in a chat · 11d ago · verified by a dry run 10d ago',
      tone: 'ok',
    })
  })

  it('dims a drive-loop key no dry run has ever reached', () => {
    expect(chip({ key: 'driveStopCommand', source: 'session' })).toEqual({
      text: 'Set in a chat · 11d ago · unverified',
      tone: 'muted',
    })
  })

  it('credits the human, and doubts nothing a dry run cannot prove', () => {
    expect(chip({ key: 'dbResetCommand', source: 'human', staleCommits: 400 })).toEqual({
      text: 'You · 11d ago',
      tone: 'ok',
    })
    expect(chip({ key: 'devCommand', source: 'human' })).toEqual({
      text: 'You · 11d ago · unverified',
      tone: 'muted',
    })
  })

  it('warns once the repo has moved far enough to doubt the measurement', () => {
    expect(chip({ staleCommits: 213 })).toEqual({
      text: 'Prepared · 11d ago · base +213',
      tone: 'warn',
    })
  })

  it('carries the evidence for the popover rather than printing it', () => {
    expect(chip({ evidence: 'exit 0 in 48s' })?.evidence).toBe('exit 0 in 48s')
    expect(chip({})?.evidence).toBeUndefined()
  })
})

describe('filterSettings', () => {
  const items = [
    ...pageRows(globalView(), 'general').map((r) => ({
      id: r.key,
      page: 'general' as const,
      terms: rowSearchTerms(r),
    })),
    { id: 'gpt-5.6-sol', page: 'models' as const, terms: ['gpt-5.6-sol', 'Codex'] },
  ]

  it('shows everything and counts nothing until someone types', () => {
    const all = filterSettings('   ', items)
    expect(all.matches.size).toBe(items.length)
    expect(all.counts).toEqual({ general: 0, models: 0, project: 0 })
  })

  it('counts the hits per page so the rail can say where they are', () => {
    const { counts, matches } = filterSettings('port', items)
    expect(matches).toEqual(new Set(['serverPort']))
    expect(counts).toEqual({ general: 1, models: 0, project: 0 })
  })

  it('matches the key and the tooltip, not just the label', () => {
    expect(filterSettings('serverPort', items).matches).toEqual(new Set(['serverPort']))
    expect(filterSettings('next server restart', items).matches).toEqual(new Set(['serverPort']))
  })

  it('searches the extra strings a page hands it, like a model id', () => {
    const { counts, matches } = filterSettings('GPT-5.6', items)
    expect(matches).toEqual(new Set(['gpt-5.6-sol']))
    expect(counts.models).toBe(1)
  })

  it('finds nothing rather than everything for a query nothing matches', () => {
    expect(filterSettings('zzz', items).matches.size).toBe(0)
  })
})

describe('the words Settings reads in — rounds and workers, never burns or laps', () => {
  const words = (row: SettingRow) =>
    [row.label, row.tooltip, row.shortHelp, row.unit].filter(Boolean).join(' ')

  it('says neither "burn" nor "lap" on General or This project', () => {
    const rows = [
      ...pageRows(globalView(), 'general'),
      ...pageRows(projectView(), 'project'),
    ]
    for (const row of rows) expect(words(row)).not.toMatch(/\bburn|\blaps?\b/i)
  })

  it('says the Review worker runs the Verify commands (burns-become-workers decision 5)', () => {
    const verify = pageRows(projectView(), 'project').find((r) => r.key === 'verifyCommands')
    expect(verify?.tooltip).toContain('the Review worker runs them before the feature is ready')
    expect(verify?.tooltip).not.toContain('never runs them')
  })
})
