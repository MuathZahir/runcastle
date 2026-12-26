import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { newId, type ThreadEvent } from '@runcastle/core'
import { afterEach, describe, expect, it } from 'vitest'
import { cachedThreadLogs, loadThreadLog, seedThreadLog, setThreadLogCache, threadLogEvents, threadLogPath } from '../src/threads/log'
import { loadProject, loadProjectsBehind } from '../src/threads/read'
import { createSessionRow } from '../src/launcher/sessions'
import { appendThreadEvent, readThreadEvents } from '../src/threads/types'
import { makeTestCtx } from './helpers/db'
import { seedProject } from './helpers/fixtures'

/**
 * Loading a chat never freezes the server (chats-never-get-stuck): a log is
 * brought into memory in slices, and is then exactly what reading it in place
 * would have given.
 */

const event = (i: number, size = 300): ThreadEvent => ({ type: 'error', message: `${i} ✓ é ${'x'.repeat(size)}`, i, at: 1 })
const lines = (events: readonly ThreadEvent[]) => events.map((e) => `${JSON.stringify(e)}\n`).join('')

function logOf(text: string): string {
  const id = newId('sess')
  mkdirSync(dirname(threadLogPath(id)), { recursive: true })
  writeFileSync(threadLogPath(id), text)
  return id
}

const many = (n: number, size?: number) => Array.from({ length: n }, (_, i) => event(i, size))

afterEach(() => setThreadLogCache())

describe('loading a log ahead of its reader', () => {
  it('gives what reading it in place gives: long lines, bad lines and one still being written', async () => {
    const text = `${lines(many(4000))}not json\n${lines([event(4000, 3_000_000), event(4001)])}{"type":"err`
    const loaded = logOf(text)
    await loadThreadLog(loaded)
    expect(cachedThreadLogs()).toContain(threadLogPath(loaded))
    const held = threadLogEvents(loaded)
    expect(held).toHaveLength(4002)
    expect(held).toEqual(threadLogEvents(logOf(text)))
    // The line that was being written is read once it is whole.
    appendFileSync(threadLogPath(loaded), 'or","message":"whole","i":4002,"at":1}\n')
    expect(readThreadEvents(loaded).at(-1)).toMatchObject({ i: 4002, message: 'whole' })
  })

  it('lets everything else run while it loads', async () => {
    const id = logOf(lines(many(60_000)))
    let longest = 0
    let turns = 0
    let last = performance.now()
    const beat = setInterval(() => {
      const now = performance.now()
      longest = Math.max(longest, now - last)
      last = now
      turns++
    }, 1)
    const began = performance.now()
    await loadThreadLog(id)
    const took = performance.now() - began
    clearInterval(beat)
    expect(threadLogEvents(id)).toHaveLength(60_000)
    // Read in place the timer would not run once until the end.
    expect(turns).toBeGreaterThan(3)
    expect(longest).toBeLessThan(took / 2)
  })

  it('keeps what is written, and what is read in place, while it loads', async () => {
    const id = logOf(lines(many(20_000)))
    const loading = loadThreadLog(id)
    appendThreadEvent(id, { type: 'error', message: 'meanwhile' })
    expect(readThreadEvents(id)).toHaveLength(20_001)
    await loading
    const after = readThreadEvents(id)
    expect(after.map((e) => e.i)).toEqual(Array.from({ length: 20_001 }, (_, i) => i))
  })

  it('is shared by callers that ask at once, who go on in the order they asked', async () => {
    const id = logOf(lines(many(5000)))
    const order: number[] = []
    const asks = [0, 1, 2].map((n) => loadThreadLog(id).then(() => order.push(n)))
    expect(loadThreadLog(id)).toBe(loadThreadLog(id))
    await Promise.all(asks)
    expect(order).toEqual([0, 1, 2])
  })

  it('drops what it read of a log that was replaced meanwhile', async () => {
    const id = logOf(lines(many(20_000)))
    const loading = loadThreadLog(id)
    seedThreadLog(id, many(3))
    await loading
    expect(readThreadEvents(id)).toHaveLength(3)
  })

  it('answers for a log that is not there', async () => {
    await loadThreadLog(newId('sess'))
  })
})

describe('the chats of the project a page shows', () => {
  it("load before every other project's, whose loads were asked for first", async () => {
    const ctx = await makeTestCtx()
    const chats = (n: number) => {
      const projectId = seedProject(ctx).id
      const paths = Array.from({ length: n }, () => {
        const { id } = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/nowhere' })
        mkdirSync(dirname(threadLogPath(id)), { recursive: true })
        writeFileSync(threadLogPath(id), lines(many(2000)))
        return threadLogPath(id)
      })
      return { projectId, paths }
    }
    const others = [chats(3), chats(3)]
    const shown = chats(2)
    const behind = Promise.all(others.map((p) => loadProjectsBehind(ctx, p.projectId)))
    await loadProject(ctx, shown.projectId)
    const held = cachedThreadLogs()
    for (const path of shown.paths) expect(held).toContain(path)
    // At most the one already under way.
    expect(others.flatMap((p) => p.paths).filter((path) => held.includes(path)).length).toBeLessThanOrEqual(1)
    await behind
    for (const path of others.flatMap((p) => p.paths)) expect(cachedThreadLogs()).toContain(path)
  })
})
