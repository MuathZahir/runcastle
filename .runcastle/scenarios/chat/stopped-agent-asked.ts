/**
 * Scenario: an orchestrator chat in runcastle-demo whose agent asked a question
 * and has stopped since (the-agent-is-ready-when-you-send, decision 6). Typing
 * an answer in your own words starts that agent, in the chat and in the list of
 * waiting questions; picking a ready-made answer does not until it is sent.
 *
 * It runs one short real turn (`_fixtures/real-agent.ts` says why), then pushes
 * the question the way the agent's own tool does. Run by the project's scenario
 * runner (`bun {file}`) inside a test drive of runcastle; it seeds the DRIVEN
 * instance and prints that chat's page as `ENTRY_URL=…`. Runcastle has no
 * sign-in, so the URL is a plain one.
 */
import { pushQuestion } from '../../../packages/server/src/services/questions.ts'
import { runScenario } from '../_fixtures/drive-seed.ts'
import { answeredAndStopped } from '../_fixtures/real-agent.ts'

await runScenario('stopped-agent-asked', async (ctx) => {
  const { chat, page } = await answeredAndStopped(ctx, process.env.SCENARIO_PROJECT || 'runcastle-demo', 'One question is waiting for you.')
  pushQuestion(ctx, chat, {
    title: 'Export format',
    question: 'Which format should the notes export use?',
    context: 'Notes can only be read in the app today. Markdown opens anywhere and keeps the headings; PDF looks finished but cannot be edited.',
    recommendation: { answer: 'Markdown' },
    options: [{ label: 'Markdown' }, { label: 'PDF' }],
  })
  return page
})
