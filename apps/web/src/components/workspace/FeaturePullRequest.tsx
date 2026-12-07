import { useState, type ReactNode } from 'react'
import type { PullRequestProposal, PullRequestView } from '@runcastle/core'
import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import type { FeatureStatus } from '../../lib/feature-ui/status-line'
import { pullRequestTip } from '../EpicMainBar'
import { Button } from '../../ui'
import { Notice } from '../review/Notice'
import { checkFound, ProposingDialog, updatedWords } from '../project/EpicPullRequest'
import { OpenPullRequestDialog } from '../pull-request/OpenPullRequestDialog'

/**
 * The status line of a feature whose pull request is open (open-a-pull-request-
 * instead-of-merging decision 1): the request is the feature's state, so it is
 * what the line says, unless something more pressing is: the agent working,
 * the usage limit, or a question waiting for the human. "Ready to test" gives
 * way to it and keeps its Start test drive.
 */
export function withPullRequest(
  status: FeatureStatus,
  pr: Pick<PullRequestView, 'number' | 'url' | 'unpushed'> | null,
  branch: string,
  base: string,
  declared: boolean,
): FeatureStatus {
  if (!pr) return status
  const gives = status.kind === 'idle' || (status.kind === 'needsYou' && declared)
  if (!gives) return status
  const { threadId: _thread, lands: _lands, ...rest } = status
  return {
    ...rest,
    kind: 'idle',
    label: pr.unpushed > 0 ? `Pull request #${pr.number} open · ${pr.unpushed} not pushed` : `Pull request #${pr.number} open`,
    why: `${pullRequestTip({ number: pr.number, url: pr.url, unpushed: pr.unpushed }, branch, base)} The feature ships when it merges.`,
  }
}

/** The toast after "Check now" on a feature's request. */
export function featureCheckWords(found: 'merged' | 'closed' | 'open', number: number, title: string, base: string): string {
  if (found === 'closed') return `Pull request #${number} was closed without merging`
  if (found === 'open') return `Pull request #${number} is still open`
  return `Pull request #${number} merged into ${base}: ${title} is shipped`
}

const DISMISSED_KEY = 'runcastle.pullRequestClosedSeen'

/**
 * A lone feature's pull request, wired as an epic's is (`useEpicPullRequest`):
 * offered only for a feature with no epic where the project can open requests;
 * the dialog from the server's proposal; View, Update and Check now while the
 * request is open; one line once it was closed on GitHub without merging.
 */
export function useFeaturePullRequest(input: {
  projectId: string | undefined
  feature: { id: string; title: string; branch: string; baseBranch?: string | null; status: string } | undefined
  pullRequest: PullRequestView | null | undefined
  /** The feature merges into an epic's branch: the epic's own bar offers the request. */
  inEpic: boolean
  /** The server's step while a push runs (the busy note, kind 'opening'). */
  step: string | null
  onChanged: () => void
}) {
  const { projectId, feature, pullRequest, inEpic, step, onChanged } = input
  const toast = useToast()
  const base = pullRequest?.base ?? feature?.baseBranch ?? 'the base branch'
  const request = pullRequest?.state === 'open' ? pullRequest : null
  const supportQ = trpc.pullRequest.support.useQuery({ projectId: projectId ?? '' }, { enabled: !!projectId && !inEpic, staleTime: 60_000 })
  const [asking, setAsking] = useState<{ proposal: PullRequestProposal | null } | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const [pushing, setPushing] = useState(0)
  const [seen, setSeen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY)
    } catch {
      return null
    }
  })

  const proposeM = trpc.pullRequest.propose.useMutation({
    onSuccess: (proposal) => setAsking((a) => (a ? { proposal } : a)),
    onError: (e) => {
      setAsking(null)
      toast.push(e.message)
    },
  })
  const openM = trpc.pullRequest.open.useMutation({
    onSuccess: (pr) => {
      onChanged()
      setAsking(null)
      toast.push(`Pull request #${pr.number} opened`, 'success')
    },
    onError: (e) => setOpenError(e.message),
  })
  const updateM = trpc.pullRequest.update.useMutation({
    onSuccess: (pr) => {
      onChanged()
      toast.push(updatedWords(pushing, pr.number), 'success')
    },
    onError: (e) => toast.push(e.message),
  })
  const checkM = trpc.pullRequest.check.useMutation({
    onSuccess: (res) => {
      onChanged()
      if (!request) return
      const found = checkFound(res, request.id)
      toast.push(featureCheckWords(found, request.number, feature?.title ?? 'the feature', base), found === 'merged' ? 'success' : 'info')
    },
    onError: (e) => toast.push(e.message),
  })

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
      {...(openM.isPending && step ? { step } : {})}
      {...(openError && !openM.isPending ? { error: openError } : {})}
      onCancel={close}
      onOpen={(draft) => {
        const proposal = asking.proposal
        if (!proposal || !feature) return
        setOpenError(null)
        openM.mutate({
          target: { kind: 'feature', featureId: feature.id },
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

  const closed = pullRequest?.state === 'closed' && feature?.status !== 'shipped' && seen !== pullRequest.id ? pullRequest : null
  const closedNotice: ReactNode = closed ? (
    <Notice
      tone="quiet"
      role="status"
      title={`Pull request #${closed.number} was closed on GitHub without merging. Nothing landed on ${base}; you can merge here or open a new one.`}
      actions={
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            try {
              localStorage.setItem(DISMISSED_KEY, closed.id)
            } catch {
              // Private mode: the line goes for this page only.
            }
            setSeen(closed.id)
          }}
        >
          Dismiss
        </Button>
      }
    />
  ) : null

  return {
    offered: !inEpic && supportQ.data?.ok === true,
    request,
    base,
    ask: () => {
      if (!feature || asking || proposeM.isPending) return
      setOpenError(null)
      setAsking({ proposal: null })
      proposeM.mutate({ target: { kind: 'feature', featureId: feature.id } })
    },
    busy: (updateM.isPending ? 'updating' : checkM.isPending ? 'checking' : null) as 'updating' | 'checking' | null,
    view: () => {
      if (request) window.open(request.url, '_blank', 'noopener,noreferrer')
    },
    update: () => {
      if (!request || updateM.isPending) return
      setPushing(request.unpushed)
      updateM.mutate({ id: request.id })
    },
    check: () => {
      if (projectId && !checkM.isPending) checkM.mutate({ projectId })
    },
    dialog,
    closedNotice,
  }
}
