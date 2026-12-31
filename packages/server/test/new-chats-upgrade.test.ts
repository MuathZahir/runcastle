import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project, SessionRow, ThreadEventBody } from '@runcastle/core'
import { newChatsEndedMarkerPath } from '@runcastle/core/paths'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessions } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { createSessionRow, getSessionRow, orchestratorOf } from '../src/launcher/sessions'
import { reopenEpic } from '../src/services/epic-close'
import { endIdleNewChats, endIdleNewChatsOnce } from '../src/services/new-chats-upgrade'
import { addNote, listNotes } from '../src/services/project-notes'
import { pushQuestion } from '../src/services/questions'
import { setWait } from '../src/services/waits'
import { writeEpicName } from '../src/threads/epic-name'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { hasThreadLog } from '../src/threads/log'
import { listThreads, projectThreadEntry, threadEvents, threadNeed, threadView } from '../src/threads/read'
import { type AgentHost, appendThreadEvent } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * The upgrade to one lasting orchestrator (one-lasting-orchestrator-chat
 * decision 7): New chats that never went anywhere end, every word the human
 * typed in them is a note, and epics and human-named chats are left alone.
 */

let ctx: AppCtx
let host: AgentHost
let dir: string
let project: Project
let restoreDataDir: () => void

const caller = () => createCallerFactory(appRouter)(ctx)

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
  dir = tmpRepo()
  project = seedProject(ctx, dir)
})

afterEach(async () => {
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  vi.restoreAllMocks()
  restoreDataDir()
  rmTemp(dir)
})

let n = 0
const human = (text: string): ThreadEventBody => ({ type: 'prompt', id: `p${n++}`, text, source: 'human' })
const runcastle = (text: string): ThreadEventBody => ({ type: 'prompt', id: `p${n++}`, text, source: 'runcastle' })
const agent = (text: string): ThreadEventBody => ({ type: 'agent_text', messageId: `m${n++}`, text })
const card = (routingId: string, ...ids: string[]): ThreadEventBody => ({
  type: 'routing_proposed',
  routingId,
  notes: false,
  pieces: ids.map((id) => ({ id, title: id, why: 'fits', words: `words of ${id}`, brief: '#', oneLiner: 'x', epicName: id, home: { kind: 'quick' } })),
})
const routed = (routingId: string, kind: 'quick' | 'new' = 'quick'): ThreadEventBody => ({
  type: 'routing_done',
  routingId,
  routed: [{ pieceId: 'a', title: 'a', home: { kind } }],
})

function newChat(...log: ThreadEventBody[]): SessionRow {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: dir })
  for (const body of log) appendThreadEvent(row.id, body)
  return row
}

const row = (id: string) => getSessionRow(ctx, id) as SessionRow
const openNotes = () => listNotes(ctx, project.id).filter((note) => note.status === 'open').map((note) => note.text).sort()
const everything = () => ({
  rows: ctx.db.select().from(sessions).all(),
  notes: listNotes(ctx, project.id),
  logs: ctx.db.select().from(sessions).all().map(({ id }) => threadEvents(ctx, id)),
})

describe('a New chat that never went anywhere', () => {
  it('ends, and every word the human typed in it is one open note, whole and in order', async () => {
    const first = 'Add CSV export to the invoices page.\n\n- all columns\n- "€" kept   as is\n\nAlso: why is /admin slow?'
    const chat = newChat(
      runcastle('[runcastle] Proceed with your task: invoke the project skill.'),
      human(first),
      agent('I would make that a quick feature.'),
      human('and the date column in ISO please'),
    )
    const q = pushQuestion(ctx, chat, { title: 'Which page', question: 'Which page first?', recommendation: { answer: 'Invoices' } })
    appendThreadEvent(chat.id, { type: 'question_answered', id: q.id, answer: { kind: 'words', text: 'the invoices one, then orders' } })
    appendThreadEvent(chat.id, human('go'))
    const open = pushQuestion(ctx, chat, { title: 'Colour', question: 'Which colour?', recommendation: { answer: 'Blue' } })
    appendThreadEvent(chat.id, card('r1', 'a', 'b'))
    setWait(ctx, chat.id, 'Where the work goes')

    expect(await endIdleNewChats(ctx)).toEqual({ ended: 1, notes: 1, failed: 0 })

    expect(openNotes()).toEqual([`${first}\n\nand the date column in ISO please\n\nthe invoices one, then orders\n\ngo`])
    const view = threadView(ctx, chat.id)
    expect(view.routing).toBeUndefined()
    expect(view.questions.some((x) => x.id === open.id)).toBe(false)
    expect(threadNeed(ctx, row(chat.id))).toBeNull()

    // It reads back, from the list and from "Where this started", and takes nothing more.
    const entry = listThreads(ctx, { projectId: project.id }).find((t) => t.id === chat.id)
    expect(entry).toMatchObject({ ended: true, role: 'project' })
    expect(entry?.closedAt).toBeDefined()
    expect(projectThreadEntry(ctx, project.id, chat.id)).toMatchObject({ ended: true })
    expect(view.items.some((item) => item.kind === 'user' && item.text === first)).toBe(true)
    await expect(caller().thread.send({ threadId: chat.id, text: 'more' })).rejects.toThrow(/ended/)
    expect(() => reopenEpic(ctx, chat.id)).toThrow()
  })

  it('leaves no note when the human wrote nothing in it, or its work was already sent on', async () => {
    const silent = newChat(runcastle('[runcastle] Asked to sort 3 open notes'), agent('Here is where they go.'), card('r1', 'a'))
    const sentOn = newChat(human('fix the footer'), card('r2', 'a'), routed('r2'))
    ctx.db.update(sessions).set({ hidden: true }).where(eq(sessions.id, sentOn.id)).run()
    const never = newChat()
    const finished = newChat(human('never mind this one'))
    ctx.db.update(sessions).set({ closedAt: 5 }).where(eq(sessions.id, finished.id)).run()
    addNote(ctx, project.id, 'a note of theirs')

    expect(await endIdleNewChats(ctx)).toEqual({ ended: 4, notes: 0, failed: 0 })
    for (const { id } of [silent, sentOn, never, finished]) expect(row(id).newChatEndedAt, id).toBeDefined()
    expect(row(finished.id).closedAt).toBe(5)
    expect(openNotes()).toEqual(['a note of theirs'])
  })

  it('keeps what was typed after its work was sent on, and all of a message only part of which was', async () => {
    newChat(human('fix the footer'), card('r1', 'a'), routed('r1'), human('and the header'))
    newChat(human('do a and b'), card('r2', 'a', 'b'), routed('r2', 'new'), card('r3', 'b'))
    expect(await endIdleNewChats(ctx)).toMatchObject({ ended: 2, notes: 2 })
    expect(openNotes()).toEqual(['and the header', 'do a and b'])
  })

  it('from before chats had logs is read from its transcript, once however often it was reopened', async () => {
    const transcript = join(dir, 'old.jsonl')
    const line = (role: 'user' | 'assistant', content: string) => JSON.stringify({ type: role, message: { role, content } })
    writeFileSync(
      transcript,
      [
        line('user', 'Proceed with your task: invoke the runcastle:project skill.'),
        line('assistant', 'What did you bring?'),
        line('user', 'I want a dark theme'),
        line('user', 'with a switch in Settings'),
      ].join('\n'),
    )
    const opened = [newChat(), newChat()]
    for (const { id } of opened) ctx.db.update(sessions).set({ ccSessionId: 'cc-old', transcriptPath: transcript, title: 'I want a dark theme' }).where(eq(sessions.id, id)).run()
    expect(await endIdleNewChats(ctx)).toMatchObject({ ended: 1, notes: 1, failed: 0 })
    expect(openNotes()).toEqual(['I want a dark theme\n\nwith a switch in Settings'])
    for (const { id } of opened) {
      expect(row(id).newChatEndedAt).toBeDefined()
      expect(hasThreadLog(id)).toBe(false)
    }
  })

  it('whose transcript is long deleted ends under the name it had, and an epic like it stays', async () => {
    const gone = { ccSessionId: 'cc-gone', transcriptPath: join(dir, 'deleted.jsonl'), title: 'Codebase audit' }
    const old = newChat()
    ctx.db.update(sessions).set(gone).where(eq(sessions.id, old.id)).run()
    const epic = newChat()
    ctx.db.update(sessions).set({ ...gone, ccSessionId: 'cc-epic' }).where(eq(sessions.id, epic.id)).run()
    seedFeature(ctx, project.id, { chatId: epic.id })
    expect(await endIdleNewChats(ctx)).toMatchObject({ ended: 1, notes: 0, failed: 0 })
    expect(row(old.id)).toMatchObject({ title: 'Codebase audit', newChatEndedAt: expect.any(Number) })
    expect(row(epic.id).newChatEndedAt).toBeUndefined()
  })
})

describe('what stays exactly as it is', () => {
  it('is an epic, a chat the human named, one that opened an epic, and the orchestrator', async () => {
    const named = newChat(human('payments work'))
    writeEpicName(named.id, 'Payments')
    const holding = newChat(human('search work'), card('r1', 'a'))
    seedFeature(ctx, project.id, { chatId: holding.id })
    newChat(human('look into this'), { type: 'title', title: 'My list', renamed: true }, card('r2', 'a'))
    const oldName = newChat(human('something else'), { type: 'title', title: 'Generated' })
    ctx.db.update(sessions).set({ title: 'Named by hand' }).where(eq(sessions.id, oldName.id)).run()
    newChat(human('a whole billing system'), card('r3', 'a'), routed('r3', 'new'))
    const orchestrator = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: dir, orchestrator: true })
    appendThreadEvent(orchestrator.id, human('hello'))

    const before = everything()
    expect(await endIdleNewChats(ctx)).toEqual({ ended: 0, notes: 0, failed: 0 })
    expect(everything()).toEqual(before)
    expect(orchestratorOf(ctx, project.id)?.id).toBe(orchestrator.id)
  })

  it('is not a chat whose name runcastle made', async () => {
    const generated = newChat(human('fix it'), { type: 'title', title: 'Fixing the footer' })
    ctx.db.update(sessions).set({ title: 'Fixing the footer' }).where(eq(sessions.id, generated.id)).run()
    const cut = newChat(human('Make the export button work on Safari and also on every other browser there is'))
    ctx.db.update(sessions).set({ title: 'Make the export button work on Safari…' }).where(eq(sessions.id, cut.id)).run()
    expect(await endIdleNewChats(ctx)).toMatchObject({ ended: 2, notes: 2 })
  })
})

describe('run again', () => {
  it('changes nothing, with or without its marker', async () => {
    newChat(human('fix the footer'), card('r1', 'a'))
    newChat()
    expect(await endIdleNewChatsOnce(ctx)).toEqual({ ran: true, ended: 2, notes: 1 })
    const after = everything()
    expect(existsSync(newChatsEndedMarkerPath())).toBe(true)
    expect(await endIdleNewChatsOnce(ctx)).toEqual({ ran: false, ended: 0, notes: 0 })
    expect(await endIdleNewChats(ctx)).toEqual({ ended: 0, notes: 0, failed: 0 })
    expect(everything()).toEqual(after)
  })

  it('finishes a run that stopped half way, with no word lost or saved twice', async () => {
    const chat = newChat(human('fix the footer'), card('r1', 'a'))
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // Stopped as the chat's end was being saved: neither the note nor the end stands.
    ctx.db.run(sql`CREATE TRIGGER stop_it BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'stopped'); END`)
    expect(await endIdleNewChatsOnce(ctx)).toEqual({ ran: true, ended: 0, notes: 0 })
    expect(openNotes()).toEqual([])
    expect(existsSync(newChatsEndedMarkerPath())).toBe(false)
    ctx.db.run(sql`DROP TRIGGER stop_it`)
    expect(await endIdleNewChats(ctx)).toMatchObject({ ended: 1, notes: 1 })
    // Stopped right after: the end stands, and the card it had not taken back yet goes on the next run.
    appendThreadEvent(chat.id, card('r2', 'a'))
    expect(await endIdleNewChatsOnce(ctx)).toEqual({ ran: true, ended: 0, notes: 0 })
    expect(threadView(ctx, chat.id).routing).toBeUndefined()
    expect(openNotes()).toEqual(['fix the footer'])
  })
})
