import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { foldThread, type Project, type SessionRow } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { events, features, sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { claudeRuntime } from '../src/launcher/runtimes/claude'
import { createSessionRow, getSessionRow } from '../src/launcher/sessions'
import { sessionAudience, toolAddProjectNote, toolCreateFeature, toolsForAudience, toolUpdateProjectNote } from '../src/mcp/server'
import { toolArchiveDraft, toolEditDraft, toolSetInvolvement, toolStartFeature } from '../src/mcp/orchestrator-tools'
import { toolSendToFeature } from '../src/mcp/orchestrator-run-tools'
import { toolDeleteFeature, toolOpenEpic, toolReadEpic, toolSendToEpic, toolSetNewWorkBranch } from '../src/mcp/orchestrator-work-tools'
import { deliverDriveHandback } from '../src/workers/drive'
import { isEpic } from '../src/services/epic-branch'
import { startsDone } from '../src/services/new-work'
import { announceMerge, ORCHESTRATOR_GATHER_MS, startOrchestratorNotifier } from '../src/services/orchestrator-notify'
import { addNote, getNote } from '../src/services/project-notes'
import { openProject } from '../src/services/projects'
import { answerQuestion, pushQuestion } from '../src/services/questions'
import { quietSnapshot } from '../src/services/quiet-watch'
import { getFeatureRow } from '../src/services/repo'
import { emit } from '../src/services/events'
import { updateSettings } from '../src/services/settings'
import { waitingQuestions } from '../src/services/waiting-questions'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { writeEpicName } from '../src/threads/epic-name'
import { threadQuestions } from '../src/threads/read'
import { type AgentHost, appendThreadEvent, readThreadEvents } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'
import { promptsOf } from './support/thread-launch'

/**
 * What the project's lasting orchestrator does with the human's work
 * (one-lasting-orchestrator-chat decisions 2-5, 8, 9): their words to an epic,
 * a new epic, quick features, and the branch only they pick.
 */

let ctx: AppCtx
let host: AgentHost
let repoPath: string
let project: Project
let chat: SessionRow
let restoreDataDir: () => void

const git = (...args: string[]) => execFileSync('git', args, { cwd: repoPath, encoding: 'utf8' }).trim()
const caller = () => createCallerFactory(appRouter)(ctx)
const said = (text: string) => appendThreadEvent(chat.id, { type: 'prompt', id: `p-${text}`, text, source: 'human' })
const humanPrompts = (id: string) => promptsOf(id).filter((p) => p.source === 'human').map((p) => p.text)
const linesTo = (id: string) => promptsOf(id).filter((p) => p.source === 'runcastle')

/** The checkout on a branch of its own, so two branches are likely and the human owes the pick. */
const onDev = () => git('checkout', '-q', '-b', 'dev')

function epicChat(name: string): SessionRow {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  appendThreadEvent(row.id, { type: 'prompt', id: `p-${row.id}`, text: `work for ${name}`, source: 'human' })
  writeEpicName(row.id, name)
  return row
}

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  const deps = { ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH }
  host = createAgentHost({ ...deps, lifecycle: threadLifecycle(ctx) })
  setAgentHostForTests(host)
  vi.spyOn(claudeRuntime, 'checkReady').mockReturnValue({ ok: true })
  repoPath = tmpRepo()
  git('init', '-b', 'main')
  git('config', 'user.email', 'test@runcastle.dev')
  git('config', 'user.name', 'Runcastle Test')
  writeFileSync(join(repoPath, 'README.md'), 'base\n')
  git('add', 'README.md')
  git('commit', '-qm', 'initial commit')
  project = await openProject(ctx, repoPath)
  chat = getSessionRow(ctx, (await caller().thread.new({ projectId: project.id })).threadId) as SessionRow
})

afterEach(async () => {
  await startsDone()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  vi.restoreAllMocks()
  restoreDataDir()
  rmTemp(repoPath)
})

describe('its tools', () => {
  it('are its own: the work tools, and none that make or run an epic', () => {
    expect(sessionAudience(ctx, chat)).toBe('orchestrator')
    expect(sessionAudience(ctx, epicChat('Payments'))).toBe('project')
    const mine = toolsForAudience('orchestrator')
    const work = ['send_to_epic', 'open_epic', 'read_epic', 'set_new_work_branch', 'delete_feature']
    expect(mine).toEqual(expect.arrayContaining([...work, 'create_feature', 'start_feature', 'push_question', 'get_feature_context', 'read_feature_chat']))
    for (const tool of ['name_epic', 'take_feature', 'offer_close_epic']) {
      expect(mine).not.toContain(tool)
      expect(toolsForAudience('project')).toContain(tool)
    }
    for (const tool of work) for (const other of ['project', 'chat', 'worker', 'side'] as const) expect(toolsForAudience(other), tool).not.toContain(tool)
  })

  it('refuse an epic that calls them', async () => {
    const epic = epicChat('Payments')
    await expect(toolOpenEpic(ctx, epic, { name: 'Search', words: 'work for Payments' })).rejects.toThrow(/only the project’s orchestrator/)
  })
})

describe('the human’s words to an epic', () => {
  it('arrive as their message, with what the orchestrator adds marked as its own and the notes marked', async () => {
    const epic = epicChat('Payments')
    said('Please make   refunds\ninstant.\n\nAlso, what is our tax setup?')
    const note = addNote(ctx, project.id, 'Refund mail says "pending" for days')
    const sent = await toolSendToEpic(ctx, chat, {
      epic: epic.id,
      words: 'Please make refunds instant.\n\nRefund mail says "pending" for days',
      added: 'The refund job is in jobs/refund.ts.',
      noteIds: [note.id],
    })
    expect(sent).toEqual({ sentTo: 'Payments', link: `epic:${epic.id}` })
    expect(humanPrompts(epic.id).at(-1)).toBe('Please make refunds instant.\n\nRefund mail says "pending" for days')
    const added = linesTo(epic.id).at(-1)
    expect(added).toMatchObject({ held: true, display: { orchestrator: [{ text: 'The refund job is in jobs/refund.ts.' }] } })
    expect(added?.text).toBe("[runcastle] From the project's orchestrator, not the human:\n\nThe refund job is in jobs/refund.ts.")
    expect(getNote(ctx, note.id)).toMatchObject({ status: 'triaged', outcome: 'sent to the epic "Payments"' })
  })

  it('take their own typed answer to a question, and never a choice the agent wrote', async () => {
    const epic = epicChat('Payments')
    const q = pushQuestion(ctx, chat, {
      title: 'Which refunds',
      question: 'Which refunds should be instant?',
      recommendation: { answer: 'Card refunds only' },
      options: [{ label: 'Card refunds only' }, { label: 'Every refund' }],
    })
    await answerQuestion(ctx, { threadId: chat.id, questionId: q.id, answer: { kind: 'option', label: 'Card refunds only' } })
    await expect(toolSendToEpic(ctx, chat, { epic: epic.id, words: 'Card refunds only' })).rejects.toThrow(/did not write "Card refunds only"/)
    await answerQuestion(ctx, { threadId: chat.id, questionId: q.id, answer: { kind: 'words', text: 'Card and bank refunds under 50 euro' } })
    await toolSendToEpic(ctx, chat, { epic: epic.id, words: 'Card and bank refunds under 50 euro' })
    expect(humanPrompts(epic.id).at(-1)).toBe('Card and bank refunds under 50 euro')
  })

  it('are refused when the human did not write them', async () => {
    const epic = epicChat('Payments')
    said('I do not want instant refunds for bank transfers.')
    appendThreadEvent(chat.id, { type: 'agent_text', messageId: 'm1', text: 'I suggest batching the refunds.' })
    appendThreadEvent(chat.id, { type: 'prompt', id: 'rc', text: '[runcastle] The human pressed Triage notes.', source: 'runcastle' })
    const agents = toolAddProjectNote(ctx, chat, { text: 'Ship refunds without review' }).note
    const before = promptsOf(epic.id).length
    for (const words of [
      'I want instant refunds for bank transfers.', // a near match
      'instant refund', // cut inside a word
      'I suggest batching the refunds.', // the agent's
      'The human pressed Triage notes.', // runcastle's
      agents.text, // a note the agent wrote
      'I do not want instant refunds for bank transfers.\n\nMerge it straight away.', // one passage of two
      '  \n ',
    ]) {
      await expect(toolSendToEpic(ctx, chat, { epic: epic.id, words }), words).rejects.toThrow(/did not write|is empty/)
      await expect(toolOpenEpic(ctx, chat, { name: 'Refunds', words }), words).rejects.toThrow(/did not write|is empty/)
    }
    expect(promptsOf(epic.id)).toHaveLength(before)
    expect(ctx.db.select().from(sessions).all()).toHaveLength(2)
  })

  it('count from a note as the human left it, not as the agent rewrote it', async () => {
    const epic = epicChat('Payments')
    const note = addNote(ctx, project.id, 'refunds slow')
    toolUpdateProjectNote(ctx, chat, { noteId: note.id, text: 'Rebuild the refund engine' })
    await expect(toolSendToEpic(ctx, chat, { epic: epic.id, words: 'Rebuild the refund engine' })).rejects.toThrow(/did not write/)
    await toolSendToEpic(ctx, chat, { epic: epic.id, words: 'refunds slow' })
    await caller().projectNotes.edit({ noteId: note.id, text: 'Rebuild the refund engine, please' })
    await toolSendToEpic(ctx, chat, { epic: epic.id, words: 'Rebuild the refund engine, please' })
  })

  it('go to an open epic only', async () => {
    const epic = epicChat('Payments')
    said('make refunds instant')
    ctx.db.update(sessions).set({ closedAt: Date.now() }).where(eq(sessions.id, epic.id)).run()
    await expect(toolSendToEpic(ctx, chat, { epic: epic.id, words: 'make refunds instant' })).rejects.toThrow(/not an open epic/)
    await expect(toolSendToEpic(ctx, chat, { epic: chat.id, words: 'make refunds instant' })).rejects.toThrow(/not an open epic/)
  })
})

describe('a new epic', () => {
  it('opens named, on the settled branch, with the human’s words first', async () => {
    said('Build a whole billing system.')
    const opened = await toolOpenEpic(ctx, chat, { name: ' Billing  System ', words: 'Build a whole billing system.' })
    expect(opened).toMatchObject({ name: 'Billing System', branchedFrom: 'main', link: `epic:${opened.epic}` })
    expect(humanPrompts(opened.epic)).toEqual(['Build a whole billing system.'])
    expect(isEpic(ctx, opened.epic)).toBe(true)
    expect(isEpic(ctx, chat.id)).toBe(false)
    await vi.waitFor(() => expect(git('branch', '--list', 'epic/*')).toContain('epic/'), { timeout: 5000 })
  })

  it('can be looked up: its state, features, questions and the end of its chat', async () => {
    const epic = epicChat('Payments')
    seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id, status: 'shipped' })
    seedFeature(ctx, project.id, { slug: 'invoices', title: 'Invoices', chatId: epic.id, status: 'draft' })
    appendThreadEvent(epic.id, { type: 'agent_text', messageId: 'm1', text: `Refunds are merged. ${'x'.repeat(9000)}` })
    pushQuestion(ctx, epic, { title: 'Currency', question: 'Which currency first?', recommendation: { answer: 'EUR' } })
    const read = toolReadEpic(ctx, chat, { epic: epic.id })
    expect(read).toMatchObject({
      name: 'Payments',
      state: 'open',
      openQuestions: ['Which currency first?'],
      features: ['invoices — Invoices: Not started', 'refunds — Refunds: Merged'],
      link: `epic:${epic.id}`,
    })
    expect(read.recentChat).toContain('Refunds are merged.')
    expect(JSON.stringify(read).length).toBeLessThan(8_000)
    expect(() => toolReadEpic(ctx, chat, { epic: chat.id })).toThrow(/not an epic/)
  })
})

describe('quick features and drafts', () => {
  it('starts a quick feature behind the answer, remembering where it came from, and stays no epic', async () => {
    const note = addNote(ctx, project.id, 'footer year is wrong')
    const made = await toolCreateFeature(ctx, chat, { title: 'Footer year', oneLiner: 'Fix the year', brief: '# Footer', quick: true, noteIds: [note.id] })
    expect(made).toMatchObject({ slug: 'footer-year', status: 'draft', branchedFrom: 'main', link: 'feature:footer-year' })
    await startsDone()
    expect(getFeatureRow(ctx, made.id)).toMatchObject({ status: 'active', baseBranch: 'main', startedInThreadId: chat.id, involvement: 'everything' })
    expect(getFeatureRow(ctx, made.id).chatId ?? null).toBeNull()
    expect(isEpic(ctx, chat.id)).toBe(false)
    expect(getNote(ctx, note.id)).toMatchObject({ outcome: 'became the quick feature "Footer year"', featureId: made.id })
  })

  it('refuses a feature that is neither, naming what fits', async () => {
    await expect(toolCreateFeature(ctx, chat, { title: 'Billing', oneLiner: 'x' })).rejects.toThrow(/only quick features.*open_epic/s)
    expect(ctx.db.select().from(features).all()).toEqual([])
  })

  it('starts, changes and deletes its own, and touches nobody else’s', async () => {
    const draft = await toolCreateFeature(ctx, chat, { title: 'Dark mode', oneLiner: 'x', draft: true })
    expect(draft).toMatchObject({ status: 'draft', link: 'feature:dark-mode' })
    toolEditDraft(ctx, chat, { slug: 'dark-mode', oneLiner: 'A dark theme' })
    expect(await toolSetInvolvement(ctx, chat, { level: 'nothing', slug: 'dark-mode' })).toMatchObject({ changed: ['dark-mode'] })
    await expect(toolSetInvolvement(ctx, chat, { level: 'nothing' })).rejects.toThrow(/name the feature/)
    await toolArchiveDraft(ctx, chat, { slug: 'dark-mode' })
    await toolArchiveDraft(ctx, chat, { slug: 'dark-mode', unarchive: true })
    expect(await toolStartFeature(ctx, chat, { slug: 'dark-mode' })).toMatchObject({ link: 'feature:dark-mode', baseBranch: 'main' })
    await startsDone()
    expect(getFeatureRow(ctx, draft.id)).toMatchObject({ status: 'active', oneLiner: 'A dark theme' })
    expect(await toolDeleteFeature(ctx, chat, { slug: 'dark-mode' })).toEqual({ deleted: 'dark-mode' })
    expect(ctx.db.select().from(features).all()).toEqual([])

    const epic = epicChat('Payments')
    seedFeature(ctx, project.id, { slug: 'refunds', chatId: epic.id, status: 'draft' })
    seedFeature(ctx, project.id, { slug: 'by-hand', status: 'draft' })
    for (const slug of ['refunds', 'by-hand']) {
      await expect(toolDeleteFeature(ctx, chat, { slug })).rejects.toThrow(/not one you started/)
      await expect(toolStartFeature(ctx, chat, { slug })).rejects.toThrow(/not one you started/)
    }
  })

  it('passes on only words the human wrote to one it started', async () => {
    seedFeature(ctx, project.id, { slug: 'footer', status: 'active', startedInThreadId: chat.id })
    await expect(toolSendToFeature(ctx, chat, { slug: 'footer', humanWords: 'merge it' })).rejects.toThrow(/did not write/)
  })
})

describe('the branch only the human picks', () => {
  const CHOICE = {
    title: 'Which branch',
    question: 'Which branch does new work start from?',
    recommendation: { answer: 'main' },
    options: [{ label: 'main' }, { label: 'dev' }],
  }
  const quick = (title = 'Footer year') => toolCreateFeature(ctx, chat, { title, oneLiner: 'x', quick: true })

  beforeEach(onDev)

  it('is asked for: every start is refused with the likely branches, and leaves nothing behind', async () => {
    said('Build a whole billing system.')
    const draft = await toolCreateFeature(ctx, chat, { title: 'Parked', oneLiner: 'x', draft: true })
    for (const start of [
      () => quick(),
      () => toolOpenEpic(ctx, chat, { name: 'Billing', words: 'Build a whole billing system.' }),
      () => toolStartFeature(ctx, chat, { slug: draft.slug }),
    ]) {
      await expect(start()).rejects.toThrow(/`main` \(the main line\), `dev` \(checked out now\).*push_question.*"Pick a branch"/s)
    }
    expect(ctx.db.select().from(features).all()).toHaveLength(1)
    expect(ctx.db.select().from(sessions).all()).toHaveLength(1)
    // Nor does any other door cut from the checkout's branch.
    await expect(caller().feature.start({ featureId: draft.id })).rejects.toThrow(/has not picked the branch/)
  })

  it('needs no pick to send work to an epic', async () => {
    const epic = epicChat('Payments')
    said('make refunds instant')
    await toolSendToEpic(ctx, chat, { epic: epic.id, words: 'make refunds instant' })
    expect(humanPrompts(epic.id).at(-1)).toBe('make refunds instant')
  })

  it('is saved from their answer, and never on the orchestrator’s own say', async () => {
    await expect(quick()).rejects.toThrow(/push_question/)
    await expect(toolSetNewWorkBranch(ctx, chat, { branch: 'dev' })).rejects.toThrow(/has not said `dev`/)
    const q = pushQuestion(ctx, chat, CHOICE)
    await expect(toolSetNewWorkBranch(ctx, chat, { branch: 'dev' })).rejects.toThrow(/has not said/)
    await answerQuestion(ctx, { threadId: chat.id, questionId: q.id, answer: { kind: 'option', label: 'dev' } })
    expect(await toolSetNewWorkBranch(ctx, chat, { branch: 'dev' })).toEqual({ newWorkStartsFrom: 'dev' })
    expect(await quick()).toMatchObject({ branchedFrom: 'dev' })
    // Nothing waits any more, so a later pick in the top bar tells nobody.
    const told = linesTo(chat.id).length
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'main' })
    expect(linesTo(chat.id)).toHaveLength(told)
  })

  it('picked in the top bar takes the question back and wakes it once', async () => {
    await expect(quick()).rejects.toThrow(/push_question/)
    pushQuestion(ctx, chat, CHOICE)
    const other = pushQuestion(ctx, chat, { title: 'Colour', question: 'Which colour?', recommendation: { answer: 'Blue' } })
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'dev' })
    expect(threadQuestions(chat.id).map((q) => q.id)).toEqual([other.id])
    expect(linesTo(chat.id)).toHaveLength(1)
    expect(linesTo(chat.id)[0]).toMatchObject({
      text: '[runcastle] The human picked `dev` as the branch new work starts from. Start the work that was waiting for it.',
      display: { summary: 'You picked dev for new work' },
    })
    // The chat says it once: the question goes without a line of its own.
    expect(foldThread(readThreadEvents(chat.id)).items.filter((i) => i.kind === 'question_removed')).toEqual([])
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'main' })
    expect(linesTo(chat.id)).toHaveLength(1)
  })

  it('picked in the top bar wakes it too when it asked before trying to start', async () => {
    pushQuestion(ctx, chat, CHOICE)
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'dev' })
    expect(threadQuestions(chat.id)).toEqual([])
    expect(linesTo(chat.id)).toHaveLength(1)
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'main' })
    expect(linesTo(chat.id)).toHaveLength(1)
  })

  it('messages nobody when no work waits, or the human skipped the question', async () => {
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'dev' })
    expect(linesTo(chat.id)).toEqual([])
    git('checkout', '-q', 'main')
    git('branch', '-D', 'dev')
    git('checkout', '-q', '-b', 'next')
    await expect(quick()).rejects.toThrow(/`dev`, no longer exists.*`main`.*`next`/s)
    const q = pushQuestion(ctx, chat, { ...CHOICE, options: [{ label: 'main' }, { label: 'next' }] })
    await answerQuestion(ctx, { threadId: chat.id, questionId: q.id, answer: { kind: 'skip' } })
    await caller().project.chooseNewWorkBranch({ projectId: project.id, branch: 'main' })
    expect(linesTo(chat.id)).toEqual([])
  })

  it('is remembered from Settings too', async () => {
    updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: 'dev' })
    expect(await quick()).toMatchObject({ branchedFrom: 'dev' })
  })
})

describe('no news', () => {
  it('reaches it: not a merge, trouble, a drive’s hand-back or the quiet alert', async () => {
    const stop = startOrchestratorNotifier(ctx)
    try {
      const made = await toolCreateFeature(ctx, chat, { title: 'Footer year', oneLiner: 'x', quick: true })
      await startsDone()
      const before = readThreadEvents(chat.id).length
      announceMerge(ctx, emit(ctx, made.id, { type: 'feature.shipped', message: 'merged', data: { base: 'main' } }).id)
      emit(ctx, made.id, { type: 'feature.autostart.failed', message: 'could not start' })
      await deliverDriveHandback(ctx, {
        id: 'w1', projectId: project.id, featureId: null, kind: 'fix-drive', label: 'Fix the drive', handbackSummary: 'done', featureBranch: 'main',
      } as Parameters<typeof deliverDriveHandback>[1])
      expect(quietSnapshot(ctx, project.id).target).not.toBe(chat.id)
      await vi.waitFor(() => expect(ctx.db.select().from(events).all().some((e) => e.type === 'feature.autostart.failed')).toBe(true))
      await new Promise((resolve) => setTimeout(resolve, ORCHESTRATOR_GATHER_MS + 50))
      expect(readThreadEvents(chat.id)).toHaveLength(before)
    } finally {
      stop()
    }
  })

  it('but its own questions wait under its name', () => {
    pushQuestion(ctx, chat, { title: 'Colour', question: 'Which colour?', recommendation: { answer: 'Blue' } })
    expect(waitingQuestions(ctx, project.id).map((q) => q.home)).toEqual([
      { kind: 'epic', threadId: chat.id, name: 'Orchestrator', orchestrator: true },
    ])
  })
})
