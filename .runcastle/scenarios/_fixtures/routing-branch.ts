/**
 * A routing card that starts new work (a new epic and a quick feature), in a
 * demo project whose repo and remembered branch the scenario sets: what the
 * routing scenarios share. `prepare` runs on every run to put the repo's
 * branches and checkout in place; `remembered` is the project's stored branch
 * for new work (null for none), written again whenever a fresh card is seeded,
 * so each state can be tried again once its card was accepted. `quickOnly`
 * leaves the epic out, so accepting lands on the quick feature's own page.
 */
import { existsSync } from 'node:fs'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { RoutePiece, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, git, MINUTE, MODEL, runScenario, timedLog } from './drive-seed.ts'

const ASKED_QUICK = 'The save button says "Sav".'
const ASKED = 'Notes should have tags you can filter by. Also the save button says "Sav".'

function piece(id: string, title: string, words: string, home: RoutePiece['home'], why: string): RoutePiece {
  return { id, title, why, words, brief: words, oneLiner: title, epicName: title, home }
}

/** The repo has a `dev` branch beside `main`; the checkout moves to `on`. */
export function branches(project: Project, on: 'dev' | 'main'): void {
  const known = git(project.repoPath, ['branch', '--format=%(refname:short)']).split('\n')
  if (!known.includes('dev')) git(project.repoPath, ['branch', 'dev'])
  if (git(project.repoPath, ['branch', '--show-current']) !== on) git(project.repoPath, ['checkout', on])
}

/**
 * The repo has only `main` and an `origin` beside it. `origin/dev` is known here
 * from an earlier fetch; `release-3` was pushed since, so only a fetch finds it.
 * Local copies an accepted card made are removed, so each run starts the same.
 */
export function onlyOnOrigin(project: Project): void {
  const repo = project.repoPath
  const origin = `${repo}-origin.git`
  if (!existsSync(origin)) {
    git(repo, ['clone', '--bare', '--quiet', repo, origin])
    git(repo, ['remote', 'add', 'origin', origin])
    git(origin, ['branch', 'dev', 'main'])
    git(repo, ['fetch', '--quiet', 'origin'])
    git(origin, ['branch', 'release-3', 'main'])
  }
  git(repo, ['checkout', '--quiet', 'main'])
  const local = git(repo, ['branch', '--format=%(refname:short)']).split('\n')
  for (const b of ['dev', 'release-3']) if (local.includes(b)) git(repo, ['branch', '-D', b])
  if (git(repo, ['branch', '-r', '--format=%(refname:short)']).split('\n').includes('origin/release-3')) git(repo, ['branch', '-rd', 'origin/release-3'])
}

/** A New chat (an unnamed project chat) whose one turn ended on a routing card that starts new work. */
function newChatWithCard(ctx: AppCtx, project: Project, at: number, quickOnly: boolean): string {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  exec(ctx, 'UPDATE sessions SET created_at = ? WHERE id = ?', at, row.id)
  markSessionEnded(ctx, row.id)
  const bodies: [number, ThreadEventBody][] = [
    [0, { type: 'prompt', id: 'p_1', text: quickOnly ? ASKED_QUICK : ASKED, source: 'human' }],
    [1, { type: 'turn_started' }],
    [20, { type: 'agent_text', messageId: 'm_1', text: quickOnly ? 'One piece: a quick fix.' : 'Two pieces. Tags are a body of work of their own, so they get an epic. The typo is a quick fix.' }],
    [
      21,
      {
        type: 'routing_proposed',
        routingId: `route_${row.id}`,
        notes: false,
        pieces: [
          ...(quickOnly ? [] : [piece('p1', 'Tags', 'Notes should have tags you can filter by.', { kind: 'new' }, 'No open epic covers tags.')]),
          piece('p2', 'Fix the save button label', 'The save button says "Sav".', { kind: 'quick' }, 'A one-line fix with no epic.'),
        ],
      },
    ],
    [22, { type: 'turn_ended', reason: 'end_turn' }],
  ]
  seedThreadLog(row.id, timedLog(at, bodies))
  return row.id
}

export interface BranchCard {
  /** The scenario's name, also its demo project's. */
  name: string
  /** Puts the repo's branches and checkout in place; runs on every run. */
  prepare?: (project: Project) => void
  /** The project's remembered branch for new work; null for none. */
  remembered: string | null
  /** Only the quick feature on the card, no new epic. */
  quickOnly?: boolean
}

export async function branchCardScenario({ name, prepare, remembered, quickOnly = false }: BranchCard): Promise<void> {
  await runScenario(name, async (ctx, dataDir) => {
    const project = await demoProject(ctx, dataDir, name)
    prepare?.(project)
    const open = projectSessions(ctx, project.id, 'project').find((r) => !r.epicColor && !r.hidden)
    let chat = open?.id
    if (!chat) {
      exec(ctx, 'UPDATE projects SET session_branch = ? WHERE id = ?', remembered, project.id)
      chat = newChatWithCard(ctx, project, Date.now() - 5 * MINUTE, quickOnly)
    }
    return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat)}`
  })
}
