/**
 * Questions the agent pushed while it keeps working
 * (questions-arrive-while-the-agent-works, decisions 2, 4, 6). The focus sheet
 * that shows them is still a design (`preview/pushed-questions.html`); these
 * are its shapes.
 */

import type { PushedQuestion as CorePushedQuestion, QuestionAnswer } from '@runcastle/core'

/** A pushed question as the sheet shows it: the contract's, with what only the sheet knows. */
export type PushedQuestion = Omit<CorePushedQuestion, 'pick'> & {
  /** The agent's pick in a few words, and why in a sentence. */
  pick?: CorePushedQuestion['pick']
  /** Arrived since the human last looked. */
  fresh?: boolean
}

export type { QuestionAnswer }

/** The choice a lone typed digit names, if any. */
export function optionOf(q: PushedQuestion, words: string): string | undefined {
  const t = words.trim()
  return /^\d$/.test(t) ? q.options?.[Number(t) - 1]?.label : undefined
}

/** How an answer reads in the thread. */
export function answerText(q: PushedQuestion, a: QuestionAnswer): string {
  return a.kind === 'pick' ? (q.pick?.answer ?? 'Your pick') : a.kind === 'words' ? a.text : a.kind === 'option' ? a.label : 'Skipped'
}
