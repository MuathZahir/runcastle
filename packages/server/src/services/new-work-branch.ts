import type { Project } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import { emitProject } from './events'
import * as git from './git'
import { requireProjectById } from './repo'
import { updateSettings } from './settings'

/**
 * The project's branch for new work (ADR-0026): the human picks it, and
 * nothing here ever falls back to the branch the checkout happens to be on.
 */

/** The most branches a refusal names: as many as a question may offer. */
const CANDIDATES_MAX = 5

/** Work that starts from the project's branch was refused because the human has not settled one. */
export class BranchNotSettledError extends GateError {
  constructor(
    readonly candidates: string[],
    message: string,
  ) {
    super(message)
    this.name = 'BranchNotSettledError'
  }
}

/** The branches the human most likely means, likeliest first: the main line, the checkout's, then the repo's others. */
function likelyBranches(view: git.NewWorkBranch): string[] {
  const local = [view.detected, view.checkout].filter((b) => view.branches.includes(b))
  return [...new Set([...local, ...view.branches])].slice(0, CANDIDATES_MAX)
}

/** Why no work can start: what is missing, and the branches to pick from, each with what it is. */
function notSettled(view: git.NewWorkBranch): BranchNotSettledError {
  const candidates = likelyBranches(view)
  const named = candidates.map((b) => {
    const what = [...(b === view.detected ? ['the main line'] : []), ...(b === view.checkout ? ['checked out now'] : [])]
    return `\`${b}\`${what.length ? ` (${what.join(', ')})` : ''}`
  })
  const why = view.gone
    ? `The branch new work starts from, \`${view.gone}\`, no longer exists in this repo`
    : 'The human has not picked the branch new work starts from in this project'
  return new BranchNotSettledError(
    candidates,
    `${why}, so nothing was started. The likely branches: ${named.join(', ') || 'none found'}. Only the human picks it.`,
  )
}

/**
 * The branch new work starts from, or a refusal naming the likely ones
 * ({@link BranchNotSettledError}) when the human owes a pick. A repo with no
 * commit yet gets runcastle's first one, and then has exactly one branch.
 */
export async function requireNewWorkBranch(ctx: AppCtx, project: Project): Promise<string> {
  let view = await git.newWorkBranch(project)
  if (view.value) return view.value
  if (view.branches.length === 0 && !view.gone) {
    await git.currentCheckoutBranch(project, () =>
      emitProject(ctx, project.id, { type: 'repo.head_healed', message: 'created runcastle: initial commit so branches can be cut' }),
    )
    view = await git.newWorkBranch(project)
    if (view.value) return view.value
  }
  throw notSettled(view)
}

/**
 * The human picks the project's branch for new work (one-lasting-orchestrator-chat
 * decision 5): saved as the project's, made local when only a remote has it.
 */
export async function chooseNewWorkBranch(ctx: AppCtx, projectId: string, branch: string): Promise<string> {
  const project = requireProjectById(ctx, projectId)
  const from = await localBranchOf(project, branch.trim())
  if (!from) throw new InvalidInputError(`\`${branch}\` is not a branch of this repo. Pick another.`)
  rememberNewWorkBranch(ctx, project, from)
  return from
}

/** Save `branch` as the project's for new work, when it is not that already. */
export function rememberNewWorkBranch(ctx: AppCtx, project: Project, branch: string): void {
  if (project.sessionBranch !== branch) updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: branch })
}

/** The local branch a pick stands for, made when only a remote has it; null when the repo has no such branch. */
export async function localBranchOf(project: Project, picked: string): Promise<string | null> {
  if ((await git.localBranches(project.repoPath)).includes(picked)) return picked
  return (await git.isRemoteBranch(project.repoPath, picked)) ? git.resolveBaseBranch(project, picked) : null
}
