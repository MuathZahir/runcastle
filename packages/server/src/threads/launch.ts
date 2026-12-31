import { eq } from 'drizzle-orm'
import { DEFAULT_RUNTIME, resolvePreparedSettings, type Feature, type ModelPick, type ModelRun, type ModelStep, type Project, type SessionRow } from '@runcastle/core'
import { sessions } from '../db/schema'
import { getSessionRow } from '../launcher/sessions'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { serverUrlFor } from '../launcher/artifacts'
import { ensureFeatureWorktree, preparedFeatureFolder } from '../launcher/launcher'
import { runtimeAdapterFor } from '../launcher/runtimes'
import type { AcpLaunchSpec, RuntimeLaunchInput } from '../launcher/runtimes/types'
import { preparedChatPlace, projectChatPlace } from '../services/epic-branch'
import { featurePick, modelRunFor } from '../services/model-settings'
import { preparedFolderOf, releaseFolder } from '../services/prepared-folders'
import { openCount as openProjectNoteCount } from '../services/project-notes'
import { getFeatureRow, projectForFeature, requireProjectById } from '../services/repo'
import { listScenarioPaths } from '../services/scenarios'
import { clearEndedErrand } from '../services/resolved-merge'
import { agentBrowserEnv } from '../services/agent-browsers'
import { hostGatesReviewBriefing, hostReviewBriefing, hostReviewEnv, isHostReview } from '../workers/review'
import { getWorker, hostWorkerPlace } from '../workers/service'
import { hostWorkerBriefing } from '../workers/worker'
import { driveWorkerBriefing, driveWorkerOf } from '../workers/drive'

/**
 * How a thread's agent is launched over ACP: its runtime's {@link AcpLaunchSpec}
 * for the row, briefed as the terminal launch briefed the same kind. The brief
 * is written each time the thread's process starts, so it carries the state of
 * that moment (the feature, the failing drive, the open notes) rather than the
 * state of the click that created the row. `early`: it starts as the human types,
 * with nothing sent, so finished work must stay as it is ({@link workFinished}).
 */
export async function acpLaunchFor(ctx: AppCtx, row: SessionRow, early = false): Promise<AcpLaunchSpec> {
  const runtime = runtimeAdapterFor(row.runtime ?? DEFAULT_RUNTIME)
  const ready = runtime.checkReady()
  if (!ready.ok) throw new GateError(`${ready.reason}. ${ready.doctorHint}`)
  const input = await acpLaunchInput(ctx, row, early)
  adoptWorktree(ctx, row, input.worktreePath)
  const spec = await runtime.acpLaunch(input)
  // Whatever browsers it opens are its own, and close with it (agents-leave-no-browsers-behind decisions 1, 2).
  return { ...spec, env: { ...agentBrowserEnv(row.id), ...spec.env } }
}

/**
 * A thread with no conversation yet starts wherever its kind's worktree is NOW,
 * not where its row was made: the folder may have gone (an archive, a sweep),
 * and in a test drive the row was copied from the live install and names the
 * live install's own worktree (drives-never-touch-real-conversations). The row
 * takes the new folder, so the agent's process and its session open there. A
 * thread with a conversation keeps its folder: its conversation resumes from it.
 */
function adoptWorktree(ctx: AppCtx, row: SessionRow, worktreePath: string): void {
  if (row.ccSessionId || row.worktreePath === worktreePath) return
  ctx.db.update(sessions).set({ worktreePath }).where(eq(sessions.id, row.id)).run()
}

/** Whether the chat's work is over: a completed or archived epic, a merged or archived feature. */
export function workFinished(ctx: AppCtx, row: SessionRow): boolean {
  if (!row.featureId) return row.closedAt !== undefined || row.archivedAt !== undefined
  const { status } = getFeatureRow(ctx, row.featureId)
  return status === 'shipped' || status === 'archived'
}

/**
 * A message takes over an agent that opened in a finished chat's prepared
 * folder: the chat is placed as any launch places it, which checks the branch
 * out in that folder (cutting it first for an epic just reopened). Throws when
 * the chat now works in another folder, so the message gets a start of its own.
 * Nothing for any other chat.
 */
export async function settlePreparedFolder(ctx: AppCtx, thread: SessionRow): Promise<void> {
  const opened = preparedFolderOf(thread.id)
  if (opened === undefined) return
  const row = getSessionRow(ctx, thread.id) ?? thread
  const project = rowProject(ctx, row)
  const now = row.featureId
    ? await ensureFeatureWorktree(ctx, project, getFeatureRow(ctx, row.featureId))
    : (await projectChatPlace(ctx, project, row)).worktreePath
  if (now !== opened) throw new Error(`it opened in ${opened}, but the chat now works in ${now}`)
  await releaseFolder(row.id)
}

function rowProject(ctx: AppCtx, row: SessionRow): Project {
  return row.featureId ? projectForFeature(ctx, getFeatureRow(ctx, row.featureId)) : requireProjectById(ctx, row.projectId as string)
}

/**
 * The kind of work a thread runs as (a-models-page-you-can-scan, decision 9),
 * and the pick that wins over its row: a lead's for its worker.
 */
function rowWork(ctx: AppCtx, row: SessionRow): { kind: ModelStep; pick: ModelPick | null } {
  switch (row.kind) {
    // A feature's lead and its side chats, on the feature's own pick (the epic's, decision 8) before the row.
    case 'chat':
    case 'side': {
      return { kind: 'chat', pick: row.featureId ? featurePick(getFeatureRow(ctx, row.featureId)) : null }
    }
    case 'project':
      return { kind: 'project', pick: null }
    // Host-side drive work, on the Test drives row (`prepare`).
    case 'scenario':
    case 'drive-fix':
      return { kind: 'prepare', pick: null }
    case 'worker': {
      // A drive worker runs on the Test drives row, as the chats it replaces did (drive-chats-become-workers decision 9).
      if (driveWorkerOf(ctx, row)) return { kind: 'prepare', pick: null }
      const w = getWorker(ctx, row.id)
      return { kind: w?.kind === 'review' ? 'review' : 'worker', pick: w?.modelPicked ? { model: w.model } : null }
    }
  }
}

/**
 * What runcastle launches a thread of the row's kind on now, as the model
 * table (and its project) resolve it: the model, and the effort and fast mode
 * applied as its session opens (decision 18).
 */
export function resolvedThreadRun(ctx: AppCtx, row: SessionRow): ModelRun {
  const { kind, pick } = rowWork(ctx, row)
  return modelRunFor(ctx, kind, rowProject(ctx, row), pick)
}

/**
 * The posture of the host-side kinds (`drive-fix`, `scenario`, and the host workers), which
 * work in the human's own checkout. Claude runs them without prompts and the
 * checkout guard (a pre-tool hook, which holds under bypass) refuses what the
 * prompts used to catch. Codex never asks, and passes no mode so it keeps its
 * `workspace-write` sandbox: the only bound on shell writes in that checkout.
 */
function hostSidePosture(runtime: string): { permissionMode?: string } {
  return runtime === 'claude-code' ? { permissionMode: 'bypassPermissions' } : {}
}

/**
 * Why an old side chat takes no message and starts no agent (interactive-workers
 * decisions 7, 23): workers replaced side chats, and the ones made before stay
 * as read-only transcripts.
 */
export const OLD_DRIVE_CHAT_READ_ONLY =
  'this is an old drive chat, kept as a read-only transcript since the drive\'s chats became workers — ' +
  'press Fix drive or New scenario in a drive to start one'

/** Why a New chat the upgrade ended takes no message and never opens again (one-lasting-orchestrator-chat decision 7). */
export const NEW_CHAT_ENDED =
  'This chat ended when the project got its one orchestrator chat. It stays here to read and takes no more messages: carry it on with the orchestrator.'

/** Why the orchestrator's chat is never branched (decision 10): that would make a second one. */
export const ORCHESTRATOR_NOT_BRANCHED =
  'The orchestrator is one chat that stays, so it has no branches. Say it in the same chat instead.'

/** Why an old side chat takes no message and starts no agent (see above). */
export const OLD_SIDE_CHAT_READ_ONLY =
  'this is an old side chat, kept as a read-only transcript since workers replaced side chats — ' +
  'to carry it on, start a worker with "+" on the feature and paste what it needs'

/**
 * What the thread's runtime is handed: the row's kind's brief, as each of
 * today's launchers wrote it, and the kind's permission posture (which
 * `acpLaunch` turns into the session mode).
 */
export async function acpLaunchInput(ctx: AppCtx, thread: SessionRow, early = false): Promise<RuntimeLaunchInput> {
  // An errand that is over is not handed on (`honest-token-counts` decision 12).
  const row = clearEndedErrand(ctx, thread)
  const runtime = row.runtime ?? DEFAULT_RUNTIME
  const project = rowProject(ctx, row)
  const prepares = early && workFinished(ctx, row)
  const featureFolder = (feature: Feature) =>
    prepares ? preparedFeatureFolder(project, feature, row.id) : ensureFeatureWorktree(ctx, project, feature)
  const base = {
    session: row,
    project,
    config: ctx.config,
    worktreePath: row.worktreePath,
    serverUrl: serverUrlFor(ctx.config),
    model: row.model ?? resolvedThreadRun(ctx, row).id,
  }
  switch (row.kind) {
    case 'side':
      throw new GateError(OLD_SIDE_CHAT_READ_ONLY)
    case 'chat': {
      const feature = getFeatureRow(ctx, row.featureId as string)
      return {
        ...base,
        // The talk worktree may have gone since the row was made (an archive, a merge).
        worktreePath: await featureFolder(feature),
        feature,
        ...(row.purpose ? { purpose: row.purpose } : {}),
        // The feature's lead works while the human is away, and an approval
        // nobody answers stalls it; the line guard holds under bypass. On Codex
        // this is also what lifts the sandbox (`danger-full-access`): the lead
        // must install dependencies, which workspace-write cannot (no network,
        // package cache outside its folder). Codex never asks either way.
        permissionMode: 'bypassPermissions',
      }
    }
    case 'worker': {
      // A drive worker runs on the host, in the checkout the drive switched to, under the drive chats' posture
      // (drive-chats-become-workers decisions 1, 9); a project drive's Scenarios worker has no feature.
      const drive = driveWorkerOf(ctx, row)
      if (drive) {
        return {
          ...base,
          worktreePath: project.repoPath,
          ...(row.featureId ? { feature: getFeatureRow(ctx, row.featureId) } : {}),
          hostWorker: { briefing: await driveWorkerBriefing(ctx, drive, row, project), env: {} },
          ...hostSidePosture(runtime),
        }
      }
      const feature = getFeatureRow(ctx, row.featureId as string)
      const w = getWorker(ctx, row.id)
      // A drive review runs here, on the host, in the checkout the review drive holds (burns-become-workers decision 3).
      if (w && isHostReview(w)) {
        return {
          ...base,
          worktreePath: project.repoPath,
          feature,
          hostWorker: { briefing: hostReviewBriefing(w, project.repoPath), env: hostReviewEnv(w.id) },
          ...hostSidePosture(runtime),
        }
      }
      // A worker made since workers-build-in-the-feature-s-folder runs on the host, in the folder it was given:
      // the feature's own, or a worktree of its own (decisions 2, 3, 9).
      if (w && w.folder !== null) {
        // The feature's folder may have gone since (an archive); it comes back where it was.
        const folder = w.branch ? w.folder : await featureFolder(feature)
        const place = hostWorkerPlace(ctx, { ...w, folder })
        const briefing =
          w.kind === 'review'
            ? hostGatesReviewBriefing(w, folder)
            : hostWorkerBriefing(
                { label: w.label, kind: w.kind as 'with-you' | 'on-its-own' | 'unassigned', goal: w.goal, doneWhen: w.doneWhen },
                place!,
                resolvePreparedSettings(ctx.config, project),
              )
        return { ...base, worktreePath: folder, feature, hostWorker: { briefing, env: {} }, ...hostSidePosture(runtime) }
      }
      // A worker from before workers built on the host ran in a container, which runcastle no longer has: its conversation stays readable, nothing runs it.
      throw new GateError('this worker ran in a container, which runcastle no longer has: start a new worker instead')
    }
    case 'project': {
      if (row.newChatEndedAt !== undefined) throw new GateError(NEW_CHAT_ENDED)
      // An epic in its own folder on its branch; the orchestrator on the project's, detached (one-lasting-orchestrator-chat).
      const { worktreePath, branch, base: branchBase } = await (prepares ? preparedChatPlace : projectChatPlace)(ctx, project, row)
      return {
        ...base,
        worktreePath,
        projectBrief: {
          project,
          branch,
          ...(row.orchestrator ? { orchestrator: true } : {}),
          worktreePath,
          base: branchBase,
          openNotes: openProjectNoteCount(ctx, project.id),
        },
        // The orchestrator works while the human is away (`one-orchestrator-no-mode` decision 1).
        permissionMode: 'bypassPermissions',
      }
    }
    case 'drive-fix':
    case 'scenario':
      throw new GateError(OLD_DRIVE_CHAT_READ_ONLY)
  }
}
