/**
 * Scenario: chats to open from their rows (chats-open-in-an-instant). Three
 * quick features in the sidebar, each lead's chat 120 numbered turns long with
 * about 8 KB printed by every test run. It lands on the project's home, so no
 * chat has been read yet: rest on a row and click it, click another without
 * resting, open a test run's row, type `/`.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR` — and prints the home's page as `ENTRY_URL=…`.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { createSessionRow, markSessionEnded } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { MODEL, registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'
import { seedLongChat } from '../_fixtures/long-chat.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const TURNS = 120

await runScenario('chats-behind-their-rows', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)
  const run = scenarioRun()
  for (const name of ['Third', 'Second', 'First']) {
    const feature = await createFeature(ctx, {
      projectId: project.id,
      title: `${name} long chat ${run}`,
      oneLiner: 'Seeded by the Chats behind their rows scenario.',
    })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
    markSessionEnded(ctx, lead.id)
    seedLongChat(lead.id, TURNS)
  }
  return `/p/${encodeURIComponent(project.id)}`
})
