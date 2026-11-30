import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { writeDraft } from '../../lib/drafts'
import { refusalOf, setEpicRefusal, useEpicRefusal } from '../../lib/epic-refusals'
import type { ThreadEntry } from '../../lib/chat-thread'
import { EpicMergeButton } from '../EpicMainBar'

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
 * The epic's Merge to main on its bar, wired (an-epic-has-its-own-branch
 * decisions 3, 13): `thread.mergeToMain`, Merging while it runs, the refusal
 * card under it with the server's words, and on a conflict "Ask the epic"
 * puts the ask in the epic's composer. A drive holding the slot is the
 * server's error, said in a toast.
 */
export function EpicMerge({ epic }: { epic: ThreadEntry }) {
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
  return (
    <span className="mr-1 flex">
      <EpicMergeButton
        features={features}
        notes={notes}
        // The list row's note keeps "Merging…" across a reload (merge-answers-right-away decision 7).
        merging={merge.isPending || epic.busy?.kind === 'merging'}
        refusal={refusal}
        onMerge={() => {
          setEpicRefusal(epic.id, null)
          merge.mutate({ threadId: epic.id })
        }}
        onDismissRefusal={() => setEpicRefusal(epic.id, null)}
        onAskEpic={() => {
          writeDraft(epic.id, askEpicWords(refusal?.files), true)
          setEpicRefusal(epic.id, null)
        }}
      />
    </span>
  )
}
