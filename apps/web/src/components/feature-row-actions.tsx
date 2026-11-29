import { useState, type ReactNode, type RefObject } from 'react'
import { trpc } from '../trpc'
import { useToast } from '../lib/toast'
import type { FeatureListItem } from '../lib/api'
import { pathFor } from '../lib/routes'
import type { FeatureAction } from './FeatureActionsMenu'
import { DeleteFeatureDialog } from './DeleteFeatureDialog'
import { copyText } from './workspace/copy-text'
import { useMoveToEpic } from './move-to-epic'

/**
 * A feature row's "…" menu — Copy link, Move to an epic, Archive or Unarchive, Delete… — and
 * the confirm dialog Delete opens. One builder for every list of feature rows:
 * the sidebar's epics and the All features page (epics-hold-their-own-work
 * decision 7, the menu the shelf rows had). Render `dialog` beside the rows.
 * `onDeleted` runs after the server deleted one, with its id.
 */
export function useFeatureRowActions({
  projectId,
  onDeleted,
}: {
  projectId: string
  onDeleted?: (featureId: string) => void
}): { actionsFor: (f: FeatureListItem) => FeatureAction[]; dialog: ReactNode } {
  const utils = trpc.useUtils()
  const toast = useToast()
  const [pendingDelete, setPendingDelete] = useState<{
    feature: FeatureListItem
    returnFocusRef: RefObject<HTMLButtonElement | null>
  } | null>(null)

  const moveToEpic = useMoveToEpic(projectId)
  const invalidate = () => void utils.feature.list.invalidate()
  const archive = trpc.feature.archive.useMutation({
    onSuccess: invalidate,
    onError: (e) => toast.push(e.message),
  })
  const unarchive = trpc.feature.unarchive.useMutation({
    onSuccess: invalidate,
    onError: (e) => toast.push(e.message),
  })
  const del = trpc.feature.delete.useMutation({
    onSuccess: (_res, vars) => {
      invalidate()
      onDeleted?.(vars.featureId)
      setPendingDelete(null)
    },
    onError: (e) => toast.push(e.message),
  })

  const actionsFor = (f: FeatureListItem): FeatureAction[] => {
    const actions: FeatureAction[] = [
      {
        key: 'copy-link',
        label: 'Copy link',
        onSelect: () =>
          copyText(
            window.location.origin + pathFor({ kind: 'feature', projectId, featureSlug: f.slug }),
            toast,
          ),
      },
    ]
    // A feature with no epic, a draft or in progress (an-epic-can-take-a-feature-that-has-no-epic decision 5).
    const move = moveToEpic.itemFor(f)
    if (move) actions.push(move)
    // A draft is never offered Archive (decision 8): the server refuses it, and
    // a draft IS the backlog — Delete below covers the ideas that die there.
    if (f.status === 'archived') {
      actions.push({
        key: 'unarchive',
        label: 'Unarchive',
        onSelect: () => unarchive.mutate({ featureId: f.id }),
      })
    } else if (f.status !== 'draft') {
      actions.push({
        key: 'archive',
        label: 'Archive',
        onSelect: () => archive.mutate({ featureId: f.id }),
      })
    }
    // Delete is non-shipped only (shipped features are merged — archive covers
    // them; the server refuses them too). Opens a destructive confirm dialog.
    if (f.status !== 'shipped') {
      actions.push({
        key: 'delete',
        label: 'Delete…',
        danger: true,
        onSelect: (returnFocusRef) => setPendingDelete({ feature: f, returnFocusRef }),
      })
    }
    return actions
  }

  const dialog = pendingDelete && (
    <DeleteFeatureDialog
      title={pendingDelete.feature.title}
      slug={pendingDelete.feature.slug}
      busy={del.isPending}
      onConfirm={() => del.mutate({ featureId: pendingDelete.feature.id })}
      onCancel={() => setPendingDelete(null)}
      returnFocusRef={pendingDelete.returnFocusRef}
    />
  )

  return { actionsFor, dialog }
}
