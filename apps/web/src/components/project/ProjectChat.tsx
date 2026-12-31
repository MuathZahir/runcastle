import type { ReactNode } from 'react'
import type { ThreadEntry } from '../../lib/chat-thread'
import { newChatDraftKey } from '../../lib/new-door'
import { ThreadColumn } from '../chat/ThreadColumn'

/**
 * A project conversation in the Orchestrator's chat column (design-mode
 * decision 11), live or long finished: a thread like every feature's chat
 * (chat-as-web-components decision 7). It opens at once from its log; sending
 * in a finished one picks that conversation back up, and the first message in
 * a new one starts it. With no id, it is the chat a project with none opens on:
 * `start` makes its thread on the first message.
 *
 * An epic's line under the composer names the branch it works on. The
 * orchestrator has none: the branch new work starts from is in its top bar.
 *
 * While nothing is said in the orchestrator it is the New screen, the project's home.
 */
export function ProjectChat({
  threadId,
  label = 'Epic chat',
  runtime,
  start,
  startsAs,
  onStarted,
  onOpenThread,
  epic,
  orchestrator,
  closed,
  tail,
  composerStrip,
  home,
}: {
  threadId: string | null
  /** What the column is called to a screen reader. */
  label?: string
  runtime?: ThreadEntry['runtime']
  start?: () => Promise<string>
  startsAs?: { projectId: string; kind: 'project' }
  onStarted?: (threadId: string) => void
  onOpenThread: (threadId: string) => void
  /**
   * Set for an epic's chat (an-epic-has-its-own-branch decision 1): its work
   * stays on its own branch until the human merges it, so the line under the
   * composer names that branch. No branch yet, no line.
   */
  epic?: { branch?: string }
  /**
   * The project's one lasting chat (one-lasting-orchestrator-chat), begun or
   * not: its draft keeps one key for life, so any door can write in it, and
   * `door` counts the doors used, each of which gives its message box the focus.
   */
  orchestrator?: { projectId: string; door: number }
  /** In the message box's place: an old New chat that has ended. */
  closed?: ReactNode
  /** At the thread's end: an epic's close offer (close-and-delete-epics decision 8). */
  tail?: ReactNode
  /** Right above the composer: a closed epic's line (decision 10). */
  composerStrip?: ReactNode
  /** The project's home around the unstarted New screen (a-home-screen-worth-opening decision 7). */
  home?: { backdrop: ReactNode; below?: ReactNode; centred: boolean }
}) {
  return (
    <ThreadColumn
      label={label}
      threadId={threadId}
      {...(runtime ? { runtime } : {})}
      {...(start ? { start } : {})}
      {...(startsAs ? { startsAs } : {})}
      {...(orchestrator
        ? {
            draftKey: newChatDraftKey(orchestrator.projectId),
            keepDraftKey: true,
            placeholder: 'Ask anything, or describe the work. Paste a spec or drop pictures in.',
            door: orchestrator.door,
          }
        : {})}
      {...(closed ? { closed } : {})}
      {...(tail ? { tail } : {})}
      {...(composerStrip ? { composerStrip } : {})}
      {...(home ? { home } : {})}
      {...(onStarted ? { onStarted } : {})}
      // A branch of the orchestrator would be a second one (decision 10).
      {...(orchestrator ? {} : { onOpenThread })}
      {...(home ? { empty: <OrchestratorOpening /> } : {})}
      {...(epic?.branch ? { meta: `Works on ${epic.branch}` } : {})}
    />
  )
}

/**
 * The New screen nobody has written in yet, the project's home: the one
 * question it is here for, alone, in display type (a-home-screen-worth-opening
 * decision 14).
 */
export function OrchestratorOpening() {
  return (
    <h2 className="m-0 animate-rise-in text-center text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance text-text">
      What are we building?
    </h2>
  )
}
