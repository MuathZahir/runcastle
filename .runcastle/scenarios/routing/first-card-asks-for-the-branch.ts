/**
 * Scenario: the first routing card in a project asks for the branch
 * (first-card-asks-for-the-branch).
 *
 * The project, branch-pick-demo, has two branches, `main` and `dev`, and the
 * human's checkout is on `dev`. No branch for new work is remembered yet, so
 * the two candidates differ and runcastle will not guess.
 *
 * A New chat waits on a routing card with a new epic and a quick feature. Its
 * footer reads "Pick a branch" in the warning colour and the accept button is
 * off. The menu offers `dev` ("your checkout") and `main` ("main line").
 * Picking one turns the footer into `from dev` and frees the button. That
 * Accept is a real routing: it cuts the epic's branch and the quick feature's
 * branch from the pick and remembers it for the project, so the next card
 * opens on `from dev` with nothing to pick.
 *
 * Nothing else runs (a scenario starts no agent). Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle; it prints
 * the New chat as `ENTRY_URL=…`. The project is a copy of the tiny-notes
 * fixture under `branch-pick-demo/` in the drive's data dir. A second run
 * reuses the open card; once it was accepted, the project's remembered branch
 * is cleared and a fresh card is seeded, so the pick can be tried again.
 */
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { RoutePiece, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, git, MINUTE, MODEL, runScenario, timedLog } from '../_fixtures/drive-seed.ts'

const ASKED = 'Notes should have tags you can filter by. Also the save button says "Sav".'

function piece(id: string, title: string, words: string, home: RoutePiece['home'], why: string): RoutePiece {
  return { id, title, why, words, brief: words, oneLiner: title, epicName: title, home }
}

/** The repo gains a `dev` branch beside `main`, and the checkout sits on it. */
function checkoutOnDev(project: Project): void {
  const branches = git(project.repoPath, ['branch', '--format=%(refname:short)']).split('\n')
  if (!branches.includes('dev')) git(project.repoPath, ['branch', 'dev'])
  if (git(project.repoPath, ['branch', '--show-current']) !== 'dev') git(project.repoPath, ['checkout', 'dev'])
}

/** A New chat (an unnamed project chat) whose one turn ended on a routing card that starts new work. */
function newChatWithCard(ctx: AppCtx, project: Project, at: number): string {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  exec(ctx, 'UPDATE sessions SET created_at = ? WHERE id = ?', at, row.id)
  markSessionEnded(ctx, row.id)
  const bodies: [number, ThreadEventBody][] = [
    [0, { type: 'prompt', id: 'p_1', text: ASKED, source: 'human' }],
    [1, { type: 'turn_started' }],
    [20, { type: 'agent_text', messageId: 'm_1', text: 'Two pieces. Tags are a body of work of their own, so they get an epic. The typo is a quick fix.' }],
    [
      21,
      {
        type: 'routing_proposed',
        routingId: `route_${row.id}`,
        notes: false,
        pieces: [
          piece('p1', 'Tags', 'Notes should have tags you can filter by.', { kind: 'new' }, 'No open epic covers tags.'),
          piece('p2', 'Fix the save button label', 'The save button says "Sav".', { kind: 'quick' }, 'A one-line fix with no epic.'),
        ],
      },
    ],
    [22, { type: 'turn_ended', reason: 'end_turn' }],
  ]
  seedThreadLog(row.id, timedLog(at, bodies))
  return row.id
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  const project = await demoProject(ctx, dataDir, 'branch-pick-demo')
  checkoutOnDev(project)
  const open = projectSessions(ctx, project.id, 'project').find((r) => !r.epicColor && !r.hidden)
  let chat = open?.id
  if (!chat) {
    exec(ctx, 'UPDATE projects SET session_branch = NULL WHERE id = ?', project.id)
    chat = newChatWithCard(ctx, project, Date.now() - 5 * MINUTE)
  }
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat)}`
}

await runScenario('first-card-asks-for-the-branch', seed)
