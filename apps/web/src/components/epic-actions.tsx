import { useState, type ReactNode } from 'react'
import { epicBlockedReason } from '@runcastle/core'
import { trpc } from '../trpc'
import { useToast } from '../lib/toast'
import type { FeatureListItem } from '../lib/api'
import type { ThreadEntry } from '../lib/chat-thread'
import { useThreadActions } from '../lib/use-thread'
import { IconArchive, IconDoc, IconTrash, IconUndo } from '../icons'
import type { FeatureAction } from './FeatureActionsMenu'
import type { EpicBulkActions } from './project/ConversationsPage'
import { DeleteEpicsDialog } from './DeleteEpicsDialog'
import { EpicLookPopover } from './EpicLookPopover'
import { RenameThreadDialog } from './chat/thread/RenameThreadDialog'

/** An epic's own features: those cut from its chat. */
export function featuresOf(epicId: string, features: readonly FeatureListItem[]): FeatureListItem[] {
  return features.filter((f) => f.chatId === epicId)
}

/**
 * Why the epic cannot be closed or deleted now (close-and-delete-epics decision 7),
 * or null: one of its features in progress, or its own agent working. The same
 * rule the server refuses by (`epicBlockedReason` in core).
 */
export function blockedReasonOf(t: ThreadEntry, features: readonly FeatureListItem[]): string | null {
  return epicBlockedReason({ working: t.state === 'working', features: featuresOf(t.id, features) })
}

/**
 * An epic's "…" menu and what its lifecycle actions open (close-and-delete-epics
 * decisions 4, 7, 9): Rename, Colour and icon, Export, then Close (or Reopen)
 * and Delete, greyed with the reason while the epic is busy. One builder for the
 * sidebar's epics and the All epics page, so they read and act alike; `bulk` is
 * the page's selection bar over the same calls. Render `dialogs` beside the rows.
 */
export function useEpicActions({
  projectId,
  threads,
  features,
  onDeleted,
}: {
  projectId: string
  threads: readonly ThreadEntry[]
  features: readonly FeatureListItem[]
  /** After the server deleted these epics: leave a page that showed one. */
  onDeleted?: (ids: string[]) => void
}): {
  menuFor: (t: ThreadEntry) => FeatureAction[]
  blockedFor: (t: ThreadEntry) => string | null
  bulk: EpicBulkActions
  close: (ids: string[]) => void
  reopen: (ids: string[]) => void
  dismissOffer: (id: string) => void
  closing: boolean
  reopening: boolean
  dialogs: ReactNode
} {
  const toast = useToast()
  const utils = trpc.useUtils()
  const threadActions = useThreadActions()
  const [renaming, setRenaming] = useState<{ threadId: string; title: string } | null>(null)
  const [lookOf, setLookOf] = useState<ThreadEntry | null>(null)
  const [deleting, setDeleting] = useState<string[] | null>(null)

  // The server's events refresh both lists; these only spare the wait.
  const refresh = () => {
    void utils.thread.list.invalidate()
    void utils.feature.list.invalidate()
  }
  const closeM = trpc.thread.close.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })
  const reopenM = trpc.thread.reopen.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })
  const dismissM = trpc.thread.dismissCloseOffer.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })
  const deleteM = trpc.thread.delete.useMutation({
    onSuccess: (_r, { threadIds }) => {
      // Gone from the project's list at once, not when the refetch lands a moment later.
      utils.thread.list.setData({ projectId }, (list) => list?.filter((t) => !threadIds.includes(t.id)))
      refresh()
      setDeleting(null)
      onDeleted?.(threadIds)
    },
    onError: (e) => toast.push(e.message),
  })

  const blockedFor = (t: ThreadEntry) => blockedReasonOf(t, features)
  const close = (ids: string[]) => ids.length > 0 && closeM.mutate({ threadIds: ids })
  // Reopen takes one epic; the selection bar's reopens them one call each.
  const reopen = (ids: string[]) => ids.forEach((threadId) => reopenM.mutate({ threadId }))

  const menuFor = (t: ThreadEntry): FeatureAction[] => {
    const blocked = blockedFor(t)
    const busy = blocked ? { disabled: blocked } : {}
    return [
      { key: 'rename', label: 'Rename…', onSelect: () => setRenaming({ threadId: t.id, title: t.title }) },
      { key: 'look', label: 'Colour and icon…', onSelect: () => setLookOf(t) },
      { key: 'export', label: 'Export as Markdown', icon: <IconDoc />, onSelect: () => threadActions.exportMarkdown(t.id, t.title), ruleAfter: true },
      t.closedAt !== undefined
        ? { key: 'reopen', label: 'Reopen epic', icon: <IconUndo />, onSelect: () => reopen([t.id]) }
        : { key: 'close', label: 'Close epic', icon: <IconArchive />, onSelect: () => close([t.id]), ...busy },
      { key: 'delete', label: 'Delete epic…', icon: <IconTrash />, danger: true, onSelect: () => setDeleting([t.id]), ...busy },
    ]
  }

  const picked = deleting ? threads.filter((t) => deleting.includes(t.id)) : []
  const theirs = features.filter((f) => f.chatId !== null && deleting?.includes(f.chatId))
  const dialogs = (
    <>
      {lookOf && <EpicLookPopover key={lookOf.id} chat={lookOf} onClose={() => setLookOf(null)} />}
      {renaming && (
        <RenameThreadDialog
          title={renaming.title}
          onClose={() => setRenaming(null)}
          onSave={(title) => {
            threadActions.rename(renaming.threadId, title)
            setRenaming(null)
          }}
        />
      )}
      {deleting && picked.length > 0 && (
        <DeleteEpicsDialog
          titles={picked.map((t) => t.title)}
          drafts={theirs.filter((f) => f.status === 'draft').length}
          shipped={theirs.filter((f) => f.status === 'shipped').length}
          busy={deleteM.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleteM.mutate({ threadIds: deleting })}
        />
      )}
    </>
  )

  return {
    menuFor,
    blockedFor,
    bulk: { close, reopen, delete: (ids) => setDeleting(ids) },
    close,
    reopen,
    dismissOffer: (threadId) => dismissM.mutate({ threadId }),
    closing: closeM.isPending,
    reopening: reopenM.isPending,
    dialogs,
  }
}
