import { describe, expect, it } from 'vitest'
import {
  foldThread,
  openQuestions,
  sameQuestionAnswer,
  threadPage,
  ThreadEventBody as ThreadEventBodySchema,
  type ThreadEvent,
  type ThreadEventBody,
} from '../src/thread'

/** questions-arrive-while-the-agent-works: pushed questions fold into the view and the transcript. */

function log(...bodies: ThreadEventBody[]): ThreadEvent[] {
  return bodies.map((body, i) => ({ i, at: i * 1000, ...body }) as ThreadEvent)
}

const pushed = (id: string, title: string, extra: Partial<Extract<ThreadEventBody, { type: 'question_pushed' }>> = {}): ThreadEventBody => ({
  type: 'question_pushed',
  id,
  title,
  question: `${title}?`,
  pick: { answer: `pick of ${id}` },
  ...extra,
})
const started: ThreadEventBody = { type: 'turn_started' }
const ended: ThreadEventBody = { type: 'turn_ended', reason: 'end_turn' }
const prompt = (id: string, extra: Partial<Extract<ThreadEventBody, { type: 'prompt' }>> = {}): ThreadEventBody => ({ type: 'prompt', id, text: `say ${id}`, source: 'human', ...extra })

describe('pushed questions in the fold', () => {
  it('keeps them in push order, each with when it was pushed, and none answered', () => {
    const view = foldThread(log(prompt('p1'), started, pushed('q_a', 'Page size'), pushed('q_b', 'Pictures', { context: 'Some **context**.', options: [{ label: 'Keep' }, { label: 'Drop', description: 'Smaller file' }] })))
    expect(view.questions.map((q) => q.id)).toEqual(['q_a', 'q_b'])
    expect(view.questions[0]).toEqual({ id: 'q_a', title: 'Page size', question: 'Page size?', pick: { answer: 'pick of q_a' }, at: 2000 })
    expect(view.questions[1].options).toHaveLength(2)
    expect(openQuestions(view.questions)).toHaveLength(2)
    // Pushing shows nothing in the transcript.
    expect(view.items.map((i) => i.kind)).toEqual(['user'])
  })

  it('folds an answer onto its question and into a line', () => {
    const view = foldThread(log(prompt('p1'), started, pushed('q_a', 'Page size'), ended, { type: 'question_answered', id: 'q_a', answer: { kind: 'words', text: 'A4' } }))
    expect(view.questions[0].answer).toEqual({ kind: 'words', text: 'A4' })
    expect(openQuestions(view.questions)).toEqual([])
    expect(view.items.at(-1)).toEqual({ kind: 'question_answered', id: 'question_answered:4', questionId: 'q_a', title: 'Page size', answer: 'A4' })
  })

  it('reads a pick as the agent’s own answer, an option by its label, and a skip as skipped', () => {
    const view = foldThread(
      log(
        pushed('q_a', 'Locale'),
        pushed('q_b', 'Pictures', { options: [{ label: 'Keep' }, { label: 'Drop' }] }),
        pushed('q_c', 'Fonts'),
        { type: 'question_answered', id: 'q_a', answer: { kind: 'pick' } },
        { type: 'question_answered', id: 'q_b', answer: { kind: 'option', label: 'Drop' } },
        { type: 'question_answered', id: 'q_c', answer: { kind: 'skip' } },
      ),
    )
    expect(view.items).toMatchObject([
      { kind: 'question_answered', title: 'Locale', answer: 'pick of q_a' },
      { kind: 'question_answered', title: 'Pictures', answer: 'Drop' },
      { kind: 'question_answered', title: 'Fonts', answer: 'Skipped', skipped: true },
    ])
    expect(openQuestions(view.questions)).toEqual([])
    // Answered and skipped questions stay reachable (decision 7).
    expect(view.questions).toHaveLength(3)
  })

  it('marks a changed answer, and the question holds the new one', () => {
    const view = foldThread(
      log(
        pushed('q_a', 'Very long notes'),
        { type: 'question_answered', id: 'q_a', answer: { kind: 'pick' } },
        { type: 'question_answered', id: 'q_a', answer: { kind: 'words', text: 'Refuse over 200 pages' }, changed: true },
      ),
    )
    expect(view.questions[0].answer).toEqual({ kind: 'words', text: 'Refuse over 200 pages' })
    expect(view.items.at(-1)).toMatchObject({ kind: 'question_answered', title: 'Very long notes', answer: 'Refuse over 200 pages', changed: true })
    expect(view.items).toHaveLength(2)
  })

  it('drops a removed question and says why', () => {
    const view = foldThread(log(pushed('q_a', 'Page size'), pushed('q_b', 'Margins'), { type: 'question_removed', id: 'q_b', reason: 'A4 settles it' }))
    expect(view.questions.map((q) => q.id)).toEqual(['q_a'])
    expect(view.items).toEqual([{ kind: 'question_removed', id: 'question_removed:2', questionId: 'q_b', title: 'Margins', reason: 'A4 settles it' }])
  })

  it('takes a question back with no line when another line reports why', () => {
    const view = foldThread(log(pushed('q_a', 'Pick a branch'), { type: 'question_removed', id: 'q_a', reason: 'You picked dev', quiet: true }))
    expect(view.questions).toEqual([])
    expect(view.items).toEqual([])
  })

  it('clears the round once all are answered or skipped and a turn ends, keeping its lines (decision 11)', () => {
    const answered = (id: string, kind: 'pick' | 'skip'): ThreadEventBody => ({ type: 'question_answered', id, answer: { kind } })
    // One still open at the turn's end: the round stays.
    const open = foldThread(log(prompt('p1'), started, pushed('q_a', 'Page size'), pushed('q_b', 'Pictures'), answered('q_a', 'pick'), ended))
    expect(open.questions.map((q) => q.id)).toEqual(['q_a', 'q_b'])
    // All settled, but the turn has not ended: still there to change.
    const working = foldThread(log(prompt('p1'), started, pushed('q_a', 'Page size'), pushed('q_b', 'Pictures'), ended, answered('q_a', 'pick'), answered('q_b', 'skip'), started))
    expect(working.questions).toHaveLength(2)
    // The turn that took the answers ends: gone from the sheet, lines kept; the next push starts afresh.
    const done = foldThread(log(prompt('p1'), started, pushed('q_a', 'Page size'), pushed('q_b', 'Pictures'), ended, answered('q_a', 'pick'), answered('q_b', 'skip'), started, ended, started, pushed('q_c', 'File name')))
    expect(done.questions.map((q) => q.id)).toEqual(['q_c'])
    expect(done.items.filter((i) => i.kind === 'question_answered')).toHaveLength(2)
  })

  it('ignores an answer or a removal of a question it does not hold', () => {
    const view = foldThread(log({ type: 'question_answered', id: 'q_x', answer: { kind: 'skip' } }, { type: 'question_removed', id: 'q_x', reason: 'r' }))
    expect(view.items).toEqual([])
    expect(view.questions).toEqual([])
  })

  it('shows no message for the prompt that tells the agent an answer, steered or not', () => {
    const view = foldThread(
      log(
        prompt('p1'),
        started,
        pushed('q_a', 'Page size'),
        { type: 'question_answered', id: 'q_a', answer: { kind: 'words', text: 'A4' } },
        prompt('p2', { text: 'Answer to your question q_a ("Page size"): A4.', steered: true, display: { question: { id: 'q_a' } } }),
        { type: 'agent_text', messageId: 'm1', text: 'A4 it is.' },
        ended,
      ),
    )
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'question_answered', 'agent'])
    expect(view.state).toBe('idle')
  })

  it('carries the questions across a page cut', () => {
    const turn = (id: string): ThreadEventBody[] => [prompt(id), started, { type: 'agent_text', messageId: `${id}-m`, text: 'ok' }, ended]
    const whole = log(prompt('p0'), started, pushed('q_a', 'Page size'), pushed('q_b', 'Margins'), ended, { type: 'question_answered', id: 'q_a', answer: { kind: 'pick' } }, ...turn('p1'), ...turn('p2'), ...turn('p3'), { type: 'question_answered', id: 'q_b', answer: { kind: 'skip' } })
    const page = threadPage(whole, { size: 6 })
    expect(page.seed).not.toBeNull()
    const tail = foldThread(page.events, page.seed)
    expect(tail.questions).toEqual(foldThread(whole).questions)
    expect(tail.items.at(-1)).toMatchObject({ kind: 'question_answered', title: 'Margins', skipped: true })
  })

  it('parses the three events', () => {
    for (const body of [pushed('q_a', 'T'), { type: 'question_answered', id: 'q_a', answer: { kind: 'option', label: 'x' }, changed: true }, { type: 'question_removed', id: 'q_a', reason: 'r' }]) {
      expect(ThreadEventBodySchema.safeParse(body).success).toBe(true)
    }
    expect(ThreadEventBodySchema.safeParse({ type: 'question_answered', id: 'q_a', answer: { kind: 'words', text: '  ' } }).success).toBe(false)
  })
})

describe('sameQuestionAnswer', () => {
  it('tells the same answer from a different one', () => {
    expect(sameQuestionAnswer({ kind: 'pick' }, { kind: 'pick' })).toBe(true)
    expect(sameQuestionAnswer({ kind: 'skip' }, { kind: 'pick' })).toBe(false)
    expect(sameQuestionAnswer({ kind: 'words', text: 'A4' }, { kind: 'words', text: 'A4' })).toBe(true)
    expect(sameQuestionAnswer({ kind: 'words', text: 'A4' }, { kind: 'words', text: 'A5' })).toBe(false)
    expect(sameQuestionAnswer({ kind: 'option', label: 'A4' }, { kind: 'words', text: 'A4' })).toBe(false)
  })
})
