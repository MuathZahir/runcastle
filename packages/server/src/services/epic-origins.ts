import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setImmediate as nextTick } from 'node:timers/promises'
import type { Feature } from '@runcastle/core'
import { epicOriginsMarkerPath } from '@runcastle/core/paths'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { features, sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { threadLogPath } from '../threads/log'
import { isEpic } from './epic-branch'
import { emitProject } from './events'

/**
 * Where a feature that belongs to no epic came from (a-backlog-you-can-see
 * decisions 1, 5): the epic it is grouped under in the backlog. Only a note,
 * kept in `startedInThreadId`: membership is `chatId`, which nothing here writes.
 */

/** The epic a feature belongs to, else the one it remembers; undefined when neither (a hidden New chat is no epic). */
export function epicOf(ctx: AppCtx, feature: Pick<Feature, 'chatId' | 'startedInThreadId'>): string | undefined {
  if (feature.chatId) return feature.chatId
  const from = feature.startedInThreadId
  return from && isEpic(ctx, from) ? from : undefined
}

/** The event a project gets when its old features were reconnected to their epics. */
export const EPIC_ORIGINS_FOUND = 'epic.origins_found'

export interface EpicOriginsResult {
  /** False when an earlier boot already did it. */
  ran: boolean
  /** Features that now remember their epic. */
  found: number
}

/**
 * Reconnect the features that were parked before their epic was remembered
 * (decision 5), once per install. The marker is written after the work, so a
 * crash midway runs it again; what was already written stays as it is.
 */
export async function findEpicOriginsOnce(ctx: AppCtx): Promise<EpicOriginsResult> {
  const marker = epicOriginsMarkerPath()
  if (existsSync(marker)) return { ran: false, found: 0 }
  const found = await findEpicOrigins(ctx)
  mkdirSync(dirname(marker), { recursive: true })
  writeFileSync(marker, `${JSON.stringify({ at: new Date().toISOString(), found })}\n`)
  return { ran: true, found }
}

/**
 * The reconnecting itself: every feature with neither an epic nor an origin
 * gets the epic of the chat that created it, read from the chats' own logs.
 * One event per project, not per feature: a feature's newest event is when it
 * last moved, and remembering its epic is no movement.
 */
async function findEpicOrigins(ctx: AppCtx): Promise<number> {
  const unlinked = ctx.db
    .select({ id: features.id, projectId: features.projectId })
    .from(features)
    .where(and(isNull(features.chatId), isNull(features.startedInThreadId)))
    .all()
  if (unlinked.length === 0) return 0

  const createdBy = await creatingSessions(ctx)
  const perProject = new Map<string, number>()
  for (const { id, projectId } of unlinked) {
    const epicId = originOf(ctx, id, projectId, createdBy)
    if (!epicId) continue
    const written = ctx.db
      .update(features)
      .set({ startedInThreadId: epicId })
      .where(and(eq(features.id, id), isNull(features.chatId), isNull(features.startedInThreadId)))
      .returning({ id: features.id })
      .all()
    if (written.length > 0) perProject.set(projectId, (perProject.get(projectId) ?? 0) + 1)
    await nextTick()
  }
  for (const [projectId, count] of perProject) {
    emitProject(ctx, projectId, {
      type: EPIC_ORIGINS_FOUND,
      message: `${count} older feature${count === 1 ? '' : 's'} reconnected to the epic ${count === 1 ? 'it' : 'they'} came from`,
      data: { count },
    })
  }
  return [...perProject.values()].reduce((sum, n) => sum + n, 0)
}

type Creator = Pick<typeof sessions.$inferSelect, 'id' | 'kind' | 'projectId' | 'featureId'>

/**
 * The epic a feature came from: the epic's own chat when that created it, else
 * the epic of the feature whose chat did, followed back through features that
 * have no epic themselves.
 */
function originOf(ctx: AppCtx, featureId: string, projectId: string, createdBy: Map<string, Creator>): string | undefined {
  const seen = new Set<string>()
  for (let at = featureId; !seen.has(at); ) {
    seen.add(at)
    const creator = createdBy.get(at)
    if (!creator) return undefined
    if (creator.kind === 'project') {
      return creator.projectId === projectId && isEpic(ctx, creator.id) ? creator.id : undefined
    }
    if (!creator.featureId) return undefined
    const source = ctx.db
      .select({ projectId: features.projectId, chatId: features.chatId, startedInThreadId: features.startedInThreadId })
      .from(features)
      .where(eq(features.id, creator.featureId))
      .get()
    if (!source || source.projectId !== projectId) return undefined
    const epicId = epicOf(ctx, source)
    if (epicId) return epicId
    at = creator.featureId
  }
  return undefined
}

/**
 * The session that created each feature, by feature id: the oldest one whose
 * log says so, since a side chat starts with a copy of its chat's log. A log
 * that is gone or unreadable says nothing.
 */
async function creatingSessions(ctx: AppCtx): Promise<Map<string, Creator>> {
  const rows = ctx.db
    .select({ id: sessions.id, kind: sessions.kind, projectId: sessions.projectId, featureId: sessions.featureId })
    .from(sessions)
    .orderBy(asc(sessions.createdAt))
    .all()
  const createdBy = new Map<string, Creator>()
  for (const row of rows) {
    const log = await readFile(threadLogPath(row.id)).catch(() => null)
    if (!log) continue
    for (const id of createdIn(log)) if (!createdBy.has(id)) createdBy.set(id, row)
    await nextTick()
  }
  return createdBy
}

/** How every "this chat acted on a feature" line of a log reads; inside a message's text its quotes are escaped. */
const FEATURE_ACTED = Buffer.from('"type":"feature_acted"')
const NEWLINE = 0x0a

/** The features a chat's log says it created or parked. Only the lines found by their bytes are parsed: logs run to many megabytes. */
function createdIn(log: Buffer): string[] {
  const ids: string[] = []
  for (let hit = log.indexOf(FEATURE_ACTED); hit !== -1; ) {
    const end = log.indexOf(NEWLINE, hit)
    const stop = end === -1 ? log.length : end
    const line = log.toString('utf8', log.lastIndexOf(NEWLINE, hit) + 1, stop)
    try {
      const e = JSON.parse(line) as { type?: unknown; action?: unknown; featureId?: unknown }
      const created = e.action === 'created' || e.action === 'parked'
      if (e.type === 'feature_acted' && created && typeof e.featureId === 'string') ids.push(e.featureId)
    } catch {
      // A line cut off by a crash: the rest of the log still counts.
    }
    hit = log.indexOf(FEATURE_ACTED, stop)
  }
  return ids
}
