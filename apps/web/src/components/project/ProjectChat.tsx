import type { ReactNode } from 'react'
import type { ThreadEntry } from '../../lib/chat-thread'
import type { SessionBranchApi } from '../../lib/use-session-branch'
import { BranchMenu } from '../../ui'
import { newChatDraftKey } from '../../lib/new-door'
import { ThreadColumn, type RoutingDockProps } from '../chat/ThreadColumn'

/**
 * A project conversation in the Orchestrator's chat column (design-mode
 * decision 11), live or long finished: a thread like every feature's chat
 * (chat-as-web-components decision 7). It opens at once from its log; sending
 * in a finished one picks that conversation back up, and the first message in
 * a new one starts it. With no id, it is the chat a project with none opens on:
 * `start` makes its thread on the first message.
 *
 * The line under the composer says where its work lands; until the first
 * message that is the landing branch's menu, the one choice a new chat takes.
 *
 * Unstarted, it is the New screen (new-work-finds-its-own-home decision 9):
 * the sidebar's Ask box opens it holding what was typed there, and its first
 * reply decides where the work goes, docking the routing card.
 */
export function ProjectChat({
  threadId,
  label = 'Epic chat',
  runtime,
  start,
  startsAs,
  onStarted,
  onOpenThread,
  landing,
  epic,
  routing,
  tail,
  composerStrip,
  home,
  questionsAside,
}: {
  threadId: string | null
  /** What the column is called to a screen reader: "New chat" until it is an epic. */
  label?: string
  runtime?: ThreadEntry['runtime']
  start?: () => Promise<string>
  startsAs?: { projectId: string; kind: 'project' }
  onStarted?: (threadId: string) => void
  onOpenThread: (threadId: string) => void
  landing: SessionBranchApi
  /**
   * Set for an epic's chat (an-epic-has-its-own-branch decision 1): its work
   * stays on its own branch until the human merges it, so the line under the
   * composer names that branch instead of "Lands on main". No branch yet, no line.
   */
  epic?: { branch?: string }
  /** Where the New chat's routing card sends work, and where accepting it lands. */
  routing?: RoutingDockProps
  /** At the thread's end: an epic's close offer (close-and-delete-epics decision 8). */
  tail?: ReactNode
  /** Right above the composer: a closed epic's line (decision 10). */
  composerStrip?: ReactNode
  /** The project's home around the unstarted New screen (a-home-screen-worth-opening decision 7). */
  home?: { backdrop: ReactNode; below?: ReactNode; centred: boolean }
  /** The epic's questions are answered in the panel: see ThreadColumn's `questionsAside`. */
  questionsAside?: { open: () => void; shown: boolean }
}) {
  return (
    <ThreadColumn
      label={label}
      threadId={threadId}
      {...(runtime ? { runtime } : {})}
      {...(start ? { start } : {})}
      {...(startsAs
        ? {
            startsAs,
            draftKey: newChatDraftKey(startsAs.projectId),
            placeholder: 'Describe the work. Paste a spec or drop pictures in.',
            door: true,
          }
        : {})}
      {...(routing ? { routing } : {})}
      {...(tail ? { tail } : {})}
      {...(composerStrip ? { composerStrip } : {})}
      {...(home ? { home } : {})}
      {...(questionsAside ? { questionsAside } : {})}
      {...(onStarted ? { onStarted } : {})}
      onOpenThread={onOpenThread}
      // The home's question only stands on the New screen (unstarted) or with the
      // home around it: an older empty New chat opened from the epics list falls
      // back to the plain empty chat.
      {...(home || startsAs ? { empty: <OrchestratorOpening /> } : {})}
      {...(epic
        ? epic.branch
          ? { meta: `Works on ${epic.branch}` }
          : {}
        : landing.value
          ? { meta: `Lands on ${landing.value}` }
          : {})}
      startMeta={
        <BranchMenu
          prefix="Lands on"
          className="-ml-2"
          value={landing.value}
          branches={landing.branches}
          detected={landing.detected}
          missing={landing.missing}
          disabled={landing.picking}
          onPick={landing.pick}
        />
      }
    />
  )
}

/**
 * The New screen nobody has written in yet, the project's home: the one
 * question it is here for, alone, in display type (a-home-screen-worth-opening
 * decision 14). Its first reply decides where the
 * work goes (new-work-finds-its-own-home decision 8).
 */
export function OrchestratorOpening() {
  return (
    <h2 className="m-0 animate-rise-in text-center text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance text-text">
      What are we building?
    </h2>
  )
}
