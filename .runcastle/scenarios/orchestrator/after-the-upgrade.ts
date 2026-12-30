/**
 * Scenario: a project just after the upgrade to one lasting orchestrator chat
 * (one-lasting-orchestrator-chat decision 7).
 *
 * Before it, the project had an epic, Notes Sync, and two New chats: one
 * waiting on its routing card, one that only answered a question. The upgrade
 * itself then runs, the real step. What to see:
 *
 * - The project opens on the orchestrator, empty, with the sidebar's box on top.
 * - What the human wrote in the two New chats is two open notes.
 * - The Epics page lists both chats under Archived as ended. Each still reads,
 *   with no message box: a line there leads to the orchestrator. No card is left.
 * - Notes Sync is as it was.
 *
 * Nothing runs (a scenario starts no agent). Run by the project's scenario
 * runner (`bun {file}`) inside a test drive of runcastle; it prints the
 * project's home as `ENTRY_URL=…`. A second run seeds nothing twice.
 */
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { endIdleNewChats } from '../../../packages/server/src/services/new-chats-upgrade.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { projectUrl } from '../_fixtures/orchestrator.ts'
import { demoProject, exec, HOUR, MODEL, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

/** An old New chat: one exchange, and what its turn left behind. */
function newChat(ctx: AppCtx, project: Project, ago: number, asked: string, answered: string, left: ThreadEventBody[] = []): void {
  const at = Date.now() - ago
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  exec(ctx, 'UPDATE sessions SET created_at = ? WHERE id = ?', at, row.id)
  markSessionEnded(ctx, row.id)
  seedThreadLog(
    row.id,
    timedLog(at, [
      [0, { type: 'prompt', id: 'p_1', text: asked, source: 'human' }],
      [1, { type: 'turn_started' }],
      [20, { type: 'agent_text', messageId: 'm_1', text: answered }],
      ...left.map((body): [number, ThreadEventBody] => [21, body]),
      [22, { type: 'turn_ended', reason: 'end_turn' }],
    ]),
  )
}

await runScenario('after-the-upgrade', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'after-the-upgrade')
  if (projectSessions(ctx, project.id, 'project').length > 0) return projectUrl(project)
  seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Notes Sync',
      color: 'teal',
      icon: 'database',
      startedAgo: 48 * HOUR,
      said: 'Notes should sync between my laptop and my phone.',
      answered: 'Cut into three: the sync engine, conflict handling and offline edits.',
    },
    Date.now(),
  )
  newChat(ctx, project, 20 * HOUR, 'Could notes be exported to PDF one day?', 'Yes: the notes are plain text, so it is a small job.')
  const tags = 'Notes should have tags you can filter by.'
  newChat(ctx, project, 3 * HOUR, tags, 'One piece, a quick feature.', [
    {
      type: 'routing_proposed',
      routingId: 'route_tags',
      notes: false,
      pieces: [{ id: 'p1', title: 'Tags', why: 'No open epic covers tags.', words: tags, brief: tags, oneLiner: 'Tags', epicName: 'Tags', home: { kind: 'quick' } }],
    },
  ])
  const { failed } = await endIdleNewChats(ctx)
  if (failed) throw new Error(`${failed} New chats could not be ended`)
  return projectUrl(project)
})
