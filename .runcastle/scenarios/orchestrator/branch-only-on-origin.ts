/**
 * Scenario: the branch you want for new work exists only on origin
 * (one-lasting-orchestrator-chat decision 5; ADR-0026).
 *
 * The repo has one local branch, `main`, so nothing has to be picked: the
 * orchestrator's top bar reads `main`. Origin also has `dev`, known from an
 * earlier fetch, and `release-3`, pushed since. Opening the menu shows
 * `origin/dev` at once and `origin/release-3` a moment later. Picking one makes
 * its local branch, and the top bar names it.
 *
 * Nothing waits for a branch, so a pick starts no agent. Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle; it prints
 * the chat as `ENTRY_URL=…`. Every run puts the repo and the pick back.
 */
import { onlyOnOrigin, projectUrl, seedOrchestrator } from '../_fixtures/orchestrator.ts'
import { demoProject, exec, HOUR, runScenario } from '../_fixtures/drive-seed.ts'

await runScenario('branch-only-on-origin', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'branch-only-on-origin')
  onlyOnOrigin(project)
  exec(ctx, 'UPDATE projects SET session_branch = NULL WHERE id = ?', project.id)
  await seedOrchestrator(ctx, project, Date.now() - HOUR, [
    [0, { type: 'prompt', id: 'p_1', text: 'Where are notes kept?', source: 'human' }],
    [1, { type: 'turn_started' }],
    [12, { type: 'agent_text', messageId: 'm_1', text: 'In memory, in `src/notes.ts`. They are gone when the server stops.' }],
    [13, { type: 'turn_ended', reason: 'end_turn' }],
  ])
  return projectUrl(project)
})
