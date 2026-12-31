import { useCallback, useEffect, useState } from 'react'
import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { BranchMenu } from '../../ui'
import { IconAlert, IconBranch } from '../../icons'
import type { ThreadEntry } from '../../lib/chat-thread'
import { BranchSheet } from '../EpicMainBar'
import { PhoneChatBar, type PhoneBarAction } from '../phone/PhoneChatBar'
import type { ComponentProps } from 'react'

/**
 * The branch new work starts from and merges back to
 * (one-lasting-orchestrator-chat decision 5): read, changed and, while none is
 * settled, picked. A pick is saved as the project's at once. Opening the menu
 * shows what is known, then what the remote has gained since the last fetch.
 */
export function useNewWorkBranch(projectId: string) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const q = trpc.project.newWorkBranch.useQuery({ projectId })
  const { refetch } = q
  const reread = useCallback(() => void refetch({ cancelRefetch: false }), [refetch])
  // A `git switch` in a terminal beside the browser hides no tab, so the query's own refetch on return misses it.
  useEffect(() => {
    window.addEventListener('focus', reread)
    return () => window.removeEventListener('focus', reread)
  }, [reread])
  const fetching = trpc.project.fetchBranches.useMutation({
    onSuccess: () => utils.project.newWorkBranch.invalidate({ projectId }),
    // The known list stands.
    onError: () => undefined,
  })
  const choose = trpc.project.chooseNewWorkBranch.useMutation({
    onSuccess: () => {
      void utils.project.newWorkBranch.invalidate()
      void utils.settings.get.invalidate()
    },
    onError: (e) => toast.push(e.message),
  })
  return {
    branch: q.data,
    checking: fetching.isPending,
    saving: choose.isPending,
    opened: () => {
      reread()
      if (!fetching.isPending) fetching.mutate({ projectId })
    },
    pick: (branch: string) => {
      if (branch !== q.data?.value) choose.mutate({ projectId, branch })
    },
  }
}

/** The words for a branch, or for the pick that is owed. */
function owed(gone: string | undefined): string {
  return gone ? `${gone} is gone. Pick a branch` : 'Pick a branch'
}

/**
 * The orchestrator's status in its top bar: "New work starts from main", as the
 * menu that changes it, where an epic's bar names its target. While a pick is
 * owed it says so in the warning colour.
 */
export function NewWorkBranch({ projectId }: { projectId: string }) {
  const { branch, checking, saving, opened, pick } = useNewWorkBranch(projectId)
  if (!branch) return null
  const { value, gone } = branch
  return (
    <span
      data-new-work-branch=""
      className="flex min-w-0 items-center"
      title={value ? `New work starts from ${value} and merges back to it` : gone ? `${gone} no longer exists` : 'Pick the branch new work starts from and merges back to'}
    >
      <BranchMenu
        prefix="from"
        align="start"
        value={value}
        label={
          <span className="flex min-w-0 items-center gap-1.5">
            {value ? <IconBranch size={14} className="shrink-0 text-icon" /> : <IconAlert size={14} className="shrink-0 text-warning" />}
            <span className="min-w-0 truncate">
              {value ? (
                <>
                  <span className="@max-[560px]/topbar:sr-only">New work starts from </span>
                  {value}
                </>
              ) : (
                owed(gone)
              )}
            </span>
          </span>
        }
        branches={branch.branches}
        remoteBranches={branch.remoteBranches}
        detected={branch.detected}
        checkout={branch.checkout}
        onOpen={opened}
        checking={checking}
        missing={!value}
        disabled={saving}
        className="-ml-2"
        onPick={pick}
      />
    </span>
  )
}

/** The orchestrator's phone bar: the same branch, as a line of its "…" sheet that opens the list. */
export function OrchestratorPhoneBar({ projectId, ...bar }: { projectId: string } & Omit<ComponentProps<typeof PhoneChatBar>, 'actions'>) {
  const { branch, opened, pick } = useNewWorkBranch(projectId)
  const [choosing, setChoosing] = useState(false)
  const line: PhoneBarAction | null = branch
    ? {
        key: 'newWorkBranch',
        icon: branch.value ? <IconBranch /> : <IconAlert className="text-warning" />,
        label: branch.value ? `New work starts from ${branch.value}` : owed(branch.gone),
        hint: branch.value ? 'Change the branch' : 'New work waits for it',
        onClick: () => {
          opened()
          setChoosing(true)
        },
      }
    : null
  return (
    <>
      <PhoneChatBar {...bar} {...(line ? { actions: [line] } : {})} />
      {branch && (
        <BranchSheet
          open={choosing}
          title="New work starts from"
          value={branch.value}
          list={{
            branches: [...branch.branches, ...branch.remoteBranches],
            detected: branch.detected,
            ...(branch.checkout ? { checkout: branch.checkout } : {}),
          }}
          onPick={(b) => {
            setChoosing(false)
            pick(b)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}

/** Whether the orchestrator's conversation has begun: something was said in it, by either side. */
export function hasBegun(chat: ThreadEntry | undefined): boolean {
  return !!chat && (chat.lastHumanAt !== undefined || chat.state !== 'idle' || chat.updatedAt > chat.createdAt)
}
