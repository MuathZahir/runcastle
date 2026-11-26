import { rmSync } from 'node:fs'
import type { SessionRow } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { and, eq, or } from 'drizzle-orm'
import { features, sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { clearSentMemory } from '../mcp/sent-memory'
import { endSession } from '../pty/end-session'
import { chatNameOf } from '../threads/chat-name'
import { agentHost } from '../threads/types'
import { requireUnblocked } from './epic-close'
import { emitProject, latestEventTs } from './events'
import { deleteFeature } from './features'
import { dropGathering } from './orchestrator-notify'

/**
 * Deleting epics (docs/features/close-and-delete-epics, decisions 2, 9): the
 * chat is gone for good. Its parked drafts and archived features go with it,
 * each as `deleteFeature` deletes one; its shipped features stay in the
 * project's history, with no epic.
 */

/** The event a deleted epic leaves, on its project's stream (its own rows are gone). */
export const THREAD_DELETED = 'thread.deleted'

/**
 * Whether one of the epic's features goes with it: a draft, or an archived
 * feature that never shipped. A feature that shipped and was archived after
 * stays, as a shipped one does: it is the project's history.
 */
function goesWithEpic(ctx: AppCtx, f: { id: string; status: string }): boolean {
  if (f.status === 'draft') return true
  return f.status === 'archived' && latestEventTs(ctx, f.id, 'feature.shipped') === undefined
}

/** The epic's rows: its own, and any older row of the same terminal-era conversation. */
function epicRowIds(ctx: AppCtx, row: SessionRow): string[] {
  const same = row.ccSessionId
    ? and(eq(sessions.projectId, row.projectId as string), eq(sessions.kind, 'project'), eq(sessions.ccSessionId, row.ccSessionId))
    : undefined
  return ctx.db
    .select({ id: sessions.id })
    .from(sessions)
    .where(same ? or(eq(sessions.id, row.id), same) : eq(sessions.id, row.id))
    .all()
    .map((r) => r.id)
}

/**
 * Delete epics for good (decision 2). Refused, with nothing deleted, while any
 * of them is blocked (decision 7). For each: its agent is stopped (which drops
 * its usage-limit wake) and its session ended; its drafts and never-shipped
 * archived features are deleted; then, in one transaction for them all, its
 * shipped features lose their epic, `thread.deleted` is emitted and its rows
 * are deleted; last, what the server held for it in memory and its
 * `~/.runcastle/sessions/<id>/` folder (its log among it) go.
 *
 * The feature deletes do git work, which no database transaction can hold, so
 * they run before it, as `deleteFeature` does its own.
 */
export async function deleteEpics(ctx: AppCtx, ids: readonly string[]): Promise<{ deleted: string[] }> {
  const rows = requireUnblocked(ctx, [...new Set(ids)], 'delete')
  const host = agentHost(ctx)
  for (const row of rows) {
    await host.stop(row.id, 'archived')
    if (row.status !== 'ended') endSession(ctx, row.id, 'the epic was deleted')
    const own = ctx.db.select({ id: features.id, status: features.status }).from(features).where(eq(features.chatId, row.id)).all()
    for (const f of own) if (goesWithEpic(ctx, f)) await deleteFeature(ctx, f.id)
  }

  const gone: string[] = []
  ctx.db.transaction(() => {
    for (const row of rows) {
      const name = chatNameOf(ctx, row.id)
      ctx.db.update(features).set({ chatId: null }).where(eq(features.chatId, row.id)).run()
      ctx.db.update(features).set({ startedInThreadId: null }).where(eq(features.startedInThreadId, row.id)).run()
      emitProject(ctx, row.projectId as string, {
        type: THREAD_DELETED,
        message: `the epic "${name}" was deleted`,
        data: { sessionId: row.id, name },
      })
      const rowIds = epicRowIds(ctx, row)
      for (const id of rowIds) ctx.db.delete(sessions).where(eq(sessions.id, id)).run()
      gone.push(...rowIds)
    }
  })

  for (const id of gone) {
    clearSentMemory(id)
    dropGathering(id)
    try {
      rmSync(sessionDir(id), { recursive: true, force: true })
    } catch {
      // best-effort, as deleteFeature's: a stray folder is harmless once its rows are gone
    }
  }
  return { deleted: rows.map((r) => r.id) }
}
