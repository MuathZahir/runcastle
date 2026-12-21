/**
 * Scenario: a feature at "Involve me in: Nothing" that merged itself
 * (a-finished-feature-tells-you-what-matters-in-one-summary). Its lead's chat
 * ends with the finished feature's summary, posted by the ready call: what the
 * human got, the one decision worth knowing, one more folded away, and what
 * was left undone. Under it, runcastle's merge line names the merge commit and
 * the command that undoes it. No review ran, so the summary stands alone.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle. It seeds the DRIVEN instance and prints the feature's page as
 * `ENTRY_URL=…`.
 *
 * The project is a copy of the tiny-notes fixture in its own repo under
 * `feature-merged-itself-at-nothing/` in the drive's data dir. The feature
 * branch carries its brief and one change; the ready call's merge into main is
 * a real merge commit there, so the undo command the line shows works.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { createSessionRow, markSessionEnded } from '../../../packages/server/src/launcher/sessions.ts'
import { cleanupDone } from '../../../packages/server/src/services/busy.ts'
import { createFeature, declareReady } from '../../../packages/server/src/services/features.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { AUTHOR, MODEL, demoProject, exchange, git, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

/** The feature's brief on its branch: the decisions the summary reads, one of the human's and two made without them. */
function brief(title: string): string {
  return `# ${title}

Each note shows when it was written.

## Decisions

### 1. Each note shows its date
**Decision:** Every note in the list shows the day it was written.
**Why:** The human asked for it.

### 2. Dates read as "3 days ago", not a calendar date
**Decision:** Recent notes show how long ago they were written; older than a month, the date.
**Why:** Easier to scan.
**Decided without you.**
**Worth knowing:** Dates read as "3 days ago" rather than "12 March"; easier to scan, but a screenshot goes stale as days pass.

### 3. The date sits after the note
**Decision:** The date follows the note's text, in grey.
**Why:** The note stays first.
**Decided without you.**
`
}

await runScenario('feature-merged-itself-at-nothing', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'tiny-notes-self-merge', 'feature-merged-itself-at-nothing')

  const run = scenarioRun()
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: `Notes show their dates ${run}`,
    oneLiner: 'Each note shows when it was written.',
    involvement: 'nothing',
  })

  // The branch: the brief with its decisions, and the change.
  const folder = featureWorktreeDir(project.id, feature)
  const docs = join(folder, 'docs', 'features', feature.slug)
  mkdirSync(docs, { recursive: true })
  writeFileSync(join(docs, 'brief.md'), brief(feature.title))
  const server = join(folder, 'src', 'server.ts')
  writeFileSync(server, `${readFileSync(server, 'utf8')}\n// Each note shows when it was written.\n`)
  git(folder, ['add', '-A'])
  git(folder, [...AUTHOR, 'commit', '-q', '-m', 'feat: each note shows when it was written'])

  const lead = createSessionRow(ctx, {
    featureId: feature.id,
    kind: 'chat',
    worktreePath: folder,
    model: MODEL,
  })
  markSessionEnded(ctx, lead.id)
  exchange(lead.id, 1, 'Each note should show when it was written.', 'On it: the dates go after each note.')

  // The lead's ready turn: checks pass, then the ready call posts the summary and runcastle merges.
  appendThreadEvent(lead.id, { type: 'turn_started' })
  appendThreadEvent(lead.id, {
    type: 'agent_text',
    messageId: 'm_ready',
    text: 'The checks pass. Look at the notes list: each note ends with its date. I checked it with the notes tests.',
  })
  const ready = await declareReady(
    ctx,
    feature.id,
    {
      scenarios: [],
      checksPassed: true,
      summary: {
        got: 'Every note in the list now shows when it was written.',
        leftUndone: ['Sorting the list by date.'],
      },
    },
    lead.id,
  )
  if (!ready.autoMerge?.merged) throw new Error(`the feature did not merge itself: ${ready.autoMerge?.why ?? 'no merge attempted'}`)
  appendThreadEvent(lead.id, { type: 'turn_ended', reason: 'end_turn' })
  // The merge's cleanup (the feature folder) runs on after the call: let it finish before the database closes.
  await cleanupDone({ featureId: feature.id })

  return `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}`
})
