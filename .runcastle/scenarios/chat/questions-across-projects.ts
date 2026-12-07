/**
 * Scenario: questions waiting in several chats across two projects
 * (one-queue-for-every-waiting-question), opened on the all-projects
 * Questions page (`/questions`).
 *
 * - "Notes web": an epic chat ("Launch prep") asks one question carrying a
 *   picture, attached through the same check-and-copy `push_question` uses;
 *   a feature chat ("Offline drafts") asks two, one of a few choices.
 * - "Notes api": a feature chat ("Rate limits") asks one.
 *
 * The page shows four questions in three chats over two projects. The epic's
 * question names the epic and shows its picture as the chat's file card; the
 * sidebar of each project shows its own count, and opening the epic chat shows
 * its slim "1 question for you" line, which opens the Questions tab.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it seeds the DRIVEN instance and prints `ENTRY_URL=/questions`.
 * Answering a question wakes that chat's agent, as in a real chat.
 */
import { cpSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { questionFiles } from '../../../packages/server/src/threads/shown.ts'
import { MINUTE, MODEL, demoProject, done, exec, runScenario, say, scenarioRun, timedLog } from '../_fixtures/drive-seed.ts'

const FOLDER = 'questions-across-projects'
const SHOT = resolve(import.meta.dirname, '../_fixtures/review-shots/empty.png')
const MODEL_LINE: ThreadEventBody = { type: 'model', model: MODEL.id, label: 'Opus 5.5' }

const asked = (prompt: string): [number, ThreadEventBody][] => [
  [0, MODEL_LINE],
  [1, { type: 'prompt', id: 'p_1', text: prompt, source: 'human' }],
  [2, { type: 'turn_started' }],
  [5, say('m_1', "I'll read what's there and push my questions as they come up.")],
  [9, done('c_1', 'read', 'Read README.md')],
]
const ended: [number, ThreadEventBody] = [60, { type: 'turn_ended', reason: 'end_turn' }]

async function featureChat(ctx: AppCtx, project: Project, title: string, prompt: string, questions: ThreadEventBody[], ago: number): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title: `${title} ${scenarioRun()}`, oneLiner: 'Seeded by the Questions across projects scenario.' })
  const chat = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: project.repoPath, model: MODEL })
  markSessionEnded(ctx, chat.id)
  seedThreadLog(chat.id, timedLog(Date.now() - ago, [...asked(prompt), ...questions.map((q, i): [number, ThreadEventBody] => [20 + i * 10, q]), ended]))
}

await runScenario('questions-across-projects', async (ctx, dataDir) => {
  const web = await demoProject(ctx, dataDir, 'notes-web', FOLDER)
  const api = await demoProject(ctx, dataDir, 'notes-api', FOLDER)
  exec(ctx, 'UPDATE projects SET name = ? WHERE id = ?', 'Notes web', web.id)
  exec(ctx, 'UPDATE projects SET name = ? WHERE id = ?', 'Notes api', api.id)

  // The epic: its question carries a picture, checked and copied as push_question does.
  const epic = createSessionRow(ctx, { projectId: web.id, kind: 'project', worktreePath: web.repoPath, model: MODEL })
  setSessionTitle(ctx, epic.id, 'Launch prep')
  markSessionEnded(ctx, epic.id)
  mkdirSync(join(web.repoPath, 'design'), { recursive: true })
  cpSync(SHOT, join(web.repoPath, 'design', 'empty-state.png'))
  const files = questionFiles(ctx, epic, [{ path: 'design/empty-state.png', caption: 'The notes list with nothing in it, as it looks today' }])
  seedThreadLog(
    epic.id,
    timedLog(Date.now() - 40 * MINUTE, [
      ...asked('Get notes ready to launch. Cut the work and ask me what you need.'),
      [12, { type: 'title', title: 'Launch prep', by: 'orchestrator' }],
      [20, {
        type: 'question_pushed',
        id: 'q_empty',
        title: 'Empty notes list',
        question: 'Should the empty notes list get its own feature before launch?',
        context:
          'A new user lands on the notes list with nothing in it. Today it is a blank page with a small "New note" button in the corner, shown below.\n\n' +
          'A short welcome and one big "Write your first note" button is a day of work. Leaving it costs first impressions, not function.',
        pick: { answer: 'Yes, its own small feature' },
        options: [{ label: 'Yes, its own small feature' }, { label: 'After launch' }],
        files,
      }],
      ended,
    ]),
  )

  await featureChat(ctx, web, 'Offline drafts', 'Notes should keep working offline and sync later.', [
    {
      type: 'question_pushed',
      id: 'q_conflict',
      title: 'Sync conflicts',
      question: 'When the same note changed on two devices, which wins?',
      context: 'Both edits were made offline. Keeping both as two notes never loses words but leaves a mess to tidy; the newest edit winning is clean but can drop a paragraph.',
      pick: { answer: 'Keep both' },
      options: [{ label: 'Keep both', description: 'The older one gets "(conflict)" in its title' }, { label: 'Newest wins' }, { label: 'Ask on the device' }],
    },
    {
      type: 'question_pushed',
      id: 'q_limit',
      title: 'Offline storage',
      question: 'How many notes should a device keep offline?',
      context: 'Every note is a few KB; pictures are the weight. Keeping all is simplest until someone has thousands of notes with pictures.',
      pick: { answer: 'All of them' },
    },
  ], 30 * MINUTE)

  await featureChat(ctx, api, 'Rate limits', 'Add rate limits to the public API.', [
    {
      type: 'question_pushed',
      id: 'q_rate',
      title: 'Requests per minute',
      question: 'How many requests a minute should one key get?',
      context: 'The busiest real client today peaks at 40 a minute. 60 leaves it room; 600 only stops runaway scripts.',
      pick: { answer: '60' },
      options: [{ label: '60' }, { label: '600' }],
    },
  ], 20 * MINUTE)

  return '/questions'
})
