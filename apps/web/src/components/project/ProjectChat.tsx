import type { ReactNode } from 'react'
import type { ThreadEntry } from '../../lib/chat-thread'
import type { SessionBranchApi } from '../../lib/use-session-branch'
import { BranchMenu } from '../../ui'
import { newChatDraftKey } from '../../lib/new-door'
import { ThreadColumn, type RoutingDockProps } from '../chat/ThreadColumn'
import { OrchestratorTile } from '../SidebarParts'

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
  routing,
  tail,
  composerStrip,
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
  /** Where the New chat's routing card sends work, and where accepting it lands. */
  routing?: RoutingDockProps
  /** At the thread's end: an epic's close offer (close-and-delete-epics decision 8). */
  tail?: ReactNode
  /** Right above the composer: a closed epic's line (decision 10). */
  composerStrip?: ReactNode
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
      {...(onStarted ? { onStarted } : {})}
      onOpenThread={onOpenThread}
      empty={<OrchestratorOpening />}
      {...(landing.value ? { meta: `Lands on ${landing.value}` } : {})}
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
 * The New screen nobody has written in yet: the hub in its accent tile, the
 * one question it is here for, and where the work can go (new-work-finds-its-own-home
 * decision 8): its first reply makes a quick feature or an epic, or sends the
 * work to an epic already open.
 */
export function OrchestratorOpening() {
  return (
    <div className="flex animate-rise-in flex-col items-center gap-4 text-center">
      <OrchestratorTile large />
      <div className="flex flex-col items-center gap-1.5">
        <h2 className="m-0 text-xl font-semibold tracking-tight text-text">What are we building?</h2>
        <p className="m-0 max-w-[46ch] text-sm text-pretty text-text-tertiary">
          Say what you want, as long as you like. A small fix becomes a quick feature, something bigger becomes an epic, and work
          that fits an epic you have goes there. You always choose.
        </p>
      </div>
    </div>
  )
}
