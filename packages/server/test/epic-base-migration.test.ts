import { copyFileSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/sql-js'
import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { runMigrations } from '../src/db/migrate'
import { schema } from '../src/db/schema'
import type { Db } from '../src/db/types'

/**
 * Epics that exist when the stored base arrives keep the branch they were cut
 * from (you-choose-the-branch-when-work-starts decision 4): the event their cut
 * left names it.
 */

const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle')

function beforeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'runcastle-epic-base-'))
  for (const f of readdirSync(DRIZZLE_DIR)) {
    if (f.endsWith('.sql') && f < '0089') copyFileSync(join(DRIZZLE_DIR, f), join(dir, f))
  }
  return dir
}

function epic(db: Db, id: string, project: string, branch: string | null): void {
  db.run(
    sql.raw(
      'INSERT INTO sessions (id, project_id, kind, status, worktree_path, created_at, epic_branch)' +
        ` VALUES ('${id}', '${project}', 'project', 'ended', '/w', 1, ${branch ? `'${branch}'` : 'NULL'})`,
    ),
  )
}

function cut(db: Db, project: string, id: string, branch: string, base: string): void {
  db.run(
    sql.raw(
      'INSERT INTO events (project_id, ts, type, message, data)' +
        ` VALUES ('${project}', 1, 'epic.branch_cut', 'cut', json_object('sessionId', '${id}', 'branch', '${branch}', 'base', '${base}'))`,
    ),
  )
}

describe('epic base migration (0089)', () => {
  it("fills each epic's base from its cut event, else from its project's stored branch", async () => {
    const SQL = await initSqlJs()
    const db = drizzle(new SQL.Database(), { schema }) as unknown as Db
    runMigrations(db, beforeDir())
    db.run(sql.raw("INSERT INTO projects (id, name, repo_path, session_branch) VALUES ('proj_dev', 'd', '/d', 'dev')"))
    db.run(sql.raw("INSERT INTO projects (id, name, repo_path) VALUES ('proj_plain', 'p', '/p')"))

    epic(db, 'from_main', 'proj_dev', 'epic/a')
    cut(db, 'proj_dev', 'from_main', 'epic/a', 'main')
    // Cut twice (removed at Complete, reopened): the newest cut of the branch it has now wins.
    epic(db, 'recut', 'proj_plain', 'epic/b')
    cut(db, 'proj_plain', 'recut', 'epic/b', 'main')
    cut(db, 'proj_plain', 'recut', 'epic/b', 'release')
    epic(db, 'no_event', 'proj_dev', 'epic/c')
    epic(db, 'no_event_no_pick', 'proj_plain', 'epic/d')
    epic(db, 'new_chat', 'proj_dev', null)

    runMigrations(db, DRIZZLE_DIR)

    expect(db.all(sql.raw('SELECT id, epic_base FROM sessions ORDER BY id'))).toEqual([
      { id: 'from_main', epic_base: 'main' },
      { id: 'new_chat', epic_base: null },
      { id: 'no_event', epic_base: 'dev' },
      { id: 'no_event_no_pick', epic_base: null },
      { id: 'recut', epic_base: 'release' },
    ])
  })
})
