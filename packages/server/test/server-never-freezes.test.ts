import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { foldThread, newId, stoppedByShutdown, sumSessionUsage } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { reconcileStaleSessions } from '../src/launcher/reconcile'
import { createSessionRow } from '../src/launcher/sessions'
import { forgetCountedTranscripts, readTranscriptUsage } from '../src/services/usage'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import {
  cachedThreadLogs,
  findLastThreadEvent,
  setThreadLogCache,
  threadLogPath,
} from '../src/threads/log'
import { appendThreadEvent, readThreadEvents, type AgentHost } from '../src/threads/types'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * The server never freezes: chat logs are read from their end when only the
 * end matters, the parsed logs held are bounded, and a conversation's tokens
 * are counted from what was added since the last count — each giving the same
 * answer as the full read it replaces.
 */

describe('the thread log cache', () => {
  afterEach(() => setThreadLogCache())

  function logWith(n: number): string {
    const id = newId('sess')
    for (let k = 0; k < n; k++) appendThreadEvent(id, { type: 'error', message: `line ${k} ${'x'.repeat(200)}` })
    return id
  }

  it('drops the least recently read logs past its size, and reads a dropped one again whole', () => {
    setThreadLogCache({ bytes: 10_000, inUseMs: 0 })
    const a = logWith(20)
    const b = logWith(20)
    const before = readThreadEvents(a)
    readThreadEvents(b)
    expect(cachedThreadLogs()).toContain(threadLogPath(b))
    expect(cachedThreadLogs()).not.toContain(threadLogPath(a))
    expect(readThreadEvents(a)).toEqual(before)
    expect(cachedThreadLogs()).toContain(threadLogPath(a))
  })

  it('keeps a log larger than the whole cache while it is the one being read', () => {
    setThreadLogCache({ bytes: 100, inUseMs: 0 })
    const a = logWith(5)
    expect(readThreadEvents(a)).toHaveLength(5)
    expect(cachedThreadLogs()).toEqual([threadLogPath(a)])
  })

  it('keeps every log read lately past its size, so the lists never read their chats again each pass', () => {
    setThreadLogCache({ bytes: 10_000 })
    const a = logWith(20)
    const b = logWith(20)
    readThreadEvents(a)
    readThreadEvents(b)
    expect(cachedThreadLogs().slice(-2)).toEqual([threadLogPath(a), threadLogPath(b)])
  })
})

describe('reading a log from its end', () => {
  it('finds what a full read finds, across chunk edges, long lines, torn and bad lines', () => {
    const id = newId('sess')
    for (let k = 0; k < 400; k++) {
      // Lines of every length, some longer than the chunk read from the end.
      const long = k % 97 === 0 ? 'y'.repeat(200_000) : 'z'.repeat((k * 37) % 900)
      appendThreadEvent(id, k % 3 === 0 ? { type: 'turn_started' } : { type: 'error', message: `${k} ${long} ✓ é` })
    }
    appendFileSync(threadLogPath(id), 'not json\n')
    const all = readThreadEvents(id)
    for (const type of ['turn_started', 'error', 'process'] as const) {
      expect(findLastThreadEvent(id, (e) => e.type === type)).toEqual(all.findLast((e) => e.type === type))
    }
    expect(findLastThreadEvent(id, (e) => e.i === 5)).toEqual(all.find((e) => e.i === 5))
    // A line still being written that already parses counts, as a full read counts it.
    appendFileSync(threadLogPath(id), JSON.stringify({ type: 'turn_started', i: 9999, at: 1 }))
    expect(findLastThreadEvent(id, () => true)).toEqual(readThreadEvents(id).at(-1))
    expect(findLastThreadEvent(newId('sess'), () => true)).toBeUndefined()
  })

  it('carries on a log written by an earlier server from its last index', () => {
    const id = newId('sess')
    const path = threadLogPath(id)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, [0, 1, 7].map((i) => JSON.stringify({ type: 'turn_started', i, at: 1 })).join('\n') + '\n')
    expect(appendThreadEvent(id, { type: 'turn_started' }).i).toBe(8)
  })
})

describe('the boot check of each log', () => {
  let ctx: AppCtx
  let projectId: string
  let host: AgentHost
  let restoreDataDir: () => void

  beforeEach(async () => {
    restoreDataDir = withTempDataDir()
    ctx = await makeTestCtx()
    projectId = seedProject(ctx).id
    host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
    setAgentHostForTests(host)
  })

  afterEach(async () => {
    await host.stopAll('shutdown')
    setAgentHostForTests(undefined)
    restoreDataDir()
  })

  const PIECE = { id: 'p1', title: 'A piece', why: 'why', words: 'words', brief: 'brief', oneLiner: 'one', epicName: 'Epic', home: { kind: 'quick' as const } }

  const shapes: Record<string, (id: string) => void> = {
    'stopped by the human': (id) => {
      appendThreadEvent(id, { type: 'turn_started' })
      appendThreadEvent(id, { type: 'process', state: 'stopped' })
    },
    'stopped by a shutdown': (id) => {
      appendThreadEvent(id, { type: 'turn_started' })
      appendThreadEvent(id, { type: 'turn_ended', reason: 'end_turn' })
      appendThreadEvent(id, { type: 'process', state: 'stopped', shutdown: true })
    },
    'stopped with an ask open': (id) => {
      appendThreadEvent(id, { type: 'turn_started' })
      appendThreadEvent(id, { type: 'ask', ask: { kind: 'question', id: 'q1', questions: [{ header: 'Pick', question: 'Which?', options: [] }] } })
      appendThreadEvent(id, { type: 'process', state: 'stopped' })
    },
    'stopped with a routing card open': (id) => {
      appendThreadEvent(id, { type: 'routing_proposed', routingId: 'r1', pieces: [PIECE], notes: false })
      appendThreadEvent(id, { type: 'process', state: 'stopped' })
    },
    'stopped after a routing card was routed': (id) => {
      appendThreadEvent(id, { type: 'routing_proposed', routingId: 'r1', pieces: [PIECE], notes: false })
      appendThreadEvent(id, { type: 'routing_done', routingId: 'r1', routed: [] })
      appendThreadEvent(id, { type: 'process', state: 'stopped' })
    },
    'cut off mid-turn': (id) => {
      appendThreadEvent(id, { type: 'process', state: 'running' })
      appendThreadEvent(id, { type: 'turn_started' })
    },
    'stopped, then words with no turn': (id) => {
      appendThreadEvent(id, { type: 'process', state: 'stopped' })
      appendThreadEvent(id, { type: 'error', message: 'late' })
    },
  }

  for (const kind of ['project', 'chat'] as const) {
    it(`closes the same ${kind} logs a full fold would`, () => {
      const featureId = seedFeature(ctx, projectId, { slug: `f-${kind}` }).id
      const expected: string[] = []
      const ids: string[] = []
      for (const [name, shape] of Object.entries(shapes)) {
        // Only an orchestrator chat logs routing cards: `propose_routing` is a project tool, and
        // routing writes its follow-up card to the chat that held the first.
        if (kind !== 'project' && name.includes('routing')) continue
        const row = createSessionRow(ctx, kind === 'project' ? { projectId, kind, worktreePath: '/wt' } : { featureId, kind, worktreePath: '/wt' })
        shape(row.id)
        const events = readThreadEvents(row.id)
        // Every shape's events are valid: none is skipped on the read.
        expect(events.length).toBe(readFileSync(threadLogPath(row.id), 'utf8').trim().split('\n').length)
        if (foldThread(events).state !== 'idle' || stoppedByShutdown(events)) expected.push(row.id)
        ids.push(row.id)
      }
      const cutOff: Parameters<typeof reconcileStaleSessions>[1] = []
      reconcileStaleSessions(ctx, cutOff)
      expect(cutOff.map((r) => r.id).sort()).toEqual(expected.sort())
      // The next boot reads the logs as this one left them, again as a full fold would.
      const next = ids.filter((id) => {
        const events = readThreadEvents(id)
        return foldThread(events).state !== 'idle' || stoppedByShutdown(events)
      })
      const again: Parameters<typeof reconcileStaleSessions>[1] = []
      reconcileStaleSessions(ctx, again)
      expect(again.map((r) => r.id).sort()).toEqual(next.sort())
    })
  }
})

describe('counting a growing transcript', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'rc-usage-'))
    forgetCountedTranscripts()
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const line = (id: string | null, input: number, output: number): string =>
    `${JSON.stringify({
      type: 'assistant',
      timestamp: new Date(1_800_000_000_000 + input).toISOString(),
      message: { ...(id ? { id } : {}), usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 3 } },
    })}\n`

  it('counts each part as the whole file counts it, a message split across parts and a torn last line included', () => {
    const path = join(dir, 'conv.jsonl')
    let text = line('m1', 10, 1) + line(null, 5, 5) + '{"type":"user","message":{"content":"hi"}}\n'
    writeFileSync(path, text)
    const whole = () => sumSessionUsage(text, 'claude-code')
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())

    // The same response streamed again with its final figures: it counts once, the last line's.
    text += line('m1', 10, 40) + line('m2', 20, 2)
    writeFileSync(path, text)
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())

    // A line still being written: counted only if it already parses, as the whole read counts it.
    const torn = line('m3', 30, 3)
    text += torn.slice(0, 25)
    writeFileSync(path, text)
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())
    text += torn.slice(25)
    writeFileSync(path, text)
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())

    // A file the CLI rewrote shorter is counted again from its start.
    text = line('m9', 1, 1)
    writeFileSync(path, text)
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())

    // A file replaced by another of the same size (a new inode) is counted again too.
    text = line('m8', 2, 2)
    writeFileSync(`${path}.new`, text)
    renameSync(`${path}.new`, path)
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(whole())
  })

  it('adds the subagent transcripts beside it, and reads none for a missing file', () => {
    const path = join(dir, 'conv.jsonl')
    writeFileSync(path, line('m1', 10, 1))
    const subs = join(dir, 'conv', 'subagents')
    mkdirSync(subs, { recursive: true })
    writeFileSync(join(subs, 'agent-a.jsonl'), line('s1', 7, 7))
    expect(readTranscriptUsage(path, 'claude-code')).toEqual(sumSessionUsage(line('m1', 10, 1) + line('s1', 7, 7), 'claude-code'))
    expect(readTranscriptUsage(join(dir, 'gone.jsonl'), 'claude-code')).toBeNull()
  })
})
