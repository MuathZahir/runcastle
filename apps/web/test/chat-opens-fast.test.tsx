// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { threadPage, type ThreadEvent, type ThreadEventBody } from '@runcastle/core'
import { fakeTrpc } from './fake-trpc'

/**
 * Opening a chat fast (chats-open-fast decisions 4 to 6): a chat opens at its
 * latest page, folded onto the seed the part before leaves; the part before
 * comes as the reader nears the top; a changes card reads a file's lines when
 * it is opened; and a chat's held part outlives its leaving the screen by an hour.
 * The seam is ThreadColumn on the app's real tRPC hooks, the server faked by path.
 */

vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: () => undefined }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ThreadColumn } = await import('../src/components/chat/ThreadColumn')
const { HELD_LOG_GC_MS } = await import('../src/lib/use-thread')

const at = 1_700_000_000_000

/** A log of `n` turns, each a message, a call, its answer and its end. */
function turns(n: number, end: (k: number) => ThreadEventBody = () => ({ type: 'turn_ended', reason: 'end_turn' })): ThreadEvent[] {
  const bodies: ThreadEventBody[] = [{ type: 'model', model: 'claude-opus-5', label: 'Opus 5' }]
  for (let k = 0; k < n; k++) {
    bodies.push(
      { type: 'prompt', id: `p${k}`, text: `Question ${k}`, source: 'human' },
      { type: 'turn_started' },
      { type: 'tool', call: { id: `c${k}`, kind: 'read', title: `Read file${k}.ts`, status: 'completed' } },
      { type: 'agent_text', messageId: `m${k}`, text: `Answer ${k}` },
      end(k),
    )
  }
  return bodies.map((b, i) => ({ i, at: at + i * 1000, ...b }) as ThreadEvent)
}

/** A fake server paging `log` as the real one does, `size` events a page. */
function server(log: ThreadEvent[], size: number, extra: Record<string, (input: never) => unknown> = {}) {
  return fakeTrpc({
    'thread.view': () => ({ items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }),
    'thread.page': ({ before }: { before?: number }) => threadPage(log, { size, ...(before !== undefined ? { before } : {}) }),
    'thread.events': ({ after }: { after?: number }) => ({ events: log.filter((e) => after === undefined || e.i > after) }),
    'thread.answer': () => ({ ok: true }),
    ...extra,
  })
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('a long chat opening', () => {
  it('opens at its latest part, reads the part before as the reader nears the top, and never reads the whole log', async () => {
    const log = turns(12)
    const api = server(log, 12)
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    expect(await screen.findByText('Answer 11')).toBeTruthy()
    // A test page has no layout: its top is always near, so every part before comes in turn.
    expect(await screen.findByText('Answer 0')).toBeTruthy()
    const pages = api.inputs('thread.page') as { before?: number }[]
    expect(pages[0]).toEqual({ threadId: 'th1' })
    expect(pages.length).toBeGreaterThan(2)
    expect(pages.slice(1).every((p) => typeof p.before === 'number')).toBe(true)
    // No read of the log from its start.
    expect((api.inputs('thread.events') as { after?: number }[]).every((p) => p.after !== undefined)).toBe(true)
    // Each item once, in order.
    const answers = screen.getAllByText(/^Answer \d+$/).map((n) => n.textContent)
    expect(answers).toEqual(Array.from({ length: 12 }, (_, k) => `Answer ${k}`))
  })

  it('says it is loading the part before while it comes', async () => {
    const log = turns(6)
    let release = () => undefined as void
    const held = new Promise<void>((r) => (release = r))
    const api = server(log, 12, {
      'thread.page': (async ({ before }: { before?: number }) => {
        if (before !== undefined) await held
        return threadPage(log, { size: 12, ...(before !== undefined ? { before } : {}) })
      }) as (input: never) => unknown,
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    expect(await screen.findByText('Answer 5')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Loading earlier messages…').closest('[role="status"]')).toBeTruthy())
    await act(async () => release())
    expect(await screen.findByText('Answer 0')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Loading earlier messages…')).toBeNull())
  })

  it('reads the chat afresh when a rewind reaches back past the part it holds', async () => {
    const log = turns(8)
    const pageOf = (before?: number) => threadPage(log, { size: 12, ...(before !== undefined ? { before } : {}) })
    // The part before never answers: only the latest part is held.
    const api = server(log, 12, {
      'thread.page': (({ before }: { before?: number }) => (before === undefined ? pageOf() : new Promise(() => undefined))) as (input: never) => unknown,
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    expect(await screen.findByText('Answer 7')).toBeTruthy()
    const n = log.length
    log.push(
      { i: n, at, type: 'rewound', toPromptId: 'p1' },
      { i: n + 1, at, type: 'prompt', id: 'p1b', text: 'Question 1, again', source: 'human' },
    )
    await act(() => api.queryClient.invalidateQueries({ queryKey: [['thread', 'events'], { input: { threadId: 'th1' } }] }))
    await waitFor(() => expect((api.inputs('thread.page') as { before?: number }[]).filter((p) => p.before === undefined)).toHaveLength(2))
    expect(await screen.findByText('Question 1, again')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Answer 7')).toBeNull())
  })

  it('coming back after a rewind past the part it holds, never shows the empty chat while it reads afresh', async () => {
    const log = turns(8)
    let release = () => undefined as void
    let fresh: Promise<void> | null = null
    const pageOf = (before?: number) => threadPage(log, { size: 12, ...(before !== undefined ? { before } : {}) })
    const api = server(log, 12, {
      'thread.page': (async ({ before }: { before?: number }) => {
        if (before !== undefined) return new Promise(() => undefined)
        if (fresh) await fresh
        return pageOf()
      }) as (input: never) => unknown,
    })
    const view = render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    expect(await screen.findByText('Answer 7')).toBeTruthy()
    view.rerender(<ThreadColumn threadId={null} />)
    const n = log.length
    log.push(
      { i: n, at, type: 'rewound', toPromptId: 'p1' },
      { i: n + 1, at, type: 'prompt', id: 'p1b', text: 'Question 1, again', source: 'human' },
    )
    fresh = new Promise<void>((r) => (release = r))
    view.rerender(<ThreadColumn threadId="th1" />)
    await waitFor(() => expect((api.inputs('thread.page') as { before?: number }[]).filter((p) => p.before === undefined)).toHaveLength(2))
    expect(screen.queryByText('New chat')).toBeNull()
    await act(async () => release())
    expect(await screen.findByText('Question 1, again')).toBeTruthy()
  })

  it('keeps a chat’s held part for an hour after it leaves the screen', async () => {
    const api = server(turns(2), 400)
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    await screen.findByText('Answer 1')
    const entry = api.queryClient.getQueryCache().find({ queryKey: ['runcastle.thread.log', 'th1'] })
    expect(entry?.gcTime).toBe(HELD_LOG_GC_MS)
    expect(HELD_LOG_GC_MS).toBe(60 * 60_000)
  })
})

describe('a changes card', () => {
  it('reads a file’s lines when the file is opened, saying so while they come', async () => {
    const files = [{ path: 'src/export.ts', added: 1, removed: 1 }]
    const log = turns(1, () => ({ type: 'turn_ended', reason: 'end_turn', files }))
    let release = () => undefined as void
    const held = new Promise<void>((r) => (release = r))
    const api = server(log, 400, {
      'thread.fileDiff': (async () => {
        await held
        return { lines: [{ op: '-', text: 'old line' }, { op: '+', text: 'new line' }] }
      }) as (input: never) => unknown,
    })
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    fireEvent.click(await screen.findByRole('button', { name: /1 changed file/ }))
    fireEvent.click(screen.getByRole('button', { name: /export\.ts/ }))
    expect(await screen.findByText('Loading…')).toBeTruthy()
    await act(async () => release())
    expect(await screen.findByText('new line')).toBeTruthy()
    expect(api.inputs('thread.fileDiff')).toEqual([{ threadId: 'th1', at: log.length - 1, path: 'src/export.ts' }])
  })

  it('shows a file’s own lines without asking, as an old log still sends them', async () => {
    const files = [{ path: 'src/export.ts', added: 1, removed: 0, lines: [{ op: '+' as const, text: 'kept inline' }] }]
    const api = server(turns(1, () => ({ type: 'turn_ended', reason: 'end_turn', files })), 400)
    render(<ThreadColumn threadId="th1" />, { wrapper: api.Wrapper })
    fireEvent.click(await screen.findByRole('button', { name: /1 changed file/ }))
    fireEvent.click(screen.getByRole('button', { name: /export\.ts/ }))
    expect(await screen.findByText('kept inline')).toBeTruthy()
    expect(api.inputs('thread.fileDiff')).toEqual([])
  })
})
