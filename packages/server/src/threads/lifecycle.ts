import { execFileSync } from 'node:child_process'
import { DEFAULT_RUNTIME, stoppedByShutdown, type SessionRow } from '@runcastle/core'
import { featureDocsRel } from '@runcastle/core/paths'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { events } from '../db/schema'
import type { AppCtx } from '../db/types'
import { chatKickoffHeader, kickoffFor } from '../launcher/launcher'
import { setThreadPurpose } from '../launcher/sessions'
import { closeBrowsers } from '../services/agent-browsers'
import { stopDesignServerForSession } from '../services/design'
import { startDocsWatch } from '../services/docs-watch'
import { emitForSession } from '../services/events'
import { releaseLeadDrive } from '../services/git'
import { clearWait, waitOf } from '../services/waits'
import { reopenIfClosed } from '../services/epic-close'
import { getFeatureRow, listSessionsByFeature, tryGetFeature } from '../services/repo'
import { questionsTurnEnded } from '../services/questions'
import { followProjectBranch } from '../services/orchestrator-folder'
import { noteResolvedMerge } from '../services/resolved-merge'
import { getWorker, humanWrote, isWorkerThread, workerAskAnswered, workerAskOpened, workerKickoff, workerStopped, workerTurnEnded } from '../workers/service'
import type { ThreadLifecycle } from './host'
import { readThreadEvents } from './log'
import { questionsNeed } from './read'
import { recentTalk } from './recent-talk'

/**
 * What the server does around a thread's process (chat-as-web-components;
 * ADR-0015) — the work a terminal's spawn and exit used to do, now hung on the
 * agent host:
 *
 * - a resumed main chat hears the feature's current state with the first
 *   prompt after its process starts (`one-chat-per-feature` decision 13);
 * - a thread whose conversation could not be loaded is briefed again, as a
 *   new conversation of its kind is, and the orchestrator is told how its talk
 *   ended;
 * - a feature conversation's docs are watched while it runs;
 * - a self-planning run says when its planning turn is over;
 * - a stopped project conversation lands its commits, as a closed terminal did;
 * - the browsers a stopped thread's agent opened are closed.
 *
 * `session.process_started` / `session.process_stopped` put the process on the
 * timeline, where the orchestrator's notifier reads them.
 */
export function threadLifecycle(ctx: AppCtx): ThreadLifecycle {
  return {
    opening: (row) => resumeHeader(ctx, row) ?? withoutMemory(ctx, row),

    // The orchestrator's folder moves to its branch's tip before each turn (one-lasting-orchestrator-chat).
    beforeTurn: (row) => (row.orchestrator ? followProjectBranch(ctx, row) : undefined),

    briefing: (row) => {
      const worker = row.kind === 'worker' ? getWorker(ctx, row.id) : undefined
      return worker ? workerKickoff(ctx, worker) : [kickoffFor(ctx, row), talkSoFar(row)].filter(Boolean).join('\n\n')
    },

    started(row, source) {
      if (row.featureId && (row.kind === 'chat' || row.kind === 'side')) startDocsWatch(ctx, getFeatureRow(ctx, row.featureId))
      emitForSession(ctx, row, {
        type: 'session.process_started',
        message: `${row.kind} thread's agent started`,
        data: { sessionId: row.id, kind: row.kind, source },
      })
    },

    turnEnded(row, source, end) {
      if (isWorkerThread(ctx, row.id)) void workerTurnEnded(ctx, row, end).catch((err) => console.error(`worker ${row.id}: handback`, err))
      // Stopped with pushed questions open: the one ping for them (questions-arrive-while-the-agent-works decision 5).
      questionsTurnEnded(ctx, row, end)
      // Only runcastle's prompt is the planning errand; what the human types into it after is a chat.
      // One that compacts at a milestone and carries on is still planning.
      if (source !== 'runcastle' || end.carriesOn) return
      endSelfPlan(ctx, row)
    },

    stopped(row, reason, startedBy) {
      // Its browsers outlive it: agent-browser detaches them (agents-leave-no-browsers-behind decision 2).
      void closeBrowsers(row.id)
      if (isWorkerThread(ctx, row.id)) void workerStopped(ctx, row, reason).catch((err) => console.error(`worker ${row.id}: stop`, err))
      // A planning run stopped mid-turn (the human's Stop, a crash) is over too; one a shutdown
      // cut off is woken as one at the next boot, which closes it if it is not (a-restart-wakes-the-chats-it-cut-off).
      if (reason !== 'shutdown' || !stoppedByShutdown(readThreadEvents(row.id))) endSelfPlan(ctx, row)
      // An idle stop is invisible to the human, so it leaves the design server they may be looking at.
      if (reason !== 'idle' || row.purpose === 'self-plan') stopDesignServerForSession(ctx, row)
      // A lead's drive goes back when its session ends, as a review's does when its worker ends.
      if (row.kind === 'chat' && row.featureId) {
        void releaseLeadDrive(ctx, row.id, row.featureId).catch((err) => console.error(`lead ${row.id}: drive release`, err))
      }
      const feature = row.featureId ? tryGetFeature(ctx, row.featureId) : null
      if (feature && row.runtime === 'codex') void noteResolvedMerge(ctx, row, feature).catch(() => {})
      emitForSession(ctx, row, {
        type: 'session.process_stopped',
        message: `${row.kind} thread's agent stopped (${reason})`,
        data: { sessionId: row.id, kind: row.kind, reason, startedBy },
      })
    },

    // The human writing anywhere lifts an account hold on the worker queue (burns-become-workers decision 21).
    // The human writing in a chat answers what its agent waited on them for (needs-you decision 7).
    // Writing in a completed or archived epic brings it back (close-and-delete-epics decision 1; an-epic-has-its-own-branch decision 9).
    humanPrompted(row) {
      humanWrote(ctx, row)
      clearWait(ctx, row.id, 'human')
      reopenIfClosed(ctx, row.id)
    },

    // A worker halted on an ask reads "needs you" until it is answered.
    askOpened(row, kind) {
      if (row.kind === 'worker') workerAskOpened(ctx, row.id, kind)
    },

    askAnswered(row) {
      clearWait(ctx, row.id, 'answered')
      if (row.kind === 'worker') workerAskAnswered(ctx, row.id)
    },
  }
}

/**
 * A self-planning run is over: say whether the plan is complete, and make the
 * thread the lead's ordinary chat again, so asks reach the human. The run is
 * complete when it ended waiting on the human (`wait_for_you`: the decisions it
 * made for them, or a question it could not answer itself; or questions it pushed), or when it went on
 * to build: it started a worker, or committed work beyond the feature's docs,
 * after it began (building-starts-without-a-plan-approval decision 5). One that
 * ended with none of these just ends, and reads idle (needs-you decision 2).
 * No-op for a thread with any other purpose.
 */
export function endSelfPlan(ctx: AppCtx, row: SessionRow): void {
  if (row.purpose !== 'self-plan' || !row.featureId) return
  const featureId = row.featureId
  const complete = waitOf(ctx, row.id) !== null || questionsNeed(row.id) !== null || builtSince(ctx, row, featureId, selfPlanStartedAt(ctx, row, featureId))
  emitForSession(ctx, row, {
    type: 'session.self_plan_ended',
    message: complete ? 'planning finished' : 'planning stopped before the plan was complete',
    data: { sessionId: row.id, complete },
  })
  setThreadPurpose(ctx, row.id, null)
}

/** When the thread's current planning errand began: its newest launch or purpose change to it, else the row's creation. */
function selfPlanStartedAt(ctx: AppCtx, row: SessionRow, featureId: string): number {
  const starts = ctx.db
    .select({ ts: events.ts, data: events.data })
    .from(events)
    .where(and(eq(events.featureId, featureId), inArray(events.type, ['session.launching', 'session.purpose_set'])))
    .orderBy(desc(events.id))
    .all()
  const start = starts.find((e) => {
    const data = e.data as { sessionId?: unknown; purpose?: unknown } | null
    return data?.sessionId === row.id && data.purpose === 'self-plan'
  })
  return start?.ts ?? row.createdAt ?? 0
}

/** Whether the feature was built on since `since`: a worker started, or a commit touched more than its docs. */
function builtSince(ctx: AppCtx, row: SessionRow, featureId: string, since: number): boolean {
  if (listSessionsByFeature(ctx, featureId).some((s) => s.kind === 'worker' && (s.createdAt ?? 0) >= since)) return true
  const slug = tryGetFeature(ctx, featureId)?.slug
  if (!slug) return false
  try {
    const out = execFileSync(
      'git',
      ['log', `--since=@${Math.floor(since / 1000)}`, '--no-merges', '--format=%H', '--', '.', `:(exclude)${featureDocsRel(slug)}`],
      { cwd: row.worktreePath, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 },
    )
    return out.trim() !== ''
  } catch {
    return false
  }
}

/** The feature state a resumed main chat is handed with its first prompt; nothing for a new conversation. */
export function resumeHeader(ctx: AppCtx, row: SessionRow): string | undefined {
  if (row.kind !== 'chat' || !row.featureId || !row.ccSessionId) return undefined
  return chatKickoffHeader(ctx, getFeatureRow(ctx, row.featureId), row.runtime ?? DEFAULT_RUNTIME)
}

/** How the orchestrator's talk ended, for an agent that starts it without its conversation; nothing for any other thread. */
function talkSoFar(row: SessionRow): string | undefined {
  return row.orchestrator ? recentTalk(readThreadEvents(row.id)) : undefined
}

/** The briefing of an orchestrator whose chat holds a talk but has no conversation on record; nothing for a chat just made. */
function withoutMemory(ctx: AppCtx, row: SessionRow): string | undefined {
  const talk = row.ccSessionId ? undefined : talkSoFar(row)
  return talk && `${kickoffFor(ctx, row)}\n\n${talk}`
}
