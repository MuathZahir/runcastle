/**
 * A long chat's log, shared by the scenarios that open one: numbered turns, each
 * a question, a few reads and edits, a test run that printed about 8 KB, an
 * answer and a changes card.
 */
import type { FileChange, ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { HOUR, MODEL } from './drive-seed.ts'

const MODEL_LABEL = 'Opus 5.5'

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

/** Write session `id`'s log: the model, its `/` list, then `turns` turns, the first six hours ago. */
export function seedLongChat(id: string, turns: number): void {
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
  for (let k = 1; k <= turns; k++) bodies.push(...turn(k))
  const start = Date.now() - 6 * HOUR
  seedThreadLog(id, bodies.map((body, i) => ({ ...body, i, at: start + i * 15_000 }) as ThreadEvent))
}
