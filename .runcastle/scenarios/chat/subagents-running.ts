/**
 * Scenario: a project chat whose turn has ended while two subagents it started
 * still run in the background (a-better-message-box). The message box shows
 * them on its top edge: a spinner, "2 subagents", the newest one's title and
 * how long it has run; a click lists both.
 *
 * Nothing runs: the chat is a log whose last `tasks` event still lists the
 * subagents. Run by the project's scenario runner (`bun {file}`) inside a test
 * drive of runcastle, like `progress-updates.ts`; it prints the chat's page as
 * `ENTRY_URL=…`. `SCENARIO_PROJECT` names a different project to seed.
 */
import type { ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { MODEL, done, registeredProject, runScenario, say, scenarioRun } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const MODEL_LABEL = 'Opus 5.5'


/** The chat's log: each body with how many seconds into the chat it happened. `start` dates the subagents. */
function conversation(start: number): Array<[number, ThreadEventBody]> {
  const agents = [
    { id: 'agent_tests', title: 'Update the export tests', startedAt: start + 8_000 },
    { id: 'agent_docs', title: 'Check the README against the new export', startedAt: start + 12_000 },
  ]
  return [
    [0, { type: 'model', model: MODEL.id, label: MODEL_LABEL }],
    [1, { type: 'prompt', id: 'p_1', text: 'Notes should keep their headings in the PDF. Update the tests and check the README while you are at it.', source: 'human' }],
    [2, { type: 'turn_started' }],
    [5, done('c_1', 'read', 'Read src/server/export.ts')],
    [8, { type: 'tasks', tasks: [], agents: [agents[0]!] }],
    [12, { type: 'tasks', tasks: [], agents }],
    [20, say('msg_1', 'Two subagents are on it: one updates the export tests, one checks the README. I will report when both are back.')],
    [21, { type: 'turn_ended', reason: 'end_turn' }],
  ]
}

await runScenario('subagents-running', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  const run = scenarioRun()
  const chat = createSessionRow(ctx, {
    projectId: project.id,
    kind: 'project',
    worktreePath: project.repoPath,
    model: MODEL,
  })
  setSessionTitle(ctx, chat.id, `Subagents running ${run}`)
  markSessionEnded(ctx, chat.id)

  const start = Date.now() - 3 * 60_000
  const events = conversation(start).map(([seconds, body], i) => ({ ...body, i, at: start + seconds * 1000 }) as ThreadEvent)
  seedThreadLog(chat.id, events)

  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`
})
