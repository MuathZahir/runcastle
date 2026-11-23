import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@runcastle/core'
import type { AppCtx } from '../src/db/types'
import { createSessionRow } from '../src/launcher/sessions'
import { setAgentHostForTests } from '../src/threads/host'
import { flushThreadLog } from '../src/threads/log'
import { appendThreadEvent, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedHostReview, seedProject, tmpRepo } from './helpers/fixtures'

/**
 * `thread.working`, the sidebar foot's list
 * (no-worker-limit-and-the-foot-shows-everyone-working decisions 4–5): every
 * agent on the machine whose turn runs now — leads, orchestrator chats, workers
 * and reviews — across projects, longest-running first.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let repo: string
let otherRepo: string
let project: Project
let other: Project
let restoreDataDir: () => void
let running: Set<string>

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  caller = createCallerFactory(appRouter)(ctx)
  repo = tmpRepo()
  otherRepo = tmpRepo()
  project = seedProject(ctx, repo)
  other = seedProject(ctx, otherRepo)
  running = new Set()
  setAgentHostForTests({
    isRunning: (id: string) => running.has(id),
    runningIds: () => [...running],
  } as unknown as AgentHost)
})

afterEach(() => {
  vi.restoreAllMocks()
  setAgentHostForTests(undefined)
  restoreDataDir()
  rmTemp(repo)
  rmTemp(otherRepo)
})

/** Start a turn on `id` at `at`, its process running. */
function turnAt(id: string, at: number): void {
  vi.spyOn(Date, 'now').mockReturnValue(at)
  appendThreadEvent(id, { type: 'turn_started' })
  flushThreadLog(id)
  vi.restoreAllMocks()
  running.add(id)
}

describe('thread.working', () => {
  it('is empty with nothing working', async () => {
    expect(await caller.thread.working()).toEqual([])
  })

  it('lists leads, orchestrator chats, workers and reviews across projects, longest-running first', async () => {
    const coupons = seedFeature(ctx, project.id, { slug: 'coupons', title: 'Coupons' })
    const search = seedFeature(ctx, other.id, { slug: 'search', title: 'Search' })
    const lead = createSessionRow(ctx, { featureId: coupons.id, kind: 'chat', worktreePath: repo })
    const orchestrator = createSessionRow(ctx, { projectId: other.id, kind: 'project', worktreePath: otherRepo })
    const review = seedHostReview(ctx, search, otherRepo, 'working')

    turnAt(review.id, 1_000)
    turnAt(lead.id, 3_000)
    turnAt(orchestrator.id, 2_000)

    const list = await caller.thread.working()
    expect(list.map((a) => [a.threadId, a.role, a.since])).toEqual([
      [review.id, 'review', 1_000],
      [orchestrator.id, 'orchestrator', 2_000],
      [lead.id, 'lead', 3_000],
    ])
    expect(list[0]).toMatchObject({ name: 'Review', featureSlug: 'search', featureTitle: 'Search', projectId: other.id, projectName: other.name })
    expect(list[2]).toMatchObject({ name: 'Coupons', featureId: coupons.id, featureSlug: 'coupons', projectId: project.id, projectName: project.name })
    expect(list[1]).toMatchObject({ featureId: null, projectId: other.id })
  })

  it('leaves out an agent whose process runs but whose turn has ended, and one with no process', async () => {
    const coupons = seedFeature(ctx, project.id, { slug: 'coupons', title: 'Coupons' })
    const idle = createSessionRow(ctx, { featureId: coupons.id, kind: 'chat', worktreePath: repo })
    const gone = createSessionRow(ctx, { featureId: coupons.id, kind: 'chat', worktreePath: repo })
    turnAt(idle.id, 1_000)
    appendThreadEvent(idle.id, { type: 'turn_ended', reason: 'end_turn' })
    flushThreadLog(idle.id)
    appendThreadEvent(gone.id, { type: 'turn_started' })
    flushThreadLog(gone.id)

    expect(await caller.thread.working()).toEqual([])
  })

  it('counts any number of workers at once: there is no limit and no line', async () => {
    const coupons = seedFeature(ctx, project.id, { slug: 'coupons', title: 'Coupons' })
    const reviews = Array.from({ length: 5 }, () => seedHostReview(ctx, coupons, repo, 'working'))
    reviews.forEach((r, i) => turnAt(r.id, 1_000 + i))
    expect((await caller.thread.working()).map((a) => a.threadId)).toEqual(reviews.map((r) => r.id))
  })
})
