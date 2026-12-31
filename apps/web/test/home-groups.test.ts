import { describe, expect, it } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import { homeGroups } from '../src/lib/home-groups'
import { listItem, need } from './fixtures'

/** The home's quick access groups (a-home-screen-worth-opening), tier 1. */

const chat = (id: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id,
  title: id,
  role: 'project',
  state: 'idle',
  createdAt: 0,
  updatedAt: 0,
  runtime: 'claude-code',
  need: null,
  ...over,
})
const feature = (id: string, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id }), title: id, ...over }) as FeatureListItem
const note = (id: string, createdAt: number, status = 'open') => ({ id, text: id, status, createdAt })
const READY = 'Ready to test · all green'

describe('homeGroups', () => {
  it('returns nothing when nothing waits and nothing is open', () => {
    expect(homeGroups([], [], [])).toEqual([])
    expect(homeGroups([feature('quiet')], [chat('c')], [note('done', 1, 'sorted')])).toEqual([])
  })

  it('puts answers newest first, then ready-to-test features, in "Waiting on you"', () => {
    const features = [
      feature('ready', { need: need(READY, { since: 99 }) }),
      feature('old', { need: need('Which policy?', { since: 1 }) }),
      feature('new', { need: need('Which store?', { since: 5 }) }),
    ]
    const asking = chat('asks', { need: need('Which name?', { since: 3, threadId: 'asks' }) })
    const [g] = homeGroups(features, [asking])
    expect(g!.key).toBe('needs')
    expect(g!.label).toBe('Waiting on you')
    expect(g!.items.map((i) => i.id)).toEqual(['new', 'asks', 'old', 'ready'])
    expect(g!.total).toBe(4)
  })

  it('carries a feature need\'s thread, or null', () => {
    const features = [
      feature('a', { need: need('Q?', { threadId: 'worker-1', since: 2 }) }),
      feature('b', { need: need('Q?', { threadId: null as never, since: 1 }) }),
    ]
    const items = homeGroups(features, [])[0]!.items
    expect(items.map((i) => i.kind === 'feature' && i.threadId)).toEqual(['worker-1', null])
  })

  it('says what an epic’s chat asks, and leaves out the orchestrator, whose own screen this is', () => {
    const orchestrator = chat('o', { orchestrator: true, need: need('Which branch?', { threadId: 'o' }) })
    const epic = chat('e', { need: need('Pick one', { threadId: 'e', since: 0 }) })
    const items = homeGroups([], [orchestrator, epic])[0]!.items
    expect(items.map((i) => i.kind === 'chat' && i.why)).toEqual(['Pick one'])
  })

  it('leaves out shipped and draft features, closed, hidden and non-project chats', () => {
    const features = [
      feature('shipped', { status: 'shipped', need: need('Q?') }),
      feature('draft', { status: 'draft', need: need('Q?') }),
      feature('quiet'),
    ]
    const chats = [
      chat('closed', { closedAt: 5, need: need('Q?') }),
      chat('hidden', { hidden: true, need: need('Q?') }),
      chat('worker', { role: 'feature' as never, need: need('Q?') }),
      chat('calm'),
    ]
    expect(homeGroups(features, chats)).toEqual([])
  })

  it('shows at most 4 waiting rows and counts them all', () => {
    const features = [1, 2, 3, 4, 5, 6].map((n) => feature(`f${n}`, { need: need('Q?', { since: n }) }))
    const [g] = homeGroups(features, [])
    expect(g!.items.map((i) => i.id)).toEqual(['f6', 'f5', 'f4', 'f3'])
    expect(g!.total).toBe(6)
  })

  it('shows the 3 newest open notes, counting all open ones', () => {
    const notes = [note('n1', 1), note('n2', 2), note('n3', 3), note('n4', 4), note('n5', 5, 'sorted')]
    const [g] = homeGroups([], [], notes)
    expect(g!.key).toBe('notes')
    expect(g!.label).toBe('Open notes')
    expect(g!.items.map((i) => i.id)).toEqual(['n4', 'n3', 'n2'])
    expect(g!.total).toBe(4)
  })

  it('leaves an empty group out and keeps the waiting group first', () => {
    const f = [feature('a', { need: need('Q?') })]
    expect(homeGroups(f, [], []).map((g) => g.key)).toEqual(['needs'])
    expect(homeGroups([], [], [note('n', 1)]).map((g) => g.key)).toEqual(['notes'])
    expect(homeGroups(f, [], [note('n', 1)]).map((g) => g.key)).toEqual(['needs', 'notes'])
  })
})
