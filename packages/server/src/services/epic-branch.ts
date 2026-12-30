import { execFile, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { projectWorktreesDir } from '@runcastle/core/paths'
import { homedir } from 'node:os'
import type { Project, SessionRow } from '@runcastle/core'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { events, features, pullRequests, sessions } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError, NotFoundError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { encodeClaudeFolder } from '../move/paths'
import { chatNameOf } from '../threads/chat-name'
import { readThreadEvents } from '../threads/log'
import { givenNames } from '../threads/naming'
import { claudeTranscriptPath } from '../threads/side-channels'
import { emitForSession, emitProject } from './events'
import * as git from './git'
import { getProjectById, requireProjectById } from './repo'
import { busyOf, cleanupDone, whileMerging } from './busy'
import { agentHost } from '../threads/types'
import { mainBranchSync, refSha } from './git-refs'
import { openRequestFor, refuseWhileRequestOpen } from './pull-request-rows'
import { prepareFolder, useFolder } from './prepared-folders'

/**
 * An epic's own branch and folder (docs/features/an-epic-has-its-own-branch,
 * decisions 1-4, 10): each epic works on `epic/<slug of its name>` in a folder
 * of its own; its features are cut from that branch and merge back into it; the
 * human merges it to main with "Merge to main" or "Complete". A New chat still
 * routing has no branch: it sits on main, detached, in the one shared New chat
 * folder, and writes nothing.
 */

/** The event an epic's branch being cut leaves. */
export const EPIC_BRANCH_CUT = 'epic.branch_cut'
/** The event "Merge to main" landing the epic's branch leaves. */
export const EPIC_MERGED_TO_MAIN = 'epic.merged_to_main'
/** The event a refused "Merge to main" leaves (uncommitted files in the way, or a conflict). */
export const EPIC_MERGE_REFUSED = 'epic.merge_refused'
/** The event changing the branch an epic merges into leaves (an-epic-names-its-real-target decision 1). */
export const EPIC_TARGET_CHANGED = 'epic.target_changed'
/** The event Complete removing the epic's branch and folder leaves. */
export const EPIC_BRANCH_REMOVED = 'epic.branch_removed'

/** Why nothing an epic is asked to do is done to the project's orchestrator (one-lasting-orchestrator-chat decision 3). */
export const ORCHESTRATOR_NO_EPIC =
  'This is the project’s orchestrator chat, not an epic: it stays for good, so it cannot be renamed, completed, reopened or archived, and it has no branch or features of its own.'

/** The epic's row; an unknown id or a chat that is no epic is the caller's mistake. */
export function requireEpicRow(ctx: AppCtx, id: string): SessionRow {
  const row = getSessionRow(ctx, id)
  if (!row) throw new NotFoundError(`no epic ${id}`)
  if (row.kind !== 'project' || !row.projectId) throw new GateError('only an epic (a project chat) can be completed, reopened or archived')
  if (row.orchestrator) throw new GateError(ORCHESTRATOR_NO_EPIC)
  return row
}

/**
 * Whether the chat is an epic already: named by its orchestrator, or holding
 * features. Never the project's lasting orchestrator, whatever its log or a
 * feature's row says (one-lasting-orchestrator-chat decision 3).
 */
export function isEpic(ctx: AppCtx, chatId: string): boolean {
  if (getSessionRow(ctx, chatId)?.orchestrator) return false
  if (givenNames(readThreadEvents(chatId)).epicName !== undefined) return true
  return ctx.db.select({ id: features.id }).from(features).where(eq(features.chatId, chatId)).limit(1).get() !== undefined
}

/**
 * The branch work with no stored base starts from: the project's branch for
 * new work, else the checkout's, else the main line ({@link git.newWorkBranchOrGuess}).
 * A New chat's folder sits on it, and an epic cut by no routing card starts from it.
 */
export function epicMain(ctx: AppCtx, project: Project): Promise<string> {
  return git.newWorkBranchOrGuess(project, () =>
    emitProject(ctx, project.id, { type: 'repo.head_healed', message: 'created runcastle: initial commit so branches can be cut' }),
  )
}

/**
 * The branch the epic started from and merges back to
 * (you-choose-the-branch-when-work-starts decision 1): the one stored when its
 * branch was cut, whatever the project's branch for new work is today. A row
 * with none (a New chat still routing) answers {@link epicMain}.
 */
export function epicBaseOf(ctx: AppCtx, project: Project, row: SessionRow): Promise<string> {
  return row.epicBase ? Promise.resolve(row.epicBase) : epicMain(ctx, project)
}

/** lowercase, non-alphanumeric runs → single hyphen, trimmed; `epic` for a name with no letters. */
function slugOf(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'epic'
  )
}

/** Claims in flight, per epic: a launch and a feature start racing for one epic cut one branch. */
const claiming = new Map<string, Promise<string>>()

/**
 * The epic's branch, cut from main and stored on its row the first time it is
 * needed (decisions 1, 10): when its routing card makes the chat the epic, or,
 * for an epic open at the upgrade, at its next launch or first feature start.
 * It starts from `from` (the branch its routing card named), else the
 * project's branch for new work, and the row keeps that base for good.
 * Named from the epic's name now, unique among the repo's branches and the
 * project's other epics (`-2`, `-3`); a later rename leaves it alone. A stored
 * branch that has gone (Complete removed it, then the epic was reopened) is
 * cut again under the same name. Emits `epic.branch_cut` when it cuts one.
 */
export function claimEpicBranch(ctx: AppCtx, project: Project, id: string, from?: string): Promise<string> {
  const inFlight = claiming.get(id)
  if (inFlight) return inFlight
  const claim = cutEpicBranch(ctx, project, id, from).finally(() => claiming.delete(id))
  claiming.set(id, claim)
  return claim
}

async function cutEpicBranch(ctx: AppCtx, project: Project, id: string, from?: string): Promise<string> {
  const row = requireEpicRow(ctx, id)
  const { branch, exists } = await epicBranchName(ctx, project, row)
  if (exists) return branch
  // A branch cut again (Complete removed it, then the epic was reopened) keeps the base it had.
  const main = row.epicBase ?? from ?? (await epicMain(ctx, project))
  await git.createBranchAt(project.repoPath, branch, main)
  ctx.db.update(sessions).set({ epicBranch: branch, epicBase: main }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: EPIC_BRANCH_CUT,
    message: `the epic "${chatNameOf(ctx, id)}" works on ${branch}, cut from ${main}`,
    data: { sessionId: id, branch, base: main },
  })
  return branch
}

/** The epic's branch: the stored one, or the name it would be cut under now; and whether the repo has it. */
async function epicBranchName(ctx: AppCtx, project: Project, row: SessionRow): Promise<{ branch: string; exists: boolean }> {
  const local = new Set(await git.localBranches(project.repoPath))
  if (row.epicBranch && local.has(row.epicBranch)) return { branch: row.epicBranch, exists: true }
  const taken = new Set(
    ctx.db
      .select({ branch: sessions.epicBranch, id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.projectId, project.id), isNotNull(sessions.epicBranch)))
      .all()
      .filter((r) => r.id !== row.id)
      .map((r) => r.branch as string),
  )
  const branch =
    row.epicBranch && !taken.has(row.epicBranch) ? row.epicBranch : await git.uniqueEpicBranch(project.repoPath, slugOf(chatNameOf(ctx, row.id)), taken, local)
  return { branch, exists: false }
}

/** Where a project chat works, and on what: its folder, its epic branch (null for a New chat still routing), and main. */
export interface ProjectChatPlace {
  worktreePath: string
  branch: string | null
  base: string
}

/**
 * The folder a project chat's agent launches in (decision 1): an epic's own,
 * on its branch (cut first when it has none yet), or, for a New chat still
 * routing and the project's orchestrator, the shared folder on main, detached. The row takes the
 * folder, and a conversation it already holds is carried over to it
 * ({@link moveChatFolder}).
 */
export async function projectChatPlace(ctx: AppCtx, project: Project, row: SessionRow): Promise<ProjectChatPlace> {
  // A Complete's cleanup still removing this epic's folder finishes first.
  await cleanupDone({ threadId: row.id })
  if (!row.orchestrator && (row.epicBranch || isEpic(ctx, row.id))) {
    const branch = await claimEpicBranch(ctx, project, row.id)
    const base = await epicBaseOf(ctx, project, requireEpicRow(ctx, row.id))
    const worktreePath = await useFolder(git.epicFolder(project.id, branch), () => git.ensureEpicWorktree(project, branch, base))
    moveChatFolder(ctx, row, worktreePath)
    return { worktreePath, branch, base }
  }
  const base = await epicMain(ctx, project)
  const worktreePath = await git.ensureNewChatWorktree(project, base)
  moveChatFolder(ctx, row, worktreePath)
  return { worktreePath, branch: null, base }
}

/**
 * Where a completed or archived epic's agent opens as the human types
 * (finished-chats-start-early-too decision 1): the folder {@link projectChatPlace}
 * will give the message, made on no branch when it is not there, so the epic
 * stays finished. No branch is cut; the answer names the one that will be.
 */
export async function preparedChatPlace(ctx: AppCtx, project: Project, row: SessionRow): Promise<ProjectChatPlace> {
  if (!row.epicBranch && !isEpic(ctx, row.id)) return projectChatPlace(ctx, project, row)
  const { branch } = await epicBranchName(ctx, project, row)
  const base = await epicBaseOf(ctx, project, row)
  const worktreePath = git.epicFolder(project.id, branch)
  await prepareFolder(row.id, project.repoPath, worktreePath, [branch, base])
  moveChatFolder(ctx, row, worktreePath)
  return { worktreePath, branch, base }
}

/**
 * Move the chat's row to `worktreePath`. Claude Code keeps a conversation under
 * its folder's encoded name and resumes it only from there, so one the chat
 * already holds is copied beside the new folder's name first (the copy left
 * behind is harmless). Codex finds its conversations by id, wherever it runs.
 * A conversation recorded in a folder outside this project's worktrees (a test
 * drive's copied row naming the live install's) stays where it was recorded.
 */
export function moveChatFolder(ctx: AppCtx, row: SessionRow, worktreePath: string): void {
  if (row.worktreePath === worktreePath) return
  if (row.ccSessionId && row.projectId && !insideDir(row.worktreePath, projectWorktreesDir(row.projectId))) return
  if (row.ccSessionId && (row.runtime ?? 'claude-code') === 'claude-code') carryClaudeConversation(row.ccSessionId, worktreePath)
  ctx.db.update(sessions).set({ worktreePath }).where(eq(sessions.id, row.id)).run()
}

/** Whether `path` is `dir` or inside it. */
function insideDir(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Copy the Claude Code conversation `id` (and its subagents' folder) under `worktreePath`'s encoded name. Best-effort. */
export function carryClaudeConversation(id: string, worktreePath: string): void {
  try {
    const from = claudeTranscriptPath(id)
    if (!from) return
    const projects = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects')
    const dir = join(projects, encodeClaudeFolder(worktreePath))
    const to = join(dir, `${id}.jsonl`)
    if (resolve(from) === resolve(to)) return
    mkdirSync(dir, { recursive: true })
    cpSync(from, to)
    const sub = join(dirname(from), id)
    if (existsSync(sub) && statSync(sub).isDirectory()) cpSync(sub, join(dir, id), { recursive: true })
  } catch (err) {
    console.error(`could not carry conversation ${id} to ${worktreePath}`, err)
  }
}

/**
 * The base a feature of the epic `chatId` is cut from (decision 2): the epic's
 * branch, claimed now when it has none (an epic open at the upgrade). Undefined
 * when `chatId` is no epic, so the caller keeps its own base.
 */
export async function epicBaseFor(ctx: AppCtx, project: Project, chatId: string | null | undefined): Promise<string | undefined> {
  if (!chatId) return undefined
  const row = getSessionRow(ctx, chatId)
  // The orchestrator owns no branch: what it starts is cut from the project's (one-lasting-orchestrator-chat decision 3).
  if (row?.kind !== 'project' || row.projectId !== project.id || row.orchestrator) return undefined
  return claimEpicBranch(ctx, project, chatId)
}

/**
 * The branch a drive from the chat's page drives (decision 12): an epic's own
 * (cut now if it has none yet); undefined for a New chat still routing or no
 * project chat, whose drive drives the checkout as it is.
 */
export async function epicDriveBranch(ctx: AppCtx, project: Project, chatId: string): Promise<string | undefined> {
  const row = getSessionRow(ctx, chatId)
  if (row?.kind !== 'project' || row.projectId !== project.id || row.closedAt !== undefined || row.orchestrator) return undefined
  if (!row.epicBranch && !isEpic(ctx, chatId)) return undefined
  return claimEpicBranch(ctx, project, chatId)
}

// --- Merge to main (decision 3) ----------------------------------------------

/**
 * "Merge to main": the epic's branch merged into main in the human's checkout
 * ({@link git.mergeEpicToMain}): refused while a drive holds the slot (thrown),
 * refused on uncommitted files it would touch, a conflict aborted. Emits
 * `epic.merged_to_main` when it merged, `epic.merge_refused` when it would not.
 * An epic with no branch, or nothing ahead of main, merges nothing.
 */
export async function mergeEpicToMain(ctx: AppCtx, id: string): Promise<git.EpicMainMerge> {
  const row = requireEpicRow(ctx, id)
  // An open pull request has taken this work over (open-a-pull-request-instead-of-merging decision 1): "Merge to …" and Complete both pass here.
  refuseWhileRequestOpen(ctx, id)
  const project = requireProjectById(ctx, row.projectId as string)
  const main = await epicBaseOf(ctx, project, row)
  if (!row.epicBranch) return { ok: true, merged: false, target: main }
  const features = offMainNow(ctx, project, row).features
  const owner = { threadId: id }
  if (busyOf(owner)?.kind === 'merging') throw new GateError(`This epic is already merging to ${main}`)
  // The note lets a reload show "Merging…" (merge-answers-right-away decision 7).
  const branch = row.epicBranch
  const res = await whileMerging(ctx, owner, 'Merging…', () => git.mergeEpicToMain(project, branch, main))
  const name = chatNameOf(ctx, id)
  if (res.ok && res.merged) {
    emitForSession(ctx, row, {
      type: EPIC_MERGED_TO_MAIN,
      message: `the epic "${name}" was merged to ${main} (${row.epicBranch})`,
      data: { sessionId: id, branch: row.epicBranch, target: main, sha: res.sha ?? null, features },
    })
  } else if (!res.ok) {
    emitForSession(ctx, row, {
      type: EPIC_MERGE_REFUSED,
      message: `"Merge to ${main}" of "${name}" was refused: ${res.message}`,
      data: { sessionId: id, branch: row.epicBranch, target: main, kind: res.kind, files: res.files },
    })
  }
  return res
}

/** Remove the completed epic's folder and branch (decision 8), and forget the branch on its row. Emits `epic.branch_removed`. */
export async function removeEpicBranch(ctx: AppCtx, id: string): Promise<void> {
  const row = requireEpicRow(ctx, id)
  if (!row.epicBranch) return
  const project = requireProjectById(ctx, row.projectId as string)
  const gone = await git.removeEpicBranch(project, row.epicBranch)
  ctx.db.update(sessions).set({ epicBranch: null }).where(eq(sessions.id, id)).run()
  emitForSession(ctx, row, {
    type: EPIC_BRANCH_REMOVED,
    message: gone ? `${row.epicBranch} was merged and removed` : `${row.epicBranch} was merged; its branch could not be deleted`,
    data: { sessionId: id, branch: row.epicBranch, deleted: gone },
  })
}

// --- what is not on main (decision 4) ----------------------------------------

/** What of an epic's branch main lacks: its merged features, and whether its own notes are ahead. */
export interface OffMain {
  features: number
  notes: boolean
  /** Those features' ids, oldest merge first. */
  featureIds: string[]
}

const NONE_OFF_MAIN: OffMain = { features: 0, notes: false, featureIds: [] }

/** Computed counts, per epic, kept while main's and the epic branch's tips stay where they were. */
const offMainCache = new Map<string, { key: string; value: OffMain }>()

/**
 * The thread list's "not on main" fields for an open epic with a branch
 * (decision 4), else nothing. Cheap enough for every list read: both tips are
 * read from the repository's ref files, and the counts are worked out again
 * (one `git log`) only when one of them has moved.
 */
export function offMainFields(
  ctx: AppCtx,
  row: SessionRow,
  project?: Project | null,
): { featuresOffMain?: number; notesOffMain?: boolean; baseBranch?: string; baseBranchGone?: boolean } {
  if (row.kind !== 'project' || !row.epicBranch || row.closedAt !== undefined || !row.projectId) return {}
  const p = project ?? getProjectById(ctx, row.projectId)
  if (!p) return {}
  const off = offMainNow(ctx, p, row)
  const target = targetSync(p, row)
  // an-epic-names-its-real-target decision 8: a target this repo lost is said, never shown as "On main".
  const gone = !refSha(p.repoPath, target)
  return { featuresOffMain: off.features, notesOffMain: off.notes, baseBranch: target, ...(gone ? { baseBranchGone: true } : {}) }
}

/** The branch the epic merges into, read without git: its stored base, else the project's branch, else the main line. */
function targetSync(project: Project, row: SessionRow): string {
  return row.epicBase ?? baseBranchSync(project)
}

/** {@link offMainFields}'s counts, from the cache when neither tip moved. */
export function offMainNow(ctx: AppCtx, project: Project, row: SessionRow): OffMain {
  const ask = offMainAsk(ctx, project, row)
  if (!ask) return NONE_OFF_MAIN
  const hit = offMainCache.get(row.id)
  if (hit?.key === ask.key) return hit.value
  const log = (args: string[]) => {
    const out = spawnSync('git', args, { encoding: 'utf8', timeout: 10_000, windowsHide: true })
    return out.status === 0 ? out.stdout : null
  }
  // What a merged request carried is on the base already; a commit git no longer has (pruned) is left out of the exclusion.
  const text = log(ask.args(ask.landed)) ?? (ask.landed.length > 0 ? log(ask.args([])) : null)
  const value = countOffMain(ctx, row.id, ask.branch, text)
  offMainCache.set(row.id, { key: ask.key, value })
  return value
}

/**
 * Work out {@link offMainNow} for these epics ahead of a list that reads it of
 * each, with the server answering meanwhile (chats-never-get-stuck). An epic
 * whose tips stayed put costs no git.
 */
export async function loadOffMain(ctx: AppCtx, project: Project, rows: readonly SessionRow[]): Promise<void> {
  const log = (args: string[]) =>
    new Promise<string | null>((resolve) => execFile('git', args, { encoding: 'utf8', timeout: 10_000, windowsHide: true }, (err, out) => resolve(err ? null : out)))
  await Promise.all(
    rows.map(async (row) => {
      if (row.kind !== 'project' || row.closedAt !== undefined) return
      const ask = offMainAsk(ctx, project, row)
      if (!ask || offMainCache.get(row.id)?.key === ask.key) return
      const text = (await log(ask.args(ask.landed))) ?? (ask.landed.length > 0 ? await log(ask.args([])) : null)
      offMainCache.set(row.id, { key: ask.key, value: countOffMain(ctx, row.id, ask.branch, text) })
    }),
  )
}

/** What {@link offMainNow} asks git of an epic, and the key its answer is kept under; null when either branch is not there. */
function offMainAsk(ctx: AppCtx, project: Project, row: SessionRow): { key: string; branch: string; landed: string[]; args: (landed: readonly string[]) => string[] } | null {
  const branch = row.epicBranch
  if (!branch) return null
  const main = targetSync(project, row)
  const mainSha = refSha(project.repoPath, main)
  const branchSha = refSha(project.repoPath, branch)
  if (!mainSha || !branchSha) return null
  const landed = landedByRequest(ctx, row.id)
  return {
    key: `${main}:${mainSha}:${branchSha}:${landed.join(',')}`,
    branch,
    landed,
    args: (without) => ['-C', project.repoPath, 'log', '--first-parent', '--format=%H %P%x09%s', `${main}..${branch}`, ...without.map((sha) => `^${sha}`), '--'],
  }
}

/** The project's base branch, read without a git process: the stored session branch, else the detected main line. */
export function baseBranchSync(project: Pick<Project, 'sessionBranch' | 'repoPath'>): string {
  return project.sessionBranch?.trim() || mainBranchSync(project.repoPath)
}

/**
 * The commits of the epic's branch that reached its base through a merged pull
 * request (open-a-pull-request-instead-of-merging): what each request had
 * pushed when it merged. A squash or rebase merge on GitHub leaves those
 * commits unreachable from the base, so "not on main" could not tell them
 * landed from the history alone.
 */
function landedByRequest(ctx: AppCtx, id: string): string[] {
  return ctx.db
    .select({ sha: pullRequests.pushedSha })
    .from(pullRequests)
    .where(and(eq(pullRequests.targetId, id), eq(pullRequests.state, 'merged')))
    .all()
    .map((r) => r.sha)
    .filter((sha) => /^[0-9a-f]{7,64}$/.test(sha))
}

/**
 * Count it off its `git log`: the epic's features merged into its branch whose merge commit is
 * on the branch's own line and not on main, and whether any plain commit on
 * that line is the epic's own (not a feature's outcome record).
 */
function countOffMain(ctx: AppCtx, id: string, branch: string, log: string | null): OffMain {
  if (log === null) return NONE_OFF_MAIN
  const line = log
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [head = '', subject = ''] = l.split('\t')
      const [sha = '', ...parents] = head.trim().split(' ')
      return { sha, merge: parents.length > 1, subject }
    })
  if (line.length === 0) return NONE_OFF_MAIN
  const merged = ctx.db
    .select({ id: features.id, slug: features.slug })
    .from(features)
    .where(and(eq(features.chatId, id), eq(features.baseBranch, branch), eq(features.status, 'shipped')))
    .all()
  const shas = new Map<string, string>()
  if (merged.length) {
    const shipped = ctx.db
      .select({ featureId: events.featureId, data: events.data })
      .from(events)
      .where(and(eq(events.type, 'feature.shipped'), inArray(events.featureId, merged.map((f) => f.id))))
      .all()
    for (const e of shipped) {
      const sha = (e.data as { sha?: unknown } | null)?.sha
      if (typeof sha === 'string' && e.featureId) shas.set(e.featureId, sha)
    }
  }
  // Newest first in the log, so the oldest merge has the highest index.
  const ahead = new Map(line.map((c, i) => [c.sha, i]))
  const offMain = merged
    .flatMap((f) => {
      const at = ahead.get(shas.get(f.id) ?? '')
      return at === undefined ? [] : [{ id: f.id, at }]
    })
    .sort((a, b) => b.at - a.at)
  const outcomes = merged.map((f) => `outcome for ${f.slug}`)
  // Bringing the base back in after a request merged is a merge commit, so it is no note either.
  const notes = line.some((c) => !c.merge && !outcomes.some((o) => c.subject.endsWith(o)))
  return { features: offMain.length, notes, featureIds: offMain.map((f) => f.id) }
}

/** Forget an epic's counts (tests, and a branch that went). */
export function forgetOffMain(id?: string): void {
  if (id) offMainCache.delete(id)
  else offMainCache.clear()
}

// --- changing the epic's target (an-epic-names-its-real-target) -------------

/** The open epic with a branch whose target may change, and its project; else why not, thrown. */
function changeableEpic(ctx: AppCtx, id: string): { row: SessionRow & { epicBranch: string }; project: Project } {
  const row = requireEpicRow(ctx, id)
  if (row.closedAt !== undefined || row.archivedAt !== undefined) throw new GateError('A completed or archived epic merges nowhere; reopen it first')
  if (!row.epicBranch) throw new GateError('This epic has no branch yet')
  return { row: row as SessionRow & { epicBranch: string }, project: requireProjectById(ctx, row.projectId as string) }
}

/**
 * What changing an epic's target to `to` brings along (decision 4): the
 * commits its current target gave the epic, up to where the epic last took
 * them, that `to` lacks. `null` when the current target no longer exists, so
 * there is nothing to count from; 0 for a branch that has them all.
 */
export async function epicTargetCarried(ctx: AppCtx, id: string, to: string): Promise<{ from: string; carried: number | null }> {
  const { row, project } = changeableEpic(ctx, id)
  const from = targetSync(project, row)
  if (!refSha(project.repoPath, to)) throw new GateError(`${to} does not exist`)
  if (!refSha(project.repoPath, from) || from === to) return { from, carried: from === to ? 0 : null }
  const run = (args: string[]) => spawnSync('git', ['-C', project.repoPath, ...args], { encoding: 'utf8', windowsHide: true })
  const base = run(['merge-base', row.epicBranch, from])
  const at = base.status === 0 ? base.stdout.trim() : ''
  if (!at) return { from, carried: null }
  const out = run(['rev-list', '--count', `${to}..${at}`])
  const n = out.status === 0 ? Number.parseInt(out.stdout.trim(), 10) : Number.NaN
  return { from, carried: Number.isFinite(n) ? n : null }
}

/** What the epic's agent is told once its target changed (decision 6): bring the new one in. */
export function targetChangedLine(branch: string, from: string, to: string, fromGone: boolean): string {
  return `[runcastle] This epic now merges into ${to} (it was ${from}${fromGone ? ', which no longer exists' : ''}). Bring ${to} into ${branch} and settle any conflicts.`
}

/**
 * Point an open epic at another branch (decisions 1, 6, 8-10): the stored base
 * changes, nothing is rebased, the project's own branch for new work stays.
 * Refused while a merge runs, for the epic's own branch, and for a branch this
 * repo does not have. Emits `epic.target_changed` and wakes the epic's agent to
 * bring the new target in.
 */
export async function setEpicTarget(ctx: AppCtx, id: string, to: string): Promise<{ target: string; changed: boolean }> {
  const { row, project } = changeableEpic(ctx, id)
  if (busyOf({ threadId: id })?.kind === 'merging') throw new GateError('This epic is merging; change where it merges once that lands')
  // A request's base on GitHub does not follow a change here: while one is open, it fixes where the epic merges.
  const open = openRequestFor(ctx, id)
  if (open) throw new GateError(`Pull request #${open.number} is open into ${open.baseBranch}. Close it on GitHub to change where this epic merges.`)
  if (to === row.epicBranch) throw new GateError('An epic cannot merge into its own branch')
  if (!refSha(project.repoPath, to)) throw new GateError(`${to} does not exist`)
  const from = targetSync(project, row)
  const fromGone = !refSha(project.repoPath, from)
  if (from === to && !fromGone) return { target: to, changed: false }
  ctx.db.update(sessions).set({ epicBase: to }).where(eq(sessions.id, id)).run()
  offMainCache.delete(id)
  emitForSession(ctx, row, {
    type: EPIC_TARGET_CHANGED,
    message: `the epic "${chatNameOf(ctx, id)}" now merges into ${to} (it was ${from})`,
    data: { sessionId: id, branch: row.epicBranch, from, to },
  })
  try {
    await agentHost(ctx).prompt(id, { text: targetChangedLine(row.epicBranch, from, to, fromGone) }, { source: 'runcastle' })
  } catch (err) {
    // Best effort, as runcastle's other lines: the change stands, and the epic's briefing names the new target.
    console.error('telling the epic its new target failed', err)
  }
  return { target: to, changed: true }
}
