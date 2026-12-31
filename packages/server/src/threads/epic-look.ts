import {
  type EpicColor,
  type EpicIconId,
  leastUsedEpicColor,
  type SessionRow,
  type ThreadEntry,
} from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError, NotFoundError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { emitForSession } from '../services/events'
import { listThreads } from './read'

/**
 * An epic's look on the server (docs/features/epics-that-look-alive): the
 * colour a new project chat takes, the human's pick, and the orchestrator's
 * icon. Stored on the chat's session row; every change emits an event, which
 * invalidates the thread lists at once.
 */

/**
 * Whether the sidebar lists an epic now, as the web's `threadIsActive` reads it:
 * an open epic always is, until it is completed or archived
 * (an-open-epic-stays-in-the-sidebar-until-you-close-it decision 1). Completed
 * ones show only while in front, which only the browser knows, so never here.
 */
export function epicIsListed(thread: Pick<ThreadEntry, 'closedAt' | 'archivedAt'>): boolean {
  return thread.closedAt === undefined && thread.archivedAt === undefined
}

/**
 * The colour a project's new chat takes when its row is created (decision 2):
 * the one least used among the project's epics listed now
 * ({@link epicIsListed}), ties broken by the palette's order.
 */
export function newEpicColor(ctx: AppCtx, projectId: string): EpicColor {
  const taken = listThreads(ctx, { projectId })
    .filter((t) => t.role === 'project' && !t.orchestrator && epicIsListed(t))
    .map((t) => t.color)
  return leastUsedEpicColor(taken)
}

/** Stamp a fresh project chat's colour. Called right after its row is created; never again by itself. */
export function assignEpicColor(ctx: AppCtx, row: SessionRow): SessionRow {
  if (row.kind !== 'project' || !row.projectId || row.epicColor || row.orchestrator) return row
  const color = newEpicColor(ctx, row.projectId)
  ctx.db.update(sessions).set({ epicColor: color }).where(eq(sessions.id, row.id)).run()
  return { ...row, epicColor: color }
}

function epicRow(ctx: AppCtx, threadId: string): SessionRow {
  const row = getSessionRow(ctx, threadId)
  if (!row) throw new NotFoundError(`thread ${threadId} not found`)
  if (row.kind !== 'project' || row.orchestrator) throw new GateError('only an epic (a project chat) has a colour and an icon')
  return row
}

/**
 * The human's pick in "Colour and icon…" (decision 3): sets the colour, the
 * icon, or both. An icon picked here is the human's: `name_epic` never changes
 * it again.
 */
export function setEpicLook(
  ctx: AppCtx,
  threadId: string,
  look: { color?: EpicColor; icon?: EpicIconId },
): Pick<ThreadEntry, 'color' | 'icon' | 'iconByHuman'> {
  const row = epicRow(ctx, threadId)
  const set = {
    ...(look.color ? { epicColor: look.color } : {}),
    ...(look.icon ? { epicIcon: look.icon, epicIconByHuman: true } : {}),
  }
  if (Object.keys(set).length === 0) throw new GateError('pick a colour or an icon')
  ctx.db.update(sessions).set(set).where(eq(sessions.id, row.id)).run()
  emitForSession(ctx, row, {
    type: 'session.epic_look_set',
    message: 'the human changed an epic’s colour or icon',
    data: { sessionId: row.id, ...look },
  })
  const color = look.color ?? row.epicColor
  const icon = look.icon ?? row.epicIcon
  return {
    ...(color ? { color } : {}),
    ...(icon ? { icon } : {}),
    ...(look.icon || row.epicIconByHuman ? { iconByHuman: true } : {}),
  }
}

/**
 * The orchestrator's icon (`name_epic`, decision 1): set unless the human
 * picked one. Answers whether it applied; emits when it did.
 */
export function writeEpicIcon(ctx: AppCtx, threadId: string, icon: EpicIconId): { applied: true } | { applied: false; humanIcon: EpicIconId | null } {
  const row = epicRow(ctx, threadId)
  if (row.epicIconByHuman) return { applied: false, humanIcon: row.epicIcon ?? null }
  ctx.db.update(sessions).set({ epicIcon: icon }).where(eq(sessions.id, row.id)).run()
  emitForSession(ctx, row, {
    type: 'session.epic_icon_named',
    message: 'the orchestrator picked its epic’s icon',
    data: { sessionId: row.id, icon },
  })
  return { applied: true }
}
