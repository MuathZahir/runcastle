import type { SessionRow } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { epicMain } from './epic-branch'
import { followBranch, truncatedFileList, type HeldBack } from './git'
import { tagRuncastlePrompt } from './lead-prompt'
import { getProjectById } from './repo'

/**
 * The orchestrator's folder follows the project's branch
 * (one-lasting-orchestrator-chat): the chat stays for weeks, so before each of
 * its turns the folder moves to the branch's tip, or its answers about the code
 * go stale. With no branch settled it follows the one the project reads from
 * today ({@link epicMain}).
 */

/** What the agent is told when its folder could not follow, and why. */
export function folderBehindLine(base: string, held: HeldBack): string {
  const why =
    held.by === 'files'
      ? `it holds ${held.files.length} uncommitted file${held.files.length === 1 ? '' : 's'} (${truncatedFileList(held.files)})`
      : held.by === 'commits'
        ? 'it holds commits that are on no branch'
        : `git refused: ${held.error.split('\n')[0]}`
  return tagRuncastlePrompt(
    `Your folder did not move to the tip of \`${base}\`, because ${why}. Nothing in it was touched. The code you read there may be ` +
      `behind: read the branch itself (\`git show ${base}:<path>\`) for what is current, and once nothing there is needed, ` +
      'clear it so the folder can follow again.',
  )
}

/** Move the orchestrator's folder to the tip of its branch before a turn; the line for its agent when it had to stay. */
export async function followProjectBranch(ctx: AppCtx, row: SessionRow): Promise<string | undefined> {
  const project = row.orchestrator && row.projectId ? getProjectById(ctx, row.projectId) : null
  if (!project) return undefined
  const base = await epicMain(ctx, project)
  const { heldBack } = await followBranch(project, base)
  return heldBack ? folderBehindLine(base, heldBack) : undefined
}
