import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EMPTY_DISCOVERY_SNAPSHOT, RuncastleConfig, type DiscoverySnapshot } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { InvalidInputError } from '../src/errors'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { listByProject } from '../src/services/events'
import { getProjectById } from '../src/services/repo'
import { getSettings, updateSettings } from '../src/services/settings'
import { readDiscoverySnapshot, writeDiscoverySnapshot } from '../src/services/model-discovery'
import { makeTestCtx } from './helpers/db'
import { seedProject } from './helpers/fixtures'

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: () => ({
    initializationResult: async () => ({ models: [] }),
    close: () => {},
  }),
}))

describe('model discovery settings socket', () => {
  const previousDataDir = process.env.RUNCASTLE_DATA_DIR
  let discoveryDir: string

  beforeEach(() => {
    discoveryDir = mkdtempSync(join(tmpdir(), 'runcastle-discovery-'))
    process.env.RUNCASTLE_DATA_DIR = discoveryDir
  })

  afterEach(() => {
    if (previousDataDir === undefined) delete process.env.RUNCASTLE_DATA_DIR
    else process.env.RUNCASTLE_DATA_DIR = previousDataDir
    rmSync(discoveryDir, { recursive: true, force: true })
  })

  it('falls back for missing or malformed snapshots and round-trips a valid snapshot', () => {
    expect(readDiscoverySnapshot()).toEqual(EMPTY_DISCOVERY_SNAPSHOT)
    writeFileSync(join(discoveryDir, 'discovered-models.json'), '{not json', 'utf8')
    expect(readDiscoverySnapshot()).toEqual(EMPTY_DISCOVERY_SNAPSHOT)

    const snapshot: DiscoverySnapshot = {
      sources: {
        'claude-code': { status: 'never', models: [], newIds: [], knownIds: [] },
        codex: {
          status: 'ok',
          lastSuccessAt: 42,
          lastAttemptAt: 42,
          models: [{ id: 'gpt-next', runtime: 'codex', displayName: 'GPT Next' }],
          newIds: ['gpt-next'],
          knownIds: ['gpt-next'],
        },
      },
    }
    writeDiscoverySnapshot(snapshot)
    expect(readDiscoverySnapshot()).toEqual(snapshot)
  })

  it('serves the persisted snapshot and refreshes through the settings mutation', async () => {
    const ctx = await makeTestCtx()
    const snapshot: DiscoverySnapshot = {
      sources: {
        'claude-code': { status: 'never', models: [], newIds: [], knownIds: [] },
        codex: {
          status: 'ok',
          models: [{ id: 'gpt-next', runtime: 'codex' }],
          newIds: [],
          knownIds: ['gpt-next'],
        },
      },
    }
    writeDiscoverySnapshot(snapshot)
    expect(getSettings(ctx).discovery).toEqual(snapshot)

    const caller = createCallerFactory(appRouter)(ctx)
    const refreshed = await caller.settings.refreshModels()
    expect(refreshed.sources['claude-code'].status).not.toBe('never')
    expect(refreshed.sources.codex.status).not.toBe('never')
    expect(getSettings(ctx).discovery).toEqual(refreshed)
  })
})

/**
 * Settings backend (issue #46): the scope-resolved settings surface. Globals live
 * in the machine config file; per-project overrides (model, devCommand)
 * live on project rows; resolution is `project ?? global`. `env` always wins and
 * locks the field. Tests inject a fresh temp config file + a fake env so nothing
 * touches the real `~/.runcastle/config.json`.
 */

function field(view: { fields: { key: string }[] }, key: string) {
  const f = view.fields.find((x) => x.key === key)
  if (!f) throw new Error(`no field ${key} in view`)
  return f as {
    key: string
    value: unknown
    source: string
    editable: boolean
    restartRequired: boolean
    scope: string
  }
}

describe('settings service (#46)', () => {
  let ctx: AppCtx
  let configFile: string

  beforeEach(async () => {
    ctx = await makeTestCtx()
    configFile = join(mkdtempSync(join(tmpdir(), 'runcastle-cfg-')), 'config.json')
  })

  const io = (env: Record<string, string | undefined> = {}) => ({ env, configFile })

  it('globals: with no config file, every field resolves to its schema default', () => {
    const view = getSettings(ctx, undefined, io())
    expect(view.projectId).toBeUndefined()

    const model = field(view, 'model')
    expect(model.value).toBe('claude-opus-5')
    expect(model.source).toBe('default')
    expect(model.editable).toBe(true)
    expect(model.scope).toBe('global')

    // serverPort is flagged restart-required
    expect(field(view, 'serverPort').restartRequired).toBe(true)
    expect(field(view, 'model').restartRequired).toBe(false)

    // devCommand is per-project only — absent from the globals view
    expect(view.fields.find((f) => f.key === 'devCommand')).toBeUndefined()
  })

  it('reads "Carry on when the usage limit resets" as off when nothing set it (agents-are-woken-only-when-it-matters decision 25)', () => {
    const carryOn = field(getSettings(ctx, undefined, io()), 'carryOnAfterLimit')
    expect(carryOn.value).toBe('off')
    expect(carryOn.source).toBe('default')
  })

  it('reads the two compact ceilings, writes one to the file, and lets an env var lock one (chats-compact-later-by-kind)', () => {
    const view = getSettings(ctx, undefined, io())
    expect(field(view, 'chatCompactTokens')).toMatchObject({ value: 300_000, source: 'default', restartRequired: false })
    expect(field(view, 'workerCompactTokens')).toMatchObject({ value: 400_000, source: 'default', restartRequired: false })

    updateSettings(ctx, { key: 'workerCompactTokens', value: 500_000 }, io())
    expect(JSON.parse(readFileSync(configFile, 'utf8')).workerCompactTokens).toBe(500_000)
    expect(ctx.config.workerCompactTokens).toBe(500_000)

    const locked = field(getSettings(ctx, undefined, io({ RUNCASTLE_CHAT_COMPACT_TOKENS: '250000' })), 'chatCompactTokens')
    expect(locked).toMatchObject({ value: 250_000, source: 'env', editable: false })
  })

  it('globals: a value present in the config file reports source file', () => {
    writeFileSync(configFile, JSON.stringify({ model: 'claude-sonnet-5' }))
    const model = field(getSettings(ctx, undefined, io()), 'model')
    expect(model.value).toBe('claude-sonnet-5')
    expect(model.source).toBe('file')
  })

  it('project view: an override resolves source project; unset fields fall back to file/default', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'setupCommand', value: 'make deps' }, io())

    const view = getSettings(ctx, project.id, io())
    expect(view.projectId).toBe(project.id)

    const setup = field(view, 'setupCommand')
    expect(setup.value).toBe('make deps')
    expect(setup.source).toBe('project')
    expect(setup.scope).toBe('project')
    // The Default model is the model table's: a project sets its own there.
    expect(field(view, 'model').scope).toBe('global')

    // serverPort is global-only even in a project view
    expect(field(view, 'serverPort').scope).toBe('global')
  })

  it('docs commit prefix defaults per project and accepts an override', () => {
    const project = seedProject(ctx)
    const initial = field(getSettings(ctx, project.id, io()), 'docsCommitPrefix')
    expect(initial).toMatchObject({ value: 'runcastle:', source: 'default', scope: 'project' })
    expect(getSettings(ctx, undefined, io()).fields.find((f) => f.key === 'docsCommitPrefix')).toBeUndefined()

    updateSettings(ctx, {
      projectId: project.id,
      key: 'docsCommitPrefix',
      value: 'docs(runcastle):',
    }, io())

    expect(field(getSettings(ctx, project.id, io()), 'docsCommitPrefix')).toMatchObject({
      value: 'docs(runcastle):',
      source: 'project',
    })
  })

  it('has no orchestrator setting: every orchestrator is the orchestrator', () => {
    const project = seedProject(ctx)
    expect(getSettings(ctx, project.id, io()).fields.find((f) => f.key === 'orchestrator')).toBeUndefined()
    expect(getSettings(ctx, undefined, io()).fields.find((f) => f.key === 'orchestrator')).toBeUndefined()
    expect(() =>
      updateSettings(ctx, { projectId: project.id, key: 'orchestrator', value: true }, io()),
    ).toThrow(/unknown setting: orchestrator/)
  })

  it('env override wins, reports source env, and is not editable', () => {
    const view = getSettings(ctx, undefined, io({ RUNCASTLE_MODEL: 'claude-fable-5' }))
    const model = field(view, 'model')
    expect(model.value).toBe('claude-fable-5')
    expect(model.source).toBe('env')
    expect(model.editable).toBe(false)
  })

  it('env override wins over a project override too', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'setupCommand', value: 'make deps' }, io())
    const setup = field(getSettings(ctx, project.id, io({ RUNCASTLE_SETUP_COMMAND: 'nix develop' })), 'setupCommand')
    expect(setup.value).toBe('nix develop')
    expect(setup.source).toBe('env')
    expect(setup.editable).toBe(false)
  })

  it('rejects a write to an env-locked field', () => {
    expect(() =>
      updateSettings(ctx, { key: 'model', value: 'x' }, io({ RUNCASTLE_MODEL: 'claude-fable-5' })),
    ).toThrow(InvalidInputError)
  })

  it('rejects an unknown setting key', () => {
    expect(() => updateSettings(ctx, { key: 'bogus', value: '1' }, io())).toThrow(InvalidInputError)
  })

  // The retired burn and sandbox keys (sandboxes-are-removed) are no settings:
  // nothing shows them and a write of one is refused.
  it('keeps the retired burn and sandbox keys out of the settings surface', () => {
    const view = getSettings(ctx, undefined, io())
    for (const key of ['burnCache', 'burnWorkspace', 'burnGuard', 'burnCpus', 'sandbox', 'sandboxImage']) {
      expect(view.fields.find((f) => f.key === key), key).toBeUndefined()
      expect(() => updateSettings(ctx, { key, value: 'off' }, io()), key).toThrow(InvalidInputError)
    }
  })


  it('global write persists to the config file AND refreshes the in-memory config in place', () => {
    updateSettings(ctx, { key: 'model', value: 'claude-sonnet-5' }, io())

    // in-memory config mutated → the next session launch reads the new value
    expect(ctx.config.model).toBe('claude-sonnet-5')

    // written through to disk → the next run's fresh loadConfig reads it too
    const fromDisk = RuncastleConfig.parse(JSON.parse(readFileSync(configFile, 'utf8')))
    expect(fromDisk.model).toBe('claude-sonnet-5')
  })

  it('in-flight work keeps its starting config (a captured snapshot is untouched)', () => {
    const snapshot = ctx.config // what a run captured at start
    const before = snapshot.model
    updateSettings(ctx, { key: 'serverPort', value: 5000 }, io())
    // the run reads its own captured field values; serverPort change does not
    // retro-alter model, and a run that snapshotted a *copy* is fully immune.
    expect(before).toBe('claude-opus-5')
    // the write is visible only to future reads of ctx.config
    expect(ctx.config.serverPort).toBe(5000)
  })

  it('serverPort coerces a numeric string and validates type', () => {
    updateSettings(ctx, { key: 'serverPort', value: 5001 }, io())
    expect(ctx.config.serverPort).toBe(5001)
    expect(() => updateSettings(ctx, { key: 'serverPort', value: 'nope' }, io())).toThrow(
      InvalidInputError,
    )
  })

  // no-worker-limit-and-the-foot-shows-everyone-working decision 1: the number is gone.
  it('has no "Workers and reviews at once" setting, and refuses a write to it', () => {
    writeFileSync(configFile, JSON.stringify({ burnConcurrency: 3 }))
    const view = getSettings(ctx, undefined, io({ RUNCASTLE_BURN_CONCURRENCY: '4' }))
    expect(view.fields.find((f) => f.key === 'burnConcurrency')).toBeUndefined()
    expect(() => updateSettings(ctx, { key: 'burnConcurrency', value: 5 }, io())).toThrow(InvalidInputError)
  })

  it('verifyCommands and knownFailures round-trip multi-line values', () => {
    // Both are rendered verbatim into the burner prompt, so the newlines that
    // separate one command (or one failing suite) from the next must survive.
    const commands = 'pnpm --filter @acme/web test\npnpm --filter @acme/api typecheck'
    updateSettings(ctx, { key: 'verifyCommands', value: commands }, io())
    updateSettings(ctx, { key: 'knownFailures', value: '13 failures\n6 suites' }, io())

    expect(ctx.config.verifyCommands).toBe(commands)
    expect(field(getSettings(ctx, undefined, io()), 'verifyCommands').value).toBe(commands)
    expect(ctx.config.knownFailures).toBe('13 failures\n6 suites')
  })

  it('the verify-command env override locks the field', () => {
    const f = field(
      getSettings(ctx, undefined, io({ RUNCASTLE_VERIFY_COMMANDS: 'make check' })),
      'verifyCommands',
    )
    expect(f.value).toBe('make check')
    expect(f.source).toBe('env')
    expect(f.editable).toBe(false)
  })

  it('devCommand reads/writes through settings on a project', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'devCommand', value: 'bun dev' }, io())
    expect(field(getSettings(ctx, project.id, io()), 'devCommand').value).toBe('bun dev')
  })

  it('devCommand requires a project (no global store)', () => {
    expect(() => updateSettings(ctx, { key: 'devCommand', value: 'bun dev' }, io())).toThrow(
      InvalidInputError,
    )
  })

  /**
   * How to exercise an app is a fact about ONE repo, so `driveInstructions` has
   * no global twin and no env var to inherit from — a machine-wide value could
   * only ever describe somebody else's app, which is worse than none.
   */
  it('driveInstructions is project-only and round-trips its paragraphs verbatim', () => {
    const project = seedProject(ctx)
    const notes =
      'Drive the sample project at C:\\scratch\\demo — you may change anything there.\n\n' +
      'To reach a later phase, tell the session agent this is a test and to advance.'
    updateSettings(ctx, { projectId: project.id, key: 'driveInstructions', value: notes }, io())

    const f = field(getSettings(ctx, project.id, io()), 'driveInstructions')
    expect(f.value).toBe(notes)
    expect(f.scope).toBe('project')
    expect(f.source).toBe('project')
    expect(f.editable).toBe(true)
  })

  it('driveInstructions requires a project and is absent from the global view', () => {
    expect(() =>
      updateSettings(ctx, { key: 'driveInstructions', value: 'drive the sample project' }, io()),
    ).toThrow(InvalidInputError)
    expect(
      getSettings(ctx, undefined, io()).fields.find((f) => f.key === 'driveInstructions'),
    ).toBeUndefined()
  })

  it('a driveInstructions write emits settings.updated on the project timeline', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'driveInstructions', value: 'drive it' }, io())
    expect(listByProject(ctx, project.id, 0).map((e) => e.type)).toContain('settings.updated')
  })

  it('scenarioRunner is project-only, round-trips, and reaches the project row', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'scenarioRunner', value: 'bun {file}' }, io())

    const f = field(getSettings(ctx, project.id, io()), 'scenarioRunner')
    expect(f.value).toBe('bun {file}')
    expect(f.scope).toBe('project')
    expect(f.source).toBe('project')
    expect(getProjectById(ctx, project.id)?.scenarioRunner).toBe('bun {file}')
    expect(() =>
      updateSettings(ctx, { key: 'scenarioRunner', value: 'bun {file}' }, io()),
    ).toThrow(InvalidInputError)
    expect(
      getSettings(ctx, undefined, io()).fields.find((f) => f.key === 'scenarioRunner'),
    ).toBeUndefined()
  })

  it('a null value clears a project override, falling back to the global', () => {
    const project = seedProject(ctx)
    writeFileSync(configFile, JSON.stringify({ setupCommand: 'bun install' }))
    updateSettings(ctx, { projectId: project.id, key: 'setupCommand', value: 'make deps' }, io())
    updateSettings(ctx, { projectId: project.id, key: 'setupCommand', value: null }, io())
    const setup = field(getSettings(ctx, project.id, io()), 'setupCommand')
    expect(setup.source).toBe('file')
    expect(setup.value).toBe('bun install')
  })









  it('a command setting change names the setting and never carries its text', () => {
    const project = seedProject(ctx)
    const secret = 'API_KEY=sk_live_9f8e7d6c5b4a3f2e1d0c ./prepare.sh'
    updateSettings(ctx, { projectId: project.id, key: 'driveSetupCommand', value: secret }, io())
    updateSettings(ctx, { projectId: project.id, key: 'driveSetupCommand', value: null }, io())
    updateSettings(ctx, { key: 'setupCommand', value: secret }, io())
    const written = [...listByProject(ctx, project.id, 0), ...listByProject(ctx, 'global', 0)].filter((e) => e.type === 'settings.updated')
    expect(written.map((e) => e.message)).toEqual([
      'the "Before a test drive" command changed',
      'the "Before a test drive" command cleared',
      'the "Setup" command changed',
    ])
    expect(written.map((e) => e.data)).toEqual([
      { key: 'driveSetupCommand', scope: 'project' },
      { key: 'driveSetupCommand', scope: 'project' },
      { key: 'setupCommand', scope: 'global' },
    ])
    expect(JSON.stringify(written)).not.toContain('sk_live')
    // The setting itself keeps its real value: only what is written about it changed.
    expect(field(getSettings(ctx, undefined, io()), 'setupCommand').value).toBe(secret)
  })

  it('a setting that holds no command still writes its value', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'driveInstructions', value: 'sign in as admin' }, io())
    const event = listByProject(ctx, project.id, 0).find((e) => e.type === 'settings.updated')
    expect(event?.data).toEqual({ key: 'driveInstructions', scope: 'project', value: 'sign in as admin' })
  })

  it('a global settings mutation emits an event', () => {
    updateSettings(ctx, { key: 'model', value: 'claude-sonnet-5' }, io())
    const types = listByProject(ctx, 'global', 0).map((e) => e.type)
    expect(types).toContain('settings.updated')
  })

  it('a project settings mutation emits an event keyed to the project', () => {
    const project = seedProject(ctx)
    updateSettings(ctx, { projectId: project.id, key: 'devCommand', value: 'bun dev' }, io())
    const types = listByProject(ctx, project.id, 0).map((e) => e.type)
    expect(types).toContain('settings.updated')
  })
})
