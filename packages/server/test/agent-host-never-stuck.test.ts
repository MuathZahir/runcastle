import type * as acp from '@agentclientprotocol/sdk/unstable'
import { foldThread, type ThreadEvent } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { createSessionRow, markSessionLive } from '../src/launcher/sessions'
import { createAgentHost, type AgentHostDeps, type TurnEnding } from '../src/threads/host'
import { readThreadEvents, type AgentHost } from '../src/threads/types'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp, type FakeScript, type FakeTurn } from './support/fake-acp-agent'

/**
 * A message always reaches its agent, and no turn shows Working with nothing
 * happening (chats-never-get-stuck). The chat that got stuck: an old note about
 * a finished helper, sent just after the conversation loaded, was taken for a
 * turn the agent had started by itself, and the human's message waited behind
 * it for good.
 */

let ctx: AppCtx
let featureId: string
let fake: FakeAcp
let host: AgentHost

beforeEach(async () => {
  ctx = await makeTestCtx()
  ctx.config.model = 'claude-opus-5-5'
  featureId = seedFeature(ctx, seedProject(ctx).id).id
})

afterEach(async () => {
  await host?.stopAll('shutdown')
})

function setup(script: FakeScript = {}, deps: Partial<AgentHostDeps> = {}): void {
  fake = createFakeAcp(script)
  host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, idleMs: 60_000, ...deps })
}

function thread(ccSessionId?: string): string {
  const row = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' })
  if (ccSessionId) markSessionLive(ctx, row.id, { ccSessionId })
  return row.id
}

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
const turnsStarted = (n: number) => (events: ThreadEvent[]) => events.filter((e) => e.type === 'turn_started').length >= n
const selfStarted = (events: ThreadEvent[]) => events.filter((e) => e.type === 'turn_started' && e.source === 'agent')
const said = () =>
  fake.processes.flatMap((p) => p.received.filter((r) => r.method === 'session/prompt').map((r) => (r.params as { prompt: { text?: string }[] }).prompt[0].text))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const helperDone = { sessionUpdate: 'subagent_update', sessionId: 'old-helper', title: 'Explore', description: 'Map the code', state: { state: 'idle', stopReason: 'end_turn' } } as acp.SessionUpdate
const helperRuns = { ...helperDone, sessionId: 'new-helper', state: { state: 'running' } } as acp.SessionUpdate
const text: acp.SessionUpdate = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'By the way.' } }

/** Hand the host an update `ticks` microtasks after a process goes running, which no message over the wire can time. */
function rightAfterRunning(update: acp.SessionUpdate, ticks: number): Partial<AgentHostDeps> {
  return {
    lifecycle: {
      started: (row) => {
        const inside = host as unknown as { threads: Map<string, unknown>; onUpdate: (t: unknown, sessionId: string, u: acp.SessionUpdate) => void }
        const deliver = () => inside.onUpdate(inside.threads.get(row.id), row.ccSessionId!, update)
        let at = Promise.resolve()
        for (let n = 1; n < ticks; n++) at = at.then(() => {})
        void at.then(deliver)
      },
    },
  }
}

describe('a message that starts its agent', () => {
  for (const [what, update] of [['an old note about a helper', helperDone], ['something the agent says by itself', text]] as const) {
    it(`goes to the agent though ${what} arrives the moment the process runs`, async () => {
      for (const ticks of [1, 2, 3, 4, 5]) {
        setup({}, rightAfterRunning(update, ticks))
        const id = thread(`cc-${ticks}`)
        await host.prompt(id, { text: 'Hello' }, { source: 'human' })
        const events = await logUntil(id, turnsEnded(1))
        expect(selfStarted(events)).toEqual([])
        expect(said()).toEqual(['Hello'])
        await host.stopAll('idle')
      }
    })
  }

  it('is kept for the next start when the process never finishes opening, and the chat says so', async () => {
    setup({ hangLoad: true }, { startLimitMs: 40 })
    const id = thread('cc-old')
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('still opening') })
    expect(foldThread(events).state).toBe('idle')

    fake.script.hangLoad = false
    await host.prompt(id, { text: 'Still there?' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    expect(said()).toEqual(['Hello\n\nStill there?'])
  })
})

describe('a turn the agent starts by itself', () => {
  /** A chat whose first turn is over, and that turn's hand on the wire. */
  async function afterATurn(deps: Partial<AgentHostDeps> = {}, script: FakeScript = {}): Promise<{ id: string; later: FakeTurn }> {
    let later!: FakeTurn
    setup({ turn: async (t) => void (later ??= t), ...script }, deps)
    const id = thread()
    await host.prompt(id, { text: 'Hi' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    return { id, later }
  }

  it('is not opened by a note that a helper finished, and the chat stays idle', async () => {
    const { id, later } = await afterATurn()
    await later.update(helperDone)
    const events = await logUntil(id, (e) => e.some((x) => x.type === 'subagent'))
    expect(selfStarted(events)).toEqual([])
    expect(foldThread(events).state).toBe('idle')
  })

  it('is opened by a helper that starts', async () => {
    const { id, later } = await afterATurn()
    await later.update(helperRuns)
    expect(selfStarted(await logUntil(id, turnsStarted(2)))).toHaveLength(1)
  })

  for (const steering of [true, false]) {
    it(`gives way at once to a message from the human (steering: ${steering})`, async () => {
      const { id, later } = await afterATurn({}, { steering })
      await later.say('The build finished.')
      await logUntil(id, turnsStarted(2))
      // No "session went idle" ever comes.
      await host.prompt(id, { text: 'What now?' }, { source: 'human' })
      const events = await logUntil(id, turnsEnded(3))
      expect(said()).toEqual(['Hi', 'What now?'])
      expect(events.filter((e) => e.type === 'turn_ended').map((e) => e.reason)).toEqual(['end_turn', 'end_turn', 'end_turn'])
    })
  }

  it('leaves its command running when it gives way, and the next turn waits for that command', async () => {
    const answer = new Promise<void>(() => {})
    let turns = 0
    const { id, later } = await afterATurn({ stallBounds: () => ({ silenceMs: 40, commandMs: 60_000, killGraceMs: 30, sinceOutput: true }) })
    fake.script.turn = () => (turns++ === 0 ? answer : Promise.resolve())
    await later.update({ sessionUpdate: 'tool_call', toolCallId: 'b1', title: 'sleep 75', kind: 'execute', status: 'in_progress' })
    await logUntil(id, turnsStarted(2))
    await host.prompt(id, { text: 'What now?' }, { source: 'human' })
    await logUntil(id, turnsStarted(3))
    await wait(150)
    const events = readThreadEvents(id)
    expect(events.filter((e) => e.type === 'turn_ended')).toHaveLength(2)
    expect(events.some((e) => e.type === 'notice')).toBe(false)
    expect(foldThread(events).items.find((x) => x.kind === 'work')).toMatchObject({ steps: [{ calls: [{ title: 'sleep 75', status: 'in_progress' }] }] })
    // Once it is done, silence counts as silence again.
    await later.update({ sessionUpdate: 'tool_call_update', toolCallId: 'b1', status: 'completed' })
    await logUntil(id, (e) => e.some((x) => x.type === 'notice'))
  })

  it('ends once it goes silent, without stopping the agent, and what waited goes', async () => {
    const { id, later } = await afterATurn({ selfTurnStall: { silenceMs: 60, commandMs: 60_000, sinceOutput: true } })
    await later.say('The build finished.')
    await logUntil(id, turnsStarted(2))
    await host.prompt(id, { text: 'Round ended' }, { source: 'runcastle' })
    const events = await logUntil(id, turnsEnded(3))
    expect(said()).toEqual(['Hi', 'Round ended'])
    expect(events.some((e) => e.type === 'notice')).toBe(false)
    expect(fake.last().received.some((r) => r.method === 'session/cancel')).toBe(false)
    // Its next words open a turn again.
    await later.say('One more thing.')
    await logUntil(id, turnsStarted(4))
  })

  it('goes on while a command of its own runs', async () => {
    const { id, later } = await afterATurn({ selfTurnStall: { silenceMs: 30, commandMs: 60_000, sinceOutput: true } })
    await later.update({ sessionUpdate: 'tool_call', toolCallId: 'b1', title: 'bun test', kind: 'execute', status: 'in_progress' })
    await logUntil(id, turnsStarted(2))
    await wait(120)
    expect(readThreadEvents(id).filter((e) => e.type === 'turn_ended')).toHaveLength(1)
    await later.update({ sessionUpdate: 'tool_call_update', toolCallId: 'b1', status: 'completed' })
    await logUntil(id, turnsEnded(2))
  })
})

describe("a chat's turn that hangs", () => {
  const bounds = (over: Partial<ReturnType<NonNullable<AgentHostDeps['stallBounds']>>> = {}) => ({
    stallBounds: () => ({ silenceMs: 50, commandMs: 60_000, killGraceMs: 30, sinceOutput: true, ...over }),
  })
  const never = () => new Promise<void>(() => {})

  it('starts its agent again with the messages it never read, in order', async () => {
    const ends: TurnEnding[] = []
    setup(
      { turn: (t) => (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? never() : t.say('Heard.').then(() => undefined)) },
      { ...bounds({ silenceMs: 120 }), lifecycle: { turnEnded: (_row, _source, end) => void ends.push(end) } },
    )
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, turnsStarted(1))
    await host.prompt(id, { text: 'Are you there?' }, { source: 'human' })
    await host.prompt(id, { text: 'Round ended' }, { source: 'runcastle' })
    const events = await logUntil(id, turnsEnded(3))
    expect(events.filter((e) => e.type === 'turn_ended').map((e) => e.reason)).toEqual(['error', 'end_turn', 'end_turn'])
    expect(fake.processes).toHaveLength(2)
    expect(said()).toEqual(['Start', 'Are you there?', 'Round ended'])
    expect(ends[0]).toMatchObject({ reason: 'error', queued: true })
  })

  it('does not send a message again that the agent worked on from', async () => {
    setup(
      {
        turn: async (t) => {
          if (t.prompt[0].type !== 'text' || t.prompt[0].text !== 'Start') return void (await t.say('Heard.'))
          await t.nextSteer()
          await t.say('On it.')
          await never()
        },
      },
      bounds(),
    )
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, turnsStarted(1))
    await host.prompt(id, { text: 'also this' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    await wait(50)
    expect(fake.processes).toHaveLength(1)
  })

  it('counts a long command from its last word, not from when it began', async () => {
    let finish!: () => void
    const finished = new Promise<void>((r) => (finish = r))
    setup(
      {
        turn: async (t) => {
          await t.update({ sessionUpdate: 'tool_call', toolCallId: 'h1', title: 'Long helper', kind: 'think', status: 'in_progress' })
          for (let n = 0; n < 8; n++) {
            await wait(30)
            await t.send({ sessionUpdate: 'tool_call', toolCallId: `c${n}`, title: 'grep', kind: 'search', status: 'completed' }, 'helper')
          }
          finish()
        },
      },
      bounds({ silenceMs: 20, commandMs: 120 }),
    )
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await finished
    const events = await logUntil(id, turnsEnded(1))
    expect(events.find((e) => e.type === 'turn_ended')).toMatchObject({ reason: 'end_turn' })
  })

  it('is stopped when a command says nothing for too long', async () => {
    setup(
      {
        turn: async (t) => {
          await t.update({ sessionUpdate: 'tool_call', toolCallId: 'h1', title: 'sleep', kind: 'execute', status: 'in_progress' })
          await t.cancelled
          return 'cancelled'
        },
      },
      bounds({ silenceMs: 20, commandMs: 60 }),
    )
    const id = thread()
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    const events = await logUntil(id, turnsEnded(1))
    expect(events.find((e) => e.type === 'turn_ended')).toMatchObject({ reason: 'error', error: expect.stringMatching(/^stalled: no progress/) })
  })
})

describe('messages a process never read', () => {
  it('ride with the next message when the process dies mid-turn', async () => {
    setup({ turn: (t) => (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? new Promise(() => {}) : t.say('Heard.').then(() => undefined)) })
    const id = thread()
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, turnsStarted(1))
    await host.prompt(id, { text: 'Are you there?' }, { source: 'human' })
    await host.prompt(id, { text: 'Round ended' }, { source: 'runcastle' })
    fake.last().crash('')
    await logUntil(id, (e) => e.some((x) => x.type === 'process' && x.state === 'stopped'))
    await host.prompt(id, { text: 'Hello?' }, { source: 'human' })
    await logUntil(id, (e) => e.at(-1)?.type === 'turn_ended')
    expect(said().at(-1)).toBe('Are you there?\n\nRound ended\n\nHello?')
  })

  it('ride with what wakes the chat after a restart', async () => {
    setup({ hangLoad: true })
    const id = thread('cc-old')
    await host.prompt(id, { text: 'Hello' }, { source: 'human' })
    await wait(20)
    await host.stopAll('shutdown')
    // Marked as cut off, so the boot wakes it.
    expect(readThreadEvents(id).at(-1)).toMatchObject({ type: 'process', state: 'stopped', shutdown: true })

    setup()
    await host.prompt(id, { text: 'Carry on' }, { source: 'runcastle' })
    await logUntil(id, turnsEnded(1))
    expect(said()).toEqual(['Hello\n\nCarry on'])
  })
})
