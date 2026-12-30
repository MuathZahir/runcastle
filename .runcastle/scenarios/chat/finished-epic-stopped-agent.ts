/**
 * Scenario: a completed epic, **Billing**, in **finished-demo**, whose
 * agent answered once and stopped (docs/features/finished-chats-start-early-too).
 * Completing it took its folder and branch away. Typing in its message box
 * brings the folder back on no branch and starts the agent, with nothing to see:
 * the epic stays completed. Sending reopens it, answered by that agent.
 *
 * The project is a copy of its own, since reopening the epic cuts a branch. It
 * runs one short real turn (`_fixtures/real-agent.ts` says why). Run by the
 * project's scenario runner (`bun {file}`) inside a test drive of runcastle; it
 * seeds the DRIVEN instance and prints that chat's page as `ENTRY_URL=…`.
 * Runcastle has no sign-in, so the URL is a plain one.
 */
import { getSessionRow } from '../../../packages/server/src/launcher/sessions.ts'
import { allCleanupsDone } from '../../../packages/server/src/services/busy.ts'
import { claimEpicBranch, projectChatPlace } from '../../../packages/server/src/services/epic-branch.ts'
import { completeEpics } from '../../../packages/server/src/services/epic-close.ts'
import { writeEpicName } from '../../../packages/server/src/threads/epic-name.ts'
import { demoProject, runScenario } from '../_fixtures/drive-seed.ts'
import { answeredAndStopped } from '../_fixtures/real-agent.ts'

await runScenario('finished-epic-stopped-agent', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'finished-demo')
  const { chat, page } = await answeredAndStopped(ctx, 'finished-demo', 'Billing is done.', 'epic')
  writeEpicName(chat.id, 'Billing')
  await claimEpicBranch(ctx, project, chat.id)
  const row = getSessionRow(ctx, chat.id)
  if (!row) throw new Error('the chat is gone')
  // Its folder, with the conversation moved along, as its next launch would have it.
  await projectChatPlace(ctx, project, row)
  const done = await completeEpics(ctx, [chat.id])
  if (!done.ok) throw new Error(`the epic could not be completed: ${JSON.stringify(done)}`)
  await allCleanupsDone()
  return page
})
