import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { EventRow, Project, SessionRow } from '@runcastle/core'
import { SessionKind, isProjectSessionKind } from '@runcastle/core'
import { PROJECT_WORKTREE_SLUG, sessionDir, worktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { sessions } from '../src/db/schema'
import {
  RUNCASTLE_MCP_ALLOW_RULES,
  SESSION_BASH_READ_RULES,
  SESSION_BASH_WRITE_RULES,
  renderProjectPrompt,
  renderSettings,
} from '../src/launcher/artifacts'
import { launchProjectSession } from '../src/launcher/launcher'
import { KICKOFF_LINES, buildClaudeArgs } from '../src/launcher/runtimes/claude'
import {
  awaitProjectLandings,
  createSessionRow,
  getSessionRow,
  reportProjectLanding,
} from '../src/launcher/sessions'
import { endSession } from '../src/pty/end-session'
import { listByProject } from '../src/services/events'
import { addNote as addProjectNote } from '../src/services/project-notes'
import type { ProjectLandResult } from '../src/services/git'
import {
  PROJECT_BRANCH,
  ensureProjectWorktree,
  landProjectBranch,
  resolveSessionBranch,
} from '../src/services/git'
import { requireProjectById } from '../src/services/repo'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedProject } from './helpers/fixtures'
import { createAgentHost } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'
import { acpLaunchOf, briefOf, kickoffOf, promptsOf } from './support/thread-launch'

/**
 * The orchestrator (feature-grouping decisions 17–20): a project-scoped
 * terminal that writes the repo for real, but never the human's checkout. The
 * invariants worth pinning are the ones that would silently cost work or
 * silently widen access — where it commits, what lands, and what it may run
 * without asking.
 */

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function initRepo(dir: string): void {
  git(dir, 'init', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@runcastle.dev')
  git(dir, 'config', 'user.name', 'Runcastle Test')
  git(dir, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(dir, 'README.md'), 'base\n')
  git(dir, 'add', 'README.md')
  git(dir, 'commit', '-m', 'initial commit')
}

/** Land one commit on `branch` from a throwaway worktree — a crashed session's leftovers. */
function commitOnBranch(repoPath: string, branch: string, file: string, body: string): string {
  const branches = git(repoPath, 'branch', '--list', branch)
  if (!branches) git(repoPath, 'branch', branch, 'main')
  const wt = join(mkdtempSync(join(tmpdir(), 'rc-proj-wt-')), 'wt')
  git(repoPath, 'worktree', 'add', wt, branch)
  writeFileSync(join(wt, file), body)
  git(wt, 'add', file)
  git(wt, 'commit', '-m', `orchestrator: ${file}`)
  const tip = git(repoPath, 'rev-parse', branch)
  git(repoPath, 'worktree', 'remove', wt, '--force')
  return tip
}

/**
 * Remove a case's temp dirs. The retries are a backstop, not the fix: a case that
 * triggers a landing waits for it (see `awaitProjectLandings` in the teardown
 * below) so no git child is still holding `repoPath` by the time we get here.
 * They stay only for handles nothing in this file can account for.
 */
function removeAll(dirs: string[]): void {
  for (const d of dirs) rmTemp(d)
  dirs.length = 0
}

/** Poll until `type` shows up on the project timeline (landing is fire-and-forget). */
async function waitForProjectEvent(
  ctx: AppCtx,
  projectId: string,
  type: string,
  timeoutMs = 10_000,
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const found = listByProject(ctx, projectId).find((e) => e.type === type)
    if (found) return (found.data ?? {}) as Record<string, unknown>
    if (Date.now() > deadline) {
      throw new Error(
        `no ${type} event within ${timeoutMs}ms; saw: ${listByProject(ctx, projectId)
          .map((e) => e.type)
          .join(', ')}`,
      )
    }
    await new Promise((done) => setTimeout(done, 25))
  }
}

describe('the `project` session kind', () => {
  it('is a project-scoped kind with its own kickoff line', () => {
    expect(SessionKind.parse('project')).toBe('project')
    expect(isProjectSessionKind('project')).toBe(true)
    // …and it did not accidentally reclassify the feature kinds.
    expect(isProjectSessionKind('chat')).toBe(false)

    expect(KICKOFF_LINES.project).toContain('/runcastle:project')
    expect(KICKOFF_LINES.project).not.toMatch(/[\r\n]/)
  })

  /**
   * The pre-approved `git add`/`git commit` rules are justified in code by talk
   * worktrees being docs-only, so even a blind `git add` can only touch feature
   * docs. This session can touch anything in the repo and land it on the base
   * branch, so that justification does not transfer (decision 18).
   */
  it('does not pre-approve write-shaped git commands in its settings', () => {
    const project = renderSettings('/hooks/hook-client.ts', 'project')
    for (const rule of SESSION_BASH_WRITE_RULES) {
      expect(project.permissions.allow).not.toContain(rule)
    }
    // …while the read-only git surface and our own MCP tools are unchanged.
    expect(project.permissions.allow).toEqual(
      expect.arrayContaining([...SESSION_BASH_READ_RULES, ...RUNCASTLE_MCP_ALLOW_RULES]),
    )

    // Every other kind keeps the full set (regression guard on the split).
    const chat = renderSettings('/hooks/hook-client.ts', 'chat')
    expect(chat.permissions.allow).toEqual(
      expect.arrayContaining([...SESSION_BASH_WRITE_RULES]),
    )
  })

  /**
   * The prompt no longer enumerates the tools. Tool registration is filtered by
   * audience, so the session already has each one in its tool list with a
   * schema-backed description — and a hand-written copy could only drift or, now
   * that the roster changes, name something this session was never given. It
   * keeps the POLICY (no pipeline tools here) and drops the field-level list.
   */
  it('briefs the session with its branch, its worktree, and its tool policy', () => {
    const out = renderProjectPrompt({
      project: { id: 'proj_1', name: 'acme', repoPath: '/repo' },
      branch: PROJECT_BRANCH,
      worktreePath: '/wt/__project',
      base: 'develop',
      openNotes: 0,
    })
    expect(out).toContain(PROJECT_BRANCH)
    expect(out).toContain('/wt/__project')
    // the consequence of the branch, stated where the agent will read it
    expect(out).toContain('/repo')
    // the RESOLVED session branch — the picked one, not the project's main line
    expect(out).toContain('cut from `develop`')
    expect(out).toContain('land on `develop`')
    // the roster is not restated, and no pipeline tool is offered; what a tool
    // does is its own description's (skills-become-short-rules).
    expect(out).not.toContain('## runcastle MCP tools')
    expect(out).not.toContain('get_work_record')
    expect(out).not.toContain('emit_tickets')
    expect(out).not.toContain('complete_phase')
    expect(out).toContain('/runcastle:project')
  })

  /**
   * Told only to drive the session, the agent opens by orienting — and
   * `get_project_context` is the charter plus every live ADR in full, so the
   * human waits through an exploration pass before the first word to them.
   */
  it('tells the session to open by asking the human, not by exploring', () => {
    const out = renderProjectPrompt({
      project: { id: 'proj_1', name: 'acme', repoPath: '/repo' },
      branch: PROJECT_BRANCH,
      worktreePath: '/wt/__project',
      base: 'main',
      openNotes: 0,
    })
    const task = out.slice(out.lastIndexOf('## Your task'))
    expect(task).toMatch(/open by asking/i)
    expect(task).toMatch(/do not explore/i)
  })

  /**
   * The jotted pile, named at launch so a plain New chat can OFFER triage
   * (spec: Briefing). Counted, never inlined — the texts would go stale the
   * moment a note is jotted mid-chat, so the session reads them with its tool.
   */
  it('names the open-note count only when the project has open notes', () => {
    const brief = {
      project: { id: 'proj_1', name: 'acme', repoPath: '/repo' },
      branch: PROJECT_BRANCH,
      worktreePath: '/wt/__project',
      base: 'main',
    }
    expect(renderProjectPrompt({ ...brief, openNotes: 3 })).toContain(
      'This project has 3 open notes',
    )
    // an empty pile says nothing at all, rather than "0 open notes"
    expect(renderProjectPrompt({ ...brief, openNotes: 0 })).not.toContain('open notes')
  })
})

describe('ensureProjectWorktree', () => {
  let ctx: AppCtx
  let project: Project
  let repoPath: string
  const cleanup: string[] = []
  let restoreDataDir: () => void

  beforeEach(async () => {
    const home = mkdtempSync(join(tmpdir(), 'rc-proj-home-'))
    cleanup.push(home)
    restoreDataDir = useDataDir(home)

    ctx = await makeTestCtx()
    repoPath = mkdtempSync(join(tmpdir(), 'rc-proj-repo-'))
    cleanup.push(repoPath)
    initRepo(repoPath)
    project = seedProject(ctx, repoPath)
  })

  afterEach(() => {
    restoreDataDir()
    removeAll(cleanup)
  })

  it('cuts the branch from the base tip into its own worktree, never the checkout', async () => {
    const { worktreePath } = await ensureProjectWorktree(project)

    expect(worktreePath).toBe(worktreeDir(project.id, PROJECT_WORKTREE_SLUG))
    expect(worktreePath).not.toBe(project.repoPath)
    expect(git(worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(git(repoPath, 'rev-parse', 'main'))
    // the human's checkout is untouched — still on main, still clean
    expect(git(repoPath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
    expect(git(repoPath, 'status', '--porcelain')).toBe('')
  })

  it('heals an unborn HEAD before resolving and cutting the project branch', async () => {
    const unborn = mkdtempSync(join(tmpdir(), 'rc-proj-unborn-'))
    cleanup.push(unborn)
    git(unborn, 'init', '-b', 'fresh')
    git(unborn, 'config', 'user.email', 'test@runcastle.dev')
    git(unborn, 'config', 'user.name', 'Runcastle Test')
    const unbornProject = seedProject(ctx, unborn)
    const healed: string[] = []

    const result = await ensureProjectWorktree(unbornProject, undefined, () => healed.push('healed'))

    expect(result.base).toBe('fresh')
    expect(git(unborn, 'log', '-1', '--format=%s')).toBe('runcastle: initial commit')
    expect(git(unborn, 'rev-list', '--count', 'HEAD')).toBe('1')
    expect(git(unborn, 'rev-parse', PROJECT_BRANCH)).toBe(git(unborn, 'rev-parse', 'fresh'))
    expect(healed).toEqual(['healed'])
  })

  it('is idempotent across relaunches', async () => {
    const first = await ensureProjectWorktree(project)
    const second = await ensureProjectWorktree(project)
    expect(second.worktreePath).toBe(first.worktreePath)
    expect(git(second.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
  })

  /**
   * The crashed-session case. A session that died without its terminal closing
   * never reached the end-of-session landing, so its commits are still sitting
   * on `runcastle/project` — and recutting the branch from the base tip would
   * delete them. They must land first.
   */
  it('lands a crashed session’s leftovers before recutting from the base tip', async () => {
    const leftoverTip = commitOnBranch(repoPath, PROJECT_BRANCH, 'NOTES.md', 'from a dead session\n')

    const { worktreePath } = await ensureProjectWorktree(project)

    // the work is on the base branch (and so in the human's checkout)…
    expect(git(repoPath, 'rev-parse', 'main')).toBe(leftoverTip)
    expect(existsSync(join(repoPath, 'NOTES.md'))).toBe(true)
    // …and the branch was then recut at that same tip for the new session
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(leftoverTip)
    expect(git(worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
  })

  /**
   * The other half of "never clobber": when the leftovers CANNOT land, the
   * branch keeps them and the session reopens on top of its own work rather
   * than having it thrown away in the name of a fresh cut.
   */
  it('keeps leftovers that conflict with the base instead of discarding them', async () => {
    const leftoverTip = commitOnBranch(repoPath, PROJECT_BRANCH, 'SHARED.md', 'session version\n')
    // main moves under it, touching the same file — the merge will conflict
    writeFileSync(join(repoPath, 'SHARED.md'), 'human version\n')
    git(repoPath, 'add', 'SHARED.md')
    git(repoPath, 'commit', '-m', 'human edit')
    const mainTip = git(repoPath, 'rev-parse', 'main')

    const { worktreePath } = await ensureProjectWorktree(project)

    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(leftoverTip)
    expect(git(repoPath, 'rev-parse', 'main')).toBe(mainTip)
    expect(readFileSync(join(repoPath, 'SHARED.md'), 'utf8')).toBe('human version\n')
    expect(git(worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
  })

  /**
   * The retry landing was the one mutation the emit-coverage audit found silent.
   * It puts commits on the human's own branch, and a successful retry is the
   * ONLY thing that supersedes the `project.land_conflict` a failed attempt left
   * standing — without it the timeline went on saying the work was stranded
   * after it had landed. Asserted at the event choke point, wired exactly as the
   * launcher wires it.
   */
  function landingReporter(): (res: ProjectLandResult) => void {
    return (res) => reportProjectLanding(ctx, project, res, { retried: true })
  }

  /** Landing events on the project's timeline, in order. */
  function landingEvents(): EventRow[] {
    return listByProject(ctx, project.id).filter((e) => e.type.startsWith('project.land'))
  }

  it('reports a successful retry landing on the project timeline', async () => {
    commitOnBranch(repoPath, PROJECT_BRANCH, 'NOTES.md', 'from a dead session\n')

    await ensureProjectWorktree(project, landingReporter())

    const events = landingEvents()
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('project.landed')
    expect(events[0].message).toContain('1 commit(s)')
    expect(events[0].data).toMatchObject({ commits: 1, retried: true, branch: PROJECT_BRANCH })
  })

  it('reports a retry landing that conflicted, so the conflict card stays honest', async () => {
    commitOnBranch(repoPath, PROJECT_BRANCH, 'SHARED.md', 'session version\n')
    writeFileSync(join(repoPath, 'SHARED.md'), 'human version\n')
    git(repoPath, 'add', 'SHARED.md')
    git(repoPath, 'commit', '-m', 'human edit')

    await ensureProjectWorktree(project, landingReporter())

    const events = landingEvents()
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('project.land_conflict')
  })

  it('says nothing when there is nothing to land', async () => {
    await ensureProjectWorktree(project, landingReporter())

    expect(landingEvents()).toEqual([])
  })

  /**
   * The orphaned-checkout case, seen in the wild: `.git/worktrees/__project`
   * went missing while the checkout survived, so `worktree add` refused the path
   * ("already exists") on every relaunch and nothing git offers could clear it —
   * `prune` drops entries whose checkout is gone, not the reverse. The project
   * terminal stayed unlaunchable until the directory was deleted by hand.
   */
  it('reopens over a checkout whose worktree registration went missing', async () => {
    const { worktreePath } = await ensureProjectWorktree(project)
    // the orphan is a stale checkout: files from an older commit, edits nobody
    // recorded, and no way left to tell which commit it belonged to
    writeFileSync(join(worktreePath, 'README.md'), 'months out of date\n')
    writeFileSync(join(worktreePath, 'STALE.md'), 'from a long-dead session\n')
    writeFileSync(join(worktreePath, 'node_modules-marker'), 'ignored\n')
    writeFileSync(join(worktreePath, '.gitignore'), 'node_modules-marker\n')
    git(worktreePath, 'add', '.gitignore')
    git(worktreePath, 'commit', '-m', 'ignore the marker')
    rmTemp(join(repoPath, '.git', 'worktrees', PROJECT_WORKTREE_SLUG))
    expect(git(repoPath, 'worktree', 'list', '--porcelain')).not.toContain(PROJECT_WORKTREE_SLUG)

    const { worktreePath: reopened } = await ensureProjectWorktree(project)

    expect(reopened).toBe(worktreePath)
    expect(existsSync(join(repoPath, '.git', 'worktrees', PROJECT_WORKTREE_SLUG))).toBe(true)
    expect(git(reopened, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
    // the session opens on the branch tip, not on a mountain of phantom edits
    expect(git(reopened, 'status', '--porcelain')).toBe('')
    expect(readFileSync(join(reopened, 'README.md'), 'utf8')).toBe('base\n')
    expect(existsSync(join(reopened, 'STALE.md'))).toBe(false)
    // …and the clean respects .gitignore, so an installed node_modules survives
    expect(existsSync(join(reopened, 'node_modules-marker'))).toBe(true)
  })

  /**
   * The mirror image of the case above, and the one that broke "New": the
   * checkout went missing while git KEPT its registration, so that registration
   * goes on pinning `runcastle/project` — and nothing can detach a worktree that
   * has no checkout left to detach. `git branch -D` refused the pinned branch,
   * the recut behind it hit "a branch named 'runcastle/project' already exists",
   * and the launch died there. Only `worktree prune` drops such a registration.
   */
  it('recuts a stale branch pinned by a worktree whose checkout is gone', async () => {
    const { worktreePath } = await ensureProjectWorktree(project)
    rmTemp(worktreePath)
    // git still has it registered — that is the pin the recut has to get past
    expect(git(repoPath, 'worktree', 'list', '--porcelain')).toContain(PROJECT_WORKTREE_SLUG)

    const { worktreePath: reopened } = await ensureProjectWorktree(project)

    expect(reopened).toBe(worktreePath)
    expect(git(reopened, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(git(repoPath, 'rev-parse', 'main'))
  })
})

describe('launching, resuming and landing an orchestrator', () => {
  let ctx: AppCtx
  let project: Project
  let repoPath: string
  const cleanup: string[] = []
  let restoreDataDir: () => void

  beforeEach(async () => {
    const home = mkdtempSync(join(tmpdir(), 'rc-projlaunch-home-'))
    cleanup.push(home)
    restoreDataDir = useDataDir(home)

    ctx = await makeTestCtx()
    repoPath = mkdtempSync(join(tmpdir(), 'rc-projlaunch-repo-'))
    cleanup.push(repoPath)
    initRepo(repoPath)
    project = seedProject(ctx, repoPath)
  })

  // Ending an orchestrator kicks off a landing that is fire-and-forget in
  // production, so without this the case races the git children it just spawned:
  // they are still holding `repoPath` when `removeAll` deletes it, and Windows
  // answers an open handle with EPERM instead of waiting. Note that a landing
  // which finds nothing to land emits no event at all, so polling the timeline
  // cannot stand in for this — there would be nothing to poll for.
  afterEach(async () => {
    await awaitProjectLandings()
    restoreDataDir()
    removeAll(cleanup)
  })

  function sessionRow(id: string): SessionRow {
    const row = getSessionRow(ctx, id)
    if (!row) throw new Error(`no session ${id}`)
    return row
  }

  it('lands project work when its thread’s process stops', async () => {
    const { worktreePath } = await ensureProjectWorktree(project)
    writeFileSync(join(worktreePath, 'CODEX.md'), 'landed at exit\n')
    git(worktreePath, 'add', 'CODEX.md')
    git(worktreePath, 'commit', '-m', 'codex project work')
    const session = createSessionRow(ctx, {
      projectId: project.id,
      kind: 'project',
      worktreePath,
      model: { id: 'gpt-5', runtime: 'codex' },
    })
    const host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH, lifecycle: threadLifecycle(ctx) })
    await host.prompt(session.id, { text: 'hi' }, { source: 'human' })
    await vi.waitFor(() => expect(getSessionRow(ctx, session.id)?.status).toBe('live'))

    await host.stop(session.id, 'idle')
    await awaitProjectLandings()

    expect(getSessionRow(ctx, session.id)?.status).toBe('ended')
    expect(git(repoPath, 'show', 'main:CODEX.md')).toBe('landed at exit')
    expect(listByProject(ctx, project.id).filter((e) => e.type === 'session.process_stopped')).toHaveLength(1)
  })

  it('creates a project-keyed row in its own worktree on the project branch', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })

    const row = sessionRow(sessionId)
    expect(row.kind).toBe('project')
    expect(row.projectId).toBe(project.id)
    expect(row.featureId ?? null).toBeNull()
    expect(row.worktreePath).toBe(worktreeDir(project.id, PROJECT_WORKTREE_SLUG))
    expect(row.worktreePath).not.toBe(project.repoPath)
    expect(git(row.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)

    const types = listByProject(ctx, project.id).map((e) => e.type)
    expect(types).toContain('session.launching')
  })

  it('launches as the orchestrator, prompts off, with settings that do not pre-approve commits', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const spec = await acpLaunchOf(ctx, sessionId)

    expect(spec.sessionMode).toBe('bypassPermissions')
    const settings = JSON.parse(
      readFileSync(spec.files.find((f) => f.endsWith('settings.json')) as string, 'utf8'),
    ) as { permissions: { allow: string[] } }
    expect(settings.permissions.allow).not.toContain('Bash(git add:*)')
    expect(settings.permissions.allow).not.toContain('Bash(git commit:*)')
    expect(settings.permissions.allow).toContain('Bash(git status:*)')
  })

  // The orchestrator chat is a list of threads (decision 5): New opens another beside an open one.
  it('opens a new thread for every New, whatever is open', async () => {
    const first = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const second = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const triage = await launchProjectSession(ctx, { projectId: project.id, purpose: 'triage' }, { spawn: false })

    expect(new Set([first.sessionId, second.sessionId, triage.sessionId]).size).toBe(3)
  })

  /**
   * Clicking "New", closing the conversation, and clicking "New" again — the
   * whole report behind this ticket, which used to fail the second launch with
   * "Branch with name runcastle/project already exists".
   */
  it('launches again after the first session is closed', async () => {
    const first = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const wt = sessionRow(first.sessionId).worktreePath
    writeFileSync(join(wt, 'CONTEXT.md'), '# charter\n')
    git(wt, 'add', 'CONTEXT.md')
    git(wt, 'commit', '-m', 'project: draft the charter')
    endSession(ctx, first.sessionId)
    await awaitProjectLandings()

    const second = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })

    expect(second.sessionId).not.toBe(first.sessionId)
    const reopened = sessionRow(second.sessionId).worktreePath
    expect(reopened).toBe(wt)
    expect(git(reopened, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(PROJECT_BRANCH)
    // the second session starts from the tip the first one's work landed on
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(git(repoPath, 'rev-parse', 'main'))
    expect(existsSync(join(reopened, 'CONTEXT.md'))).toBe(true)
  })

  // Which conversation a launch opens — a new one by default, a named past one
  // on request (decision 5) — lives in `project-conversations.test.ts` with the
  // rest of the list it belongs to.

  /**
   * The Notes card's "Triage N notes" door (decisions.md #6). Its briefing is the
   * conversation's opening MOVE, so it opens a new thread whatever conversation
   * it was pointed at.
   */
  it('says the triage briefing as a new thread’s first prompt, never reopening one', async () => {
    const prior = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    endSession(ctx, prior.sessionId)
    ctx.db
      .update(sessions)
      .set({ ccSessionId: 'cc-prior' })
      .where(eq(sessions.id, prior.sessionId))
      .run()
    await awaitProjectLandings()

    const { sessionId } = await launchProjectSession(
      ctx,
      { projectId: project.id, purpose: 'triage', resumeSessionId: prior.sessionId },
      { spawn: false },
    )

    expect(sessionId).not.toBe(prior.sessionId)
    const said = kickoffOf(sessionId)
    expect(promptsOf(sessionId)[0]).toMatchObject({ display: { summary: 'Routing 0 open notes' } })
    // Its name until it is routed: the sidebar's "Routing: 0 open notes" (new-work-finds-its-own-home decision 14).
    expect(sessionRow(sessionId).title).toBe('0 open notes')
    expect(said).toContain('propose_routing with `notes: true`')
    expect(said).toContain('/runcastle:project')
    expect(listByProject(ctx, project.id).map((e) => e.type)).not.toContain('session.resumed')
  })

  /** The count the system prompt states is the one the store holds when the process starts. */
  it('states the open-note count in the system prompt it starts with', async () => {
    addProjectNote(ctx, project.id, 'crumbs overflow on a long title')
    addProjectNote(ctx, project.id, 'the round page flashes on resolve')

    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })

    expect(await briefOf(ctx, sessionId)).toContain('This project has 2 open notes')
  })

  it('lands the session’s commits on the base branch when the terminal ends', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const wt = sessionRow(sessionId).worktreePath
    writeFileSync(join(wt, 'CONTEXT.md'), '# charter\n')
    git(wt, 'add', 'CONTEXT.md')
    git(wt, 'commit', '-m', 'project: draft the charter')

    endSession(ctx, sessionId)

    const data = await waitForProjectEvent(ctx, project.id, 'project.landed')
    expect(data.commits).toBe(1)
    expect(existsSync(join(repoPath, 'CONTEXT.md'))).toBe(true)
  })

  /**
   * The seam teardown depends on. Landing is fire-and-forget, so ending a session
   * leaves git children running against the repo after the call returns — and on
   * Windows those open handles fail the removal of that directory with EPERM.
   * Awaiting the landing is the only way to know they are gone: a session that
   * wrote nothing to land emits no event, so polling the timeline cannot serve as
   * the signal in the very case that needs one.
   */
  it('exposes the fire-and-forget landing as something teardown can await', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const wt = sessionRow(sessionId).worktreePath
    writeFileSync(join(wt, 'CONTEXT.md'), '# charter\n')
    git(wt, 'add', 'CONTEXT.md')
    git(wt, 'commit', '-m', 'project: draft the charter')

    endSession(ctx, sessionId)
    // Still in flight: the landing only starts once the synchronous teardown returns.
    expect(listByProject(ctx, project.id).map((e) => e.type)).not.toContain('project.landed')

    await awaitProjectLandings()

    expect(listByProject(ctx, project.id).map((e) => e.type)).toContain('project.landed')
    // …and it is idempotent, so a teardown that waits when nothing is pending is free.
    await awaitProjectLandings()
  })

  it('keeps the branch and says so when the work cannot land', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const wt = sessionRow(sessionId).worktreePath
    writeFileSync(join(wt, 'CONTEXT.md'), 'session version\n')
    git(wt, 'add', 'CONTEXT.md')
    git(wt, 'commit', '-m', 'project: charter')
    const projectTip = git(repoPath, 'rev-parse', PROJECT_BRANCH)

    // the human wrote the same file on the base branch meanwhile
    writeFileSync(join(repoPath, 'CONTEXT.md'), 'human version\n')
    git(repoPath, 'add', 'CONTEXT.md')
    git(repoPath, 'commit', '-m', 'human charter')

    endSession(ctx, sessionId)

    const data = await waitForProjectEvent(ctx, project.id, 'project.land_conflict')
    expect(data.commits).toBe(1)
    // nothing overwritten: the branch still holds the work for the next launch
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(projectTip)
    expect(readFileSync(join(repoPath, 'CONTEXT.md'), 'utf8')).toBe('human version\n')
  })

  /**
   * `talkToProject` is exercised through `launchProjectSession` above rather
   * than called here: the router launches for real (no `spawn:false` seam), and
   * a unit test must not spawn a terminal. What the router adds on top is the
   * pair of endpoints and the live-session lookup behind them.
   */
  it('is reachable over tRPC as talkToProject / projectSession', async () => {
    const trpc = createCallerFactory(appRouter)(ctx)
    expect(typeof trpc.project.talkToProject).toBe('function')

    expect(await trpc.project.projectSession({ projectId: project.id })).toBeNull()

    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    const open = await trpc.project.projectSession({ projectId: project.id })
    expect(open?.id).toBe(sessionId)
    expect(open?.kind).toBe('project')

    endSession(ctx, sessionId)
    expect(await trpc.project.projectSession({ projectId: project.id })).toBeNull()
  })
})

/**
 * Where the orchestrator's work lands (base-branch-control, decisions 5–6).
 * It used to be a stored project-level column, re-detected at every project
 * open, so a human's correction could not stick and nobody could see what it
 * controlled. It is now its own setting: null until somebody picks, resolved
 * stored-else-detected at each launch, and loud when a pick has gone missing.
 */
describe("the orchestrator's landing branch", () => {
  let ctx: AppCtx
  let project: Project
  let repoPath: string
  const cleanup: string[] = []
  let restoreDataDir: () => void

  beforeEach(async () => {
    const home = mkdtempSync(join(tmpdir(), 'rc-sessbranch-home-'))
    cleanup.push(home)
    restoreDataDir = useDataDir(home)

    ctx = await makeTestCtx()
    repoPath = mkdtempSync(join(tmpdir(), 'rc-sessbranch-repo-'))
    cleanup.push(repoPath)
    initRepo(repoPath)
    git(repoPath, 'branch', 'develop')
    project = seedProject(ctx, repoPath)
  })

  afterEach(async () => {
    await awaitProjectLandings()
    restoreDataDir()
    removeAll(cleanup)
  })

  const trpc = (): ReturnType<ReturnType<typeof createCallerFactory<typeof appRouter>>> =>
    createCallerFactory(appRouter)(ctx)

  /** Pick a landing branch the way the picker does, and re-read the row. */
  async function pick(value: string | null): Promise<Project> {
    await trpc().settings.update({ key: 'sessionBranch', value, projectId: project.id })
    return requireProjectById(ctx, project.id)
  }

  it('resolves to the detected main line while nobody has picked', async () => {
    expect(project.sessionBranch).toBeUndefined()
    expect(await resolveSessionBranch(project)).toBe('main')
  })

  it('resolves to the pick once a human makes one', async () => {
    expect(await resolveSessionBranch(await pick('develop'))).toBe('develop')
  })

  it('fails the launch, pointing at the picker, when a pick has gone missing', async () => {
    const picked = await pick('develop')
    git(repoPath, 'branch', '-D', 'develop')

    await expect(resolveSessionBranch(picked)).rejects.toThrow(/no longer exists/)
    // and the launch itself refuses rather than quietly re-detecting `main`
    const launch = launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    await expect(launch).rejects.toThrow(/where this chat's work should land/)
  })

  it('cuts the project branch from the picked branch and lands back onto it', async () => {
    // a commit only `develop` has, so cutting from `main` would be visible
    const wt = join(mkdtempSync(join(tmpdir(), 'rc-dev-wt-')), 'wt')
    cleanup.push(dirname(wt))
    git(repoPath, 'worktree', 'add', wt, 'develop')
    writeFileSync(join(wt, 'DEV.md'), 'develop only\n')
    git(wt, 'add', 'DEV.md')
    git(wt, 'commit', '-m', 'develop-only commit')
    const developTip = git(repoPath, 'rev-parse', 'develop')
    git(repoPath, 'worktree', 'remove', wt, '--force')

    const { worktreePath, base } = await ensureProjectWorktree(await pick('develop'))

    expect(base).toBe('develop')
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(developTip)
    expect(existsSync(join(worktreePath, 'DEV.md'))).toBe(true)

    // and the session's work lands there, not on main
    writeFileSync(join(worktreePath, 'CONTEXT.md'), 'the charter\n')
    git(worktreePath, 'add', 'CONTEXT.md')
    git(worktreePath, 'commit', '-m', 'orchestrator: charter')

    const landed = await landProjectBranch(requireProjectById(ctx, project.id), 'develop')
    expect(landed).toMatchObject({ base: 'develop', commits: 1, landed: true })
    expect(git(repoPath, 'show', 'develop:CONTEXT.md')).toBe('the charter')
    // main is where it would have gone before, and is untouched
    expect(git(repoPath, 'branch', '--contains', 'develop', '--list', 'main')).toBe('')
    expect(existsSync(join(repoPath, 'CONTEXT.md'))).toBe(false)
  })

  it('applies a pick at the next launch, never under the session already running', async () => {
    const launch = { projectId: project.id }
    const { sessionId } = await launchProjectSession(ctx, launch, { spawn: false })
    const cutFromMain = git(repoPath, 'rev-parse', PROJECT_BRANCH)
    expect(cutFromMain).toBe(git(repoPath, 'rev-parse', 'main'))

    // the pick lands mid-session: the live session keeps the branch it was cut
    const picked = await pick('develop')
    expect(git(repoPath, 'rev-parse', PROJECT_BRANCH)).toBe(cutFromMain)

    endSession(ctx, sessionId)
    await awaitProjectLandings()
    expect((await ensureProjectWorktree(picked)).base).toBe('develop')
  })

  it('reports stored, effective and detected over tRPC for the picker', async () => {
    expect(await trpc().project.sessionBranch({ projectId: project.id })).toEqual({
      stored: null,
      effective: 'main',
      detected: 'main',
    })

    await pick('develop')
    expect(await trpc().project.sessionBranch({ projectId: project.id })).toEqual({
      stored: 'develop',
      effective: 'develop',
      detected: 'main',
    })

    // clearing goes back to detection — reading never wrote the column
    await pick(null)
    expect(await trpc().project.sessionBranch({ projectId: project.id })).toEqual({
      stored: null,
      effective: 'main',
      detected: 'main',
    })
  })

  it('announces every pick on the project timeline', async () => {
    await pick('develop')
    await pick(null)

    const updates = listByProject(ctx, project.id).filter((e) => e.type === 'settings.updated')
    expect(updates.map((e) => e.data)).toEqual([
      { key: 'sessionBranch', scope: 'project', value: 'develop' },
      { key: 'sessionBranch', scope: 'project', value: null },
    ])
  })
})
