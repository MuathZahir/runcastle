// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FeatureListItem, ProjectOverview } from '../src/lib/api'
import { fakeTrpc, type FakeHandlers } from './fake-trpc'

/**
 * The feature row menu's Unarchive and Delete (clicks-respond-at-once decision
 * 6): the row moves or goes on the click; a refusal brings it back with the toast.
 */

const toasts = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: (m: string) => toasts.push(m) }) }))

const { useFeatureRowActions } = await import('../src/components/feature-row-actions')

afterEach(() => {
  cleanup()
  toasts.length = 0
})

const listKey = [['feature', 'list'], { input: { projectId: 'p1' }, type: 'query' }]
const overviewKey = [['feature', 'overview'], { input: { projectId: 'p1' }, type: 'query' }]

const row = (id: string, status: string) => ({ id, slug: id, title: id, status, chatId: null }) as unknown as FeatureListItem

/** The menu's actions for the cached row `id`, picked by key. */
function Menu({ id, onDeleted }: { id: string; onDeleted: (featureId: string) => void }) {
  const { actionsFor, dialog } = useFeatureRowActions({ projectId: 'p1', onDeleted })
  return (
    <>
      {actionsFor(row(id, 'archived')).map((a) => (
        <button key={a.key} type="button" onClick={() => a.onSelect?.({ current: null })}>
          {a.label}
        </button>
      ))}
      {dialog}
    </>
  )
}

function setup(handlers: FakeHandlers) {
  const server = fakeTrpc({ 'thread.list': () => [], ...handlers })
  server.queryClient.setQueryData(listKey, [row('a', 'archived'), row('b', 'active')])
  server.queryClient.setQueryData(overviewKey, { total: 2, shipped: 0, active: [row('b', 'active')] } as unknown as ProjectOverview)
  const onDeleted = vi.fn()
  const rows = () => server.queryClient.getQueryData<FeatureListItem[]>(listKey)?.map((r) => `${r.id}:${r.status}`)
  const overview = () => server.queryClient.getQueryData<ProjectOverview>(overviewKey)
  return { server, onDeleted, rows, overview }
}

/** Type the slug into the confirmation and press its Delete. */
function confirmDelete(slug: string) {
  fireEvent.change(screen.getByPlaceholderText(slug), { target: { value: slug } })
  fireEvent.click(screen.getByRole('button', { name: 'Delete feature' }))
}

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

describe('Unarchive', () => {
  it('moves the row out of the archive at once, then where the server put it', async () => {
    const answer = deferred<unknown>()
    const t = setup({ 'feature.unarchive': () => answer.promise })
    render(<Menu id="a" onDeleted={t.onDeleted} />, { wrapper: t.server.Wrapper })

    fireEvent.click(screen.getByText('Unarchive'))
    await waitFor(() => expect(t.rows()).toEqual(['a:active', 'b:active']))

    await act(async () => answer.resolve({ ...row('a', 'shipped') }))
    await waitFor(() => expect(t.rows()).toEqual(['a:shipped', 'b:active']))
    expect(toasts).toEqual([])
  })

  it('puts the row back in the archive with the toast when the server refuses', async () => {
    const answer = deferred<unknown>()
    const t = setup({ 'feature.unarchive': () => answer.promise })
    render(<Menu id="a" onDeleted={t.onDeleted} />, { wrapper: t.server.Wrapper })

    fireEvent.click(screen.getByText('Unarchive'))
    await waitFor(() => expect(t.rows()).toEqual(['a:active', 'b:active']))
    await act(async () => answer.reject(new Error('feature a is not archived')))

    await waitFor(() => expect(t.rows()).toEqual(['a:archived', 'b:active']))
    expect(toasts).toEqual(['feature a is not archived'])
  })
})

describe('Delete', () => {
  it('removes the row and closes the confirmation at once; refusal brings it back with the toast', async () => {
    const answer = deferred<unknown>()
    const t = setup({ 'feature.delete': () => answer.promise })
    render(<Menu id="b" onDeleted={t.onDeleted} />, { wrapper: t.server.Wrapper })

    fireEvent.click(screen.getByText('Delete…'))
    confirmDelete('b')
    await waitFor(() => expect(t.rows()).toEqual(['a:archived']))
    expect(t.overview()).toMatchObject({ total: 1, active: [] })
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => answer.reject(new Error('feature b has shipped')))
    await waitFor(() => expect(t.rows()).toEqual(['a:archived', 'b:active']))
    expect(t.overview()).toMatchObject({ total: 2 })
    expect(toasts).toEqual(['feature b has shipped'])
    expect(t.onDeleted).not.toHaveBeenCalled()
  })

  it('leaves the project once the server deleted it', async () => {
    const t = setup({ 'feature.delete': () => ({}) })
    render(<Menu id="b" onDeleted={t.onDeleted} />, { wrapper: t.server.Wrapper })

    fireEvent.click(screen.getByText('Delete…'))
    confirmDelete('b')
    await waitFor(() => expect(t.onDeleted).toHaveBeenCalledWith('b'))
    expect(t.rows()).toEqual(['a:archived'])
  })
})
