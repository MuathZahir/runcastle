import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { writeDraft } from '../../lib/drafts'
import { refusalOf, setEpicRefusal, useEpicRefusal } from '../../lib/epic-refusals'
import type { ThreadEntry } from '../../lib/chat-thread'
import type { ComponentProps } from 'react'
import { IconExternalLink, IconGitMerge, IconPullRequest, IconRefresh } from '../../icons'
import { baseStarts, baseWords } from '../../lib/base-branch'
import { EpicMergeButton, EpicPullRequestButton, EpicRefusalCard, offMain } from '../EpicMainBar'
import { PhoneChatBar, type PhoneBarAction } from '../phone/PhoneChatBar'
import { useEpicPullRequest } from './EpicPullRequest'

/** What "Ask the epic" puts in the epic's composer after a conflict: bring the base in and fix it (decision 7). */
export function askEpicWords(files: readonly string[] = [], base?: string | null): string {
  const words = `${baseStarts(base)} has moved and conflicts with this epic. Please bring ${baseWords(base)} into the epic’s branch and sort out the conflicts.`
  return files.length > 0 ? `${words} The conflicting files: ${files.join(', ')}.` : words
}

/** The toast after a merge to the base landed: what reached it. */
export function mergedWords(features: number, merged: boolean, base?: string | null): string {
  const to = baseWords(base)
  if (!merged) return `Everything is on ${to} already`
  if (features > 0) return `${features} ${features === 1 ? 'feature' : 'features'} merged to ${to}`
  return `The epic’s notes merged to ${to}`
}

/**
 * The epic's Merge to its base, wired (an-epic-has-its-own-branch decisions 3, 13):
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
  const base = baseWords(epic.baseBranch)
  const merge = trpc.thread.mergeToMain.useMutation({
    onSuccess: (res) => {
      void utils.thread.list.invalidate()
      if (res.ok) {
        setEpicRefusal(epic.id, null)
        toast.push(mergedWords(features, res.merged, res.target || epic.baseBranch), res.merged ? 'success' : 'info')
      } else setEpicRefusal(epic.id, refusalOf(res))
    },
    onError: (e) => toast.push(e.message),
  })
  return {
    features,
    notes,
    /** The branch the epic's work goes to, by its real name. */
    base,
    /** Its branch holds something the base lacks: only then is there a Merge. */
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
      writeDraft(epic.id, askEpicWords(refusal?.files, epic.baseBranch), true)
      setEpicRefusal(epic.id, null)
    },
  }
}

/**
 * The epic's way to its base on its desktop bar: Merge, the refusal card hung
 * under it, and behind its caret "Open pull request into …" where the project
 * can open one (open-a-pull-request-instead-of-merging). While a request is
 * open it has taken the merge's place (decision 1): View or Update, and Check
 * now. A request that closed without merging brings the merge back.
 */
export function EpicMerge({ epic, projectId }: { epic: ThreadEntry; projectId: string }) {
  const m = useEpicMerge(epic)
  const pr = useEpicPullRequest(projectId, epic)
  return (
    <span className="mr-1 flex">
      {pr.request ? (
        <EpicPullRequestButton pullRequest={pr.request} busy={pr.busy} onView={pr.view} onUpdate={pr.update} onCheck={pr.check} />
      ) : (
        <EpicMergeButton
          base={m.base}
          features={m.features}
          notes={m.notes}
          merging={m.merging}
          refusal={m.refusal}
          onMerge={m.run}
          {...(pr.offered && !m.merging ? { onOpenPullRequest: () => pr.ask(false) } : {})}
          onDismissRefusal={m.dismiss}
          onAskEpic={m.askEpic}
        />
      )}
      {pr.dialog}
    </span>
  )
}

/**
 * An open epic's phone bar (merge-from-the-phone decision 2): Merge is a line
 * of its "…" sheet while the branch holds something the base lacks, with "Open
 * pull request" under it where the project can open one, and a refusal stands
 * under the bar, full width, until dismissed or tried again. While a request
 * is open its lines take the merge's place: View, Update when the branch is
 * ahead of it, Check now.
 */
export function EpicPhoneBar({ epic, projectId, ...bar }: { epic: ThreadEntry; projectId: string } & ComponentProps<typeof PhoneChatBar>) {
  const m = useEpicMerge(epic)
  const pr = useEpicPullRequest(projectId, epic)
  const request = pr.request
  const n = request?.unpushed ?? 0
  const actions: PhoneBarAction[] = request
    ? [
        ...(n > 0
          ? [
              {
                key: 'updatePullRequest',
                icon: <IconPullRequest />,
                label: pr.busy === 'updating' ? 'Pushing…' : 'Update pull request',
                hint: `${n} newer ${n === 1 ? 'commit' : 'commits'} not pushed`,
                onClick: pr.update,
              },
            ]
          : []),
        { key: 'viewPullRequest', icon: <IconExternalLink />, label: 'View pull request', hint: `#${request.number} on GitHub`, onClick: pr.view },
        { key: 'checkPullRequest', icon: <IconRefresh />, label: pr.busy === 'checking' ? 'Checking…' : 'Check now', onClick: pr.check },
      ]
    : m.offered
      ? [
          {
            key: 'mergeToMain',
            icon: <IconGitMerge />,
            label: m.merging ? 'Merging…' : `Merge to ${m.base}`,
            hint: 'The epic stays open',
            onClick: () => {
              if (!m.merging) m.run()
            },
          },
          ...(pr.offered && !m.merging
            ? [{ key: 'openPullRequest', icon: <IconPullRequest />, label: `Open pull request into ${m.base}…`, onClick: () => pr.ask(false) }]
            : []),
        ]
      : []
  return (
    <>
      <PhoneChatBar {...bar} {...(actions.length > 0 ? { actions } : {})} />
      {m.refusal && !m.merging && !request && (
        <div className="shrink-0 px-3 pt-2">
          <EpicRefusalCard refusal={m.refusal} base={m.base} onDismiss={m.dismiss} onAskEpic={m.askEpic} />
        </div>
      )}
      {pr.dialog}
    </>
  )
}
