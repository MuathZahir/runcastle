import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  CURATED_MODELS,
  MODEL_STEP_LABEL,
  MODEL_STEPS,
  ModelStep,
  RUNTIME_DEFAULT_MODELS,
  RuncastleConfig,
  configuredRuntimes,
  mergeModelEntries,
  modelEntryFor,
  modelName,
  modelRoster,
  offeredModels,
  resolveModelRun,
  rosterLabel,
  upgradeModelConfig,
} from '../src/config'
import { loadConfig } from '../src/config-load'

describe('RuncastleConfig — model shape', () => {
  it('defaults to opus, with every kind of work following the Default row', () => {
    const cfg = RuncastleConfig.parse({})
    expect(cfg.model).toBe('claude-opus-5')
    expect(cfg.steps).toEqual({})
    expect(cfg.effort).toBeUndefined()
    expect(cfg.fast).toBeUndefined()
  })

  it('keeps each cell of a row on its own, and rejects unknown kinds and levels', () => {
    const cfg = RuncastleConfig.parse({ effort: 'xhigh', fast: true, steps: { worker: { effort: 'low' } } })
    expect(cfg.steps).toEqual({ worker: { effort: 'low' } })
    expect(cfg.effort).toBe('xhigh')
    expect(RuncastleConfig.safeParse({ steps: { nonsense: { model: 'x' } } }).success).toBe(false)
    expect(RuncastleConfig.safeParse({ steps: { chat: { effort: 'ludicrous' } } }).success).toBe(false)
  })

  it('exposes the kinds of work in table order, each with a readable name', () => {
    expect(MODEL_STEPS).toEqual(['project', 'chat', 'worker', 'review', 'prepare'])
    expect(MODEL_STEPS.map((s) => MODEL_STEP_LABEL[s].label)).toEqual([
      'Planning',
      'Running a feature',
      'Building parts',
      'Reviewing',
      'Test drives',
    ])
    for (const step of ['implement', 'smoke', 'waypoint']) expect(ModelStep.safeParse(step).success).toBe(false)
  })
})

describe('upgradeModelConfig — the one-time upgrade from step models', () => {
  it('copies each step model to its row and the feature chat’s to Building parts', () => {
    const cfg = RuncastleConfig.parse({
      model: 'claude-opus-5',
      stepModels: { chat: 'claude-sonnet-5', review: 'claude-opus-4-8', prepare: 'claude-haiku-4-5', project: 'claude-fable-5' },
    })
    expect(cfg.steps).toEqual({
      project: { model: 'claude-fable-5' },
      chat: { model: 'claude-sonnet-5' },
      worker: { model: 'claude-sonnet-5' },
      review: { model: 'claude-opus-4-8' },
      prepare: { model: 'claude-haiku-4-5' },
    })
    expect('stepModels' in cfg).toBe(false)
  })

  it('drops the steps nothing launches: implement, smoke and the legacy smokeModel', () => {
    const cfg = RuncastleConfig.parse({
      smokeModel: 'legacy',
      stepModels: { implement: 'gpt-5.6-sol', smoke: 'claude-haiku-4-5', waypoint: 'a' },
    })
    expect(cfg.steps).toEqual({ review: { model: 'claude-sonnet-5-5' } })
    expect('smokeModel' in cfg).toBe(false)
  })

  it('pins Reviewing on the review default of the Default model’s runtime when it was unset', () => {
    expect(RuncastleConfig.parse({ model: 'gpt-5.6-sol' }).steps).toEqual({ review: { model: 'gpt-5.6-terra' } })
    expect(
      RuncastleConfig.parse({ model: 'my-codex-proxy', models: [{ id: 'my-codex-proxy', runtime: 'codex' }] }).steps,
    ).toEqual({ review: { model: 'gpt-5.6-terra' } })
  })

  it('leaves a fresh install and an already upgraded config alone', () => {
    expect(upgradeModelConfig({})).toEqual({})
    const upgraded = { model: 'm', steps: { chat: { effort: 'high' } } }
    expect(upgradeModelConfig(upgraded)).toEqual(upgraded)
    expect(upgradeModelConfig(upgradeModelConfig({ model: 'm', stepModels: { chat: 'c' } }))).toEqual(
      upgradeModelConfig({ model: 'm', stepModels: { chat: 'c' } }),
    )
  })
})

describe('model names', () => {
  it('reads an id as its adapter names it, a 1M one with a dot in Settings', () => {
    expect(rosterLabel('claude-opus-5-5', 'claude-code')).toBe('Opus 5.5')
    expect(rosterLabel('claude-opus-5-5[1m]', 'claude-code')).toBe('Opus 5.5 (1M)')
    expect(modelName('claude-opus-5-5[1m]', 'claude-code')).toBe('Opus 5.5 · 1M')
    expect(modelName('claude-haiku-4-5-20251001', 'claude-code')).toBe('Haiku 4.5')
    expect(modelName('gpt-5.6-sol', 'codex')).toBe('5.6 Sol')
    expect(modelName('my-proxy/x', 'codex')).toBe('my-proxy/x')
  })
})

describe('RuncastleConfig — curated list', () => {
  it('ships a curated model list', () => {
    expect(CURATED_MODELS.length).toBeGreaterThan(0)
    expect(CURATED_MODELS.map((m) => m.id)).toContain('claude-opus-5')
  })

  it('offers a 1M-context variant for every model that has one', () => {
    const ids = CURATED_MODELS.map((m) => m.id)
    for (const id of ['claude-opus-5', 'claude-sonnet-5', 'claude-fable-5']) {
      expect(ids).toContain(`${id}[1m]`)
    }
    // Haiku 4.5 has no 1M tier — a `[1m]` entry would fail the launch.
    expect(ids).not.toContain('claude-haiku-4-5[1m]')
  })
})

describe('model vocabulary — runtime-aware entries', () => {
  it('curates entries from both runtimes, each declaring its own', () => {
    const byId = new Map(CURATED_MODELS.map((m) => [m.id, m.runtime]))
    expect(byId.get('claude-opus-5')).toBe('claude-code')
    expect(byId.get('claude-opus-5[1m]')).toBe('claude-code')
    expect(byId.get('gpt-5.6-sol')).toBe('codex')
    expect(byId.get('gpt-5.6-terra')).toBe('codex')
    expect(byId.get('gpt-5.6-luna')).toBe('codex')
  })

  it('exports flagship, smoke and review defaults per runtime', () => {
    expect(RUNTIME_DEFAULT_MODELS['claude-code']).toEqual({
      flagship: 'claude-opus-5',
      smoke: 'claude-haiku-4-5',
      review: 'claude-sonnet-5-5',
    })
    expect(RUNTIME_DEFAULT_MODELS.codex).toEqual({
      flagship: 'gpt-5.6-sol',
      smoke: 'gpt-5.6-luna',
      review: 'gpt-5.6-terra',
    })
  })

  it('every default model is a curated entry of its own runtime', () => {
    for (const [runtime, pair] of Object.entries(RUNTIME_DEFAULT_MODELS)) {
      for (const id of [pair.flagship, pair.smoke, pair.review]) {
        expect(CURATED_MODELS.find((m) => m.id === id)?.runtime).toBe(runtime)
      }
    }
  })

  it('merges curated, discovered, then operator entries by id', () => {
    const roster = modelRoster({
      discovered: [
        { id: 'gpt-next', runtime: 'codex' },
        { id: 'claude-opus-5', runtime: 'claude-code' },
        { id: 'operator-wins', runtime: 'claude-code' },
      ],
      models: [
        { id: 'gpt-5.6-sol', runtime: 'codex', note: 'mechanical refactors' },
        { id: 'my-proxy/gpt', runtime: 'codex' },
        { id: 'operator-wins', runtime: 'codex', note: 'chosen by the operator' },
      ],
    })
    // the custom entry replaces the curated one in place, not appended twice
    expect(roster.filter((m) => m.id === 'gpt-5.6-sol')).toEqual([
      { id: 'gpt-5.6-sol', runtime: 'codex', note: 'mechanical refactors' },
    ])
    expect(roster.at(-1)).toEqual({ id: 'my-proxy/gpt', runtime: 'codex' })
    expect(roster.map((m) => m.id)).toContain('claude-opus-5')
    expect(roster.filter((m) => m.id === 'claude-opus-5')).toHaveLength(1)
    expect(roster.find((m) => m.id === 'gpt-next')).toEqual({ id: 'gpt-next', runtime: 'codex' })
    expect(roster.find((m) => m.id === 'operator-wins')).toEqual({
      id: 'operator-wins', runtime: 'codex', note: 'chosen by the operator',
    })
  })

  it('mergeModelEntries upserts by id, preserving order', () => {
    const merged = mergeModelEntries(
      [
        { id: 'a', runtime: 'claude-code' },
        { id: 'b', runtime: 'codex' },
      ],
      [
        { id: 'b', runtime: 'codex', note: 'refactors' },
        { id: 'c', runtime: 'claude-code' },
      ],
    )
    expect(merged).toEqual([
      { id: 'a', runtime: 'claude-code' },
      { id: 'b', runtime: 'codex', note: 'refactors' },
      { id: 'c', runtime: 'claude-code' },
    ])
  })

  it('resolves an unknown/bare id to the historical claude-code runtime', () => {
    expect(modelEntryFor('some-unlisted-model', { discovered: [], models: [] })).toEqual({
      id: 'some-unlisted-model',
      runtime: 'claude-code',
    })
  })

  it('resolves a custom roster entry to its declared runtime', () => {
    const config = { discovered: [], models: [{ id: 'my-proxy/gpt', runtime: 'codex' as const, note: 'cheap' }] }
    expect(modelEntryFor('my-proxy/gpt', config)).toEqual({
      id: 'my-proxy/gpt',
      runtime: 'codex',
      note: 'cheap',
    })
  })

  it('round-trips a custom Codex entry with a note through the config schema', () => {
    const cfg = RuncastleConfig.parse({
      models: [{ id: 'gpt-5.6-terra', runtime: 'codex', note: 'gpt-5.6-terra — mechanical work' }],
    })
    expect(cfg.models).toEqual([
      { id: 'gpt-5.6-terra', runtime: 'codex', note: 'gpt-5.6-terra — mechanical work' },
    ])
    // and back out again through a save/load-shaped JSON hop
    expect(RuncastleConfig.parse(JSON.parse(JSON.stringify(cfg))).models).toEqual(cfg.models)
  })

  it('defaults the roster to empty and rejects an undeclared runtime', () => {
    expect(RuncastleConfig.parse({}).models).toEqual([])
    expect(RuncastleConfig.safeParse({ models: [{ id: 'x' }] }).success).toBe(false)
    expect(RuncastleConfig.safeParse({ models: [{ id: 'x', runtime: 'gemini' }] }).success).toBe(
      false,
    )
    expect(RuncastleConfig.safeParse({ models: [{ id: '', runtime: 'codex' }] }).success).toBe(false)
  })
})

describe('RuncastleConfig — retired burn keys + setup knobs', () => {
  it('still loads an old config file carrying the retired burn, sandbox and workers-at-once keys, and ignores them', () => {
    const parsed = RuncastleConfig.parse({
      burnMaxIterations: 5,
      burnAttempts: 2,
      burnConflictAttempts: 1,
      burnWorkspace: 'mounted',
      sandbox: 'noSandbox',
      sandboxImage: 'sandcastle:x',
      burnCpus: 2,
      burnGuard: false,
      burnCache: 'off',
      burnConcurrency: 2,
    })
    for (const key of ['burnMaxIterations', 'burnAttempts', 'burnConflictAttempts', 'burnWorkspace', 'sandbox', 'sandboxImage', 'burnCpus', 'burnGuard', 'burnCache', 'burnConcurrency']) {
      expect(key in parsed).toBe(false)
    }
  })

  it('setupCommand is optional free text, absent by default', () => {
    expect(RuncastleConfig.parse({}).setupCommand).toBeUndefined()
    expect(RuncastleConfig.parse({ setupCommand: 'make deps' }).setupCommand).toBe('make deps')
  })
})

describe('resolveModelRun — project row, project Default, global row, global Default', () => {
  const config = {
    model: 'global-default',
    effort: 'medium' as const,
    fast: false,
    steps: { worker: { model: 'global-worker', effort: 'low' as const }, review: { fast: true } },
    discovered: [],
  }

  it('falls to the global Default when nothing else is set', () => {
    expect(resolveModelRun('chat', config)).toEqual({ id: 'global-default', runtime: 'claude-code', effort: 'medium', fast: false })
  })

  it('takes the global row over the global Default', () => {
    expect(resolveModelRun('worker', config)).toMatchObject({ id: 'global-worker', effort: 'low', fast: false })
  })

  it('takes the project’s Default over the global row', () => {
    const project = { modelRows: { default: { model: 'project-default' } } }
    expect(resolveModelRun('worker', config, project)).toMatchObject({ id: 'project-default', effort: 'low' })
  })

  it('takes the project’s own row over its Default', () => {
    const project = { modelRows: { default: { model: 'project-default', effort: 'high' as const }, worker: { model: 'project-worker' } } }
    expect(resolveModelRun('worker', config, project)).toMatchObject({ id: 'project-worker', effort: 'high' })
    expect(resolveModelRun('chat', config, project)).toMatchObject({ id: 'project-default', effort: 'high' })
  })

  it('resolves each cell on its own', () => {
    // Model from the project's Default, effort from the global row, fast from the global row.
    const project = { modelRows: { default: { model: 'p' } } }
    expect(resolveModelRun('review', config, project)).toEqual({ id: 'p', runtime: 'claude-code', effort: 'medium', fast: true })
    // Fast set only on the project row; model and effort still follow.
    const fastOnly = { modelRows: { chat: { fast: true } } }
    expect(resolveModelRun('chat', config, fastOnly)).toEqual({ id: 'global-default', runtime: 'claude-code', effort: 'medium', fast: true })
  })

  it('a pick (the epic’s for a feature, the lead’s for a worker) wins over every row', () => {
    const project = { modelRows: { chat: { model: 'project-chat', effort: 'high' as const } } }
    expect(resolveModelRun('chat', config, project, { pick: { model: 'picked', effort: 'max' } })).toMatchObject({ id: 'picked', effort: 'max' })
    expect(resolveModelRun('chat', config, project, { pick: { model: 'picked' } })).toMatchObject({ id: 'picked', effort: 'high' })
    expect(resolveModelRun('chat', config, project, { pick: { model: null, effort: null } })).toMatchObject({ id: 'project-chat' })
  })

  it('drops an effort the landed model does not offer, so the model starts on its own', () => {
    const effortsOf = (m: { id: string }) => (m.id === 'claude-haiku-4-5' ? [] : m.id === 'claude-sonnet-5' ? ['low', 'medium', 'high'] : undefined)
    const xhigh = { ...config, effort: 'xhigh' as const, steps: { prepare: { model: 'claude-haiku-4-5' }, review: { model: 'claude-sonnet-5' } } }
    expect(resolveModelRun('prepare', xhigh, null, { effortsOf })).not.toHaveProperty('effort')
    expect(resolveModelRun('review', xhigh, null, { effortsOf })).not.toHaveProperty('effort')
    // Unknown levels are kept: the runtime ignores a level the session does not offer.
    expect(resolveModelRun('chat', xhigh, null, { effortsOf })).toMatchObject({ effort: 'xhigh' })
    expect(resolveModelRun('review', { ...xhigh, effort: 'high' as const }, null, { effortsOf })).toMatchObject({ effort: 'high' })
  })

  it('leaves effort and fast unset when no row sets them', () => {
    expect(resolveModelRun('chat', { model: 'm', steps: {}, discovered: [] })).toEqual({ id: 'm', runtime: 'claude-code' })
  })

  it('carries the runtime of the model that won', () => {
    const roster = { ...config, models: [{ id: 'my-proxy/gpt', runtime: 'codex' as const }], discovered: [{ id: 'gpt-next', runtime: 'codex' as const }] }
    expect(resolveModelRun('chat', roster, { modelRows: { chat: { model: 'my-proxy/gpt' } } })).toMatchObject({ runtime: 'codex' })
    expect(resolveModelRun('chat', { ...roster, model: 'gpt-next' })).toMatchObject({ id: 'gpt-next', runtime: 'codex' })
    expect(resolveModelRun('chat', { ...roster, model: 'mystery' })).toMatchObject({ runtime: 'claude-code' })
  })
})

describe('offeredModels — the global notes with a project’s changes', () => {
  const config = {
    discovered: [],
    models: [
      { id: 'claude-sonnet-5', runtime: 'claude-code' as const, note: 'Most work' },
      { id: 'claude-haiku-4-5', runtime: 'claude-code' as const, note: 'Mechanical work' },
      { id: 'claude-opus-5', runtime: 'claude-code' as const, note: '  ' },
    ],
  }

  it('offers every model with a note, in roster order', () => {
    expect(offeredModels(config).map((m) => [m.id, m.note])).toEqual([
      ['claude-sonnet-5', 'Most work'],
      ['claude-haiku-4-5', 'Mechanical work'],
    ])
  })

  it('applies a reworded note, a hidden model and a project-only model', () => {
    const notes = {
      'claude-sonnet-5': { note: 'Anything but the parser' },
      'claude-haiku-4-5': { hidden: true },
      'gpt-5.6-sol': { note: 'Docs and copy' },
      'claude-fable-5': { note: '' },
    }
    expect(offeredModels(config, notes)).toEqual([
      { id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Anything but the parser' },
      { id: 'gpt-5.6-sol', runtime: 'codex', note: 'Docs and copy' },
    ])
  })
})

/**
 * The derivation the doctor's conditional severity rests on: a runtime is only
 * something the operator can be in trouble over once one of their configured
 * models actually runs on it.
 */
describe('configuredRuntimes', () => {
  it('is claude-code alone on a stock config', () => {
    expect(configuredRuntimes({ ...RuncastleConfig.parse({}), discovered: [] })).toEqual(['claude-code'])
  })

  it('picks up a runtime a row brought in', () => {
    const config = RuncastleConfig.parse({ steps: { worker: { model: 'gpt-5.6-sol' } } })
    expect(configuredRuntimes({ ...config, discovered: [] })).toEqual(['claude-code', 'codex'])
  })

  it('is codex alone for a codex-only operator', () => {
    const config = RuncastleConfig.parse({
      model: 'gpt-5.6-sol',
      steps: { prepare: { model: 'gpt-5.6-luna' } },
    })
    expect(configuredRuntimes({ ...config, discovered: [] })).toEqual(['codex'])
  })

  it('honours the operator roster for a custom id, and extra ids the caller holds', () => {
    const config = RuncastleConfig.parse({ models: [{ id: 'my-proxy/gpt', runtime: 'codex' }] })
    expect(configuredRuntimes({ ...config, discovered: [] }, ['my-proxy/gpt'])).toEqual(['claude-code', 'codex'])
    // A project override / ticket assignment nothing knows is claude-code, the
    // historical default — never inferred from the id string.
    expect(configuredRuntimes({ ...config, discovered: [] }, ['mystery-model'])).toEqual(['claude-code'])
  })

  it('ignores blank extra ids — an unset override selects no runtime', () => {
    const config = RuncastleConfig.parse({ model: 'gpt-5.6-sol', steps: {} })
    expect(configuredRuntimes({ ...config, discovered: [] }, [null, undefined, ''])).toEqual(['codex'])
  })
})
