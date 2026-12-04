/**
 * Questions the agent pushed while it keeps working
 * (questions-arrive-while-the-agent-works, decisions 2, 4, 6). The dock that
 * shows them is still being picked from concepts on the design page
 * (`preview/pushed-questions.html`); these are the shapes they share.
 */

export type PushedQuestion = {
  id: string
  /** A few words naming the question: its line in a list and the answer's label. */
  title: string
  /** The question itself, one sentence. */
  question: string
  /** What the human needs to decide it, in Markdown: a few sentences. */
  context?: string
  /** The agent's pick in a few words, and why in a sentence. */
  pick?: { answer: string; why?: string }
  /** Only when the question is truly one of a few; the pick names one of them. */
  options?: { label: string; description?: string }[]
  /** Arrived since the human last looked. */
  fresh?: boolean
}

export type QuestionAnswer = { kind: 'pick' } | { kind: 'words'; text: string } | { kind: 'option'; label: string } | { kind: 'skip' }

/** The choice a lone typed digit names, if any. */
export function optionOf(q: PushedQuestion, words: string): string | undefined {
  const t = words.trim()
  return /^\d$/.test(t) ? q.options?.[Number(t) - 1]?.label : undefined
}

/** How an answer reads in the thread. */
export function answerText(q: PushedQuestion, a: QuestionAnswer): string {
  return a.kind === 'pick' ? (q.pick?.answer ?? 'Your pick') : a.kind === 'words' ? a.text : a.kind === 'option' ? a.label : 'Skipped'
}
