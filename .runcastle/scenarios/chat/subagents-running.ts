/**
 * Scenario: a project chat whose turn has ended while two subagents it started
 * still run in the background (a-better-message-box). The message box shows
 * them on its top edge: a spinner, "2 subagents", the newest one's title and
 * how long it has run; a click lists both.
 *
 * Nothing runs: the chat is a log whose last `tasks` event still lists the
 * subagents. Run by the project's scenario runner (`bun {file}`) inside a test
 * drive of runcastle, like `progress-updates.ts`; it prints the chat's page as
 * `ENTRY_URL=…`. `SCENARIO_PROJECT` names a different project to seed.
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

const say = (messageId: string, text: string): ThreadEventBody => ({ type: 'agent_text', messageId, text })
const done = (id: string, kind: ToolCall['kind'], title: string): ThreadEventBody => ({
  type: 'tool',
  call: { id, kind, title, status: 'completed' },
})

/** The chat's log: each body with how many seconds into the chat it happened. `start` dates the subagents. */
function conversation(start: number): Array<[number, ThreadEventBody]> {
  const agents = [
    { id: 'agent_tests', title: 'Update the export tests', startedAt: start + 8_000 },
    { id: 'agent_docs', title: 'Check the README against the new export', startedAt: start + 12_000 },
  ]
  return [
    [0, { type: 'model', model: MODEL.id, label: MODEL.label }],
    [1, { type: 'prompt', id: 'p_1', text: 'Notes should keep their headings in the PDF. Update the tests and check the README while you are at it.', source: 'human' }],
    [2, { type: 'turn_started' }],
    [5, done('c_1', 'read', 'Read src/server/export.ts')],
    [8, { type: 'tasks', tasks: [], agents: [agents[0]!] }],
    [12, { type: 'tasks', tasks: [], agents }],
    [20, say('msg_1', 'Two subagents are on it: one updates the export tests, one checks the README. I will report when both are back.')],
    [21, { type: 'turn_ended', reason: 'end_turn' }],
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
    setSessionTitle(ctx, chat.id, `Subagents running ${run}`)
    markSessionEnded(ctx, chat.id)

    const start = Date.now() - 3 * 60_000
    const events = conversation(start).map(([seconds, body], i) => ({ ...body, i, at: start + seconds * 1000 }) as ThreadEvent)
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
  console.error(`[subagents-running] ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
