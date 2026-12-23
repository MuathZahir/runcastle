// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEvent } from '@runcastle/core'
import { fakeTrpc, type FakeHandlers } from './fake-trpc'

/**
 * Typing in a chat asks the server to start its stopped agent
 * (the-agent-is-ready-when-you-send): from the message box, and from a
 * question's own-words box in the chat and in the one queue. Opening a chat,
 * a kept draft and a ready-made answer ask for nothing, and nothing is ever
 * said back. Each test types in its own chat: a chat is asked for once in a while.
 */

const push = vi.hoisted(() => vi.fn())
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ThreadColumn } = await import('../src/components/chat/ThreadColumn')
const { QuestionsPage } = await import('../src/components/QuestionQueue')
const { TooltipProvider } = await import('../src/ui/tooltip')
const { flushDrafts, writeDraft } = await import('../src/lib/drafts')
const { READY_EVERY_MS } = await import('../src/lib/use-ready-agent')

const question = { id: 'q1', title: 'Which one', question: 'Which package?', pick: { answer: 'zod' }, options: [{ label: 'zod' }, { label: 'valibot' }] }

function server(log: ThreadEvent[] = [], more: FakeHandlers = {}) {
  return fakeTrpc({
    'thread.events': ({ after }: { after?: number }) => ({ events: log.filter((e) => after === undefined || e.i > after) }),
    'thread.files': () => [],
    'thread.ready': () => ({ ok: true }),
    ...more,
  })
}
const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })

afterEach(() => {
  cleanup()
  flushDrafts()
  localStorage.clear()
  push.mockClear()
  vi.useRealTimers()
})

describe('the message box', () => {
  it('asks for the agent at the first key, once, and again only after a while', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const api = server()
    render(<ThreadColumn threadId="typed" />, { wrapper: api.Wrapper })
    for (const text of ['H', 'He', 'Hel']) type(box(), text)
    await waitFor(() => expect(api.inputs('thread.ready')).toEqual([{ threadId: 'typed' }]))
    vi.setSystemTime(Date.now() + READY_EVERY_MS)
    type(box(), 'Hell')
    await waitFor(() => expect(api.inputs('thread.ready')).toHaveLength(2))
  })

  it('asks for nothing when a chat opens with a kept draft, or its box is emptied', async () => {
    writeDraft('kept', 'half a thought', true)
    const api = server()
    render(<ThreadColumn threadId="kept" />, { wrapper: api.Wrapper })
    expect(box().value).toBe('half a thought')
    type(box(), '')
    await act(() => Promise.resolve())
    expect(api.inputs('thread.ready')).toEqual([])
    type(box(), 'half')
    await waitFor(() => expect(api.inputs('thread.ready')).toHaveLength(1))
  })

  it('says nothing when the server cannot', async () => {
    const refuse = vi.fn(() => {
      throw new Error('no')
    })
    const api = server([], { 'thread.ready': refuse })
    render(<ThreadColumn threadId="refused" />, { wrapper: api.Wrapper })
    type(box(), 'Hi')
    await waitFor(() => expect(refuse).toHaveBeenCalled())
    await act(() => Promise.resolve())
    expect(push).not.toHaveBeenCalled()
    expect(box().value).toBe('Hi')
  })
})

describe('a question answered in your own words', () => {
  it('asks for the agent of the chat it waits in, in the one queue', async () => {
    const waiting = { ...question, at: 1, threadId: 'asker', projectId: 'p1', projectName: 'notes', home: { kind: 'epic', threadId: 'asker', name: 'Launch' } }
    const api = server([], { 'thread.waitingQuestions': () => [waiting], 'thread.answerQuestion': () => ({ changed: true, delivered: true }) })
    render(
      <TooltipProvider>
        <QuestionsPage projectId="p1" onClose={() => undefined} onOpenChat={() => undefined} />
      </TooltipProvider>,
      { wrapper: api.Wrapper },
    )
    const field = await screen.findByLabelText('Your answer')
    await act(() => Promise.resolve())
    expect(api.inputs('thread.ready')).toEqual([])
    type(field, 'neither')
    await waitFor(() => expect(api.inputs('thread.ready')).toEqual([{ threadId: 'asker' }]))
  })
})
