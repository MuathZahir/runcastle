import { beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { emit } from '../src/services/events'
import { list, overview } from '../src/services/features'
import { featureDependencies } from '../src/db/schema'
import { listByFeature } from '../src/services/tickets'
import { storeTickets, updateTicket } from './helpers/tickets'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'

/**
 * improve-features-section ticket 2 — the sidebar row's relative activity stamp
 * ("10m") reads `lastActivityAt` off `feature.list`. The list carried only
 * `createdAt`, which answers "when was this made", not "is anything happening".
 */
describe('feature.list lastActivityAt', () => {
  let ctx: AppCtx
  let projectId: string

  beforeEach(async () => {
    ctx = await makeTestCtx()
    projectId = seedProject(ctx).id
  })

  it('is the feature’s latest event timestamp', () => {
    const feature = seedFeature(ctx, projectId, { createdAt: 1_000 })
    emit(ctx, feature.id, { type: 'a', message: 'older' })
    const latest = emit(ctx, feature.id, { type: 'b', message: 'newer' })

    const [item] = list(ctx, projectId)
    expect(item.lastActivityAt).toBe(latest.ts)
    expect(item.lastActivityAt).toBeGreaterThan(1_000)
  })

  it('falls back to createdAt for a feature with no events', () => {
    seedFeature(ctx, projectId, { createdAt: 1_700_000_000_000 })

    const [item] = list(ctx, projectId)
    expect(item.lastActivityAt).toBe(1_700_000_000_000)
  })

  it('scopes activity to its own feature', () => {
    const quiet = seedFeature(ctx, projectId, { slug: 'quiet', createdAt: 5_000 })
    const busy = seedFeature(ctx, projectId, { slug: 'busy', createdAt: 5_000 })
    const busyEvent = emit(ctx, busy.id, { type: 'a', message: 'work' })

    const items = list(ctx, projectId)
    const byId = new Map(items.map((f) => [f.id, f.lastActivityAt]))
    expect(byId.get(busy.id)).toBe(busyEvent.ts)
    expect(byId.get(quiet.id)).toBe(5_000)
  })

  it('ignores events belonging to another project', () => {
    const otherProjectId = seedProject(ctx).id
    const mine = seedFeature(ctx, projectId, { slug: 'mine', createdAt: 5_000 })
    const theirs = seedFeature(ctx, otherProjectId, { slug: 'theirs', createdAt: 5_000 })
    emit(ctx, theirs.id, { type: 'a', message: 'not mine' })

    const [item] = list(ctx, projectId)
    expect(item.id).toBe(mine.id)
    expect(item.lastActivityAt).toBe(5_000)
  })
})

/**
 * improve-features-section ticket 4 — the lanes cannot be honest about a
 * feature they cannot see the terminal of. `feature.list` carried `activeRun`
 * (the unattended burner) but nothing at all about HITL sessions, so the rail
 * read every active ideation feature as "Needs you" whether or not someone was
 * mid-conversation with it (decisions §3).
 */
describe('feature.list ticketCounts', () => {
  it('counts each feature’s tickets by status, in one read for the project', async () => {
    const ctx = await makeTestCtx()
    const project = seedProject(ctx)
    const busy = seedFeature(ctx, project.id, { slug: 'busy' })
    const quiet = seedFeature(ctx, project.id, { slug: 'quiet' })
    storeTickets(ctx, busy.id, [
      { title: 'a: one', goal: 'g', context: 'c', acceptanceCriteria: ['x'], seams: [], blockedBy: [] },
      { title: 'a: two', goal: 'g', context: 'c', acceptanceCriteria: ['x'], seams: [], blockedBy: [] },
    ])
    const [first] = listByFeature(ctx, busy.id)
    updateTicket(ctx, first!.id, { status: 'done' })
    const rows = new Map(list(ctx, project.id).map((f) => [f.id, f.ticketCounts]))
    expect(rows.get(busy.id)).toEqual({ total: 2, pending: 1, burning: 0, done: 1, failed: 0, cancelled: 0 })
    expect(rows.get(quiet.id)).toEqual({ total: 0, pending: 0, burning: 0, done: 0, failed: 0, cancelled: 0 })
  })
})

/**
 * updates-fetch-only-what-changed decision 4 — a live update resends only the
 * rows it moved, and the list leaves out what no screen reads from it.
 */
describe('feature.list rows', () => {
  let ctx: AppCtx
  let projectId: string

  beforeEach(async () => {
    ctx = await makeTestCtx()
    projectId = seedProject(ctx).id
  })

  it('narrows to the asked rows, each the row the full list carries', () => {
    const a = seedFeature(ctx, projectId, { slug: 'a', createdAt: 1_000 })
    const b = seedFeature(ctx, projectId, { slug: 'b', createdAt: 2_000, status: 'shipped' })
    seedFeature(ctx, projectId, { slug: 'c', createdAt: 3_000 })
    emit(ctx, b.id, { type: 'x', message: 'work' })

    const full = new Map(list(ctx, projectId).map((f) => [f.id, f]))
    const rows = list(ctx, projectId, { ids: [a.id, b.id] })
    expect(rows.map((f) => f.id)).toEqual([b.id, a.id])
    for (const row of rows) expect(row).toEqual(full.get(row.id))
  })

  it('answers nothing for ids it does not know or another project’s features', () => {
    const theirs = seedFeature(ctx, seedProject(ctx).id, { slug: 'theirs' })
    seedFeature(ctx, projectId, { slug: 'mine' })
    expect(list(ctx, projectId, { ids: ['feat_nope', theirs.id] })).toEqual([])
  })

  it('keeps to the features in flight when asked', () => {
    const active = seedFeature(ctx, projectId, { slug: 'a' })
    seedFeature(ctx, projectId, { slug: 'b', status: 'shipped' })
    seedFeature(ctx, projectId, { slug: 'c', status: 'draft' })
    expect(list(ctx, projectId, { activeOnly: true }).map((f) => f.id)).toEqual([active.id])
  })

  it('leaves out the fields no screen reads from the list', () => {
    seedFeature(ctx, projectId, { oneLiner: 'a long one-liner', brief: 'a brief' })
    const [row] = list(ctx, projectId)
    for (const field of ['oneLiner', 'brief', 'stoppedAt', 'lastHumanMessageAt', 'lastDispatchAt']) {
      expect(row).not.toHaveProperty(field)
    }
  })

  it('still marks a shipped dependency as satisfied for the feature that waits on it', () => {
    const base = seedFeature(ctx, projectId, { slug: 'base', status: 'shipped' })
    const next = seedFeature(ctx, projectId, { slug: 'next', status: 'draft' })
    ctx.db.insert(featureDependencies).values({ dependentId: next.id, dependencyId: base.id, createdAt: 1 }).run()
    const [row] = list(ctx, projectId, { ids: [next.id] })
    expect(row.dependsOn).toEqual([expect.objectContaining({ slug: 'base', satisfied: true })])
  })
})

describe('feature.overview', () => {
  it('counts the project’s features and carries only the rows in flight', async () => {
    const ctx = await makeTestCtx()
    const projectId = seedProject(ctx).id
    const active = seedFeature(ctx, projectId, { slug: 'a' })
    seedFeature(ctx, projectId, { slug: 'b', status: 'shipped' })
    seedFeature(ctx, projectId, { slug: 'c', status: 'shipped' })
    seedFeature(ctx, projectId, { slug: 'd', status: 'draft' })

    const view = overview(ctx, projectId)
    expect(view.total).toBe(4)
    expect(view.shipped).toBe(2)
    expect(view.active.map((f) => f.id)).toEqual([active.id])
    expect(view.active[0]).toEqual(list(ctx, projectId, { ids: [active.id] })[0])
  })

  it('is empty for a project with no features', async () => {
    const ctx = await makeTestCtx()
    expect(overview(ctx, seedProject(ctx).id)).toEqual({ total: 0, shipped: 0, active: [], chatsNeedYou: 0, epicOffers: [], chatsWorking: false })
  })
})
