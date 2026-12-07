// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { QuestionAnswer } from '@runcastle/core'
import { PENDING_WORKER_MS, setPendingThread, takePendingThread } from '../src/lib/pending-worker'
import { useQuestionSheet } from '../src/components/chat/thread/QuestionsDock'
import { homeParts, useQuestionQueue, useQueueShortcut, questionsWaitingWords, type WaitingQuestion } from '../src/components/QuestionQueue'

/**
 * One queue for every waiting question: the queue's state over the server's
 * list (answering, a question arriving or leaving while it is open, a refused
 * answer), the G shortcut, and the lines that name where a question waits.
 */

afterEach(cleanup)

const wq = (id: string, threadId = 't1', over: Partial<WaitingQuestion> = {}): WaitingQuestion =>
  ({
    id,
    title: `Title ${id}`,
    question: `Question ${id}?`,
    context: 'Context.',
    recommendation: { answer: 'Yes' },
    at: 1,
    threadId,
    projectId: 'p1',
    projectName: 'notes-app',
    home: { kind: 'epic', threadId, name: 'Launch' },
    ...over,
  }) as WaitingQuestion

const pick: QuestionAnswer = { kind: 'pick' }
const skip: QuestionAnswer = { kind: 'skip' }

function mount(first: WaitingQuestion[] | undefined, send = vi.fn((_q: WaitingQuestion, _a: QuestionAnswer) => Promise.resolve())) {
  const hook = renderHook(({ open }) => useQuestionQueue(open, send), { initialProps: { open: first } })
  const ids = () => hook.result.current.entries.map((e) => e.q.id)
  const current = () => hook.result.current.entries[hook.result.current.at]!.q.id
  return { ...hook, send, ids, current }
}

describe('useQuestionQueue', () => {
  it('is not loaded until the list arrives', () => {
    const { result, rerender } = mount(undefined)
    expect(result.current.loaded).toBe(false)
    rerender({ open: [] })
    expect(result.current.loaded).toBe(true)
    expect(result.current.clear).toBe(true)
  })

  it('sends each answer to its own chat and moves on, until the queue is clear', () => {
    const a = wq('a', 't1')
    const b = wq('b', 't2')
    const { result, send, current } = mount([a, b])
    expect(current()).toBe('a')

    act(() => result.current.answer(result.current.at, pick))
    expect(send).toHaveBeenLastCalledWith(a, pick)
    expect(current()).toBe('b')

    act(() => result.current.answer(result.current.at, skip))
    expect(send).toHaveBeenLastCalledWith(b, skip)
    expect(result.current.clear).toBe(true)
    expect([result.current.answered, result.current.skipped]).toEqual([1, 1])
  })

  it('keeps an answered question in the bar after the server stops listing it', () => {
    const { result, rerender, ids } = mount([wq('a'), wq('b')])
    act(() => result.current.answer(0, pick))
    rerender({ open: [wq('b')] })
    expect(ids()).toEqual(['a', 'b'])
    expect(result.current.entries[0]!.answer).toEqual(pick)
  })

  it('adds an arriving question at the end without moving the one in view', () => {
    const { result, rerender, ids, current } = mount([wq('a'), wq('b')])
    act(() => result.current.setAt(1))
    rerender({ open: [wq('c', 't9'), wq('a'), wq('b')] })
    expect(ids()).toEqual(['a', 'b', 'c'])
    expect(current()).toBe('b')
  })

  it('drops a question its agent removed; the next open one takes its place', () => {
    const { result, rerender, ids, current } = mount([wq('a'), wq('b'), wq('c')])
    act(() => result.current.setAt(1))
    rerender({ open: [wq('a'), wq('c')] })
    expect(ids()).toEqual(['a', 'c'])
    expect(current()).toBe('a')
  })

  it('tells apart two chats’ questions that share an id', () => {
    const { ids, result } = mount([wq('q1', 't1'), wq('q1', 't2')])
    expect(ids()).toEqual(['q1', 'q1'])
    act(() => result.current.answer(0, pick))
    expect(result.current.entries.map((e) => !!e.answer)).toEqual([true, false])
  })

  it('takes a question out of the queue when its chat refuses the answer', async () => {
    const send = vi.fn((q: WaitingQuestion) => (q.id === 'a' ? Promise.reject(new Error('gone')) : Promise.resolve()))
    const { result, ids } = mount([wq('a'), wq('b')], send)
    await act(async () => result.current.answer(0, pick))
    expect(ids()).toEqual(['b'])
    expect(result.current.entries[0]!.answer).toBeUndefined()
  })

  it('does not send the same answer twice', () => {
    const { result, send } = mount([wq('a'), wq('b')])
    act(() => result.current.answer(0, pick))
    act(() => result.current.answer(0, pick))
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('the G shortcut', () => {
  function Listen({ onOpen }: { onOpen: () => void }) {
    useQueueShortcut(onOpen)
    return null
  }
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(e)
    return e
  }

  it('opens the queue on g or G outside a field', () => {
    const onOpen = vi.fn()
    render(<Listen onOpen={onOpen} />)
    expect(press('g').defaultPrevented).toBe(true)
    press('G', { shiftKey: true })
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('leaves G alone while typing, with a modifier, or under an open dialog', () => {
    const onOpen = vi.fn()
    render(<Listen onOpen={onOpen} />)
    const input = document.createElement('input')
    const box = document.createElement('textarea')
    document.body.append(input, box)
    press('g', {}, input)
    press('g', {}, box)
    press('g', { ctrlKey: true })
    press('g', { metaKey: true })
    press('g', { altKey: true })
    press('h')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    press('g')
    dialog.remove()
    input.remove()
    box.remove()
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('stops listening once unmounted', () => {
    const onOpen = vi.fn()
    const { unmount } = render(<Listen onOpen={onOpen} />)
    unmount()
    press('g')
    expect(onOpen).not.toHaveBeenCalled()
  })
})

describe('where a question waits', () => {
  it('names an epic’s question by the epic, and a feature’s by its epic then itself', () => {
    expect(homeParts(wq('a'), false)).toEqual(['Launch'])
    const inEpic = wq('b', 't2', { home: { kind: 'feature', featureId: 'f', slug: 's', title: 'Checkout', epic: { threadId: 'e', name: 'Launch' } } })
    const alone = wq('c', 't3', { home: { kind: 'feature', featureId: 'f', slug: 's', title: 'Checkout', epic: null } })
    expect(homeParts(inEpic, false)).toEqual(['Launch', 'Checkout'])
    expect(homeParts(alone, false)).toEqual(['Checkout'])
    expect(homeParts(alone, true)).toEqual(['notes-app', 'Checkout'])
  })

  it('counts them in words', () => {
    expect(questionsWaitingWords(1)).toBe('1 question waiting')
    expect(questionsWaitingWords(5)).toBe('5 questions waiting')
  })
})

describe('an epic’s chat asked for from Portfolio Home', () => {
  it('is taken once, only by its own project, and lapses', () => {
    setPendingThread({ projectId: 'p2', threadId: 'e9' })
    expect(takePendingThread('p1')).toBeNull()
    expect(takePendingThread('p2')).toBe('e9')
    expect(takePendingThread('p2')).toBeNull()
    setPendingThread({ projectId: 'p2', threadId: 'e9' }, 0)
    expect(takePendingThread('p2', PENDING_WORKER_MS + 1)).toBeNull()
  })
})

describe('a chat’s questions where the panel or a phone page holds them', () => {
  const asked = (ids: string[]) => ids.map((id) => ({ id, title: id, question: `${id}?`, pick: { answer: 'Yes' } }))
  const sheet = (opensItself: boolean | undefined, first: string[]) =>
    renderHook(
      ({ ids }) =>
        useQuestionSheet({
          threadId: 't1',
          ready: true,
          questions: asked(ids) as never,
          onAnswer: () => {},
          messageBox: () => null,
          phone: true,
          ...(opensItself === undefined ? {} : { opensItself }),
        }),
      { initialProps: { ids: first } },
    )

  it('opens by itself in the chat’s own box, as before', () => {
    expect(sheet(undefined, ['q1']).result.current.shown).toBe(true)
  })

  it('waits for the line when it would cover the chat: neither the first question nor a new one opens it', () => {
    const s = sheet(false, ['q1'])
    expect(s.result.current.shown).toBe(false)
    s.rerender({ ids: ['q1', 'q2'] })
    expect(s.result.current.shown).toBe(false)
    act(() => s.result.current.open())
    expect(s.result.current.shown).toBe(true)
  })
})
