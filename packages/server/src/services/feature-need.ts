import type { Feature, Need } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { featureSessions } from '../launcher/sessions'
import { leadState, needLook, openAskNeed, questionsNeed, type LeadState } from '../threads/read'
import { agentHost } from '../threads/types'
import { hasActiveRun } from './repo'
import { waitsByFeature } from './waits'

/**
 * What a feature needs from the human (needs-you-is-the-agent-s-call decision
 * 12): the newest of its lead's wait, its workers' waits, an open
 * question box in any of its threads, and its lead's open pushed questions. `feature.list` and
 * `feature.get` carry it; the needs watcher (`need-watch.ts`) pings per chat.
 */

/** The threads whose asks count toward a feature's need. */
const ASK_KINDS = ['chat', 'side', 'worker'] as const

/**
 * The feature's one need, or null. Only a started feature can need anything.
 * `waits` is the feature's standing session waits when the caller already read
 * them (a list reads every feature's at once); read here when absent.
 */
/**
 * Whether something works on the feature (needs-you decision 15): its lead is
 * mid-turn or its background work runs, a round runs, or a worker of it has a
 * turn running. A worker that is only `working` by status, with no turn, does
 * not count: it reads idle.
 */
export function featureWorking(ctx: AppCtx, featureId: string, lead: LeadState = leadState(ctx, featureId)): boolean {
  if (lead.working || hasActiveRun(ctx, featureId)) return true
  const host = agentHost(ctx)
  return featureSessions(ctx, featureId, ['worker']).some((row) => host.isRunning(row.id) && !row.awaitingInput)
}

export function needOf(ctx: AppCtx, feature: Feature, waits?: readonly Need[]): Need | null {
  if (feature.status !== 'active') return null
  const own = waits ?? waitsByFeature(ctx, [feature.id]).get(feature.id) ?? []
  const sessions = featureSessions(ctx, feature.id, [...ASK_KINDS])
  const asks = sessions.map((row) => openAskNeed(ctx, row.id))
  // The lead's open pushed questions (questions-arrive-while-the-agent-works decision 5).
  const questions = sessions.filter((row) => row.kind === 'chat').map((row) => questionsNeed(row.id))
  return shownFirst([...own, ...asks, ...questions].map((need) => needLook(ctx, need)))
}

/**
 * The need a feature shows (dots-go-when-you-ve-seen-them decisions 10, 12):
 * one not seen and not busy first, then one seen, then one whose chat works;
 * the newest within each. So the row lights while any of its chats holds a
 * need the human has not opened, and clicking it opens that chat.
 */
function shownFirst(needs: readonly (Need | null)[]): Need | null {
  const rank = (n: Need) => (n.busy ? 2 : n.seen ? 1 : 0)
  let best: Need | null = null
  for (const need of needs) {
    if (!need) continue
    if (!best || rank(need) < rank(best) || (rank(need) === rank(best) && need.since > best.since)) best = need
  }
  return best
}
