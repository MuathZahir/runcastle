/**
 * The rungs the scenarios share: the drive's own data dir, its database opened
 * and checkpointed, a registered or demo project, git, thread-log bodies and
 * turns, and an epic with its colour and opening turn. Scenarios import these
 * rather than carry copies, so a setup change touches this file only.
 *
 * Every helper writes only inside the drive's data dir (`runcastle-drive-*`),
 * never the owner's.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import type { EpicColor, EpicIconId } from '../../../packages/core/src/epic-look.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { DiffLine, PromptDisplay, ThreadEvent, ThreadEventBody, ToolCall } from '../../../packages/core/src/thread.ts'
import { dbPath } from '../../../packages/core/src/paths.ts'
import { loadConfig } from '../../../packages/core/src/config-load.ts'
import { createDb } from '../../../packages/server/src/db/client.ts'
import { runMigrations } from '../../../packages/server/src/db/migrate.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { listProjects, openProject } from '../../../packages/server/src/services/projects.ts'
import { createSessionRow, markSessionEnded } from '../../../packages/server/src/launcher/sessions.ts'
import { appendThreadEvent, seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { DRIVE_PREFIX, isDriveDataDir } from '../../drive-dir.ts'

export const MODEL = { id: 'claude-opus-5-5', runtime: 'claude-code' as const }
export const MINUTE = 60_000
export const HOUR = 60 * MINUTE

/** The tiny-notes app every demo project copies. */
export const TINY_NOTES = resolve(import.meta.dirname, 'tiny-notes')
/** The commit identity: the drive's global git config is empty by design, so it is explicit. */
export const AUTHOR = ['-c', 'user.name=Scenario', '-c', 'user.email=scenario@example.com']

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

/** Run git in `cwd`; returns its trimmed stdout, throws on failure. */
export function git(cwd: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

/** Whether `project` goes by `name`: its own name or its repo folder's. */
export const goesBy = (project: Project, name: string): boolean => project.name === name || basename(project.repoPath) === name

/** The project registered under `name`, if any. */
export function findRegistered(ctx: AppCtx, name: string): Project | undefined {
  return listProjects(ctx).find((p) => goesBy(p, name))
}

/** The project already registered under `name`; throws when there is none. */
export function registeredProject(ctx: AppCtx, name: string): Project {
  const project = findRegistered(ctx, name)
  if (!project) throw new Error(`${name} is not registered in this drive's data dir`)
  return project
}

/**
 * A one-commit git repo at `repo`, unless it is one already: `fill` writes its
 * files, committed as `author`.
 */
export function oneCommitRepo(repo: string, fill: (repo: string) => void, author = AUTHOR): void {
  if (existsSync(join(repo, '.git'))) return
  mkdirSync(repo, { recursive: true })
  fill(repo)
  git(repo, ['init', '-b', 'main'])
  git(repo, ['add', '-A'])
  git(repo, [...author, 'commit', '-m', 'Initial commit'])
}

/**
 * A project named `name` in its own one-commit copy of the tiny-notes fixture
 * under `<dataDir>/<folder>` (`folder` defaults to `name`), opened once. Never a
 * registered namesake: features seeded in it cut branches and worktrees in its
 * repo. `extra` adds files to the copy before its commit.
 */
export async function demoProject(ctx: AppCtx, dataDir: string, name: string, folder = name, extra?: (repo: string) => void): Promise<Project> {
  const repo = join(dataDir, folder, name)
  const known = listProjects(ctx).find((p) => resolve(p.repoPath) === resolve(repo))
  if (known) return known
  oneCommitRepo(repo, (r) => {
    cpSync(TINY_NOTES, r, { recursive: true })
    extra?.(r)
  })
  return openProject(ctx, repo)
}

/** A log from `[seconds after at, body]` pairs. */
export function timedLog(at: number, bodies: [number, ThreadEventBody][]): ThreadEvent[] {
  return bodies.map(([seconds, body], i) => ({ ...body, i, at: at + seconds * 1000 }) as ThreadEvent)
}

/** A completed tool call. */
export const done = (id: string, kind: ToolCall['kind'], title: string, extra: Partial<ToolCall> = {}): ThreadEventBody => ({
  type: 'tool',
  call: { id, kind, title, status: 'completed', ...extra },
})
/** The agent's words. */
export const say = (messageId: string, text: string): ThreadEventBody => ({ type: 'agent_text', messageId, text })
/** The agent's thinking. */
export const think = (thoughtId: string, text: string): ThreadEventBody => ({ type: 'thought', thoughtId, text })
/** A one-line change. */
export const swap = (from: string, to: string): DiffLine[] => [
  { op: '-', text: from },
  { op: '+', text: to },
]

/** A finished turn appended to a thread's log: a prompt from `source` (default the human), then the agent's answer. */
export function exchange(threadId: string, n: number, prompt: string, agent: string, source: 'human' | 'runcastle' = 'human', display?: PromptDisplay): void {
  appendThreadEvent(threadId, { type: 'prompt', id: `p_${n}`, text: prompt, source, ...(display ? { display } : {}) })
  appendThreadEvent(threadId, { type: 'turn_started' })
  appendThreadEvent(threadId, { type: 'agent_text', messageId: `m_${n}`, text: agent })
  appendThreadEvent(threadId, { type: 'turn_ended', reason: 'end_turn' })
}

/** One finished turn in a worker's chat: runcastle's prompt, then the agent's words, ending with no handback. */
export const quietTurn = (threadId: string, n: number, text: string, agent: string, display?: PromptDisplay): void =>
  exchange(threadId, n, text, agent, 'runcastle', display)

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
