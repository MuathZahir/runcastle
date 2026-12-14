import { describe, expect, it } from 'vitest'
import type { DependencyRef } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import {
  epicFeatureGroups,
  epicFeaturesHint,
  epicRowHover,
  epicRowNote,
  findFeatures,
  shippedSpans,
} from '../src/lib/feature-ui/epic-features'
import { listItem } from './fixtures'

/** What an epic page's Features panel lists (docs/features/an-epic-s-page-lists-its-features). */

const NOW = new Date(2026, 11, 20, 12).getTime()
const DAY = 24 * 60 * 60_000

const own = (id: string, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id, slug: id, ...over }), title: over.title ?? id, chatId: over.chatId ?? 'epic_1' }) as FeatureListItem
const ids = (rows: readonly FeatureListItem[]) => rows.map((f) => f.id)
const need = (why: string) => ({ why, since: 1, threadId: 't', by: 'agent', seen: false, busy: false }) as unknown as FeatureListItem['need']
const dep = (over: Partial<DependencyRef>): DependencyRef =>
  ({ id: 'd', slug: 'sync-engine', title: 'Sync engine', status: 'active', satisfied: false, upNext: false, ...over }) as DependencyRef

describe('epicFeatureGroups', () => {
  it('keeps only the epic’s own features, in three groups, with archived ones counted', () => {
    const groups = epicFeatureGroups('epic_1', [
      own('active'),
      own('draft', { status: 'draft' }),
      own('done', { status: 'shipped' }),
      own('gone', { status: 'archived' }),
      own('other', { chatId: 'epic_2' }),
      listItem({ id: 'loose' }),
    ], [])
    expect(ids(groups.inProgress)).toEqual(['active'])
    expect(ids(groups.parked)).toEqual(['draft'])
    expect(ids(groups.shipped)).toEqual(['done'])
    expect(groups.archived).toBe(1)
  })

  it('counts up next and usage-limited features as in progress, what needs you first', () => {
    const groups = epicFeatureGroups('epic_1', [
      own('queued', { status: 'draft', upNext: true, dependsOn: [dep({})] }),
      own('held', { limitUntil: NOW + DAY }),
      own('working', { working: true }),
      own('asks', { need: need('Which database?') }),
    ], [])
    expect(ids(groups.inProgress)).toEqual(['asks', 'working', 'held', 'queued'])
    expect(groups.parked).toEqual([])
  })

  it('counts blocked and ready-to-start drafts as parked, newest moved first', () => {
    const groups = epicFeatureGroups('epic_1', [
      own('blocked', { status: 'draft', dependsOn: [dep({})], lastActivityAt: 1 }),
      own('ready', { status: 'draft', dependsOn: [dep({ satisfied: true, status: 'shipped' })], lastActivityAt: 3 }),
      own('idea', { status: 'draft', lastActivityAt: 2 }),
    ], [])
    expect(ids(groups.parked)).toEqual(['ready', 'idea', 'blocked'])
  })

  it('lists a follow-up that only came from the epic under Parked, and only while it is parked', () => {
    const from = (id: string, over: Partial<FeatureListItem> = {}) =>
      ({ ...own(id, over), chatId: null, startedInThreadId: 'epic_1' }) as FeatureListItem
    const chats = [{ id: 'epic_1', role: 'project', title: 'Notes Sync' }] as unknown as ThreadEntry[]
    const groups = epicFeatureGroups(
      'epic_1',
      [
        own('active'),
        own('idea', { status: 'draft', lastActivityAt: 1 }),
        from('follow-up', { status: 'draft', lastActivityAt: 2 }),
        from('started'),
        from('shipped', { status: 'shipped' }),
        from('gone', { status: 'archived' }),
        { ...from('taken', { status: 'draft' }), chatId: 'epic_2' },
      ],
      chats,
    )
    expect(ids(groups.parked)).toEqual(['follow-up', 'idea'])
    expect(groups.followUps).toBe(1)
    expect(ids(groups.inProgress)).toEqual(['active'])
    expect(groups.shipped).toEqual([])
    expect(groups.archived).toBe(0)
    expect(epicFeaturesHint(groups)).toBe('1 in progress · 2 parked')
  })

  it('says what it holds in the phone’s hint, leaving out empty groups', () => {
    expect(epicFeaturesHint(epicFeatureGroups('epic_1', [own('a'), own('b', { status: 'draft' }), own('c', { status: 'draft' })], []))).toBe(
      '1 in progress · 2 parked',
    )
    expect(epicFeaturesHint(epicFeatureGroups('epic_1', [], []))).toBe('None yet')
  })
})

describe('a row’s words', () => {
  it('has a line only when it needs you or cannot start', () => {
    expect(epicRowNote(own('a', { need: need('Which database?') }))).toBe('Which database?')
    expect(epicRowNote(own('a', { need: need('Ready to test · Long list') }))).toBe('Ready to test')
    expect(epicRowNote(own('a', { status: 'draft', upNext: true, dependsOn: [dep({ status: 'archived', slug: 'sync-engine', title: 'Sync engine' })] }))).toBe('Sync engine was archived')
    expect(epicRowNote(own('a', { working: true }))).toBeNull()
    expect(epicRowNote(own('a', { limitUntil: NOW + DAY }))).toBeNull()
    expect(epicRowNote(own('a', { status: 'draft', dependsOn: [dep({})] }))).toBeNull()
  })

  it('says every state in words on hover', () => {
    const at = { title: 'Dark theme', lastActivityAt: NOW - 3 * DAY }
    expect(epicRowHover(own('a', { ...at, status: 'shipped' }), NOW)).toBe('Dark theme — shipped 3d ago')
    expect(epicRowHover(own('a', at), NOW)).toBe('Dark theme — idle, last active 3d ago')
    expect(epicRowHover(own('a', { ...at, working: true }), NOW)).toBe('Dark theme — Working')
    expect(epicRowHover(own('a', { ...at, limitUntil: NOW + DAY }), NOW)).toMatch(/usage limit/i)
    expect(epicRowHover(own('a', { ...at, status: 'draft', dependsOn: [dep({})] }), NOW)).toBe('Dark theme — Blocked by sync-engine')
    expect(epicRowHover(own('a', { ...at, need: need('Which database?') }), NOW)).toBe('Dark theme — Which database?')
  })
})

describe('shippedSpans', () => {
  it('says each date once, over the rows it covers', () => {
    const at = (id: string, when: number) => own(id, { status: 'shipped', lastActivityAt: when })
    const spans = shippedSpans(
      [
        at('a', NOW - DAY),
        at('b', NOW - 6 * DAY),
        at('c', NOW - 10 * DAY),
        at('d', NOW - 16 * DAY),
        at('e', new Date(2026, 10, 20).getTime()),
        at('f', new Date(2026, 10, 2).getTime()),
        at('g', new Date(2025, 11, 28).getTime()),
      ],
      NOW,
    )
    expect(spans.map((s) => [s.label, ids(s.rows)])).toEqual([
      ['This week', ['a', 'b']],
      ['Last week', ['c']],
      ['Earlier this month', ['d']],
      ['November', ['e', 'f']],
      ['December 2025', ['g']],
    ])
  })
})

describe('findFeatures', () => {
  it('matches every word typed, in any order and case', () => {
    const rows = [own('a', { title: 'Search inside attachments' }), own('b', { title: 'Regex search' })]
    expect(ids(findFeatures(rows, 'SEARCH'))).toEqual(['a', 'b'])
    expect(ids(findFeatures(rows, 'attach  search'))).toEqual(['a'])
    expect(findFeatures(rows, 'tags')).toEqual([])
  })
})
