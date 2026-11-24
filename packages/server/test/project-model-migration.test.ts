import { copyFileSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/sql-js'
import initSqlJs from 'sql.js'
import { describe, expect, it } from 'vitest'
import { projects, schema } from '../src/db/schema'
import { runMigrations } from '../src/db/migrate'
import type { Db } from '../src/db/types'

const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle')

function beforeModelTableDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'runcastle-model-table-migrate-'))
  for (const file of readdirSync(DRIZZLE_DIR)) {
    if (file.endsWith('.sql') && file < '0081') copyFileSync(join(DRIZZLE_DIR, file), join(dir, file))
  }
  return dir
}

describe('project model migration (0081–0082, a-models-page-you-can-scan)', () => {
  it('folds a project’s single model into its own Default row', async () => {
    const SQL = await initSqlJs()
    const db = drizzle(new SQL.Database(), { schema }) as unknown as Db
    runMigrations(db, beforeModelTableDir())
    db.run(sql.raw(
      "INSERT INTO projects (id, name, repo_path, model) VALUES ('proj_a', 'a', '/a', 'claude-sonnet-5'), ('proj_b', 'b', '/b', NULL)",
    ))

    runMigrations(db, DRIZZLE_DIR)

    expect(db.select({ id: projects.id, rows: projects.modelRows, notes: projects.modelNotes }).from(projects).all()).toEqual([
      { id: 'proj_a', rows: { default: { model: 'claude-sonnet-5' } }, notes: null },
      { id: 'proj_b', rows: null, notes: null },
    ])
  })
})
