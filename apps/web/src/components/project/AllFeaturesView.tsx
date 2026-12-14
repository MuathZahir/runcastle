import { trpc } from '../../trpc'
import { useLivePoll } from '../../lib/live'
import { backInApp } from '../../lib/use-history-sync'
import { useIsPhone } from '../../lib/use-phone'
import type { FeatureShelf } from '../../lib/routes'
import { useFeatureRowActions } from '../feature-row-actions'
import { PhoneChatBar } from '../phone/PhoneChatBar'
import { AllFeaturesPage } from './AllFeaturesPage'

/**
 * The All features page as the shell mounts it (epics-hold-their-own-work
 * decisions 2, 5, 7): the project's feature list and its epics — the same
 * queries the sidebar polls, so no second fetch — and each row's "…" menu, the
 * one the shelf rows had. The shelf and the epic are the shell's, so the
 * address names them; on a phone a bar with Back sits over the page.
 */
export function AllFeaturesView({
  projectId,
  shelf,
  epicId,
  onChange,
  onOpen,
  onOpenEpic,
  onDeleted,
  onBackToList,
}: {
  projectId: string
  shelf: FeatureShelf
  epicId: string | null
  /** A new shelf or epic: the shell moves the address. */
  onChange: (page: { shelf: FeatureShelf; epicId: string | null }) => void
  onOpen: (featureId: string) => void
  /** The name over a Backlog group: that epic's chat. */
  onOpenEpic: (chatId: string) => void
  /** A row's Delete… went through. */
  onDeleted?: (featureId: string) => void
  /** The phone bar's Back when there is no entry of ours behind it: the list. */
  onBackToList?: () => void
}) {
  const poll = useLivePoll()
  const list = trpc.feature.list.useQuery({ projectId }, { refetchInterval: poll })
  const chats = trpc.thread.list.useQuery({ projectId }, { refetchInterval: poll }).data
  const phone = useIsPhone()
  const { actionsFor, dialog } = useFeatureRowActions({ projectId, ...(onDeleted ? { onDeleted } : {}) })
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {phone && <PhoneChatBar title="All features" onBack={() => backInApp(() => onBackToList?.())} />}
      <AllFeaturesPage
        features={list.data ?? []}
        chats={chats ?? []}
        pending={list.isPending}
        shelf={shelf}
        onShelf={(next) => onChange({ shelf: next, epicId })}
        epicId={epicId}
        onEpic={(next) => onChange({ shelf, epicId: next })}
        onOpen={onOpen}
        onOpenEpic={onOpenEpic}
        // A phone row is the whole door: no hover menu (phone decision 1).
        {...(phone ? {} : { actionsFor })}
      />
      {dialog}
    </section>
  )
}
