import type { DecidedWithoutYou } from './review-package'

/**
 * A decision the lead marked as one the human would want to know
 * (a-finished-feature-tells-you-what-matters-in-one-summary decisions 2, 6):
 * its number and title, and the one plain line it carries in the brief file
 * under `**Worth knowing:**` — what it chose, what it turned down, and what
 * that costs the human.
 */
export interface WorthKnowing extends DecidedWithoutYou {
  line: string
}

/**
 * A finished feature's one summary (decision 1): what the human got, the
 * decisions worth knowing in full, the rest of the lead's own decisions by
 * title, and what was left undone. The same value draws the chat's card, the
 * top of the review page and the catch-up line.
 */
export interface FeatureSummary {
  /** What the human got, in a line or two. */
  got: string
  worthKnowing: WorthKnowing[]
  /** Every other decision the lead made without the human, folded away by title. */
  otherDecisions: DecidedWithoutYou[]
  /** What the feature left undone, one item each; empty when nothing was. */
  leftUndone: string[]
}
