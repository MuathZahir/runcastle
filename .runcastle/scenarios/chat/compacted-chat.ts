/**
 * Scenario: a project chat compacted twice (chats-compact-only-at-the-size-you-set):
 * once while idle, as an older log has it, and once by its agent between two
 * pieces of work, after which it carried on by itself.
 *
 * Nothing runs: the chat is a log. Run by the project's scenario runner
 * (`bun {file}`) inside a test drive of runcastle; it prints the chat's page as
 * `ENTRY_URL=…`. `SCENARIO_PROJECT` names a different project to seed.
 */
import type { ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { MODEL, HOUR, done, registeredProject, runScenario, say, scenarioRun } from '../_fixtures/drive-seed.ts'

const usage = (used: number): ThreadEventBody => ({ type: 'usage', context: { used, size: 1_000_000 } })
const started: ThreadEventBody = { type: 'turn_started' }
const ended: ThreadEventBody = { type: 'turn_ended', reason: 'end_turn' }

const LOG: ThreadEventBody[] = [
  { type: 'model', model: MODEL.id, label: 'Opus 5.5' },
  { type: 'prompt', id: 'p_1', text: 'Plan the PDF export.', source: 'human' },
  started,
  say('m_1', 'The plan is written: parse the note into blocks, then lay them out.'),
  usage(178_000),
  ended,
  { type: 'prompt', id: 'c_1', text: '/compact', source: 'runcastle', hidden: true, compaction: 'idle' },
  started,
  { type: 'compacted', trigger: 'idle', before: 178_000 },
  usage(41_000),
  ended,
  { type: 'prompt', id: 'p_2', text: 'Build the parser, then the layout.', source: 'human' },
  started,
  done('t_1', 'execute', 'bun test src/server/parse.test.ts'),
  say('m_2', 'The parser is done and committed. Compacting before the layout.'),
  usage(192_000),
  ended,
  { type: 'prompt', id: 'c_2', text: '/compact Keep in the summary: the parser is done', source: 'runcastle', hidden: true, compaction: 'agent', carriesOn: true },
  started,
  { type: 'compacted', trigger: 'agent', before: 192_000 },
  usage(38_000),
  ended,
  { type: 'prompt', id: 'p_3', text: '[runcastle] Your chat was compacted, as you asked.\nCarry on: build the layout', source: 'runcastle', display: { summary: 'Carrying on after compacting' } },
  started,
  done('t_2', 'execute', 'bun test src/server/layout.test.ts'),
  say('m_3', 'The layout is built too, and its tests pass.'),
  usage(64_000),
  ended,
]

await runScenario('compacted-chat', async (ctx) => {
  const project = registeredProject(ctx, process.env.SCENARIO_PROJECT || 'runcastle-demo')
  const chat = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  setSessionTitle(ctx, chat.id, `Compacted chat ${scenarioRun()}`)
  markSessionEnded(ctx, chat.id)
  const start = Date.now() - 2 * HOUR
  seedThreadLog(chat.id, LOG.map((body, i) => ({ ...body, i, at: start + i * 20_000 }) as ThreadEvent))
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`
})
