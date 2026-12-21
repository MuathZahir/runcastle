/**
 * Scenario: a feature declared ready with scenarios handed to the human
 * (ready-hands-you-what-to-test). Its lead's chat ends with the finished
 * feature's summary, posted by the ready call: what the human got, the one
 * decision worth knowing, two more folded away (a replaced one is not listed),
 * what was left undone, and the
 * review package under it: each handed scenario with its line on what to check
 * and a "Drive this" button, a scenario the review ran but the lead did not hand
 * over, and the warning that a commit came after the pictures. The review's own
 * handback card earlier in the chat has shrunk to one line.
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
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { workers } from '../../../packages/core/src/db-schema.ts'
import { reviewSawDir, reviewShotPath, featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature, declareReady } from '../../../packages/server/src/services/features.ts'
import { appendSaw, startSaw } from '../../../packages/server/src/services/review-saw.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { AUTHOR, MODEL, MINUTE, demoProject, exec, git, quietTurn, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

const NAME = 'tiny-notes-ready'
const SHOTS = resolve(import.meta.dirname, '..', '_fixtures', 'review-shots')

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

/** The feature's brief on its branch: the decisions the summary reads, one of the human's and three made without them that still hold, and one a later one replaced. */
function brief(title: string): string {
  return `# ${title}

With no notes, the page says so and points at the box.

## Decisions

### 1. The empty page points at the box
**Decision:** With no notes, the page says so and points at the box to write one.
**Why:** The human asked for it.

### 2. The empty line is plain text, not a picture
**Decision:** One line of text, no drawing.
**Why:** Quick to read and nothing to load.
**Decided without you.**
**Worth knowing:** The empty page is one line of text, not a picture; it reads plainly but looks bare next to the rest of the app.

### 3. The line sits where the list would be
**Decision:** The empty line takes the list's place under the box.
**Why:** The page keeps its shape.
**Decided without you.**

### 4. Scenarios seed through the app's own store
**Decision:** Each notes scenario empties the table and adds notes through \`openNotes\`.
**Why:** No second way into the data.
**Decided without you.**

### 5. Scenarios seed by calling the store's add
**Decision:** Each notes scenario adds notes one by one and leaves the table as it finds it.
**Why:** Emptying the table threw away notes written by hand.
**Decided without you.**
Supersedes: 4
`
}

const ACCOUNT =
  'Drive review: the empty list and a long list both read well · 1 observation\n\n' +
  'With no notes the page says so and points at the box; twelve notes list newest first.'

/** The project, in its own one-commit repo under the drive, with a dev command and a scenario runner. */
async function notesProject(ctx: AppCtx, dataDir: string): Promise<Project> {
  const project = await demoProject(ctx, dataDir, NAME, 'feature-ready-with-scenarios', (repo) =>
    writeFileSync(join(repo, '.gitignore'), 'data/\n'),
  )
  // Straight to the row: no service sets a project's dev command or runner from a script.
  exec(ctx, 'UPDATE projects SET dev_command = ?, scenario_runner = ? WHERE id = ?', 'bun run dev', 'bun {file}', project.id)
  return project
}

/** Commit in the feature's own worktree, which creating the feature cut on its branch. */
function commitIn(dir: string, message: string, write: (dir: string) => void): string {
  write(dir)
  git(dir, ['add', '-A'])
  git(dir, [...AUTHOR, 'commit', '-m', message])
  return git(dir, ['rev-parse', 'HEAD'])
}

await runScenario('feature-ready-with-scenarios', async (ctx, dataDir) => {
  const project = await notesProject(ctx, dataDir)

  const run = scenarioRun()
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: `Notes show an empty state ${run}`,
    oneLiner: 'With no notes, the page says so and points at the box.',
  })
  const now = Date.now()

  const folder = featureWorktreeDir(project.id, feature)
  // The branch: the scenarios and the change (what the review saw), then one more commit after it.
  const reviewed = commitIn(folder, 'feat: the notes page says when there are none, with scenarios', (dir) => {
    const docs = join(dir, 'docs', 'features', feature.slug)
    mkdirSync(docs, { recursive: true })
    writeFileSync(join(docs, 'brief.md'), brief(feature.title))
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
    worktreePath: featureWorktreeDir(project.id, feature),
    model: MODEL,
  })
  markSessionEnded(ctx, lead.id)

  // The Review worker: a drive review, handed back, on the first commit.
  const review = createSessionRow(ctx, {
    featureId: feature.id,
    kind: 'worker',
    worktreePath: project.repoPath,
    model: MODEL,
    openedBeside: lead.id,
  })
  setSessionTitle(ctx, review.id, 'Review')
  markSessionEnded(ctx, review.id)
  quietTurn(review.id, 1, '# Review this feature', 'Reviewed and handed back.')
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
      model: MODEL.id,
      runtime: 'claude-code',
      startedBy: 'lead',
      status: 'handed-back',
      folder: featureWorktreeDir(feature.projectId, feature),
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

  // The lead's ready turn: its words, then the ready call, which posts the summary with the package under them.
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
      summary: {
        got: 'With no notes, the page now says so and points at the box to write the first one.',
        leftUndone: ['The empty page has no picture; a drawing was left for a later feature.'],
      },
    },
    lead.id,
  )
  appendThreadEvent(lead.id, { type: 'turn_ended', reason: 'end_turn' })

  return `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}`
})
