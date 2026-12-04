/**
 * Scenario: a started feature in runcastle-demo that has never run
 * (a-new-feature-waits-for-start decisions 1, 5): its branch is cut and its
 * brief is on disk, and it has no session, ticket or run. Its chat waits on
 * Start, with Plan it yourself beside it and the composer locked; opening it
 * launches nothing.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR`, through this checkout's own services — and
 * prints the inner runcastle's page for that feature's chat as `ENTRY_URL=…`,
 * which the drive resolves against its own URL.
 *
 * Pressing Start in the drive launches a real agent; the scenario itself runs
 * none. Runcastle has no sign-in, so the URL is a plain one.
 *
 * `SCENARIO_PROJECT` names a different project to seed (tests register a temp
 * repo under its own name).
 */
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'

/** The brief the agent would read on Start: written to `brief.md` on the feature branch. */
const BRIEF = `# A notes export

## Problem
Notes can only be read in the app. People want to take them elsewhere.

## Goal
A button on the notes list that downloads every note as one Markdown file.
`

await runScenario('feature-never-run', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  // A live create (no `draft`): the branch is cut and the brief written to
  // disk, and nothing is launched — no session, ticket or run.
  const run = scenarioRun()
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: `Never run ${run}`,
    oneLiner: 'Seeded by the Feature never run scenario.',
    brief: BRIEF,
  })

  return `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}/chat`
})
