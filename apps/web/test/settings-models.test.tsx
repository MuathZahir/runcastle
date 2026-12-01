// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryWrapper } from './query-wrapper'
import { pickOption } from './floating'
import { modelServer, resetModelServer } from './model-table-server'

/**
 * Settings → Models (a-models-page-you-can-scan). Tier 2: the page is the
 * approved table fed by `settings.modelTable`, and what matters is what it
 * shows from real data and the writes its changes send.
 */
const server = vi.hoisted(() => ({
  probes: [] as { id: string; status: string; detail: string }[],
  pickerRefetches: 0,
}))

vi.mock('../src/trpc', async () => {
  const { modelTableProcedures, modelTableUtils } = await import('./model-table-server')
  return {
    // Cast because tRPC's generated proxy type cannot be partially implemented;
    // everything below is exactly what the dialog calls.
    trpc: {
      useUtils: () => ({
        settings: { get: { invalidate: () => undefined }, ...modelTableUtils },
        project: { prep: { invalidate: () => undefined } },
        thread: { models: { invalidate: () => void server.pickerRefetches++ } },
      }),
      setup: { doctor: { useQuery: () => ({ data: { results: server.probes } }) } },
      settings: {
        get: { useQuery: () => ({ data: { fields: [] }, isLoading: false, error: null }) },
        update: { useMutation: () => ({ isPending: false, mutate: () => undefined }) },
        ...modelTableProcedures,
      },
    } as unknown as typeof import('../src/trpc').trpc,
  }
})

const { SettingsDialog } = await import('../src/components/settings/SettingsDialog')

function open() {
  return render(<SettingsDialog projectId="proj_1" projectName="runcastle" location={{ page: 'models' }} onClose={() => undefined} />, { wrapper: QueryWrapper })
}

const lastWrite = () => modelServer.writes.at(-1)

describe('Settings → Models', () => {
  beforeEach(() => {
    resetModelServer()
    server.probes = []
    server.pickerRefetches = 0
  })
  afterEach(cleanup)

  it('is one table: Default, then each kind of work by what it does, then the models agents choose from', () => {
    open()
    const text = screen.getByRole('dialog').textContent ?? ''
    const order = ['Default', 'Planning', 'Running a feature', 'Building parts', 'Reviewing', 'Test drives', 'Models agents choose from']
    const at = order.map((label) => text.indexOf(label))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // The retired machinery and the old sections are gone.
    for (const gone of [/Roster/, /Per step/, /Default model/, /Smoke/, /Implement/, /tickets? agent/i]) {
      expect(screen.queryByText(gone)).toBeNull()
    }
  })

  it('shows what each unset cell follows, and each set one in full', () => {
    open()
    expect(screen.getByLabelText('Model for Default').textContent).toContain('Opus 5.5')
    expect(screen.getByLabelText('Model for Planning').textContent).toContain('Default · Opus 5.5')
    expect(screen.getByLabelText('Model for Building parts').textContent).toContain('Sonnet 5.5')
    expect(screen.getByLabelText('Effort for Planning').textContent).toContain('Default · High')
    // Fast mode shows where the model is known to have it.
    expect(screen.getByRole('switch', { name: 'Fast mode for Planning' })).toBeTruthy()
    expect(screen.queryByRole('switch', { name: 'Fast mode for Building parts' })).toBeNull()
  })

  it('writes a row’s cell, refreshing the chats’ pickers once it lands', () => {
    open()
    pickOption(screen.getByLabelText('Effort for Reviewing'), 'Extra high')
    expect(lastWrite()).toEqual({ proc: 'setModelRow', input: { row: 'review', change: { effort: 'xhigh' } } })
    pickOption(screen.getByLabelText('Model for Test drives'), 'Haiku 4.5')
    expect(lastWrite()).toEqual({ proc: 'setModelRow', input: { row: 'prepare', change: { model: 'claude-haiku-4-5' } } })
    fireEvent.click(screen.getByLabelText('Reset Building parts to Default'))
    expect(lastWrite()).toEqual({ proc: 'setModelRow', input: { row: 'worker', change: 'reset' } })
    expect(server.pickerRefetches).toBe(3)
    expect(modelServer.invalidations).toBe(3)
  })

  it('offers a model to agents with a note, and takes it back', () => {
    open()
    const note = screen.getByLabelText('When agents should use Sonnet 5.5')
    fireEvent.change(note, { target: { value: 'Anything mechanical' } })
    fireEvent.blur(note)
    expect(lastWrite()).toEqual({ proc: 'setModelNote', input: { id: 'claude-sonnet-5-5', note: 'Anything mechanical' } })
    fireEvent.click(screen.getByLabelText('Stop offering Sonnet 5.5 to agents'))
    expect(lastWrite()).toEqual({ proc: 'setModelNote', input: { id: 'claude-sonnet-5-5', note: null } })
  })

  it('lists where the models come from, adds one by id, and says why one cannot be removed', () => {
    open()
    expect(screen.getByText('Added by you:')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(modelServer.refreshes).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Add by id' }))
    fireEvent.change(screen.getByLabelText('Model id'), { target: { value: 'claude-opus-4-8' } })
    pickOption(screen.getByLabelText('Runtime'), 'Claude Code')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(lastWrite()).toEqual({ proc: 'addModel', input: { id: 'claude-opus-4-8', runtime: 'claude-code' } })

    modelServer.reject = 'Building parts runs on my-proxy: pick another model there first'
    fireEvent.click(screen.getByLabelText('Remove my-proxy'))
    expect(lastWrite()).toEqual({ proc: 'removeModel', input: { id: 'my-proxy' } })
    expect(screen.getByRole('alert').textContent).toBe('Building parts runs on my-proxy: pick another model there first')
  })

  it('says a runtime’s trouble in orange only when a row runs on it', () => {
    const failed = { status: 'failed' as const, error: 'no Codex models cache, log in to Codex', models: [], newIds: [], knownIds: [] }
    modelServer.global = { ...modelServer.global, discovery: { sources: { ...modelServer.global.discovery.sources, codex: failed } } }
    const { unmount } = open()
    // Nothing runs on Codex: one quiet item in the sources line.
    expect(screen.getByText(/Codex: can’t list models, no Codex models cache/)).toBeTruthy()
    expect(screen.queryByText(/which can’t list its models/)).toBeNull()
    unmount()

    modelServer.global = { ...modelServer.global, global: { ...modelServer.global.global, review: { model: 'gpt-5.6-sol' } } }
    open()
    expect(screen.getByText(/Reviewing runs on Codex, which can’t list its models: no Codex models cache, log in to Codex\./)).toBeTruthy()
  })

  it('puts the API key billing note on Claude Code’s line', () => {
    server.probes = [{ id: 'api-key-billing', status: 'api-key', detail: 'Chats bill ANTHROPIC_API_KEY' }]
    open()
    expect(screen.getByText(/Claude Code: .* · Chats bill ANTHROPIC_API_KEY/)).toBeTruthy()
  })
})
