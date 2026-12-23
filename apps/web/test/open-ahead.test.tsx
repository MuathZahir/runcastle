// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { threadPage, withoutBulk, type ThreadEvent, type ThreadEventBody } from '@runcastle/core'
import { fakeTrpc, type FakeHandlers } from './fake-trpc'

/**
 * Chats open in an instant (chats-open-in-an-instant decisions 1 to 5): a chat
 * loads as its row is hovered or clicked, is drawn at once only when nothing
 * has happened in it since, and comes without what its calls printed and
 * without its `/` list, each fetched when asked for. The seam is a row and
 * ThreadColumn on the app's real tRPC hooks, the server and the live stream's
 * word faked.
 */

/** What the live stream has said of the chat; null while it is down. */
const stream = vi.hoisted(() => ({ mark: '1:0' as string | null }))
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: () => undefined }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
  liveMark: () => stream.mark,
}))

const { ThreadColumn } = await import('../src/components/chat/ThreadColumn')
const { ChatLink, ChatLinksContext } = await import('../src/components/chat/ChatLink')
const { FeatureHandbackCard, HandbackCard, WorkerFailedCard } = await import('../src/components/workers/WorkerParts')
const { WorkersStartedCard } = await import('../src/components/workers/WorkersStartedCard')
const { PrefetchFeatureProvider, REST_MS, usePrefetchProps, usePrefetchThreadProps } = await import('../src/lib/prefetch-feature')

function log(...bodies: ThreadEventBody[]): ThreadEvent[] {
  return bodies.map((b, i) => ({ i, at: 1_700_000_000_000 + i * 1000, ...b }) as ThreadEvent)
}

const QUESTION: ThreadEventBody[] = [
  { type: 'model', model: 'claude-opus-5', label: 'Opus 5' },
  { type: 'prompt', id: 'p0', text: 'Question 0', source: 'human' },
  { type: 'turn_started' },
]
const ANSWER: ThreadEventBody[] = [
  { type: 'agent_text', messageId: 'm0', text: 'Answer 0' },
  { type: 'turn_ended', reason: 'end_turn' },
]

/** A fake server over `events`, which a test may add to. */
function server(events: ThreadEvent[], extra: FakeHandlers = {}) {
  return fakeTrpc({
    'thread.page': () => threadPage(events),
    'thread.events': ({ after }: { after?: number }) => ({ events: events.filter((e) => after === undefined || e.i > after) }),
    ...extra,
  })
}

function ThreadRow({ id }: { id: string }) {
  const prefetch = usePrefetchThreadProps()
  return (
    <button type="button" {...prefetch(id)}>
      row {id}
    </button>
  )
}

function FeatureRow({ id }: { id: string }) {
  const prefetch = usePrefetchProps()
  return (
    <button type="button" {...prefetch(id)}>
      feature {id}
    </button>
  )
}

/** The rows, and the chat they open once `open`. */
const page = (open: boolean, row: ReactNode = <ThreadRow id="th1" />) => (
  <PrefetchFeatureProvider>
    {row}
    {open && <ThreadColumn threadId="th1" />}
  </PrefetchFeatureProvider>
)

const rest = () => act(() => new Promise<void>((r) => setTimeout(r, REST_MS + 40)))

/** Something happens in the chat: the server's log grows, and the stream says so. */
function say(events: ThreadEvent[], body: ThreadEventBody) {
  events.push({ i: events.length, at: 1_700_000_100_000, ...body } as ThreadEvent)
  stream.mark = `1:${events.length}`
}

beforeEach(() => {
  stream.mark = '1:0'
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('a chat reopened', () => {
  const signal = (api: ReturnType<typeof server>) =>
    act(() => api.queryClient.invalidateQueries({ queryKey: [['thread', 'events'], { input: { threadId: 'th1' } }] }))

  it('shows at once when nothing has happened since it was left, though it grew while it was on screen', async () => {
    const events = log(...QUESTION, ...ANSWER)
    const api = server(events)
    const view = render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    say(events, { type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' })
    await signal(api)
    await screen.findByText('Question 1')
    view.rerender(page(false))
    view.rerender(page(true))
    expect(screen.getByText('Question 1')).toBeTruthy()
  })

  it('waits for the new state when the last thing that happened had not been read as it was left', async () => {
    const events = log(...QUESTION, ...ANSWER)
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.events': async ({ after }: { after: number }) => {
        // As the server had it when it was asked: the second message is not in the first read.
        const read = events.filter((e) => e.i > after)
        await slow
        return { events: read }
      },
    })
    const view = render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    say(events, { type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' })
    void api.queryClient.invalidateQueries({ queryKey: [['thread', 'events'], { input: { threadId: 'th1' } }] })
    await rest()
    say(events, { type: 'prompt', id: 'p2', text: 'Question 2', source: 'human' })
    view.rerender(page(false))
    view.rerender(page(true))
    expect(screen.queryByText('Answer 0')).toBeNull()
    await act(async () => release())
    // The reopening joined a read from before the second message, so it asks once more.
    expect(await screen.findByText('Question 2')).toBeTruthy()
    expect(screen.getByText('Question 1')).toBeTruthy()
  })

  it.each([
    ['dropped and came back', '2:0'],
    ['is down, or too quiet to be believed', null],
  ])('waits for a read when the stream %s, though nothing happened in the chat', async (_, mark) => {
    const api = server(log(...QUESTION, ...ANSWER))
    const view = render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    view.rerender(page(false))
    stream.mark = mark
    view.rerender(page(true))
    expect(screen.queryByText('Answer 0')).toBeNull()
    expect(await screen.findByText('Answer 0')).toBeTruthy()
    expect(api.inputs('thread.page')).toHaveLength(1)
  })

  it('still finds what a connection that had just died never told of', async () => {
    const events = log(...QUESTION, ...ANSWER)
    const api = server(events)
    const view = render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    view.rerender(page(false))
    // The log grew and the stream said nothing.
    events.push({ i: events.length, at: 1_700_000_100_000, type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' } as ThreadEvent)
    view.rerender(page(true))
    expect(await screen.findByText('Question 1')).toBeTruthy()
  })
})

describe('a chat loaded before it is opened', () => {
  it('loads as its row is hovered, and shows without waiting for a read when nothing has happened since', async () => {
    const api = server(log(...QUESTION, ...ANSWER))
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    expect(api.inputs('thread.page')).toEqual([{ threadId: 'th1' }])
    view.rerender(page(true))
    // At once: no await for a server.
    expect(screen.getByText('Answer 0')).toBeTruthy()
    await rest()
    expect(api.inputs('thread.page')).toHaveLength(1)
    // Only the check behind the drawn chat, for what is new.
    expect(api.inputs('thread.events')).toEqual([{ threadId: 'th1', after: 4 }])
  })

  it('catches up before it is drawn when something has happened since', async () => {
    const events = log(...QUESTION, ...ANSWER)
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.events': async ({ after }: { after: number }) => {
        await slow
        return { events: events.filter((e) => e.i > after) }
      },
    })
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    say(events, { type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' })
    view.rerender(page(true))
    await rest()
    expect(screen.queryByText('Answer 0')).toBeNull()
    await act(async () => release())
    expect(await screen.findByText('Question 1')).toBeTruthy()
    expect(screen.getByText('Answer 0')).toBeTruthy()
    expect(api.inputs('thread.page')).toHaveLength(1)
  })

  it('catches up before it is drawn when the stream was down, as nothing can vouch for it', async () => {
    stream.mark = null
    const api = server(log(...QUESTION, ...ANSWER))
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    view.rerender(page(true))
    expect(screen.queryByText('Answer 0')).toBeNull()
    expect(await screen.findByText('Answer 0')).toBeTruthy()
    expect(api.inputs('thread.events')).toHaveLength(1)
  })

  it('starts on the click itself, and the opening waits for that read rather than making another', async () => {
    const events = log(...QUESTION, ...ANSWER)
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.page': async () => {
        const read = threadPage([...events])
        await slow
        return read
      },
    })
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.click(screen.getByText('row th1'))
    view.rerender(page(true))
    // An agent at work: the chat moves while that read is on its way, and what it missed still arrives.
    say(events, { type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' })
    await act(async () => release())
    expect(await screen.findByText('Answer 0')).toBeTruthy()
    expect(await screen.findByText('Question 1')).toBeTruthy()
    expect(api.inputs('thread.page')).toHaveLength(1)
  })

  it('reads only what is new of a chat it already holds, and hovering twice with nothing new reads once', async () => {
    const events = log(...QUESTION, ...ANSWER)
    const api = server(events)
    const view = render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    view.rerender(page(false))
    const held = events.length - 1
    say(events, { type: 'prompt', id: 'p1', text: 'Question 1', source: 'human' })
    const row = screen.getByText('row th1')
    fireEvent.pointerEnter(row)
    await rest()
    expect(api.inputs('thread.events')).toEqual([{ threadId: 'th1', after: held }])
    fireEvent.pointerLeave(row)
    fireEvent.pointerEnter(row)
    await rest()
    expect(api.inputs('thread.events')).toHaveLength(1)
    view.rerender(page(true))
    expect(screen.getByText('Question 1')).toBeTruthy()
    expect(api.inputs('thread.page')).toHaveLength(1)
  })

  it('does not ask for the part before the page as it opens, though the column is empty until it is drawn', async () => {
    const turn = (n: number): ThreadEventBody[] => [
      { type: 'prompt', id: `p${n}`, text: `Question ${n}`, source: 'human' },
      { type: 'turn_started' },
      { type: 'agent_text', messageId: `m${n}`, text: `Answer ${n}` },
      { type: 'turn_ended', reason: 'end_turn' },
    ]
    const events = log(...Array.from({ length: 30 }, (_, n) => turn(n)).flat())
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.page': ({ before }: { before?: number }) => threadPage(events, { before, size: 20 }),
      'thread.events': async () => {
        await slow
        return { events: [] }
      },
    })
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    stream.mark = '1:99'
    view.rerender(page(true))
    await rest()
    expect(screen.queryByText('Answer 29')).toBeNull()
    expect(api.inputs('thread.page')).toEqual([{ threadId: 'th1' }])
    await act(async () => release())
    expect(await screen.findByText('Answer 29')).toBeTruthy()
  })

  it('opens the ordinary way when the read ahead failed', async () => {
    let fail = true
    const events = log(...QUESTION, ...ANSWER)
    const api = server(events, {
      'thread.page': () => {
        if (fail) throw new Error('down')
        return threadPage(events)
      },
    })
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    fail = false
    view.rerender(page(true))
    expect(await screen.findByText('Answer 0')).toBeTruthy()
  })

  it('starts no agent as it loads or opens; only typing in it does', async () => {
    const api = server(log(...QUESTION, ...ANSWER), { 'thread.ready': () => ({ ok: true }) })
    const view = render(page(false), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('row th1'))
    await rest()
    view.rerender(page(true))
    fireEvent.focus(screen.getByRole('textbox'))
    await rest()
    expect(api.inputs('thread.ready')).toEqual([])
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'h' } })
    await waitFor(() => expect(api.inputs('thread.ready')).toEqual([{ threadId: 'th1' }]))
  })

  it('leaves a chat on screen alone', async () => {
    const api = server(log(...QUESTION, ...ANSWER))
    render(page(true), { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    const before = api.calls.length
    fireEvent.click(screen.getByText('row th1'))
    await rest()
    expect(api.calls.length).toBe(before)
  })

  it("loads a feature's own reads and its lead's chat from the feature's row", async () => {
    const main = { id: 'th1', title: 'Lead', role: 'main', state: 'idle', createdAt: 1, updatedAt: 2, runtime: 'claude-code', need: null }
    const api = server(log(...QUESTION, ...ANSWER), {
      'feature.get': () => ({ sessions: [] }),
      'thread.list': () => [{ ...main, id: 'w1', role: 'worker', updatedAt: 9 }, main],
    })
    const view = render(page(false, <FeatureRow id="f1" />), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByText('feature f1'))
    await rest()
    expect(api.inputs('feature.get')).toEqual([{ id: 'f1' }])
    expect(api.inputs('thread.page')).toEqual([{ threadId: 'th1' }])
    view.rerender(page(true, <FeatureRow id="f1" />))
    expect(screen.getByText('Answer 0')).toBeTruthy()
  })

  const nothing = () => undefined
  const links = {
    projectId: 'p1',
    features: [{ id: 'f1', slug: 'dark-mode' }],
    openFeature: nothing,
    openWorker: nothing,
    useWorkerPlace: () => ({ featureId: 'f1', slug: 'dark-mode' }),
  }
  const link = (href: string) => (
    <ChatLinksContext.Provider value={links}>
      <ChatLink href={href}>Open its chat</ChatLink>
    </ChatLinksContext.Provider>
  )
  const handedBack = { workerId: 'th1', workerLabel: 'Header', kind: 'with-you' as const, summary: 'Done.', commits: 1, files: [] }
  it.each<[string, ReactNode]>([
    [
      'a row of the workers a turn started',
      <WorkersStartedCard
        rows={[{ workerId: 'th1', label: 'its chat', purpose: 'The header', kind: 'with-you', status: 'working' }]}
        onOpenWorker={nothing}
      />,
    ],
    ["a worker's handback", <HandbackCard handback={handedBack} onOpenWorker={nothing} />],
    ["a failed worker's notice", <WorkerFailedCard workerId="th1" workerLabel="Header" reason="stopped" onOpenWorker={nothing} />],
    ["a feature's handback", <FeatureHandbackCard featureId="f1" title="Dark mode" state="Ready" summary="Done." onOpenFeature={nothing} />],
    ['a link to a worker', link('worker:th1')],
    ['a link to a feature', link('feature:dark-mode')],
  ])('loads from %s in another chat', async (_, from) => {
    const api = server(log(...QUESTION, ...ANSWER), {
      'feature.get': () => ({ sessions: [] }),
      'thread.list': () => [{ id: 'th1', title: 'Lead', role: 'main', state: 'idle', createdAt: 1, updatedAt: 2, runtime: 'claude-code', need: null }],
    })
    render(page(false, from), { wrapper: api.Wrapper })
    fireEvent.pointerEnter(screen.getByRole(/link/.test(_) ? 'link' : 'button', { name: 'Open its chat' }))
    await rest()
    expect(api.inputs('thread.page')).toEqual([{ threadId: 'th1' }])
  })
})

describe('what a call printed', () => {
  const RUN: ThreadEventBody = {
    type: 'tool',
    call: { id: 'c0', kind: 'execute', title: 'bun test', status: 'completed', output: '12 tests passed' },
  }
  /** Open the work and find the call's row. */
  const openCall = async () => {
    const button = async () => {
      const row = screen.queryByRole('button', { name: /bun test/ })
      if (row) return row
      for (const b of screen.getAllByRole('button', { expanded: false })) fireEvent.click(b)
      return screen.findByRole('button', { name: /bun test/ })
    }
    await screen.findByText('Question 0')
    fireEvent.click(await button())
  }

  it('is not sent with the chat: the row says it can be opened, and opening it fetches it', async () => {
    const events = log(...QUESTION, RUN, ...ANSWER).map(withoutBulk)
    expect(JSON.stringify(events)).not.toContain('12 tests passed')
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.callOutput': async () => {
        await slow
        return { output: '12 tests passed' }
      },
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    await openCall()
    expect(await screen.findByText('Loading…')).toBeTruthy()
    expect(api.inputs('thread.callOutput')).toEqual([{ threadId: 'th1', callId: 'c0', at: 3 }])
    await act(async () => release())
    expect(await screen.findByText('12 tests passed')).toBeTruthy()
  })

  it('says so when it could not be loaded', async () => {
    const api = server(log(...QUESTION, RUN, ...ANSWER).map(withoutBulk), {
      'thread.callOutput': () => {
        throw new Error('down')
      },
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    await openCall()
    expect(await screen.findByText('This output could not be loaded.')).toBeTruthy()
  })

  it('keeps up in an open row while the call still prints, showing the earlier text until the newer lands', async () => {
    const running: ThreadEventBody = { type: 'tool', call: { id: 'c0', kind: 'execute', title: 'bun test', status: 'in_progress', output: 'one' } }
    const events = log(...QUESTION, running).map(withoutBulk)
    const text: Record<number, string> = { 3: 'printed one', 4: 'printed two' }
    let release = () => undefined as void
    const slow = new Promise<void>((r) => (release = r))
    const api = server(events, {
      'thread.callOutput': async ({ at }: { at: number }) => {
        if (at === 4) await slow
        return { output: text[at] }
      },
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    await openCall()
    expect(await screen.findByText('printed one')).toBeTruthy()
    events.push(withoutBulk({ i: 4, at: 1_700_000_100_000, type: 'tool', call: { id: 'c0', output: 'two' } } as ThreadEvent))
    await act(() => api.queryClient.invalidateQueries({ queryKey: [['thread', 'events'], { input: { threadId: 'th1' } }] }))
    await waitFor(() => expect(api.inputs('thread.callOutput')).toHaveLength(2))
    expect(screen.getByText('printed one')).toBeTruthy()
    await act(async () => release())
    expect(await screen.findByText('printed two')).toBeTruthy()
  })
})

describe('the / list', () => {
  it('is read the first time a / is typed, by the event that holds the newest, and then kept', async () => {
    const list = [{ name: 'compact', description: 'Clear the talk' }]
    const events = log(...QUESTION, { type: 'commands', commands: list }, ...ANSWER).map(withoutBulk)
    const api = server(events, { 'thread.commands': () => list })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    await screen.findByText('Answer 0')
    const box = screen.getByRole('textbox')
    fireEvent.change(box, { target: { value: 'hello' } })
    expect(api.inputs('thread.commands')).toHaveLength(0)
    fireEvent.change(box, { target: { value: 'hello /' } })
    expect(await screen.findByText('Clear the talk')).toBeTruthy()
    fireEvent.change(box, { target: { value: 'hello' } })
    fireEvent.change(box, { target: { value: 'hello /com' } })
    expect(await screen.findByText('Clear the talk')).toBeTruthy()
    expect(api.inputs('thread.commands')).toEqual([{ threadId: 'th1', at: 3 }])
  })
})
