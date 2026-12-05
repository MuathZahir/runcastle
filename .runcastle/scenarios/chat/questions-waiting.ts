/**
 * Scenario: a project chat whose agent pushed questions while it worked and
 * then stopped with some still open (questions-arrive-while-the-agent-works).
 * One turn: the agent reads, pushes five questions between its work, the human
 * answers one mid-turn, the agent drops another the answer made pointless, and
 * the turn ends with three open.
 *
 * Opening the chat shows the questions sheet in the message box's place, on
 * the first open question: one with Markdown context, one of a few choices,
 * and one short. The transcript shows the answered line and the dropped line.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR` — and prints the chat's page as `ENTRY_URL=…`.
 * Answering a question wakes the chat's agent, as in a real chat.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import { randomBytes } from 'node:crypto'
import { basename, resolve } from 'node:path'
import type { ThreadEvent, ThreadEventBody, ToolCall } from '../../../packages/core/src/thread.ts'
import { dbPath } from '../../../packages/core/src/paths.ts'
import { loadConfig } from '../../../packages/core/src/config-load.ts'
import { createDb } from '../../../packages/server/src/db/client.ts'
import { runMigrations } from '../../../packages/server/src/db/migrate.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { listProjects } from '../../../packages/server/src/services/projects.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { DRIVE_PREFIX, isDriveDataDir } from '../../drive-dir.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const MODEL = { id: 'claude-opus-5-5', label: 'Opus 5.5' }

function driveDataDir(): string {
  const dir = process.env.RUNCASTLE_DATA_DIR
  if (!dir) throw new Error('RUNCASTLE_DATA_DIR is not set — run this inside a test drive')
  if (!isDriveDataDir(resolve(dir))) throw new Error(`refusing to seed ${resolve(dir)} — not a ${DRIVE_PREFIX}* data dir`)
  return resolve(dir)
}

const done = (id: string, kind: ToolCall['kind'], title: string): ThreadEventBody => ({
  type: 'tool',
  call: { id, kind, title, status: 'completed' },
})
const say = (messageId: string, text: string): ThreadEventBody => ({ type: 'agent_text', messageId, text })

/** The chat's log: each body with how many seconds into the chat it happened. */
function conversation(): Array<[number, ThreadEventBody]> {
  return [
    [0, { type: 'model', model: MODEL.id, label: MODEL.label }],
    [1, { type: 'prompt', id: 'p_1', text: 'Notes should export to PDF. Work out what we need and ask me what you need to know.', source: 'human' }],
    [2, { type: 'turn_started' }],
    [6, say('m_1', "I'll read how notes render today, and push questions as they come up.")],
    [12, done('c_1', 'read', 'Read src/server/export.ts')],
    [15, done('c_2', 'read', 'Read src/app/NoteView.tsx')],
    [20, {
      type: 'question_pushed',
      id: 'q_size',
      title: 'Page size',
      question: 'Which page size should the PDF use?',
      context:
        'Most of your users are in Europe, going by the sign-up countries, but the team writing notes is in the US.\n\n' +
        'Following the browser locale gives each reader the paper they print on. A fixed size is simpler to test.',
      pick: { answer: 'Follow the browser locale', why: 'Each reader gets the paper their printer holds.' },
      options: [
        { label: 'Follow the browser locale', description: 'A4 in most of the world, Letter in the US and Canada' },
        { label: 'Always A4' },
        { label: 'Always Letter' },
      ],
    }],
    [24, done('c_3', 'search', 'Search for "markdown" in src')],
    [28, {
      type: 'question_pushed',
      id: 'q_pictures',
      title: 'Pictures in notes',
      question: 'Should pictures in a note go into the PDF?',
      context: 'Pictures are stored as links to the bucket. Embedding them makes the export slower: about a second a picture.',
      pick: { answer: 'Embed them', why: 'A PDF with missing pictures looks broken.' },
    }],
    [33, {
      type: 'question_pushed',
      id: 'q_long',
      title: 'Very long notes',
      question: 'What should happen when a note is over 200 pages?',
      context:
        'The renderer holds the whole document in memory. A few notes are pasted logs:\n\n' +
        '- the longest is about 900 pages\n- rendering it takes about 40 seconds\n- memory peaks near 1.2 GB',
      pick: { answer: 'Refuse over 200 pages', why: 'It keeps the server safe; a message tells the writer to split it.' },
    }],
    [36, {
      type: 'question_pushed',
      id: 'q_split',
      title: 'Split long notes',
      question: 'Should long notes be split into several PDFs?',
      pick: { answer: 'No, one PDF each', why: 'Several files for one note is confusing.' },
    }],
    [40, {
      type: 'question_pushed',
      id: 'q_name',
      title: 'File name',
      question: 'What should the exported file be called?',
      pick: { answer: "The note's title", why: 'People find it again by its title.' },
    }],
    [52, { type: 'question_answered', id: 'q_long', answer: { kind: 'words', text: 'Export it anyway, but warn first' } }],
    [53, { type: 'prompt', id: 'p_2', text: 'Answer to your question q_long ("Very long notes"): Export it anyway, but warn first.', source: 'human', display: { question: { id: 'q_long' } } }],
    [60, { type: 'question_removed', id: 'q_split', reason: 'Long notes export whole now, so there is nothing to split.' }],
    [64, done('c_4', 'edit', 'Edit src/server/export.ts')],
    [70, say('m_2', 'The export route is in place. The rest waits on your answers.')],
    [72, { type: 'turn_ended', reason: 'end_turn' }],
  ]
}

async function main(): Promise<void> {
  process.env.RUNCASTLE_DATA_DIR = driveDataDir()
  const db = createDb(dbPath())
  try {
    runMigrations(db)
    const ctx: AppCtx = { db, config: loadConfig() }
    const project = listProjects(ctx).find((p) => p.name === PROJECT || basename(p.repoPath) === PROJECT)
    if (!project) throw new Error(`${PROJECT} is not registered in this drive's data dir`)

    const run = process.env.RUNCASTLE_SCENARIO_RUN || randomBytes(3).toString('hex')
    const chat = createSessionRow(ctx, {
      projectId: project.id,
      kind: 'project',
      worktreePath: project.repoPath,
      model: { id: MODEL.id, runtime: 'claude-code' },
    })
    setSessionTitle(ctx, chat.id, `Questions waiting ${run}`)
    markSessionEnded(ctx, chat.id)

    const start = Date.now() - 20 * 60_000
    const events = conversation().map(([seconds, body], i) => ({ ...body, i, at: start + seconds * 1000 }) as ThreadEvent)
    seedThreadLog(chat.id, events)

    console.log(`ENTRY_URL=/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`)
  } finally {
    // Checkpoint the WAL into the db file for any reader after us (see feature-at-review.ts).
    const client = (db as unknown as { $client: { exec(sql: string): void; close(): void } }).$client
    client.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    client.close()
  }
}

try {
  await main()
} catch (e) {
  console.error(`[questions-waiting] ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
