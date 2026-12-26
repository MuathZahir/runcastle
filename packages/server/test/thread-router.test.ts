import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { foldThread, type SessionRow, type ThreadEvent, type ThreadEventBody } from '@runcastle/core'
import { features, sessions, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import {
  createSessionRow,
  getSessionRow,
  markAwaitingInput,
  markSessionEnded,
  markSessionLive,
  setThreadPurpose,
} from '../src/launcher/sessions'
import { acpLaunchInput } from '../src/threads/launch'
import threadsApp from '../src/routes/threads'
import { subscribeLive } from '../src/services/bus'
import { setWait } from '../src/services/waits'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { appendThreadEvent, readThreadEvents, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp } from './support/fake-acp-agent'

/**
 * The thread router (chat-as-web-components ticket 1) through the caller, with
 * a fake ACP agent behind the host: list, view, events, send, stop, answer, a
 * terminal-era conversation read back from its transcript, and a sent image
 * served back over HTTP.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let projectId: string
let featureId: string
let fake: FakeAcp
let host: AgentHost

beforeEach(async () => {
  ctx = await makeTestCtx()
  // Chats start on the model the fake agent runs on: one it does not list is what the chat says it runs on (fable-5-2-in-the-model-picker).
  ctx.config.model = 'claude-opus-5-5'
  caller = createCallerFactory(appRouter)(ctx)
  projectId = seedProject(ctx).id
  featureId = seedFeature(ctx, projectId).id
  fake = createFakeAcp()
  host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
})

const tempDirs: string[] = []

afterEach(async () => {
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function logUntil(id: string, done: (events: ThreadEvent[]) => boolean): Promise<ThreadEvent[]> {
  const deadline = Date.now() + 3000
  for (;;) {
    const events = readThreadEvents(id)
    if (done(events)) return events
    if (Date.now() > deadline) throw new Error(`log never got there: ${events.map((e) => e.type).join(', ')}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}
const turnEnded = (events: ThreadEvent[]) => events.some((e) => e.type === 'turn_ended')

/** A thread whose conversation is under way, so a send is just the human's message. */
function chat(kind: 'chat' | 'side' | 'scenario' | 'drive-fix' = 'chat'): string {
  const id = createSessionRow(ctx, { featureId, kind, worktreePath: '/wt' }).id
  markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
  return id
}

/**
 * A conversation from before threads had logs: a row per relaunch, one Claude
 * transcript. An answer of `null` is a prompt that got none. With
 * `newestUnrecorded` the newest relaunch never recorded the transcript's path.
 */
function terminalEra(
  ccSessionId: string,
  turns: [string, string | null][],
  opts: { kind?: 'chat' | 'side' | 'project'; newestUnrecorded?: boolean } = {},
): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'runcastle-transcript-'))
  tempDirs.push(dir)
  const path = join(dir, `${ccSessionId}.jsonl`)
  writeFileSync(
    path,
    turns
      .flatMap(([said, answered]) => [
        JSON.stringify({ type: 'user', message: { role: 'user', content: said } }),
        ...(answered === null ? [] : [JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: answered }] } })]),
      ])
      .join('\n'),
  )
  const kind = opts.kind ?? 'chat'
  const scope = kind === 'project' ? { projectId } : { featureId }
  return [0, 1].map((n) => {
    const row = createSessionRow(ctx, { ...scope, kind, worktreePath: '/wt' })
    markSessionLive(ctx, row.id, { ccSessionId, ...(n === 1 && opts.newestUnrecorded ? {} : { transcriptPath: path }) })
    markSessionEnded(ctx, row.id)
    return row.id
  })
}

describe('thread router', () => {
  it('sends, and reads the thread back as events and as a view', async () => {
    const id = chat()
    const { promptId } = await caller.thread.send({ threadId: id, text: 'Hello there' })
    await logUntil(id, turnEnded)
    const { events } = await caller.thread.events({ threadId: id })
    expect(events[0]).toMatchObject({ type: 'prompt', id: promptId, text: 'Hello there', source: 'human' })
    const after = await caller.thread.events({ threadId: id, after: events[2].i })
    expect(after.events.map((e) => e.i)).toEqual(events.slice(3).map((e) => e.i))
    const view = await caller.thread.view({ threadId: id })
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'agent'])
    expect(view.state).toBe('idle')
    expect(view.model).toMatchObject({ label: 'Opus 5.5' })
  })

  it('stops a running turn and answers an open ask', async () => {
    fake.script.turn = async (t) => {
      if (t.prompt[0].type === 'text' && t.prompt[0].text === 'ask') {
        await t.ask([{ header: 'Runner', question: 'Which test runner?', options: ['bun', 'vitest'] }])
        return
      }
      await t.cancelled
      return 'cancelled'
    }
    const id = chat()
    await caller.thread.send({ threadId: id, text: 'long' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))
    expect(await caller.thread.stop({ threadId: id })).toEqual({ ok: true })
    await logUntil(id, turnEnded)

    await caller.thread.send({ threadId: id, text: 'ask' })
    await logUntil(id, (e) => e.some((x) => x.type === 'ask'))
    const { ask } = await caller.thread.view({ threadId: id })
    expect(await caller.thread.answer({ threadId: id, askId: ask!.id, answer: { kind: 'question', answers: { 'Which test runner?': 'bun' } } })).toEqual({ ok: true })
    const events = await logUntil(id, (e) => e.filter((x) => x.type === 'turn_ended').length === 2)
    expect(events.find((e) => e.type === 'ask_resolved')).toMatchObject({ lines: [{ what: 'Runner:', answer: 'bun' }] })
    await expect(caller.thread.answer({ threadId: id, askId: ask!.id, answer: { kind: 'question', answers: { 'Which test runner?': 'bun' } } })).rejects.toThrow(/not open/)
  })

  it('refuses an unknown thread', async () => {
    await expect(caller.thread.view({ threadId: 'sess_nope' })).rejects.toThrow(/no thread/)
    await expect(caller.thread.send({ threadId: 'sess_nope', text: 'hi' })).rejects.toThrow(/no thread/)
    await expect(caller.thread.stop({ threadId: 'sess_nope' })).rejects.toThrow(/no thread/)
  })

  it('lists the feature threads newest first, with roles, titles and state', async () => {
    const scenario = chat('scenario')
    const main = chat()
    await caller.thread.send({ threadId: main, text: 'Fix the login page' })
    await logUntil(main, turnEnded)
    const list = await caller.thread.list({ featureId })
    expect(list.map((t) => [t.id, t.role])).toEqual([
      [main, 'main'],
      [scenario, 'old-drive-chat'],
    ])
    expect(list[0]).toMatchObject({ title: 'Fix the login page', state: 'idle', runtime: 'claude-code' })
    expect(list[0]).not.toHaveProperty('readOnlyTranscript')
    // When each was started, for the sidebar's order (threads-in-the-sidebar
    // decision 3): the scenario chat was opened before the main chat.
    expect(list[1]!.createdAt).toBeGreaterThan(0)
    expect(list[1]!.createdAt).toBeLessThanOrEqual(list[0]!.createdAt)
    expect(list[0]!.createdAt).toBeLessThan(list[0]!.updatedAt + 1)
    expect(await caller.thread.list({ projectId })).toEqual([])
  })

  it('reads old drive-fix and scenario chats back as old drive chats, and takes no message for them', async () => {
    const fix = chat('drive-fix')
    const scenario = chat('scenario')
    const list = await caller.thread.list({ featureId })
    expect(list.map((t) => [t.id, t.role]).sort()).toEqual([
      [fix, 'old-drive-chat'],
      [scenario, 'old-drive-chat'],
    ].sort())
    for (const threadId of [fix, scenario]) {
      await expect(caller.thread.send({ threadId, text: 'hi' })).rejects.toThrow(/old drive chat/)
    }
    await expect(acpLaunchInput(ctx, getSessionRow(ctx, fix) as SessionRow)).rejects.toThrow(/old drive chat/)
  })

  // needs-you decision 6: a question mark after a plan card is no need; only the chat's own wait_for_you is.
  it('lists an orchestrator chat that ended on a question after a plan card as idle, needing nobody', async () => {
    const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' })
    const quiet = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' })
    for (const id of [row.id, quiet.id]) {
      appendThreadEvent(id, { type: 'prompt', id: 'p', text: 'run it for me', source: 'human' })
      appendThreadEvent(id, { type: 'turn_started' })
      appendThreadEvent(id, { type: 'plan_shown', featureId })
      appendThreadEvent(id, { type: 'agent_text', messageId: 'm', text: id === row.id ? 'Approve this plan?' : 'Plan posted; building now.' })
      appendThreadEvent(id, { type: 'turn_ended', reason: 'end_turn' })
    }
    const list = await caller.thread.list({ projectId })
    for (const id of [row.id, quiet.id]) expect(list.find((t) => t.id === id)).toMatchObject({ state: 'idle', need: null })
    setWait(ctx, row.id, 'Approve this plan?')
    expect((await caller.thread.list({ projectId })).find((t) => t.id === row.id)).toMatchObject({
      state: 'idle',
      need: { why: 'Approve this plan?', threadId: row.id, by: 'agent' },
    })
  })

  // decision 14: a thread is named by what it is about, never by its kind.
  it('names each thread by its rename, its generated title, its first message, or New chat', async () => {
    const thread = (log: ThreadEventBody[]): string => {
      const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' })
      for (const body of log) appendThreadEvent(row.id, body)
      return row.id
    }
    const briefing: ThreadEventBody = { type: 'prompt', id: 'k', text: 'You are the orchestrator…', source: 'runcastle' }
    const empty = thread([])
    const firstMessage = thread([
      briefing,
      { type: 'title', title: 'Runcastle project session' },
      { type: 'prompt', id: 'p', text: 'A notes  inbox\nfor the project', source: 'human' },
    ])
    const generated = thread([
      { type: 'prompt', id: 'p', text: 'add dark mode', source: 'human' },
      { type: 'title', title: 'Dark mode for the app' },
    ])
    const renamed = thread([{ type: 'prompt', id: 'p', text: 'whatever', source: 'human' }])
    await caller.thread.rename({ threadId: renamed, title: 'Journal audit' })
    // Runcastle's words reached the conversation later, or rode unseen with a prompt: an Orchestrator
    // chat still takes the generated title (the-sidebar-shows-only-active-threads decision 5).
    const wokenLater = thread([
      { type: 'prompt', id: 'p', text: 'Audit the journal', source: 'human' },
      { type: 'prompt', id: 'w', text: '[runcastle] The round ended.', source: 'runcastle' },
      { type: 'title', title: 'The journal audit' },
    ])
    const briefedUnseen = thread([
      { type: 'prompt', id: 'p', text: 'Pick up the release', source: 'human' },
      { type: 'briefed' },
      { type: 'title', title: 'Picking up the release' },
    ])

    const names = Object.fromEntries((await caller.thread.list({ projectId })).map((t) => [t.id, t.title]))
    expect(names).toEqual({
      [empty]: 'New chat',
      [firstMessage]: 'A notes inbox for the project',
      [generated]: 'Dark mode for the app',
      [renamed]: 'Journal audit',
      [wokenLater]: 'The journal audit',
      [briefedUnseen]: 'Picking up the release',
    })
  })

  it('names a resumed chat by the human’s message when its opening rode with it, never by the title made of it', async () => {
    host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, lifecycle: { opening: () => '[runcastle] Feature status: Talking with you.' } })
    setAgentHostForTests(host)
    fake.script.turn = async (t) => {
      await t.update({ sessionUpdate: 'session_info_update', title: 'Runcastle feature session' })
    }
    const id = chat()
    await caller.thread.send({ threadId: id, text: 'Where were we on the login page?' })
    await logUntil(id, turnEnded)

    const sent = fake.last().received.find((r) => r.method === 'session/prompt')!.params as { prompt: { text: string }[] }
    expect(sent.prompt[0].text).toContain('Feature status: Talking with you.')
    expect((await caller.thread.list({ featureId }))[0]).toMatchObject({ id, title: 'Where were we on the login page?' })
    expect(getSessionRow(ctx, id)?.title ?? null).toBeNull()
  })

  // decision 12 merges the opening into the first prompt: a title the runtime made of it names runcastle's words.
  it('names a merged-opening thread by the human first message, never by the title made of the opening', async () => {
    const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' })
    markSessionLive(ctx, row.id, { ccSessionId: `acp-${row.id}` })
    fake.script.turn = async (t) => {
      await t.update({ sessionUpdate: 'session_info_update', title: 'Runcastle project skill session' })
    }
    await host.prompt(row.id, { text: 'You are the orchestrator…' }, { source: 'runcastle', hold: true })
    await caller.thread.send({ threadId: row.id, text: 'Tidy the release notes' })
    await logUntil(row.id, (e) => e.some((x) => x.type === 'title'))
    await logUntil(row.id, turnEnded)

    expect((await caller.thread.list({ projectId }))[0]).toMatchObject({ id: row.id, title: 'Tidy the release notes' })
    // Never stored on the row, where it would read as the human's rename.
    expect(getSessionRow(ctx, row.id)?.title ?? null).toBeNull()
  })

  it('names a thread no human has spoken in by what it is doing', async () => {
    const thread = (kind: 'chat' | 'scenario' | 'drive-fix', purpose?: 'self-plan'): string => {
      const row = createSessionRow(ctx, { featureId, kind, worktreePath: '/wt', ...(purpose ? { purpose } : {}) })
      appendThreadEvent(row.id, { type: 'prompt', id: 'k', text: 'Proceed with your task…', source: 'runcastle' })
      appendThreadEvent(row.id, { type: 'title', title: 'Runcastle feature session' })
      return row.id
    }
    const selfPlan = thread('chat', 'self-plan')
    const scenario = thread('scenario')
    const fix = thread('drive-fix')
    const started = thread('chat')

    const names = async () => Object.fromEntries((await caller.thread.list({ featureId })).map((t) => [t.id, t.title]))
    expect(await names()).toEqual({
      [selfPlan]: 'Planning automatically',
      [scenario]: 'Scenario: writing scenarios',
      [fix]: 'Fix: the test drive',
      // A feature's main chat only runcastle has spoken in is named after the feature.
      [started]: 'Demo feature',
    })

    // The planning run is over (finished or stopped): the purpose goes, and with it "Planning automatically".
    setThreadPurpose(ctx, selfPlan, null)
    expect((await names())[selfPlan]).toBe('Demo feature')
    // Once the human writes, the first message names it.
    appendThreadEvent(selfPlan, { type: 'prompt', id: 'p', text: 'Split the plan in two', source: 'human' })
    expect((await names())[selfPlan]).toBe('Split the plan in two')
  })

  it('names a feature main chat nothing has been said in yet after the feature', async () => {
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    expect(await caller.thread.list({ featureId })).toEqual([expect.objectContaining({ id, title: 'Demo feature' })])
  })

  it("shows the human's rename at once, over a thread runcastle opened and the runtime titled", async () => {
    const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
    appendThreadEvent(id, { type: 'prompt', id: 'k', text: 'Proceed with your task…', source: 'runcastle' })
    appendThreadEvent(id, { type: 'prompt', id: 'p', text: 'Fix the login page', source: 'human' })
    appendThreadEvent(id, { type: 'title', title: 'Runcastle feature session' })
    await caller.thread.rename({ threadId: id, title: 'Login rework' })
    // A title the runtime generates later does not take the name back.
    appendThreadEvent(id, { type: 'title', title: 'Login page fixes' })

    expect((await caller.thread.list({ featureId }))[0]).toMatchObject({ id, title: 'Login rework' })
  })

  it('reads a terminal-era conversation back from its transcript, listed once with readOnlyTranscript', async () => {
    const [older, newer] = terminalEra('cc-conv', [
      ['Make the header blue', 'Done, it is blue.'],
      ['And bold', 'Bold too.'],
    ])
    const list = await caller.thread.list({ featureId })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: newer, title: 'Make the header blue', readOnlyTranscript: true, state: 'idle' })
    expect(list.some((t) => t.id === older)).toBe(false)

    const { events } = await caller.thread.events({ threadId: newer })
    expect(events.map((e) => e.type)).toEqual(['prompt', 'turn_started', 'agent_text', 'turn_ended', 'prompt', 'turn_started', 'agent_text', 'turn_ended'])
    expect(events.map((e) => e.i)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect((await caller.thread.events({ threadId: newer, after: 3 })).events[0]).toMatchObject({ i: 4, type: 'prompt', text: 'And bold' })
    const view = await caller.thread.view({ threadId: newer })
    expect(view.items.map((i) => (i.kind === 'user' || i.kind === 'agent' ? `${i.kind}:${i.text}` : i.kind))).toEqual([
      'user:Make the header blue',
      'agent:Done, it is blue.',
      'user:And bold',
      'agent:Bold too.',
    ])
  })

  it.each(['project', 'side'] as const)('reads a terminal-era %s conversation back, by its first words, even where its newest row never recorded the transcript', async (kind) => {
    const [, newer] = terminalEra(`cc-${kind}`, [['Set up the env file', 'Done, .env is in place.']], { kind, newestUnrecorded: true })
    const list = await caller.thread.list(kind === 'side' ? { featureId } : { projectId })
    expect(list).toEqual([expect.objectContaining({ id: newer, title: 'Set up the env file', readOnlyTranscript: true })])
    const view = await caller.thread.view({ threadId: newer })
    expect(view.items.map((i) => i.kind)).toEqual(['user', 'agent'])
  })

  it('continues a terminal-era conversation with its history in order, live and after a reload, keeping its name', async () => {
    const [, newer] = terminalEra('cc-continued', [
      ['Make the header blue', 'Done, it is blue.'],
      ['And bold', 'Bold too.'],
    ])
    fake.script.turn = async (t) => {
      await t.update({ sessionUpdate: 'session_info_update', title: 'Runcastle feature session' })
      await t.say('Italic as well.')
    }
    // What a client opened on the thread holds before it is continued.
    const held = (await caller.thread.events({ threadId: newer })).events

    await caller.thread.send({ threadId: newer, text: 'Now italic' })
    await logUntil(newer, (e) => e.filter((x) => x.type === 'turn_ended').length === 3)

    const said = (events: ThreadEvent[]) =>
      foldThread(events).items.map((i) => (i.kind === 'user' || i.kind === 'agent' ? `${i.kind}:${i.text}` : i.kind))
    const history = ['user:Make the header blue', 'agent:Done, it is blue.', 'user:And bold', 'agent:Bold too.', 'user:Now italic', 'agent:Italic as well.']
    // Live: the held turns, then what came after them.
    const live = (await caller.thread.events({ threadId: newer, after: held.at(-1)!.i })).events
    expect(said([...held, ...live]).filter((s) => s.startsWith('user:') || s.startsWith('agent:'))).toEqual(history)
    // After a reload: the whole log, read from the start.
    const reloaded = (await caller.thread.events({ threadId: newer })).events
    expect(reloaded.slice(0, held.length)).toEqual(held)
    expect(reloaded.map((e) => e.i)).toEqual(reloaded.map((_, n) => n))
    expect(said(reloaded).filter((s) => s.startsWith('user:') || s.startsWith('agent:'))).toEqual(history)

    const listed = (await caller.thread.list({ featureId })).find((t) => t.id === newer)
    expect(listed).toMatchObject({ title: 'Make the header blue' })
    expect(listed).not.toHaveProperty('readOnlyTranscript')
    expect(getSessionRow(ctx, newer)?.title ?? null).toBeNull()
  })

  it('reads a terminal-era slash command back as what was typed, and drops the CLI’s own output and caveat', async () => {
    const [, newer] = terminalEra('cc-commands', [
      ['<local-command-caveat>Caveat: The messages below were generated by the user while running local commands.</local-command-caveat>', null],
      ['<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args>sonnet</command-args>', null],
      ['<local-command-stdout>Set model to \u001b[1mSonnet\u001b[22m</local-command-stdout>', null],
      ['<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>', null],
      ['Make the header blue', 'Done, it is blue.'],
    ])
    const view = await caller.thread.view({ threadId: newer })
    expect(view.items.map((i) => (i.kind === 'user' || i.kind === 'agent' ? `${i.kind}:${i.text}` : i.kind))).toEqual([
      'user:/model sonnet',
      'user:/clear',
      'user:Make the header blue',
      'agent:Done, it is blue.',
    ])
  })

  it("reads runcastle's own lines in a transcript as runcastle's, not as the human's", async () => {
    const [, newer] = terminalEra('cc-runcastle-lines', [
      ['[runcastle] Round 1 returned: succeeded', 'Reading the digests.'],
      [
        '<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\n' +
          'Stop hook blocking error from command "Stop": [runcastle] The human pressed Stop.\n</system-reminder>',
        'Stopped.',
      ],
      ['what does [runcastle] mean in the log?', 'It marks our own lines.'],
    ])
    const view = await caller.thread.view({ threadId: newer })
    expect(view.items.filter((i) => i.kind === 'user')).toMatchObject([
      { text: '[runcastle] Round 1 returned: succeeded', from: 'runcastle' },
      { text: '[runcastle] The human pressed Stop.', from: 'runcastle' },
      { text: 'what does [runcastle] mean in the log?' },
    ])
    expect(view.items.filter((i) => i.kind === 'user').at(-1)).not.toHaveProperty('from')
  })

  it('reads a terminal-era conversation whose last prompt got no answer as idle, not starting', async () => {
    const [, newer] = terminalEra('cc-unanswered', [
      ['Make the header blue', 'Done.'],
      ['And bold', null],
    ])
    const view = await caller.thread.view({ threadId: newer })
    expect(view.state).toBe('idle')
    expect(view.items.at(-1)).toMatchObject({ kind: 'user', text: 'And bold' })
    expect(view.items.some((i) => i.kind === 'user' && i.starting)).toBe(false)
  })

  it('stores a sent image, logs its URL, passes it to the agent, and serves it back', async () => {
    const id = chat()
    const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')
    await caller.thread.send({ threadId: id, text: 'Look', images: [{ name: 'crop.png', mimeType: 'image/png', data: png }] })
    const events = await logUntil(id, turnEnded)
    const prompt = events[0] as Extract<ThreadEvent, { type: 'prompt' }>
    expect(prompt.images).toHaveLength(1)
    expect(prompt.images![0]).toMatchObject({ name: 'crop.png', src: expect.stringMatching(new RegExp(`^/api/threads/${id}/images/img_[\\w-]+\\.png$`)) })
    const sent = fake.last().received.find((r) => r.method === 'session/prompt')!.params as { prompt: unknown[] }
    expect(sent.prompt).toEqual([
      { type: 'text', text: 'Look' },
      { type: 'image', data: png, mimeType: 'image/png' },
    ])

    const app = new Hono()
    app.route('/api/threads', threadsApp)
    const res = await app.request(prompt.images![0].src)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(png)
    expect((await app.request(`/api/threads/${id}/images/missing.png`)).status).toBe(404)
    expect((await app.request(`/api/threads/${id}/images/..%2Fthread.jsonl`)).status).toBe(404)
    expect((await app.request(`/api/threads/${id}/images/x.svg`)).status).toBe(404)
  })
})

describe('a feature whose lead replied with work left running (threads-open-fast decisions 1 to 3)', () => {
  const COMMAND = {
    type: 'system',
    subtype: 'background_tasks_changed',
    tasks: [{ task_id: 'b1', task_type: 'local_bash', description: 'bun test' }],
    uuid: '00000000-0000-0000-0000-000000000000',
    session_id: 'acp-session-1',
  }

  /** The lead replies `words` with a command left running. */
  async function replied(words: string): Promise<string> {
    fake.script.turn = async (t) => {
      await t.sdkMessage(COMMAND)
      await t.say(words)
    }
    const id = chat()
    await caller.thread.send({ threadId: id, text: 'Run the tests' })
    await logUntil(id, turnEnded)
    return id
  }

  async function reads() {
    const [row] = await caller.feature.list({ projectId })
    const full = await caller.feature.get({ id: featureId })
    const thread = (await caller.thread.list({ featureId }))[0]
    return { working: [row!.working, full.working], need: [row!.need, full.need], thread: thread!.state }
  }

  it('reads as working in every status, and the chat still reads its turn as over', async () => {
    const id = await replied('The tests are running, and I will commit once they are green.')
    expect(await reads()).toEqual({ working: [true, true], need: [null, null], thread: 'working' })
    expect((await caller.thread.view({ threadId: id })).state).toBe('idle')
  })

  it('needs nobody when the reply ends on a question but the lead called no wait_for_you (needs-you decision 2)', async () => {
    await replied('The server is up. Shall I carry on?')
    expect(await reads()).toEqual({ working: [false, false], need: [null, null], thread: 'idle' })
  })

  it('needs the human while its work still runs once it calls wait_for_you (needs-you decision 18)', async () => {
    const id = await replied('The tests are running.')
    setWait(ctx, id, 'Start round 1?')
    const now = await reads()
    expect(now.working).toEqual([true, true])
    expect(now.need).toEqual([expect.objectContaining({ why: 'Start round 1?', threadId: id }), expect.objectContaining({ why: 'Start round 1?' })])
    expect((await caller.thread.list({ featureId }))[0]?.need).toMatchObject({ why: 'Start round 1?' })
  })
})

describe('a feature whose lead replied (needs-you decision 2)', () => {
  /** What the sidebar and the header each read: `feature.list`'s row and `feature.get`. */
  async function needs(): Promise<unknown[]> {
    const [row] = await caller.feature.list({ projectId })
    const full = await caller.feature.get({ id: featureId })
    return [row!.need, full.need]
  }

  it('needs nobody once the lead answers the human’s message, nor after a wake runcastle sent', async () => {
    const id = chat()
    await caller.thread.send({ threadId: id, text: 'Fix the login page' })
    await logUntil(id, turnEnded)
    expect(await needs()).toEqual([null, null])
    await host.prompt(id, { text: 'Round 2 returned.' }, { source: 'runcastle' })
    await logUntil(id, (e) => e.filter((x) => x.type === 'turn_ended').length === 2)
    expect(await needs()).toEqual([null, null])
  })

  it('reads working while the lead is mid-turn', async () => {
    fake.script.turn = async (t) => {
      await t.cancelled
      return 'cancelled'
    }
    const id = chat()
    await caller.thread.send({ threadId: id, text: 'long' })
    await logUntil(id, (e) => e.some((x) => x.type === 'turn_started'))
    const [row] = await caller.feature.list({ projectId })
    expect(row!.working).toBe(true)
  })
})


describe('ready: the human began typing (the-agent-is-ready-when-you-send)', () => {
  const stopped = (kind: 'chat' | 'side' | 'scenario' | 'drive-fix' = 'chat') => {
    const id = chat(kind)
    markSessionEnded(ctx, id)
    return id
  }

  it('starts the stopped agent, which the next message finds up', async () => {
    const id = stopped()
    expect(await caller.thread.ready({ threadId: id })).toEqual({ ok: true })
    expect(host.startedEarly(id)).toBe(true)
    expect(readThreadEvents(id)).toEqual([])
    expect(await caller.thread.working()).toEqual([])
    await caller.thread.send({ threadId: id, text: 'Hello' })
    await logUntil(id, turnEnded)
    expect(fake.processes).toHaveLength(1)
  })

  it('starts nothing, and refuses nothing, where a message would not help, and starts finished work', async () => {
    const old = (['side', 'scenario', 'drive-fix'] as const).map((kind) => stopped(kind))
    const epic = (values: Partial<typeof sessions.$inferInsert>) => {
      const id = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' }).id
      markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
      markSessionEnded(ctx, id)
      if (Object.keys(values).length) ctx.db.update(sessions).set(values).where(eq(sessions.id, id)).run()
      return id
    }
    const none = [...old, 'no-such-thread']
    for (const threadId of none) expect(await caller.thread.ready({ threadId })).toEqual({ ok: false })
    const lead = stopped()
    ctx.db.update(features).set({ status: 'draft' }).where(eq(features.id, featureId)).run()
    expect(await caller.thread.ready({ threadId: lead })).toEqual({ ok: false })
    expect(fake.processes).toHaveLength(0)
    // What a finished chat's start does to its folder is finished-chats-start-early.test.ts's.
    ctx.db.update(features).set({ status: 'shipped' }).where(eq(features.id, featureId)).run()
    for (const threadId of [lead, epic({ closedAt: 1 }), epic({ archivedAt: 1 })]) expect(await caller.thread.ready({ threadId })).toEqual({ ok: true })
    expect(await caller.thread.ready({ threadId: epic({}) })).toEqual({ ok: true })
  })

  it('leaves a landed or dropped worker with no folder alone, and starts a handed-back one', async () => {
    const worker = (status: 'landed' | 'dropped' | 'handed-back') => {
      const id = createSessionRow(ctx, { featureId, kind: 'worker', worktreePath: '/wt' }).id
      markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
      markSessionEnded(ctx, id)
      const now = Date.now()
      ctx.db
        .insert(workers)
        .values({ id, featureId, projectId, label: status, purpose: 'p', kind: 'on-its-own', model: 'm', runtime: 'claude-code', startedBy: 'lead', status, engine: 'host', featureBranch: 'feature/x', createdAt: now, updatedAt: now })
        .run()
      return id
    }
    expect(await caller.thread.ready({ threadId: worker('landed') })).toEqual({ ok: false })
    expect(await caller.thread.ready({ threadId: worker('dropped') })).toEqual({ ok: false })
    expect(await caller.thread.ready({ threadId: worker('handed-back') })).toEqual({ ok: true })
  })
})
