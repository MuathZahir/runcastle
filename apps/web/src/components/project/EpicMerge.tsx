import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { writeDraft } from '../../lib/drafts'
import { refusalOf, setEpicRefusal, useEpicRefusal } from '../../lib/epic-refusals'
import type { ThreadEntry } from '../../lib/chat-thread'
import type { ComponentProps } from 'react'
import { IconGitMerge } from '../../icons'
import { EpicMergeButton, EpicRefusalCard, offMain } from '../EpicMainBar'
import { PhoneChatBar } from '../phone/PhoneChatBar'

/** What "Ask the epic" puts in the epic's composer after a conflict: bring main in and fix it (decision 7). */
export function askEpicWords(files: readonly string[] = []): string {
  const base = 'Main has moved and conflicts with this epic. Please bring main into the epic’s branch and sort out the conflicts.'
  return files.length > 0 ? `${base} The conflicting files: ${files.join(', ')}.` : base
}

/** The toast after a merge to main landed: what reached main. */
export function mergedWords(features: number, merged: boolean): string {
  if (!merged) return 'Everything is on main already'
  if (features > 0) return `${features} ${features === 1 ? 'feature' : 'features'} merged to main`
  return 'The epic’s notes merged to main'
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
  const merge = trpc.thread.mergeToMain.useMutation({
    onSuccess: (res) => {
      void utils.thread.list.invalidate()
      if (res.ok) {
        setEpicRefusal(epic.id, null)
        toast.push(mergedWords(features, res.merged), res.merged ? 'success' : 'info')
      } else setEpicRefusal(epic.id, refusalOf(res))
    },
    onError: (e) => toast.push(e.message),
  })
  return {
    features,
    notes,
    /** Its branch holds something main lacks: only then is there a Merge to main. */
    offered: offMain(features, notes),
    // The list row's note keeps "Merging…" across a reload (merge-answers-right-away decision 7).
    merging: merge.isPending || epic.busy?.kind === 'merging',
    refusal,
    run: () => {
      setEpicRefusal(epic.id, null)
      merge.mutate({ threadId: epic.id })
    },
    dismiss: () => setEpicRefusal(epic.id, null),
    askEpic: () => {
      writeDraft(epic.id, askEpicWords(refusal?.files), true)
      setEpicRefusal(epic.id, null)
    },
  }
}

/** The epic's Merge to main on its desktop bar, the refusal card hung under it. */
export function EpicMerge({ epic }: { epic: ThreadEntry }) {
  const m = useEpicMerge(epic)
  return (
    <span className="mr-1 flex">
      <EpicMergeButton
        target="main"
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
 * An open epic's phone bar (merge-from-the-phone decision 2): Merge to main is
 * a line of its "…" sheet while the branch holds something main lacks, and a
 * refusal stands under the bar, full width, until dismissed or tried again.
 */
export function EpicPhoneBar({ epic, ...bar }: { epic: ThreadEntry } & ComponentProps<typeof PhoneChatBar>) {
  const m = useEpicMerge(epic)
  return (
    <>
      <PhoneChatBar
        {...bar}
        {...(m.offered
          ? {
              actions: [
                {
                  key: 'mergeToMain',
                  icon: <IconGitMerge />,
                  label: m.merging ? 'Merging…' : 'Merge to main',
                  hint: 'The epic stays open',
                  onClick: () => {
                    if (!m.merging) m.run()
                  },
                },
              ],
            }
          : {})}
      />
      {m.refusal && !m.merging && (
        <div className="shrink-0 px-3 pt-2">
          <EpicRefusalCard refusal={m.refusal} target="main" onDismiss={m.dismiss} onAskEpic={m.askEpic} />
        </div>
      )}
    </>
  )
}
