import { epicBlockedReason, type SessionRow } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { features, sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError, NotFoundError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { chatNameOf } from '../threads/chat-name'
import { threadListWorking } from '../threads/read'
import { emitForSession } from './events'
import { clearWait } from './waits'

/**
 * Closing an epic (docs/features/close-and-delete-epics, decisions 1, 7, 8):
 * one plain state on its session row. A closed epic leaves the sidebar and is
 * no target for new work; writing in it, or starting one of its drafts, opens
 * it again. Each change here is one code path the menu, the selection bar and
 * the close offer all call, and each emits its event.
 */

/** The event an epic being closed leaves. */
export const THREAD_CLOSED = 'thread.closed'
/** The event an epic being opened again leaves. */
export const THREAD_REOPENED = 'thread.reopened'
/** The event the epic's agent offering to close it leaves. */
export const THREAD_CLOSE_OFFERED = 'thread.close_offered'
/** The event the human's "Not now" on that offer leaves. */
export const THREAD_CLOSE_OFFER_DISMISSED = 'thread.close_offer_dismissed'

/** The epic's row; an unknown id or a chat that is no epic is the caller's mistake. */
export function requireEpicRow(ctx: AppCtx, id: string): SessionRow {
  const row = getSessionRow(ctx, id)
  if (!row) throw new NotFoundError(`no epic ${id}`)
  if (row.kind !== 'project' || !row.projectId) throw new GateError('only an epic (a project chat) can be closed, reopened or deleted')
  return row
}

/** The statuses of the features cut from the epic. */
function ownStatuses(ctx: AppCtx, id: string): { status: string }[] {
  return ctx.db.select({ status: features.status }).from(features).where(eq(features.chatId, id)).all()
}

/**
 * Why the epic cannot be closed or deleted now (decision 7), or null: one of
 * its features in progress, or its own agent working, as the thread list's
 * `state === 'working'` reads it. Core's {@link epicBlockedReason} words it, as the web's.
 */
export function epicBlocked(ctx: AppCtx, id: string): string | null {
  return epicBlockedReason({ working: threadListWorking(ctx, id), features: ownStatuses(ctx, id) })
}

/**
 * Why the epic's own agent may not offer to close it now: closed already, or
 * one of its features in progress. Its agent works while it calls, so the
 * working half of {@link epicBlocked} is left out.
 */
export function offerBlocked(ctx: AppCtx, row: SessionRow): string | null {
  if (row.closedAt !== undefined) return 'this epic is closed already'
  return epicBlockedReason({ working: false, features: ownStatuses(ctx, row.id) })
}

/** The refusal for a blocked epic, its name and the reason, as the web's toast shows it. */
function refusal(ctx: AppCtx, verb: string, id: string, reason: string): GateError {
  return new GateError(`Cannot ${verb} "${chatNameOf(ctx, id)}": ${reason}.`)
}

/** Refuse unless every epic in `ids` may be closed or deleted now; their rows. */
export function requireUnblocked(ctx: AppCtx, ids: readonly string[], verb: 'close' | 'delete'): SessionRow[] {
  return ids.map((id) => {
    const row = requireEpicRow(ctx, id)
    const blocked = epicBlocked(ctx, id)
    if (blocked) throw refusal(ctx, verb, id, blocked)
    return row
  })
}

/**
 * Close one epic (decision 1): refused while it is blocked (decision 7); it
 * clears what the epic waited on the human for, and drops a standing close
 * offer. Emits `thread.closed`. A closed epic stays closed, saying nothing.
 */
export function closeEpic(ctx: AppCtx, id: string): void {
  const [row] = requireUnblocked(ctx, [id], 'close')
  if (!row || row.closedAt !== undefined) return
  clearWait(ctx, id, 'closed')
  const at = Date.now()
  ctx.db.update(sessions).set({ closedAt: at, closeOfferedAt: null }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_CLOSED,
    message: `the epic "${chatNameOf(ctx, id)}" was closed`,
    data: { sessionId: id, closedAt: at },
  })
}

/** Close several epics at once (decision 3): every one is checked first, then all close in one transaction, one event each. */
export function closeEpics(ctx: AppCtx, ids: readonly string[]): void {
  requireUnblocked(ctx, ids, 'close')
  ctx.db.transaction(() => {
    for (const id of new Set(ids)) closeEpic(ctx, id)
  })
}

/** Open a closed epic again (decision 1). Emits `thread.reopened`; an open epic is left as it is. */
export function reopenEpic(ctx: AppCtx, id: string): void {
  const row = requireEpicRow(ctx, id)
  if (row.closedAt === undefined) return
  ctx.db.update(sessions).set({ closedAt: null }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_REOPENED,
    message: `the epic "${chatNameOf(ctx, id)}" was opened again`,
    data: { sessionId: id },
  })
}

/** Open the chat again when it is a closed epic; anything else is left alone. For the paths that reopen by themselves. */
export function reopenIfClosed(ctx: AppCtx, id: string | null | undefined): void {
  if (!id) return
  const row = getSessionRow(ctx, id)
  if (row?.kind === 'project' && row.closedAt !== undefined) reopenEpic(ctx, id)
}

/**
 * The epic's agent offers to close it (`offer_close_epic`, decision 8):
 * refused while it is closed or one of its features is in progress. Emits
 * `thread.close_offered`; the web draws the card while the offer stands.
 */
export function offerCloseEpic(ctx: AppCtx, id: string): { offeredAt: number } {
  const row = requireEpicRow(ctx, id)
  const blocked = offerBlocked(ctx, row)
  if (blocked) throw new GateError(`You cannot offer to close this epic: ${blocked}.`)
  const at = Date.now()
  ctx.db.update(sessions).set({ closeOfferedAt: at }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_CLOSE_OFFERED,
    message: `the epic "${chatNameOf(ctx, id)}" offered to close`,
    data: { sessionId: id, offeredAt: at },
  })
  return { offeredAt: at }
}

/** The human's "Not now" on the close offer (decision 8). Emits `thread.close_offer_dismissed`. */
export function dismissCloseOffer(ctx: AppCtx, id: string): void {
  const row = requireEpicRow(ctx, id)
  const at = Date.now()
  ctx.db.update(sessions).set({ closeOfferDismissedAt: at }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: THREAD_CLOSE_OFFER_DISMISSED,
    message: `the human set aside the offer to close "${chatNameOf(ctx, id)}"`,
    data: { sessionId: id },
  })
}
