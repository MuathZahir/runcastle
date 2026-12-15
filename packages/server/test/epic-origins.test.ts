import { appendFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import type { FeatureAction, SessionRow } from '@runcastle/core'
import { epicOriginsMarkerPath } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { events, sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { createSessionRow } from '../src/launcher/sessions'
import { EPIC_ORIGINS_FOUND, findEpicOriginsOnce } from '../src/services/epic-origins'
import { list as listFeatures } from '../src/services/features'
import { getFeatureRow } from '../src/services/repo'
import { threadLogPath } from '../src/threads/log'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/**
 * The one-off reconnecting of features parked before their epic was remembered
 * (a-backlog-you-can-see decision 5): each gets the epic of the chat whose log
 * says it created it, only where nothing is recorded, once per install.
 */

let ctx: AppCtx
let projectId: string
let repoPath: string
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  repoPath = tmpRepo()
  projectId = seedProject(ctx, repoPath).id
})

afterEach(() => {
  restoreDataDir()
  rmTemp(repoPath)
})

let n = 0
const parked = (over: Parameters<typeof seedFeature>[2] = {}) =>
  seedFeature(ctx, projectId, { slug: `parked-${++n}`, title: `Parked ${n}`, status: 'draft', ...over }).id

/** A chat, `at` in creation order, whose log starts with whatever was said in it. */
function chat(of: { featureId: string } | { projectId: string }, at = ++n): SessionRow {
  const row = createSessionRow(ctx, {
    ...of,
    kind: 'projectId' in of ? 'project' : 'chat',
    worktreePath: repoPath,
  })
  ctx.db.update(sessions).set({ createdAt: at }).where(eq(sessions.id, row.id)).run()
  log(row.id, { type: 'prompt', id: 'p', text: 'look at "type":"feature_acted" lines', source: 'human' })
  return row
}

function log(sessionId: string, body: Record<string, unknown>): void {
  const path = threadLogPath(sessionId)
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify({ i: 0, at: 1, ...body })}\n`)
}

const acted = (sessionId: string, featureId: string, action: FeatureAction = 'parked') =>
  log(sessionId, { type: 'feature_acted', featureId, title: 'x', action })

/** An epic: a project chat named by its orchestrator. */
function epic(): string {
  const { id } = chat({ projectId })
  log(id, { type: 'title', title: 'Payments', by: 'orchestrator' })
  return id
}

const originOf = (id: string) => getFeatureRow(ctx, id).startedInThreadId

describe('reconnecting old parked features to their epics', () => {
  it('finds the epic through the chat of the feature that parked it, and leaves membership alone', async () => {
    const payments = chat({ projectId }).id
    const refunds = seedFeature(ctx, projectId, { slug: 'refunds', chatId: payments }).id
    const idea = parked()
    acted(chat({ featureId: refunds }).id, idea)

    expect(await findEpicOriginsOnce(ctx)).toEqual({ ran: true, found: 1 })
    expect(getFeatureRow(ctx, idea)).toMatchObject({ startedInThreadId: payments, chatId: null })
  })

  it('finds the epic itself when its own chat made the feature', async () => {
    const payments = chat({ projectId }).id
    seedFeature(ctx, projectId, { slug: 'refunds', chatId: payments })
    const idea = parked()
    acted(payments, idea, 'created')
    await findEpicOriginsOnce(ctx)
    expect(originOf(idea)).toBe(payments)
  })

  it('follows a chain of features with no epic back to one that has it', async () => {
    const payments = chat({ projectId }).id
    const refunds = seedFeature(ctx, projectId, { slug: 'refunds', chatId: payments }).id
    const middle = parked()
    const idea = parked()
    acted(chat({ featureId: refunds }).id, middle)
    acted(chat({ featureId: middle }).id, idea)
    expect((await findEpicOriginsOnce(ctx)).found).toBe(2)
    expect(originOf(idea)).toBe(payments)
  })

  it('leaves what has no epic to find: an unnamed chat, a source of no epic, two that name each other, no log at all', async () => {
    const fromNewChat = parked()
    acted(chat({ projectId }).id, fromNewChat)
    const loose = parked()
    const fromLoose = parked()
    acted(chat({ featureId: loose }).id, fromLoose)
    const a = parked()
    const b = parked()
    acted(chat({ featureId: a }).id, b)
    acted(chat({ featureId: b }).id, a)
    createSessionRow(ctx, { featureId: loose, kind: 'chat', worktreePath: repoPath })

    expect(await findEpicOriginsOnce(ctx)).toEqual({ ran: true, found: 0 })
    for (const id of [fromNewChat, loose, fromLoose, a, b]) expect(originOf(id)).toBeNull()
  })

  it('never changes a feature that has an epic or an origin already', async () => {
    const payments = chat({ projectId }).id
    const other = chat({ projectId }).id
    const refunds = seedFeature(ctx, projectId, { slug: 'refunds', chatId: payments }).id
    const member = parked({ chatId: other })
    const noted = parked({ startedInThreadId: other })
    const lead = chat({ featureId: refunds }).id
    acted(lead, member)
    acted(lead, noted)
    expect((await findEpicOriginsOnce(ctx)).found).toBe(0)
    expect(getFeatureRow(ctx, member)).toMatchObject({ chatId: other, startedInThreadId: null })
    expect(originOf(noted)).toBe(other)
  })

  it('believes the oldest chat that made it, and only lines that say made: not merged, not a broken one', async () => {
    const payments = chat({ projectId }, 1).id
    const other = chat({ projectId }, 2).id
    const refunds = seedFeature(ctx, projectId, { slug: 'refunds', chatId: payments }).id
    const dark = seedFeature(ctx, projectId, { slug: 'dark', chatId: other }).id
    const idea = parked()
    const merged = parked()
    const copy = chat({ featureId: dark }, 20).id
    acted(copy, idea)
    acted(copy, merged, 'merged')
    const made = chat({ featureId: refunds }, 10).id
    appendFileSync(threadLogPath(made), '{"i":1,"type":"feature_acted","featureId":"cut o\n')
    acted(made, idea)
    await findEpicOriginsOnce(ctx)
    expect(originOf(idea)).toBe(payments)
    expect(originOf(merged)).toBeNull()
  })

  it('tells the project once, and does not make a feature look just touched', async () => {
    const payments = epic()
    const ideas = [parked(), parked()]
    for (const id of ideas) acted(payments, id)
    const before = listFeatures(ctx, projectId).map((f) => f.lastActivityAt)
    await findEpicOriginsOnce(ctx)
    const told = ctx.db.select().from(events).where(eq(events.type, EPIC_ORIGINS_FOUND)).all()
    expect(told).toEqual([expect.objectContaining({ projectId, featureId: null, message: '2 older features reconnected to the epic they came from' })])
    expect(listFeatures(ctx, projectId).map((f) => f.lastActivityAt)).toEqual(before)
  })

  it('runs once per install, and doing it again would change nothing', async () => {
    const payments = epic()
    const idea = parked()
    acted(payments, idea)
    await findEpicOriginsOnce(ctx)
    expect(originOf(idea)).toBe(payments)

    const later = parked()
    acted(payments, later)
    expect(await findEpicOriginsOnce(ctx)).toEqual({ ran: false, found: 0 })
    expect(originOf(later)).toBeNull()

    // As after a crash before the marker: only what is still missing is written.
    rmSync(epicOriginsMarkerPath())
    expect(await findEpicOriginsOnce(ctx)).toEqual({ ran: true, found: 1 })
    expect(originOf(idea)).toBe(payments)
  })
})
