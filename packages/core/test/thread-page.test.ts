import { describe, expect, it } from 'vitest'
import { callOutput, foldThread, threadPage, withoutBulk, withoutDiffLines, type ThreadEvent, type ThreadEventBody, type ThreadView } from '../src/thread'

/**
 * chats-open-fast decision 4: a chat opens at a page of its log, folded onto
 * the seed the part before it leaves, and that fold must lay out what the whole
 * log's fold lays out for the same events.
 */

function log(...bodies: ThreadEventBody[]): ThreadEvent[] {
  return bodies.map((body, i) => ({ i, at: i * 1000, ...body }) as ThreadEvent)
}

const prompt = (id: string, extra: Partial<Extract<ThreadEventBody, { type: 'prompt' }>> = {}): ThreadEventBody => ({
  type: 'prompt',
  id,
  text: `say ${id}`,
  source: 'human',
  ...extra,
})
const say = (messageId: string, text = 'ok'): ThreadEventBody => ({ type: 'agent_text', messageId, text })
const tool = (id: string, title = 'ls'): ThreadEventBody => ({ type: 'tool', call: { id, kind: 'execute', title, status: 'completed' } })
const started: ThreadEventBody = { type: 'turn_started' }
const ended: ThreadEventBody = { type: 'turn_ended', reason: 'end_turn' }

/** A plain turn: the prompt, some calls, the words, its end. */
const turn = (id: string, calls = 3): ThreadEventBody[] => [
  prompt(id),
  started,
  ...Array.from({ length: calls }, (_, n) => tool(`${id}-c${n}`)),
  say(`${id}-m`),
  ended,
]

/** What the page's fold shows next to the same many items at the foot of the whole fold. */
function compare(whole: ThreadEvent[], page: { seed: Parameters<typeof foldThread>[1]; events: ThreadEvent[] }): { tail: ThreadView; full: ThreadView } {
  const tail = foldThread(page.events, page.seed)
  const full = foldThread(whole)
  expect(tail.items).toEqual(full.items.slice(full.items.length - tail.items.length))
  const { items: _a, ...tailHead } = tail
  const { items: _b, ...fullHead } = full
  expect(tailHead).toEqual(fullHead)
  return { tail, full }
}

describe('threadPage', () => {
  it('sends a short log whole, with no seed', () => {
    const whole = log(...turn('p1'), ...turn('p2'))
    expect(threadPage(whole, { size: 100 })).toEqual({ seed: null, events: whole })
  })

  it('cuts at a message, about `size` events from the end, and folds to the same foot', () => {
    const whole = log({ type: 'process', state: 'running' }, { type: 'model', model: 'opus', label: 'Opus' }, { type: 'title', title: 'Named' }, ...turn('p1'), ...turn('p2'), ...turn('p3'), ...turn('p4'))
    const page = threadPage(whole, { size: 10 })
    expect(page.seed).not.toBeNull()
    expect(page.events[0]).toMatchObject({ type: 'prompt' })
    expect(page.events.length).toBeGreaterThanOrEqual(10)
    expect(page.seed?.from).toBe(page.events[0].i)
    const { tail } = compare(whole, page)
    expect(tail.model?.label).toBe('Opus')
    expect(tail.title).toBe('Named')
  })

  it('never cuts inside a turn: a steered message is no cut', () => {
    const whole = log(...turn('p1'), prompt('p2'), started, tool('a'), prompt('p3', { steered: true }), tool('b'), tool('c'), tool('d'), say('m'), ended)
    const page = threadPage(whole, { size: 5 })
    expect(page.events[0]).toMatchObject({ type: 'prompt', id: 'p2' })
    compare(whole, page)
  })

  it('carries the cost so far across a restart before the cut', () => {
    const usage = (costUsd: number): ThreadEventBody => ({ type: 'usage', context: { used: 10, size: 100, costUsd } })
    const whole = log(
      { type: 'process', state: 'running' },
      ...turn('p1'),
      usage(2),
      { type: 'process', state: 'stopped' },
      { type: 'process', state: 'running' },
      ...turn('p2'),
      usage(1),
      ...turn('p3'),
      ...turn('p4'),
      usage(3),
    )
    const page = threadPage(whole, { size: 8 })
    expect(page.seed?.cost.carried).toBe(2)
    expect(compare(whole, page).tail.context?.costUsd).toBe(5)
  })

  it('does not cut where a subagent card of before still runs', () => {
    const whole = log(
      ...turn('p1'),
      prompt('p2'),
      started,
      { type: 'subagent', id: 'sa', title: 'Survey', status: 'in_progress' },
      { type: 'tasks', tasks: [], agents: [{ id: 'sa', title: 'Survey', startedAt: 9000 }] },
      say('m2'),
      ended,
      ...turn('p3'),
      ...turn('p4'),
      { type: 'tasks', tasks: [], agents: [] },
    )
    const page = threadPage(whole, { size: 6 })
    expect(page.events.some((e) => e.type === 'subagent')).toBe(true)
    compare(whole, page)
  })

  it('keeps a later untitled update of an earlier call hidden, as the whole fold does', () => {
    const whole = log(...turn('p1'), ...turn('p2'), ...turn('p3'), { type: 'tool', call: { id: 'p1-c0', status: 'completed' } }, ...turn('p4'))
    const page = threadPage(whole, { size: 8 })
    expect(page.seed?.shownCalls).toEqual(['p1-c0'])
    compare(whole, page)
  })

  it('never cuts inside what a later rewind cuts out', () => {
    const whole = log(...turn('p1'), ...turn('p2'), ...turn('p3'), ...turn('p4'), { type: 'rewound', toPromptId: 'p2' }, ...turn('p5'))
    const page = threadPage(whole, { size: 12 })
    expect(page.events[0]).toMatchObject({ type: 'prompt', id: 'p2' })
    compare(whole, page)
  })

  it('pages back from `before`, and the pages joined fold to the same foot', () => {
    const whole = log(...Array.from({ length: 8 }, (_, n) => turn(`p${n}`)).flat())
    const last = threadPage(whole, { size: 7 })
    const before = threadPage(whole, { before: last.seed?.from as number, size: 7 })
    expect(before.events.at(-1)?.i).toBe((last.seed?.from as number) - 1)
    compare(whole, { seed: before.seed, events: [...before.events, ...last.events] })
  })
})

describe('withoutDiffLines', () => {
  it('drops a turn end\'s diff lines, keeping the counts, and leaves the event itself alone', () => {
    const e = { i: 3, at: 0, type: 'turn_ended', reason: 'end_turn', files: [{ path: 'a.ts', added: 1, removed: 0, lines: [{ op: '+', text: 'x' }] }] } as ThreadEvent
    expect(withoutDiffLines(e)).toEqual({ ...e, files: [{ path: 'a.ts', added: 1, removed: 0 }] })
    expect(e.type === 'turn_ended' && e.files?.[0].lines).toHaveLength(1)
  })

  it('folds a changes item with the turn end\'s index, to ask for a file\'s lines by', () => {
    const v = foldThread(log(prompt('p'), started, { type: 'turn_ended', reason: 'end_turn', files: [{ path: 'a.ts', added: 1, removed: 0 }] }))
    expect(v.items.at(-1)).toEqual({ kind: 'changes', id: 'changes:2', at: 2, files: [{ path: 'a.ts', added: 1, removed: 0 }] })
  })
})

/** chats-open-in-an-instant decisions 1 and 4: what a chat is sent without, and how it is asked for. */
describe('withoutBulk', () => {
  /** The calls a view shows, wherever they sit in its items. */
  const calls = (v: ThreadView): Record<string, unknown>[] => {
    const found: Record<string, unknown>[] = []
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk)
      if (typeof x !== 'object' || x === null) return
      const o = x as Record<string, unknown>
      if (typeof o.status === 'string' && typeof o.title === 'string' && typeof o.kind === 'string' && typeof o.id === 'string') found.push(o)
      Object.values(o).forEach(walk)
    }
    walk(v.items)
    return found
  }
  const append = (id: string, text: string): ThreadEventBody => ({ type: 'tool', call: { id }, outputAppend: text })

  it('folds to the same calls, each with where its output is instead of the text, which reads back as the whole fold has it', () => {
    const whole = log(
      prompt('p'),
      started,
      { type: 'tool', call: { id: 'a', kind: 'execute', title: 'bun test', status: 'in_progress' } },
      append('a', 'one\n'),
      append('a', 'two\n'),
      { type: 'tool', call: { id: 'b', kind: 'execute', title: 'ls', status: 'completed', output: 'whole' } },
      tool('c'),
      { type: 'tool', call: { id: 'a', status: 'completed', output: 'one\ntwo\nthree\n' } },
      append('b', ' and more'),
    )
    const full = calls(foldThread(whole))
    const sent = calls(foldThread(whole.map(withoutBulk)))
    expect(JSON.stringify(sent)).not.toContain('"output"')
    expect(sent.map((c) => c.outputAt)).toEqual([7, 8, undefined])
    expect(sent.map(({ outputAt: _at, ...c }) => c)).toEqual(full.map(({ output: _output, ...c }) => c))
    for (const c of sent) {
      const at = c.outputAt as number | undefined
      if (at !== undefined) expect(callOutput(whole, c.id as string, at)).toBe(full.find((f) => f.id === c.id)?.output)
    }
    // An earlier version still reads as it was then.
    expect(callOutput(whole, 'a', 4)).toBe('one\ntwo\n')
    expect(callOutput(whole, 'c', 99)).toBeNull()
  })

  it('leaves the event itself alone, and one with nothing heavy as it is', () => {
    const e = { i: 3, at: 0, type: 'tool', call: { id: 'a', output: 'text' } } as ThreadEvent
    expect(withoutBulk(e)).toEqual({ i: 3, at: 0, type: 'tool', call: { id: 'a', outputAt: 3 } })
    expect(e).toMatchObject({ call: { output: 'text' } })
    const light = { ...log(tool('c'))[0] }
    expect(withoutBulk(light)).toBe(light)
  })

  it('empties a command list, whose place the fold and a page’s seed keep', () => {
    const list: ThreadEventBody = { type: 'commands', commands: [{ name: 'go', description: 'Go' }] }
    const whole = log(prompt('p0'), list, ...turn('p1'), ...turn('p2'), ...turn('p3'))
    expect(withoutBulk(whole[1])).toMatchObject({ type: 'commands', commands: [] })
    expect(foldThread(whole.map(withoutBulk))).toMatchObject({ commands: [], commandsAt: 1 })
    const page = threadPage(whole, { size: 8 })
    expect(page.seed?.view.commandsAt).toBe(1)
    expect(compare(whole, page).tail.commandsAt).toBe(1)
  })
})
