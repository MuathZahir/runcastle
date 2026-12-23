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
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { MODEL, registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'
import { seedLongChat } from '../_fixtures/long-chat.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const TURNS = 120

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

  seedLongChat(chat.id, TURNS)

  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}`
})
