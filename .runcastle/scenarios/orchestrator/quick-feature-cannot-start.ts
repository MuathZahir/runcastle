/**
 * Scenario: a quick feature the orchestrator started, whose branch could not be
 * made (features-start-faster decision 2; one-lasting-orchestrator-chat
 * decision 2).
 *
 * The orchestrator's reply links the feature. Its page says "Couldn't start"
 * with git's reason, the sidebar shows it in red, and its brief is whole. Git
 * refused the branch once, through a hook in the demo repo that removes itself,
 * so pressing Start then works (and launches a real agent).
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the orchestrator's chat as `ENTRY_URL=…`. A second run
 * seeds nothing twice.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { orchestratorOf } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { startSaved, startsDone } from '../../../packages/server/src/services/new-work.ts'
import { projectUrl, seedOrchestrator } from '../_fixtures/orchestrator.ts'
import { demoProject, exec, MINUTE, runScenario } from '../_fixtures/drive-seed.ts'

/** Refuses the first `feature/` branch made, then removes itself. */
const REFUSE_ONCE = `#!/bin/sh
[ "$1" = prepared ] || exit 0
grep -q ' refs/heads/feature/' || exit 0
rm -f "$0"
echo "fatal: cannot lock ref: no space left on device" >&2
exit 1
`

await runScenario('quick-feature-cannot-start', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'quick-feature-cannot-start')
  if (orchestratorOf(ctx, project.id)) return projectUrl(project)
  exec(ctx, "UPDATE projects SET session_branch = 'main' WHERE id = ?", project.id)
  const said = 'The button that adds a note says "Add". Make it say "Add note".'
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: 'Label the add button',
    oneLiner: 'The button that adds a note says "Add note".',
    brief: `## Purpose\n\n${said}\n`,
    draft: true,
  })
  const chat = await seedOrchestrator(ctx, project, Date.now() - 2 * MINUTE, [
    [0, { type: 'prompt', id: 'p_1', text: said, source: 'human' }],
    [1, { type: 'turn_started' }],
    [20, { type: 'agent_text', messageId: 'm_1', text: `Started [Label the add button](feature:${feature.slug}).` }],
    [21, { type: 'turn_ended', reason: 'end_turn' }],
  ])
  exec(ctx, 'UPDATE features SET started_in_thread_id = ? WHERE id = ?', chat, feature.id)
  const hooks = join(project.repoPath, '.git', 'hooks')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(join(hooks, 'reference-transaction'), REFUSE_ONCE, { mode: 0o755 })
  startSaved(ctx, [feature], 'main', {})
  await startsDone()
  return projectUrl(project)
})
