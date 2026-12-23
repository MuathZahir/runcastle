/**
 * Scenario: an orchestrator chat in runcastle-demo whose agent has answered
 * once and stopped (the-agent-is-ready-when-you-send). Typing in its message
 * box starts that agent again with nothing to see; a message sent a few seconds
 * later is answered up to three seconds sooner than one sent at once.
 *
 * An agent only starts again when its conversation really exists, so this is
 * the one scenario that runs a real agent: one short turn on Haiku, on the
 * login the drive's own agents use. The chat takes the turn through the same
 * `thread.send` as the message box, from this process, and its agent is stopped
 * before the page is printed.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it seeds the DRIVEN instance and prints that chat's page as
 * `ENTRY_URL=…`. Runcastle has no sign-in, so the URL is a plain one.
 */
import { createProjectThread } from '../../../packages/server/src/launcher/launcher.ts'
import { readThreadEvents } from '../../../packages/server/src/threads/log.ts'
import { agentHost } from '../../../packages/server/src/threads/types.ts'
import { appRouter } from '../../../packages/server/src/trpc/router.ts'
import { registeredProject, runScenario } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const TURN_LIMIT_MS = 60_000

await runScenario('stopped-agent', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)
  const { id } = await createProjectThread(ctx, project)
  const host = agentHost(ctx)
  try {
    await appRouter.createCaller(ctx).thread.send({
      threadId: id,
      text: 'Reply with only: "Ready when you are." Use no tools.',
      model: 'claude-haiku-5-5',
    })
    const deadline = Date.now() + TURN_LIMIT_MS
    while (!readThreadEvents(id).some((e) => e.type === 'turn_ended')) {
      const failed = readThreadEvents(id).find((e) => e.type === 'error')
      if (failed?.type === 'error') throw new Error(`the agent could not answer: ${failed.message}`)
      if (Date.now() > deadline) throw new Error('the agent did not answer within a minute')
      await new Promise((r) => setTimeout(r, 100))
    }
  } finally {
    await host.stopAll('idle')
  }
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(id)}`
})
