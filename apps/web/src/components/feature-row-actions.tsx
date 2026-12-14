import { useState, type ReactNode, type RefObject } from 'react'
import { trpc } from '../trpc'
import { useToast } from '../lib/toast'
import type { FeatureListItem, ProjectOverview } from '../lib/api'
import { applyOptimistic, edit, useOptimisticCache, type OptimisticEdit } from '../lib/optimistic'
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
  // Unarchive and Delete move or remove the row on the click, and put it back
  // with the toast on a refusal (clicks-respond-at-once decision 6).
  const queryClient = useOptimisticCache()
  const unarchive = trpc.feature.unarchive.useMutation({
    onMutate: ({ featureId }) => (queryClient ? applyOptimistic(queryClient, unarchiveEdits(featureId)) : undefined),
    onSuccess: (feature) => {
      // The server says where it went back to: in flight, shipped or the backlog.
      if (queryClient) applyOptimistic(queryClient, unarchiveEdits(feature.id, feature.status))
    },
    onError: (e, _vars, change) => {
      change?.rollback()
      toast.push(e.message)
    },
    onSettled: (_res, _e, _vars, change) => void (change ? change.settle() : invalidate()),
  })
  const del = trpc.feature.delete.useMutation({
    onMutate: ({ featureId }) => (queryClient ? applyOptimistic(queryClient, deleteEdits(projectId, featureId)) : undefined),
    onSuccess: (_res, vars) => onDeleted?.(vars.featureId),
    onError: (e, _vars, change) => {
      change?.rollback()
      toast.push(e.message)
    },
    onSettled: (_res, _e, _vars, change) => void (change ? change.settle() : invalidate()),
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
    // A draft is never offered Archive: it IS the backlog, and Delete below
    // covers the ideas that die there. Its epic's agent can archive one
    // (an-epic-s-agent-can-change-its-drafts decision 5).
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
      busy={false}
      onConfirm={() => {
        del.mutate({ featureId: pendingDelete.feature.id })
        setPendingDelete(null)
      }}
      onCancel={() => setPendingDelete(null)}
      returnFocusRef={pendingDelete.returnFocusRef}
    />
  )

  return { actionsFor, dialog }
}

/**
 * An unarchived row, back where it was: the server restores a feature that
 * merged to shipped, a draft to the backlog and any other to in flight, so the
 * row reads in flight until its answer says (`status`).
 */
export function unarchiveEdits(featureId: string, status: FeatureListItem['status'] = 'active'): OptimisticEdit<unknown>[] {
  return [
    edit<FeatureListItem[]>([['feature', 'list']], (rows) =>
      rows.map((row) => (row.id === featureId ? { ...row, status } : row)),
    ),
  ]
}

/** A deleted feature of `projectId`, gone from every list that held its row, and from its project's count. */
export function deleteEdits(projectId: string, featureId: string): OptimisticEdit<unknown>[] {
  return [
    edit<FeatureListItem[]>([['feature', 'list']], (rows) => rows.filter((row) => row.id !== featureId)),
    edit<ProjectOverview>([['feature', 'overview'], { input: { projectId } }], (overview) => ({
      ...overview,
      total: Math.max(0, overview.total - 1),
      active: overview.active.filter((row) => row.id !== featureId),
    })),
  ]
}
