import { AUTOSTART_FAILED, type DecidedWithoutYou, decidedWithoutYou, type Feature, type Project, unresolvedMergeConflict } from '@runcastle/core'
import { featureDocsRel, scenarioDataDir } from '@runcastle/core/paths'
import { rm } from 'node:fs/promises'
import type { AppCtx } from '../db/types'
import { busyOf, cleanUpInBackground, whileMerging } from './busy'
import { stopDesignServer } from './design'
import { GateError } from '../errors'
import { emit, listAfter } from './events'
import { retireShippedWorktree } from './feature-worktrees'
import { requireNotDraft } from './features'
import * as git from './git'
import { promoteOutcomeDoc } from './outcome'
import { refuseWhileRequestOpen } from './pull-request-rows'
import { clearFeatureWaits } from './waits'
import { decisionsDocAt, latestReadySummary } from './feature-summary'
import { deliverToLead } from './lead-delivery'
import { announceMerge, type ShippedData } from './orchestrator-notify'
import { getFeatureRow, projectForFeature, setFeatureStatus } from './repo'
import { startUpNextDependents } from './up-next'
import { removeFeatureWorkers } from '../workers/service'

/** What a merge click answers: landed, or the conflict and the files it stands on. */
export interface MergeFlowResult {
  ok: boolean
  conflict?: boolean
  base: string
  files: string[]
  /** A landed merge's commit, when it could be read. */
  sha?: string | null
}

/**
 * Merge a feature through runcastle's own record — the Merge button and the
 * orchestrator's `merge_feature` share this one flow, so either way the outcome
 * doc is promoted, the feature ships, its worktree is retired, and a conflict
 * lands on the timeline as `merge.conflict`.
 *
 * `opts.by` is the orchestrator thread whose `merge_feature` merged it, or
 * `runcastle` when a ready feature at "Involve me in: Nothing" merged by itself
 * (absent: the human). It rides on `feature.shipped`, with the merge commit, the
 * review summary and the decisions marked "Decided without you", so the
 * feature's epic hears who merged it and what was settled
 * (`autopilot-retires` decision 2); that news goes once the up-next drafts this
 * merge starts have started.
 */
export async function mergeFeatureFlow(
  ctx: AppCtx,
  featureId: string,
  opts: { by?: string } = {},
): Promise<MergeFlowResult> {
  const feature = getFeatureRow(ctx, featureId)
  requireNotDraft(feature)
  // An open pull request has taken this work over (open-a-pull-request-instead-of-merging decision 1):
  // the Merge button, `merge_feature` and the automatic merge at "Nothing" all pass here.
  refuseWhileRequestOpen(ctx, featureId)
  const project = projectForFeature(ctx, feature)
  const owner = { featureId }
  // A merge already running answers this click with a refusal, never a second merge.
  if (busyOf(owner)?.kind === 'merging') throw new GateError(`${feature.slug} is already merging`)
  // The click is answered once the merge has landed and the feature is marked
  // shipped; the rest runs after it (merge-answers-right-away decision 1).
  return whileMerging(ctx, owner, 'Getting ready…', async (step) => {
    // A test drive of THIS feature holds the main checkout on the feature
    // branch; stop it first (restores main) so the merge can proceed. This lets
    // the Merge button work whether or not the branch is currently test-driven.
    if (git.activeTestDriveFeatureId(project.id) === feature.id) {
      step('Stopping the test drive…')
      await git.testDrive(ctx, project, feature, 'stop')
    }
    // A project drive serves from the very checkout the merge commits in;
    // merging underneath its dev server would leave it describing old code.
    // Stop it the same way (project-level-test-drive decision 6).
    // An epic's feature merges in the epic's folder instead (an-epic-has-its-own-branch decision 2): the drive is left be.
    const drive = git.isEpicBranch(feature.baseBranch) ? null : git.activeDriveInfo(project.id)
    if (drive?.projectDrive) {
      step('Stopping the project drive…')
      await git.projectDrive(ctx, project, 'stop')
    }
    step('Merging…')
    const delta = await git.mergeDelta(project, feature)
    const standingConflict = unresolvedMergeConflict(listAfter(ctx, feature.id, 0))
    const res = await git.mergeFeature(project, feature)
    if (!res.ok) {
      // Carry the base branch + conflicting files on the event so the review
      // UI can surface the conflict card after a reload and brief the
      // resolve-with-agent session (kickoff needs both).
      emit(ctx, featureId, {
        type: 'merge.conflict',
        message: 'merge conflict — resolve and retry',
        data: { conflict: res.conflict, base: res.target, files: res.files ?? [] },
      })
      // No agent stands behind a conflict, so its lead hears it and decides whether the human does (needs-you decision 9).
      const files = res.files ?? []
      await deliverToLead(ctx, getFeatureRow(ctx, featureId), {
        text:
          `[runcastle] Merging ${feature.branch} into ${res.target} stopped on a conflict` +
          (files.length ? ` in: ${files.join(', ')}` : '') +
          `. Bring ${res.target} into the feature branch and resolve it, or, if the human must decide, ask them with push_question.`,
        source: 'runcastle',
      }).catch((err) => console.error(`feature ${featureId}: conflict delivery`, err))
      return { ok: false, conflict: res.conflict, base: res.target, files: res.files ?? [] }
    }
    if (standingConflict) {
      emit(ctx, featureId, {
        type: 'merge.resolved',
        message: 'conflict retired by the merge',
      })
    }
    step('Writing the outcome…')
    // The merge commit, read before the outcome doc commits on top of it.
    const sha = (await git.headSha(project.repoPath, res.target)) ?? null
    await finishShipped(ctx, project, feature, { target: res.target, sha, delta, by: opts.by })
    return { ok: true, base: res.target, files: [], sha }
  })
}

/** How a feature's work reached its base: where, at which commit, how much, and by whom. */
export interface Landed {
  target: string
  /** The merge commit, when it could be read. */
  sha: string | null
  delta: { commits?: number; files?: number }
  /** See {@link mergeFeatureFlow}'s `opts.by`; absent: the human. */
  by?: string
  /** The pull request it merged through on GitHub, when it did not merge on this machine. */
  pullRequest?: { number: number; url: string }
  /** False for a request merged on GitHub: the review summary travelled inside the request, so nothing is committed on this machine's base. */
  record?: boolean
}

/**
 * Where every merge of a feature ends, on this machine or through a pull
 * request merged on GitHub (open-a-pull-request-instead-of-merging decision
 * 1): the review summary written into the base, `feature.shipped`, the
 * feature marked shipped, its waits cleared, and then, after the answer, the
 * features waiting on it started, its epic told, its design server, workers,
 * scenario data and folder removed.
 */
export async function finishShipped(ctx: AppCtx, project: Project, feature: Feature, landed: Landed): Promise<void> {
  // `outcome.md` for an old-shape feature, `brief.md` (its `## Review summary`) for a one-file one.
  const promoted = await promoteOutcomeDoc(ctx, project, feature, landed.target, landed.delta, { commit: landed.record !== false })
  let outcome = promoted.rel && (await git.headSha(project.repoPath, `${landed.target}:${promoted.rel}`)) ? promoted.rel : null
  if (landed.record === false) {
    // Written on the feature's branch before it was pushed; here when the base came down.
    const docs = featureDocsRel(feature.slug)
    for (const rel of [`${docs}/outcome.md`, `${docs}/brief.md`]) {
      if (!outcome && (await git.fileAtRef(project.repoPath, landed.target, rel).catch(() => null)) !== null) outcome = rel
    }
  }
  // The newest ready call's summary (a-finished-feature-tells-you-what-matters-in-one-summary decision 10).
  const summary = latestReadySummary(ctx, feature.id)
  const shippedData: ShippedData = {
    base: landed.target,
    sha: landed.sha,
    outcome,
    mergedBy: landed.by ?? null,
    reviewSummary: promoted.summary,
    decidedWithoutYou: await mergedDecisions(project.repoPath, landed.target, feature.slug),
    ...(summary ? { summary } : {}),
    ...(landed.pullRequest ? { pullRequest: landed.pullRequest } : {}),
  }
  const shipped = emit(ctx, feature.id, {
    type: 'feature.shipped',
    message: `merged to ${landed.target}`,
    data: shippedData,
  })
  setFeatureStatus(ctx, feature.id, 'shipped')
  clearFeatureWaits(ctx, feature.id)
  // Everything below runs after the click is answered, in this order.
  void cleanUpInBackground(ctx, { featureId: feature.id }, [
    {
      step: 'Starting the features waiting on it…',
      run: async () => {
        // Best-effort: the merge has landed, so a start that fails is an event on
        // the dependent (startUpNextDependents records them), never a failed ship.
        try {
          await startUpNextDependents(ctx, getFeatureRow(ctx, feature.id))
        } catch (err) {
          emit(ctx, feature.id, {
            type: AUTOSTART_FAILED,
            message: `couldn't start up-next dependents: ${err instanceof Error ? err.message : String(err)}`,
          })
        }
        // After the up-next starts, so the epic's news lists them as in progress (decision 5).
        announceMerge(ctx, shipped.id)
      },
    },
    // Before the worktree goes: the design server runs inside it.
    { step: 'Stopping the design server…', run: () => stopDesignServer(ctx, feature.id, 'shipped') },
    // A shipped feature's workers go: each keeps a whole copy of the repo (interactive-workers decision 18).
    { step: 'Removing workers…', run: () => removeFeatureWorkers(ctx, feature.id, 'merged') },
    // The feature's scenario data leaves with it. Best-effort: a stray copy is
    // harmless, and the merge has landed.
    {
      step: 'Removing scenario data…',
      run: async () => {
        await rm(scenarioDataDir(feature.id), { recursive: true, force: true }).catch(() => undefined)
      },
    },
    // Last, and best-effort: the merge has landed, so a worktree that will
    // not go is reported by an event, never by failing the ship.
    { step: 'Removing the feature folder…', run: () => retireShippedWorktree(ctx, project, feature) },
  ])
}

/**
 * The decisions the lead settled without the human, as merged into `target`:
 * an older feature's decisions.md, else its brief.md. Empty when neither reads.
 */
async function mergedDecisions(repoPath: string, target: string, slug: string): Promise<DecidedWithoutYou[]> {
  try {
    const text = await decisionsDocAt(repoPath, target, slug)
    return text === null ? [] : decidedWithoutYou(text)
  } catch {
    return []
  }
}
