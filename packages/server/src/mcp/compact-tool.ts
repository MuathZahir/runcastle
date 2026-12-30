import type { SessionRow } from '@runcastle/core'
import * as z from 'zod'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { chatSize, mayCompact, tokensK } from '../threads/chat-size'
import { agentHost } from '../threads/types'

/** `compact_chat` (chats-compact-only-at-the-size-you-set decision 2): an agent compacts its own chat at a milestone. */

export const COMPACT_CHAT_DESCRIPTION =
  'Compact this chat as your turn ends. For a milestone: a piece of work is finished, committed or written down, and what comes next ' +
  'needs little of the detail behind it. Never in the middle of one. Refused while the chat is small; runcastle tells you when it is not. ' +
  'End your turn after; with `next`, runcastle has you carry on.'

export const COMPACT_CHAT_INPUT = {
  keep: z.string().trim().min(1).describe('What the summary must keep: what is decided, open or found but not written down.'),
  next: z.string().trim().min(1).optional().describe('What you go on with after. Leave out when you wait on someone.'),
}

export function toolCompactChat(ctx: AppCtx, session: SessionRow, input: { keep: string; next?: string }): { ok: true; compacts: string } {
  const size = chatSize(ctx, session)
  if (!size) throw new GateError('this chat’s size is not known yet, so there is nothing to compact')
  if (!mayCompact(size)) {
    throw new GateError(`this chat holds about ${tokensK(size.used)} tokens; compacting is for one past ${tokensK(size.limit / 2)}. Carry on.`)
  }
  agentHost(ctx).compactAtTurnEnd(session.id, input)
  return { ok: true, compacts: 'as this turn ends: end it now' }
}
