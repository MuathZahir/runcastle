/**
 * Scenario: a feature declared ready with scenarios handed to the human
 * (ready-hands-you-what-to-test). Its lead's chat ends with the review package,
 * posted again by the ready call: each handed scenario with its line on what to
 * check and a "Drive this" button, a scenario the review ran but the lead did
 * not hand over, and the warning that a commit came after the pictures. The
 * review's own handback card earlier in the chat has shrunk to one line.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle. It seeds the DRIVEN instance and prints the feature's page as
 * `ENTRY_URL=…`.
 *
 * The project is a copy of the tiny-notes fixture in its own repo under
 * `feature-ready-with-scenarios/` in the drive's data dir, with a dev command
 * and a scenario runner, so "Drive this" really drives it. The feature branch
 * carries the three notes scenarios and a fix, then one more commit after the
 * review, so the package says its pictures may be out of date. The Review
 * worker is a row only: no agent runs.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { workers } from '../../../packages/core/src/db-schema.ts'
import { dbPath, reviewSawDir, reviewShotPath, worktreeDir } from '../../../packages/core/src/paths.ts'
import { loadConfig } from '../../../packages/core/src/config-load.ts'
import { createDb } from '../../../packages/server/src/db/client.ts'
import { runMigrations } from '../../../packages/server/src/db/migrate.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature, declareReady } from '../../../packages/server/src/services/features.ts'
import { listProjects, openProject } from '../../../packages/server/src/services/projects.ts'
import { appendSaw, startSaw } from '../../../packages/server/src/services/review-saw.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { DRIVE_PREFIX, isDriveDataDir } from '../../drive-dir.ts'

const NAME = 'tiny-notes-ready'
const MODEL = 'claude-opus-5-5'
const MINUTE = 60_000
const FIXTURE = resolve(import.meta.dirname, '..', '_fixtures', 'tiny-notes')
const SHOTS = resolve(import.meta.dirname, '..', '_fixtures', 'review-shots')
const AUTHOR = ['-c', 'user.name=Scenario', '-c', 'user.email=scenario@example.com']

/** The notes scenarios the feature branch carries: file under `.runcastle/scenarios/`, and the notes it seeds. */
const NOTES_SCENARIOS: { file: string; notes: string[] }[] = [
  { file: 'notes/no-notes-yet.ts', notes: [] },
  {
    file: 'notes/a-long-list.ts',
    notes: [
      'Buy milk', 'Call the plumber about the kitchen tap', 'Book flights for March', 'Return library books',
      'Draft the quarterly report', 'Water the plants', 'Pay the electricity bill', 'Pick up the dry cleaning',
      'Renew the car insurance', 'Email Sara the photos', 'Fix the bike light', 'Plan the weekend hike',
    ],
  },
  { file: 'notes/one-note.ts', notes: ['Buy milk'] },
]

/**
 * A notes scenario: empties the app's notes, adds `notes`, and opens the list.
 * It empties the table rather than the file, since the app may already hold it open.
 */
function notesScenario(notes: string[]): string {
  return `import { Database } from 'bun:sqlite'
import { openNotes } from '../../../src/notes.ts'

const file = process.env.NOTES_DB ?? 'data/notes.db'
const store = openNotes(file)
new Database(file).run('DELETE FROM notes')
for (const body of ${JSON.stringify(notes)}) store.add(body)
console.log('ENTRY_URL=/')
`
}

const ACCOUNT =
  'Drive review: the empty list and a long list both read well · 1 observation\n\n' +
  'With no notes the page says so and points at the box; twelve notes list newest first.'

function driveDataDir(): string {
  const dir = process.env.RUNCASTLE_DATA_DIR
  if (!dir) throw new Error('RUNCASTLE_DATA_DIR is not set — run this inside a test drive')
  if (!isDriveDataDir(resolve(dir))) throw new Error(`refusing to seed ${resolve(dir)} — not a ${DRIVE_PREFIX}* data dir`)
  return resolve(dir)
}

function git(cwd: string, args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

/** The project, in its own one-commit repo under the drive, with a dev command and a scenario runner. */
async function notesProject(ctx: AppCtx, root: string): Promise<Project> {
  const repo = join(root, NAME)
  let project = listProjects(ctx).find((p) => resolve(p.repoPath) === resolve(repo))
  if (!project) {
    if (!existsSync(join(repo, '.git'))) {
      mkdirSync(repo, { recursive: true })
      cpSync(FIXTURE, repo, { recursive: true })
      writeFileSync(join(repo, '.gitignore'), 'data/\n')
      git(repo, ['init', '-b', 'main'])
      git(repo, ['add', '-A'])
      git(repo, [...AUTHOR, 'commit', '-m', 'Initial commit'])
    }
    project = await openProject(ctx, repo)
  }
  // Straight to the row: no service sets a project's dev command or runner from a script.
  ;(ctx.db as unknown as { $client: { run(sql: string, params: string[]): void } }).$client.run(
    'UPDATE projects SET dev_command = ?, scenario_runner = ? WHERE id = ?',
    ['bun run dev', 'bun {file}', project.id],
  )
  return project
}

/** Commit in the feature's own worktree, which creating the feature cut on its branch. */
function commitIn(dir: string, message: string, write: (dir: string) => void): string {
  write(dir)
  git(dir, ['add', '-A'])
  git(dir, [...AUTHOR, 'commit', '-m', message])
  return git(dir, ['rev-parse', 'HEAD'])
}

async function main(): Promise<void> {
  const dataDir = driveDataDir()
  process.env.RUNCASTLE_DATA_DIR = dataDir
  const db = createDb(dbPath())
  try {
    runMigrations(db)
    const ctx: AppCtx = { db, config: loadConfig() }
    const project = await notesProject(ctx, join(dataDir, 'feature-ready-with-scenarios'))

    const run = process.env.RUNCASTLE_SCENARIO_RUN || randomBytes(3).toString('hex')
    const feature = await createFeature(ctx, {
      projectId: project.id,
      title: `Notes show an empty state ${run}`,
      oneLiner: 'With no notes, the page says so and points at the box.',
    })
    const now = Date.now()

    const folder = worktreeDir(project.id, feature.slug)
    // The branch: the scenarios and the change (what the review saw), then one more commit after it.
    const reviewed = commitIn(folder, 'feat: the notes page says when there are none, with scenarios', (dir) => {
      for (const s of NOTES_SCENARIOS) {
        const path = join(dir, '.runcastle', 'scenarios', s.file)
        mkdirSync(join(path, '..'), { recursive: true })
        writeFileSync(path, notesScenario(s.notes))
      }
      const server = join(dir, 'src', 'server.ts')
      writeFileSync(
        server,
        readFileSync(server, 'utf8').replace(
          '<ul>${items}</ul>',
          "${items ? `<ul>${items}</ul>` : '<p>There are no notes yet. Write your first one in the box above.</p>'}",
        ),
      )
    })
    commitIn(folder, 'copy: a shorter empty line', (dir) => {
      const server = join(dir, 'src', 'server.ts')
      writeFileSync(
        server,
        readFileSync(server, 'utf8').replace('There are no notes yet. Write your first one in the box above.', 'No notes yet. Write one above.'),
      )
    })

    const lead = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: worktreeDir(project.id, feature.slug),
      model: { id: MODEL, runtime: 'claude-code' },
    })
    markSessionEnded(ctx, lead.id)

    // The Review worker: a drive review, handed back, on the first commit.
    const review = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'worker',
      worktreePath: project.repoPath,
      model: { id: MODEL, runtime: 'claude-code' },
      openedBeside: lead.id,
    })
    setSessionTitle(ctx, review.id, 'Review')
    markSessionEnded(ctx, review.id)
    appendThreadEvent(review.id, { type: 'prompt', id: 'p_1', text: '# Review this feature', source: 'runcastle' })
    appendThreadEvent(review.id, { type: 'turn_started' })
    appendThreadEvent(review.id, { type: 'agent_text', messageId: 'm_1', text: 'Reviewed and handed back.' })
    appendThreadEvent(review.id, { type: 'turn_ended', reason: 'end_turn' })
    ctx.db
      .insert(workers)
      .values({
        id: review.id,
        featureId: feature.id,
        projectId: feature.projectId,
        label: 'Review',
        purpose: 'Drives the feature for review',
        kind: 'review',
        goal: 'Drives the feature for review',
        doneWhen: null,
        model: MODEL,
        runtime: 'claude-code',
        startedBy: 'lead',
        status: 'handed-back',
        folder: worktreeDir(feature.projectId, feature.slug),
        featureBranch: feature.branch,
        handbackSummary: ACCOUNT,
        handbackCommits: [],
        handbackFiles: [],
        reviewMode: 'drive',
        reviewedCommit: reviewed,
        createdAt: now - 30 * MINUTE,
        updatedAt: now - 12 * MINUTE,
      })
      .run()

    // What it saw: two of the scenarios with a picture each, the third with none, and one other picture.
    startSaw(review.id)
    mkdirSync(reviewSawDir(review.id), { recursive: true })
    copyFileSync(join(SHOTS, 'empty.png'), reviewShotPath(review.id, 'shot-1.png'))
    copyFileSync(join(SHOTS, 'many.png'), reviewShotPath(review.id, 'shot-2.png'))
    copyFileSync(join(SHOTS, 'many.png'), reviewShotPath(review.id, 'shot-3.png'))
    const file = (s: string): string => `.runcastle/scenarios/${s}`
    const ran = (s: string, name: string, at: number): void =>
      appendSaw(review.id, { kind: 'scenario', at, file: file(s), name, ok: true, entryUrl: '/' })
    ran('notes/no-notes-yet.ts', 'No notes yet', now - 25 * MINUTE)
    appendSaw(review.id, { kind: 'shot', at: now - 24 * MINUTE, caption: 'The page with no notes', image: 'shot-1.png', scenario: file('notes/no-notes-yet.ts') })
    ran('notes/a-long-list.ts', 'A long list', now - 22 * MINUTE)
    appendSaw(review.id, { kind: 'shot', at: now - 21 * MINUTE, caption: 'Twelve notes, newest first', image: 'shot-2.png', scenario: file('notes/a-long-list.ts') })
    ran('notes/one-note.ts', 'One note', now - 19 * MINUTE)
    appendSaw(review.id, { kind: 'shot', at: now - 17 * MINUTE, caption: 'After adding a note by hand', image: 'shot-3.png' })

    // The review's handback in the lead's chat: the card the repost will shrink.
    appendThreadEvent(lead.id, {
      type: 'prompt',
      id: 'r_1',
      text: `[runcastle] Review worker "Review" handed back (worker ${review.id}).`,
      source: 'runcastle',
      display: { reviewPackage: { workerId: review.id, label: 'Review' } },
    })

    // The lead's ready turn: its words, then the ready call, which posts the package again under them.
    appendThreadEvent(lead.id, { type: 'turn_started' })
    appendThreadEvent(lead.id, {
      type: 'agent_text',
      messageId: 'm_ready',
      text:
        'Ready to test. Start test drive opens **No notes yet**: the page should say there are no notes. ' +
        '**A long list** checks the list still reads well. One commit came after the review, a small fix to the empty line.',
    })
    await declareReady(
      ctx,
      feature.id,
      {
        scenarios: [
          { file: 'notes/no-notes-yet.ts', check: 'The page says there are no notes yet and points at the box.' },
          { file: 'notes/a-long-list.ts', check: 'Twelve notes list newest first, and the empty line is gone.' },
        ],
      },
      lead.id,
    )
    appendThreadEvent(lead.id, { type: 'turn_ended', reason: 'end_turn' })

    console.log(`ENTRY_URL=/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}`)
  } finally {
    const client = (db as unknown as { $client: { exec(sql: string): void; close(): void } }).$client
    client.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    client.close()
  }
}

try {
  await main()
} catch (e) {
  console.error(`[feature-ready-with-scenarios] ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
