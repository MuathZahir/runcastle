/**
 * Scenario: an orchestrator chat in runcastle-demo whose agent went silent in
 * the middle of a turn, so runcastle stopped that turn (chats-never-get-stuck
 * decision 4). The chat says why it was stopped, is not "Working", and answers
 * the next message.
 *
 * The limit is 30 minutes and has no setting, so the silent turn is written
 * into the log as the agent host logs one (`stall` in
 * packages/server/src/threads/host.ts), after one short real turn that makes
 * the chat able to answer (`_fixtures/real-agent.ts`). The limit itself is
 * tested in packages/server/test/agent-host-never-stuck.test.ts.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints that chat's page as `ENTRY_URL=…`.
 */
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { runScenario } from '../_fixtures/drive-seed.ts'
import { answeredAndStopped } from '../_fixtures/real-agent.ts'

await runScenario('stopped-for-silence', async (ctx) => {
  const { chat, page } = await answeredAndStopped(ctx, process.env.SCENARIO_PROJECT || 'runcastle-demo', 'Ready.')
  const why = 'no progress for 30 minutes'
  appendThreadEvent(chat.id, { type: 'prompt', id: 'p_silent', text: 'Which features are waiting on me?', source: 'human' })
  appendThreadEvent(chat.id, { type: 'process', state: 'starting' })
  appendThreadEvent(chat.id, { type: 'process', state: 'running' })
  appendThreadEvent(chat.id, { type: 'turn_started' })
  appendThreadEvent(chat.id, { type: 'agent_text', messageId: 'm_silent', text: 'Let me look.' })
  appendThreadEvent(chat.id, { type: 'notice', text: `Runcastle stopped this turn as stalled: ${why}.` })
  appendThreadEvent(chat.id, { type: 'turn_ended', reason: 'error', error: `stalled: ${why}` })
  appendThreadEvent(chat.id, { type: 'process', state: 'stopped' })
  return page
})
