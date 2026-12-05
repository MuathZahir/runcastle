/**
 * Scenario: a project chat on Opus 5.5 whose agent writes its progress updates
 * between tool calls, which the model returns as thinking
 * (the-agent-s-progress-updates-stay-in-view). One chat, two turns:
 *
 * - a turn logged with marks, as a live chat now is: updates before reads, an
 *   edit and a test run, one stretch of reasoning that stays folded, one
 *   thought that mixes reasoning with an update, and a question written as an
 *   update just before `wait_for_you`, which ends the turn;
 * - a turn logged before marks existed: its updates show by the model it ran on.
 *
 * Nothing runs: the chat is a log. Run by the project's scenario runner
 * (`bun {file}`) inside a test drive of runcastle, like `words-between-work.ts`;
 * it prints the chat's page as `ENTRY_URL=…`. `SCENARIO_PROJECT` names a
 * different project to seed.
 */
import type { ThreadEvent, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { MODEL, HOUR, done, registeredProject, runScenario, say, scenarioRun, swap, think } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const MODEL_LABEL = 'Opus 5.5'


const mark = (thoughtId: string, ...updates: string[]): ThreadEventBody => ({ type: 'thought_marked', thoughtId, updates })

/** The chat's log: each body with how many seconds into the chat it happened. */
function conversation(): Array<[number, ThreadEventBody]> {
  const docDiff = swap('  return <Page><Text>{note.body}</Text></Page>', '  return <Page size="A4">{toBlocks(note.body).map(renderBlock)}</Page>')
  const wrapDiff = swap('  code: { fontFamily: "Courier" },', '  code: { fontFamily: "Courier", flexWrap: "wrap" },')
  return [
    [0, { type: 'model', model: MODEL.id, label: MODEL_LABEL }],
    // A turn logged with marks.
    [1, { type: 'prompt', id: 'p_1', text: 'Can notes keep their headings and code blocks in the PDF? Right now everything comes out as one paragraph.', source: 'human' }],
    [2, { type: 'turn_started' }],
    [4, think('msg_1', 'Starting with the export code, to see where the note body turns into the PDF.')],
    [5, mark('msg_1', 'Starting with the export code, to see where the note body turns into the PDF.')],
    [6, done('c_1', 'read', 'Read src/server/export.ts')],
    [9, done('c_2', 'read', 'Read src/server/note-document.tsx')],
    [12, think('msg_2', 'Parsing on the client would need the PDF built in the browser, and the server already has the note; the server is simpler.')],
    [20, mark('msg_2')],
    [21, think('msg_3', 'The whole body goes into one Text node, so nothing is parsed. Parsing it into blocks on the server now.')],
    [22, mark('msg_3', 'The whole body goes into one Text node, so nothing is parsed. Parsing it into blocks on the server now.')],
    [24, done('c_3', 'edit', 'Edit src/server/note-document.tsx', { diff: { path: 'src/server/note-document.tsx', lines: docDiff } })],
    [60, think('msg_4', 'The edit is small enough that the export tests cover it. ')],
    [61, think('msg_4', 'Running the export tests.')],
    [62, mark('msg_4')],
    [62, mark('msg_4', 'Running the export tests.')],
    [63, done('c_4', 'execute', 'bun test src/server/export.test.ts')],
    [80, think('msg_5', 'Headings, lists and code blocks come through now, and the tests pass.\n\nOne thing is yours: should a long line in a code block wrap, or should the block shrink to fit the page? I would wrap it, because shrinking makes long lines too small to read.')],
    [81, mark('msg_5', 'Headings, lists and code blocks come through now, and the tests pass.\n\nOne thing is yours: should a long line in a code block wrap, or should the block shrink to fit the page? I would wrap it, because shrinking makes long lines too small to read.')],
    [82, done('c_5', 'other', 'mcp__runcastle__wait_for_you')],
    [83, { type: 'turn_ended', reason: 'end_turn', files: [{ path: 'src/server/note-document.tsx', added: 27, removed: 4, lines: docDiff }] }],
    // A turn logged before marks existed.
    [200, { type: 'prompt', id: 'p_2', text: 'Wrap them.', source: 'human' }],
    [201, { type: 'turn_started' }],
    [203, think('msg_6', 'Making long code lines wrap in the PDF styles.')],
    [205, done('c_6', 'edit', 'Edit src/server/pdf-styles.ts', { diff: { path: 'src/server/pdf-styles.ts', lines: wrapDiff } })],
    [208, think('msg_7', 'Checking the long-note test still counts its pages right.')],
    [209, done('c_7', 'execute', 'bun test src/server/export.test.ts')],
    [225, say('msg_8', 'Long lines in code blocks wrap now, and the export tests pass.')],
    [226, { type: 'turn_ended', reason: 'end_turn', files: [{ path: 'src/server/pdf-styles.ts', added: 1, removed: 1, lines: wrapDiff }] }],
  ]
}

await runScenario('progress-updates', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  const run = scenarioRun()
  const chat = createSessionRow(ctx, {
    projectId: project.id,
    kind: 'project',
    worktreePath: project.repoPath,
    model: MODEL,
  })
  setSessionTitle(ctx, chat.id, `Progress updates ${run}`)
  markSessionEnded(ctx, chat.id)

  const start = Date.now() - 2 * HOUR
  const events = conversation().map(([seconds, body], i) => ({ ...body, i, at: start + seconds * 1000 }) as ThreadEvent)
  seedThreadLog(chat.id, events)

  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`
})
