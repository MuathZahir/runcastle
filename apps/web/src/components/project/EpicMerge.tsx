import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { writeDraft } from '../../lib/drafts'
import { refusalOf, setEpicRefusal, useEpicRefusal } from '../../lib/epic-refusals'
import type { ThreadEntry } from '../../lib/chat-thread'
import { useState, type ComponentProps } from 'react'
import { IconBranch, IconExternalLink, IconGitMerge, IconPullRequest, IconRefresh } from '../../icons'
import { baseStarts, baseWords } from '../../lib/base-branch'
import {
  EpicMainStatus,
  EpicMergeButton,
  EpicPullRequestButton,
  EpicRefusalCard,
  EpicTargetMenu,
  EpicTargetSheets,
  offMain,
  type TargetBranches,
} from '../EpicMainBar'
import { PhoneChatBar, type PhoneBarAction } from '../phone/PhoneChatBar'
import { openRequestOf, useEpicPullRequest } from './EpicPullRequest'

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

/** The branch an epic merges into, as the thread list sends it: its own target (an-epic-names-its-real-target decision 2). */
export function targetOf(epic: Pick<ThreadEntry, 'baseBranch'>): string {
  return baseWords(epic.baseBranch)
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
  const base = targetOf(epic)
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
    /** The branch the epic merges into: its own target, by its real name. */
    base,
    /** Its branch holds something its target lacks, and the target still exists: only then is there a Merge. */
    offered: offMain(features, notes) && !epic.baseBranchGone,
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
  // A target this repo lost has neither a merge nor a request until the human picks another (an-epic-names-its-real-target decision 8).
  if (epic.baseBranchGone && !pr.request) return null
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
    gone: !!epic.baseBranchGone,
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
  const request = openRequestOf(epic)
  // While a pull request is open the status is the request, read only: its base is fixed on GitHub.
  if (request) {
    return (
      <EpicMainStatus
        branch={epic.epicBranch}
        base={request.base}
        features={epic.featuresOffMain ?? 0}
        notes={epic.notesOffMain ?? false}
        pullRequest={request}
      />
    )
  }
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
 * (an-epic-names-its-real-target decision 5), then Merge while the branch holds
 * something its target lacks, with "Open pull request" under it where the
 * project can open one. While a request is open its lines take the place of
 * both: View, Update when the branch is ahead of it, Check now. A refusal
 * stands under the bar, full width, until dismissed or tried again.
 */
export function EpicPhoneBar({ epic, projectId, ...bar }: { epic: ThreadEntry; projectId: string } & ComponentProps<typeof PhoneChatBar>) {
  const m = useEpicMerge(epic)
  const t = useEpicTarget(epic, projectId)
  const pr = useEpicPullRequest(projectId, epic)
  const [choosing, setChoosing] = useState(false)
  const step = t.pending ? 'confirm' : choosing ? 'branches' : null
  const request = pr.request
  const n = request?.unpushed ?? 0
  const targetRow: PhoneBarAction = {
    key: 'epicTarget',
    icon: <IconBranch />,
    label: t.gone ? `${t.target} is gone` : `Merges into ${t.target}`,
    hint: t.gone ? 'Pick the branch it merges into' : 'Change where it merges',
    onClick: () => {
      if (!m.merging) setChoosing(true)
    },
  }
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
    : [
        ...(epic.epicBranch ? [targetRow] : []),
        ...(m.offered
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
          : []),
      ]
  return (
    <>
      <PhoneChatBar {...bar} {...(actions.length > 0 ? { actions } : {})} />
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
      {m.refusal && !m.merging && !request && (
        <div className="shrink-0 px-3 pt-2">
          <EpicRefusalCard refusal={m.refusal} base={m.base} onDismiss={m.dismiss} onAskEpic={m.askEpic} />
        </div>
      )}
      {pr.dialog}
    </>
  )
}
