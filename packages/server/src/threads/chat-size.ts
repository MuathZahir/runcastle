import { contextUsed, type SessionRow, type ThreadEvent } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { findLastThreadEvent } from './log'

/**
 * When a chat's own agent may compact it (chats-compact-only-at-the-size-you-set
 * decision 2): a feature lead or an orchestrator past half of the size its
 * chat compacts at by itself. Below that it gains little and loses detail.
 */

/** A chat past the line: its size, and the size it compacts at by itself. */
export interface ChatSize {
  used: number
  limit: number
}

/** The chat's size and limit; undefined when its agent never compacts it, or no size was reported since the last compaction. */
export function chatSize(ctx: AppCtx, row: Pick<SessionRow, 'id' | 'kind' | 'featureId'>): ChatSize | undefined {
  if (!(row.kind === 'project' || (row.kind === 'chat' && row.featureId))) return undefined
  const last = findLastThreadEvent(row.id, isSizeEvent)
  const used = last && contextUsed([last])
  if (last?.type !== 'usage' || used === undefined) return undefined
  // A setting of 0 leaves the runtime's own ceiling, which is about the model's whole window.
  const set = ctx.config.chatCompactTokens
  const window = last.context.size
  return { used, limit: set > 0 ? (window > 0 ? Math.min(set, window) : set) : window }
}

const isSizeEvent = (e: ThreadEvent): boolean => e.type === 'usage' || e.type === 'compacted' || e.type === 'rewound'

export const mayCompact = ({ used, limit }: ChatSize): boolean => limit > 0 && used > limit / 2

export const tokensK = (n: number): string => `${Math.round(n / 1000)}k`

/** The chats whose agent was told its size this turn. */
const told = new Set<string>()

/** The size line a turn opens with, once the agent may compact. */
export function sizeAtTurnStart(ctx: AppCtx, row: SessionRow): string | undefined {
  told.delete(row.id)
  return sizeMidTurn(ctx, row)
}

/** The size line for a chat that grew past the line inside a turn, told once a turn. */
export function sizeMidTurn(ctx: AppCtx, row: SessionRow): string | undefined {
  if (told.has(row.id)) return undefined
  const size = chatSize(ctx, row)
  if (!size || !mayCompact(size)) return undefined
  told.add(row.id)
  return (
    `[runcastle] This chat holds about ${tokensK(size.used)} tokens and compacts by itself near ${tokensK(size.limit)}, wherever you are then. ` +
    'When a piece of work is finished and written down, call compact_chat; never in the middle of one.'
  )
}

/** The chat was compacted: its size is news again. */
export function forgetSizeTold(threadId: string): void {
  told.delete(threadId)
}
