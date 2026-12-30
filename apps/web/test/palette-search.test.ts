import { describe, expect, it } from 'vitest'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { findEpics, findFeatures, searchEpics } from '../src/lib/palette-search'
import type { FeatureListItem } from '../src/lib/api'
import { listItem } from './fixtures'

/** What search finds, and in what order (search-finds-epics-and-works-on-the-phone decisions 3–6). */
const epic = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: 0,
  updatedAt: 0,
  runtime: 'claude-code',
  need: null,
  epicNamed: true,
  ...over,
})

const EPICS = [
  epic('archived', 'Billing v0', { closedAt: 1, archivedAt: 9 }),
  epic('doneEarly', 'Billing v1', { closedAt: 2 }),
  epic('doneLate', 'Billing v2', { closedAt: 5 }),
  epic('open', 'Billing v3', { updatedAt: 3 }),
  epic('other', 'Search', { updatedAt: 4 }),
  epic('hidden', 'Billing hidden', { hidden: true }),
  epic('orchestrator', 'Billing orchestrator', { orchestrator: true, updatedAt: 9 }),
  epic('ended', 'Billing asked', { ended: true, closedAt: 3 }),
  epic('lead', 'Billing lead', { role: 'main' }),
]
const ids = (q: string, threads = EPICS) => findEpics(threads, q).map((t) => t.id)

describe('findEpics', () => {
  it('lists only the open epics before anything is typed, the latest first', () => {
    expect(ids('')).toEqual(['other', 'open'])
  })

  it('finds by name: open, then completed, then archived (an old ended chat with them), the latest first in each', () => {
    expect(ids('billing')).toEqual(['open', 'doneLate', 'doneEarly', 'archived', 'ended'])
  })
})

const feature = (over: Partial<FeatureListItem>): FeatureListItem => ({ ...listItem(), ...over })

describe('findFeatures', () => {
  const features = [
    feature({ id: 'inEpic', slug: 'receipts', title: 'Receipts', chatId: 'open' }),
    feature({ id: 'named', slug: 'billing-page', title: 'A page', chatId: null }),
    feature({ id: 'both', slug: 'x', title: 'Billing totals', chatId: 'open' }),
    feature({ id: 'neither', slug: 'y', title: 'Dark mode', chatId: 'other' }),
  ]
  const found = (q: string) => findFeatures(features, q, searchEpics(EPICS)).map((f) => f.id)

  it('finds by its own name first, then by its epic’s, each once', () => {
    expect(found('billing')).toEqual(['named', 'both', 'inEpic'])
  })

  it('lists every feature before anything is typed', () => {
    expect(found('')).toHaveLength(4)
  })
})

describe('searchEpics', () => {
  const parked = feature({ id: 'parked', slug: 'p', status: 'draft', chatId: null, startedInThreadId: 'open' })
  const started = feature({ id: 'started', slug: 's', status: 'active', chatId: null, startedInThreadId: 'open' })
  const epicOf = searchEpics(EPICS)

  it('files a parked feature under the epic it came from, as the backlog does, and its name finds it', () => {
    expect(epicOf(parked)?.id).toBe('open')
    expect(findFeatures([parked, started], 'billing', epicOf).map((f) => f.id)).toEqual(['parked'])
  })

  it('goes by membership alone once a feature has started', () => {
    expect(epicOf(started)).toBeNull()
  })
})
