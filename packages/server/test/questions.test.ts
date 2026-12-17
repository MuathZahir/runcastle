import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { foldThread, openQuestions, type PushedQuestion, type ThreadEvent } from '@runcastle/core'
import type { AppCtx } from '../src/db/types'
import { GateError, InvalidInputError } from '../src/errors'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { toolsForAudience, type McpAudience } from '../src/mcp/server'
import { PUSH_QUESTION_DESCRIPTION, toolPushQuestion, toolRemoveQuestion } from '../src/mcp/question-tools'
import { listAfter, listByProject } from '../src/services/events'
import { FEATURE_NEEDS_YOU, NEED_SETTLE_MS, startNeedWatch, type NeedWatch } from '../src/services/need-watch'
import { __resetQuestionPings, questionDeliveryText, questionsTurnEnded, type PushQuestionInput } from '../src/services/questions'
import { setWait, waitOf } from '../src/services/waits'
import { needOf } from '../src/services/feature-need'
import { getFeatureRow } from '../src/services/repo'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { threadNeed, threadQuestions } from '../src/threads/read'
import { readThreadEvents, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp, type FakeScript } from './support/fake-acp-agent'
import { sentPrompts } from './support/thread-launch'

/**
 * Pushed questions (questions-arrive-while-the-agent-works): the two tools,
 * `thread.answerQuestion` and how each answer reaches the agent, and the
 * needs-you rule (decision 5): the chat is marked from the first push, and the
 * human is pinged only when the agent has stopped with questions open.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let projectId: string
let featureId: string
let fake: FakeAcp
let host: AgentHost
let watch: NeedWatch | undefined

function setup(script: FakeScript = {}, withLifecycle = false): void {
  fake = createFakeAcp(script)
  host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, ...(withLifecycle ? { lifecycle: threadLifecycle(ctx) } : {}) })
  setAgentHostForTests(host)
}

beforeEach(async () => {
  ctx = await makeTestCtx()
  ctx.config.model = 'claude-opus-5-5'
  caller = createCallerFactory(appRouter)(ctx)
  projectId = seedProject(ctx).id
  featureId = seedFeature(ctx, projectId).id
  __resetQuestionPings()
  setup()
})

afterEach(async () => {
  watch?.stop()
  watch = undefined
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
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
const turnsEnded = (n: number) => (events: ThreadEvent[]) => events.filter((e) => e.type === 'turn_ended').length >= n
const has = (type: ThreadEvent['type']) => (events: ThreadEvent[]) => events.some((e) => e.type === type)
const settle = () => new Promise((r) => setTimeout(r, NEED_SETTLE_MS * 3))
const methods = () => fake.processes.flatMap((p) => p.received.map((r) => r.method))

/** A lead's chat whose conversation is under way. */
function lead(): string {
  const id = createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id
  markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
  return id
}
/** An orchestrator chat whose conversation is under way. */
function epic(): string {
  const id = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: '/wt' }).id
  markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
  return id
}
const row = (id: string) => getSessionRow(ctx, id)!

const question = (title: string, extra: Partial<PushQuestionInput> = {}): PushQuestionInput => ({
  title,
  question: `${title}?`,
  context: 'A few sentences of **context**.',
  recommendation: { answer: 'Follow the browser locale' },
  ...extra,
})
const push = (id: string, title: string, extra: Partial<PushQuestionInput> = {}): string => toolPushQuestion(ctx, row(id), question(title, extra)).id

describe('push_question and remove_question', () => {
  it('are offered to a lead and an orchestrator, and to nobody else', () => {
    for (const audience of ['chat', 'project'] as McpAudience[]) {
      expect(toolsForAudience(audience)).toEqual(expect.arrayContaining(['push_question', 'remove_question']))
    }
    for (const audience of ['worker', 'review', 'side', 'scenario-worker', 'fix-drive-worker'] as McpAudience[]) {
      expect(toolsForAudience(audience), audience).not.toContain('push_question')
      expect(toolsForAudience(audience), audience).not.toContain('remove_question')
    }
  })

  it('teaches the protocol in the tool’s own description', () => {
    for (const phrase of ['one question per call', 'keep working', 'do not hang on', 'in any order', 'skips or changed answers', 'End your turn', 'wait_for_you', 'stand alone', 'never point back at the chat']) {
      expect(PUSH_QUESTION_DESCRIPTION).toContain(phrase)
    }
  })

  it('logs the question, returns its id and how many are open, and shows nothing in the transcript', () => {
    const id = lead()
    const first = toolPushQuestion(ctx, row(id), question('Page size'))
    const second = toolPushQuestion(ctx, row(id), question('Pictures', { options: [{ label: 'Keep' }, { label: 'Drop', description: 'Smaller file' }], recommendation: { answer: 'Keep' } }))
    expect(first).toEqual({ id: expect.stringMatching(/^q_/), open: 1 })
    expect(second.open).toBe(2)
    const questions = threadQuestions(id)
    expect(questions.map((q) => q.title)).toEqual(['Page size', 'Pictures'])
    expect(questions[0]).toMatchObject({ question: 'Page size?', context: 'A few sentences of **context**.', pick: { answer: 'Follow the browser locale' } })
    expect(questions[1].options).toEqual([{ label: 'Keep' }, { label: 'Drop', description: 'Smaller file' }])
    expect(foldThread(readThreadEvents(id)).items).toEqual([])
  })

  it('refuses a worker, and any session that is neither a lead nor an orchestrator', () => {
    const worker = createSessionRow(ctx, { featureId, kind: 'worker', worktreePath: '/wt' })
    expect(() => toolPushQuestion(ctx, worker, question('Page size'))).toThrow(GateError)
    expect(() => toolRemoveQuestion(ctx, worker, { id: 'q_x', reason: 'r' })).toThrow(GateError)
  })

  it('validates the title, the question, the recommendation and the options', () => {
    const session = row(lead())
    const refused = (extra: Partial<PushQuestionInput>, title = 'Page size') => expect(() => toolPushQuestion(ctx, session, question(title, extra))).toThrow(InvalidInputError)
    refused({}, '  ')
    refused({}, 'x'.repeat(61))
    refused({ question: ' ' })
    refused({ recommendation: { answer: ' ' } })
    refused({ options: [{ label: 'A4' }], recommendation: { answer: 'A4' } })
    refused({ options: ['a', 'b', 'c', 'd', 'e', 'f'].map((label) => ({ label })), recommendation: { answer: 'a' } })
    refused({ options: [{ label: 'A4' }, { label: 'A4' }], recommendation: { answer: 'A4' } })
    // With options, the pick is one of them.
    refused({ options: [{ label: 'A4' }, { label: 'Letter' }], recommendation: { answer: 'Legal' } })
    expect(threadQuestions(session.id)).toEqual([])
    expect(toolPushQuestion(ctx, session, question('x'.repeat(60))).open).toBe(1)
  })

  it('removes an open question with its reason, as a line in the chat', () => {
    const id = lead()
    const a = push(id, 'Page size')
    const b = push(id, 'Margins')
    expect(toolRemoveQuestion(ctx, row(id), { id: b, reason: 'A4 settles\nthe margins too' })).toEqual({ ok: true, open: 1 })
    expect(threadQuestions(id).map((q) => q.id)).toEqual([a])
    expect(foldThread(readThreadEvents(id)).items).toMatchObject([{ kind: 'question_removed', questionId: b, title: 'Margins', reason: 'A4 settles the margins too' }])
  })

  it('refuses to remove an answered or skipped question, an unknown one, or with no reason', async () => {
    const id = lead()
    const a = push(id, 'Page size')
    const b = push(id, 'Margins')
    await caller.thread.answerQuestion({ threadId: id, questionId: a, answer: { kind: 'pick' } })
    await caller.thread.answerQuestion({ threadId: id, questionId: b, answer: { kind: 'skip' } })
    expect(() => toolRemoveQuestion(ctx, row(id), { id: a, reason: 'r' })).toThrow(/already answered/)
    expect(() => toolRemoveQuestion(ctx, row(id), { id: b, reason: 'r' })).toThrow(/already skipped/)
    expect(() => toolRemoveQuestion(ctx, row(id), { id: 'q_nope', reason: 'r' })).toThrow(InvalidInputError)
    expect(() => toolRemoveQuestion(ctx, row(id), { id: a, reason: '  ' })).toThrow(InvalidInputError)
    expect(threadQuestions(id)).toHaveLength(2)
  })
})

describe('what the agent is told', () => {
  const q: PushedQuestion = { id: 'q_x', title: 'Page size', question: 'Which page size?', pick: { answer: 'Follow the browser locale' } }

  it('says each kind of answer plainly, naming the question', () => {
    expect(questionDeliveryText(q, { kind: 'words', text: 'A4' })).toBe('Answer to your question q_x ("Page size"): A4.')
    expect(questionDeliveryText(q, { kind: 'option', label: 'Letter' })).toBe('Answer to your question q_x ("Page size"): Letter.')
    expect(questionDeliveryText(q, { kind: 'pick' })).toBe('Answer to your question q_x ("Page size"): go with your recommendation ("Follow the browser locale").')
    expect(questionDeliveryText(q, { kind: 'skip' })).toBe('Skipped your question q_x ("Page size"); don\'t wait on it.')
    // The human's own full stop is kept, not doubled.
    expect(questionDeliveryText(q, { kind: 'words', text: 'A4, always.' })).toBe('Answer to your question q_x ("Page size"): A4, always.')
  })

  it('says a changed answer as a change, with what it was', () => {
    expect(questionDeliveryText(q, { kind: 'words', text: 'Refuse over 200 pages' }, { kind: 'words', text: 'Export it anyway, however long the notes turn out to be' })).toBe(
      'Changed answer to your question q_x ("Page size"), was "Export it anyway, however long the note…": Refuse over 200 pages.',
    )
    expect(questionDeliveryText(q, { kind: 'pick' }, { kind: 'skip' })).toBe(
      'Changed answer to your question q_x ("Page size"), was skipped: go with your recommendation ("Follow the browser locale").',
    )
    expect(questionDeliveryText(q, { kind: 'skip' }, { kind: 'pick' })).toBe(
      'Changed answer to your question q_x ("Page size"), was "Follow the browser locale": now skipped; don\'t wait on it.',
    )
  })
})

describe('thread.answerQuestion', () => {
  it('starts a turn of an idle agent with the answer, as the human’s prompt that shows no message', async () => {
    const id = lead()
    const q = push(id, 'Page size')
    expect(await caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'words', text: 'A4' } })).toEqual({ changed: false, delivered: true })
    const events = await logUntil(id, turnsEnded(1))
    const text = `Answer to your question ${q} ("Page size"): A4.`
    expect(sentPrompts(fake)).toEqual([text])
    expect(events.find((e) => e.type === 'prompt')).toMatchObject({ text, source: 'human', display: { question: { id: q } } })
    const view = foldThread(events)
    // The line says it; the words the agent was sent are no bubble of the human's.
    expect(view.items.map((i) => i.kind)).toEqual(['question_answered', 'agent'])
    expect(view.items[0]).toMatchObject({ title: 'Page size', answer: 'A4' })
    // Its only question answered and the turn over, the round clears; a late change is refused.
    expect(view.questions).toEqual([])
    await expect(caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'words', text: 'Letter' } })).rejects.toThrow(/round is over/)
  })

  it('steers the answer into a running turn', async () => {
    setup({
      turn: async (t) => {
        const steer = await t.nextSteer()
        await t.say(`Heard: ${steer[0].type === 'text' ? steer[0].text : ''}`)
      },
    })
    const id = lead()
    const q = push(id, 'Page size')
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'pick' } })
    const events = await logUntil(id, turnsEnded(1))
    const text = `Answer to your question ${q} ("Page size"): go with your recommendation ("Follow the browser locale").`
    expect(events.find((e) => e.type === 'prompt' && e.text === text)).toMatchObject({ steered: true, source: 'human' })
    expect(methods()).toContain('_session/steering')
    expect(methods().filter((m) => m === 'session/prompt')).toHaveLength(1)
    const items = foldThread(events).items
    expect(items.map((i) => i.kind)).toEqual(['user', 'question_answered', 'agent'])
    expect(items.at(-1)).toMatchObject({ text: `Heard: ${text}` })
  })

  it('reaches a runtime that cannot steer (Codex) as its next turn', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    setup({ steering: false, turn: async (t) => void (t.prompt[0].type === 'text' && t.prompt[0].text === 'Start' ? await gate : undefined) })
    const id = lead()
    const q = push(id, 'Pictures')
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('turn_started'))
    await caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'skip' } })
    expect(methods()).not.toContain('_session/steering')
    release()
    await logUntil(id, turnsEnded(2))
    expect(sentPrompts(fake)).toEqual(['Start', `Skipped your question ${q} ("Pictures"); don't wait on it.`])
  })

  it('does nothing for the same answer sent again, and tells a changed one as a change', async () => {
    const id = lead()
    const q = push(id, 'Very long notes')
    push(id, 'Pictures') // stays open, so the round does not clear and the answer can change
    const answer = { kind: 'words' as const, text: 'Export it anyway' }
    await caller.thread.answerQuestion({ threadId: id, questionId: q, answer })
    await logUntil(id, turnsEnded(1))
    expect(await caller.thread.answerQuestion({ threadId: id, questionId: q, answer })).toEqual({ changed: false, delivered: false })
    expect(readThreadEvents(id).filter((e) => e.type === 'question_answered')).toHaveLength(1)
    expect(await caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'words', text: 'Refuse over 200 pages' } })).toEqual({ changed: true, delivered: true })
    const events = await logUntil(id, turnsEnded(2))
    expect(sentPrompts(fake)).toEqual([
      `Answer to your question ${q} ("Very long notes"): Export it anyway.`,
      `Changed answer to your question ${q} ("Very long notes"), was "Export it anyway": Refuse over 200 pages.`,
    ])
    expect(events.findLast((e) => e.type === 'question_answered')).toMatchObject({ changed: true })
    expect(foldThread(events).items.filter((i) => i.kind === 'question_answered')).toMatchObject([{ answer: 'Export it anyway' }, { answer: 'Refuse over 200 pages', changed: true }])
  })

  it('refuses a removed question, an unknown one, and a choice the question does not offer', async () => {
    const id = lead()
    const gone = push(id, 'Margins')
    const choice = push(id, 'Pictures', { options: [{ label: 'Keep' }, { label: 'Drop' }], recommendation: { answer: 'Keep' } })
    toolRemoveQuestion(ctx, row(id), { id: gone, reason: 'settled' })
    await expect(caller.thread.answerQuestion({ threadId: id, questionId: gone, answer: { kind: 'pick' } })).rejects.toThrow(/is gone/)
    await expect(caller.thread.answerQuestion({ threadId: id, questionId: 'q_nope', answer: { kind: 'pick' } })).rejects.toThrow(/is gone/)
    await expect(caller.thread.answerQuestion({ threadId: id, questionId: choice, answer: { kind: 'option', label: 'Blur' } })).rejects.toThrow(/not one of/)
    await expect(caller.thread.answerQuestion({ threadId: id, questionId: choice, answer: { kind: 'words', text: '   ' } })).rejects.toThrow()
    expect(readThreadEvents(id).some((e) => e.type === 'question_answered' || e.type === 'prompt')).toBe(false)
  })

  it('answers the agent’s wait_for_you too, as any message of the human’s does', async () => {
    setup({}, true)
    const id = epic()
    const q = push(id, 'Page size')
    setWait(ctx, id, 'Try the drive')
    await caller.thread.answerQuestion({ threadId: id, questionId: q, answer: { kind: 'pick' } })
    expect(waitOf(ctx, id)).toBeNull()
    await logUntil(id, turnsEnded(1))
  })
})

describe('needs you for pushed questions (decision 5)', () => {
  const pings = () => listByProject(ctx, projectId).filter((e) => e.type === FEATURE_NEEDS_YOU)

  it("marks the lead's feature with the count until none is open", () => {
    setup()
    const id = lead()
    const a = push(id, 'Page size')
    push(id, 'Pictures')
    expect(needOf(ctx, getFeatureRow(ctx, featureId))).toMatchObject({ why: '2 questions', threadId: id, quiet: true })
    toolRemoveQuestion(ctx, row(id), { id: a, reason: 'Answered elsewhere.' })
    expect(needOf(ctx, getFeatureRow(ctx, featureId))).toMatchObject({ why: '1 question' })
  })

  it('marks the chat with the count from the first push, and pings nobody while the agent works', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let id = ''
    setup(
      {
        turn: async () => {
          push(id, 'Page size')
          push(id, 'Pictures')
          await gate
        },
      },
      true,
    )
    id = epic()
    watch = startNeedWatch(ctx)
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, has('question_pushed'))
    await settle()
    expect(threadNeed(ctx, row(id))).toMatchObject({ why: '2 questions', threadId: id, by: 'agent', quiet: true })
    expect(pings()).toHaveLength(0)
    // The agent stops with both open: the one ping.
    release()
    await logUntil(id, turnsEnded(1))
    await settle()
    expect(pings().map((e) => e.data)).toEqual([{ why: '2 questions', threadId: id, by: 'agent', featureId: null }])
  })

  it('does not ping again when the agent stops with no newer question open, and does for a new one', async () => {
    let id = ''
    let turn = 0
    setup(
      {
        turn: async () => {
          turn++
          if (turn === 1) {
            push(id, 'Page size')
            push(id, 'Pictures')
          }
          if (turn === 3) push(id, 'Fonts')
        },
      },
      true,
    )
    id = epic()
    watch = startNeedWatch(ctx)
    await host.prompt(id, { text: 'Start' }, { source: 'human' })
    await logUntil(id, turnsEnded(1))
    await settle()
    expect(pings()).toHaveLength(1)
    // One answered: the agent goes round and stops with the other still open. No new question, no ping.
    const [first, second] = threadQuestions(id)
    await caller.thread.answerQuestion({ threadId: id, questionId: first.id, answer: { kind: 'pick' } })
    await logUntil(id, turnsEnded(2))
    await settle()
    expect(threadNeed(ctx, row(id))).toMatchObject({ why: '1 question', quiet: true })
    expect(pings()).toHaveLength(1)
    // It pushes another in its next turn, and stops: that one pings.
    await caller.thread.answerQuestion({ threadId: id, questionId: first.id, answer: { kind: 'words', text: 'A4' } })
    await logUntil(id, turnsEnded(3))
    await settle()
    expect(openQuestions(threadQuestions(id)).map((q) => q.title)).toEqual([second.title, 'Fonts'])
    expect(pings().map((e) => (e.data as { why: string }).why)).toEqual(['2 questions', '2 questions'])
  })

  it('needs nothing once every question is answered, skipped or removed', async () => {
    const id = lead()
    const [a, b, c] = [push(id, 'A'), push(id, 'B'), push(id, 'C')]
    expect(threadNeed(ctx, row(id))).toMatchObject({ why: '3 questions' })
    await caller.thread.answerQuestion({ threadId: id, questionId: a, answer: { kind: 'pick' } })
    await caller.thread.answerQuestion({ threadId: id, questionId: b, answer: { kind: 'skip' } })
    toolRemoveQuestion(ctx, row(id), { id: c, reason: 'settled' })
    expect(threadNeed(ctx, row(id))).toBeNull()
    await logUntil(id, turnsEnded(2))
  })

  it('pings for a lead on its feature, never for a turn that carries on or one the human stopped', () => {
    const id = lead()
    push(id, 'Page size')
    expect(questionsTurnEnded(ctx, row(id), { reason: 'end_turn', queued: true })).toBe(false)
    expect(questionsTurnEnded(ctx, row(id), { reason: 'cancelled' })).toBe(false)
    expect(questionsTurnEnded(ctx, row(id), { reason: 'end_turn' })).toBe(true)
    expect(questionsTurnEnded(ctx, row(id), { reason: 'end_turn' })).toBe(false)
    expect(listAfter(ctx, featureId).filter((e) => e.type === FEATURE_NEEDS_YOU).map((e) => e.data)).toEqual([{ why: '1 question', threadId: id, by: 'agent', featureId }])
  })

  it('keeps a wait_for_you pinging as before, and does not ping it twice when a question covering it is removed', async () => {
    const id = lead()
    watch = startNeedWatch(ctx)
    setWait(ctx, id, 'Try the drive')
    await settle()
    const featurePings = () => listAfter(ctx, featureId).filter((e) => e.type === FEATURE_NEEDS_YOU)
    expect(featurePings().map((e) => (e.data as { why: string }).why)).toEqual(['Try the drive'])
    await new Promise((r) => setTimeout(r, 2))
    const q = push(id, 'Page size')
    await settle()
    expect(threadNeed(ctx, row(id))).toMatchObject({ why: '1 question' })
    toolRemoveQuestion(ctx, row(id), { id: q, reason: 'settled' })
    await settle()
    expect(threadNeed(ctx, row(id))).toMatchObject({ why: 'Try the drive' })
    expect(featurePings()).toHaveLength(1)
  })
})
