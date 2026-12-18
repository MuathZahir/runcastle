import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { events, projects } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { emit } from '../src/services/events'
import { openProject } from '../src/services/projects'
import { MERGED_BY_RUNCASTLE } from '../src/services/epic-siblings'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject, tmpRepo } from './helpers/fixtures'
import { simpleGit } from 'simple-git'

/**
 * A catch-up after time away: `project.catchUp` lists what merged without the
 * human after each project's "caught up" time — a feature that merged itself,
 * or whose pull request merged on GitHub — and `project.markCaughtUp` empties it.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let clock = 1_000_000

function at(ms: number): void {
  clock = ms
  vi.setSystemTime(clock)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at(1_000_000)
  ctx = await makeTestCtx()
  caller = createCallerFactory(appRouter)(ctx)
})

afterEach(() => {
  vi.useRealTimers()
})

/** An empty git repo: enough for `openProject`. */
async function gitRepo(): Promise<string> {
  const dir = tmpRepo()
  await simpleGit(dir).init()
  return dir
}

/** A project marked caught up at the current clock. */
function project(name = 'test'): string {
  const id = seedProject(ctx).id
  ctx.db.update(projects).set({ name, caughtUpAt: clock }).where(eq(projects.id, id)).run()
  return id
}

function shipped(projectId: string, title: string, data: Record<string, unknown>): string {
  at(clock + 1000)
  const slug = title.toLowerCase().replace(/\s+/g, '-')
  const feature = seedFeature(ctx, projectId, { slug, title, status: 'shipped' })
  emit(ctx, feature.id, { type: 'feature.shipped', message: 'merged to main', data: { base: 'main', ...data } })
  return feature.id
}

describe('project.catchUp', () => {
  it('lists a self-merge and a pull request merged on GitHub, newest first, with what was decided', async () => {
    const p = project()
    shipped(p, 'Export notes', {
      sha: 'a'.repeat(40),
      mergedBy: MERGED_BY_RUNCASTLE,
      decidedWithoutYou: [{ n: 2, title: 'One file per note' }],
    })
    shipped(p, 'Faster search', { sha: null, mergedBy: null, pullRequest: { number: 42, url: 'https://github.com/x/y/pull/42' } })

    const list = await caller.project.catchUp({ projectId: p })
    expect(list.map((m) => m.title)).toEqual(['Faster search', 'Export notes'])
    expect(list[0]).toMatchObject({ pullRequest: { number: 42 }, sha: null, base: 'main' })
    expect(list[1]).toMatchObject({ sha: 'a'.repeat(40), decidedWithoutYou: [{ n: 2, title: 'One file per note' }] })
    expect(list[1]!.pullRequest).toBeUndefined()
  })

  it('carries the merge’s summary, and none for a merge from before it', async () => {
    const p = project()
    const summary = {
      got: 'Notes export as Markdown.',
      worthKnowing: [{ n: 2, title: 'One file per note', line: 'One file per note, not one archive.' }],
      otherDecisions: [{ n: 3, title: 'Blue button' }],
      leftUndone: [],
    }
    shipped(p, 'Old', { sha: 'd'.repeat(40), mergedBy: MERGED_BY_RUNCASTLE })
    shipped(p, 'New', { sha: 'e'.repeat(40), mergedBy: MERGED_BY_RUNCASTLE, summary })
    const [newest, oldest] = await caller.project.catchUp({ projectId: p })
    expect(newest).toMatchObject({ title: 'New', summary })
    expect(oldest!.title).toBe('Old')
    expect(oldest!.summary).toBeUndefined()
  })

  it('leaves out a merge the human clicked, or asked an epic for', async () => {
    const p = project()
    shipped(p, 'Clicked', { sha: 'b'.repeat(40), mergedBy: null })
    shipped(p, 'Asked the epic', { sha: 'c'.repeat(40), mergedBy: 'sess_epic' })
    expect(await caller.project.catchUp({ projectId: p })).toEqual([])
  })

  it('lists only what merged after the project was marked caught up', async () => {
    const p = project()
    shipped(p, 'Before', { mergedBy: MERGED_BY_RUNCASTLE })
    await caller.project.markCaughtUp({ projectId: p })
    expect(await caller.project.catchUp({ projectId: p })).toEqual([])
    shipped(p, 'After', { mergedBy: MERGED_BY_RUNCASTLE })
    expect((await caller.project.catchUp({ projectId: p })).map((m) => m.title)).toEqual(['After'])
  })

  it('marks a project caught up with an event, so the screens refresh', async () => {
    const p = project()
    await caller.project.markCaughtUp({ projectId: p })
    const types = ctx.db.select().from(events).where(eq(events.projectId, p)).all().map((e) => e.type)
    expect(types).toContain('project.caught_up')
  })

  it('reads every open project with no project named, and marks them all caught up', async () => {
    const a = project('alpha')
    const b = project('beta')
    const closed = project('gone')
    shipped(a, 'In alpha', { mergedBy: MERGED_BY_RUNCASTLE })
    shipped(b, 'In beta', { mergedBy: MERGED_BY_RUNCASTLE })
    shipped(closed, 'In a closed one', { mergedBy: MERGED_BY_RUNCASTLE })
    ctx.db.update(projects).set({ closedAt: clock }).where(eq(projects.id, closed)).run()

    const all = await caller.project.catchUp({})
    expect(all.map((m) => [m.title, m.projectName])).toEqual([
      ['In beta', 'beta'],
      ['In alpha', 'alpha'],
    ])
    // One project's mark leaves the other's list.
    await caller.project.markCaughtUp({ projectId: a })
    expect((await caller.project.catchUp({})).map((m) => m.title)).toEqual(['In beta'])
    await caller.project.markCaughtUp({})
    expect(await caller.project.catchUp({})).toEqual([])
  })

  it('shows nothing for a project never marked, and a newly opened project starts caught up', async () => {
    const never = seedProject(ctx).id
    shipped(never, 'Old', { mergedBy: MERGED_BY_RUNCASTLE })
    expect(await caller.project.catchUp({ projectId: never })).toEqual([])

    const opened = (await openProject(ctx, await gitRepo())).id
    const row = ctx.db.select().from(projects).where(eq(projects.id, opened)).get()
    expect(row?.caughtUpAt).toBe(clock)
  })
})
