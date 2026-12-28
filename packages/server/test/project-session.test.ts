import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Project, SessionRow } from '@runcastle/core'
import { SessionKind, isProjectSessionKind } from '@runcastle/core'
import { NEW_CHAT_WORKTREE_SLUG, sessionDir, worktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
import { createSessionRow, getSessionRow } from '../src/launcher/sessions'
import { endSession } from '../src/pty/end-session'
import { listByProject } from '../src/services/events'
import { addNote as addProjectNote } from '../src/services/project-notes'
import { epicFolder, newWorkBranch, resolveSessionBranch } from '../src/services/git'
import { claimEpicBranch, projectChatPlace } from '../src/services/epic-branch'
import { requireProjectById } from '../src/services/repo'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedProject } from './helpers/fixtures'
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

/** Remove a case's temp dirs (retried, for handles nothing in this file can account for). */
function removeAll(dirs: string[]): void {
  for (const d of dirs) rmTemp(d)
  dirs.length = 0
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
      branch: 'epic/billing',
      worktreePath: '/wt/__epic-billing',
      base: 'develop',
      openNotes: 0,
    })
    expect(out).toContain('`epic/billing`, this epic\'s own')
    expect(out).toContain('/wt/__epic-billing')
    expect(out).toContain('/repo')
    // the human merges it, into the RESOLVED session branch (an-epic-has-its-own-branch decisions 1, 3)
    expect(out).toContain('the human merges it to\n  `develop`, this epic\'s target, with "Merge to develop" or "Complete".')
    // the old landing line is gone (decision 1)
    expect(out).not.toContain('terminal closes')
    expect(out).not.toContain('git pull')
    // the roster is not restated, and no pipeline tool is offered; what a tool
    // does is its own description's (skills-become-short-rules).
    expect(out).not.toContain('## runcastle MCP tools')
    expect(out).not.toContain('get_work_record')
    expect(out).not.toContain('emit_tickets')
    expect(out).not.toContain('complete_phase')
    expect(out).toContain('/runcastle:project')
  })

  /** A New chat still routing has no branch: it sits on main, detached, and writes nothing (decision 1). */
  it('briefs a New chat that it has no branch and writes nothing', () => {
    const out = renderProjectPrompt({
      project: { id: 'proj_1', name: 'acme', repoPath: '/repo' },
      branch: null,
      worktreePath: '/wt/__new',
      base: 'main',
      openNotes: 0,
    })
    expect(out).toContain('No branch yet: this folder sits on `main`, detached')
    expect(out).toContain('Write nothing here.')
    expect(out).not.toContain('terminal closes')
  })

  /**
   * Told only to drive the session, the agent opens by orienting — and
   * `get_project_context` is the charter plus every live ADR in full, so the
   * human waits through an exploration pass before the first word to them.
   */
  it('tells the session to open by asking the human, not by exploring', () => {
    const out = renderProjectPrompt({
      project: { id: 'proj_1', name: 'acme', repoPath: '/repo' },
      branch: 'epic/billing',
      worktreePath: '/wt/__epic-billing',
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
      branch: 'epic/billing',
      worktreePath: '/wt/__epic-billing',
      base: 'main',
    }
    expect(renderProjectPrompt({ ...brief, openNotes: 3 })).toContain(
      'This project has 3 open notes',
    )
    // an empty pile says nothing at all, rather than "0 open notes"
    expect(renderProjectPrompt({ ...brief, openNotes: 0 })).not.toContain('open notes')
  })
})

describe('launching and resuming an orchestrator', () => {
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

  afterEach(() => {
    restoreDataDir()
    removeAll(cleanup)
  })

  function sessionRow(id: string): SessionRow {
    const row = getSessionRow(ctx, id)
    if (!row) throw new Error(`no session ${id}`)
    return row
  }

  it('creates a project-keyed row in the New chat folder, on main and detached', async () => {
    const { sessionId } = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })

    const row = sessionRow(sessionId)
    expect(row.kind).toBe('project')
    expect(row.projectId).toBe(project.id)
    expect(row.featureId ?? null).toBeNull()
    expect(row.epicBranch).toBeUndefined()
    expect(row.worktreePath).toBe(worktreeDir(project.id, NEW_CHAT_WORKTREE_SLUG))
    expect(row.worktreePath).not.toBe(project.repoPath)
    expect(git(row.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD')
    expect(git(row.worktreePath, 'rev-parse', 'HEAD')).toBe(git(repoPath, 'rev-parse', 'main'))
    expect(git(repoPath, 'branch', '--list', 'runcastle/project')).toBe('')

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

  /** Every New chat shares the one New chat folder, which follows main (decision 1). */
  it('opens the next New chat in the same folder, moved up to main', async () => {
    const first = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })
    endSession(ctx, first.sessionId)
    writeFileSync(join(repoPath, 'LATER.md'), 'later\n')
    git(repoPath, 'add', 'LATER.md')
    git(repoPath, 'commit', '-m', 'main moved')

    const second = await launchProjectSession(ctx, { projectId: project.id }, { spawn: false })

    const wt = sessionRow(second.sessionId).worktreePath
    expect(wt).toBe(sessionRow(first.sessionId).worktreePath)
    expect(git(wt, 'rev-parse', 'HEAD')).toBe(git(repoPath, 'rev-parse', 'main'))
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

  afterEach(() => {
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

  it('still opens a New chat when the pick has gone missing, and says the pick is gone', async () => {
    const picked = await pick('develop')
    git(repoPath, 'branch', '-D', 'develop')

    await expect(resolveSessionBranch(picked)).rejects.toThrow(/no longer exists/)
    expect(await newWorkBranch(picked)).toMatchObject({ value: null, gone: 'develop', stored: 'develop' })
    // The launch does not fail: the routing card is where the human picks another.
    await expect(launchProjectSession(ctx, { projectId: project.id }, { spawn: false })).resolves.toBeDefined()
  })

  it("cuts an epic's branch from the picked branch, and the New chat folder sits on it", async () => {
    // a commit only `develop` has, so cutting from `main` would be visible
    const wt = join(mkdtempSync(join(tmpdir(), 'rc-dev-wt-')), 'wt')
    cleanup.push(dirname(wt))
    git(repoPath, 'worktree', 'add', wt, 'develop')
    writeFileSync(join(wt, 'DEV.md'), 'develop only\n')
    git(wt, 'add', 'DEV.md')
    git(wt, 'commit', '-m', 'develop-only commit')
    const developTip = git(repoPath, 'rev-parse', 'develop')
    git(repoPath, 'worktree', 'remove', wt, '--force')

    const picked = await pick('develop')
    const chat = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
    const routing = await projectChatPlace(ctx, picked, chat)
    expect(routing).toMatchObject({ branch: null, base: 'develop' })
    expect(git(routing.worktreePath, 'rev-parse', 'HEAD')).toBe(developTip)

    const branch = await claimEpicBranch(ctx, picked, chat.id)
    expect(git(repoPath, 'rev-parse', branch)).toBe(developTip)
    const place = await projectChatPlace(ctx, picked, getSessionRow(ctx, chat.id)!)
    expect(place).toMatchObject({ branch, base: 'develop', worktreePath: epicFolder(project.id, branch) })
    expect(existsSync(join(place.worktreePath, 'DEV.md'))).toBe(true)
  })

  it("reports the project's branch for new work over tRPC, for the routing card", async () => {
    // One candidate: the checkout is on the main line.
    expect(await trpc().project.newWorkBranch({ projectId: project.id })).toEqual({
      value: 'main',
      stored: null,
      detected: 'main',
      checkout: 'main',
      branches: ['develop', 'main'],
      remoteBranches: [],
    })

    // The checkout on another branch: two candidates, so the human owes a pick.
    git(repoPath, 'checkout', '-q', 'develop')
    expect(await trpc().project.newWorkBranch({ projectId: project.id })).toMatchObject({ value: null, checkout: 'develop', detected: 'main' })

    // A checkout on a branch runcastle made is no candidate, and is not offered.
    git(repoPath, 'checkout', '-q', '-b', 'feature/x')
    expect(await trpc().project.newWorkBranch({ projectId: project.id })).toMatchObject({ value: 'main', checkout: '', branches: ['develop', 'main'] })

    await pick('develop')
    expect(await trpc().project.newWorkBranch({ projectId: project.id })).toMatchObject({ value: 'develop', stored: 'develop' })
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
