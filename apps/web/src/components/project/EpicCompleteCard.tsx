import type { FeatureListItem } from '../../lib/api'
import type { ThreadEntry } from '../../lib/chat-thread'
import { EpicCompleteOffer } from '../chat/thread/EpicClose'
import { featuresOf, type useEpicActions } from '../epic-actions'
import { useEpicPullRequest } from './EpicPullRequest'

/**
 * The Complete card, wired: Complete epic, and where the project can open one,
 * "Open pull request…" (open-a-pull-request-instead-of-merging decision 1).
 * A request opened from here completes the epic when it merges, so while it is
 * open the card says that in place of its buttons.
 */
export function EpicCompleteCard({
  projectId,
  chat,
  features,
  actions,
}: {
  projectId: string
  chat: ThreadEntry
  features: readonly FeatureListItem[]
  actions: ReturnType<typeof useEpicActions>
}) {
  const pr = useEpicPullRequest(projectId, chat)
  const own = featuresOf(chat.id, features)
  const shipped = own.filter((f) => f.status === 'shipped').sort((a, b) => b.lastActivityAt - a.lastActivityAt)
  const busy = actions.completing || chat.busy?.kind === 'merging'
  return (
    <>
      <EpicCompleteOffer
        epic={{ title: chat.title, color: chat.color ?? null, icon: chat.icon ?? null }}
        shipped={shipped.length}
        drafts={own.filter((f) => f.status === 'draft').length}
        startedAt={chat.createdAt}
        recent={shipped.slice(0, 3).map((f) => ({ title: f.title, mergedAt: f.lastActivityAt }))}
        offMain={chat.featuresOffMain ?? 0}
        base={pr.base}
        busy={busy}
        {...(pr.request ? { pullRequest: pr.request } : {})}
        {...(pr.offered && !pr.request && !busy && !chat.baseBranchGone ? { onOpenPullRequest: () => pr.ask(true) } : {})}
        onComplete={() => actions.complete([chat.id])}
        onLater={() => actions.dismissOffer(chat.id)}
      />
      {pr.dialog}
    </>
  )
}
