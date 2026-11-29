import { usageLimitWords } from '@runcastle/core'
import type { ThreadState } from '../../../lib/chat-thread'
import { Spinner, StatusDot, UsageLimitMark } from '../../../ui'

/**
 * "now", "4m", "3h", "2d" — or nothing for a thread with no time at all, which
 * would otherwise be aged from 1970 ("20754d").
 */
function ago(at: number, now = Date.now()): string {
  if (!(at > 0)) return ''
  const m = Math.round((now - at) / 60_000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`
}

/**
 * A thread's state as its mark (decision 14), the same on every list of
 * threads: a spinner while it works, a dot while it needs you, a still pause
 * while the usage limit holds it, nothing idle.
 */
export function ThreadStateMark({ state, limitUntil }: { state: ThreadState; limitUntil?: number | undefined }) {
  if (state === 'working') return <Spinner size="sm" />
  if (state === 'waiting') return <StatusDot tone="warning" label="Needs you" />
  if (limitUntil !== undefined) return <UsageLimitMark size={12} />
  return null
}

/**
 * A thread's state in words: working, needs you, waiting for the usage limit
 * (with when it resumes), or how long it has been idle ('' when unknown).
 */
export function threadStateWords(state: ThreadState, updatedAt: number, now?: number, limitUntil?: number): string {
  if (state === 'waiting') return 'needs you'
  if (state === 'working') return 'working'
  if (limitUntil !== undefined) return usageLimitWords(limitUntil, 'long', now).toLowerCase()
  return ago(updatedAt, now)
}
