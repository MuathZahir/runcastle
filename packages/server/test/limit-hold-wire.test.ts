import type { WorkerStatus } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import {
  clearLimitHold,
  createSessionRow,
  limitHoldsByFeature,
  SESSION_LIMIT_CLEARED,
  SESSION_LIMIT_HELD,
  setLimitHold,
} from '../src/launcher/sessions'
import { listByProject } from '../src/services/events'
import { getFeatureFull, list } from '../src/services/features'
import { setAgentHostForTests } from '../src/threads/host'
import { listThreads } from '../src/threads/read'
import type { AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { leadWorkers, shownStatusOf } from '../src/workers/service'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'

/** A chat the usage limit holds says so on the wire, and its hold moving is an event. */

let ctx: AppCtx
let projectId: string
let restoreDataDir: () => void
const running = new Set<string>()

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  projectId = seedProject(ctx).id
  running.clear()
  setAgentHostForTests({ isRunning: (id: string) => running.has(id) } as unknown as AgentHost)
})

afterEach(() => {
  setAgentHostForTests(undefined)
  restoreDataDir()
})

const holdEvents = () => listByProject(ctx, projectId).filter((e) => e.type === SESSION_LIMIT_HELD || e.type === SESSION_LIMIT_CLEARED)

/** A worker of the feature, its thread a session row of the same id. */
function worker(featureId: string, status: WorkerStatus): string {
  const id = createSessionRow(ctx, { featureId, kind: 'worker', worktreePath: '/wt' }).id
  const now = Date.now()
  ctx.db
    .insert(workers)
    .values({ id, featureId, projectId, label: 'W', purpose: 'p', kind: 'on-its-own', model: 'm', runtime: 'claude-code', startedBy: 'lead', status, engine: 'docker', featureBranch: 'b', createdAt: now, updatedAt: now })
    .run()
  return id
}

describe('the hold events', () => {
  it('emits when a hold is set, moved or cleared, and never when nothing changed', () => {
    const feature = seedFeature(ctx, projectId, { status: 'active' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: '/wt' }).id
    const at = Date.now() + 3_600_000

    setLimitHold(ctx, lead, at, false)
    expect(holdEvents().map((e) => [e.type, e.featureId, e.data])).toEqual([[SESSION_LIMIT_HELD, feature.id, { sessionId: lead, until: at }]])

    // Re-armed to the same time ("told" changing is no news on screen).
    setLimitHold(ctx, lead, at, true)
    expect(holdEvents()).toHaveLength(1)

    setLimitHold(ctx, lead, at + 60_000, true)
    expect(holdEvents()).toHaveLength(2)

    clearLimitHold(ctx, lead)
    expect(holdEvents().at(-1)).toMatchObject({ type: SESSION_LIMIT_CLEARED, featureId: feature.id, data: { sessionId: lead } })
    // A clear with no hold.
    clearLimitHold(ctx, lead)
    expect(holdEvents()).toHaveLength(3)
  })

  it('puts an epic chat’s hold on the project’s timeline', () => {
    const epic = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' }).id
    setLimitHold(ctx, epic, Date.now() + 60_000, false)
    expect(holdEvents()).toEqual([expect.objectContaining({ type: SESSION_LIMIT_HELD, featureId: undefined })])
  })
})

describe('the hold on the wire', () => {
  it('gives a feature the earliest wake of its lead and its workers in play', () => {
    const feature = seedFeature(ctx, projectId, { status: 'active', slug: 'held' })
    const other = seedFeature(ctx, projectId, { status: 'active', slug: 'free' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: '/wt' }).id
    const live = worker(feature.id, 'working')
    const dropped = worker(feature.id, 'dropped')
    const at = Date.now() + 3_600_000
    setLimitHold(ctx, lead, at, false)
    setLimitHold(ctx, live, at - 60_000, false)
    // A dropped worker's leftover hold holds nothing.
    setLimitHold(ctx, dropped, at - 120_000, false)

    expect(limitHoldsByFeature(ctx, [feature.id, other.id])).toEqual(new Map([[feature.id, at - 60_000]]))
    const items = list(ctx, projectId)
    expect(items.find((f) => f.id === feature.id)?.limitUntil).toBe(at - 60_000)
    expect(items.find((f) => f.id === other.id)?.limitUntil).toBeNull()
    expect(getFeatureFull(ctx, feature.id).limitUntil).toBe(at - 60_000)
    expect(getFeatureFull(ctx, other.id).limitUntil).toBeNull()
  })

  it('gives a held thread its wake in the thread list', () => {
    const feature = seedFeature(ctx, projectId, { status: 'active' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: '/wt' }).id
    const at = Date.now() + 60_000
    setLimitHold(ctx, lead, at, false)
    expect(listThreads(ctx, { featureId: feature.id }).find((t) => t.id === lead)?.limitUntil).toBe(at)
    clearLimitHold(ctx, lead)
    expect(listThreads(ctx, { featureId: feature.id }).find((t) => t.id === lead)).not.toHaveProperty('limitUntil')
  })

  it('lists a held worker with its wake, shown as waiting for the usage limit', async () => {
    const feature = seedFeature(ctx, projectId, { status: 'active' })
    const id = worker(feature.id, 'working')
    const at = Date.now() + 60_000
    setLimitHold(ctx, id, at, false)
    const [listed] = await createCallerFactory(appRouter)(ctx).worker.list({ featureId: feature.id })
    expect(listed?.limitUntil).toBe(at)
    expect(shownStatusOf(ctx, { ...listed!, status: 'working' })).toBe('usage-limit')
    expect(leadWorkers(ctx, feature.id)[0]).toMatchObject({ status: 'usage-limit', usageLimit: expect.stringMatching(/^Waiting for the usage limit · resumes /) })
    clearLimitHold(ctx, id)
    expect(shownStatusOf(ctx, listed!)).toBe('idle')
  })
})
