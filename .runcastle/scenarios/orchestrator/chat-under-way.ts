/**
 * Scenario: the orchestrator's chat once it is in use
 * (one-lasting-orchestrator-chat decisions 1, 2, 5, 6).
 *
 * Over two days the human asked it a question, which made nothing; had it
 * start a small fix, now ready to test; had it open the epic Notes Sync; and
 * sent that epic one more thing. Its replies link each. What to see:
 *
 * - The project opens on this conversation, not on the home it was when empty.
 * - The top bar names the branch new work starts from, `main`, with a menu.
 * - The panel's Overview lists what waits: the fix ready to test and the Notes
 *   Sync epic's question. Notes holds two open notes.
 * - The epic's own page and its chat are the epic's: the orchestrator is not
 *   among the epics anywhere.
 *
 * Nothing runs (a scenario starts no agent). Run by the project's scenario
 * runner (`bun {file}`) inside a test drive of runcastle; it prints the
 * project's address as `ENTRY_URL=…`. A second run seeds nothing twice.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { readyToTestWhy } from '../../../packages/core/src/feature-need.ts'
import { createSessionRow, markSessionEnded, orchestratorOf } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { addNote } from '../../../packages/server/src/services/project-notes.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { branches, projectUrl, seedOrchestrator } from '../_fixtures/orchestrator.ts'
import { demoProject, exec, HOUR, MODEL, runScenario, seedEpic } from '../_fixtures/drive-seed.ts'

const SYNC = 'Notes should sync between my laptop and my phone.'
const LAST_RAN = 'Sync should also show when it last ran.'
const LABEL = 'The button that adds a note says "Add". Make it say "Add note".'

await runScenario('chat-under-way', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'chat-under-way')
  branches(project, 'main')
  if (orchestratorOf(ctx, project.id)) return projectUrl(project)
  exec(ctx, "UPDATE projects SET session_branch = 'main' WHERE id = ?", project.id)
  const now = Date.now()

  const epic = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Notes Sync',
      color: 'teal',
      icon: 'database',
      startedAgo: 26 * HOUR,
      said: SYNC,
      answered: 'Cut into three: the sync engine, conflict handling and offline edits.',
    },
    now,
  )
  const fix = await createFeature(ctx, {
    projectId: project.id,
    title: 'Label the add button',
    oneLiner: 'The button that adds a note says "Add note".',
    brief: `## Purpose\n\n${LABEL}\n`,
  })

  const turn = (n: number, at: number, said: string, answered: string): Parameters<typeof seedOrchestrator>[3] => [
    [at, { type: 'prompt', id: `p_${n}`, text: said, source: 'human' }],
    [at + 1, { type: 'turn_started' }],
    [at + 20, { type: 'agent_text', messageId: `m_${n}`, text: answered }],
    [at + 21, { type: 'turn_ended', reason: 'end_turn' }],
  ]
  const day = 24 * 3600
  const chat = await seedOrchestrator(ctx, project, now - 27 * HOUR, [
    ...turn(1, 0, 'Do notes survive a restart?', 'No. They are kept in memory, in `src/notes.ts`, and go when the server stops.'),
    ...turn(2, 3600, SYNC, `That is a body of work, so it has its own chat: [Notes Sync](epic:${epic}).`),
    ...turn(3, day, LABEL, `Started [Label the add button](feature:${fix.slug}).`),
    ...turn(4, day + 3600, LAST_RAN, `Sent to [Notes Sync](epic:${epic}), in your words.`),
  ])

  exec(ctx, 'UPDATE features SET started_in_thread_id = ? WHERE id = ?', chat, fix.id)
  const lead = createSessionRow(ctx, { featureId: fix.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, fix), model: MODEL })
  markSessionEnded(ctx, lead.id)
  setWait(ctx, lead.id, readyToTestWhy('Open a note'))
  setWait(ctx, epic, 'Which feature first? Pick one')
  addNote(ctx, project.id, 'Search should ignore accents: "cafe" finds "café".')
  addNote(ctx, project.id, 'Pinned notes could sit above the rest.')
  return projectUrl(project)
})
