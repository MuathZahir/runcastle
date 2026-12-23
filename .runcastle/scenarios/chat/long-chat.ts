/**
 * Scenario: a long chat (chats-open-fast). A hundred and twenty numbered turns, each a
 * question, a few reads and edits, an answer and a changes card, about 1,000
 * events in all: more than the ~400 a chat opens with, so it opens at its
 * latest part and reads the parts before as the reader scrolls up.
 *
 * Every turn's prompt and answer carry its number, so a skipped or doubled
 * turn shows when scrolling to the top. Every changes card has lines to open, and
 * every test run printed about 8 KB that opening its row fetches
 * (chats-open-in-an-instant). Typing `/` lists two commands.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR` — and prints the chat's page as `ENTRY_URL=…`.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import type { FileChange, ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { MODEL, HOUR, registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const MODEL_LABEL = 'Opus 5.5'
const TURNS = 120

/** What a turn's test run printed: about 8 KB, its first and last lines numbered with the turn. */
function printed(k: number): string {
  const cases = Array.from({ length: 150 }, (_, n) => `✓ step ${k} > case ${n + 1} returns its new value [0.${n}ms]`)
  return [`bun test: step ${k}`, ...cases, `150 tests passed for step ${k}`].join('\n')
}

/** One numbered turn, `k` from 1. */
function turn(k: number): ThreadEventBody[] {
  const file = `src/steps/step-${k}.ts`
  const lines = [
    { op: '-' as const, text: `export const step${k} = () => 'old ${k}'` },
    { op: '+' as const, text: `export const step${k} = () => 'new ${k}'` },
  ]
  const files: FileChange[] = [{ path: file, added: 1, removed: 1, lines }]
  return [
    { type: 'prompt', id: `p_${k}`, text: `Step ${k}: update step ${k} to its new value.`, source: 'human' },
    { type: 'turn_started' },
    { type: 'tool', call: { id: `c_${k}_1`, kind: 'read', title: `Read ${file}`, status: 'completed' } },
    { type: 'tool', call: { id: `c_${k}_2`, kind: 'search', title: `step${k}`, status: 'completed' } },
    { type: 'agent_text', messageId: `m_${k}_1`, text: `Step ${k} returns its old value. Changing it.` },
    { type: 'tool', call: { id: `c_${k}_3`, kind: 'edit', title: `Edit ${file}`, status: 'completed', diff: { path: file, lines } } },
    { type: 'tool', call: { id: `c_${k}_4`, kind: 'execute', title: 'bun test', status: 'completed', output: printed(k) } },
    { type: 'agent_text', messageId: `m_${k}_2`, text: `Done with step ${k}: it now returns 'new ${k}', and the tests pass.` },
    { type: 'turn_ended', reason: 'end_turn', files },
  ]
}

await runScenario('long-chat', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  const run = scenarioRun()
  const chat = createSessionRow(ctx, {
    projectId: project.id,
    kind: 'project',
    worktreePath: project.repoPath,
    model: MODEL,
  })
  setSessionTitle(ctx, chat.id, `Long chat ${run}`)
  markSessionEnded(ctx, chat.id)

  const bodies: ThreadEventBody[] = [
    { type: 'model', model: MODEL.id, label: MODEL_LABEL },
    {
      type: 'commands',
      commands: [
        { name: 'compact', description: 'Summarize the chat so far' },
        { name: 'review', description: 'Review the current changes' },
      ],
    },
  ]
  for (let k = 1; k <= TURNS; k++) bodies.push(...turn(k))
  const start = Date.now() - 6 * HOUR
  const events = bodies.map((body, i) => ({ ...body, i, at: start + i * 15_000 }) as ThreadEvent)
  seedThreadLog(chat.id, events)

  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`
})
