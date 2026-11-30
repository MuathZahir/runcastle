/**
 * Scenario: a long chat (chats-open-fast). A hundred and twenty numbered turns, each a
 * question, a few reads and edits, an answer and a changes card, about 1,000
 * events in all: more than the ~400 a chat opens with, so it opens at its
 * latest part and reads the parts before as the reader scrolls up.
 *
 * Every turn's prompt and answer carry its number, so a skipped or doubled
 * turn shows when scrolling to the top. Every changes card has lines to open.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR` — and prints the chat's page as `ENTRY_URL=…`.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import { randomBytes } from 'node:crypto'
import { basename, resolve } from 'node:path'
import type { FileChange, ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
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
const TURNS = 120

function driveDataDir(): string {
  const dir = process.env.RUNCASTLE_DATA_DIR
  if (!dir) throw new Error('RUNCASTLE_DATA_DIR is not set — run this inside a test drive')
  if (!isDriveDataDir(resolve(dir))) throw new Error(`refusing to seed ${resolve(dir)} — not a ${DRIVE_PREFIX}* data dir`)
  return resolve(dir)
}

/** One numbered turn, `k` from 1. */
function turn(k: number): ThreadEventBody[] {
  const file = `src/steps/step-${k}.ts`
  const lines = [
    { op: '-' as const, text: `export const step${k} = () => 'old ${k}'` },
    { op: '+' as const, text: `export const step${k} = () => 'new ${k}'` },
  ]
  const files: FileChange[] = [{ path: file, added: 1, removed: 1, lines }]
  return [
    { type: 'prompt', id: `p_${k}`, text: `Step ${k}: update step ${k} to its new value.`, source: 'human' },
    { type: 'turn_started' },
    { type: 'tool', call: { id: `c_${k}_1`, kind: 'read', title: `Read ${file}`, status: 'completed' } },
    { type: 'tool', call: { id: `c_${k}_2`, kind: 'search', title: `step${k}`, status: 'completed' } },
    { type: 'agent_text', messageId: `m_${k}_1`, text: `Step ${k} returns its old value. Changing it.` },
    { type: 'tool', call: { id: `c_${k}_3`, kind: 'edit', title: `Edit ${file}`, status: 'completed', diff: { path: file, lines } } },
    { type: 'tool', call: { id: `c_${k}_4`, kind: 'execute', title: 'bun test', status: 'completed' } },
    { type: 'agent_text', messageId: `m_${k}_2`, text: `Done with step ${k}: it now returns 'new ${k}', and the tests pass.` },
    { type: 'turn_ended', reason: 'end_turn', files },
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
    setSessionTitle(ctx, chat.id, `Long chat ${run}`)
    markSessionEnded(ctx, chat.id)

    const bodies: ThreadEventBody[] = [{ type: 'model', model: MODEL.id, label: MODEL.label }]
    for (let k = 1; k <= TURNS; k++) bodies.push(...turn(k))
    const start = Date.now() - 6 * 60 * 60_000
    const events = bodies.map((body, i) => ({ ...body, i, at: start + i * 15_000 }) as ThreadEvent)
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
  console.error(`[long-chat] ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
