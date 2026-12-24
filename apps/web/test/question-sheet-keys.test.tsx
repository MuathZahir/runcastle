// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PushedQuestion, QuestionAnswer } from '@runcastle/core'
import { QuestionSheet, SKIP_PAUSE_MS, nextOpen, type Entry } from '../src/components/chat/thread/QuestionsDock'
import { TooltipProvider } from '../src/ui/tooltip'

/**
 * The questions box's keys and typing, which the one queue shares
 * (one-queue-for-every-waiting-question), against the two notes the human
 * filed on the box: a held Ctrl+Backspace skipped every question, and closing
 * the sheet threw away what was typed. The sheet is mounted under a small host
 * that keeps the answers and the open state, as the chat and the queue do.
 */

const q = (id: string, over: Partial<PushedQuestion> = {}): PushedQuestion => ({
  id,
  title: `Title ${id}`,
  question: `Question ${id}?`,
  pick: { answer: `Pick ${id}` },
  ...over,
})

function Host({ questions, chat = 'thread_0' }: { questions: PushedQuestion[]; chat?: string }) {
  const [answers, setAnswers] = useState<Record<string, QuestionAnswer>>({})
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(true)
  const entries: Entry[] = questions.map((x) => ({ q: x, answer: answers[x.id] }))
  return (
    <TooltipProvider>
      <output data-testid="answers">{JSON.stringify(answers)}</output>
      {open ? (
        <QuestionSheet
          entries={entries}
          at={at}
          onAt={setAt}
          onAnswer={(i, a) => {
            const next = entries.map((e, n) => (n === i ? { ...e, answer: a } : e))
            setAnswers((s) => ({ ...s, [entries[i]!.q.id]: a }))
            const after = nextOpen(next, i)
            if (after !== undefined) setAt(after)
          }}
          onClose={() => setOpen(false)}
          onType={() => undefined}
          phone={false}
          keyOf={(e) => `${chat}:${e.q.id}`}
        />
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          Reopen
        </button>
      )}
    </TooltipProvider>
  )
}

const field = () => screen.getByRole('textbox') as HTMLTextAreaElement
const answers = () => JSON.parse(screen.getByTestId('answers').textContent ?? '{}') as Record<string, QuestionAnswer>
// happy-dom's navigator is not a Mac's, so the skip is Ctrl+Backspace.
const ctrlBackspace = (repeat: boolean) => fireEvent.keyDown(field(), { key: 'Backspace', ctrlKey: true, repeat })

afterEach(cleanup)

describe('Ctrl+Backspace on the questions box', () => {
  it('skips the one question in view on a deliberate press', () => {
    render(<Host questions={[q('a'), q('b'), q('c')]} />)
    ctrlBackspace(false)
    expect(answers()).toEqual({ a: { kind: 'skip' } })
    expect(screen.getByRole('heading', { name: 'Question b?' })).toBeTruthy()
  })

  it('never skips on a held key repeating once the box empties', () => {
    render(<Host questions={[q('a'), q('b'), q('c')]} />)
    fireEvent.change(field(), { target: { value: 'half an answer' } })
    // Holding Ctrl+Backspace: the first press deletes a word, the browser
    // deletes the rest, and the repeats keep coming on an empty box.
    ctrlBackspace(false)
    fireEvent.change(field(), { target: { value: '' } })
    for (let i = 0; i < 6; i++) ctrlBackspace(true)
    expect(answers()).toEqual({})
    expect(screen.getByRole('heading', { name: 'Question a?' })).toBeTruthy()
  })

  it('does not skip on one tap too many right after you empty the box, and does after a pause', () => {
    let now = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    try {
      render(<Host questions={[q('a'), q('b')]} />)
      fireEvent.change(field(), { target: { value: 'two words' } })
      ctrlBackspace(false)
      fireEvent.change(field(), { target: { value: '' } })
      now += 150
      ctrlBackspace(false)
      expect(answers()).toEqual({})
      now += SKIP_PAUSE_MS
      ctrlBackspace(false)
      expect(answers()).toEqual({ a: { kind: 'skip' } })
    } finally {
      clock.mockRestore()
    }
  })

  it('does nothing while there is text: the browser deletes a word', () => {
    render(<Host questions={[q('a'), q('b')]} />)
    fireEvent.change(field(), { target: { value: 'some words' } })
    ctrlBackspace(false)
    expect(answers()).toEqual({})
  })
})

describe('what you typed, across closing the sheet', () => {
  it('is still there when the sheet opens again', () => {
    render(<Host questions={[q('a'), q('b')]} chat="thread_1" />)
    fireEvent.change(field(), { target: { value: 'my own answer' } })
    fireEvent.keyDown(field(), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }))
    expect(field().value).toBe('my own answer')
  })

  it('stays with its own question when you move between them', () => {
    render(<Host questions={[q('a'), q('b')]} chat="thread_2" />)
    fireEvent.change(field(), { target: { value: 'for a' } })
    fireEvent.click(screen.getByRole('button', { name: /Title b/ }))
    expect(field().value).toBe('')
    fireEvent.change(field(), { target: { value: 'for b' } })
    fireEvent.click(screen.getByRole('button', { name: /Title a/ }))
    expect(field().value).toBe('for a')
  })

  it('is gone once sent', () => {
    render(<Host questions={[q('a'), q('b')]} chat="thread_3" />)
    fireEvent.change(field(), { target: { value: 'sent words' } })
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(answers()).toEqual({ a: { kind: 'words', text: 'sent words' } })
    fireEvent.click(screen.getByRole('button', { name: /Title a/ }))
    expect(field().value).toBe('')
  })
})
