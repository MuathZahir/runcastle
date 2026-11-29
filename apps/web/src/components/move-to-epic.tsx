import { epicIsOpen } from '@runcastle/core'
import { IconBranchFrom } from '../icons'
import { epicsFrom } from '../lib/feature-ui/epics'
import { useLivePoll } from '../lib/live'
import { useToast } from '../lib/toast'
import { trpc } from '../trpc'
import type { FeatureAction } from './FeatureActionsMenu'
import { EpicGlyph } from './SidebarEpics'

/** What the item needs of a feature: whether it has an epic, and whether it can still be started or followed. */
export interface MovableFeature {
  id: string
  chatId?: string | null | undefined
  status: string
}

/** The words of a greyed "Move to an epic" (decision 7). */
export const NO_OPEN_EPIC = 'No open epic to move it to'

/**
 * Whether a feature is offered "Move to an epic" (decisions 1, 8): it belongs
 * to no epic, and is a draft or in progress. The server holds the same rule.
 */
export function canMoveToEpic(f: MovableFeature): boolean {
  return !f.chatId && (f.status === 'draft' || f.status === 'active')
}

/**
 * The "⋯" menu's "Move to an epic" (`an-epic-can-take-a-feature-that-has-no-epic`
 * decisions 5, 7): a second list of the project's open epics, newest first,
 * the set the routing card offers (`epicIsOpen`). Picking one moves the feature
 * at once and names the epic in a toast; with none open the item is greyed.
 * `itemFor` is null for a feature that cannot move. A `projectId` not loaded
 * yet (the feature page's) reads nothing until it is.
 */
export function useMoveToEpic(projectId: string | undefined): { itemFor: (f: MovableFeature) => FeatureAction | null } {
  const utils = trpc.useUtils()
  const toast = useToast()
  // The keys the sidebar already polls, so the menu opens on cached lists.
  const poll = useLivePoll()
  const threadsQ = trpc.thread.list.useQuery({ projectId: projectId ?? '' }, { enabled: !!projectId, refetchInterval: poll })
  const featuresQ = trpc.feature.list.useQuery({ projectId: projectId ?? '' }, { enabled: !!projectId, refetchInterval: poll })
  const move = trpc.feature.moveToEpic.useMutation({
    onSuccess: async (res) => {
      toast.push(`Moved to ${res.epicName}`, 'success')
      await Promise.all([
        utils.feature.list.invalidate({ projectId }),
        utils.feature.get.invalidate({ id: res.featureId }),
        utils.thread.list.invalidate({ projectId }),
      ])
    },
    onError: (e) => toast.push(e.message),
  })

  const features = featuresQ.data ?? []
  const { epics } = epicsFrom(threadsQ.data ?? [], features, (t) => epicIsOpen(t, features))
  const open = [...epics].sort((a, b) => b.chat.updatedAt - a.chat.updatedAt)

  const itemFor = (f: MovableFeature): FeatureAction | null => {
    if (!canMoveToEpic(f)) return null
    return {
      key: 'move-to-epic',
      label: 'Move to an epic',
      icon: <IconBranchFrom />,
      disabled: !threadsQ.data || !featuresQ.data
        ? 'Loading epics…'
        : open.length === 0
          ? NO_OPEN_EPIC
          : move.isPending
            ? 'Moving…'
            : undefined,
      onSelect: () => {},
      submenu: open.map((e) => ({
        key: e.chat.id,
        label: e.chat.title,
        icon: <EpicGlyph small color={e.color} icon={e.icon} />,
        onSelect: () => move.mutate({ featureId: f.id, chatId: e.chat.id }),
      })),
    }
  }
  return { itemFor }
}
