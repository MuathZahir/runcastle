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
import { toolCompactChat } from '../src/mcp/compact-tool'
import { appendThreadEvent } from '../src/threads/log'
import { subscribeLive } from '../src/services/bus'
import { chatSize, forgetSizeTold, sizeAtTurnStart, sizeMidTurn } from '../src/threads/chat-size'
import { createAgentHost, setAgentHostForTests, type AgentHostDeps, type TurnEnding } from '../src/threads/host'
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
 * chats-compact-only-at-the-size-you-set: nothing compacts at a quiet moment;
 * an agent past half of the setting may ask for it as its turn ends, and
 * carries on after when it said what comes next.
 */
describe('compaction', () => {
  const BIG = 200_000
  const AFTER = 60_000
  const textOf = (p: { prompt: { text?: string }[] }) => p.prompt[0]?.text ?? ''
  const sent = () => prompts().map(textOf)
  const compactions = () => sent().filter((t) => t.startsWith('/compact'))
  const COMPACT_ME = 'Finish the first part'

  /** An agent at `BIG` tokens that asks to compact (with `ask`) in the turn {@link COMPACT_ME} starts. */
  function compacting(ask?: { keep: string; next?: string }, extra: { gate?: Promise<void>; fail?: boolean } = {}): FakeScript {
    return {
      turn: async (t) => {
        const said = t.prompt.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (said.startsWith('/compact')) {
          await extra.gate
          // Reported completed twice, as claude-agent-acp does.
          await t.update({ sessionUpdate: 'compaction_update', compactionId: 'cmp1', status: 'completed' } as never)
          await t.update({ sessionUpdate: 'compaction_update', compactionId: 'cmp1', status: 'completed' } as never)
          await t.update({ sessionUpdate: 'usage_update', used: AFTER, size: 1_000_000 })
          return
        }
        await t.update({ sessionUpdate: 'usage_update', used: BIG, size: 1_000_000 })
        await t.say(`Answered: ${said}`)
        if (ask && said.startsWith(COMPACT_ME)) {
          toolCompactChat(ctx, getSessionRow(ctx, id)!, ask)
          if (extra.fail) throw new Error('the model fell over')
        }
      },
    }
  }
  let id = ''
  const ends: TurnEnding[] = []
  beforeEach(() => {
    ends.length = 0
  })
  afterEach(() => setAgentHostForTests(undefined))

  function start(script: FakeScript, deps: Partial<AgentHostDeps> = {}, runtime?: 'codex'): void {
    setup(script, { lifecycle: { turnEnded: (_row, _source, end) => void ends.push(end) }, ...deps })
    setAgentHostForTests(host)
    id = runtime
      ? createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt', model: { id: 'gpt-5.6-sol', runtime } }).id
      : thread()
  }
  const stopped = (e: ThreadEvent[]) => {
    const last = e.at(-1)
    return last?.type === 'process' && last.state === 'stopped'
  }

  it('never compacts a big chat for being idle, nor on coming back to it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    start(compacting())
    await host.prompt(id, { text: 'Plan it' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    vi.advanceTimersByTime(IDLE_MS + 1000)
    await logUntil(id, stopped)
    vi.advanceTimersByTime(3 * 60 * 60_000)
    await host.prompt(id, { text: 'Back again' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    expect(sent()).toEqual(['Plan it', 'Back again'])
  })

  it('compacts as the turn ends when the agent asked, then has it carry on, working throughout', async () => {
    let release!: () => void
    start(compacting({ keep: 'the parser is\ndone', next: 'build the printer' }, { gate: new Promise<void>((r) => (release = r)) }))
    recordSent(id, featureDocKey(featureId, 'spec.md'), 'sha-1')
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    // Not "replied": it is going on.
    expect(threadActivity(readThreadEvents(id), true, Date.now())).toBe('turn')
    expect(ends).toEqual([expect.objectContaining({ reason: 'end_turn', queued: true, carriesOn: true })])
    release()
    const events = await logUntil(id, turnsEnded(3))
    expect(compactions()[0]).toMatch(/^\/compact Keep in the summary: the parser is done What comes next: build the printer /)
    expect(compactions()[0]).toContain('get_feature_context')
    expect(sent()[2]).toBe('[runcastle] Your chat was compacted, as you asked.\nCarry on: build the printer')
    expect(sent()).toHaveLength(3)
    expect(foldThread(events).items.filter((i) => i.kind === 'compacted')).toEqual([expect.objectContaining({ trigger: 'agent', before: BIG, after: AFTER })])
    // The conversation no longer holds the docs it was sent.
    expect(sentSha(id, featureDocKey(featureId, 'spec.md'))).toBeUndefined()
    // The compaction itself is no turn of the feature's.
    expect(ends).toHaveLength(2)
  })

  it('with nothing said to come next, compacts and leaves its reply waiting on the human', async () => {
    start(compacting({ keep: 'all of it' }))
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(2))
    expect(compactions()).toHaveLength(1)
    expect(sent()).toHaveLength(2)
    expect(threadActivity(events, true, Date.now())).toBe('replied')
    expect(ends[0]).not.toHaveProperty('queued')
  })

  it('a message sent during the compaction leads after it: never steered in, never followed by a carry-on', async () => {
    let release!: () => void
    start(compacting({ keep: 'x', next: 'build the printer' }, { gate: new Promise<void>((r) => (release = r)) }))
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    await host.prompt(id, { text: 'Stop there' }, { source: 'human' })
    await host.prompt(id, { text: 'Epic' }, { source: 'runcastle', steer: true })
    expect(methods()).not.toContain('_session/steering')
    release()
    await logUntil(id, turnsEnded(4))
    expect(sent().map((s) => s.split(' ')[0])).toEqual(['Finish', '/compact', 'Stop', 'Epic'])
    await host.prompt(id, { text: 'Later' }, { source: 'human' })
    await logUntil(id, turnsEnded(5))
    expect(sent().at(-1)).toBe('Later')
  })

  it('drops the ask when the turn failed, and carries on nowhere when the human stops the compaction', async () => {
    start(compacting({ keep: 'x', next: 'y' }, { fail: true }))
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    await logUntil(id, turnsEnded(2))
    expect(compactions()).toHaveLength(0)
    await host.stopAll('shutdown')

    start({
      turn: async (t) => {
        const said = t.prompt.map((b) => (b.type === 'text' ? b.text : '')).join('')
        if (said.startsWith('/compact')) {
          await t.cancelled
          return 'cancelled'
        }
        await t.update({ sessionUpdate: 'usage_update', used: BIG, size: 1_000_000 })
        toolCompactChat(ctx, getSessionRow(ctx, id)!, { keep: 'x', next: 'y' })
      },
    })
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await vi.waitFor(() => expect(compactions()).toHaveLength(1))
    await host.cancel(id)
    await logUntil(id, turnsEnded(2))
    await new Promise((r) => setTimeout(r, 30))
    expect(sent()).toHaveLength(2)
  })

  it('says so when the compaction failed, and still has the agent carry on', async () => {
    const base = compacting({ keep: 'x', next: 'build the printer' })
    start({
      turn: async (t) => {
        if (textOf({ prompt: t.prompt as { text?: string }[] }).startsWith('/compact')) throw new Error('no summary')
        return base.turn!(t)
      },
    })
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await logUntil(id, turnsEnded(3))
    expect(sent().at(-1)).toBe('[runcastle] Compacting did not work, so your chat is as it was.\nCarry on: build the printer')
  })

  it('on Codex, whose command takes no instructions, tells the agent after what it kept', async () => {
    start(compacting({ keep: 'the parser is done', next: 'build the printer' }), {}, 'codex')
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await logUntil(id, turnsEnded(3))
    expect(sent().slice(1)).toEqual(['/compact', '[runcastle] Your chat was compacted, as you asked.\nYou asked to keep: the parser is done\nCarry on: build the printer'])
  })

  it('on Codex with nothing next, what it kept rides ahead of the next message', async () => {
    start(compacting({ keep: 'the parser is done' }), {}, 'codex')
    await host.prompt(id, { text: COMPACT_ME }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'prompt' && !!x.held))
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    await logUntil(id, turnsEnded(3))
    expect(sent().at(-1)).toBe('[runcastle] Your chat was compacted, as you asked.\nYou asked to keep: the parser is done\n\nHello')
  })

  describe('from half of the setting', () => {
    const usage = (used: number, size = 1_000_000) => appendThreadEvent(id, { type: 'usage', context: { used, size } } as never)
    const row = () => getSessionRow(ctx, id)!
    beforeEach(() => {
      start(compacting())
      ctx.config.chatCompactTokens = 300_000
      forgetSizeTold(id)
    })

    it('refuses a chat at half or under, and one whose size is unknown', () => {
      expect(() => toolCompactChat(ctx, row(), { keep: 'x' })).toThrow(GateError)
      usage(150_000)
      expect(() => toolCompactChat(ctx, row(), { keep: 'x' })).toThrow(/about 150k tokens; compacting is for one past 150k/)
    })

    it('tells the agent once a turn, and again after a compaction', () => {
      usage(150_000)
      expect(sizeAtTurnStart(ctx, row())).toBeUndefined()
      usage(162_000)
      expect(sizeMidTurn(ctx, row())).toMatch(/about 162k tokens and compacts by itself near 300k.*compact_chat/)
      expect(sizeMidTurn(ctx, row())).toBeUndefined()
      expect(sizeAtTurnStart(ctx, row())).toContain('162k')
      forgetSizeTold(id)
      appendThreadEvent(id, { type: 'compacted' })
      expect(sizeMidTurn(ctx, row())).toBeUndefined()
      usage(170_000)
      expect(sizeMidTurn(ctx, row())).toContain('170k')
    })

    it('follows the setting, the model’s window when that is smaller or the setting is 0, and never a worker or side chat', () => {
      usage(120_000, 200_000)
      expect(chatSize(ctx, row())).toEqual({ used: 120_000, limit: 200_000 })
      ctx.config.chatCompactTokens = 0
      expect(chatSize(ctx, row())).toEqual({ used: 120_000, limit: 200_000 })
      for (const kind of ['worker', 'side'] as const) expect(chatSize(ctx, { ...row(), kind })).toBeUndefined()
      expect(chatSize(ctx, { ...row(), kind: 'project', featureId: null })).toBeDefined()
    })
  })
})
