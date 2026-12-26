import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import * as acp from '@agentclientprotocol/sdk/unstable'
import { foldThread, runningSubagents, threadActivity, type ThreadEvent, type ThreadItem } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { features, sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { GateError } from '../src/errors'
import { createSessionRow, getSessionRow, markSessionEnded, markSessionLive } from '../src/launcher/sessions'
import { featureDocKey, recordSent, sentSha } from '../src/mcp/sent-memory'
import { appendThreadEvent } from '../src/threads/log'
import { subscribeLive } from '../src/services/bus'
import { createAgentHost, type AgentHostDeps, type TurnEnding } from '../src/threads/host'
import { readThreadEvents, type AgentHost } from '../src/threads/types'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp, type FakeScript, type FakeTurn } from './support/fake-acp-agent'

/**
 * The agent host (chat-as-web-components ticket 1) against an in-process fake
 * ACP agent: starting a thread, turning a turn into the log, steering,
 * queueing, cancel, crash, idle stop, and asks.
 */

let ctx: AppCtx
let featureId: string
let fake: FakeAcp
let host: AgentHost

const IDLE_MS = 60_000

beforeEach(async () => {
  ctx = await makeTestCtx()
  // Chats start on the model the fake agent runs on: one it does not list is what the chat says it runs on (fable-5-2-in-the-model-picker).
  ctx.config.model = 'claude-opus-5-5'
  featureId = seedFeature(ctx, seedProject(ctx).id).id
})

afterEach(async () => {
  await host?.stopAll('shutdown')
  vi.useRealTimers()
})

function setup(script: FakeScript = {}, deps: Partial<AgentHostDeps> = {}): void {
  fake = createFakeAcp(script)
  host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, ...deps })
}

function thread(opts: { ccSessionId?: string; purpose?: 'self-plan' } = {}): string {
  const row = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', ...(opts.purpose ? { purpose: opts.purpose } : {}) })
  if (opts.ccSessionId) {
    markSessionLive(ctx, row.id, { ccSessionId: opts.ccSessionId })
  }
  return row.id
}

/** Wait until the thread's log satisfies `done`. */
async function logUntil(id: string, done: (events: ThreadEvent[]) => boolean, ms = 3000): Promise<ThreadEvent[]> {
  const deadline = Date.now() + ms
  for (;;) {
    const events = readThreadEvents(id)
    if (done(events)) return events
    if (Date.now() > deadline) throw new Error(`log never got there: ${events.map((e) => e.type).join(', ')}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

const turnsEnded = (n: number) => (events: ThreadEvent[]) => events.filter((e) => e.type === 'turn_ended').length >= n
const has = (type: ThreadEvent['type']) => (events: ThreadEvent[]) => events.some((e) => e.type === type)
const methods = () => fake.processes.flatMap((p) => p.received.map((r) => r.method))
const prompts = () => fake.processes.flatMap((p) => p.received.filter((r) => r.method === 'session/prompt').map((r) => r.params as { prompt: { text?: string }[] }))

describe('starting a thread', () => {
  it('starts with session/new, records the agent session id and the model, and applies the launch posture', async () => {
    setup()
    const id = thread()
    const { promptId } = await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.map((e) => e.type)).toEqual(['prompt', 'process', 'process', 'model', 'turn_started', 'agent_text', 'turn_ended'])
    expect(events[0]).toMatchObject({ type: 'prompt', id: promptId, text: 'Hello', source: 'human' })
    expect(events[3]).toMatchObject({ model: 'claude-opus-5-5', label: 'Opus 5.5' })
    expect(methods()).toEqual(['initialize', 'session/new', 'session/set_mode', 'session/prompt'])
    expect(fake.last().received[0].params).toMatchObject({ clientCapabilities: { terminal: false, elicitation: { form: {}, url: {} } } })
    const row = getSessionRow(ctx, id)!
    expect(row.ccSessionId).toBe('acp-session-1')
    expect(row.status).toBe('live')
    expect(row.awaitingInput).toBe(true)
    expect(host.isRunning(id)).toBe(true)
  })

  it('loads the conversation when the row has one, without logging its replayed history', async () => {
    setup({ replay: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'from before' } }, { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'review', description: 'Review' }] }] })
    const id = thread({ ccSessionId: 'cc-old' })
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(fake.last().received[1]).toMatchObject({ method: 'session/load', params: { sessionId: 'cc-old', cwd: '/wt', mcpServers: [] } })
    expect(events.some((e) => e.type === 'agent_text' && e.text === 'from before')).toBe(false)
    expect(foldThread(events).commands).toEqual([{ name: 'review', description: 'Review' }])
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('cc-old')
  })

  it('logs a start that fails as a stopped process with the reason', async () => {
    setup({ failSession: 'not logged in' })
    const id = thread()
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    const view = foldThread(events)
    expect(view.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('not logged in') })
    expect(host.isRunning(id)).toBe(false)
  })
})

describe('reopening a conversation after a restart', () => {
  const stoppedWithError = (e: ThreadEvent[]) => e.some((x) => x.type === 'process' && x.state === 'stopped')

  it('reloads the conversation it started, in the directory it started it in', async () => {
    setup()
    const id = thread()
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await host.stopAll('shutdown')

    // A new server run: a new host, with the row as the last run left it.
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS })
    await host.prompt(id, { text: 'Still there?' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(2))
    expect(fake.processes[0].received[1]).toMatchObject({ method: 'session/new', params: { cwd: '/wt' } })
    expect(fake.last().received.map((r) => r.method)).toEqual(['initialize', 'session/load', 'session/set_mode', 'session/prompt'])
    expect(fake.last().received[1].params).toMatchObject({ sessionId: 'acp-session-1', cwd: '/wt' })
    expect(foldThread(events).items.some((i) => i.kind === 'notice')).toBe(false)
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('acp-session-1')
  })

  it('does not start a new conversation when the load fails for another reason', async () => {
    setup({ loadError: 'Claude native binary not found for win32-x64' })
    const id = thread({ ccSessionId: 'cc-old' })
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    const events = await logUntil(id, stoppedWithError)
    expect(methods()).toEqual(['initialize', 'session/load'])
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('native binary not found') })
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('cc-old')
  })

  it('does not start a new conversation over one the adapter calls gone that is still on disk', async () => {
    const onDisk = vi.fn(() => true)
    setup({ gone: true }, { conversationOnDisk: onDisk })
    const id = thread({ ccSessionId: 'cc-on-disk' })
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    const events = await logUntil(id, stoppedWithError)
    expect(onDisk).toHaveBeenCalledWith('claude-code', 'cc-on-disk')
    expect(methods()).toEqual(['initialize', 'session/load'])
    const view = foldThread(events)
    expect(view.items.some((i) => i.kind === 'notice')).toBe(false)
    expect(view.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('would not reopen') })
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('cc-on-disk')
  })

  it('refuses a new conversation that comes back under the gone one’s id', async () => {
    setup({ gone: true, sessionId: 'cc-gone' }, { conversationOnDisk: () => false })
    const id = thread({ ccSessionId: 'cc-gone' })
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    await logUntil(id, stoppedWithError)
    expect(methods()).toEqual(['initialize', 'session/load', 'session/new'])
    expect(prompts()).toHaveLength(0)
  })
})

describe('a turn', () => {
  it('becomes the work, the answer and the changes the thread renders', async () => {
    setup({
      turn: async (t) => {
        await t.think('Let me look.')
        await t.update({ sessionUpdate: 'tool_call', toolCallId: 'r1', title: 'Read src/a.ts', kind: 'read', status: 'in_progress' })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'r1', status: 'completed' })
        await t.update({ sessionUpdate: 'plan', entries: [{ content: 'Fix it', priority: 'high', status: 'in_progress' }] })
        await t.update({
          sessionUpdate: 'tool_call',
          toolCallId: 'e1',
          title: 'Edit src/a.ts',
          kind: 'edit',
          status: 'pending',
          content: [{ type: 'diff', path: '/wt/src/a.ts', oldText: 'const a = 1\n', newText: 'const a = 2\n' }],
        })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'e1', status: 'completed' })
        await t.update({ sessionUpdate: 'usage_update', used: 12000, size: 200000, cost: { amount: 0.5, currency: 'USD' } })
        await t.say('All ')
        await t.say('done.')
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Fix a' }, { source: 'human' })
    const view = foldThread(await logUntil(id, turnsEnded(1)))
    // On Opus 5.5 a thought nothing marked is the agent's progress update: its words, before the work.
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'agent', 'work', 'agent', 'changes'])
    expect(view.items[1]).toMatchObject({ kind: 'agent', text: 'Let me look.' })
    const work = view.items[2] as Extract<ThreadItem, { kind: 'work' }>
    expect(work.steps.map((s) => s.kind)).toEqual(['tools'])
    expect(work.steps[0]).toMatchObject({ calls: [{ id: 'r1', status: 'completed' }, { id: 'e1', kind: 'edit', status: 'completed' }] })
    expect(view.items[3]).toMatchObject({ kind: 'agent', text: 'All done.', model: 'Opus 5.5' })
    expect(view.items[4]).toMatchObject({ kind: 'changes', files: [{ path: 'src/a.ts', added: 1, removed: 1 }] })
    expect(view.context).toEqual({ used: 12000, size: 200000, costUsd: 0.5 })
    expect(view.state).toBe('idle')
    expect(view.process).toBe('running')
  })

  it("shows a long Codex turn's live work: its reasoning, and its command's output as codex-acp streams it in _meta", async () => {
    setup({
      turn: async (t) => {
        await t.update({ sessionUpdate: 'agent_thought_chunk', messageId: 'rs_1', content: { type: 'text', text: '**Running the suite**' } })
        await t.update({ sessionUpdate: 'agent_thought_chunk', messageId: 'rs_1', content: { type: 'text', text: '\n\nIt takes a while.' } })
        await t.update({
          sessionUpdate: 'tool_call',
          toolCallId: 'call_1',
          title: 'bun run test',
          kind: 'execute',
          status: 'in_progress',
          content: [{ type: 'terminal', terminalId: 'call_1' }],
          _meta: { terminal_info: { cwd: '/wt', terminal_id: 'call_1' } },
        })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', _meta: { terminal_output_delta: { data: ' ✓ a.test.ts\n', terminal_id: 'call_1' } } })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', _meta: { terminal_output_delta: { data: ' ✓ b.test.ts\n', terminal_id: 'call_1' } } })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', _meta: { terminal_exit: { exit_code: 0, signal: null, terminal_id: 'call_1' } } })
        await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'completed' })
        await t.say('Green.')
      },
    })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.6-sol', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Run the tests' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.filter((e) => e.type === 'tool').map((e) => (e.type === 'tool' ? e.outputAppend ?? '' : '')).join('')).toBe(' ✓ a.test.ts\n ✓ b.test.ts\n')
    const work = foldThread(events).items[1] as Extract<ThreadItem, { kind: 'work' }>
    expect(work.steps).toMatchObject([
      { kind: 'thought', text: '**Running the suite**\n\nIt takes a while.' },
      { kind: 'tools', calls: [{ id: 'call_1', title: 'bun run test', status: 'completed', output: ' ✓ a.test.ts\n ✓ b.test.ts\n' }] },
    ])
  })

  it('steers a human prompt into the running turn', async () => {
    setup({
      turn: async (t) => {
        const steer = await t.nextSteer()
        await t.say(`Heard: ${steer[0].type === 'text' ? steer[0].text : ''}`)
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.prompt(id, { text: 'also this' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.find((e) => e.type === 'prompt' && e.text === 'also this')).toMatchObject({ steered: true })
    expect(methods().filter((m) => m === 'session/prompt')).toHaveLength(1)
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'agent', text: 'Heard: also this' })
  })

  it('queues a human prompt as the next turn when the agent does not steer', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setup({ steering: false, turn: async (t) => void (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? await gate : undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.prompt(id, { text: 'next' }, { source: 'human' })
    expect(methods()).not.toContain('_session/steering')
    release()
    await logUntil(id, turnsEnded(2))
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Start', 'next'])
  })

  it('holds a runcastle prompt until the running turn ends, and never steers it', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setup({ turn: async (t) => void (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? await gate : undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    const { promptId } = await host.prompt(id, { text: 'Round ended' }, { source: 'runcastle' })
    // Not in the log mid-turn: it is runcastle's next message, not a line inside this turn.
    expect(readThreadEvents(id).some((e) => e.type === 'prompt' && e.id === promptId)).toBe(false)
    release()
    const events = await logUntil(id, turnsEnded(2))
    const firstEnd = events.findIndex((e) => e.type === 'turn_ended')
    const queued = events.findIndex((e) => e.type === 'prompt' && e.id === promptId)
    expect(queued).toBeGreaterThan(firstEnd)
    expect(events[queued]).toMatchObject({ source: 'runcastle' })
    expect(methods()).not.toContain('_session/steering')
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Start', 'Round ended'])
  })

  it('steers a runcastle prompt sent with steer into the running turn, keeping its source (epic-messages-reach-a-busy-agent-at-once decision 1)', async () => {
    setup({
      turn: async (t) => {
        const steer = await t.nextSteer()
        await t.say(`Heard: ${steer[0].type === 'text' ? steer[0].text : ''}`)
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.prompt(id, { text: 'From the epic' }, { source: 'runcastle', steer: true, display: { orchestrator: [{ text: 'From the epic' }] } })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.find((e) => e.type === 'prompt' && e.text === 'From the epic')).toMatchObject({ source: 'runcastle', steered: true })
    expect(methods().filter((m) => m === 'session/prompt')).toHaveLength(1)
    expect(foldThread(events).items.find((i) => i.kind === 'user' && i.text === 'From the epic')).toMatchObject({ from: 'runcastle', steered: true })
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'agent', text: 'Heard: From the epic' })
  })

  it('queues a runcastle prompt sent with steer as the next turn when the agent does not steer', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setup({ steering: false, turn: async (t) => void (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? await gate : undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    const { promptId } = await host.prompt(id, { text: 'From the epic' }, { source: 'runcastle', steer: true })
    expect(methods()).not.toContain('_session/steering')
    // Queued as runcastle's own are: not in the log until it is sent.
    expect(readThreadEvents(id).some((e) => e.type === 'prompt' && e.id === promptId)).toBe(false)
    release()
    await logUntil(id, turnsEnded(2))
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Start', 'From the epic'])
  })

  it('a held prompt alone is logged and starts nothing', async () => {
    setup()
    const id = thread()
    const { promptId } = await host.prompt(id, { text: 'Opening' }, { source: 'runcastle', hold: true })
    expect(readThreadEvents(id)).toMatchObject([{ type: 'prompt', id: promptId, text: 'Opening', source: 'runcastle' }])
    expect(fake.processes).toHaveLength(0)
    expect(host.isRunning(id)).toBe(false)
  })

  it('sends a held prompt and the next one as one prompt in one turn; the thread shows both, then one answer', async () => {
    setup()
    const id = thread()
    await host.prompt(id, { text: 'Opening' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'Hello', images: [{ name: 'a.png', mimeType: 'image/png', data: 'AAAA' }] }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(prompts()).toHaveLength(1)
    expect(prompts()[0].prompt).toEqual([
      { type: 'text', text: 'Opening\n\nHello' },
      { type: 'image', data: 'AAAA', mimeType: 'image/png' },
    ])
    expect(events.filter((e) => e.type === 'turn_started')).toHaveLength(1)
    expect(events.filter((e) => e.type === 'prompt')).toMatchObject([
      { text: 'Opening', source: 'runcastle' },
      { text: 'Hello', source: 'human' },
    ])
    const view = foldThread(events)
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'user', 'agent'])
    expect(view.items[0]).toMatchObject({ text: 'Opening', from: 'runcastle' })
    expect(view.items[1]).toMatchObject({ text: 'Hello' })
    expect(view.items[1]).not.toHaveProperty('from')
    expect(view.items.some((i) => i.kind === 'user' && i.starting)).toBe(false)
  })

  it("a held prompt still gets a resumed chat's opening header after the words", async () => {
    fake = createFakeAcp()
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, lifecycle: { opening: () => 'STATE' } })
    const id = thread()
    await host.prompt(id, { text: 'Opening' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Opening\n\nHello\n\nSTATE'])
  })

  it('cancels the running turn', async () => {
    setup({
      turn: async (t) => {
        await t.cancelled
        return 'cancelled'
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.cancel(id)
    const events = await logUntil(id, turnsEnded(1))
    expect(events.at(-1)).toMatchObject({ type: 'turn_ended', reason: 'cancelled' })
    expect(methods()).toContain('session/cancel')
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'stopped' })
  })

  it('logs a crashed agent as a stopped process with one short line, never its stderr, and starts afresh on the next prompt', async () => {
    setup({ turn: (t) => t.cancelled.then(() => undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    fake.last().crash('[session/query] sessionId=s1 resume=s1 apiType=native\nError: the model stream died\n    at stream (cli.js:1:2)')
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(events.at(-1)).toMatchObject({
      type: 'process',
      state: 'stopped',
      error: 'The agent stopped unexpectedly. Your next message restarts it.',
    })
    const view = foldThread(events)
    expect(view.state).toBe('idle')
    expect(view.items.some((i) => i.kind === 'error')).toBe(true)
    expect(getSessionRow(ctx, id)!.status).toBe('ended')
    expect(host.isRunning(id)).toBe(false)

    fake.script.turn = undefined
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(fake.processes).toHaveLength(2)
    expect(fake.last().received[1].method).toBe('session/load')
  })

  /**
   * the-orchestrator-is-never-locked-out decision 1: the SessionEnd hook no
   * longer ends a row, so the host must, for an orchestrator too, whenever the
   * process goes by itself: no chat may read alive with nothing running.
   */
  it('ends an orchestrator row whose process exits by itself, with no hook to say so', async () => {
    setup()
    const id = createSessionRow(ctx, { projectId: seedProject(ctx).id, kind: 'project', worktreePath: '/wt' }).id
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(getSessionRow(ctx, id)!.status).toBe('live')

    fake.last().crash('')
    await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(getSessionRow(ctx, id)!.status).toBe('ended')
    expect(host.isRunning(id)).toBe(false)
  })

  /**
   * the-orchestrator-is-never-locked-out: a stop marked its row ended after its
   * slow steps, so a prompt that started the conversation again meanwhile was
   * ended under its running process. The late stop leaves the newer one live.
   */
  it('never lets a stop that finishes late end the process that replaced it', async () => {
    const stops: string[] = []
    setup({ turn: (t) => t.cancelled.then(() => undefined) }, { lifecycle: { stopped: (_row, reason) => void stops.push(reason) } })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    // Hold the stop in its slowest step, after its process is gone.
    let release!: () => void
    const held = new Promise<[]>((r) => (release = () => r([])))
    const slow = host as unknown as { turnFiles: () => Promise<unknown> }
    vi.spyOn(slow, 'turnFiles').mockReturnValueOnce(held)
    const stopping = host.stop(id, 'archived')

    fake.script.turn = undefined
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    await logUntil(id, (e) => e.filter((x) => x.type === 'process' && x.state === 'running').length >= 2)
    expect(getSessionRow(ctx, id)!.status).toBe('live')

    release()
    await stopping
    expect(host.isRunning(id)).toBe(true)
    expect(getSessionRow(ctx, id)!.status).toBe('live')
    // Nor does it say the session stopped, or run the stop's cleanup on the live one.
    expect(stops).toEqual([])
    expect(readThreadEvents(id).filter((x) => x.type === 'process').at(-1)).toMatchObject({ state: 'running' })
  })

  it('never lets a stalled-turn kill that finishes late end the process that replaced it', async () => {
    const stops: string[] = []
    const errors: string[] = []
    setup(
      // Deaf to the cancel: only the kill ends this turn.
      { turn: () => new Promise(() => {}) },
      {
        stallBounds: () => ({ silenceMs: 20, commandMs: 60_000, killGraceMs: 20 }),
        lifecycle: {
          stopped: (_row, reason) => void stops.push(reason),
          turnEnded: (_row, _source, end) => void (end.reason === 'error' && errors.push(end.error ?? '')),
        },
      },
    )
    const id = thread()
    // Hold the kill in its slowest step, after its process is gone.
    let release!: () => void
    const held = new Promise<[]>((r) => (release = () => r([])))
    const slow = host as unknown as { turnFiles: () => Promise<unknown> }
    vi.spyOn(slow, 'turnFiles').mockReturnValueOnce(held)
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice' && x.text.includes('stopped its process')))

    fake.script.turn = undefined
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    await logUntil(id, (e) => e.filter((x) => x.type === 'process' && x.state === 'running').length >= 2)

    release()
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_ended' && x.reason === 'error'))
    await new Promise((r) => setTimeout(r, 20))
    expect(host.isRunning(id)).toBe(true)
    expect(getSessionRow(ctx, id)!.status).toBe('live')
    expect(stops).toEqual([])
    expect(errors).toEqual([])
  })

  it('shows a crash whose stderr is only the adapter’s debug log as one short line, and keeps the log in the session dir', async () => {
    setup({ turn: (t) => t.cancelled.then(() => undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    const debug = [
      '[session/create] sessionId=18edac9e phase=validate-cwd durationMs=0 totalMs=0',
      '[session/models] sessionId=18edac9e phase=read-transcript durationMs=1 totalMs=1 messages=12 model=claude-opus-5-5',
      '[authStatus] session account carries no identity signal; keeping probe',
      '[session/create] sessionId=18edac9e phase=prepare-query durationMs=9 totalMs=11',
    ].join('\n')
    fake.last().crash(debug)
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(events.at(-1)).toMatchObject({ type: 'process', state: 'stopped', error: 'The agent stopped unexpectedly. Your next message restarts it.' })
    expect(JSON.stringify(events)).not.toContain('phase=')
    expect(readFileSync(join(sessionDir(id), 'agent-stderr.log'), 'utf8')).toContain('phase=prepare-query durationMs=9')
  })

  it('never shows an adapter warning or the JSON it dumps after it as the reason a crash happened', async () => {
    setup({ turn: (t) => t.cancelled.then(() => undefined) })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    const stderr = [
      'Unexpected case in toAcpNotifications: system',
      '{"type":"system","subtype":"status","session_id":"0b6c2a54-1f0e-4c1d-9a7e-3f1d2c4b5a69"}',
      '{',
      '  "type": "result",',
      '  "uuid": "7e1f0c3a9b2d4e5f"',
      '}',
      '[warn] the adapter saw an unknown update kind',
      'Session 0b6c2a54-1f0e-4c1d-9a7e-3f1d2c4b5a69 exited',
    ].join('\n')
    fake.last().crash(stderr)
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(events.at(-1)).toMatchObject({ type: 'process', state: 'stopped', error: 'The agent stopped unexpectedly. Your next message restarts it.' })
  })

  it('shows a failed start’s adapter error only where it reads as a sentence', async () => {
    setup({ failSession: 'Unexpected case: {"code":-32603,"sessionId":"18edac9e4b2f"}' })
    const id = thread()
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(events.at(-1)).toMatchObject({ type: 'process', state: 'stopped', error: 'The agent could not start. Your next message tries again.' })
  })

  it('a start that fails keeps what was queued for the next message, in order, and says git’s reason', async () => {
    let fails = true
    setup({}, {
      launch: async (...args) => {
        if (fails) throw new Error("fatal: cannot lock ref 'refs/heads/epic/data-export'")
        return FAKE_LAUNCH(...args)
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'This chat is now the epic "Data Export".' }, { source: 'runcastle' })
    await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(events.at(-1)).toMatchObject({ error: "The agent could not start: cannot lock ref 'refs/heads/epic/data-export'." })

    fails = false
    await host.prompt(id, { text: 'Try again' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    const said = prompts().map((p) => p.prompt[0]?.text).join('\n\n')
    const at = ['This chat is now the epic', 'Add CSV export', 'Try again'].map((text) => said.indexOf(text))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((x, y) => x - y))
  })
})

/**
 * the-agent-is-ready-when-you-send: a stopped thread's agent starts as the
 * human types. Until a message is sent nothing of it shows, and the message
 * takes that same process over.
 */
describe('started as the human types', () => {
  /** A thread that has a conversation and whose agent has stopped. */
  function stopped(): string {
    const id = thread({ ccSessionId: 'cc-old' })
    markSessionEnded(ctx, id)
    return id
  }
  /** Until the early process has its conversation open and its mode set. */
  const opened = (n = 1) => vi.waitFor(() => expect(methods().filter((m) => m === 'session/set_mode')).toHaveLength(n))
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined)

  it('opens the conversation, sends it nothing and leaves no mark', async () => {
    setup()
    const id = stopped()
    const before = getSessionRow(ctx, id)
    expect(host.ready(id)).toBe(true)
    await opened()
    expect(methods()).toEqual(['initialize', 'session/load', 'session/set_mode'])
    expect(readThreadEvents(id)).toEqual([])
    // Its model follows Settings, as the picker beside the box shows it.
    expect(getSessionRow(ctx, id)).toEqual({ ...before, model: 'claude-opus-5-5' })
    expect(host.isRunning(id)).toBe(false)
    expect(host.runningIds()).toEqual([])
    expect(host.startedEarly(id)).toBe(true)
  })

  it('hands that process to the message, with the log a start always writes', async () => {
    setup()
    const cold = stopped()
    await host.prompt(cold, { text: 'Hello' }, { source: 'human' })
    const usual = (await logUntil(cold, turnsEnded(1))).map((e) => e.type)

    const id = stopped()
    host.ready(id)
    await opened(2)
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.map((e) => e.type)).toEqual(usual)
    expect(fake.processes).toHaveLength(2)
    expect(prompts()).toHaveLength(2)
    expect(host.isRunning(id)).toBe(true)
    expect(host.startedEarly(id)).toBe(false)
    expect(getSessionRow(ctx, id)!.status).toBe('live')
  })

  it('takes a message sent while it is still opening', async () => {
    setup()
    const id = stopped()
    host.ready(id)
    await host.prompt(id, { text: 'Quick' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(fake.processes).toHaveLength(1)
    expect(prompts()).toHaveLength(1)
  })

  it('starts one process however much is typed, and none beside a running one', async () => {
    setup()
    const id = stopped()
    host.ready(id)
    host.ready(id)
    await opened()
    host.ready(id)
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(host.ready(id)).toBe(true)
    expect(fake.processes).toHaveLength(1)
  })

  it('stops the idle time after the last key, saying nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup()
    const id = stopped()
    host.ready(id)
    await opened()
    vi.advanceTimersByTime(IDLE_MS - 5000)
    host.ready(id)
    vi.advanceTimersByTime(IDLE_MS - 5000)
    expect(fake.last().killed).toBe(false)
    vi.advanceTimersByTime(6000)
    await vi.waitFor(() => expect(fake.last().killed).toBe(true))
    await vi.waitFor(() => expect(host.startedEarly(id)).toBe(false))
    expect(prompts()).toHaveLength(0)
    expect(readThreadEvents(id)).toEqual([])
    // Typing again starts it again.
    expect(host.ready(id)).toBe(true)
    await opened(2)
  })

  it('stops the idle time after its turn once a message took it over, not after the typing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup()
    const id = stopped()
    host.ready(id)
    await opened()
    vi.advanceTimersByTime(IDLE_MS - 5000)
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(10_000)
    expect(host.isRunning(id)).toBe(true)
    expect(fake.last().killed).toBe(false)
  })

  it('runs the message on a model and effort picked after the typing', async () => {
    setup({ options: 'claude', models: [{ id: 'claude-sonnet-5', label: 'Sonnet 5' }] })
    const id = stopped()
    host.ready(id)
    await opened()
    await host.setConfig(id, { model: 'claude-sonnet-5', effort: 'low' })
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(fake.processes).toHaveLength(1)
    expect(foldThread(events).model).toMatchObject({ id: 'claude-sonnet-5', effort: 'low' })
  })

  it('is replaced for a model it cannot switch to', async () => {
    setup()
    const id = stopped()
    host.ready(id)
    await opened()
    await host.prompt(id, { text: 'Hi' }, { source: 'human', model: 'claude-elsewhere-1' })
    await logUntil(id, turnsEnded(1))
    expect(fake.processes).toHaveLength(2)
    expect(fake.processes[0].killed).toBe(true)
    expect(fake.processes[0].received.some((r) => r.method === 'session/prompt')).toBe(false)
  })

  it('does not start where a message would not find the same conversation', async () => {
    setup()
    expect(host.ready(thread())).toBe(false)
    expect(host.ready('no-such-thread')).toBe(false)
    expect(fake.processes).toHaveLength(0)
  })

  it('is dropped when an earlier message is edited, and the fork opens instead', async () => {
    setup({ turn: (t) => t.say('Done.', `m-${t.prompt.length}`) })
    const id = thread()
    await host.prompt(id, { text: 'One' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    const { promptId } = await host.prompt(id, { text: 'Two' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    await host.stop(id, 'idle')
    host.ready(id)
    await opened(2)
    await host.fork(id, promptId, { into: 'same' })
    await host.prompt(id, { text: 'Two, again' }, { source: 'human' })
    await logUntil(id, turnsEnded(3))
    expect(fake.processes).toHaveLength(3)
    expect(fake.processes[1].killed).toBe(true)
    expect(fake.processes[1].received.some((r) => r.method === 'session/prompt')).toBe(false)
    expect(fake.last().received.map((r) => r.method)).toContain('session/fork')
  })

  it('fails quietly, does not try again as they type, and the message says what is wrong', async () => {
    const logged = quiet()
    setup({ loadError: 'not logged in' })
    const id = stopped()
    host.ready(id)
    await vi.waitFor(() => expect(host.startedEarly(id)).toBe(false))
    expect(logged).toHaveBeenCalled()
    expect(readThreadEvents(id)).toEqual([])
    expect(host.ready(id)).toBe(false)
    expect(fake.processes).toHaveLength(1)

    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('not logged in') })
    logged.mockRestore()
  })

  it('leaves a conversation that is gone for the message to start over', async () => {
    const logged = quiet()
    setup({ gone: true }, { conversationOnDisk: () => false })
    const id = stopped()
    host.ready(id)
    await vi.waitFor(() => expect(host.startedEarly(id)).toBe(false))
    expect(methods()).toEqual(['initialize', 'session/load'])
    expect(readThreadEvents(id)).toEqual([])
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('cc-old')
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(foldThread(events).items.some((i) => i.kind === 'notice')).toBe(true)
    logged.mockRestore()
  })

  it('says nothing when it dies before a message, which starts another', async () => {
    setup()
    const id = stopped()
    host.ready(id)
    await opened()
    fake.last().crash('out of memory')
    await vi.waitFor(() => expect(host.startedEarly(id)).toBe(false))
    expect(readThreadEvents(id)).toEqual([])
    expect(host.ready(id)).toBe(false)
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(fake.processes).toHaveLength(2)
    expect(foldThread(events).items.some((i) => i.kind === 'error')).toBe(false)
  })

  describe('when it fails just as the message is sent', () => {
    beforeEach(() => void quiet())
    const words = () => prompts().map((p) => p.prompt[0]?.text).join('\n\n')
    const times = (text: string) => words().split(text).length - 1
    const stoppedLog = (n: number) => (e: ThreadEvent[]) => e.filter((x) => x.type === 'process' && x.state === 'stopped').length >= n

    it('gives the message a start of its own, and says nothing of the first', async () => {
      let launches = 0
      setup({}, {
        launch: async (...args) => {
          if (++launches === 1) throw new Error('the folder was busy')
          return FAKE_LAUNCH(...args)
        },
      })
      const id = stopped()
      await host.prompt(id, { text: 'News from runcastle' }, { source: 'runcastle', hold: true })
      host.ready(id)
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      await host.prompt(id, { text: 'And a test' }, { source: 'human' })
      const events = await logUntil(id, turnsEnded(2))
      expect(launches).toBe(2)
      for (const text of ['News from runcastle', 'Add CSV export', 'And a test']) expect(times(text)).toBe(1)
      expect(events.filter((e) => e.type === 'process').map((e) => e.state)).toEqual(['starting', 'running'])
      expect(foldThread(events).items.some((i) => i.kind === 'error')).toBe(false)
      // The note it carried is said: nothing carries it again.
      await host.prompt(id, { text: 'Thanks' }, { source: 'human' })
      await logUntil(id, turnsEnded(3))
      expect(times('News from runcastle')).toBe(1)
    })

    it('does the same when its process dies', async () => {
      setup()
      const id = stopped()
      host.ready(id)
      await opened()
      fake.last().crash('out of memory')
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      const events = await logUntil(id, turnsEnded(1))
      expect(times('Add CSV export')).toBe(1)
      expect(fake.processes).toHaveLength(2)
      expect(events.filter((e) => e.type === 'process').map((e) => e.state)).toEqual(['starting', 'running'])
    })

    it('says so once when the second start fails too, and the next message carries what was sent, once', async () => {
      let fails = true
      setup({}, {
        launch: async (...args) => {
          if (fails) throw new Error('the folder was busy')
          return FAKE_LAUNCH(...args)
        },
      })
      const id = stopped()
      await host.prompt(id, { text: 'News from runcastle' }, { source: 'runcastle', hold: true })
      host.ready(id)
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      const events = await logUntil(id, stoppedLog(1))
      expect(foldThread(events).items.filter((i) => i.kind === 'error')).toHaveLength(1)

      fails = false
      // The same words sent again, as after any failed start.
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      await logUntil(id, turnsEnded(1))
      expect(times('Add CSV export')).toBe(1)
      expect(times('News from runcastle')).toBe(1)
      await host.prompt(id, { text: 'Thanks' }, { source: 'human' })
      await logUntil(id, turnsEnded(2))
      expect(times('Add CSV export')).toBe(1)
      expect(times('News from runcastle')).toBe(1)
    })

    it('starts a gone conversation over, as a message to a stopped agent does', async () => {
      setup({ gone: true })
      const id = stopped()
      host.ready(id)
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      const events = await logUntil(id, turnsEnded(1))
      expect(times('Add CSV export')).toBe(1)
      expect(events.filter((e) => e.type === 'notice')).toHaveLength(1)
      expect(foldThread(events).items.some((i) => i.kind === 'error')).toBe(false)
    })

    it('goes with a stop while its second start opens', async () => {
      let launches = 0
      let release = () => {}
      const held = new Promise<void>((r) => (release = r))
      setup({}, {
        launch: async (...args) => {
          if (++launches === 1) throw new Error('the folder was busy')
          await held
          return FAKE_LAUNCH(...args)
        },
      })
      const id = stopped()
      host.ready(id)
      await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
      await vi.waitFor(() => expect(launches).toBe(2))
      const stopping = host.stop(id, 'idle')
      release()
      await stopping
      // Room for a third start, if one were coming.
      await new Promise((r) => setTimeout(r, 30))
      expect(host.isRunning(id)).toBe(false)
      expect(launches).toBe(2)
      expect(prompts()).toHaveLength(0)
    })
  })

  it('a start of the message’s own whose process dies keeps the message for the next one', async () => {
    setup({ hangLoad: true })
    const id = stopped()
    await host.prompt(id, { text: 'Add CSV export' }, { source: 'human' })
    await vi.waitFor(() => expect(methods()).toContain('session/load'))
    fake.last().crash('out of memory')
    await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    fake.script.hangLoad = false
    await host.prompt(id, { text: 'Try again' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(prompts()).toHaveLength(1)
    expect(prompts()[0].prompt[0]?.text).toBe('Add CSV export\n\nTry again')
  })

  it('goes with stop and with the server, and a message right behind a stop is not stuck', async () => {
    setup()
    const a = stopped()
    host.ready(a)
    const gone = host.stop(a, 'idle')
    await host.prompt(a, { text: 'Hi' }, { source: 'human' })
    await gone
    await logUntil(a, turnsEnded(1))
    expect(prompts()).toHaveLength(1)

    const b = stopped()
    host.ready(b)
    await opened(2)
    const early = fake.last()
    await host.stopAll('shutdown')
    expect(early.killed).toBe(true)
    expect(host.startedEarly(b)).toBe(false)
    expect(readThreadEvents(b)).toEqual([])
  })

  it('logs what the agent said meanwhile once the message takes it over', async () => {
    setup({ replay: [{ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'review', description: 'Review' }] }] })
    const id = stopped()
    host.ready(id)
    await opened()
    expect(readThreadEvents(id)).toEqual([])
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    expect(foldThread(await logUntil(id, turnsEnded(1))).commands).toEqual([{ name: 'review', description: 'Review' }])
  })
})

describe('idle stop', () => {
  it('stops a process idle for the configured time, quietly', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup()
    const id = thread()
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS - 1000)
    expect(host.isRunning(id)).toBe(true)
    vi.advanceTimersByTime(2000)
    const events = await logUntil(id, (e) => e.at(-1)?.type === 'process')
    expect(events.at(-1)).toEqual(expect.objectContaining({ type: 'process', state: 'stopped' }))
    expect(events.at(-1)).not.toHaveProperty('error')
    expect(fake.last().killed).toBe(true)
    expect(getSessionRow(ctx, id)!.status).toBe('ended')
  })

  it('never stops a process while an ask is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup({ turn: async (t) => void (await t.ask([{ header: 'Package', question: 'Which package?', options: ['zod', 'valibot'] }])) })
    const id = thread()
    await host.prompt(id, { text: 'Add a validator' }, { source: 'human' })
    await logUntil(id, has('ask'))
    vi.advanceTimersByTime(IDLE_MS * 3)
    expect(host.isRunning(id)).toBe(true)
    expect(fake.last().killed).toBe(false)
    // Nor is it compacted: an open ask is the human's to answer (lead-chats-stay-small decision 13).
    expect(prompts()).toHaveLength(1)
  })

  it('never stops a process while a subagent is listed as running (the-status-tells-the-truth decision 3)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const agent = { task_id: 'a1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Find the auth code' }
    setup({
      turn: (t) =>
        t.sdkMessage({
          type: 'system',
          subtype: 'background_tasks_changed',
          tasks: [agent],
          uuid: '00000000-0000-0000-0000-000000000000',
          session_id: 'acp-session-1',
        }),
    })
    const id = thread()
    await host.prompt(id, { text: 'Look it up in the background' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS * 3)
    expect(host.isRunning(id)).toBe(true)
    expect(fake.last().killed).toBe(false)
  })
})

/**
 * Lead chats stay small (decisions 6, 9, 13, 14): a feature lead above the
 * floor is compacted before its idle process stops and before a turn after a
 * long quiet; the compaction is a hidden runcastle prompt, says why in its
 * divider, and moves nothing the human waits on.
 */
describe('automatic compaction', () => {
  const BIG = 300_000
  const AFTER = 60_000
  const textOf = (p: { prompt: { text?: string }[] }) => p.prompt[0]?.text ?? ''
  const compactions = () => prompts().filter((p) => textOf(p).startsWith('/compact'))

  /** A turn that reports a big context, and compacts on the compaction command as the adapters do. */
  function compacting(extra: FakeScript = {}): FakeScript {
    return {
      ...extra,
      turn: async (t) => {
        const said = t.prompt.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (said.startsWith('/compact')) {
          await t.update({ sessionUpdate: 'compaction_update', compactionId: 'cmp1', status: 'completed' } as never)
          await t.update({ sessionUpdate: 'usage_update', used: AFTER, size: 1_000_000 })
          return
        }
        await t.update({ sessionUpdate: 'usage_update', used: used, size: 1_000_000 })
        await t.say(`Answered: ${said}`)
      },
    }
  }
  let used = BIG
  beforeEach(() => {
    used = BIG
  })

  const stopped = (e: ThreadEvent[]) => {
    const last = e.at(-1)
    return last?.type === 'process' && last.state === 'stopped'
  }

  it('compacts an idle lead above the floor before stopping it, with the keep-instructions, quietly', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup(compacting())
    const id = thread()
    await host.prompt(id, { text: 'Plan it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    const events = await logUntil(id, stopped)
    expect(compactions()).toHaveLength(1)
    const sent = textOf(compactions()[0])
    expect(sent).toMatch(/^\/compact Keep in the summary: what you are waiting on/)
    expect(sent).toContain('docs/features/')
    expect(sent).toContain('call the runcastle MCP tool get_feature_context before acting')
    expect(events.find((e) => e.type === 'prompt' && e.text === sent)).toMatchObject({ source: 'runcastle', hidden: true, compaction: 'idle' })
    expect(events.find((e) => e.type === 'compacted')).toMatchObject({ trigger: 'idle', before: BIG })
    expect(foldThread(events).items.find((i) => i.kind === 'compacted')).toMatchObject({ trigger: 'idle', before: BIG, after: AFTER })
    // The lead's reply still waits on the human; the compaction is no reply of its own.
    expect(threadActivity(events, false, Date.now())).toBe('replied')
    expect(fake.last().killed).toBe(true)
    expect(getSessionRow(ctx, id)!.status).toBe('ended')
  })

  /** An orchestrator chat of the feature's project (agents-are-woken-only-when-it-matters decision 26). */
  function orchestratorThread(): string {
    const projectId = ctx.db.select({ projectId: features.projectId }).from(features).where(eq(features.id, featureId)).get()!.projectId
    return createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' }).id
  }

  it('compacts an idle orchestrator chat above the floor before stopping it, telling it to re-read its record', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup(compacting())
    const id = orchestratorThread()
    await host.prompt(id, { text: 'Cut this up' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    const events = await logUntil(id, stopped)
    expect(compactions()).toHaveLength(1)
    const sent = textOf(compactions()[0])
    expect(sent).toMatch(/^\/compact Keep in the summary: which features you hold/)
    expect(sent).toContain('call the runcastle MCP tool get_project_context and read the briefs of the features you hold')
    expect(events.find((e) => e.type === 'compacted')).toMatchObject({ trigger: 'idle', before: BIG })
  })

  it('compacts an orchestrator chat before the turn a wake starts after a long quiet', async () => {
    setup(compacting(), { autoCompact: { resumeGapMs: 30 } })
    const id = orchestratorThread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 40))
    await host.prompt(id, { text: '[runcastle] phone-fixes handed back: ready' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(3))
    expect(prompts().map(textOf).map((t) => t.split(' ')[0])).toEqual(['First', '/compact', '[runcastle]'])
  })

  it('compacts plainly on Codex', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup(compacting())
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.6-sol', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Plan it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await logUntil(id, stopped)
    expect(compactions().map(textOf)).toEqual(['/compact'])
  })

  /**
   * tools-and-skills-say-less: a read tool sends "unchanged" stubs for docs a
   * session already holds. A compacted conversation no longer holds them, so any
   * compaction the agent reports forgets what was sent — with no SessionStart
   * hook (Codex), for the runtime's own mid-turn ceiling and runcastle's own.
   */
  it('forgets the docs a lead was sent on every compaction, with no hook to say so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup({
      turn: async (t) => {
        const said = t.prompt.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (said.startsWith('/compact') || said.startsWith('Long')) {
          // Each compaction under its own id, and reported completed twice, as claude-agent-acp does.
          const compactionId = `cmp-${said.slice(0, 4)}`
          await t.update({ sessionUpdate: 'compaction_update', compactionId, status: 'completed' } as never)
          await t.update({ sessionUpdate: 'compaction_update', compactionId, status: 'completed' } as never)
        }
        await t.update({ sessionUpdate: 'usage_update', used: said.startsWith('/compact') ? AFTER : BIG, size: 1_000_000 })
        if (!said.startsWith('/compact')) await t.say('Done')
      },
    })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.6-sol', runtime: 'codex' } }).id
    const key = featureDocKey(featureId, 'spec.md')

    recordSent(id, key, 'sha-1')
    await host.prompt(id, { text: 'Long build turn' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(sentSha(id, key)).toBeUndefined()

    recordSent(id, key, 'sha-2')
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await logUntil(id, stopped)
    expect(compactions()).toHaveLength(1)
    expect(sentSha(id, key)).toBeUndefined()
  })

  it('stops an idle lead without compacting below the floor, on a side thread, or once the feature has shipped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup(compacting())
    used = 100_000
    const small = thread()
    const side = createSessionRow(ctx, { featureId, kind: 'side', worktreePath: '/wt' }).id
    for (const id of [small, side]) {
      if (id === side) used = BIG
      await host.prompt(id, { text: 'Hi' }, { source: 'human' })
      await logUntil(id, turnsEnded(1))
    }
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await logUntil(small, stopped)
    await logUntil(side, stopped)

    ctx.db.update(features).set({ status: 'shipped' }).where(eq(features.id, featureId)).run()
    const shipped = thread()
    await host.prompt(shipped, { text: 'Hi' }, { source: 'human' })
    await logUntil(shipped, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await logUntil(shipped, stopped)
    expect(compactions()).toHaveLength(0)
  })

  it('compacts before a turn that follows a long quiet, after a restart too, and then sends the turn', async () => {
    setup(compacting(), { autoCompact: { resumeGapMs: 30 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await host.stopAll('shutdown')

    // A new server run: only the log says how long the lead has been quiet.
    await new Promise((r) => setTimeout(r, 40))
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, autoCompact: { resumeGapMs: 30 } })
    await host.prompt(id, { text: 'Back again' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(3))
    expect(prompts().map(textOf).map((s) => s.split(' ')[0])).toEqual(['First', '/compact', 'Back'])
    expect(events.find((e) => e.type === 'compacted')).toMatchObject({ trigger: 'resume', before: BIG })
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'agent', text: 'Answered: Back again' })

    // Right after, the quiet is short: no second compaction.
    await host.prompt(id, { text: 'And again' }, { source: 'human' })
    await logUntil(id, turnsEnded(4))
    expect(compactions()).toHaveLength(1)
  })

  it('counts the quiet from the last thing the lead did, not its last finished turn: a crashed turn is recent', async () => {
    setup(compacting(), { autoCompact: { resumeGapMs: 500 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await host.stopAll('shutdown')
    await new Promise((r) => setTimeout(r, 550))
    // A turn that died with the server: it started and said something, and never ended.
    appendThreadEvent(id, { type: 'turn_started' })
    appendThreadEvent(id, { type: 'process', state: 'stopped' })

    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, autoCompact: { resumeGapMs: 500 } })
    await host.prompt(id, { text: 'Back again' }, { source: 'human' })
    await logUntil(id, (e) => e.filter((x) => x.type === 'turn_ended').length >= 2)
    expect(compactions()).toHaveLength(0)
  })

  it('still compacts before resuming once the feature has shipped', async () => {
    setup(compacting(), { autoCompact: { resumeGapMs: 30 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    ctx.db.update(features).set({ status: 'shipped' }).where(eq(features.id, featureId)).run()
    await new Promise((r) => setTimeout(r, 40))
    await host.prompt(id, { text: 'Merged?' }, { source: 'human' })
    await logUntil(id, turnsEnded(3))
    expect(compactions()).toHaveLength(1)
  })

  it('never compacts before resuming when the trigger is off or the context is small', async () => {
    setup(compacting(), { autoCompact: { resumeGapMs: 0 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 20))
    await host.prompt(id, { text: 'Second' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    expect(compactions()).toHaveLength(0)
  })

  it('queues a human message sent during a compaction behind it, never steering it in', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const base = compacting()
    setup({
      turn: async (t) => {
        if (textOf({ prompt: t.prompt as { text?: string }[] }).startsWith('/compact')) await gate
        await base.turn!(t)
      },
    }, { autoCompact: { resumeGapMs: 30 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 40))
    await host.prompt(id, { text: 'Second' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    const { promptId } = await host.prompt(id, { text: 'Third' }, { source: 'human' })
    // Shown at once, as a human's words are, but not steered into the compaction.
    expect(readThreadEvents(id).find((e) => e.type === 'prompt' && e.id === promptId)).not.toHaveProperty('steered')
    expect(methods()).not.toContain('_session/steering')
    release()
    await logUntil(id, turnsEnded(4))
    expect(prompts().map(textOf).map((s) => s.split(' ')[0])).toEqual(['First', '/compact', 'Second', 'Third'])
  })

  it('queues a runcastle prompt sent with steer during a compaction behind it (epic-messages-reach-a-busy-agent-at-once decision 5)', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const base = compacting()
    setup({
      turn: async (t) => {
        if (textOf({ prompt: t.prompt as { text?: string }[] }).startsWith('/compact')) await gate
        await base.turn!(t)
      },
    }, { autoCompact: { resumeGapMs: 30 } })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 40))
    await host.prompt(id, { text: 'Second' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    const { promptId } = await host.prompt(id, { text: 'Epic' }, { source: 'runcastle', steer: true })
    expect(readThreadEvents(id).find((e) => e.type === 'prompt' && e.id === promptId)).not.toHaveProperty('steered')
    expect(methods()).not.toContain('_session/steering')
    release()
    await logUntil(id, turnsEnded(4))
    expect(prompts().map(textOf).map((s) => s.split(' ')[0])).toEqual(['First', '/compact', 'Second', 'Epic'])
  })

  it('stays up when a message arrives during the idle compaction, and the idle stop counts from its end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const base = compacting()
    setup({
      turn: async (t) => {
        if (textOf({ prompt: t.prompt as { text?: string }[] }).startsWith('/compact')) await gate
        await base.turn!(t)
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'First' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    await host.prompt(id, { text: 'Still here' }, { source: 'human' })
    release()
    await logUntil(id, turnsEnded(3))
    expect(host.isRunning(id)).toBe(true)
    vi.advanceTimersByTime(IDLE_MS - 1000)
    expect(host.isRunning(id)).toBe(true)
  })
})

describe('asks', () => {
  const PLAN_EXIT_OPTIONS: acp.PermissionOption[] = [
    { optionId: 'exit-plan-clear-bypass', name: 'Yes, clear context and bypass', kind: 'allow_always' },
    { optionId: 'exit-plan-bypass', name: 'Yes, bypass permissions', kind: 'allow_once' },
    { optionId: 'exit-plan-default', name: 'Yes, ask before edits', kind: 'allow_once' },
    { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
  ]

  /** One permission request from a turn, answered by the host; what the agent got back and the log after. */
  async function permission(
    toolCall: acp.ToolCallUpdate,
    opts: { meta?: Record<string, unknown>; options?: acp.PermissionOption[]; thread?: Parameters<typeof thread>[0] } = {},
  ) {
    let outcome: unknown
    setup({ turn: async (t) => void (outcome = (await t.permission(toolCall, opts.meta, opts.options)).outcome) })
    const id = thread(opts.thread)
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    return { id, outcome, events }
  }
  const ZOD: acp.ToolCallUpdate = { toolCallId: 'b1', title: 'bun add zod', kind: 'execute' }

  it('answers a permission request at once with allow-once, opening no ask and never waiting', async () => {
    const { outcome, events } = await permission(ZOD)
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'allow-once' })
    expect(events.some((e) => e.type === 'ask' || e.type === 'ask_resolved')).toBe(false)
    expect(foldThread(events).state).not.toBe('waiting')
  })

  it('logs a permission_allowed record with the title and the option picked', async () => {
    const { events } = await permission(ZOD)
    expect(events.find((e) => e.type === 'permission_allowed')).toMatchObject({ callId: 'b1', title: 'bun add zod', option: 'allow-once' })
  })

  it('never picks allow_always, even when it is listed first', async () => {
    const options: acp.PermissionOption[] = [
      { optionId: 'allow-always', name: 'Always', kind: 'allow_always' },
      { optionId: 'reject', name: 'No', kind: 'reject_once' },
      { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
    ]
    const { outcome } = await permission(ZOD, { options })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'allow-once' })
  })

  it('leaves plan mode into bypass, never into a clear-context option', async () => {
    const { outcome, events } = await permission({ toolCallId: 'p1', title: 'Ready to code?' }, { options: PLAN_EXIT_OPTIONS })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'exit-plan-bypass' })
    expect(events.find((e) => e.type === 'permission_allowed')).toMatchObject({ option: 'exit-plan-bypass' })
  })

  it('leaves plan mode into auto when bypass is not offered', async () => {
    const options = PLAN_EXIT_OPTIONS.filter((o) => o.optionId !== 'exit-plan-bypass').map((o) => (o.optionId === 'exit-plan-default' ? { ...o, optionId: 'exit-plan-auto' } : o))
    const { outcome } = await permission({ toolCallId: 'p1', title: 'Ready to code?' }, { options })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'exit-plan-auto' })
  })

  it('treats a request carrying an ask rule or other _meta the same', async () => {
    const { outcome, events } = await permission(ZOD, { meta: { matchedAskRule: 'Bash(bun add:*)' } })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'allow-once' })
    expect(events.some((e) => e.type === 'ask')).toBe(false)
  })

  it("allows a Codex MCP tool approval (_meta.is_mcp_tool_approval) without the human", async () => {
    const { outcome, events } = await permission({ toolCallId: 'm1', title: 'linear.create_issue' }, { meta: { is_mcp_tool_approval: true } })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'allow-once' })
    expect(events.some((e) => e.type === 'ask')).toBe(false)
  })

  it('refuses a request that offers nothing to allow, so it never waits', async () => {
    const rejectOnly: acp.PermissionOption[] = [{ optionId: 'reject', name: 'No', kind: 'reject_once' }]
    const { outcome, events } = await permission(ZOD, { options: rejectOnly })
    expect(outcome).toEqual({ outcome: 'selected', optionId: 'reject' })
    expect(events.find((e) => e.type === 'permission_refused')).toMatchObject({ callId: 'b1', option: 'reject' })
    expect(events.some((e) => e.type === 'permission_allowed')).toBe(false)
  })

  it('cancels a request with no options at all', async () => {
    expect((await permission(ZOD, { options: [] })).outcome).toEqual({ outcome: 'cancelled' })
  })

  it('refuses an answer to an ask that is not open', async () => {
    setup({ turn: async (t) => void (await t.ask([{ header: 'Scope', question: 'Which?', options: ['A', 'B'] }])) })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, has('ask'))
    await expect(host.answer(id, 'ask_nope', { kind: 'question', answers: {} })).rejects.toBeInstanceOf(GateError)
  })

  it('turns AskUserQuestion into a question ask and answers it by question text', async () => {
    let response: unknown
    setup({
      turn: async (t) => {
        response = await t.ask([
          { header: 'Page size', question: 'Which page size?', options: ['A4', 'Letter'] },
          { header: 'Margins', question: 'How wide?', options: ['Narrow', 'Wide'] },
        ])
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Print' }, { source: 'human' })
    const view = foldThread(await logUntil(id, has('ask')))
    expect(view.ask).toMatchObject({ kind: 'question', questions: [{ header: 'Page size', question: 'Which page size?' }, { header: 'Margins' }] })
    await host.answer(id, view.ask!.id, { kind: 'question', answers: { 'Which page size?': 'A4', 'How wide?': '2cm' } })
    const events = await logUntil(id, turnsEnded(1))
    expect(response).toEqual({ action: 'accept', content: { question_0: 'A4', question_1_custom: '2cm' } })
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({
      lines: [
        { what: 'Page size:', answer: 'A4' },
        { what: 'Margins:', answer: '2cm' },
      ],
    })
  })

  it('allows a permission request but declines a question at once on an unattended thread', async () => {
    const seen: unknown[] = []
    setup({
      turn: async (t) => {
        seen.push((await t.permission({ toolCallId: 'b1', title: 'rm -rf build' })).outcome)
        seen.push((await t.ask([{ header: 'Scope', question: 'Which?', options: ['A', 'B'] }])).action)
      },
    })
    const id = thread({ purpose: 'self-plan' })
    await host.prompt(id, { text: 'Plan yourself' }, { source: 'runcastle' })
    const events = await logUntil(id, turnsEnded(1))
    expect(seen).toEqual([{ outcome: 'selected', optionId: 'allow-once' }, 'decline'])
    expect(events.some((e) => e.type === 'ask')).toBe(false)
    expect(events.find((e) => e.type === 'permission_allowed')).toMatchObject({ title: 'rm -rf build', option: 'allow-once' })
    const declined = events.filter((e) => e.type === 'ask_resolved')
    expect(declined).toHaveLength(1)
    expect(declined[0]).toMatchObject({ lines: [{ what: 'Declined', answer: 'nobody is watching this run', denied: true }] })
  })
})

describe('subagents and background commands', () => {
  const subagentSteps = (events: ThreadEvent[]) => {
    const work = foldThread(events).items.find((i): i is Extract<ThreadItem, { kind: 'work' }> => i.kind === 'work')
    return work?.steps.filter((s) => s.kind === 'subagent')
  }

  it('takes subagents as child sessions', async () => {
    setup()
    const id = thread()
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(fake.last().received[0].params).toMatchObject({ clientCapabilities: { subagents: {} } })
  })

  it("logs a Claude subagent (RFD form) with its session's calls under it, and folds it into one segment", async () => {
    setup({
      turn: async (t) => {
        await t.send({ sessionUpdate: 'subagent_update', sessionId: 'child-1', title: 'Explore', description: 'Find the auth code', capabilities: { cancel: {} }, state: { state: 'running' } })
        await t.send({ sessionUpdate: 'tool_call', toolCallId: 'g1', title: 'grep auth', kind: 'search', status: 'in_progress' }, 'child-1')
        await t.send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'The subagent talking' } }, 'child-1')
        await t.send({ sessionUpdate: 'config_option_update', configOptions: [] }, 'child-1')
        await t.send({ sessionUpdate: 'tool_call_update', toolCallId: 'g1', status: 'completed' }, 'child-1')
        await t.send({ sessionUpdate: 'subagent_update', sessionId: 'child-1', state: { state: 'idle', stopReason: 'end_turn' } })
        await t.say('It is in auth.ts.')
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Where is auth?' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.filter((e) => e.type === 'subagent')).toMatchObject([
      { id: 'child-1', title: 'Find the auth code', status: 'in_progress' },
      { id: 'child-1', status: 'completed' },
    ])
    expect(events.filter((e) => e.type === 'tool')).toMatchObject([{ parentId: 'child-1' }, { parentId: 'child-1' }])
    expect(subagentSteps(events)).toMatchObject([{ id: 'child-1', title: 'Find the auth code', status: 'completed', calls: [{ id: 'g1', title: 'grep auth', status: 'completed' }] }])
    const view = foldThread(events)
    expect(view.items.at(-1)).toMatchObject({ kind: 'agent', text: 'It is in auth.ts.' })
    expect(view.items.some((i) => i.kind === 'agent' && i.text.includes('The subagent talking'))).toBe(false)
    expect(view.model).toMatchObject({ id: 'claude-opus-5-5' })
  })

  it('logs a Codex subagent (the draft form, which the ACP client alone would reject) with its calls under it', async () => {
    setup({
      turn: async (t) => {
        await t.send({ sessionUpdate: 'subagent_spawned', subagentSessionId: 'thr-9', name: 'explorer', task: 'Map the router', capabilities: {} })
        await t.send({ sessionUpdate: 'tool_call', toolCallId: 'x1', title: 'rg router', kind: 'execute', status: 'completed' }, 'thr-9')
        await t.send({ sessionUpdate: 'subagent_state_update', subagentSessionId: 'thr-9', state: 'completed' })
        await t.say('Mapped.')
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Map it' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(subagentSteps(events)).toMatchObject([{ id: 'thr-9', title: 'explorer', status: 'completed', calls: [{ id: 'x1', title: 'rg router' }] }])
  })

  it("keeps a Codex thread's running subagents from their start and end reports, as the tasks event Claude's list logs", async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setup({
      turn: async (t) => {
        await t.send({ sessionUpdate: 'subagent_spawned', subagentSessionId: 'thr-9', name: 'explorer', task: 'Map the router', capabilities: {} })
        await t.send({ sessionUpdate: 'subagent_spawned', subagentSessionId: 'thr-10', name: 'reviewer', task: 'Read the diff', capabilities: {} })
        await t.send({ sessionUpdate: 'subagent_state_update', subagentSessionId: 'thr-10', state: 'cancelled' })
        await t.say('Both started.')
        await gate
        await t.send({ sessionUpdate: 'subagent_state_update', subagentSessionId: 'thr-9', state: 'completed' })
      },
    })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.6-sol', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Map it' }, { source: 'human' })
    const lists = (events: ThreadEvent[]) => events.flatMap((e) => (e.type === 'tasks' ? [runningSubagents(e).map((a) => [a.id, a.title])] : []))
    const started = await logUntil(id, (events) => lists(events).length === 3)
    expect(lists(started)).toEqual([[['thr-9', 'explorer']], [['thr-9', 'explorer'], ['thr-10', 'reviewer']], [['thr-9', 'explorer']]])
    release()
    const done = await logUntil(id, turnsEnded(1))
    expect(lists(done).at(-1)).toEqual([])
  })

  it("keeps no subagent list of its own for a Claude thread, whose runtime lists them", async () => {
    setup({
      turn: async (t) => {
        await t.send({ sessionUpdate: 'subagent_update', sessionId: 'child-1', title: 'Explore', description: 'Find the auth code', state: { state: 'running' } })
        await t.say('Started.')
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    expect((await logUntil(id, turnsEnded(1))).some((e) => e.type === 'tasks')).toBe(false)
  })

  it('does not log a replayed subagent again when a conversation loads', async () => {
    setup({ replay: [{ sessionUpdate: 'subagent_update', sessionId: 'old-child', title: 'Explore', state: { state: 'idle', stopReason: 'end_turn' } }] })
    const id = thread({ ccSessionId: 'cc-old' })
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.some((e) => e.type === 'subagent')).toBe(false)
  })

  it("lists Claude's background commands while they run and drops them when they finish", async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const changed = (tasks: { task_id: string; task_type: string; description: string; subagent_type?: string }[]) => ({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks,
      uuid: '00000000-0000-0000-0000-000000000000',
      session_id: 'acp-session-1',
    })
    setup({
      turn: async (t) => {
        await t.sdkMessage(
          changed([
            { task_id: 'b1', task_type: 'local_bash', description: 'bun run dev' },
            { task_id: 'a1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Find the auth code' },
          ]),
        )
        await t.say('Started the dev server.')
        await gate
        await t.sdkMessage(changed([]))
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Run it' }, { source: 'human' })
    const running = await logUntil(id, has('tasks'))
    expect(foldThread(running).tasks).toEqual([{ id: 'b1', title: 'bun run dev', startedAt: expect.any(Number) }])
    release()
    const done = await logUntil(id, turnsEnded(1))
    expect(done.filter((e) => e.type === 'tasks')).toHaveLength(2)
    expect(foldThread(done).tasks).toEqual([])
  })

  describe('work left running as a turn ends', () => {
    const changed = (tasks: { task_id: string; task_type: string; description: string; subagent_type?: string }[]) => ({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks,
      uuid: '00000000-0000-0000-0000-000000000000',
      session_id: 'acp-session-1',
    })
    const COMMAND = { task_id: 'b1', task_type: 'local_bash', description: 'bun test' }
    const AGENT = { task_id: 'a1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Find the auth code' }

    /** The `turn` signals a thread pushes once its turn has ended, with nothing else happening. */
    async function signalsAfterTheTurn(id: string): Promise<number> {
      let n = 0
      const stop = subscribeLive((signal) => {
        if (signal.kind === 'turn' && signal.sessionId === id) n++
      })
      const logged = readThreadEvents(id).length
      await new Promise((r) => setTimeout(r, 120))
      stop()
      expect(readThreadEvents(id)).toHaveLength(logged)
      return n
    }

    it('logs background sub-agents beside the commands, and keeps them off the strip', async () => {
      setup({ turn: (t) => t.sdkMessage(changed([COMMAND, AGENT])) })
      const id = thread()
      await host.prompt(id, { text: 'Run it' }, { source: 'human' })
      const log = await logUntil(id, turnsEnded(1))
      expect(log.find((e) => e.type === 'tasks')).toMatchObject({ agents: [{ id: 'a1', title: 'Find the auth code', startedAt: expect.any(Number) }] })
      expect(foldThread(log).tasks).toEqual([{ id: 'b1', title: 'bun test', startedAt: expect.any(Number) }])
    })

    it('logs a change in the sub-agents alone', async () => {
      setup({
        turn: async (t) => {
          await t.sdkMessage(changed([COMMAND, AGENT]))
          await t.sdkMessage(changed([COMMAND]))
        },
      })
      const id = thread()
      await host.prompt(id, { text: 'Run it' }, { source: 'human' })
      const log = await logUntil(id, turnsEnded(1))
      expect(log.filter((e) => e.type === 'tasks').map((e) => (e.type === 'tasks' ? runningSubagents(e).map((a) => a.id) : []))).toEqual([['a1'], []])
    })

    it("keeps a sub-agent's start time while it stays listed", async () => {
      const OTHER = { task_id: 'a2', task_type: 'local_agent', subagent_type: 'Explore', description: 'Map the router' }
      setup({
        turn: async (t) => {
          await t.sdkMessage(changed([AGENT]))
          await new Promise((r) => setTimeout(r, 5))
          await t.sdkMessage(changed([AGENT, OTHER]))
        },
      })
      const id = thread()
      await host.prompt(id, { text: 'Run it' }, { source: 'human' })
      const lists = (await logUntil(id, turnsEnded(1))).flatMap((e) => (e.type === 'tasks' ? [runningSubagents(e)] : []))
      expect(lists).toHaveLength(2)
      expect(lists[1].map((a) => a.id)).toEqual(['a1', 'a2'])
      expect(lists[1][0].startedAt).toBe(lists[0][0].startedAt)
    })

    it('arms no window signal while a sub-agent is listed', async () => {
      setup({ turn: (t) => t.sdkMessage(changed([COMMAND, AGENT])) }, { backgroundWindowMs: 40 })
      const id = thread()
      await host.prompt(id, { text: 'Run it' }, { source: 'human' })
      await logUntil(id, turnsEnded(1))
      expect(await signalsAfterTheTurn(id)).toBe(0)
    })

    it('says so when the work stops counting, with nothing logged at that moment', async () => {
      setup({ turn: (t) => t.sdkMessage(changed([COMMAND])) }, { backgroundWindowMs: 40 })
      const id = thread()
      await host.prompt(id, { text: 'Run it' }, { source: 'human' })
      await logUntil(id, turnsEnded(1))
      expect(await signalsAfterTheTurn(id)).toBe(1)
    })

    it('stays quiet when no work was left running', async () => {
      setup({ turn: async () => undefined }, { backgroundWindowMs: 40 })
      const id = thread()
      await host.prompt(id, { text: 'Hello' }, { source: 'human' })
      await logUntil(id, turnsEnded(1))
      expect(await signalsAfterTheTurn(id)).toBe(0)
    })
  })
})

describe("an MCP server's forms and links", () => {
  const FORM = {
    mode: 'form' as const,
    message: 'Where should the issue go?',
    requestedSchema: {
      type: 'object' as const,
      properties: {
        team: { type: 'string' as const, title: 'Team', oneOf: [{ const: 'eng', title: 'Engineering' }, { const: 'ops', title: 'Operations' }] },
        email: { type: 'string' as const, title: 'Reporter', format: 'email', description: 'Who hears back' },
        points: { type: 'integer' as const, title: 'Points', default: 3 },
        urgent: { type: 'boolean' as const },
      },
      required: ['team', 'email'],
    },
  }
  const LINK = { mode: 'url' as const, message: 'Sign in to Linear', url: 'https://linear.app/oauth', elicitationId: 'el-1' }

  /** A thread whose turn sends `request` and keeps what came back. */
  async function eliciting(request: Record<string, unknown>, opts: { purpose?: 'self-plan' } = {}) {
    const got: { response?: unknown } = {}
    setup({
      turn: async (t) => {
        got.response = await t.elicit({ sessionId: t.sessionId, ...request } as Parameters<typeof t.elicit>[0])
      },
    })
    const id = thread(opts)
    await host.prompt(id, { text: 'File it' }, { source: 'human' })
    return { id, got }
  }

  it('docks a form with fields from its schema; submitting sends its values back', async () => {
    const { id, got } = await eliciting(FORM)
    const view = foldThread(await logUntil(id, has('ask')))
    expect(view.state).toBe('waiting')
    expect(view.ask).toEqual({
      kind: 'form',
      id: view.ask!.id,
      message: 'Where should the issue go?',
      fields: [
        { key: 'team', type: 'enum', title: 'Team', required: true, options: [{ value: 'eng', label: 'Engineering' }, { value: 'ops', label: 'Operations' }] },
        { key: 'email', type: 'string', title: 'Reporter', description: 'Who hears back', required: true, format: 'email' },
        { key: 'points', type: 'number', title: 'Points', integer: true, default: 3 },
        { key: 'urgent', type: 'boolean', title: 'urgent' },
      ],
    })
    await host.answer(id, view.ask!.id, { kind: 'form', values: { team: 'eng', email: 'a@b.co', points: 5, urgent: true, stray: 'x' } })
    const events = await logUntil(id, turnsEnded(1))
    expect(got.response).toEqual({ action: 'accept', content: { team: 'eng', email: 'a@b.co', points: 5, urgent: true } })
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({
      lines: [
        { what: 'Team:', answer: 'Engineering' },
        { what: 'Reporter:', answer: 'a@b.co' },
        { what: 'Points:', answer: '5' },
        { what: 'urgent:', answer: 'Yes' },
      ],
    })
  })

  it('declines a form the human declines', async () => {
    const { id, got } = await eliciting(FORM)
    const view = foldThread(await logUntil(id, has('ask')))
    await host.answer(id, view.ask!.id, { kind: 'decline' })
    const events = await logUntil(id, turnsEnded(1))
    expect(got.response).toEqual({ action: 'decline' })
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({ lines: [{ what: 'Declined', answer: 'Where should the issue go?', denied: true }] })
  })

  it('docks a link to open; Done accepts it and Decline declines it', async () => {
    for (const [answer, action, what] of [
      [{ kind: 'link', done: true }, 'accept', 'Done'],
      [{ kind: 'decline' }, 'decline', 'Declined'],
    ] as const) {
      const { id, got } = await eliciting(LINK)
      const view = foldThread(await logUntil(id, has('ask')))
      expect(view.ask).toEqual({ kind: 'link', id: view.ask!.id, message: 'Sign in to Linear', url: 'https://linear.app/oauth' })
      await host.answer(id, view.ask!.id, answer)
      const events = await logUntil(id, turnsEnded(1))
      expect(got.response).toEqual({ action })
      expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({ lines: [{ what, answer: 'Sign in to Linear' }] })
      await host.stopAll('shutdown')
    }
  })

  it('takes a link down when the agent says its page was finished', async () => {
    setup({
      turn: async (t) => {
        const pending = t.elicit({ sessionId: t.sessionId, ...LINK })
        await new Promise((r) => setTimeout(r, 20))
        await t.completeElicitation('el-1')
        await pending
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Sign in' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({ lines: [{ what: 'Done', answer: 'Sign in to Linear' }] })
    expect(foldThread(events).ask).toBeUndefined()
  })

  it('refuses a decline for a question', async () => {
    setup({ turn: async (t) => void (await t.ask([{ header: 'Scope', question: 'Which?', options: ['A', 'B'] }])) })
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    const view = foldThread(await logUntil(id, has('ask')))
    await expect(host.answer(id, view.ask!.id, { kind: 'decline' })).rejects.toBeInstanceOf(GateError)
  })

  it('declines a form and a link at once on an unattended thread', async () => {
    const seen: unknown[] = []
    setup({
      turn: async (t) => {
        seen.push(await t.elicit({ sessionId: t.sessionId, ...FORM }))
        seen.push(await t.elicit({ sessionId: t.sessionId, ...LINK }))
      },
    })
    const id = thread({ purpose: 'self-plan' })
    await host.prompt(id, { text: 'Plan yourself' }, { source: 'runcastle' })
    const events = await logUntil(id, turnsEnded(1))
    expect(seen).toEqual([{ action: 'decline' }, { action: 'decline' }])
    expect(events.some((e) => e.type === 'ask')).toBe(false)
    expect(events.filter((e) => e.type === 'ask_resolved').map((e) => e.type === 'ask_resolved' && e.lines)).toEqual([
      [{ what: 'Declined', answer: 'nobody is watching this run', denied: true }],
      [{ what: 'Declined', answer: 'nobody is watching this run', denied: true }],
    ])
  })

  it('declines a form whose schema the dock cannot show, with a line saying so', async () => {
    const { id, got } = await eliciting({
      mode: 'form',
      message: 'Pick labels',
      requestedSchema: { type: 'object', properties: { labels: { type: 'array', items: { type: 'string', enum: ['bug', 'ux'] } } } },
    })
    const events = await logUntil(id, turnsEnded(1))
    expect(got.response).toEqual({ action: 'decline' })
    expect(events.some((e) => e.type === 'ask')).toBe(false)
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({
      lines: [{ what: 'Declined', answer: 'Pick labels — runcastle cannot show this form: its field "labels" is not a plain value', denied: true }],
    })
  })
})

describe('a thread always shows what is happening', () => {
  const quietly = { type: 'system', subtype: 'session_state_changed', state: 'idle' }

  it('wraps a turn Claude starts by itself in turn events, and settles it when the session goes idle', async () => {
    let later!: FakeTurn
    setup({
      turn: async (t) => {
        later = t
        await t.say('Started the build in the background.')
      },
    })
    const id = thread()
    await host.prompt(id, { text: 'Build it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))

    await later.update({ sessionUpdate: 'tool_call', toolCallId: 'bg1', title: 'Read build.log', kind: 'read', status: 'completed' })
    await later.say('The build finished.', 'm-self')
    const working = await logUntil(id, (e) => e.some((x) => x.type === 'agent_text' && x.text === 'The build finished.'))
    expect(working.filter((e) => e.type === 'turn_started').at(-1)).toMatchObject({ source: 'agent' })
    expect(foldThread(working).state).toBe('working')
    expect(getSessionRow(ctx, id)!.awaitingInput).toBe(false)

    await later.sdkMessage(quietly)
    const events = await logUntil(id, turnsEnded(2))
    expect(events.at(-1)).toMatchObject({ type: 'turn_ended', reason: 'end_turn' })
    const view = foldThread(events)
    expect(view.state).toBe('idle')
    expect(view.items.at(-1)).toMatchObject({ kind: 'agent', text: 'The build finished.' })
    expect(getSessionRow(ctx, id)!.awaitingInput).toBe(true)
  })

  it("tells the lifecycle a self-started turn ended, and that background work still ran as the first one ended", async () => {
    const ends: { source: string; end: TurnEnding }[] = []
    let later!: FakeTurn
    setup(
      {
        turn: async (t) => {
          later = t
          await t.sdkMessage({
            type: 'system',
            subtype: 'background_tasks_changed',
            tasks: [{ task_id: 'b1', task_type: 'local_bash', description: 'bun test' }],
            uuid: '00000000-0000-0000-0000-000000000000',
            session_id: 'acp-session-1',
          })
        },
      },
      { lifecycle: { turnEnded: (_row, source, end) => void ends.push({ source, end }) } },
    )
    const id = thread()
    await host.prompt(id, { text: 'Test it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await later.say('The tests passed.')
    await later.sdkMessage(quietly)
    await logUntil(id, turnsEnded(2))
    await vi.waitFor(() => expect(ends).toHaveLength(2))
    expect(ends[0]).toEqual({ source: 'human', end: { reason: 'end_turn', background: true } })
    expect(ends[1].source).toBe('agent')
    expect(ends[1].end.reason).toBe('end_turn')
  })

  it('tells the lifecycle when the work left running includes subagents', async () => {
    const ends: TurnEnding[] = []
    setup(
      {
        turn: (t) =>
          t.sdkMessage({
            type: 'system',
            subtype: 'background_tasks_changed',
            tasks: [{ task_id: 'a1', task_type: 'local_agent', subagent_type: 'Explore', description: 'Map the router' }],
            uuid: '00000000-0000-0000-0000-000000000000',
            session_id: 'acp-session-1',
          }),
      },
      { lifecycle: { turnEnded: (_row, _source, end) => void ends.push(end) } },
    )
    const id = thread()
    await host.prompt(id, { text: 'Look around' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await vi.waitFor(() => expect(ends).toEqual([{ reason: 'end_turn', background: true, subagents: true }]))
  })

  it('a runcastle prompt sent during a self-started turn waits for its end', async () => {
    let later!: FakeTurn
    setup({ turn: async (t) => void (later ??= t) })
    const id = thread()
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await later.say('A background command finished.')
    await logUntil(id, (e) => e.filter((x) => x.type === 'turn_started').length === 2)
    await host.prompt(id, { text: 'Round ended' }, { source: 'runcastle' })
    expect(prompts()).toHaveLength(1)
    await later.sdkMessage(quietly)
    await logUntil(id, turnsEnded(3))
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Hi', 'Round ended'])
  })

  it('ends a self-started turn on a runtime with no end signal once it goes quiet', async () => {
    let later!: FakeTurn
    fake = createFakeAcp({ turn: async (t) => void (later = t) })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, selfTurnQuietMs: 50 })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.5', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await later.say('Your tests passed.')
    const events = await logUntil(id, turnsEnded(2))
    expect(foldThread(events).state).toBe('idle')
  })

  it('starts a new conversation when the one on record cannot be loaded: briefed again with the message, in one prompt, and says so', async () => {
    fake = createFakeAcp({ gone: true })
    host = createAgentHost({
      ctx,
      transport: fake.transport,
      launch: FAKE_LAUNCH,
      idleMs: IDLE_MS,
      lifecycle: { opening: () => 'STATE', briefing: () => 'BRIEFING' },
      conversationOnDisk: () => false,
    })
    const id = thread({ ccSessionId: 'cc-gone' })
    await host.prompt(id, { text: 'Hello again' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(methods()).toEqual(['initialize', 'session/load', 'session/new', 'session/set_mode', 'session/prompt'])
    expect(prompts().map((p) => p.prompt[0].text)).toEqual(['Hello again\n\nBRIEFING'])
    expect(getSessionRow(ctx, id)!.ccSessionId).toBe('acp-session-1')
    const view = foldThread(events)
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'notice', 'agent'])
    expect(view.items[1]).toMatchObject({ text: 'Started a new conversation — the earlier one could not be found' })

    // The next start loads the new conversation.
    await host.stop(id, 'idle')
    fake.script.gone = false
    await host.prompt(id, { text: 'And now?' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    expect(fake.last().received[1]).toMatchObject({ method: 'session/load', params: { sessionId: 'acp-session-1' } })
  })

  it('stopping a self-planning run closes its turn as stopped, and the next prompt says planning was stopped by the human', async () => {
    setup({ turn: (t) => (t.prompt[0].type === 'text' && t.prompt[0].text === 'Plan yourself' ? new Promise(() => {}) : t.say('Understood.')) })
    const id = thread({ purpose: 'self-plan' })
    await host.prompt(id, { text: 'Plan yourself' }, { source: 'runcastle' })
    await logUntil(id, has('turn_started'))
    await host.stop(id, 'archived')
    const stopped = readThreadEvents(id)
    expect(stopped.slice(-3)).toMatchObject([
      { type: 'turn_ended', reason: 'cancelled' },
      { type: 'notice' },
      { type: 'process', state: 'stopped' },
    ])
    // Not a silent "Stopped by you": the thread says planning stopped and how it goes on.
    expect(foldThread(stopped).items.slice(-2)).toMatchObject([
      { kind: 'stopped' },
      { kind: 'notice', text: 'Planning stopped. Send a message to pick it up with the lead.' },
    ])

    await host.prompt(id, { text: 'What now?' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    const said = prompts().at(-1)!.prompt[0].text!
    expect(said).toMatch(/^\[runcastle\] The human stopped your automatic planning run/)
    expect(said).toMatch(/planning was stopped by the human/)
    expect(said.endsWith('\n\nWhat now?')).toBe(true)
  })

  it('puts files changed by shell commands in the turn’s changes, relative to the worktree, beside the edit tools’ diffs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'runcastle-turn-files-'))
    try {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: dir })
      git('init', '-q')
      git('config', 'user.email', 't@example.com')
      git('config', 'user.name', 'T')
      writeFileSync(join(dir, 'README.md'), '# Probe\n')
      writeFileSync(join(dir, 'untouched.txt'), 'one\n')
      git('add', '.')
      git('commit', '-qm', 'init')
      // Dirty before the turn and left alone by it: not the turn's.
      writeFileSync(join(dir, 'untouched.txt'), 'one\ntwo\n')
      setup({
        turn: async (t) => {
          writeFileSync(join(dir, 'README.md'), '# Probe\nA line from the shell\n')
          mkdirSync(join(dir, 'notes'))
          writeFileSync(join(dir, 'notes', 'probe.txt'), 'probe\n')
          await t.update({ sessionUpdate: 'tool_call', toolCallId: 'x1', title: 'echo >> README.md', kind: 'execute', status: 'completed' })
          await t.update({
            sessionUpdate: 'tool_call',
            toolCallId: 'e1',
            title: 'Edit src/a.ts',
            kind: 'edit',
            status: 'completed',
            content: [{ type: 'diff', path: join(dir, 'src', 'a.ts'), oldText: 'const a = 1\n', newText: 'const a = 2\n' }],
          })
          await t.say('Done.')
        },
      })
      const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: dir }).id
      await host.prompt(id, { text: 'Probe' }, { source: 'human' })
      const events = await logUntil(id, turnsEnded(1))
      const end = events.find((e) => e.type === 'turn_ended')
      expect(end?.type === 'turn_ended' && end.files?.map((f) => [f.path, f.added, f.removed])).toEqual([
        ['README.md', 1, 0],
        ['notes/probe.txt', 1, 0],
        ['src/a.ts', 1, 1],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('held prompts and the usage limit (agents-are-woken-only-when-it-matters decisions 2, 25)', () => {
  const texts = () => prompts().map((p) => p.prompt[0]?.text)
  const LIMIT = "You've hit your 5-hour limit · resets 8pm (Europe/Berlin)"
  const notices = (id: string) => readThreadEvents(id).filter((e): e is Extract<ThreadEvent, { type: 'notice' }> => e.type === 'notice')
  const carryOn = (on: boolean) => {
    ctx.config.carryOnAfterLimit = on ? 'on' : 'off'
  }

  /** A Claude usage read whose 5-hour window is used up and resets at `at`. */
  const spentUntil = (at: number) => async () => ({ rate_limits: { five_hour: { utilization: 100, resets_at: new Date(at).toISOString() } } })

  /** A script whose first `fails` turns end on the usage limit. */
  function limited(fails = 1): FakeScript {
    let n = 0
    return {
      turn: async (t) => {
        if (n++ < fails) {
          await t.say(LIMIT)
          throw new Error(LIMIT)
        }
        await t.say('Done.')
      },
    }
  }

  it('marks held prompts and says them in order ahead of the next one', async () => {
    setup()
    const id = thread()
    await host.prompt(id, { text: 'talking' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'round finished' }, { source: 'runcastle', hold: true })
    expect(fake.processes).toHaveLength(0)
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(texts()).toEqual(['talking\n\nround finished\n\nHello'])
    expect(events.filter((e) => e.type === 'prompt').map((e) => (e as { held?: boolean }).held ?? false)).toEqual([true, true, false])
    const view = foldThread(events)
    expect(view.items.filter((i) => i.kind === 'user' && i.held)).toHaveLength(2)
    expect(view.items.some((i) => i.kind === 'user' && i.held && i.starting)).toBe(false)
  })

  it('with the setting off, offers it in the stopped chat and wakes nothing; what was held rides the next message', async () => {
    carryOn(false)
    setup(limited(), { readUsage: spentUntil(Date.now() + 200), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice'))
    expect(notices(id)[0]).toMatchObject({
      text: 'The usage limit stopped this turn. Runcastle can carry on by itself when the limit resets.',
      setting: { page: 'general', field: 'carryOnAfterLimit', phrase: 'carry on by itself' },
    })
    await host.prompt(id, { text: 'More news' }, { source: 'runcastle' })
    await new Promise((r) => setTimeout(r, 500))
    expect(texts()).toEqual(['News'])

    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    expect(texts()[1]).toBe('News\n\nMore news\n\nHi')
  })

  it('with the setting on, keeps runcastle’s message, holds what comes meanwhile, and wakes once at the reset with both', async () => {
    carryOn(true)
    const at = Date.now() + 400
    setup(limited(), { readUsage: spentUntil(at), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice' && x.text.startsWith('The usage limit stopped this turn. Runcastle carries on at ')))
    await host.prompt(id, { text: 'More news' }, { source: 'runcastle' })
    expect(texts()).toEqual(['News'])

    const events = await logUntil(id, turnsEnded(2), 5000)
    expect(texts()[1]).toBe('News\n\nMore news\n\n[runcastle] The usage limit has reset. Carry on where you were.')
    expect(events.filter((e) => e.type === 'prompt').map((e) => (e as { held?: boolean }).held ?? false)).toEqual([false, true, false])
  })

  it('holds a runcastle prompt sent with steer over the limit, as runcastle’s own (epic-messages-reach-a-busy-agent-at-once)', async () => {
    carryOn(false)
    setup(limited(), { readUsage: spentUntil(Date.now() + 200), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice'))
    await host.prompt(id, { text: 'From the epic' }, { source: 'runcastle', steer: true })
    await new Promise((r) => setTimeout(r, 300))
    expect(texts()).toEqual(['News'])
    expect(methods()).not.toContain('_session/steering')
  })

  it('with the setting on, wakes a turn the human’s own message started too, keeping what rode ahead of it', async () => {
    carryOn(true)
    setup(limited(), { readUsage: spentUntil(Date.now() + 300), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'Held news' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'Build it' }, { source: 'human' })
    await logUntil(id, turnsEnded(2), 5000)
    expect(texts()).toEqual(['Held news\n\nBuild it', 'Held news\n\n[runcastle] The usage limit has reset. Carry on where you were.'])
  })

  /** A script whose first turn waits for `release`. */
  function blocking(): { script: FakeScript; release: () => void } {
    let release!: () => void
    const released = new Promise<void>((r) => {
      release = r
    })
    let n = 0
    return {
      release: () => release(),
      script: {
        turn: async (t) => {
          if (n++ === 0) await released
          await t.say('Done.')
        },
      },
    }
  }

  it('keeps held news on disk until the prompt carrying it is sent, so a stop that drops the queue loses none', async () => {
    const b = blocking()
    setup(b.script)
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.prompt(id, { text: 'News' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'Wake' }, { source: 'runcastle' })
    await host.stop(id, 'idle')
    b.release()

    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, (e) => e.filter((x) => x.type === 'turn_ended').length >= 2)
    expect(texts().at(-1)).toBe('News\n\nHi')
  })

  it('says held news with one prompt only, even when two are queued', async () => {
    const b = blocking()
    setup(b.script)
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await host.prompt(id, { text: 'News' }, { source: 'runcastle', hold: true })
    await host.prompt(id, { text: 'A' }, { source: 'runcastle' })
    await host.prompt(id, { text: 'B' }, { source: 'runcastle' })
    b.release()

    await logUntil(id, turnsEnded(3))
    expect(texts()).toEqual(['Start', 'News\n\nA', 'B'])
  })

  it('says what the limit stopped first, ahead of what was held after it, with no reset line left over however often it is hit', async () => {
    carryOn(true)
    const at = Date.now() + 300
    setup(limited(2), { readUsage: spentUntil(at), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice'))
    await host.prompt(id, { text: 'Later' }, { source: 'runcastle', hold: true })
    // The reset wake hits the limit again; the reset time is past now, so it is tried again in 5 minutes, and the human writes first.
    await logUntil(id, turnsEnded(2), 5000)
    await logUntil(id, (e) => e.filter((x) => x.type === 'notice').length >= 2)
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(3), 5000)
    const last = texts().at(-1) ?? ''
    expect(last).toBe('News\n\nLater\n\nHi')
  })

  it('wakes no archived thread at the reset, and none once the setting is turned off', async () => {
    carryOn(true)
    setup(limited(2), { readUsage: spentUntil(Date.now() + 300), usageResetGraceMs: 0 })
    const archived = thread()
    const turnedOff = thread()
    await host.prompt(archived, { text: 'News' }, { source: 'runcastle' })
    await host.prompt(turnedOff, { text: 'News' }, { source: 'runcastle' })
    await logUntil(archived, (e) => e.some((x) => x.type === 'notice'))
    await logUntil(turnedOff, (e) => e.some((x) => x.type === 'notice'))
    await host.stop(archived, 'archived')
    carryOn(false)
    await new Promise((r) => setTimeout(r, 600))
    expect(texts()).toEqual(['News', 'News'])
  })
})

describe('a usage limit never strands work (a-usage-limit-never-strands-work)', () => {
  const LIMIT = "You've hit your 5-hour limit · resets 8pm (Europe/Berlin)"
  const RESET_LINE = '[runcastle] The usage limit has reset. Carry on where you were.'
  const texts = () => prompts().map((p) => p.prompt[0]?.text)
  const notices = (id: string) =>
    readThreadEvents(id)
      .filter((e): e is Extract<ThreadEvent, { type: 'notice' }> => e.type === 'notice')
      .map((e) => e.text)
  const wakeAt = (id: string) => ctx.db.select({ at: sessions.limitWakeAt }).from(sessions).where(eq(sessions.id, id)).get()?.at ?? null
  const spentUntil = (at: number) => async () => ({ rate_limits: { five_hour: { utilization: 100, resets_at: new Date(at).toISOString() } } })
  const STOPPED_AT = 'The usage limit stopped this turn. Runcastle carries on at '
  const NOT_LIFTED = 'The limit has not lifted yet. Runcastle tries again at '

  beforeEach(() => {
    ctx.config.carryOnAfterLimit = 'on'
  })

  /** A script whose first `fails` turns end as `stop` does, then say "Done.". */
  function stopsThen(stop: (t: FakeTurn) => Promise<void>, fails = 1): FakeScript {
    let n = 0
    return {
      turn: async (t) => {
        if (n++ < fails) return stop(t)
        await t.say('Done.')
      },
    }
  }

  it('holds a chat whose turn ended normally with the limit notice for its reply, and its wake survives a restart', async () => {
    const at = Date.now() + 600
    const deps = { readUsage: spentUntil(at), usageResetGraceMs: 0 }
    setup(stopsThen((t) => t.say(LIMIT)), deps)
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, () => notices(id).some((n) => n.startsWith(STOPPED_AT)))
    expect(wakeAt(id)).toBe(at)

    // The server restarts during the limit: the new one arms the wake it finds on the row.
    await host.stopAll('shutdown')
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, ...deps })
    host.rearmLimitWakes()
    await logUntil(id, turnsEnded(2), 5000)
    expect(texts()).toEqual(['News', `News\n\n${RESET_LINE}`])
    expect(wakeAt(id)).toBeNull()
  })

  it('fires a wake whose time passed while the server was down right after start', async () => {
    setup(stopsThen(async () => {}, 0), { readUsage: spentUntil(Date.now() - 1000) })
    const id = thread()
    ctx.db.update(sessions).set({ limitWakeAt: Date.now() - 500 }).where(eq(sessions.id, id)).run()
    host.rearmLimitWakes()
    await logUntil(id, turnsEnded(1), 3000)
    expect(texts()).toEqual([RESET_LINE])
  })

  it('leaves a chat alone whose reply only talks about the limit', async () => {
    setup(stopsThen((t) => t.say(`The host misses "${LIMIT}" when a turn ends normally; I fixed that.`)), { readUsage: spentUntil(Date.now() + 300), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'Fix it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 500))
    expect(notices(id)).toEqual([])
    expect(wakeAt(id)).toBeNull()
    expect(texts()).toEqual(['Fix it'])
  })

  it('holds a chat whose subagent came back with the limit notice', async () => {
    const subagentStopped = async (t: FakeTurn) => {
      await t.update({ sessionUpdate: 'tool_call', toolCallId: 'task-1', title: 'Review the diff', kind: 'think', status: 'in_progress' })
      await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'task-1', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: LIMIT } }] })
      await t.say('The review agent stopped before it finished.')
    }
    setup(stopsThen(subagentStopped), { readUsage: spentUntil(Date.now() + 400), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'Review' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(2), 5000)
    expect(notices(id)[0]).toMatch(/^The usage limit stopped this turn\. Runcastle carries on at /)
    expect(texts()[1]).toBe(`Review\n\n${RESET_LINE}`)
  })

  it("holds a Codex chat whose limit error carries its words in the error's message", async () => {
    const codexLimit = async () => {
      throw new acp.RequestError(-32603, 'Internal error', { message: "You've hit your usage limit. Try again in 2 hours." })
    }
    const ended: TurnEnding[] = []
    setup(stopsThen(codexLimit), {
      readUsage: spentUntil(Date.now() + 400),
      usageResetGraceMs: 0,
      lifecycle: { turnEnded: (_row, _source, end) => void ended.push(end) },
    })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(2), 5000)
    expect(ended[0]).toMatchObject({ reason: 'error', error: "You've hit your usage limit. Try again in 2 hours.", usageLimit: true })
    expect(texts()[1]).toBe(`News\n\n${RESET_LINE}`)
  })

  it('moves a wake that finds the limit still standing to its new reset, starting nothing and saying so once', async () => {
    let read = spentUntil(Date.now() + 200)
    setup(stopsThen((t) => t.say(LIMIT)), { readUsage: () => read(), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, () => notices(id).length === 1)
    // The reset moved: the report now says it lifts later.
    const later = Date.now() + 700
    read = spentUntil(later)
    await logUntil(id, () => notices(id).length === 2, 3000)
    expect(notices(id)[1]).toMatch(/^The limit has not lifted yet\. Runcastle tries again at /)
    expect(wakeAt(id)).toBe(later)
    expect(texts()).toEqual(['News'])

    await logUntil(id, turnsEnded(2), 5000)
    expect(texts()[1]).toBe(`News\n\n${RESET_LINE}`)
    expect(notices(id)).toHaveLength(2)
  })

  it('tries a wake whose turn hits the limit again a few minutes later, and carries on', async () => {
    setup(stopsThen((t) => t.say(LIMIT), 2), { readUsage: spentUntil(Date.now() + 200), usageResetGraceMs: 0, usageRetryMs: 300 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(3), 6000)
    expect(notices(id)).toHaveLength(2)
    expect(notices(id)[1]).toMatch(new RegExp(`^${NOT_LIFTED}`))
    expect(texts()).toEqual(['News', `News\n\n${RESET_LINE}`, `News\n\n${RESET_LINE}`])
    expect(wakeAt(id)).toBeNull()
  })

  it('holds a chat whose turn the agent started by itself ended on the limit notice', async () => {
    let later!: FakeTurn
    let n = 0
    fake = createFakeAcp({
      turn: async (t) => {
        if (n++ === 0) later = t
        await t.say(n === 1 ? 'Started the tests in the background.' : 'Done.')
      },
    })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, selfTurnQuietMs: 50, readUsage: async () => ({}), usageRetryMs: 300 })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.5', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Run the tests' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await later.say("You've hit your usage limit. Try again in 2 hours.")
    await logUntil(id, () => notices(id).length === 1)
    expect(notices(id)[0]).toMatch(/^The usage limit stopped this turn\./)
    await logUntil(id, turnsEnded(3), 5000)
    expect(texts()).toEqual(['Run the tests', RESET_LINE])
  })

  it('keeps trying a chat whose reset it cannot tell, instead of waiting for the human', async () => {
    setup(stopsThen((t) => t.say(LIMIT)), { readUsage: async () => ({}), usageRetryMs: 300 })
    const id = thread()
    await host.prompt(id, { text: 'News' }, { source: 'runcastle' })
    await logUntil(id, () => notices(id).length === 1)
    expect(notices(id)[0]).toBe('The usage limit stopped this turn. Runcastle could not tell when it resets, so it tries again every 1 second.')
    await logUntil(id, turnsEnded(2), 5000)
    expect(texts()[1]).toBe(`News\n\n${RESET_LINE}`)
  })

  it("leaves a chat alone whose commands printed some API's rate limit or the notice's words", async () => {
    const ghLimited = async (t: FakeTurn) => {
      await t.update({ sessionUpdate: 'tool_call', toolCallId: 'gh-1', title: 'gh pr list', kind: 'execute', status: 'in_progress' })
      await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'gh-1', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'API rate limit reached for user ID 1.' } }] })
      // A command whose output is the notice's words (a log it read) is not the account's limit either: only a subagent's is.
      await t.update({ sessionUpdate: 'tool_call', toolCallId: 'tail-1', title: 'tail run.log', kind: 'execute', status: 'in_progress' })
      await t.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tail-1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: LIMIT } }] })
      await t.say("GitHub's rate limit is spent; I'll read the PRs from git instead.")
    }
    setup(stopsThen(ghLimited), { readUsage: spentUntil(Date.now() + 300), usageResetGraceMs: 0 })
    const id = thread()
    await host.prompt(id, { text: 'List the PRs' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(1))
    await new Promise((r) => setTimeout(r, 500))
    expect(notices(id)).toEqual([])
    expect(wakeAt(id)).toBeNull()
    expect(texts()).toEqual(['List the PRs'])
  })

  it('arms again a wake whose usage read failed while the account is marked limited, instead of stranding the chat', async () => {
    let read: () => Promise<unknown> = async () => {
      throw new Error('offline')
    }
    setup({ turn: (t) => t.say(LIMIT) }, { readUsage: () => read(), usageResetGraceMs: 0, usageRetryMs: 800 })
    const a = thread()
    await host.prompt(a, { text: 'A' }, { source: 'runcastle' })
    await logUntil(a, () => notices(a).length === 1)
    // A second chat stops with a reset hours ahead: the account is marked limited until then.
    const until = Date.now() + 3_600_000
    read = spentUntil(until)
    const b = thread()
    await host.prompt(b, { text: 'B' }, { source: 'runcastle' })
    await logUntil(b, () => notices(b).length === 1)
    expect(wakeAt(b)).toBe(until)
    // A's wake fires and its read fails again: its reset line is held, and its wake is armed for the mark.
    read = async () => {
      throw new Error('offline')
    }
    await logUntil(a, () => wakeAt(a) === until, 3000)
    expect(texts()).toEqual(['A', 'B'])
  })

  it('drops the hold of a chat whose turn the agent started by itself ran, with no stale wake after', async () => {
    let later!: FakeTurn
    let n = 0
    fake = createFakeAcp({
      turn: async (t) => {
        if (n++ === 0) later = t
        await t.say('Started the tests in the background.')
      },
    })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: IDLE_MS, selfTurnQuietMs: 50, readUsage: async () => ({}), usageResetGraceMs: 0 })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.5', runtime: 'codex' } }).id
    await host.prompt(id, { text: 'Run the tests' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    // The chat is held, as by a limit that came and went while the tests ran.
    ctx.db.update(sessions).set({ limitWakeAt: Date.now() + 600 }).where(eq(sessions.id, id)).run()
    host.rearmLimitWakes()
    await later.say('The tests passed.')
    await logUntil(id, turnsEnded(2))
    expect(wakeAt(id)).toBeNull()
    await new Promise((r) => setTimeout(r, 900))
    expect(texts()).toEqual(['Run the tests'])
  })
})
