/**
 * The project's one orchestrator chat, seeded with what was said in it, and the
 * repo's branches a pick for new work chooses from: what the orchestrator
 * scenarios share. `branches` and `onlyOnOrigin` run on every run and put the
 * repo's branches and checkout in place.
 */
import { existsSync } from 'node:fs'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { orchestratorThread } from '../../../packages/server/src/launcher/launcher.ts'
import { markSessionEnded, orchestratorOf } from '../../../packages/server/src/launcher/sessions.ts'
import { BRANCH_AWAITED } from '../../../packages/server/src/services/orchestrator-branch.ts'
import { emitProject } from '../../../packages/server/src/services/events.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, git, MINUTE, runScenario, timedLog } from './drive-seed.ts'

/** The project's address in the app. */
export const projectUrl = (project: Project, page = 'chat'): string => `/p/${encodeURIComponent(project.id)}/${page}`

/** The repo has a `dev` branch beside `main`; the checkout moves to `on`. */
export function branches(project: Project, on: 'dev' | 'main'): void {
  const known = git(project.repoPath, ['branch', '--format=%(refname:short)']).split('\n')
  if (!known.includes('dev')) git(project.repoPath, ['branch', 'dev'])
  if (git(project.repoPath, ['branch', '--show-current']) !== on) git(project.repoPath, ['checkout', on])
}

/**
 * The repo has only `main` and an `origin` beside it. `origin/dev` is known here
 * from an earlier fetch; `release-3` was pushed since, so only a fetch finds it.
 * Local copies an earlier pick made are removed, so each run starts the same.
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

/** The project's orchestrator chat holding `bodies`, timed in seconds from `at`, with no agent running. Seeded once. */
export async function seedOrchestrator(ctx: AppCtx, project: Project, at: number, bodies: [number, ThreadEventBody][]): Promise<string> {
  const known = orchestratorOf(ctx, project.id)
  if (known) return known.id
  const row = await orchestratorThread(ctx, project)
  exec(ctx, 'UPDATE sessions SET created_at = ? WHERE id = ?', at, row.id)
  markSessionEnded(ctx, row.id)
  seedThreadLog(row.id, timedLog(at, bodies))
  return row.id
}

export interface BranchOwed {
  /** The scenario's name, also its demo project's. */
  name: string
  /** Puts the repo's branches and checkout in place; runs on every run. */
  prepare: (project: Project) => void
  /** The project's remembered branch for new work; null for none. */
  remembered: string | null
  /** The branches the orchestrator's question offers, its pick first. */
  offered: [string, string]
  /** Why it asks, in its question. */
  because: string
}

/** The orchestrator was asked for a quick feature, and asks which branch it starts from. Opens on its chat. */
export async function branchOwedScenario({ name, prepare, remembered, offered, because }: BranchOwed): Promise<void> {
  await runScenario(name, async (ctx, dataDir) => {
    const project = await demoProject(ctx, dataDir, name)
    prepare(project)
    if (orchestratorOf(ctx, project.id)) return projectUrl(project)
    exec(ctx, 'UPDATE projects SET session_branch = ? WHERE id = ?', remembered, project.id)
    const id = await seedOrchestrator(ctx, project, Date.now() - 5 * MINUTE, [
      [0, { type: 'prompt', id: 'p_1', text: 'The button that adds a note says "Add". Make it say "Add note".', source: 'human' }],
      [1, { type: 'turn_started' }],
      [
        15,
        {
          type: 'question_pushed',
          id: 'q_branch',
          title: 'Pick a branch',
          question: 'Which branch should new work start from?',
          context: because,
          options: offered.map((label) => ({ label })),
          pick: { answer: offered[0] },
        },
      ],
      [18, { type: 'agent_text', messageId: 'm_1', text: 'That is a quick feature. It starts as soon as you pick the branch it comes from.' }],
      [19, { type: 'turn_ended', reason: 'end_turn' }],
    ])
    emitProject(ctx, project.id, {
      type: BRANCH_AWAITED,
      message: 'new work waits for you to pick the branch it starts from',
      data: { threadId: id, candidates: offered },
    })
    return projectUrl(project)
  })
}
