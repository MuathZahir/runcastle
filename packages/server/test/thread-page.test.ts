import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { foldThread, type ThreadEventBody } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import type { AppCtx } from '../src/db/types'
import { createSessionRow } from '../src/launcher/sessions'
import { seedThreadLog, threadLogPath } from '../src/threads/log'
import { appendThreadEvent, readThreadEvents } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'

/**
 * Opening a chat fast (chats-open-fast decisions 3 to 5): a turn end's diff
 * lines are kept beside the log and read one file at a time, and a chat opens
 * at a page of its log.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let featureId: string

beforeEach(async () => {
  ctx = await makeTestCtx()
  caller = createCallerFactory(appRouter)(ctx)
  featureId = seedFeature(ctx, seedProject(ctx).id).id
})

function chat(): string {
  return createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
}

const lines = [
  { op: '-' as const, text: 'old' },
  { op: '+' as const, text: 'new' },
]

const turnEnd: ThreadEventBody = {
  type: 'turn_ended',
  reason: 'end_turn',
  files: [
    { path: '/wt/src/a.ts', added: 1, removed: 1, lines },
    { path: '/wt/src/b.ts', added: 1, removed: 0, lines: [{ op: '+', text: 'b' }] },
  ],
}

describe('a turn end’s diff lines', () => {
  it('are kept in their own file, the log keeping names and counts', () => {
    const id = chat()
    appendThreadEvent(id, { type: 'prompt', id: 'p1', text: 'go', source: 'human' })
    const end = appendThreadEvent(id, turnEnd)
    expect(end).toMatchObject({ type: 'turn_ended', diffs: expect.any(String), files: [{ path: '/wt/src/a.ts', added: 1, removed: 1 }, { path: '/wt/src/b.ts' }] })
    expect(readFileSync(threadLogPath(id), 'utf8')).not.toContain('"lines"')
    expect(readdirSync(join(sessionDir(id), 'turn-diffs'))).toHaveLength(1)
  })

  it('are read one file at a time, by the path the card shows', async () => {
    const id = chat()
    appendThreadEvent(id, { type: 'prompt', id: 'p1', text: 'go', source: 'human' })
    const end = appendThreadEvent(id, turnEnd)
    expect(await caller.thread.fileDiff({ threadId: id, at: end.i, path: 'src/a.ts' })).toEqual({ lines })
    expect(await caller.thread.fileDiff({ threadId: id, at: end.i, path: 'src/b.ts' })).toEqual({ lines: [{ op: '+', text: 'b' }] })
    expect(await caller.thread.fileDiff({ threadId: id, at: end.i, path: 'src/none.ts' })).toEqual({ lines: null })
    expect(await caller.thread.fileDiff({ threadId: id, at: 0, path: 'src/a.ts' })).toEqual({ lines: null })
  })

  it('in a log written before they moved out are read from the event, and never sent with it', async () => {
    const id = chat()
    appendThreadEvent(id, { type: 'prompt', id: 'p1', text: 'go', source: 'human' })
    appendFileSync(threadLogPath(id), `${JSON.stringify({ i: 1, at: 5, ...turnEnd })}\n`)
    const { events } = await caller.thread.events({ threadId: id })
    expect(events[1]).toEqual({ i: 1, at: 5, type: 'turn_ended', reason: 'end_turn', files: [{ path: 'src/a.ts', added: 1, removed: 1 }, { path: 'src/b.ts', added: 1, removed: 0 }] })
    expect(await caller.thread.fileDiff({ threadId: id, at: 1, path: 'src/a.ts' })).toEqual({ lines })
  })

  it('go with a branch: the copied turn ends still read theirs', () => {
    const from = chat()
    appendThreadEvent(from, { type: 'prompt', id: 'p1', text: 'go', source: 'human' })
    appendThreadEvent(from, turnEnd)
    const to = chat()
    seedThreadLog(to, readThreadEvents(from), from)
    const copied = readThreadEvents(to).find((e) => e.type === 'turn_ended')
    expect(copied?.type === 'turn_ended' && existsSync(join(sessionDir(to), 'turn-diffs', `${copied.diffs}.json`))).toBe(true)
  })
})

describe('opening a chat at a page', () => {
  function longChat(turns: number): string {
    const id = chat()
    appendThreadEvent(id, { type: 'model', model: 'opus', label: 'Opus' })
    for (let n = 0; n < turns; n++) {
      appendThreadEvent(id, { type: 'prompt', id: `p${n}`, text: `say ${n}`, source: 'human' })
      appendThreadEvent(id, { type: 'turn_started' })
      for (let c = 0; c < 8; c++) appendThreadEvent(id, { type: 'tool', call: { id: `p${n}-c${c}`, kind: 'execute', title: 'ls /wt/src', status: 'completed' } })
      appendThreadEvent(id, { type: 'agent_text', messageId: `m${n}`, text: `said ${n}` })
      appendThreadEvent(id, turnEnd)
    }
    return id
  }

  it('sends a short chat whole, with no seed', async () => {
    const id = longChat(3)
    const page = await caller.thread.page({ threadId: id })
    expect(page.seed).toBeNull()
    expect(page.events.map((e) => e.i)).toEqual(readThreadEvents(id).map((e) => e.i))
  })

  it('sends a long chat’s latest part from a message, without diff lines, and the part before on asking', async () => {
    const id = longChat(60)
    const page = await caller.thread.page({ threadId: id })
    expect(page.seed?.view.model?.label).toBe('Opus')
    expect(page.events[0]).toMatchObject({ type: 'prompt' })
    expect(page.events.length).toBeLessThan(readThreadEvents(id).length)
    expect(JSON.stringify(page.events)).not.toContain('"lines"')
    expect(JSON.stringify(page.events)).not.toContain('/wt/')
    const older = await caller.thread.page({ threadId: id, before: page.seed!.from })
    expect(older.events.at(-1)?.i).toBe(page.seed!.from - 1)
    const whole = foldThread((await caller.thread.events({ threadId: id })).events)
    const joined = foldThread([...older.events, ...page.events], older.seed)
    expect(joined.items).toEqual(whole.items.slice(whole.items.length - joined.items.length))
  })
})

describe('what a chat is sent without (chats-open-in-an-instant decisions 1 and 4)', () => {
  it('is a call’s output: neither read carries it, and it is asked for by where it is', async () => {
    const id = chat()
    appendThreadEvent(id, { type: 'prompt', id: 'p1', text: 'go', source: 'human' })
    appendThreadEvent(id, { type: 'tool', call: { id: 'c1', kind: 'execute', title: 'cat /wt/a', status: 'in_progress', output: 'PRINTED /wt/src/a.ts' } })
    const last = appendThreadEvent(id, { type: 'tool', call: { id: 'c1', status: 'completed', output: 'PRINTED /wt/src/a.ts\nmore' } })
    const page = await caller.thread.page({ threadId: id })
    const { events } = await caller.thread.events({ threadId: id })
    expect(JSON.stringify([page, events])).not.toContain('PRINTED')
    expect(events.at(-1)).toMatchObject({ type: 'tool', call: { id: 'c1', status: 'completed', outputAt: last.i } })
    expect(await caller.thread.callOutput({ threadId: id, callId: 'c1', at: last.i })).toEqual({ output: 'PRINTED /wt/src/a.ts\nmore' })
    expect(await caller.thread.callOutput({ threadId: id, callId: 'c1', at: last.i - 1 })).toEqual({ output: 'PRINTED /wt/src/a.ts' })
    expect(await caller.thread.callOutput({ threadId: id, callId: 'none', at: last.i })).toEqual({ output: null })
  })

  it('is the command list, on the page, in its seed and in later events alike', async () => {
    const id = chat()
    const commands = [{ name: 'deploy', description: 'Ship it' }]
    const listed = appendThreadEvent(id, { type: 'commands', commands })
    for (let n = 0; n < 60; n++) {
      appendThreadEvent(id, { type: 'prompt', id: `p${n}`, text: `say ${n}`, source: 'human' })
      for (let c = 0; c < 9; c++) appendThreadEvent(id, { type: 'agent_text', messageId: `m${n}-${c}`, text: `said ${n}` })
      appendThreadEvent(id, { type: 'turn_ended', reason: 'end_turn' })
    }
    const page = await caller.thread.page({ threadId: id })
    expect(page.seed?.view).toMatchObject({ commands: [], commandsAt: listed.i })
    expect(JSON.stringify([page, await caller.thread.events({ threadId: id })])).not.toContain('Ship it')
    expect(await caller.thread.commands({ threadId: id, at: listed.i })).toEqual(commands)
    expect(await caller.thread.commands({ threadId: id, at: listed.i + 1 })).toEqual([])
  })
})
