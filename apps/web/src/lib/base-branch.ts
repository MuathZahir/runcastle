/**
 * The project's base branch in words (open-a-pull-request-instead-of-merging
 * decision 6): every label names the real branch (`main`, `master`, `prod`),
 * and says "the base branch" only when its name is not known.
 */
export const UNKNOWN_BASE = 'the base branch'

/** The base's name as a label says it mid-sentence. */
export function baseWords(base: string | null | undefined): string {
  return base ? base : UNKNOWN_BASE
}

/** The base's name opening a sentence: a branch keeps its own spelling, the fallback takes a capital. */
export function baseStarts(base: string | null | undefined): string {
  return base && base !== UNKNOWN_BASE ? base : 'The base branch'
}
