import { EMPTY_DISCOVERY_SNAPSHOT } from '@runcastle/core'
import { describe, expect, it } from 'vitest'
import type { ModelTableView } from '../src/lib/api'
import {
  addedByHand,
  globalTableRows,
  offeredProject,
  projectTableRows,
  rowWrite,
  runtimeTroubles,
  sourceLines,
  tableModels,
  withRowChange,
} from '../src/lib/model-table'

/**
 * The model table's data (a-models-page-you-can-scan): `settings.modelTable`
 * turned into the rows, models and lines the components take. Pure.
 */

const model = (id: string, over: Partial<ModelTableView['models'][number]> = {}): ModelTableView['models'][number] => ({
  id,
  label: id,
  runtime: id.startsWith('gpt') ? 'codex' : 'claude-code',
  efforts: ['low', 'medium', 'high'],
  fast: false,
  isNew: false,
  custom: false,
  ...over,
})

const VIEW: ModelTableView = {
  global: {
    default: { model: 'opus', effort: 'high' },
    project: { model: 'opus', effort: 'xhigh', fast: true },
    chat: {},
    worker: { model: 'sonnet' },
    review: { model: 'gpt-5.6-sol' },
    prepare: {},
  },
  project: null,
  models: [
    model('opus', { label: 'Opus 5.5' }),
    model('sonnet', { label: 'Sonnet 5.5', note: 'Most work' }),
    model('haiku', { label: 'Haiku 5.5', note: 'Mechanical work' }),
    model('gpt-5.6-sol', { label: '5.6 Sol', isNew: true }),
    model('gpt-5.5-sol', { label: '5.5 Sol', retires: { at: '2026-12-15', replacement: 'gpt-5.6-sol' } }),
    model('my-proxy', { custom: true }),
  ],
  discovery: EMPTY_DISCOVERY_SNAPSHOT,
}

describe('the global table', () => {
  it('puts Default first, then each kind of work following it until set', () => {
    const rows = globalTableRows(VIEW)
    expect(rows.map((r) => r.label)).toEqual(['Default', 'Planning', 'Running a feature', 'Building parts', 'Reviewing', 'Test drives'])
    expect(rows[0]).toMatchObject({ own: { model: 'opus', effort: 'high', fast: null } })
    expect(rows[0]?.follows).toBeUndefined()
    expect(rows[2]).toMatchObject({ own: { model: null, effort: null, fast: null }, follows: { from: 'Default', model: 'opus', effort: 'high', fast: false } })
    expect(rows[1]?.own).toEqual({ model: 'opus', effort: 'xhigh', fast: true })
  })
})

describe('a project’s table', () => {
  it('follows the global rows until the project sets its own Default, which then wins over them', () => {
    const follows = projectTableRows({ ...VIEW, project: { rows: {}, notes: {} } })
    expect(follows[0]?.follows).toEqual({ from: 'Global', model: 'opus', effort: 'high', fast: false })
    // Building parts follows its global row.
    expect(follows[3]?.follows).toEqual({ from: 'Global', effortFrom: 'Global', model: 'sonnet', effort: 'high', fast: false })

    const own = projectTableRows({ ...VIEW, project: { rows: { default: { model: 'haiku' }, review: { model: 'opus' } }, notes: {} } })
    // The project's Default beats the global Building parts row; each cell on its own.
    // The effort is still the global one, and says so.
    expect(own[3]?.follows).toEqual({ from: 'Project default', effortFrom: 'Global', model: 'haiku', effort: 'high', fast: false })
    expect(own[4]?.own).toEqual({ model: 'opus', effort: null, fast: null })
  })

  it('names each followed cell’s own source: a project Default effort under a global model', () => {
    const rows = projectTableRows({ ...VIEW, project: { rows: { default: { effort: 'low' } }, notes: {} } })
    expect(rows[3]?.follows).toMatchObject({ from: 'Global', effortFrom: 'Project default', model: 'sonnet', effort: 'low' })
  })

  it('lists the global notes it follows, the ones it hides or rewords, then its own', () => {
    const view = { ...VIEW, project: { rows: {}, notes: { haiku: { hidden: true }, sonnet: { note: 'Not the parser' }, opus: { note: 'Only here' } } } }
    expect(offeredProject(view)).toEqual([
      { id: 'sonnet', note: 'Not the parser', inherited: 'Most work', hidden: false },
      { id: 'haiku', note: '', inherited: 'Mechanical work', hidden: true },
      { id: 'opus', note: 'Only here' },
    ])
  })
})

describe('the models', () => {
  it('carry a quiet hint: New, or when one retires and what replaces it', () => {
    const models = tableModels(VIEW)
    expect(models.find((m) => m.id === 'gpt-5.6-sol')?.hint).toBe('New')
    expect(models.find((m) => m.id === 'gpt-5.5-sol')?.hint).toBe('Retires 15 Dec → 5.6 Sol')
    expect(models.find((m) => m.id === 'sonnet')).toMatchObject({ note: 'Most work' })
    expect(addedByHand(VIEW)).toEqual([{ id: 'my-proxy', label: 'my-proxy' }])
  })
})

describe('runtime trouble', () => {
  const failing: ModelTableView = {
    ...VIEW,
    discovery: {
      sources: {
        ...EMPTY_DISCOVERY_SNAPSHOT.sources,
        codex: { status: 'failed', error: 'log in to Codex', lastSuccessAt: 0, models: [], newIds: [], knownIds: [] },
      },
    },
  }

  it('is orange under the table only for the rows that run on the runtime', () => {
    expect(runtimeTroubles(failing, globalTableRows(failing))).toEqual([{ runtime: 'codex', rows: ['Reviewing'], error: 'log in to Codex' }])
    const unused = { ...failing, global: { ...failing.global, review: {} } }
    expect(runtimeTroubles(unused, globalTableRows(unused))).toEqual([])
  })

  it('is a quiet item in the sources line either way', () => {
    expect(sourceLines(failing, 3 * 86_400_000)).toEqual([
      { runtime: 'claude-code', text: 'Claude Code: not listed yet' },
      { runtime: 'codex', text: 'Codex: can’t list models, log in to Codex · last listed 3d ago', trouble: true },
    ])
  })
})

describe('row writes', () => {
  it('send the level a picker offered, and show at once', () => {
    expect(rowWrite({ effort: 'xhigh' })).toEqual({ effort: 'xhigh' })
    expect(rowWrite({ effort: null, model: null })).toEqual({ effort: null, model: null })
    expect(rowWrite('reset')).toBe('reset')
    expect(withRowChange(VIEW, 'worker', { effort: 'low' }).global.worker).toEqual({ model: 'sonnet', effort: 'low' })
    expect(withRowChange(VIEW, 'worker', { model: null }).global.worker).toEqual({})
    // The global Default keeps its model through a reset.
    expect(withRowChange(VIEW, 'default', 'reset').global.default).toEqual({ model: 'opus' })
  })
})
