import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_RUNTIME, liveEvents, openQuestions, type SessionRow, type ThreadEvent } from '@runcastle/core'
import { newChatsEndedMarkerPath } from '@runcastle/core/paths'
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { breathe, hasThreadLog, loadThreadLog } from '../threads/log'
import { givenNames, NEW_CHAT_NAME } from '../threads/naming'
import { threadEvents, threadQuestions, threadView } from '../threads/read'
import { agentHost, appendThreadEvent } from '../threads/types'
import { deriveTitle } from './conversations'
import { isEpic } from './epic-branch'
import { emitProject } from './events'
import { typedTexts } from './human-words'
import { addNote } from './project-notes'
import { allProjects, rowToSession } from './repo'
import { clearWait } from './waits'

/**
 * The one-off upgrade to one lasting orchestrator chat per project
 * (one-lasting-orchestrator-chat decision 7), run at boot once per install.
 * Every New chat that never went anywhere ends: it reads back as it was, takes
 * no more messages, and has no Reopen. What the human wrote in it becomes one
 * open project note, whole and in order. Epics and chats the human named stay
 * exactly as they are.
 *
 * Safe when stopped half way and safe to run twice: a chat's note and its end
 * are saved together, a chat already ended is only tidied, and the marker is
 * written last.
 */

/** The event a New chat's end leaves on its project. */
export const NEW_CHAT_WAS_ENDED = 'session.new_chat_ended'

export interface NewChatsEnded {
  /** False when an earlier start already did it. */
  ran: boolean
  ended: number
  notes: number
}

/** {@link endIdleNewChats}, once per install: the marker is written after the work, and only when none of it failed. */
export async function endIdleNewChatsOnce(ctx: AppCtx): Promise<NewChatsEnded> {
  const marker = newChatsEndedMarkerPath()
  if (existsSync(marker)) return { ran: false, ended: 0, notes: 0 }
  const { failed, ...done } = await endIdleNewChats(ctx)
  if (failed === 0) {
    mkdirSync(dirname(marker), { recursive: true })
    writeFileSync(marker, `${JSON.stringify({ at: new Date().toISOString(), ...done })}\n`)
  }
  return { ran: true, ...done }
}

/** End every New chat of every project that never went anywhere. One that fails says so, and the rest go on. */
export async function endIdleNewChats(ctx: AppCtx): Promise<{ ended: number; notes: number; failed: number }> {
  const done = { ended: 0, notes: 0, failed: 0 }
  const known = new Set(allProjects(ctx).map((p) => p.id))
  const rows = ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.kind, 'project'), eq(sessions.orchestrator, false), isNotNull(sessions.projectId)))
    .orderBy(asc(sessions.createdAt))
    .all()
    .map(rowToSession)
    .filter((row) => known.has(row.projectId as string))
  for (const chat of conversationsOf(rows)) {
    try {
      const open = chat.filter((row) => row.newChatEndedAt === undefined)
      if (open.length > 0) {
        for (const row of chat) await loadThreadLog(row.id)
        if (wentSomewhere(ctx, chat)) continue
        done.notes += end(ctx, chat) ? 1 : 0
        done.ended += 1
      }
      for (const row of chat) await tidy(ctx, row)
    } catch (err) {
      done.failed += 1
      console.error(`could not end the New chat ${chat[0]?.id}`, err)
    }
    await breathe()
  }
  return done
}

/** The rows by conversation: a chat from the terminal days has a row for each time it was opened again. */
function conversationsOf(rows: readonly SessionRow[]): SessionRow[][] {
  const chats = new Map<string, SessionRow[]>()
  for (const row of rows) {
    const key = row.ccSessionId ?? row.id
    chats.set(key, [...(chats.get(key) ?? []), row])
  }
  return [...chats.values()]
}

/** The chat's own account of itself: the row that logged it, else its newest, whose transcript reads back. */
const speaker = (chat: readonly SessionRow[]): SessionRow => (chat.findLast((r) => hasThreadLog(r.id)) ?? chat.at(-1)) as SessionRow

/** Whether the chat stays exactly as it is: an epic, one the human named, or one that opened an epic and has nothing left over. */
function wentSomewhere(ctx: AppCtx, chat: readonly SessionRow[]): boolean {
  if (chat.some((row) => isEpic(ctx, row.id))) return true
  const events = threadEvents(ctx, speaker(chat).id)
  if (chat.some((row) => humanNamed(row, events))) return true
  const openedEpic = events.some((e) => e.type === 'routing_done' && e.routed.some((r) => r.home.kind === 'new'))
  return openedEpic && unrouted(events).length === 0
}

/** Whether the human gave the chat its name: a rename in its log, or one on its row from before renames were logged. */
function humanNamed(row: SessionRow, events: readonly ThreadEvent[]): boolean {
  if (givenNames(events).renamed !== undefined) return true
  const title = row.title?.trim()
  // Names runcastle gave: an empty chat, a triage, and an old bug's (a command's own markup, a bracketed token).
  if (!title || title === NEW_CHAT_NAME || title === 'Untitled' || /^(?:\d+ open notes?$|<command-name>|\[(?:Image #|Request interrupted))/.test(title)) return false
  if (events.some((e) => e.type === 'title' && e.title === title)) return false
  // Its transcript is gone (Claude Code deletes old ones), so whose name it is cannot be told. Nobody can read or
  // carry on such a chat, and kept it would stand as a second chat to write in; ended, its name still lists it.
  if (events.length === 0) return false
  // A name runcastle made of the first message, whole or cut short, is not theirs.
  const said = typedTexts(events)
  const first = deriveTitle(said.map((text) => ({ role: 'user' as const, text })), row.runtime ?? DEFAULT_RUNTIME, row.kind)
  const cut = title.replace(/(?:…|\.\.\.)$/, '').trim()
  return !(first !== null && (said.find((t) => t.trim())?.replace(/\s+/g, ' ').trim().startsWith(cut) || first === title))
}

/**
 * What of the chat no card has sent on: everything after the last card that
 * was routed whole. One that failed part way put the rest back as a new card,
 * so its message still counts, all of it.
 */
function unrouted(events: readonly ThreadEvent[]): ThreadEvent[] {
  const live = liveEvents(events)
  let from = 0
  live.forEach((e, at) => {
    if (e.type !== 'routing_done' || e.routed.length === 0) return
    const next = live.slice(at + 1).find((n) => n.type === 'routing_proposed' || (n.type === 'prompt' && n.source === 'human'))
    if (next?.type !== 'routing_proposed') from = at + 1
  })
  return live.slice(from).filter((e) => e.type === 'prompt' || e.type === 'question_answered')
}

/** End the chat and save what the human wrote in it, both or neither. Returns whether there was a note to save. */
function end(ctx: AppCtx, chat: readonly SessionRow[]): boolean {
  const { projectId, id } = speaker(chat)
  // One the human closed or archived is finished with: its words stay in it, readable, and make no work.
  const finished = chat.some((row) => row.closedAt !== undefined || row.archivedAt !== undefined)
  const words = finished ? '' : typedTexts(unrouted(threadEvents(ctx, id))).join('\n\n').trim()
  ctx.db.transaction(() => {
    const note = words ? addNote(ctx, projectId as string, words) : null
    const at = Date.now()
    for (const row of chat) {
      ctx.db
        .update(sessions)
        .set({ newChatEndedAt: at, closedAt: row.closedAt ?? at, limitWakeAt: null })
        .where(eq(sessions.id, row.id))
        .run()
    }
    emitProject(ctx, projectId as string, {
      type: NEW_CHAT_WAS_ENDED,
      message: note
        ? 'a New chat that never became work has ended; what you wrote in it is a note now'
        : 'a New chat that never became work has ended',
      data: { sessionId: id, ...(note ? { noteId: note.id } : {}) },
    })
  })
  return words !== ''
}

/** Leave nothing in an ended chat waiting on the human: its card and questions are taken back, its agent stopped. */
async function tidy(ctx: AppCtx, row: SessionRow): Promise<void> {
  clearWait(ctx, row.id, 'closed')
  if (agentHost(ctx).isRunning(row.id)) await agentHost(ctx).stop(row.id, 'archived')
  if (!hasThreadLog(row.id)) return
  const { routing } = threadView(ctx, row.id)
  // Closed with nothing routed: the card goes, and no piece of it went anywhere.
  if (routing) appendThreadEvent(row.id, { type: 'routing_done', routingId: routing.routingId, routed: [] })
  for (const q of openQuestions(threadQuestions(row.id))) {
    appendThreadEvent(row.id, { type: 'question_removed', id: q.id, reason: 'This chat has ended.' })
  }
}
