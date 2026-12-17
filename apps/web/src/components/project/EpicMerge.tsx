import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { writeDraft } from '../../lib/drafts'
import { refusalOf, setEpicRefusal, useEpicRefusal } from '../../lib/epic-refusals'
import type { ThreadEntry } from '../../lib/chat-thread'
import { useState, type ComponentProps } from 'react'
import { IconBranch, IconGitMerge } from '../../icons'
import { EpicMergeButton, EpicRefusalCard, EpicTargetMenu, EpicTargetSheets, offMain, type TargetBranches } from '../EpicMainBar'
import { PhoneChatBar } from '../phone/PhoneChatBar'

/** What "Ask the epic" puts in the epic's composer after a conflict: bring its target in and fix it (decision 7). */
export function askEpicWords(files: readonly string[] = [], target = 'main'): string {
  const base = `${target} has moved and conflicts with this epic. Please bring ${target} into the epic’s branch and sort out the conflicts.`
  return files.length > 0 ? `${base} The conflicting files: ${files.join(', ')}.` : base
}

/** The toast after a merge landed: what reached the epic's target. */
export function mergedWords(features: number, merged: boolean, target = 'main'): string {
  if (!merged) return `Everything is on ${target} already`
  if (features > 0) return `${features} ${features === 1 ? 'feature' : 'features'} merged to ${target}`
  return `The epic’s notes merged to ${target}`
}

/** The branch an epic merges into, as the thread list sends it (an-epic-names-its-real-target decision 2). */
export function targetOf(epic: ThreadEntry): string {
  return epic.epicTarget ?? 'main'
}

/**
 * The epic's Merge to main, wired (an-epic-has-its-own-branch decisions 3, 13):
 * `thread.mergeToMain`, Merging while it runs, the refusal with the server's
 * words, and on a conflict "Ask the epic" puts the ask in the epic's composer.
 * A drive holding the slot is the server's error, said in a toast. Shared by
 * the desktop's button and the phone's "…" line (merge-from-the-phone decision 2).
 */
export function useEpicMerge(epic: ThreadEntry) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const refusal = useEpicRefusal(epic.id)
  const features = epic.featuresOffMain ?? 0
  const notes = epic.notesOffMain ?? false
  const target = targetOf(epic)
  const merge = trpc.thread.mergeToMain.useMutation({
    onSuccess: (res) => {
      void utils.thread.list.invalidate()
      if (res.ok) {
        setEpicRefusal(epic.id, null)
        toast.push(mergedWords(features, res.merged, res.target), res.merged ? 'success' : 'info')
      } else setEpicRefusal(epic.id, refusalOf(res))
    },
    onError: (e) => toast.push(e.message),
  })
  return {
    features,
    notes,
    target,
    /** Its branch holds something its target lacks, and the target still exists: only then is there a Merge. */
    offered: offMain(features, notes) && !epic.epicTargetGone,
    // The list row's note keeps "Merging…" across a reload (merge-answers-right-away decision 7).
    merging: merge.isPending || epic.busy?.kind === 'merging',
    refusal,
    run: () => {
      setEpicRefusal(epic.id, null)
      merge.mutate({ threadId: epic.id })
    },
    dismiss: () => setEpicRefusal(epic.id, null),
    askEpic: () => {
      writeDraft(epic.id, askEpicWords(refusal?.files, target), true)
      setEpicRefusal(epic.id, null)
    },
  }
}

/** The epic's Merge to main on its desktop bar, the refusal card hung under it. */
export function EpicMerge({ epic }: { epic: ThreadEntry }) {
  const m = useEpicMerge(epic)
  if (epic.epicTargetGone) return null
  return (
    <span className="mr-1 flex">
      <EpicMergeButton
        target={m.target}
        features={m.features}
        notes={m.notes}
        merging={m.merging}
        refusal={m.refusal}
        onMerge={m.run}
        onDismissRefusal={m.dismiss}
        onAskEpic={m.askEpic}
      />
    </span>
  )
}

/**
 * Changing an epic's target, wired (an-epic-names-its-real-target decisions 3-5,
 * 8, 10): the project's branches less the epic's own, a pick held until the
 * human confirms it, `thread.targetCarried` counting what comes along, and
 * `thread.setTarget`. Shared by the desktop's status menu and the phone's sheets.
 */
export function useEpicTarget(epic: ThreadEntry, projectId: string) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const target = targetOf(epic)
  const [pending, setPending] = useState<string | null>(null)
  const branchesQ = trpc.project.branches.useQuery({ projectId })
  const carriedQ = trpc.thread.targetCarried.useQuery(
    { threadId: epic.id, branch: pending ?? '' },
    { enabled: !!pending, staleTime: 0, retry: false },
  )
  const set = trpc.thread.setTarget.useMutation({
    // The bar's own words change to the new branch; no toast on top of that.
    onSuccess: () => {
      setPending(null)
      void utils.thread.list.invalidate()
    },
    onError: (e) => toast.push(e.message),
  })
  const list: TargetBranches = {
    branches: branchesQ.data?.branches.filter((b) => b !== epic.epicBranch),
    ...(branchesQ.data?.detected ? { detected: branchesQ.data.detected } : {}),
    ...(branchesQ.data?.current ? { checkout: branchesQ.data.current } : {}),
  }
  // The count, once known: none to count from (a target that is gone) or a failed count leaves the line out.
  const carried = !pending ? undefined : carriedQ.isError ? 0 : carriedQ.data ? (carriedQ.data.carried ?? 0) : undefined
  return {
    target,
    gone: !!epic.epicTargetGone,
    list,
    pending,
    carried,
    changing: set.isPending,
    merging: epic.busy?.kind === 'merging',
    pick: (b: string) => setPending(b),
    confirm: () => {
      if (pending) set.mutate({ threadId: epic.id, branch: pending })
    },
    cancel: () => setPending(null),
  }
}

/** The epic's status on its desktop bar, as the menu that changes where it merges (decisions 3, 8, 10). */
export function EpicTarget({ epic, projectId }: { epic: ThreadEntry; projectId: string }) {
  const t = useEpicTarget(epic, projectId)
  if (!epic.epicBranch) return null
  return (
    <EpicTargetMenu
      branch={epic.epicBranch}
      target={t.target}
      features={epic.featuresOffMain ?? 0}
      notes={epic.notesOffMain ?? false}
      gone={t.gone}
      list={t.list}
      disabled={t.merging}
      pending={t.pending}
      carried={t.carried}
      changing={t.changing}
      onPick={t.pick}
      onConfirm={t.confirm}
      onCancel={t.cancel}
    />
  )
}

/**
 * An open epic's phone bar (merge-from-the-phone decision 2): its "…" sheet
 * holds "Merges into dev", which opens a sheet of branches and then the confirm
 * (an-epic-names-its-real-target decision 5), and "Merge to dev" while the
 * branch holds something its target lacks. A refusal stands under the bar, full
 * width, until dismissed or tried again.
 */
export function EpicPhoneBar({ epic, projectId, ...bar }: { epic: ThreadEntry; projectId: string } & ComponentProps<typeof PhoneChatBar>) {
  const m = useEpicMerge(epic)
  const t = useEpicTarget(epic, projectId)
  const [choosing, setChoosing] = useState(false)
  const step = t.pending ? 'confirm' : choosing ? 'branches' : null
  return (
    <>
      <PhoneChatBar
        {...bar}
        actions={[
          {
            key: 'epicTarget',
            icon: <IconBranch />,
            label: t.gone ? `${t.target} is gone` : `Merges into ${t.target}`,
            hint: t.gone ? 'Pick the branch it merges into' : 'Change where it merges',
            onClick: () => {
              if (!m.merging) setChoosing(true)
            },
          },
          ...(m.offered
            ? [
                {
                  key: 'mergeToMain',
                  icon: <IconGitMerge />,
                  label: m.merging ? 'Merging…' : `Merge to ${m.target}`,
                  hint: 'The epic stays open',
                  onClick: () => {
                    if (!m.merging) m.run()
                  },
                },
              ]
            : []),
        ]}
      />
      <EpicTargetSheets
        step={step}
        target={t.target}
        list={t.list}
        pending={t.pending}
        carried={t.carried}
        changing={t.changing}
        onPick={(b) => {
          setChoosing(false)
          t.pick(b)
        }}
        onConfirm={t.confirm}
        onClose={() => {
          setChoosing(false)
          t.cancel()
        }}
      />
      {m.refusal && !m.merging && (
        <div className="shrink-0 px-3 pt-2">
          <EpicRefusalCard refusal={m.refusal} target={m.target} onDismiss={m.dismiss} onAskEpic={m.askEpic} />
        </div>
      )}
    </>
  )
}
