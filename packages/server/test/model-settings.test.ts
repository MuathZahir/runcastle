import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { InvalidInputError } from '../src/errors'
import { listByProject } from '../src/services/events'
import {
  addModel,
  annotatedModels,
  modelRunFor,
  modelTable,
  removeModel,
  requireAnnotatedModels,
  setModelNote,
  setModelRow,
} from '../src/services/model-settings'
import { getProjectById } from '../src/services/repo'
import { getSettings, updateSettings } from '../src/services/settings'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedProject } from './helpers/fixtures'

/**
 * The model table's writes (a-models-page-you-can-scan): rows, notes and models
 * added by hand, globally and per project, each emitting `settings.updated`;
 * the one-time upgrade from step models; and the noted models agents get.
 */

function field(view: { fields: { key: string }[] }, key: string) {
  const f = view.fields.find((x) => x.key === key)
  if (!f) throw new Error(`no field ${key} in view`)
  return f as { key: string; value: unknown; source: string; scope: string }
}

describe('the model table (a-models-page-you-can-scan)', () => {
  let ctx: AppCtx
  let configFile: string
  const previousDataDir = process.env.RUNCASTLE_DATA_DIR
  let dataDir: string

  beforeEach(async () => {
    ctx = await makeTestCtx()
    dataDir = mkdtempSync(join(tmpdir(), 'runcastle-models-'))
    process.env.RUNCASTLE_DATA_DIR = dataDir
    configFile = join(dataDir, 'config.json')
  })

  afterEach(() => {
    if (previousDataDir === undefined) delete process.env.RUNCASTLE_DATA_DIR
    else process.env.RUNCASTLE_DATA_DIR = previousDataDir
    rmSync(dataDir, { recursive: true, force: true })
  })

  const io = (env: Record<string, string | undefined> = {}) => ({ env, configFile })
  const file = () => JSON.parse(readFileSync(configFile, 'utf8'))
  const events = (projectId = 'global') => listByProject(ctx, projectId, 0).filter((e) => e.type === 'settings.updated')

  describe('the upgrade from step models', () => {
    it('copies the feature chat’s model to Building parts and persists the table on the next write', () => {
      writeFileSync(
        configFile,
        JSON.stringify({ model: 'claude-opus-4-8', smokeModel: 'claude-legacy', stepModels: { chat: 'claude-sonnet-5', implement: 'gpt-5.6-sol', smoke: 'claude-haiku-4-5' } }),
      )
      setModelRow(ctx, { row: 'prepare', change: { effort: 'low' } }, io())
      const raw = file()
      expect(raw.stepModels).toBeUndefined()
      expect(raw.smokeModel).toBeUndefined()
      expect(raw.steps).toEqual({
        chat: { model: 'claude-sonnet-5' },
        worker: { model: 'claude-sonnet-5' },
        review: { model: 'claude-sonnet-5-5' },
        prepare: { effort: 'low' },
      })
    })

    it('shows a legacy ideation model as Running a feature, and Building parts with it', () => {
      writeFileSync(configFile, JSON.stringify({ stepModels: { ideation: 'claude-fable-5[1m]', qa: 'q' } }))
      setModelRow(ctx, { row: 'review', change: { effort: 'high' } }, io())
      expect(file().steps).toMatchObject({ chat: { model: 'claude-fable-5[1m]' }, worker: { model: 'claude-fable-5[1m]' } })
    })

    it('a fresh install is never upgraded: a first write marks the file as the table’s', () => {
      setModelRow(ctx, { row: 'default', change: { effort: 'high' } }, io())
      expect(file()).toEqual({ effort: 'high', steps: {} })
      setModelRow(ctx, { row: 'default', change: { fast: true } }, io())
      expect(file()).toEqual({ effort: 'high', fast: true, steps: {} })
    })
  })

  describe('global rows', () => {
    it('writes a kind of work’s cells one at a time, write-through, with an event', () => {
      setModelRow(ctx, { row: 'worker', change: { model: 'claude-sonnet-5' } }, io())
      setModelRow(ctx, { row: 'worker', change: { effort: 'xhigh' } }, io())
      expect(file().steps.worker).toEqual({ model: 'claude-sonnet-5', effort: 'xhigh' })
      expect(ctx.config.steps.worker).toEqual({ model: 'claude-sonnet-5', effort: 'xhigh' })
      // A cleared cell follows again; the others stay.
      setModelRow(ctx, { row: 'worker', change: { model: null } }, io())
      expect(ctx.config.steps.worker).toEqual({ effort: 'xhigh' })
      setModelRow(ctx, { row: 'worker', change: 'reset' }, io())
      expect(ctx.config.steps.worker).toBeUndefined()
      expect(file().steps).toEqual({})
      expect(events().map((e) => e.message)).toContain('Building parts: model set to claude-sonnet-5')
    })

    it('the Default row always keeps a model; resetting it clears effort and fast mode', () => {
      setModelRow(ctx, { row: 'default', change: { model: 'claude-sonnet-5', effort: 'high', fast: true } }, io())
      expect(ctx.config).toMatchObject({ model: 'claude-sonnet-5', effort: 'high', fast: true })
      expect(() => setModelRow(ctx, { row: 'default', change: { model: null } }, io())).toThrow(InvalidInputError)
      setModelRow(ctx, { row: 'default', change: 'reset' }, io())
      expect(ctx.config.model).toBe('claude-sonnet-5')
      expect(ctx.config.effort).toBeUndefined()
      expect(ctx.config.fast).toBeUndefined()
      expect(file()).toEqual({ model: 'claude-sonnet-5', steps: {} })
    })

    it('refuses a model the machine does not offer, and a Default model the environment pins', () => {
      expect(() => setModelRow(ctx, { row: 'chat', change: { model: 'no-such-model' } }, io())).toThrow(/not one this machine offers/)
      expect(() => setModelRow(ctx, { row: 'default', change: { model: 'claude-sonnet-5' } }, io({ RUNCASTLE_MODEL: 'x' }))).toThrow(/RUNCASTLE_MODEL/)
    })

    it('goes through the router', async () => {
      const caller = createCallerFactory(appRouter)(ctx)
      await expect(caller.settings.setModelRow({ row: 'review', change: { effort: 'ludicrous' as 'high' } })).rejects.toThrow()
      const table = await caller.settings.modelTable()
      expect(table.global.default.model).toBe('claude-opus-5')
      expect(table.project).toBeNull()
    })
  })

  describe('a project’s rows', () => {
    it('stores the same table as its own, which the resolver reads first', () => {
      const project = seedProject(ctx)
      setModelRow(ctx, { projectId: project.id, row: 'default', change: { model: 'claude-sonnet-5', effort: 'medium' } }, io())
      setModelRow(ctx, { projectId: project.id, row: 'review', change: { model: 'claude-opus-5[1m]' } }, io())
      const stored = getProjectById(ctx, project.id)!
      expect(stored.modelRows).toEqual({ default: { model: 'claude-sonnet-5', effort: 'medium' }, review: { model: 'claude-opus-5[1m]' } })
      expect(modelRunFor(ctx, 'worker', stored)).toMatchObject({ id: 'claude-sonnet-5', effort: 'medium' })
      expect(modelRunFor(ctx, 'review', stored)).toMatchObject({ id: 'claude-opus-5[1m]', effort: 'medium' })
      // The global file is untouched.
      expect(() => readFileSync(configFile, 'utf8')).toThrow()
      expect(events(project.id)).toHaveLength(2)
      setModelRow(ctx, { projectId: project.id, row: 'review', change: 'reset' }, io())
      setModelRow(ctx, { projectId: project.id, row: 'default', change: 'reset' }, io())
      expect(getProjectById(ctx, project.id)!.modelRows).toBeUndefined()
    })

    it('a project’s single model from before becomes its Default row', async () => {
      const project = seedProject(ctx)
      expect(getProjectById(ctx, project.id)!.modelRows).toBeUndefined()
      const table = modelTable(ctx, project.id, io())
      expect(table.project).toEqual({ rows: {}, notes: {} })
    })
  })

  describe('notes', () => {
    it('a note offers a model to agents; emptying it takes it back', () => {
      setModelNote(ctx, { id: 'claude-sonnet-5', note: 'Most work' }, io())
      expect(annotatedModels(ctx, null)).toEqual([{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }])
      expect(file().models).toEqual([{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }])
      setModelNote(ctx, { id: 'claude-sonnet-5', note: '' }, io())
      expect(annotatedModels(ctx, null)).toEqual([])
      // A curated model kept only for its note leaves the roster with it.
      expect(file().models).toEqual([])
    })

    it('applies a project’s changes to the noted models agents get', () => {
      setModelNote(ctx, { id: 'claude-sonnet-5', note: 'Most work' }, io())
      setModelNote(ctx, { id: 'claude-haiku-4-5', note: 'Mechanical work' }, io())
      const project = seedProject(ctx)
      setModelNote(ctx, { projectId: project.id, id: 'claude-sonnet-5', note: 'Anything but the parser' }, io())
      setModelNote(ctx, { projectId: project.id, id: 'claude-haiku-4-5', note: null, hidden: true }, io())
      setModelNote(ctx, { projectId: project.id, id: 'claude-fable-5', note: 'Docs and copy' }, io())
      const stored = getProjectById(ctx, project.id)!
      expect(annotatedModels(ctx, stored)).toEqual([
        { id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Anything but the parser' },
        { id: 'claude-fable-5', runtime: 'claude-code', note: 'Docs and copy' },
      ])
      // An agent in the project may pick only those.
      expect(() => requireAnnotatedModels(ctx, stored, ['claude-haiku-4-5'])).toThrow(InvalidInputError)
      expect(() => requireAnnotatedModels(ctx, stored, ['claude-fable-5'])).not.toThrow()
      // The global notes stay as they were.
      expect(annotatedModels(ctx, null).map((m) => m.id)).toEqual(['claude-sonnet-5', 'claude-haiku-4-5'])
      // Reset goes back to the global note.
      setModelNote(ctx, { projectId: project.id, id: 'claude-sonnet-5', note: null }, io())
      expect(annotatedModels(ctx, getProjectById(ctx, project.id)!)[0]).toMatchObject({ note: 'Most work' })
    })
  })

  describe('models added by hand', () => {
    it('adds one by id and removes it again', () => {
      addModel(ctx, { id: 'my-proxy/gpt', runtime: 'codex' }, io())
      expect(modelTable(ctx, undefined, io()).models.find((m) => m.id === 'my-proxy/gpt')).toMatchObject({ custom: true, runtime: 'codex' })
      expect(() => addModel(ctx, { id: 'claude-opus-5', runtime: 'claude-code' }, io())).toThrow(/already offered/)
      removeModel(ctx, { id: 'my-proxy/gpt' }, io())
      expect(ctx.config.models).toEqual([])
    })

    it('refuses to remove one a row runs on, naming the row', () => {
      addModel(ctx, { id: 'my-proxy/gpt', runtime: 'codex' }, io())
      setModelRow(ctx, { row: 'worker', change: { model: 'my-proxy/gpt' } }, io())
      const project = seedProject(ctx)
      setModelRow(ctx, { projectId: project.id, row: 'review', change: { model: 'my-proxy/gpt' } }, io())
      expect(() => removeModel(ctx, { id: 'my-proxy/gpt' }, io())).toThrow(`Building parts and Reviewing in ${project.name} run on my-proxy/gpt`)
      expect(() => removeModel(ctx, { id: 'claude-opus-5' }, io())).toThrow(/not added by hand/)
    })
  })

  describe('what the table shows', () => {
    it('names models readably, with the efforts and fast mode they offer', () => {
      const models = modelTable(ctx, undefined, io()).models
      expect(models.find((m) => m.id === 'claude-opus-5[1m]')?.label).toBe('Opus 5 · 1M')
      expect(models.find((m) => m.id === 'gpt-5.6-sol')).toMatchObject({ label: '5.6 Sol', runtime: 'codex' })
      // Before any chat ran a model: its runtime's levels, and fast mode only from the built-in list.
      expect(models.find((m) => m.id === 'claude-sonnet-5')).toMatchObject({ efforts: ['low', 'medium', 'high', 'max'], fast: false })
    })

    it('keeps a dated snapshot apart from its plain id, which would read alike', () => {
      addModel(ctx, { id: 'claude-haiku-4-5-20251001', runtime: 'claude-code' }, io())
      const models = modelTable(ctx, undefined, io()).models
      expect(models.find((m) => m.id === 'claude-haiku-4-5')?.label).toBe('Haiku 4.5')
      expect(models.find((m) => m.id === 'claude-haiku-4-5-20251001')?.label).toBe('Haiku 4.5 · 2025-10-01')
    })
  })

  /**
   * The `models` roster is where the settings UI persists a free-text model id
   * together with the runtime the operator declared for it and its optional
   * use-case note — the one place a custom id's runtime is stated rather than
   * guessed. Global-only, like the step overrides.
   */
  describe('models roster', () => {
    const entry = { id: 'gpt-5.6-terra', runtime: 'codex', note: 'mechanical refactors' }

    it('reports an empty roster until one is written', () => {
      expect(field(getSettings(ctx, undefined, io()), 'models').value).toEqual([])
      expect(field(getSettings(ctx, undefined, io()), 'models').source).toBe('default')
    })

    it('round-trips a custom Codex entry with its note through the config file', () => {
      updateSettings(ctx, { key: 'models', value: [entry] }, io())

      expect(JSON.parse(readFileSync(configFile, 'utf8')).models).toEqual([entry])
      expect(field(getSettings(ctx, undefined, io()), 'models').value).toEqual([entry])
      expect(field(getSettings(ctx, undefined, io()), 'models').source).toBe('file')
      // write-through: the next launch reads ctx.config, not the file
      expect(ctx.config.models).toEqual([entry])
    })

    it('rejects an entry with no declared runtime, or an unknown one', () => {
      expect(() =>
        updateSettings(ctx, { key: 'models', value: [{ id: 'gpt-5.6-terra' }] }, io()),
      ).toThrow(InvalidInputError)
      expect(() =>
        updateSettings(
          ctx,
          { key: 'models', value: [{ id: 'gpt-5.6-terra', runtime: 'gemini' }] },
          io(),
        ),
      ).toThrow(InvalidInputError)
    })

    it('describes the written roster in its event rather than [object Object]', () => {
      updateSettings(ctx, { key: 'models', value: [entry] }, io())
      const message = listByProject(ctx, 'global', 0).find(
        (e) => e.type === 'settings.updated',
      )?.message
      expect(message).toContain('gpt-5.6-terra')
      expect(message).not.toContain('[object Object]')
    })
  })
})
