import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { epicIsOpen, type Project } from '@runcastle/core'
import { NEW_CHAT_WORKTREE_SLUG, worktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { claudeRuntime } from '../src/launcher/runtimes/claude'
import { launchProjectSession } from '../src/launcher/launcher'
import { createSessionRow, getSessionRow, newestThread, orchestratorOf } from '../src/launcher/sessions'
import { claimEpicBranch, epicBaseFor, epicDriveBranch, isEpic } from '../src/services/epic-branch'
import { archiveEpics, completeEpics, offerCloseEpic, reopenEpic } from '../src/services/epic-close'
import { createFeature } from '../src/services/features'
import { addNote } from '../src/services/project-notes'
import { openProject } from '../src/services/projects'
import { openEpics } from '../src/services/new-work'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { listThreads } from '../src/threads/read'
import { type AgentHost, appendThreadEvent } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, type FakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'
import { briefOf, promptsOf, sentPrompts } from './support/thread-launch'

/**
 * One lasting orchestrator chat per project (one-lasting-orchestrator-chat):
 * every door that opened a New chat opens it, it is never an epic, and its
 * folder follows the project's branch.
 */

let ctx: AppCtx
let host: AgentHost
let fake: FakeAcp
let repoPath: string
let project: Project
let restoreDataDir: () => void

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const caller = () => createCallerFactory(appRouter)(ctx)

function commit(name: string, text = `${name}\n`): void {
  writeFileSync(join(repoPath, name), text)
  git(repoPath, 'add', name)
  git(repoPath, 'commit', '-m', `add ${name}`)
}

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  fake = createFakeAcp()
  host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, lifecycle: threadLifecycle(ctx) })
  setAgentHostForTests(host)
  vi.spyOn(claudeRuntime, 'checkReady').mockReturnValue({ ok: true })
  repoPath = tmpRepo()
  git(repoPath, 'init', '-b', 'main')
  git(repoPath, 'config', 'user.email', 'test@runcastle.dev')
  git(repoPath, 'config', 'user.name', 'Runcastle Test')
  git(repoPath, 'config', 'core.autocrlf', 'false')
  commit('README.md')
  project = await openProject(ctx, repoPath)
})

afterEach(async () => {
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  vi.restoreAllMocks()
  restoreDataDir()
  rmTemp(repoPath)
})

const newChat = async () => (await caller().thread.new({ projectId: project.id })).threadId
const entry = (id: string) => listThreads(ctx, { projectId: project.id }).find((t) => t.id === id)
const idle = async (id: string) => vi.waitFor(() => expect(getSessionRow(ctx, id)?.awaitingInput).toBe(true), { timeout: 5000 })

describe('one chat per project', () => {
  it('makes one chat for requests that arrive together, whichever door they came through', async () => {
    const opened = await Promise.all([
      newChat(),
      newChat(),
      launchProjectSession(ctx, { projectId: project.id }, { spawn: false }).then((r) => r.sessionId),
      launchProjectSession(ctx, { projectId: project.id, purpose: 'triage' }, { spawn: false }).then((r) => r.sessionId),
    ])
    expect(new Set(opened).size).toBe(1)
    expect(orchestratorOf(ctx, project.id)?.id).toBe(opened[0])
    expect(await newChat()).toBe(opened[0])
  })

  it('is held to one by the database itself, and each project has its own', async () => {
    await newChat()
    expect(() =>
      createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath, orchestrator: true }),
    ).toThrow()
    expect(() =>
      createSessionRow(ctx, { projectId: 'proj_other', kind: 'project', worktreePath: repoPath, orchestrator: true }),
    ).not.toThrow()
  })

  it('is called Orchestrator whatever is said in it, and wears no colour', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'Why does checkout fail on Safari?' })
    ctx.db.update(sessions).set({ title: 'Checkout on Safari' }).where(eq(sessions.id, id)).run()
    expect(entry(id)).toMatchObject({ title: 'Orchestrator', orchestrator: true, role: 'project' })
    expect(entry(id)?.color).toBeUndefined()
  })

  it('answers a request made while it works after what runs', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'What does this app do?' })
    addNote(ctx, project.id, 'crumbs overflow')
    const asked = await launchProjectSession(ctx, { projectId: project.id, purpose: 'triage' })
    expect(asked).toEqual({ sessionId: id, resumed: true })
    await vi.waitFor(() => expect(promptsOf(id).filter((p) => p.source === 'runcastle' && !p.held)).toHaveLength(1))
    const triage = promptsOf(id).at(-1)
    expect(triage?.text).toContain('crumbs overflow')
    expect(triage?.text).not.toContain('propose_routing')
    expect(triage?.display).toEqual({ summary: 'Asked to sort 1 open note' })
  })

  it('opens with its briefing once, and says what was asked after that', async () => {
    const first = await launchProjectSession(ctx, { projectId: project.id, fresh: true }, { spawn: false })
    expect(promptsOf(first.sessionId).map((p) => p.display)).toEqual([{ summary: 'Started the orchestrator' }])
    const again = await launchProjectSession(ctx, { projectId: project.id, fresh: true }, { spawn: false })
    expect(again).toEqual({ sessionId: first.sessionId, resumed: true })
    expect(promptsOf(first.sessionId)[1]).toMatchObject({ display: { summary: 'Asked to set this project up' } })
    expect(promptsOf(first.sessionId)[1]?.text).toContain('references/preparation.md')
  })

  it('is briefed as the lasting orchestrator, with no branch of its own', async () => {
    const brief = await briefOf(ctx, await newChat())
    expect(brief).toContain('its one lasting chat')
    expect(brief).toContain('You own no branch')
    expect(brief).not.toContain('No branch yet')
  })

  it('cannot be branched, renamed, recoloured, archived, completed or reopened', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'hello' })
    await idle(id)
    const promptId = promptsOf(id).find((p) => p.source === 'human')?.id as string
    await expect(caller().thread.branch({ threadId: id, promptId })).rejects.toThrow(/one chat that stays/)
    await expect(caller().thread.rename({ threadId: id, title: 'Mine' })).rejects.toThrow(/not an epic/)
    await expect(caller().thread.setLook({ threadId: id, color: 'blue' })).rejects.toThrow(/only an epic/)
    await expect(completeEpics(ctx, [id])).rejects.toThrow(/not an epic/)
    expect(() => archiveEpics(ctx, [id])).toThrow(/not an epic/)
    expect(() => reopenEpic(ctx, id)).toThrow(/not an epic/)
    expect(() => offerCloseEpic(ctx, id)).toThrow(/not an epic/)
    expect(entry(id)).toMatchObject({ title: 'Orchestrator', orchestrator: true })
  })
})

describe('never an epic', () => {
  it('stays the orchestrator whatever it started or its log says', async () => {
    const id = await newChat()
    appendThreadEvent(id, { type: 'title', title: 'Payments', by: 'orchestrator' })
    seedFeature(ctx, project.id, { chatId: id })
    await createFeature(ctx, { projectId: project.id, title: 'Quick fix', oneLiner: 'x', brief: '# x', draft: true, startedInThreadId: id })

    expect(isEpic(ctx, id)).toBe(false)
    expect(entry(id)?.title).toBe('Orchestrator')
    expect(openEpics(ctx, project.id)).toEqual([])
    const t = entry(id)
    expect(t && epicIsOpen(t, [{ chatId: id }])).toBe(false)
    expect(await epicBaseFor(ctx, project, id)).toBeUndefined()
    expect(await epicDriveBranch(ctx, project, id)).toBeUndefined()
    await expect(claimEpicBranch(ctx, project, id)).rejects.toThrow(/not an epic/)
    expect(git(repoPath, 'branch', '--list', 'epic/*')).toBe('')
  })

  it('is not the newest chat news is delivered to', async () => {
    const epic = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    await newChat()
    expect(newestThread(ctx, { projectId: project.id }, 'project')?.id).toBe(epic.id)
  })
})

describe('its folder follows the project’s branch', () => {
  const folder = () => worktreeDir(project.id, NEW_CHAT_WORKTREE_SLUG)
  const head = (cwd: string) => git(cwd, 'rev-parse', 'HEAD')

  it('is at the branch’s tip before each message is answered', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'one' })
    await idle(id)
    commit('LATER.md')
    expect(head(folder())).not.toBe(head(repoPath))
    await caller().thread.send({ threadId: id, text: 'two' })
    await idle(id)
    expect(head(folder())).toBe(head(repoPath))
    expect(sentPrompts(fake).at(-1)).toBe('two')
  })

  it('stays put with its uncommitted files kept, and tells the agent why its code may be behind', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'one' })
    await idle(id)
    writeFileSync(join(folder(), 'README.md'), 'mine\n')
    commit('LATER.md')
    const before = head(folder())
    await caller().thread.send({ threadId: id, text: 'two' })
    await idle(id)
    expect(head(folder())).toBe(before)
    expect(readFileSync(join(folder(), 'README.md'), 'utf8')).toBe('mine\n')
    expect(sentPrompts(fake).at(-1)).toMatch(/^two\n\n\[runcastle\] Your folder did not move to the tip of `main`, because it holds 1 uncommitted file \(README\.md\)/)
  })

  it('keeps a commit no branch has', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'one' })
    await idle(id)
    writeFileSync(join(folder(), 'script.ts'), 'x\n')
    git(folder(), 'add', '.')
    git(folder(), 'commit', '-m', 'mine')
    const mine = head(folder())
    await caller().thread.send({ threadId: id, text: 'two' })
    await idle(id)
    expect(head(folder())).toBe(mine)
    expect(sentPrompts(fake).at(-1)).toContain('commits that are on no branch')
  })
})

describe('an orchestrator that lost its conversation', () => {
  const talk = (id: string) => {
    appendThreadEvent(id, { type: 'prompt', id: 'p1', text: 'The save button says "Sav". Fix it.', source: 'human' })
    appendThreadEvent(id, { type: 'question_pushed', id: 'q1', title: 'Pick a branch', question: 'Which branch?', pick: { answer: 'main' }, options: [{ label: 'main' }] })
    appendThreadEvent(id, { type: 'agent_text', messageId: 'm1', text: 'It starts once ' })
    appendThreadEvent(id, { type: 'agent_text', messageId: 'm1', text: 'you pick.' })
  }
  const TOLD = 'Human: The save button says "Sav". Fix it.\n\nYou asked ("Pick a branch"): Which branch?\n\nYou: It starts once you pick.'

  it.each([
    ['whose transcript is gone', 'cc-gone'],
    ['that has none on record', null],
  ])('%s is told how the talk ended, once', async (_, ccSessionId) => {
    fake = createFakeAcp({ gone: true })
    setAgentHostForTests(
      (host = createAgentHost({ ctx, transport: fake.transport, launch: FAKE_LAUNCH, lifecycle: threadLifecycle(ctx), conversationOnDisk: () => false })),
    )
    const id = await newChat()
    talk(id)
    ctx.db.update(sessions).set({ ccSessionId }).where(eq(sessions.id, id)).run()
    await caller().thread.send({ threadId: id, text: 'main' })
    await idle(id)
    expect(sentPrompts(fake)[0]).toMatch(/^main\n\n.*orchestrator chat/s)
    expect(sentPrompts(fake)[0]).toContain(TOLD)
    await caller().thread.send({ threadId: id, text: 'thanks' })
    await idle(id)
    expect(sentPrompts(fake)[1]).toBe('thanks')
  })

  it('that has said nothing yet is told nothing', async () => {
    const id = await newChat()
    await caller().thread.send({ threadId: id, text: 'Hello' })
    await idle(id)
    expect(sentPrompts(fake)[0]).not.toContain('already under way')
  })
})
