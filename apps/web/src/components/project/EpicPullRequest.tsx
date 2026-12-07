import { useRef, useState, type ReactNode } from 'react'
import type { PullRequestProposal, PullRequestView } from '@runcastle/core'
import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { baseWords } from '../../lib/base-branch'
import type { ThreadEntry } from '../../lib/chat-thread'
import { Dialog, DialogBody, DialogHeader, Spinner } from '../../ui'
import { OpenPullRequestDialog } from '../pull-request/OpenPullRequestDialog'

/** What "Check now" found for one request, as its toast says it. */
export type CheckFound = 'merged' | 'closed' | 'open'

/** What one look at GitHub found for the request `id`. */
export function checkFound(res: { merged: readonly string[]; closed: readonly string[] }, id: string): CheckFound {
  return res.merged.includes(id) ? 'merged' : res.closed.includes(id) ? 'closed' : 'open'
}

/** The toast after "Check now": merged (and what that did), closed without merging, or still open. */
export function checkWords(
  found: CheckFound,
  pr: { number: number; completes?: boolean },
  epic: { title: string; features: number },
  base: string,
): string {
  if (found === 'closed') return `Pull request #${pr.number} was closed without merging`
  if (found === 'open') return `Pull request #${pr.number} is still open`
  if (pr.completes) return `Pull request #${pr.number} merged; ${epic.title} completed`
  const n = epic.features
  return n > 0 ? `Pull request #${pr.number} merged: ${n} ${n === 1 ? 'feature' : 'features'} on ${base}` : `Pull request #${pr.number} merged into ${base}`
}

/** The toast after "Update pull request" pushed the newer commits. */
export function updatedWords(commits: number, number: number): string {
  if (commits <= 0) return `Pull request #${number} is up to date`
  return `${commits} ${commits === 1 ? 'commit' : 'commits'} pushed to pull request #${number}`
}

/** The epic's newest request while it is open: only then has it taken over from the merge (decision 1). */
export function openRequestOf(epic: Pick<ThreadEntry, 'pullRequest'>): PullRequestView | null {
  return epic.pullRequest?.state === 'open' ? epic.pullRequest : null
}

/**
 * An epic's pull request, wired (open-a-pull-request-instead-of-merging
 * decisions 1, 3, 7): whether the option is offered (`pullRequest.support`),
 * the dialog from the server's proposal (`propose`, then `open` with the text
 * as the human left it), and for a request that is open, View, Update and
 * Check now. Every push is the human's click here; the step while one runs is
 * the epic's busy note. Render `dialog` beside what calls `ask`.
 */
export function useEpicPullRequest(projectId: string, epic: ThreadEntry) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const base = baseWords(epic.baseBranch)
  const request = openRequestOf(epic)
  const features = epic.featuresOffMain ?? 0
  const supportQ = trpc.pullRequest.support.useQuery({ projectId }, { staleTime: 60_000 })
  /** The dialog: asked for, and its proposal once the server wrote it. */
  const [asking, setAsking] = useState<{ completes: boolean; proposal: PullRequestProposal | null } | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  /** How many commits the running Update pushes: the list may refresh before it answers. */
  const pushing = useRef(0)

  // The server's events refresh both lists; these only spare the wait.
  const refresh = () => {
    void utils.thread.list.invalidate()
    void utils.feature.list.invalidate()
  }
  const proposeM = trpc.pullRequest.propose.useMutation({
    onSuccess: (proposal) => setAsking((a) => (a ? { ...a, proposal } : a)),
    onError: (e) => {
      setAsking(null)
      toast.push(e.message)
    },
  })
  const openM = trpc.pullRequest.open.useMutation({
    onSuccess: (pr) => {
      refresh()
      setAsking(null)
      toast.push(`Pull request #${pr.number} opened`, 'success')
    },
    // Said in the dialog, which stays as the human left it.
    onError: (e) => setOpenError(e.message),
  })
  const updateM = trpc.pullRequest.update.useMutation({
    onSuccess: (pr) => {
      refresh()
      toast.push(updatedWords(pushing.current, pr.number), 'success')
    },
    onError: (e) => toast.push(e.message),
  })
  const checkM = trpc.pullRequest.check.useMutation({
    onSuccess: (res) => {
      refresh()
      if (!request) return
      const found = checkFound(res, request.id)
      toast.push(checkWords(found, request, { title: epic.title, features }, base), found === 'merged' ? 'success' : 'info')
    },
    onError: (e) => toast.push(e.message),
  })

  const opening = epic.busy?.kind === 'opening'
  const close = () => {
    setAsking(null)
    setOpenError(null)
  }
  const dialog: ReactNode = !asking ? null : asking.proposal ? (
    <OpenPullRequestDialog
      proposal={asking.proposal}
      mediaDefault={asking.proposal.mediaDefault}
      creditDefault={asking.proposal.creditDefault}
      busy={openM.isPending}
      {...(openM.isPending && opening && epic.busy ? { step: epic.busy.step } : {})}
      {...(openError && !openM.isPending ? { error: openError } : {})}
      onCancel={close}
      onOpen={(draft) => {
        const proposal = asking.proposal
        if (!proposal) return
        setOpenError(null)
        openM.mutate({
          target: { kind: 'epic', threadId: epic.id, completes: asking.completes },
          title: draft.title,
          body: draft.body,
          media: draft.media,
          credit: draft.credit,
          mediaFolder: proposal.mediaFolder,
        })
      }}
    />
  ) : (
    <ProposingDialog onCancel={close} />
  )

  return {
    /** The project can open pull requests: a GitHub origin, and `gh` signed in. */
    offered: supportQ.data?.ok === true,
    /** The request while it is open; null once it merged or closed, and before any. */
    request,
    base,
    /** Open the dialog: "Merge to …"'s caret, or with `completes` the Complete card. */
    ask: (completes: boolean) => {
      if (asking || proposeM.isPending) return
      setOpenError(null)
      setAsking({ completes, proposal: null })
      proposeM.mutate({ target: { kind: 'epic', threadId: epic.id, completes } })
    },
    /** What the request's button is doing: a push of the newer commits, or a look at GitHub. */
    busy: (updateM.isPending || (opening && request !== null) ? 'updating' : checkM.isPending ? 'checking' : null) as 'updating' | 'checking' | null,
    /** The step in the server's words while a push runs. */
    step: opening ? (epic.busy?.step ?? null) : null,
    view: () => {
      if (request) window.open(request.url, '_blank', 'noopener,noreferrer')
    },
    update: () => {
      if (!request || updateM.isPending) return
      pushing.current = request.unpushed
      updateM.mutate({ id: request.id })
    },
    check: () => {
      if (!checkM.isPending) checkM.mutate({ projectId })
    },
    dialog,
  }
}

/** The dialog while the server writes the proposal: it reads the reviews and asks the remote, so nothing can be shown yet. */
export function ProposingDialog({ onCancel }: { onCancel: () => void }) {
  return (
    <Dialog open onClose={onCancel} labelledBy="open-pr-title" size="lg">
      <DialogHeader id="open-pr-title" title="Open pull request" onClose={onCancel} />
      <DialogBody>
        <p role="status" className="m-0 flex min-h-40 items-center justify-center gap-2 text-sm text-text-secondary">
          <Spinner size="sm" />
          Writing the description from the reviews…
        </p>
      </DialogBody>
    </Dialog>
  )
}
