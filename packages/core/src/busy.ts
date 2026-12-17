/**
 * What a merge, an archive or an epic's close is doing right now
 * (merge-answers-right-away decisions 2, 3): `merging` while the click waits,
 * at a step the Merge dialog names; `cleaning` after it has been answered,
 * while workers, folders and branches are removed in the background.
 */
export interface Busy {
  /** `opening`: a pull request is being pushed and opened (open-a-pull-request-instead-of-merging). */
  kind: 'merging' | 'cleaning' | 'opening'
  /** The step in words, as the page shows it ("Merging…"). */
  step: string
}
