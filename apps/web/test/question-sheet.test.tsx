// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PushedQuestion, QuestionAnswer } from '@runcastle/core'
import { useQuestionSheet } from '../src/components/chat/thread/QuestionsDock'

type Asked = PushedQuestion & { answer?: QuestionAnswer }

const yes: QuestionAnswer = { kind: 'words', text: 'yes' }
const q = (id: string, answer?: QuestionAnswer): Asked => ({
  id,
  title: id,
  question: `${id}?`,
  pick: { answer: 'yes' },
  ...(answer ? { answer } : {}),
})

/** The sheet over `questions`, with a message box the test can write in. */
function sheet(questions: Asked[]) {
  const box = document.createElement('textarea')
  document.body.append(box)
  const onAnswer = vi.fn()
  const hook = renderHook(
    (p: { questions: Asked[] }) =>
      // `phone`: closing leaves the focus alone, so each test decides whether the box has it.
      useQuestionSheet({ threadId: 't', ready: true, questions: p.questions, onAnswer, messageBox: () => box, phone: true }),
    { initialProps: { questions } },
  )
  return {
    box,
    onAnswer,
    get: () => hook.result.current,
    inView: () => hook.result.current.entries[hook.result.current.at]?.q.id,
    now: (next: Asked[]) => hook.rerender({ questions: next }),
    do: (f: (s: ReturnType<typeof useQuestionSheet>) => void) => act(() => f(hook.result.current)),
  }
}

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

describe('where the question queue opens', () => {
  it('opens with the chat on the first unanswered question', () => {
    const s = sheet([q('a', yes), q('b'), q('c')])
    expect(s.get().shown).toBe(true)
    expect(s.inView()).toBe('b')
  })

  it('reopens on the first unanswered question after leaving on an answered one', () => {
    const s = sheet([q('a', yes), q('b'), q('c')])
    s.do((x) => x.setAt(0))
    expect(s.inView()).toBe('a')
    s.do((x) => x.close())
    s.do((x) => x.open())
    expect(s.inView()).toBe('b')
  })

  it('reopens on the first unanswered question after leaving on a later one', () => {
    const s = sheet([q('a'), q('b'), q('c')])
    s.do((x) => x.setAt(2))
    s.do((x) => x.close())
    s.do((x) => x.open())
    expect(s.inView()).toBe('a')
  })

  it('reopens from the pill on a question that arrived while the human was writing', () => {
    const s = sheet([q('a')])
    s.do((x) => x.answer(0, yes))
    expect(s.get().shown).toBe(false)
    s.box.value = 'half a message'
    s.now([q('a', yes), q('b')])
    expect(s.get().shown).toBe(false)
    s.do((x) => x.open())
    expect(s.inView()).toBe('b')
  })

  it('opens itself for a new question on the first unanswered one, not the newest', () => {
    const s = sheet([q('a'), q('b')])
    s.do((x) => x.close())
    s.now([q('a'), q('b'), q('c')])
    expect(s.get().shown).toBe(true)
    expect(s.inView()).toBe('a')
  })

  it('counts an answer the server has not logged yet', () => {
    const s = sheet([q('a')])
    s.do((x) => x.answer(0, yes))
    s.now([q('a'), q('b')])
    expect(s.inView()).toBe('b')
  })

  it('passes over a skipped question', () => {
    const s = sheet([q('a'), q('b')])
    s.do((x) => x.answer(0, { kind: 'skip' }))
    s.do((x) => x.close())
    s.do((x) => x.open())
    expect(s.inView()).toBe('b')
  })

  it('opens where it was left once every question is answered', () => {
    const s = sheet([q('a', yes), q('b')])
    s.do((x) => x.answer(1, yes))
    s.do((x) => x.open())
    expect(s.get().shown).toBe(true)
    expect(s.inView()).toBe('b')
  })
})

describe('while the question queue is open', () => {
  it('stays on the question in view when a new one arrives', () => {
    const s = sheet([q('a', yes), q('b')])
    s.do((x) => x.setAt(0))
    s.now([q('a', yes), q('b'), q('c')])
    expect(s.inView()).toBe('a')
  })

  it('moves to the first unanswered question when the one in view is removed', () => {
    const s = sheet([q('a', yes), q('b'), q('c')])
    s.do((x) => x.setAt(2))
    s.now([q('a', yes), q('b')])
    expect(s.get().shown).toBe(true)
    expect(s.inView()).toBe('b')
  })
})
