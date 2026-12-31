/**
 * Scenario: the orchestrator's chat of runcastle-demo whose agent has answered
 * once and stopped (the-agent-is-ready-when-you-send). Typing in its message
 * box starts that agent again with nothing to see; a message sent a few seconds
 * later is answered up to three seconds sooner than one sent at once.
 *
 * It runs one short real turn (`_fixtures/real-agent.ts` says why). Run by the
 * project's scenario runner (`bun {file}`) inside a test drive of runcastle; it
 * seeds the DRIVEN instance and prints that chat's page as `ENTRY_URL=…`.
 * Runcastle has no sign-in, so the URL is a plain one.
 */
import { runScenario } from '../_fixtures/drive-seed.ts'
import { answeredAndStopped } from '../_fixtures/real-agent.ts'

await runScenario('stopped-agent', async (ctx) => {
  const { page } = await answeredAndStopped(ctx, process.env.SCENARIO_PROJECT || 'runcastle-demo', 'Ready when you are.')
  return page
})
