import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { projects, sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { toolPushQuestion, toolRemoveQuestion } from '../src/mcp/question-tools'
import { __resetQuestionPings } from '../src/services/questions'
import { waitingQuestions } from '../src/services/waiting-questions'
import { chatName } from '../src/threads/chat-name'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import type { AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { makeTestCtx } from './helpers/db'
import { seedFeature, seedProject } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * One queue for every waiting question: `thread.waitingQuestions` lists the
 * open pushed questions of every lead chat and open epic, a project's or every
 * open project's, a chat's questions together and the longest waiting first.
 */

let ctx: AppCtx
let caller: ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>>
let host: AgentHost
let projectId: string
let clock = 1_000_000

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(clock)
  ctx = await makeTestCtx()
  ctx.config.model = 'claude-opus-5-5'
  caller = createCallerFactory(appRouter)(ctx)
  projectId = seedProject(ctx).id
  __resetQuestionPings()
  host = createAgentHost({ ctx, transport: createFakeAcp({}).transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
})

afterEach(async () => {
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  vi.useRealTimers()
})

function live(id: string): string {
  markSessionLive(ctx, id, { ccSessionId: `acp-${id}` })
  return id
}
const lead = (featureId: string) => live(createSessionRow(ctx, { featureId, kind: 'chat', worktreePath: '/wt' }).id)
const epic = (project = projectId) => live(createSessionRow(ctx, { projectId: project, kind: 'project', worktreePath: '/wt' }).id)

/** Push a question one second after the last, so the order is never a tie. */
function push(threadId: string, title: string): string {
  clock += 1000
  vi.setSystemTime(clock)
  return toolPushQuestion(ctx, getSessionRow(ctx, threadId)!, {
    title,
    question: `${title}?`,
    context: 'Some context.',
    recommendation: { answer: 'Yes' },
  }).id
}
/** Titles of `project`'s waiting questions, or of every open project's with `'all'`. */
const titles = (project: string = projectId) => waitingQuestions(ctx, project === 'all' ? undefined : project).map((q) => q.title)

describe('waitingQuestions', () => {
  it('lists the open questions of lead chats and epics, with where each was asked', () => {
    const epicId = epic()
    const feature = seedFeature(ctx, projectId, { slug: 'checkout', title: 'Checkout', chatId: epicId })
    const leadId = lead(feature.id)
    push(epicId, 'Epic one')
    push(leadId, 'Lead one')

    const [fromEpic, fromLead] = waitingQuestions(ctx, projectId)
    expect(fromEpic).toMatchObject({
      title: 'Epic one',
      threadId: epicId,
      projectId,
      projectName: 'test',
      home: { kind: 'epic', threadId: epicId, name: chatName(getSessionRow(ctx, epicId)!) },
    })
    expect(fromLead).toMatchObject({
      title: 'Lead one',
      threadId: leadId,
      home: {
        kind: 'feature',
        featureId: feature.id,
        slug: 'checkout',
        title: 'Checkout',
        epic: { threadId: epicId, name: chatName(getSessionRow(ctx, epicId)!) },
      },
    })
  })

  it('gives a feature with no epic a home with none', () => {
    const feature = seedFeature(ctx, projectId)
    push(lead(feature.id), 'Lonely')
    expect(waitingQuestions(ctx, projectId)[0]!.home).toMatchObject({ kind: 'feature', epic: null })
  })

  it('keeps a chat’s questions together, the longest waiting chat first', () => {
    const epicId = epic()
    const a = lead(seedFeature(ctx, projectId, { slug: 'a' }).id)
    const b = lead(seedFeature(ctx, projectId, { slug: 'b' }).id)
    push(b, 'B1')
    push(epicId, 'E1')
    push(a, 'A1')
    push(b, 'B2')
    push(epicId, 'E2')

    expect(titles()).toEqual(['B1', 'B2', 'E1', 'E2', 'A1'])
  })

  it('drops answered, skipped and removed questions', async () => {
    const leadId = lead(seedFeature(ctx, projectId).id)
    const answered = push(leadId, 'Answered')
    const skipped = push(leadId, 'Skipped')
    const removed = push(leadId, 'Removed')
    push(leadId, 'Open')

    await caller.thread.answerQuestion({ threadId: leadId, questionId: answered, answer: { kind: 'pick' } })
    await caller.thread.answerQuestion({ threadId: leadId, questionId: skipped, answer: { kind: 'skip' } })
    toolRemoveQuestion(ctx, getSessionRow(ctx, leadId)!, { id: removed, reason: 'moot' })

    expect(titles()).toEqual(['Open'])
  })

  it('leaves out a completed epic and a feature that is not under way', () => {
    const closed = epic()
    push(closed, 'From a closed epic')
    ctx.db.update(sessions).set({ closedAt: Date.now() }).where(eq(sessions.id, closed)).run()
    const shipped = seedFeature(ctx, projectId, { slug: 'shipped', status: 'shipped' })
    push(lead(shipped.id), 'From a shipped feature')
    push(epic(), 'Still asked')

    expect(titles()).toEqual(['Still asked'])
  })

  it('covers every open project when no project is given', () => {
    const other = seedProject(ctx).id
    const shut = seedProject(ctx).id
    push(epic(), 'Here')
    push(epic(other), 'There')
    push(epic(shut), 'In a closed project')
    ctx.db.update(projects).set({ closedAt: Date.now() }).where(eq(projects.id, shut)).run()

    expect(titles()).toEqual(['Here'])
    expect(titles(other)).toEqual(['There'])
    expect(titles('all')).toEqual(['Here', 'There'])
    expect(waitingQuestions(ctx).map((q) => q.projectId)).toEqual([projectId, other])
  })

  it('is served by thread.waitingQuestions', async () => {
    push(epic(), 'Over the wire')
    expect((await caller.thread.waitingQuestions({ projectId })).map((q) => q.title)).toEqual(['Over the wire'])
    expect((await caller.thread.waitingQuestions({})).map((q) => q.title)).toEqual(['Over the wire'])
  })
})
