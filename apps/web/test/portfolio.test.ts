import { describe, expect, it } from 'vitest'
import type { FeatureListItem, Project } from '../src/lib/api'
import { cardLines, portfolioEntries as entriesOf, portfolioTotals } from '../src/lib/portfolio'
import { overviewOf } from '../src/lib/projects'
import { listItem, need } from './fixtures'

/**
 * The All projects page's one decision, pure: which project gets a card and
 * which a quiet line, what a card lists, and the order (always the given one).
 */

const project = (id: string, name = id) => ({ id, name, repoPath: `/code/${name}`, position: 0 })

const waits = (id: string, why = 'Plan ready for your yes') => listItem({ id, need: need(why) })
const runs = (id: string) => listItem({ id, working: true })
const idle = (id: string) => listItem({ id })

/** The entries for projects whose whole feature lists are these, through the overviews the shell reads. */
const portfolioEntries = (projects: Project[], lists: Array<FeatureListItem[] | undefined>) =>
  entriesOf(projects, lists.map((l) => l && overviewOf(l)))

describe('portfolioEntries', () => {
  it('gives a card to a project something waits or runs in, and a line to a quiet one', () => {
    const entries = portfolioEntries(
      [project('a'), project('b'), project('c'), project('d')],
      [[idle('a1')], [waits('b1')], [runs('c1')], []],
    )
    expect(entries.map((e) => [e.project.id, e.kind])).toEqual([
      ['a', 'line'],
      ['b', 'card'],
      ['c', 'card'],
      ['d', 'line'],
    ])
  })

  it('keeps the given order, never putting waiting or running first', () => {
    const entries = portfolioEntries(
      [project('quiet'), project('runs'), project('waits')],
      [[idle('q')], [runs('r')], [waits('w')]],
    )
    expect(entries.map((e) => e.project.id)).toEqual(['quiet', 'runs', 'waits'])
  })

  it('uses the sidebar’s Needs-you rule: a parked draft does not wait', () => {
    const draft = listItem({ id: 'd', status: 'draft', need: need('stale') })
    const [entry] = portfolioEntries([project('a')], [[draft]])
    expect(entry!.kind).toBe('line')
    expect(entry!.waiting).toEqual([])
  })

  it('lists what waits with the agent’s own line, and what runs', () => {
    const [entry] = portfolioEntries([project('a')], [[waits('w1', 'Which sound plays?'), runs('r1'), idle('i1')]])
    expect(entry!.waiting.map((w) => [w.feature.id, w.words])).toEqual([['w1', 'Which sound plays?']])
    expect(entry!.running.map((f) => f.id)).toEqual(['r1'])
    expect(entry!.stats).toMatchObject({ needsYou: 1, working: 1, total: 3 })
  })

  it('reads a project whose list has not answered as a loading quiet line', () => {
    const [entry] = portfolioEntries([project('a')], [undefined])
    expect(entry).toMatchObject({ kind: 'line', loading: true })
  })
})

describe('cardLines', () => {
  it('lists up to three waiting features, then how many more, and no running ones', () => {
    const lines = cardLines({
      waiting: ['1', '2', '3', '4', '5'].map((id) => ({ feature: waits(id), words: 'x' })),
      offers: [],
      running: [runs('r')],
    })
    expect(lines.waiting.map((w) => w.feature.id)).toEqual(['1', '2', '3'])
    expect(lines.moreWaiting).toBe(2)
    expect(lines.running).toEqual([])
  })

  it('lists up to three running features where nothing waits', () => {
    const lines = cardLines({ waiting: [], offers: [], running: ['1', '2', '3', '4'].map(runs) })
    expect(lines.running.map((f) => f.id)).toEqual(['1', '2', '3'])
    expect(lines.moreWaiting).toBe(0)
  })
})

/** a-finished-epic-shows-on-the-project-rail: an epic ready to complete waits on Home like a feature. */
describe('an epic ready to complete', () => {
  const offer = (threadId: string, unseen = true) => ({ threadId, title: threadId, unseen })

  it('makes a card, and counts, opened or not (decision 3)', () => {
    const entries = entriesOf([project('a'), project('b')], [
      { ...overviewOf([]), epicOffers: [offer('pay')] },
      { ...overviewOf([runs('r')]), epicOffers: [offer('exp', false)] },
    ])
    expect(entries.map((e) => [e.kind, e.stats.needsYou, e.stats.health])).toEqual([
      ['card', 1, 'attention'],
      ['card', 1, 'attention'],
    ])
    expect(portfolioTotals(entries).waiting).toBe(2)
  })

  it('shares the card’s three lines with the features, after them, and hides what runs', () => {
    const lines = cardLines({
      waiting: ['1', '2'].map((id) => ({ feature: waits(id), words: 'x' })),
      offers: [offer('pay'), offer('exp')],
      running: [runs('r')],
    })
    expect(lines.waiting).toHaveLength(2)
    expect(lines.offers.map((o) => o.threadId)).toEqual(['pay'])
    expect(lines.moreWaiting).toBe(1)
    expect(lines.running).toEqual([])
  })
})

describe('portfolioTotals', () => {
  it('counts projects, running and waiting features across every project', () => {
    const entries = portfolioEntries([project('a'), project('b')], [[waits('w'), runs('r')], [runs('r2')]])
    expect(portfolioTotals(entries)).toEqual({ projects: 2, running: 2, waiting: 1 })
  })
})
