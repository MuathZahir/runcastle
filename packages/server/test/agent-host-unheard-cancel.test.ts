import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { foldThread, type ThreadEvent } from '@runcastle/core'
import type { AppCtx } from '../src/db/types'
import { createSessionRow } from '../src/launcher/sessions'
import { createAgentHost } from '../src/threads/host'
import { readThreadEvents, type AgentHost } from '../src/threads/types'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp } from './support/fake-acp-agent'

/**
 * A turn starts, then takes its folder's snapshot before the agent hears the
 * prompt. A cancel in that gap never reached the agent, which drops a cancel
 * with no prompt running, so the turn worked on regardless; and the stall watch
 * counted the snapshot as the agent's silence. Here the snapshot waits until
 * the test lets it go.
 */
const snapshot = vi.hoisted(() => ({ release: () => {} }))
vi.mock('../src/threads/worktree-changes', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/threads/worktree-changes')>()
  return {
    ...real,
    snapshotWorktree: () => new Promise<null>((r) => (snapshot.release = () => r(null))),
  }
})

let ctx: AppCtx
let featureId: string
let host: AgentHost
let fake: FakeAcp

beforeEach(async () => {
  ctx = await makeTestCtx()
  ctx.config.model = 'claude-opus-5-5'
  featureId = seedFeature(ctx, seedProject(ctx).id).id
})

afterEach(async () => {
  snapshot.release()
  await host?.stopAll('shutdown')
})

async function logUntil(id: string, done: (events: ThreadEvent[]) => boolean, ms = 3000): Promise<ThreadEvent[]> {
  const deadline = Date.now() + ms
  for (;;) {
    const events = readThreadEvents(id)
    if (done(events)) return events
    if (Date.now() > deadline) throw new Error(`never got there: ${events.map((e) => e.type).join(', ')}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const received = (method: string) => fake.processes.flatMap((p) => p.received).filter((r) => r.method === method)

describe('a turn cancelled before its prompt reaches the agent', () => {
  it('ends there, stopped, and the agent never hears the prompt', async () => {
    fake = createFakeAcp({ turn: (t) => t.cancelled.then(() => 'cancelled' as const) })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))

    await host.cancel(id)
    snapshot.release()

    const events = await logUntil(id, (e) => e.some((x) => x.type === 'turn_ended'))
    expect(events.filter((e) => e.type === 'turn_ended')).toEqual([expect.objectContaining({ reason: 'cancelled' })])
    expect(foldThread(events).items.at(-1)).toMatchObject({ kind: 'stopped' })
    expect(received('session/prompt')).toEqual([])
  })

  it('takes the next prompt as its own turn', async () => {
    fake = createFakeAcp({ turn: async (t) => void (await t.say('Done.')) })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))
    await host.cancel(id)
    snapshot.release()
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_ended'))

    await host.prompt(id, { text: 'Again' }, { source: 'human' })
    snapshot.release()
    const events = await logUntil(id, (e) => e.filter((x) => x.type === 'turn_ended').length === 2)
    expect(events.filter((e) => e.type === 'turn_ended').at(-1)).toMatchObject({ reason: 'end_turn' })
    expect(received('session/prompt')).toHaveLength(1)
  })
})

describe('the stall watch', () => {
  it('starts when the agent hears the prompt, not while the snapshot is taken', async () => {
    fake = createFakeAcp({ turn: async (t) => void (await t.say('Done.')) })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, stallBounds: () => ({ silenceMs: 30, commandMs: 60_000 }) })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))
    // Far past the silence bound, all of it spent on the snapshot.
    await new Promise((r) => setTimeout(r, 150))
    snapshot.release()

    const events = await logUntil(id, (e) => e.some((x) => x.type === 'turn_ended'))
    expect(events.filter((e) => e.type === 'turn_ended')).toEqual([expect.objectContaining({ reason: 'end_turn' })])
    expect(received('session/cancel')).toEqual([])
  })

  it('still cancels an agent that goes silent once it has the prompt', async () => {
    fake = createFakeAcp({ turn: (t) => t.cancelled.then(() => 'cancelled' as const) })
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, stallBounds: () => ({ silenceMs: 30, commandMs: 60_000 }) })
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    await host.prompt(id, { text: 'Go' }, { source: 'human' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))
    snapshot.release()

    const events = await logUntil(id, (e) => e.some((x) => x.type === 'turn_ended'))
    expect(events.filter((e) => e.type === 'turn_ended')).toEqual([expect.objectContaining({ reason: 'error', error: expect.stringMatching(/^stalled: no progress/) })])
    expect(received('session/prompt')).toHaveLength(1)
    expect(received('session/cancel')).toHaveLength(1)
  })
})
