/**
 * The rungs the newer scenarios share: the drive's own data dir, its database
 * opened and checkpointed, a demo project in its own repo, a log from timed
 * bodies, and an epic with its colour and opening turn. The older scenarios
 * carry their own copies of these; new ones import them from here.
 *
 * Every helper writes only inside the drive's data dir (`runcastle-drive-*`),
 * never the owner's.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { EpicColor, EpicIconId } from '../../../packages/core/src/epic-look.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { dbPath } from '../../../packages/core/src/paths.ts'
import { loadConfig } from '../../../packages/core/src/config-load.ts'
import { createDb } from '../../../packages/server/src/db/client.ts'
import { runMigrations } from '../../../packages/server/src/db/migrate.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { listProjects, openProject } from '../../../packages/server/src/services/projects.ts'
import { createSessionRow, markSessionEnded } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { DRIVE_PREFIX, isDriveDataDir } from '../../drive-dir.ts'

export const MODEL = { id: 'claude-opus-5-5', runtime: 'claude-code' as const }
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

const FIXTURE = resolve(import.meta.dirname, 'tiny-notes')

/** The drive's data dir; refuses anything that is not a drive's own tree. */
export function driveDataDir(): string {
  const dir = process.env.RUNCASTLE_DATA_DIR
  if (!dir) throw new Error('RUNCASTLE_DATA_DIR is not set — run this inside a test drive')
  if (!isDriveDataDir(resolve(dir))) throw new Error(`refusing to seed ${resolve(dir)} — not a ${DRIVE_PREFIX}* data dir`)
  return resolve(dir)
}

/** This run's unique tag: the drive's `RUNCASTLE_SCENARIO_RUN`, else a random one. */
export function scenarioRun(): string {
  return process.env.RUNCASTLE_SCENARIO_RUN || Math.random().toString(16).slice(2, 8)
}

/**
 * Run `seed` against the drive's database and print what it returns as
 * `ENTRY_URL=`. Exits 1 with the scenario's name on any error. The WAL is
 * checkpointed into the db file for any reader after us.
 */
export async function runScenario(name: string, seed: (ctx: AppCtx, dataDir: string) => Promise<string>): Promise<void> {
  try {
    const dataDir = driveDataDir()
    process.env.RUNCASTLE_DATA_DIR = dataDir
    const db = createDb(dbPath())
    try {
      runMigrations(db)
      const entry = await seed({ db, config: loadConfig() }, dataDir)
      console.log(`ENTRY_URL=${entry}`)
    } finally {
      const client = (db as unknown as { $client: { exec(sql: string): void; close(): void } }).$client
      client.exec('PRAGMA wal_checkpoint(TRUNCATE);')
      client.close()
    }
  } catch (e) {
    console.error(`[${name}] ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
}

function git(cwd: string, args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
}

/**
 * A project named `name` in its own one-commit copy of the tiny-notes fixture
 * under `<dataDir>/<name>`, opened once. Never a registered namesake: features
 * seeded in it cut branches and worktrees in its repo.
 */
export async function demoProject(ctx: AppCtx, dataDir: string, name: string): Promise<Project> {
  const repo = join(dataDir, name, name)
  const known = listProjects(ctx).find((p) => resolve(p.repoPath) === resolve(repo))
  if (known) return known
  if (!existsSync(join(repo, '.git'))) {
    mkdirSync(repo, { recursive: true })
    cpSync(FIXTURE, repo, { recursive: true })
    // The drive's global git config is empty by design, so the identity is explicit.
    git(repo, ['init', '-b', 'main'])
    git(repo, ['add', '-A'])
    git(repo, ['-c', 'user.name=Scenario', '-c', 'user.email=scenario@example.com', 'commit', '-m', 'Initial commit'])
  }
  return openProject(ctx, repo)
}

/** A log from `[seconds after at, body]` pairs. */
export function timedLog(at: number, bodies: [number, ThreadEventBody][]): ThreadEvent[] {
  return bodies.map(([seconds, body], i) => ({ ...body, i, at: at + seconds * 1000 }) as ThreadEvent)
}

/** One write straight to the drive's database: the backdating and states no service sets by itself. */
export function exec(ctx: AppCtx, sql: string, ...params: (string | number | null)[]): void {
  ;(ctx.db as unknown as { $client: { run(sql: string, params: (string | number | null)[]): void } }).$client.run(sql, params)
}

export interface EpicSeed {
  name: string
  color: EpicColor
  icon: EpicIconId | null
  /** How long before now the chat was started. */
  startedAgo: number
  /** The human's opening message. */
  said: string
  /** The orchestrator's answer, after which its turn ends. */
  answered: string
  /** Bodies appended after the answer's turn, timed from its end. */
  after?: [number, ThreadEventBody][]
}

/**
 * An epic: a project chat named by its orchestrator (what makes it an epic and
 * not a New chat), with its colour and icon, one finished turn, and no agent
 * running. Returns its session id; features join it by `features.chat_id`.
 */
export function seedEpic(ctx: AppCtx, projectId: string, repoPath: string, epic: EpicSeed, now: number): string {
  const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: repoPath, model: MODEL })
  const start = now - epic.startedAgo
  exec(ctx, 'UPDATE sessions SET created_at = ?, epic_color = ?, epic_icon = ? WHERE id = ?', start, epic.color, epic.icon, row.id)
  markSessionEnded(ctx, row.id)
  seedThreadLog(
    row.id,
    timedLog(start, [
      [0, { type: 'prompt', id: 'p_1', text: epic.said, source: 'human' }],
      [1, { type: 'turn_started' }],
      [2, { type: 'title', title: epic.name, by: 'orchestrator' }],
      [30, { type: 'agent_text', messageId: 'm_1', text: epic.answered }],
      [31, { type: 'turn_ended', reason: 'end_turn' }],
      ...(epic.after ?? []).map(([s, body]): [number, ThreadEventBody] => [32 + s, body]),
    ]),
  )
  return row.id
}
