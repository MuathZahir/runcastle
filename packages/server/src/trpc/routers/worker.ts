import { workerPlacement } from '@runcastle/core'
import type { Need, WorkerPlacement, WorkerRow } from '@runcastle/core'
import * as z from 'zod'
import type { AppCtx } from '../../db/types'
import { askWorkerToHandBack, listLiveWorkers, listProjectWorkers, listWorkers, locateWorker, queueHoldOf, startUnassignedWorker, turnRunning } from '../../workers/service'
import { workerPreviewPath } from '../../routes/design-pass-paths'
import { phoneDesignPort } from '../../services/phone-link'
import { publicProcedure, router } from '../context'
import { loadThreads, threadNeed } from '../../threads/read'
import { getLimitHold } from '../../launcher/sessions'

/** A worker as the web lists it: its row, its preview's entry path and port, any account hold it waits behind, and when the usage limit lets its chat carry on. */
type ListedWorker = WorkerRow & { previewPath: string | null; passPort: number; heldBy: string | null; placement: WorkerPlacement | null; need: Need | null; turnRunning: boolean; limitUntil: number | null }

function listed(ctx: AppCtx, w: WorkerRow): ListedWorker {
  return {
    ...w,
    previewPath: w.previewPort !== null && w.devServer ? workerPreviewPath(w.id) : null,
    passPort: phoneDesignPort(ctx.config),
    heldBy: queueHoldOf(ctx, w),
    placement: workerPlacement(w),
    need: threadNeed(ctx, w),
    // A worker `working` by status with no turn running reads Idle (needs-you decision 6).
    turnRunning: turnRunning(ctx, w.id),
    // The usage limit holds its chat until then: it reads "Waiting for the usage limit", not Idle.
    limitUntil: getLimitHold(ctx, w.id)?.at ?? null,
  }
}

/** The rows as the web lists them, their chats' logs loaded first so a long one never holds the server up. */
async function listedAll(ctx: AppCtx, rows: WorkerRow[]): Promise<ListedWorker[]> {
  await loadThreads(rows.map((w) => w.id))
  return rows.map((w) => listed(ctx, w))
}

/**
 * Interactive workers as the web drives them (docs/features/interactive-workers):
 * the feature's worker rows nested under its sidebar row, the project-wide live
 * list behind every feature's rows, the "+" that starts a worker
 * with no assignment (decision 7), and a worker's Hand back button (decision 5).
 * Thin over `workers/service.ts`, which owns the events.
 */
export const workerRouter = router({
  /**
   * The feature's workers, oldest first; the web groups them by status. Each
   * carries its preview's entry path on the design pass-through (decision 15),
   * which the web puts behind the listener's origin on `passPort`, and, for a
   * queued worker its runtime's account hold keeps from starting, why
   * (`heldBy`, burns-become-workers decision 21).
   */
  list: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .query(({ ctx, input }): Promise<ListedWorker[]> => listedAll(ctx, listWorkers(ctx, input.featureId))),

  /**
   * The project's own workers, owned by no feature: a project drive's Scenarios
   * worker, listed with the project's chats (drive-chats-become-workers decision 2).
   */
  listProject: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }): Promise<ListedWorker[]> => listedAll(ctx, listProjectWorkers(ctx, input.projectId))),

  /**
   * Every feature's live workers in the project — not handed back, landed or
   * dropped — oldest first, each carrying its `featureId`: the rows the sidebar
   * nests under each feature (workers-nest-under-their-feature decision 2).
   */
  listLive: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }): Promise<ListedWorker[]> => listedAll(ctx, listLiveWorkers(ctx, input.projectId))),

  /**
   * A worker's feature (id and slug), so a `worker:<id>` link in a chat can
   * open its chat (chats-link-to-what-they-name). Null for an unknown id, a
   * worker owned by no feature, and a worker of another project.
   */
  locate: publicProcedure
    .input(z.object({ projectId: z.string(), workerId: z.string() }))
    .query(({ ctx, input }) => locateWorker(ctx, input.projectId, input.workerId)),

  /** The "+": a worker the human starts, with no assignment, that waits for them. */
  startUnassigned: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .mutation(({ ctx, input }) => startUnassignedWorker(ctx, input.featureId)),

  /** Hand back: tell the worker to write its summary and hand back. */
  handBack: publicProcedure
    .input(z.object({ workerId: z.string() }))
    .mutation(({ ctx, input }) => askWorkerToHandBack(ctx, input.workerId)),
})
