/**
 * Scenario: the orchestrator's chat of runcastle-demo whose agent sent a helper,
 * answered once and stopped (chats-never-get-stuck). Starting that agent again
 * makes it repeat that the helper finished. Runcastle used to take the repeat
 * for work the agent began by itself, so a message sent then could wait for
 * ever under "Working". Any message sent here is answered.
 *
 * It runs one short real turn with one helper (`_fixtures/real-agent.ts` says
 * why). Run by the project's scenario runner (`bun {file}`) inside a test drive
 * of runcastle; it seeds the DRIVEN instance and prints that chat's page as
 * `ENTRY_URL=…`. Runcastle has no sign-in, so the URL is a plain one.
 */
import { readThreadEvents } from '../../../packages/server/src/threads/log.ts'
import { runScenario } from '../_fixtures/drive-seed.ts'
import { askedAndStopped } from '../_fixtures/real-agent.ts'

await runScenario('stopped-agent-with-a-helper', async (ctx) => {
  const { chat, page } = await askedAndStopped(
    ctx,
    process.env.SCENARIO_PROJECT || 'runcastle-demo',
    'Use the Agent tool once, in the foreground, to start one general-purpose helper whose whole task is: reply with the word "done" and use no tools. ' +
      'When it has answered, reply with only: "The helper is done." Use no other tools.',
  )
  if (!readThreadEvents(chat.id).some((e) => e.type === 'subagent')) throw new Error('the agent answered without sending a helper; run the scenario again')
  return page
})
