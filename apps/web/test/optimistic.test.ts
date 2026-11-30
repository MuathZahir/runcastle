import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { applyOptimistic, edit, optimistically } from '../src/lib/optimistic'

/**
 * The shared "change now, put back on refusal, settle with the server" helper
 * (clicks-respond-at-once decision 6), on a real QueryClient with tRPC-shaped keys.
 */

const listKey = (projectId: string) => [['feature', 'list'], { input: { projectId }, type: 'query' }]
const LIST = [['feature', 'list']]

interface Row {
  id: string
  status: string
}

function client() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(listKey('p1'), [{ id: 'a', status: 'draft' }, { id: 'b', status: 'active' }] satisfies Row[])
  qc.setQueryData(listKey('p2'), [{ id: 'c', status: 'draft' }] satisfies Row[])
  return qc
}

const activate = (id: string) =>
  edit<Row[]>(LIST, (rows) => rows.map((r) => (r.id === id ? { ...r, status: 'active' } : r)))

describe('applyOptimistic', () => {
  it('writes the change into every cached query under the key at once', () => {
    const qc = client()
    applyOptimistic(qc, [activate('a'), activate('c')])
    expect(qc.getQueryData<Row[]>(listKey('p1'))?.[0]?.status).toBe('active')
    expect(qc.getQueryData<Row[]>(listKey('p2'))?.[0]?.status).toBe('active')
  })

  it('leaves a query that has no data yet alone', () => {
    const qc = new QueryClient()
    qc.getQueryCache().build(qc, { queryKey: listKey('p9') })
    applyOptimistic(qc, [activate('a')])
    expect(qc.getQueryData(listKey('p9'))).toBeUndefined()
  })

  it('rolls every touched query back to what it held before', () => {
    const qc = client()
    const before1 = qc.getQueryData(listKey('p1'))
    const before2 = qc.getQueryData(listKey('p2'))
    const change = applyOptimistic(qc, [activate('a'), edit<Row[]>(LIST, (rows) => rows.slice(1))])
    expect(qc.getQueryData<Row[]>(listKey('p2'))).toEqual([])
    change.rollback()
    expect(qc.getQueryData(listKey('p1'))).toEqual(before1)
    expect(qc.getQueryData(listKey('p2'))).toEqual(before2)
  })

  it('settles by invalidating the touched queries', async () => {
    const qc = client()
    const change = applyOptimistic(qc, [activate('a')])
    expect(qc.getQueryState(listKey('p1'))?.isInvalidated).toBe(false)
    await change.settle()
    expect(qc.getQueryState(listKey('p1'))?.isInvalidated).toBe(true)
    expect(qc.getQueryState(listKey('p2'))?.isInvalidated).toBe(true)
  })

  it('cancels a read in flight so its older answer cannot paint over the change', async () => {
    const qc = client()
    let answer: (rows: Row[]) => void = () => undefined
    const stale = qc.fetchQuery({
      queryKey: listKey('p1'),
      queryFn: () => new Promise<Row[]>((resolve) => (answer = resolve)),
      staleTime: 0,
    })
    applyOptimistic(qc, [activate('a')])
    answer([{ id: 'a', status: 'draft' }])
    await stale.catch(() => undefined)
    expect(qc.getQueryData<Row[]>(listKey('p1'))?.[0]?.status).toBe('active')
  })
})

describe('optimistically', () => {
  it('keeps the change and returns the answer when the server accepts', async () => {
    const qc = client()
    const reported: unknown[] = []
    const out = await optimistically(qc, [activate('a')], async () => 'ok', (e) => reported.push(e))
    expect(out).toBe('ok')
    expect(reported).toEqual([])
    expect(qc.getQueryData<Row[]>(listKey('p1'))?.[0]?.status).toBe('active')
    expect(qc.getQueryState(listKey('p1'))?.isInvalidated).toBe(true)
  })

  it('puts the cache back and reports when the server refuses', async () => {
    const qc = client()
    const reported: unknown[] = []
    const out = await optimistically(
      qc,
      [activate('a')],
      async () => {
        throw new Error('no')
      },
      (e) => reported.push(e),
    )
    expect(out).toBeUndefined()
    expect(reported).toHaveLength(1)
    expect(qc.getQueryData<Row[]>(listKey('p1'))?.[0]?.status).toBe('draft')
    expect(qc.getQueryState(listKey('p1'))?.isInvalidated).toBe(true)
  })
})
