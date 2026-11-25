import { EMPTY_DISCOVERY_SNAPSHOT } from '@runcastle/core'
import type { ModelTableView } from '../src/lib/api'

/**
 * A stand-in for the model table's side of the settings router
 * (`settings.modelTable` and its writes), for the settings tests that mock the
 * tRPC client. Each file mocks `../src/trpc` itself and spreads these in, so
 * the table's calls land in one place a test can read back.
 */

const model = (id: string, over: Partial<ModelTableView['models'][number]> = {}): ModelTableView['models'][number] => ({
  id,
  label: id,
  runtime: id.startsWith('gpt') || id.includes('proxy') ? 'codex' : 'claude-code',
  efforts: ['low', 'medium', 'high', 'max'],
  fast: false,
  isNew: false,
  custom: false,
  ...over,
})

/** A machine with an upgraded config: Opus by default, Sonnet building parts, one model offered, one added by hand. */
export function sampleModelTable(project = false): ModelTableView {
  return {
    global: {
      default: { model: 'claude-opus-5-5', effort: 'high' },
      project: {},
      chat: {},
      worker: { model: 'claude-sonnet-5-5' },
      review: {},
      prepare: {},
    },
    project: project ? { rows: {}, notes: {} } : null,
    models: [
      model('claude-opus-5-5', { label: 'Opus 5.5', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], fast: true }),
      model('claude-sonnet-5-5', { label: 'Sonnet 5.5', note: 'Most work' }),
      model('claude-haiku-4-5', { label: 'Haiku 4.5', efforts: [] }),
      model('gpt-5.6-sol', { label: '5.6 Sol', efforts: ['low', 'medium', 'high', 'xhigh'] }),
      model('my-proxy', { custom: true }),
    ],
    discovery: EMPTY_DISCOVERY_SNAPSHOT,
  }
}

export const modelServer = {
  global: sampleModelTable(),
  project: sampleModelTable(true),
  /** Every write the table sent, in order: the procedure and its input. */
  writes: [] as { proc: string; input: Record<string, unknown> }[],
  /** Set to make the next write come back refused, with this message. */
  reject: null as string | null,
  refreshes: 0,
  invalidations: 0,
}

export function resetModelServer(): void {
  modelServer.global = sampleModelTable()
  modelServer.project = sampleModelTable(true)
  modelServer.writes = []
  modelServer.reject = null
  modelServer.refreshes = 0
  modelServer.invalidations = 0
}

type Opts = { onSuccess?: () => void; onError?: (e: { message: string }) => void }

const mutation = (proc: string) => ({
  useMutation: (hookOpts?: Opts) => ({
    isPending: false,
    mutate: (input: Record<string, unknown>, callOpts?: Opts) => {
      modelServer.writes.push({ proc, input })
      const opts = { ...hookOpts, ...callOpts }
      if (modelServer.reject) opts.onError?.({ message: modelServer.reject })
      else opts.onSuccess?.()
    },
  }),
})

/** The table's procedures, to spread into a mocked `trpc.settings`. */
export const modelTableProcedures = {
  modelTable: {
    useQuery: (input?: { projectId?: string }) => ({
      data: input?.projectId ? modelServer.project : modelServer.global,
      isLoading: false,
      error: null,
    }),
  },
  setModelRow: mutation('setModelRow'),
  setModelNote: mutation('setModelNote'),
  addModel: mutation('addModel'),
  removeModel: mutation('removeModel'),
  refreshModels: {
    useMutation: (opts?: Opts) => ({
      isPending: false,
      mutate: () => {
        modelServer.refreshes++
        opts?.onSuccess?.()
      },
    }),
  },
}

/** The table's cache handles, to spread into a mocked `useUtils().settings`. */
export const modelTableUtils = {
  modelTable: {
    invalidate: () => void modelServer.invalidations++,
    setData: () => undefined,
  },
}
