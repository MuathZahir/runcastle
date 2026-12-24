import { describe, expect, it } from 'vitest'
import {
  emptyChange,
  foldSignal,
  listWork,
  mergeChange,
  patchOverview,
  patchRows,
  touches,
  type LiveSignal,
  type ProjectChange,
} from '../src/lib/live-scope'
import { REVIEW_ARTIFACTS_KEY } from '../src/lib/reviews'

/**
 * Which queries a live signal moves (updates-fetch-only-what-changed decisions
 * 2 and 4): the fold of signals into one change per project, the read of a
 * query key against it, and the row patching of the feature list.
 */

/** A tRPC query key, as `@trpc/react-query` builds it. */
const key = (path: string, input?: Record<string, unknown>): unknown[] =>
  input === undefined ? [path.split('.')] : [path.split('.'), { input, type: 'query' }]

function fold(...signals: LiveSignal[]): Map<string, ProjectChange> {
  const pending = new Map<string, ProjectChange>()
  for (const s of signals) foldSignal(pending, s)
  return pending
}

const event = (projectId: string, over: Partial<Extract<LiveSignal, { kind: 'event' }>> = {}): LiveSignal => ({
  kind: 'event',
  projectId,
  eventId: 1,
  ...over,
})

describe('foldSignal', () => {
  it('folds a feature event that cannot move other rows into that feature alone', () => {
    const change = fold(event('p1', { featureId: 'f1', types: ['session.tokens_counted'] })).get('p1')!
    expect(change.whole).toBe(false)
    expect([...change.features]).toEqual(['f1'])
    expect([...change.types!]).toEqual(['session.tokens_counted'])
  })

  it('makes a feature.* event project-wide: status, dependencies and up-next move other rows', () => {
    expect(fold(event('p1', { featureId: 'f1', types: ['feature.status_changed'] })).get('p1')!.whole).toBe(true)
  })

  it('treats an event without types (an old server) as every type, project-wide', () => {
    const change = fold(event('p1', { featureId: 'f1' })).get('p1')!
    expect(change.whole).toBe(true)
    expect(change.types).toBeNull()
  })

  it('keeps a project note or a project chat event off the features', () => {
    expect(fold(event('p1', { types: ['project_note.added', 'session.started'] })).get('p1')!.whole).toBe(false)
    expect(fold(event('p1', { types: ['epic.created'] })).get('p1')!.whole).toBe(true)
  })

  it('adds a lead turn’s feature, and keeps projects apart', () => {
    const pending = fold(
      { kind: 'turn', sessionId: 's1', projectId: 'p1', featureId: 'f1' },
      event('p2', { featureId: 'f9', types: ['design.reported'] }),
    )
    expect([...pending.get('p1')!.features]).toEqual(['f1'])
    expect([...pending.get('p2')!.features]).toEqual(['f9'])
  })

  it('cannot scope a turn naming no project, nor a machine-wide setting', () => {
    const pending = new Map<string, ProjectChange>()
    expect(foldSignal(pending, { kind: 'turn', sessionId: 's1' })).toBe(false)
    expect(foldSignal(pending, event('global', { types: ['settings.changed'] }))).toBe(false)
    expect(pending.size).toBe(0)
  })

  it('merges two windows of one project', () => {
    const into = fold(event('p1', { featureId: 'f1', types: ['a.x'] })).get('p1')!
    mergeChange(into, fold(event('p1', { featureId: 'f2', types: ['feature.created'] })).get('p1')!)
    expect([...into.features].sort()).toEqual(['f1', 'f2'])
    expect(into.whole).toBe(true)
    expect([...into.types!].sort()).toEqual(['a.x', 'feature.created'])
    mergeChange(into, fold(event('p1', { featureId: 'f3' })).get('p1')!)
    expect(into.types).toBeNull()
  })
})

describe('touches', () => {
  const owners: Record<string, string> = { f1: 'p1', f2: 'p1', f9: 'p2' }
  const projectOf = (id: string): string | undefined => owners[id]
  const featureOnly = (): ProjectChange => ({ ...emptyChange('p1'), features: new Set(['f1']), types: new Set(['design.reported']) })
  const whole = (types: string[] | null = ['epic.created']): ProjectChange => ({
    ...emptyChange('p1'),
    whole: true,
    types: types && new Set(types),
  })

  it('moves the changed feature’s own reads, and no other feature’s', () => {
    const change = featureOnly()
    expect(touches(key('feature.get', { id: 'f1' }), change, projectOf)).toBe(true)
    expect(touches(key('design.list', { featureId: 'f1' }), change, projectOf)).toBe(true)
    expect(touches(key('feature.get', { id: 'f2' }), change, projectOf)).toBe(false)
    expect(touches(key('design.list', { featureId: 'f9' }), change, projectOf)).toBe(false)
    expect(touches([REVIEW_ARTIFACTS_KEY, 'f1'], change, projectOf)).toBe(true)
    expect(touches([REVIEW_ARTIFACTS_KEY, 'f2'], change, projectOf)).toBe(false)
  })

  it('moves every feature of the project on a project-wide change, and none of another project', () => {
    const change = whole()
    expect(touches(key('feature.get', { id: 'f2' }), change, projectOf)).toBe(true)
    expect(touches(key('feature.get', { id: 'f9' }), change, projectOf)).toBe(false)
    // A feature the cache cannot place is refetched rather than risked.
    expect(touches(key('feature.get', { id: 'unknown' }), change, projectOf)).toBe(true)
    expect(touches(key('project.list'), change, projectOf)).toBe(true)
    expect(touches(key('project.list'), featureOnly(), projectOf)).toBe(false)
  })

  it('moves the project’s reads, never another project’s', () => {
    expect(touches(key('epic.list', { projectId: 'p1' }), featureOnly(), projectOf)).toBe(true)
    expect(touches(key('epic.list', { projectId: 'p2' }), featureOnly(), projectOf)).toBe(false)
  })

  it('moves the slow project reads only on a project-wide change or their own types', () => {
    const notes = key('projectNotes.list', { projectId: 'p1' })
    const prep = key('project.prep', { projectId: 'p1' })
    expect(touches(notes, featureOnly(), projectOf)).toBe(false)
    expect(touches(prep, featureOnly(), projectOf)).toBe(false)
    expect(touches(notes, { ...featureOnly(), types: new Set(['project_note.added']) }, projectOf)).toBe(true)
    expect(touches(prep, { ...featureOnly(), types: new Set(['finding.recorded']) }, projectOf)).toBe(true)
    expect(touches(prep, { ...featureOnly(), types: null }, projectOf)).toBe(true)
    expect(touches(prep, whole(), projectOf)).toBe(true)
  })

  it('moves machine-wide settings only on a project-wide settings event', () => {
    const settings = key('settings.get')
    expect(touches(settings, featureOnly(), projectOf)).toBe(false)
    expect(touches(settings, whole(['epic.created']), projectOf)).toBe(false)
    expect(touches(settings, whole(['settings.changed']), projectOf)).toBe(true)
  })

  it('leaves the lists, thread logs and machine-wide reads to their own handlers', () => {
    const change = whole(null)
    for (const path of ['feature.list', 'feature.overview', 'feature.listRows', 'thread.events', 'thread.callOutput', 'thread.commands', 'thread.working', 'events.needsYou']) {
      expect(touches(key(path, { projectId: 'p1' }), change, projectOf)).toBe(false)
    }
  })

  it('refetches a read it cannot place', () => {
    expect(touches(key('doctor.report'), featureOnly(), projectOf)).toBe(true)
    expect(touches(['not-trpc'], featureOnly(), projectOf)).toBe(false)
  })
})

// merge-answers-right-away: a merge's or cleanup's step shows on the feature's
// page (`feature.get`) and, for an epic merging to main, on its thread entry
// (`thread.list`), so its `busy.changed` and `cleanup.failed` must move both.
describe('a busy signal', () => {
  const projectOf = (id: string): string | undefined => ({ f1: 'p1', f2: 'p1' })[id]
  const moved = (change: ProjectChange, path: string, input: Record<string, unknown>): boolean =>
    touches(key(path, input), change, projectOf)

  for (const type of ['busy.changed', 'cleanup.failed']) {
    it(`refetches a feature's page and the thread lists on a feature's ${type}`, () => {
      const change = fold(event('p1', { featureId: 'f1', types: [type] })).get('p1')!
      expect(moved(change, 'feature.get', { id: 'f1' })).toBe(true)
      expect(moved(change, 'thread.list', { featureId: 'f1' })).toBe(true)
      expect(moved(change, 'thread.list', { projectId: 'p1' })).toBe(true)
      expect(listWork(change)).toEqual({ kind: 'rows', ids: ['f1'], overview: false })
    })

    it(`refetches the project's thread list on an epic chat's ${type}, which names no feature`, () => {
      const change = fold(event('p1', { types: [type] })).get('p1')!
      expect(moved(change, 'thread.list', { projectId: 'p1' })).toBe(true)
      expect(moved(change, 'thread.list', { projectId: 'p2' })).toBe(false)
      expect(moved(change, 'feature.get', { id: 'f2' })).toBe(true)
    })
  }
})

describe('listWork', () => {
  it('refetches on a project-wide change, swaps rows for a feature change, and does nothing otherwise', () => {
    expect(listWork({ ...emptyChange('p1'), whole: true })).toEqual({ kind: 'refetch' })
    expect(listWork({ ...emptyChange('p1'), features: new Set(['f1']) })).toEqual({ kind: 'rows', ids: ['f1'], overview: false })
    expect(listWork(emptyChange('p1'))).toEqual({ kind: 'none' })
  })
})

describe('a project chat’s turn (projects-show-their-own-logo)', () => {
  const turn: LiveSignal = { kind: 'turn', sessionId: 's1', projectId: 'p1' }

  it('refetches the overview, which says whether a chat works, and leaves the list alone', () => {
    expect(listWork(fold(turn).get('p1')!)).toEqual({ kind: 'overview' })
    expect(listWork(fold(event('p1', { types: ['session.ended'] })).get('p1')!)).toEqual({ kind: 'overview' })
    expect(listWork(fold(event('p1', { types: ['project_note.created'] })).get('p1')!)).toEqual({ kind: 'none' })
  })

  it('still counts beside a feature’s change, in one window or two', () => {
    const both = fold(turn, event('p1', { featureId: 'f1', types: ['design.reported'] })).get('p1')!
    expect(listWork(both)).toEqual({ kind: 'rows', ids: ['f1'], overview: true })
    const into = fold(event('p1', { featureId: 'f1', types: ['design.reported'] })).get('p1')!
    mergeChange(into, fold(turn).get('p1')!)
    expect(listWork(into)).toEqual({ kind: 'rows', ids: ['f1'], overview: true })
  })
})

describe('patchRows and patchOverview', () => {
  const row = (id: string, status = 'active', title = id) => ({ id, status, title })

  it('swaps rows in place, and asks for a refetch when one is missing', () => {
    const list = [row('a'), row('b'), row('c')]
    expect(patchRows(list, [row('b', 'active', 'B')])).toEqual([row('a'), row('b', 'active', 'B'), row('c')])
    expect(patchRows(list, [row('z')])).toBeNull()
  })

  it('patches an overview’s features in flight, leaves it alone for others, and refetches when one moves in or out', () => {
    const overview = { total: 3, shipped: 1, active: [row('a')] }
    expect(patchOverview(overview, [row('a', 'active', 'A')])).toEqual({ ...overview, active: [row('a', 'active', 'A')] })
    expect(patchOverview(overview, [row('b', 'draft')])).toBe(overview)
    expect(patchOverview(overview, [row('a', 'shipped')])).toBeNull()
    expect(patchOverview(overview, [row('b', 'active')])).toBeNull()
  })
})
