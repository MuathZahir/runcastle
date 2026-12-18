import type { FeatureSummary } from './feature-summary'
import type { DecidedWithoutYou } from './review-package'

/**
 * A catch-up after time away (a-catch-up-after-time-away): what landed on its
 * own since the human last marked a project caught up. A feature that merged
 * itself at "Involve me in: Nothing", or whose pull request was merged on GitHub.
 */
export interface CatchUpMerge {
  /** The `feature.shipped` event's id: unique, and its order. */
  eventId: number
  featureId: string
  slug: string
  title: string
  projectId: string
  projectName: string
  /** When it merged. */
  at: number
  /** The branch it merged into; null when the event did not say. */
  base: string | null
  /** The merge commit; null when it could not be read, or for a pull request merged on GitHub. */
  sha: string | null
  /** The pull request it merged through on GitHub; absent when runcastle merged it itself. */
  pullRequest?: { number: number; url: string }
  /** The decisions its lead made without the human, as merged. */
  decidedWithoutYou: DecidedWithoutYou[]
  /** Its one summary, as merged (decision 11); absent on a feature from before the summary. */
  summary?: FeatureSummary
}

/** The undo command for a merge runcastle made: the merge commit reverted against its first parent. */
export function revertCommand(sha: string): string {
  return `git revert -m 1 ${sha}`
}
