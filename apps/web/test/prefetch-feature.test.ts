import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cachedFeatureTitle, REST_MS, restingPrefetch } from '../src/lib/prefetch-feature'

/**
 * Opening a feature (clicks-respond-at-once decision 3): a row the pointer or
 * focus rests on loads its feature ahead of the click; sweeping a list loads
 * nothing, and the loading page reads the title from a list row already read.
 */

describe('restingPrefetch', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('loads the feature whose row the pointer rests on', () => {
    const fetch = vi.fn()
    const rows = restingPrefetch(fetch)
    rows.props('a').onPointerEnter()
    vi.advanceTimersByTime(REST_MS)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('a', false)
  })

  it('loads nothing while the pointer sweeps across the list', () => {
    const fetch = vi.fn()
    const rows = restingPrefetch(fetch)
    for (const id of ['a', 'b', 'c', 'd']) {
      rows.props(id).onPointerEnter()
      vi.advanceTimersByTime(REST_MS / 4)
      rows.props(id).onPointerLeave()
    }
    vi.advanceTimersByTime(REST_MS * 4)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('loads only the last row of a quick sweep that ends resting, and follows keyboard focus', () => {
    const fetch = vi.fn()
    const rows = restingPrefetch(fetch)
    rows.props('a').onPointerEnter()
    vi.advanceTimersByTime(REST_MS / 2)
    rows.props('b').onPointerEnter()
    vi.advanceTimersByTime(REST_MS)
    rows.props('c').onFocus()
    rows.props('c').onBlur()
    vi.advanceTimersByTime(REST_MS)
    expect(fetch.mock.calls).toEqual([['b', false]])
  })

  it('loads at once on a click, and not a second time for the rest it cut short', () => {
    const fetch = vi.fn()
    const rows = restingPrefetch(fetch)
    rows.props('a').onPointerEnter()
    rows.props('a').onClickCapture()
    vi.advanceTimersByTime(REST_MS * 2)
    expect(fetch.mock.calls).toEqual([['a', true]])
  })
})

describe('cachedFeatureTitle', () => {
  it("reads the title from any project's cached list, then from an overview's rows", () => {
    const qc = new QueryClient()
    qc.setQueryData([['feature', 'list'], { input: { projectId: 'p1' }, type: 'query' }], [{ id: 'a', title: 'Export CSV' }])
    qc.setQueryData([['feature', 'overview'], { input: { projectId: 'p2' }, type: 'query' }], {
      total: 1,
      shipped: 0,
      active: [{ id: 'b', title: 'Faster reviews' }],
    })
    expect(cachedFeatureTitle(qc, 'a')).toBe('Export CSV')
    expect(cachedFeatureTitle(qc, 'b')).toBe('Faster reviews')
    expect(cachedFeatureTitle(qc, 'c')).toBeUndefined()
  })
})
