import { existsSync } from 'node:fs'
import type { Project } from '@runcastle/core'
import { PROJECT_WORKTREE_SLUG, worktreeDir } from '@runcastle/core/paths'
import type { AppCtx } from '../db/types'
import { emitProject } from './events'
import * as git from './git'
import { allProjects } from './repo'

/**
 * The one-off upgrade to epic branches (docs/features/an-epic-has-its-own-branch,
 * decision 10), run at boot: what sits on the old shared side branch lands on
 * main one last time, as the old landing did, and that branch and its
 * `__project` folder go. Each open epic then gets its own branch the first time
 * it launches or starts a feature. Completed epics need nothing: Complete is the
 * old Close's state (`closedAt`). Idempotent, and safe when nothing is there:
 * work that cannot land, or uncommitted files in the old folder, keep both
 * where they are, said on the timeline, and the next boot tries again.
 */

/** The orchestrator's old shared branch, retired by this step. */
export const LEGACY_PROJECT_BRANCH = 'runcastle/project'

/** What the step did in one project. */
export type EpicUpgrade =
  | { projectId: string; outcome: 'landed'; commits: number; base: string }
  | { projectId: string; outcome: 'removed' }
  | { projectId: string; outcome: 'kept'; reason: 'conflict' | 'failed' | 'dirty'; files?: string[]; error?: string }

/** Run the step in every project; one that fails says so and the rest go on. */
export async function upgradeToEpicBranches(ctx: AppCtx): Promise<EpicUpgrade[]> {
  const done: EpicUpgrade[] = []
  for (const project of allProjects(ctx)) {
    try {
      const r = await upgradeProject(ctx, project)
      if (r) done.push(r)
    } catch (err) {
      console.error(`epic branches: could not retire ${LEGACY_PROJECT_BRANCH} in ${project.repoPath}`, err)
    }
  }
  return done
}

/** The step in one project: null when there was nothing to do. */
export async function upgradeProject(ctx: AppCtx, project: Project): Promise<EpicUpgrade | null> {
  if (!existsSync(project.repoPath)) return null
  const folder = worktreeDir(project.id, PROJECT_WORKTREE_SLUG)
  const hasBranch = (await git.localBranches(project.repoPath)).includes(LEGACY_PROJECT_BRANCH)
  if (!hasBranch && !existsSync(folder)) return null

  const keep = (reason: 'conflict' | 'failed' | 'dirty', message: string, extra: { files?: string[]; error?: string } = {}): EpicUpgrade => {
    emitProject(ctx, project.id, {
      type: reason === 'conflict' ? 'project.land_conflict' : 'project.land_failed',
      message,
      data: { branch: LEGACY_PROJECT_BRANCH, upgrade: true, reason, ...extra },
    })
    return { projectId: project.id, outcome: 'kept', reason, ...extra }
  }

  if (existsSync(folder) && (await git.worktreeState(folder)) === 'dirty') {
    const files = await git.uncommittedPaths(folder).catch(() => [])
    return keep(
      'dirty',
      `the orchestrator's old folder ${folder} has uncommitted files (${git.truncatedFileList(files)}); ` +
        `commit or discard them there, and ${LEGACY_PROJECT_BRANCH} lands on main at the next start`,
      { files },
    )
  }

  let landed: EpicUpgrade | null = null
  if (hasBranch) {
    const base = await git.resolveSessionBranch(project)
    const ahead = await git.branchCommitsAhead(project.repoPath, base, LEGACY_PROJECT_BRANCH)
    if (ahead.length > 0) {
      const res = await git.mergeTempBranch(project.repoPath, base, LEGACY_PROJECT_BRANCH)
      if (!res.ok && res.conflict) {
        return keep(
          'conflict',
          `the orchestrator's last ${ahead.length} commit(s) on ${LEGACY_PROJECT_BRANCH} conflict with ${base} — nothing was ` +
            'overwritten; they stay on that branch',
          { files: res.files ?? [] },
        )
      }
      if (!res.ok) {
        return keep(
          'failed',
          `could not land the orchestrator's last ${ahead.length} commit(s) onto ${base}: ${res.error ?? 'unknown error'} — ` +
            `they stay on ${LEGACY_PROJECT_BRANCH} and the next start tries again`,
          { error: res.error ?? 'unknown error' },
        )
      }
      emitProject(ctx, project.id, {
        type: 'project.landed',
        message: `landed ${ahead.length} commit(s) from the orchestrator onto ${base}, one last time: each epic has its own branch now`,
        data: { branch: LEGACY_PROJECT_BRANCH, commits: ahead.length, upgrade: true },
      })
      landed = { projectId: project.id, outcome: 'landed', commits: ahead.length, base }
    } else {
      await git.deleteTempBranch(project.repoPath, LEGACY_PROJECT_BRANCH)
    }
  }
  await git.discardWorktree(project.repoPath, folder, { attempts: 2, delayMs: 300 })
  emitProject(ctx, project.id, {
    type: 'project.epic_branches',
    message: `${LEGACY_PROJECT_BRANCH} and the shared orchestrator folder are gone: each epic works on a branch of its own`,
    data: { branch: LEGACY_PROJECT_BRANCH },
  })
  return landed ?? { projectId: project.id, outcome: 'removed' }
}
