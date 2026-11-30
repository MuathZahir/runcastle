// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { SettingsView } from '../src/lib/api'
import { describeField, withSettingWritten } from '../src/lib/settings'
import { SettingRow } from '../src/components/settings/SettingRow'
import { trpc } from '../src/trpc'
import { fakeTrpc } from './fake-trpc'

/**
 * Saving a setting (clicks-respond-at-once decision 6): the new value shows at
 * once and the field stays usable while the write is out; a refusal puts the
 * old value back, in the field and the cache, with the message beside it.
 * "Saved" and the restart line still come only from the server's yes.
 */

afterEach(cleanup)

const GLOBAL = [['settings', 'get'], { type: 'query' }]

const view = (port: number): SettingsView =>
  ({
    fields: [{ key: 'serverPort', value: port, source: 'file', editable: true, restartRequired: true, scope: 'global' }],
    discovery: {},
  }) as unknown as SettingsView

/** The port row over the real `settings.get` query, as the dialog renders it. */
function PortRow() {
  const q = trpc.settings.get.useQuery()
  const field = q.data?.fields.find((f) => f.key === 'serverPort')
  return field ? <SettingRow row={describeField(field)} /> : null
}

function deferred() {
  let resolve!: () => void
  let reject!: (e: unknown) => void
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

async function setup() {
  const state = { port: 4512, answer: deferred() }
  const server = fakeTrpc({
    'settings.get': () => view(state.port),
    'settings.update': async (input: { value: number }) => {
      await state.answer.promise
      state.port = input.value
      return {}
    },
  })
  render(<PortRow />, { wrapper: server.Wrapper })
  const input = (await screen.findByDisplayValue('4512')) as HTMLInputElement
  const cached = () => server.queryClient.getQueryData<SettingsView>(GLOBAL)?.fields[0]?.value
  const commit = (raw: string) => {
    fireEvent.change(input, { target: { value: raw } })
    fireEvent.blur(input)
  }
  return { state, server, input, cached, commit }
}

describe('saving a setting', () => {
  it('shows the new value at once and keeps the field usable while it saves', async () => {
    const t = await setup()

    t.commit('5000')

    await waitFor(() => expect(t.cached()).toBe(5000))
    expect(t.input.value).toBe('5000')
    expect(t.input.disabled).toBe(false)
    expect(screen.queryByText('Saved')).toBeNull()

    await act(async () => t.state.answer.resolve())
    await screen.findByText('Saved')
    expect(screen.getByText('Restart the server to apply')).toBeTruthy()
    expect(t.input.value).toBe('5000')
    expect(t.server.inputs('settings.update')).toEqual([{ key: 'serverPort', value: 5000 }])
  })

  it('puts the old value back and says why beside the field when the server refuses', async () => {
    const t = await setup()

    t.commit('5000')
    await waitFor(() => expect(t.cached()).toBe(5000))

    await act(async () => t.state.answer.reject(new Error('port 5000 is taken')))

    expect((await screen.findByRole('alert')).textContent).toBe('port 5000 is taken')
    await waitFor(() => expect(t.input.value).toBe('4512'))
    expect(t.cached()).toBe(4512)
    expect(screen.queryByText('Saved')).toBeNull()
    expect(screen.queryByText('Restart the server to apply')).toBeNull()
  })
})

describe('withSettingWritten', () => {
  const field = (over: Record<string, unknown>) => ({
    key: 'devCommand',
    value: 'bun dev',
    source: 'file',
    editable: true,
    restartRequired: false,
    scope: 'project',
    ...over,
  })
  const project = (f: Record<string, unknown>) => ({ projectId: 'p1', fields: [f] }) as unknown as SettingsView
  const global = { fields: [field({ scope: 'global', value: 'bun dev' })] } as unknown as SettingsView

  it("sets a project's override", () => {
    const out = withSettingWritten(project(field({})), { projectId: 'p1', key: 'devCommand', value: 'npm run dev' })
    expect(out.fields[0]).toMatchObject({ value: 'npm run dev', source: 'project' })
  })

  it("drops a project's override to the global's value, or waits for the server without one", () => {
    const overridden = project(field({ value: 'npm run dev', source: 'project' }))
    const write = { projectId: 'p1', key: 'devCommand', value: null }
    expect(withSettingWritten(overridden, write, global).fields[0]).toMatchObject({ value: 'bun dev', source: 'file' })
    expect(withSettingWritten(overridden, write)).toBe(overridden)
  })

  it("leaves another project's view alone", () => {
    const other = { ...project(field({})), projectId: 'p2' } as SettingsView
    expect(withSettingWritten(other, { projectId: 'p1', key: 'devCommand', value: 'x' })).toBe(other)
  })

  it('shows a global write in the global field and in twins still inheriting it, never over an override', () => {
    const write = { key: 'devCommand', value: 'yarn dev' }
    expect(withSettingWritten(global, write).fields[0]).toMatchObject({ value: 'yarn dev', source: 'file' })
    expect(withSettingWritten(project(field({ source: 'default' })), write).fields[0]).toMatchObject({ value: 'yarn dev' })
    const overridden = project(field({ value: 'npm run dev', source: 'project' }))
    expect(withSettingWritten(overridden, write)).toBe(overridden)
  })

  it('never changes an env-locked field or guesses a global default', () => {
    const locked = project(field({ source: 'env' }))
    expect(withSettingWritten(locked, { projectId: 'p1', key: 'devCommand', value: 'x' })).toBe(locked)
    expect(withSettingWritten(global, { key: 'devCommand', value: null })).toBe(global)
  })
})
