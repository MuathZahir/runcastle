import { epicBlockedReason, FEATURE_NEEDS_YOU, type NeedsYouData, READY_TO_COMPLETE_WHY, type SessionRow } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { features, sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { chatNameOf } from '../threads/chat-name'
import { NEW_CHAT_ENDED } from '../threads/launch'
import { closeOfferNeed, threadListWorking } from '../threads/read'
import { agentHost } from '../threads/types'
import { mergeEpicToMain, removeEpicBranch, requireEpicRow } from './epic-branch'
import { type EpicParked, epicParked } from './epic-siblings'
import { emitForSession } from './events'
import { uncommittedPaths, truncatedFileList, type EpicMainMerge } from './git'
import { refuseWhileRequestOpen } from './pull-request-rows'
import { clearWait } from './waits'
import { cleanUpInBackground } from './busy'

export { requireEpicRow } from './epic-branch'

/**
 * An epic's lifecycle (docs/features/close-and-delete-epics, decisions 1, 7, 8;
 * docs/features/an-epic-has-its-own-branch, decisions 8, 9): Complete merges
 * what is left of the epic's branch to main, closes the epic (`closedAt`: its
 * Completed state) and removes the branch and its folder; Archive hides it and
 * keeps everything. Writing in either, or starting one of its drafts, brings it
 * back. Each change here is one code path the menu, the selection bar and the
 * Complete card all call, and each emits its event.
 */

/** The event an epic being completed leaves. */
export const THREAD_COMPLETED = 'thread.completed'
/** The event an epic being opened again leaves. */
export const THREAD_REOPENED = 'thread.reopened'
/** The event an epic being archived leaves. */
export const THREAD_ARCHIVED = 'thread.archived'
/** The event an archived epic coming back leaves. */
export const THREAD_UNARCHIVED = 'thread.unarchived'
/** The event the epic's agent offering to complete it leaves. */
export const THREAD_CLOSE_OFFERED = 'thread.close_offered'
/** The event the human's "Not now" on that offer leaves. */
export const THREAD_CLOSE_OFFER_DISMISSED = 'thread.close_offer_dismissed'

/** The statuses of the features cut from the epic. */
function ownStatuses(ctx: AppCtx, id: string): { status: string }[] {
  return ctx.db.select({ status: features.status }).from(features).where(eq(features.chatId, id)).all()
}

/**
 * Why the epic cannot be completed or archived now (decision 7), or null: one
 * of its features in progress, or its own agent working, as the thread list's
 * `state === 'working'` reads it. Core's {@link epicBlockedReason} words it, as the web's.
 */
export function epicBlocked(ctx: AppCtx, id: string): string | null {
  return epicBlockedReason({ working: threadListWorking(ctx, id), features: ownStatuses(ctx, id) })
}

/**
 * Why the epic's own agent may not offer to complete it now: completed or
 * archived already, or one of its features in progress. Its agent works while
 * it calls, so the working half of {@link epicBlocked} is left out.
 */
export function offerBlocked(ctx: AppCtx, row: SessionRow): string | null {
  if (row.closedAt !== undefined) return 'this epic is completed already'
  return epicBlockedReason({ working: false, features: ownStatuses(ctx, row.id) })
}

/** The refusal for a blocked epic, its name and the reason, as the web's toast shows it. */
function refusal(ctx: AppCtx, verb: string, id: string, reason: string): GateError {
  return new GateError(`Cannot ${verb} "${chatNameOf(ctx, id)}": ${reason}.`)
}

/** Refuse unless every epic in `ids` may be completed or archived now; their rows. */
export function requireUnblocked(ctx: AppCtx, ids: readonly string[], verb: 'complete' | 'archive'): SessionRow[] {
  return ids.map((id) => {
    const row = requireEpicRow(ctx, id)
    const blocked = epicBlocked(ctx, id)
    if (blocked) throw refusal(ctx, verb, id, blocked)
    return row
  })
}

/** What Complete answers: the epics it completed, or the first one whose merge to main was refused, and why. */
export type CompleteResult =
  | { ok: true; completed: string[] }
  | ({ completed: string[]; threadId: string } & Extract<EpicMainMerge, { ok: false }>)

/**
 * Complete epics (decision 8), from an epic's menu, the All epics selection
 * bar or the Complete card. Refused, with none completed, while any is blocked
 * (decision 7). Then one at a time: an epic whose folder holds uncommitted
 * files is refused (they would go with the folder); "Merge to main" sends what
 * its branch has that main lacks (nothing to merge is no step); a refused merge
 * refuses it, closing nothing, and stops there. A merged epic is closed (its
 * waits cleared, its offer dropped, `thread.completed`), its agent stopped, and
 * its branch and folder removed. A completed epic stays completed, saying nothing.
 */
export async function completeEpics(ctx: AppCtx, ids: readonly string[]): Promise<CompleteResult> {
  const rows = requireUnblocked(ctx, [...new Set(ids)], 'complete')
  // An open pull request has taken an epic's work over: refused before any of them is touched.
  for (const row of rows) if (row.closedAt === undefined) refuseWhileRequestOpen(ctx, row.id)
  const completed: string[] = []
  for (const row of rows) {
    if (row.closedAt !== undefined) continue
    const dirty = row.epicBranch ? await folderDirt(row) : []
    if (dirty.length > 0) {
      return {
        ok: false,
        kind: 'dirty',
        target: '',
        files: dirty,
        message: `The epic's folder has ${dirty.length} uncommitted file(s): ${truncatedFileList(dirty)}. Ask the epic to commit them first.`,
        threadId: row.id,
        completed,
      }
    }
    const merged = await mergeEpicToMain(ctx, row.id)
    if (!merged.ok) return { ...merged, threadId: row.id, completed }
    closeMergedEpic(ctx, row)
    completed.push(row.id)
  }
  return { ok: true, completed }
}

/**
 * Close an epic whose work is on its base: completed (`thread.completed`), and
 * after the answer (merge-answers-right-away decision 7) its agent stopped,
 * then its folder and branch removed. Complete ends here, and so does a pull
 * request opened from Complete once it merges on GitHub.
 */
export function closeMergedEpic(ctx: AppCtx, row: SessionRow): void {
  markCompleted(ctx, row)
  void cleanUpInBackground(ctx, { threadId: row.id }, [
    { step: 'Stopping its agent…', run: () => agentHost(ctx).stop(row.id, 'idle') },
    { step: 'Removing its folder and branch…', run: () => removeEpicBranch(ctx, row.id) },
  ])
}

/** The uncommitted files in the epic's own folder; none when it has no folder (it sits elsewhere). */
export async function folderDirt(row: SessionRow): Promise<string[]> {
  if (!row.worktreePath.includes('__epic-')) return []
  try {
    return await uncommittedPaths(row.worktreePath)
  } catch {
    return []
  }
}

/** Close the epic as completed: its waits cleared, its offer dropped. Emits `thread.completed`. */
function markCompleted(ctx: AppCtx, row: SessionRow): void {
  clearWait(ctx, row.id, 'closed')
  const at = Date.now()
  ctx.db.update(sessions).set({ closedAt: at, closeOfferedAt: null }).where(eq(sessions.id, row.id)).run()
  emitForSession(ctx, row, {
    type: THREAD_COMPLETED,
    message: `the epic "${chatNameOf(ctx, row.id)}" was completed`,
    data: { sessionId: row.id, closedAt: at },
  })
}

/** Open a completed epic again ("Reopen"). Emits `thread.reopened`; an open epic is left as it is. Its branch is cut again at its next launch. */
export function reopenEpic(ctx: AppCtx, id: string): void {
  const row = requireEpicRow(ctx, id)
  if (row.newChatEndedAt !== undefined) throw new GateError(NEW_CHAT_ENDED)
  if (row.closedAt === undefined) return
  ctx.db.update(sessions).set({ closedAt: null }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_REOPENED,
    message: `the epic "${chatNameOf(ctx, id)}" was opened again`,
    data: { sessionId: id },
  })
}

/**
 * Archive epics (decision 9): hidden from the sidebar and from routing, listed
 * under the All epics page's Archived tab. Their branch, folder, features,
 * drafts and chat are untouched. Refused, with none archived, while any is
 * blocked. Emits `thread.archived` for each; an archived epic stays as it is.
 */
export function archiveEpics(ctx: AppCtx, ids: readonly string[]): { archived: string[] } {
  const rows = requireUnblocked(ctx, [...new Set(ids)], 'archive')
  const archived: string[] = []
  ctx.db.transaction(() => {
    for (const row of rows) {
      if (row.archivedAt !== undefined) continue
      clearWait(ctx, row.id, 'closed')
      const at = Date.now()
      ctx.db.update(sessions).set({ archivedAt: at }).where(eq(sessions.id, row.id)).run()
      emitForSession(ctx, row, {
        type: THREAD_ARCHIVED,
        message: `the epic "${chatNameOf(ctx, row.id)}" was archived`,
        data: { sessionId: row.id, archivedAt: at },
      })
      archived.push(row.id)
    }
  })
  return { archived }
}

/** Bring archived epics back ("Unarchive"): to the sidebar, where they can be merged or completed. Emits `thread.unarchived`. */
export function unarchiveEpics(ctx: AppCtx, ids: readonly string[]): { unarchived: string[] } {
  const rows = [...new Set(ids)].map((id) => requireEpicRow(ctx, id))
  if (rows.some((row) => row.newChatEndedAt !== undefined)) throw new GateError(NEW_CHAT_ENDED)
  const unarchived: string[] = []
  for (const row of rows) {
    if (row.archivedAt === undefined) continue
    ctx.db.update(sessions).set({ archivedAt: null }).where(eq(sessions.id, row.id)).run()
    emitForSession(ctx, row, {
      type: THREAD_UNARCHIVED,
      message: `the epic "${chatNameOf(ctx, row.id)}" was unarchived`,
      data: { sessionId: row.id },
    })
    unarchived.push(row.id)
  }
  return { unarchived }
}

/**
 * Bring the chat back when it is a completed or archived epic; anything else
 * is left alone. For the paths that do so by themselves: the human writing in
 * it, one of its drafts starting.
 */
export function reopenIfClosed(ctx: AppCtx, id: string | null | undefined): void {
  if (!id) return
  const row = getSessionRow(ctx, id)
  if (row?.kind !== 'project' || row.newChatEndedAt !== undefined) return
  if (row.archivedAt !== undefined) unarchiveEpics(ctx, [id])
  if (row.closedAt !== undefined) reopenEpic(ctx, id)
}

/**
 * The epic's agent offers to complete it (`offer_close_epic`, decision 8 of
 * close-and-delete-epics; the card is Complete's): refused while it is
 * completed or one of its features is in progress. Parked features do not
 * refuse it; they come back as `notBuilt`. Emits
 * `thread.close_offered`; the web draws the card while the offer stands. Pings
 * the human too (`feature.needs_you`), unless an offer they have not opened
 * stands already: one offer made twice is one ping
 * (a-finished-epic-shows-on-the-project-rail decision 4).
 */
export function offerCloseEpic(ctx: AppCtx, id: string): { offeredAt: number; notBuilt: EpicParked[] } {
  const row = requireEpicRow(ctx, id)
  const blocked = offerBlocked(ctx, row)
  if (blocked) throw new GateError(`You cannot offer to complete this epic: ${blocked}.`)
  const standing = closeOfferNeed(ctx, row)
  const at = Date.now()
  ctx.db.update(sessions).set({ closeOfferedAt: at }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_CLOSE_OFFERED,
    message: `the epic "${chatNameOf(ctx, id)}" offered to complete`,
    data: { sessionId: id, offeredAt: at },
  })
  if (!standing || standing.seen) {
    const data: NeedsYouData = { why: READY_TO_COMPLETE_WHY, threadId: id, by: 'agent', featureId: null }
    emitForSession(ctx, row, { type: FEATURE_NEEDS_YOU, message: `needs you · ${READY_TO_COMPLETE_WHY}`, data })
  }
  return { offeredAt: at, notBuilt: epicParked(ctx, id) }
}

/** The human's "Not now" on the Complete offer. Emits `thread.close_offer_dismissed`. */
export function dismissCloseOffer(ctx: AppCtx, id: string): void {
  const row = requireEpicRow(ctx, id)
  const at = Date.now()
  ctx.db.update(sessions).set({ closeOfferDismissedAt: at }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_CLOSE_OFFER_DISMISSED,
    message: `the human set aside the offer to complete "${chatNameOf(ctx, id)}"`,
    data: { sessionId: id },
  })
}
