// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FeatureFull, FeatureListItem } from '../src/lib/api'
import { LandOnChatProvider } from '../src/lib/land-on-chat'
import { useStartDraft } from '../src/components/workspace/use-start-draft'
import { fakeTrpc, type FakeHandlers } from './fake-trpc'

/**
 * A draft's Start reads as started on the click (clicks-respond-at-once
 * decision 4): the feature's row and page flip to active and the chat comes
 * forward before the server answers; a refused start puts the draft back and
 * says so; a refused launch keeps the started feature (the server started it)
 * and says why under the chat's Start. One Start at a time.
 */

afterEach(cleanup)

const ID = 'feat_1'
const getKey = [['feature', 'get'], { input: { id: ID }, type: 'query' }]
const listKey = [['feature', 'list'], { input: { projectId: 'proj_1' }, type: 'query' }]

function setup(handlers: FakeHandlers) {
  const server = fakeTrpc(handlers)
  server.queryClient.setQueryData(getKey, { feature: { id: ID, status: 'draft', baseBranch: null, upNext: true } } as unknown as FeatureFull)
  server.queryClient.setQueryData(listKey, [
    { id: ID, status: 'draft', baseBranch: null, upNext: true },
    { id: 'feat_2', status: 'active' },
  ] as unknown as FeatureListItem[])
  const land = vi.fn()
  const report = vi.fn()
  const refresh = vi.fn(async () => undefined)
  const hook = renderHook(() => useStartDraft(ID, { purpose: undefined, refresh, report }), {
    wrapper: ({ children }) => (
      <server.Wrapper>
        <LandOnChatProvider value={land}>{children}</LandOnChatProvider>
      </server.Wrapper>
    ),
  })
  const status = () => ({
    page: server.queryClient.getQueryData<FeatureFull>(getKey)?.feature.status,
    row: server.queryClient.getQueryData<FeatureListItem[]>(listKey)?.[0]?.status,
  })
  return { server, hook, land, report, refresh, status }
}

/** A promise the test answers. */
function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

describe('Start on a draft', () => {
  it('flips the page and the row to started and lands on the chat before the server answers', async () => {
    const cut = deferred<unknown>()
    const t = setup({ 'feature.start': () => cut.promise, 'feature.launchSession': () => ({ sessionId: 's1' }) })

    act(() => t.hook.result.current.start('main'))

    expect(t.status()).toEqual({ page: 'active', row: 'active' })
    expect(t.server.queryClient.getQueryData<FeatureFull>(getKey)?.feature).toMatchObject({ baseBranch: 'main', upNext: false })
    expect(t.land).toHaveBeenCalledExactlyOnceWith(ID)
    expect(t.hook.result.current).toMatchObject({ starting: true, cutting: true })

    cut.resolve({})
    await waitFor(() => expect(t.hook.result.current.starting).toBe(false))
    expect(t.server.inputs('feature.start')).toEqual([{ featureId: ID, baseBranch: 'main' }])
    expect(t.server.inputs('feature.launchSession')).toEqual([{ featureId: ID, kind: 'chat' }])
    expect(t.refresh).toHaveBeenCalled()
    expect(t.report).not.toHaveBeenCalled()
    expect(t.status()).toEqual({ page: 'active', row: 'active' })
  })

  it('puts the draft back and says so when the server refuses the start', async () => {
    const t = setup({
      'feature.start': () => {
        throw new Error('the base branch is gone')
      },
    })

    act(() => t.hook.result.current.start('main'))
    expect(t.status()).toEqual({ page: 'active', row: 'active' })

    await waitFor(() => expect(t.hook.result.current.starting).toBe(false))
    expect(t.status()).toEqual({ page: 'draft', row: 'draft' })
    expect(t.server.queryClient.getQueryData<FeatureFull>(getKey)?.feature).toMatchObject({ baseBranch: null, upNext: true })
    expect(t.report).toHaveBeenCalledWith('the base branch is gone')
    expect(t.server.inputs('feature.launchSession')).toEqual([])
    expect(t.hook.result.current.refusal).toBeUndefined()
  })

  it('keeps the started feature and shows the refusal under Start when its launch is refused', async () => {
    const t = setup({
      'feature.start': () => ({}),
      'feature.launchSession': () => {
        throw new Error('no runtime ready')
      },
    })

    act(() => t.hook.result.current.start('main'))
    await waitFor(() => expect(t.hook.result.current.starting).toBe(false))

    expect(t.status()).toEqual({ page: 'active', row: 'active' })
    expect(t.hook.result.current.refusal).toBe('no runtime ready')
    expect(t.report).toHaveBeenCalledWith('no runtime ready')
    expect(t.refresh).not.toHaveBeenCalled()
  })

  it('never starts twice', async () => {
    const cut = deferred<unknown>()
    const t = setup({ 'feature.start': () => cut.promise, 'feature.launchSession': () => ({ sessionId: 's1' }) })

    act(() => {
      t.hook.result.current.start('main')
      t.hook.result.current.start('main')
    })
    act(() => t.hook.result.current.start('main'))
    cut.resolve({})
    await waitFor(() => expect(t.hook.result.current.starting).toBe(false))

    expect(t.server.inputs('feature.start')).toHaveLength(1)
    expect(t.server.inputs('feature.launchSession')).toHaveLength(1)
  })
})
