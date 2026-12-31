import { useState, type ReactNode } from 'react'
import { epicBlockedReason } from '@runcastle/core'
import { trpc } from '../trpc'
import { useToast } from '../lib/toast'
import type { FeatureListItem } from '../lib/api'
import type { ThreadEntry } from '../lib/chat-thread'
import { useThreadActions } from '../lib/use-thread'
import { epicRefusalShown, refusalOf, setEpicRefusal } from '../lib/epic-refusals'
import { IconArchive, IconCheck, IconDoc, IconUndo } from '../icons'
import type { FeatureAction } from './FeatureActionsMenu'
import type { EpicBulkActions } from './project/ConversationsPage'
import { EpicLookPopover } from './EpicLookPopover'
import { RenameThreadDialog } from './chat/thread/RenameThreadDialog'

/** An epic's own features: those cut from its chat. */
export function featuresOf(epicId: string, features: readonly FeatureListItem[]): FeatureListItem[] {
  return features.filter((f) => f.chatId === epicId)
}

/**
 * Why the epic cannot be completed or archived now (close-and-delete-epics decision 7),
 * or null: one of its features in progress, or its own agent working. The same
 * rule the server refuses by (`epicBlockedReason` in core).
 */
export function blockedReasonOf(t: ThreadEntry, features: readonly FeatureListItem[]): string | null {
  if (t.ended) return 'An old chat that has ended'
  return epicBlockedReason({ working: t.state === 'working', features: featuresOf(t.id, features) })
}

/** What each item of an epic's "…" does. */
export interface EpicMenuHandlers {
  rename: () => void
  look: () => void
  exportMarkdown: () => void
  complete: () => void
  reopen: () => void
  archive: () => void
  unarchive: () => void
}

/**
 * An epic's "…" items, in order (an-epic-has-its-own-branch): Rename, Colour
 * and icon, Export; then, open, Complete epic and Archive epic, greyed with
 * `blocked` while the epic is busy; completed, Reopen epic and Archive epic;
 * archived, Unarchive epic alone. An old chat that ended is only exported.
 */
export function epicMenu(t: ThreadEntry, blocked: string | null, on: EpicMenuHandlers): FeatureAction[] {
  const busy = blocked ? { disabled: blocked } : {}
  const exporting: FeatureAction = { key: 'export', label: 'Export as Markdown', icon: <IconDoc />, onSelect: on.exportMarkdown }
  if (t.ended) return [exporting]
  const own: FeatureAction[] = [
    { key: 'rename', label: 'Rename…', onSelect: on.rename },
    { key: 'look', label: 'Colour and icon…', onSelect: on.look },
    { ...exporting, ruleAfter: true },
  ]
  // Archived, it only comes back; Unarchive returns it to the shelf it left.
  if (t.archivedAt !== undefined) return [...own, { key: 'unarchive', label: 'Unarchive epic', icon: <IconUndo />, onSelect: on.unarchive }]
  return [
    ...own,
    t.closedAt !== undefined
      ? { key: 'reopen', label: 'Reopen epic', icon: <IconUndo />, onSelect: on.reopen }
      : { key: 'complete', label: 'Complete epic', icon: <IconCheck />, onSelect: on.complete, ...busy },
    { key: 'archive', label: 'Archive epic', icon: <IconArchive />, onSelect: on.archive, ...busy },
  ]
}

/**
 * An epic's "…" menu and what its lifecycle actions open (close-and-delete-epics
 * decisions 4, 7, 9; an-epic-has-its-own-branch): Rename, Colour and icon,
 * Export, then Complete epic (or Reopen) and Archive epic (or Unarchive), the
 * open epic's two greyed with the reason while it is busy. One builder for the
 * sidebar's epics and the All epics page, so they read and act alike; `bulk` is
 * the page's selection bar over the same calls. Render `dialogs` beside the rows.
 *
 * Complete merges what is left to main, then closes (`thread.complete`); a
 * refused merge says why on the epic's bar when it is in front, else in a
 * toast. Archive and Unarchive are `thread.archive` / `thread.unarchive`;
 * `onArchived` is where the epic in front leaves once archived.
 */
export function useEpicActions({
  features,
  onArchived,
}: {
  features: readonly FeatureListItem[]
  /** After the server archived these epics: leave a page that showed one. */
  onArchived?: (ids: string[]) => void
}): {
  menuFor: (t: ThreadEntry) => FeatureAction[]
  blockedFor: (t: ThreadEntry) => string | null
  bulk: EpicBulkActions
  complete: (ids: string[]) => void
  reopen: (ids: string[]) => void
  unarchive: (ids: string[]) => void
  dismissOffer: (id: string) => void
  completing: boolean
  reopening: boolean
  unarchiving: boolean
  dialogs: ReactNode
} {
  const toast = useToast()
  const utils = trpc.useUtils()
  const threadActions = useThreadActions()
  const [renaming, setRenaming] = useState<{ threadId: string; title: string } | null>(null)
  const [lookOf, setLookOf] = useState<ThreadEntry | null>(null)

  // The server's events refresh both lists; these only spare the wait.
  const refresh = () => {
    void utils.thread.list.invalidate()
    void utils.feature.list.invalidate()
  }
  const completeM = trpc.thread.complete.useMutation({
    onSuccess: (res) => {
      refresh()
      if (res.ok) {
        const n = res.completed.length
        if (n > 0) toast.push(n === 1 ? 'Epic completed' : `${n} epics completed`, 'success')
        return
      }
      // Refused at one epic: its bar shows why when it is in front, else a toast says it.
      setEpicRefusal(res.threadId, refusalOf(res))
      if (!epicRefusalShown(res.threadId)) toast.push(res.message)
    },
    onError: (e) => toast.push(e.message),
  })
  const archiveM = trpc.thread.archive.useMutation({
    onSuccess: ({ archived }) => {
      refresh()
      if (archived.length > 0) {
        toast.push(archived.length === 1 ? 'Epic archived — All epics → Archived has it' : `${archived.length} epics archived — All epics → Archived has them`, 'info')
        onArchived?.(archived)
      }
    },
    onError: (e) => toast.push(e.message),
  })
  const unarchiveM = trpc.thread.unarchive.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })
  const reopenM = trpc.thread.reopen.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })
  const dismissM = trpc.thread.dismissCloseOffer.useMutation({ onSuccess: refresh, onError: (e) => toast.push(e.message) })

  const blockedFor = (t: ThreadEntry) => blockedReasonOf(t, features)
  const complete = (ids: string[]) => {
    if (ids.length === 0) return
    ids.forEach((id) => setEpicRefusal(id, null))
    completeM.mutate({ threadIds: ids })
  }
  // Reopen takes one epic; the selection bar's reopens them one call each.
  const reopen = (ids: string[]) => ids.forEach((threadId) => reopenM.mutate({ threadId }))
  const archive = (ids: string[]) => ids.length > 0 && archiveM.mutate({ threadIds: ids })
  const unarchive = (ids: string[]) => ids.length > 0 && unarchiveM.mutate({ threadIds: ids })

  const menuFor = (t: ThreadEntry): FeatureAction[] =>
    epicMenu(t, blockedFor(t), {
      rename: () => setRenaming({ threadId: t.id, title: t.title }),
      look: () => setLookOf(t),
      exportMarkdown: () => threadActions.exportMarkdown(t.id, t.title),
      complete: () => complete([t.id]),
      reopen: () => reopen([t.id]),
      archive: () => archive([t.id]),
      unarchive: () => unarchive([t.id]),
    })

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
    </>
  )

  return {
    menuFor,
    blockedFor,
    bulk: { complete, reopen, archive, unarchive },
    complete,
    reopen,
    dismissOffer: (threadId) => dismissM.mutate({ threadId }),
    unarchive,
    completing: completeM.isPending,
    reopening: reopenM.isPending,
    unarchiving: unarchiveM.isPending,
    dialogs,
  }
}
