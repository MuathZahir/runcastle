import {
  briefPurpose,
  describeEpic,
  describeFeature,
  type DescribedFeature,
  type DescribedReview,
  type DescribedScenario,
  type Feature,
  githubRepoOf,
  MEDIA_BRANCH,
  MEDIA_VIDEO,
  mediaPictureUrl,
  newId,
  type Project,
  type PullRequestProposal,
  type PullRequestTarget,
  type PullRequestView,
  reviewShotUrl,
  type SessionRow,
} from '@runcastle/core'
import { featureDocsRel, isReviewShotName, reviewShotPath, reviewWalkthroughPath } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pullRequestChoices, pullRequests } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { chatNameOf } from '../threads/chat-name'
import { liveSubscriberCount, onLiveSubscribe } from './bus'
import { busyOf, type Owner, whileOpening } from './busy'
import { EPIC_MERGE_REFUSED, EPIC_MERGED_TO_MAIN, epicBaseOf, offMainNow, requireEpicRow } from './epic-branch'
import { closeMergedEpic, epicBlocked, folderDirt, requireUnblocked } from './epic-close'
import { emit, emitForSession, emitProject, type EmitInput } from './events'
import { requireNotDraft } from './features'
import * as git from './git'
import { finishShipped } from './merge'
import { promoteOutcomeDoc } from './outcome'
import { refSha } from './git-refs'
import { openRequestFor, openRequestsOf, projectsWithOpenRequests, type PullRequestRow, requestView } from './pull-request-rows'
import { getFeatureRow, getProjectById, requireProjectById, tryGetFeature } from './repo'
import { listByFeature as listFindings } from './review-findings'
import { finishedReviewPasses } from './review-package'
import { readSaw } from './review-saw'

/**
 * Pull requests opened in place of a local merge
 * (docs/features/open-a-pull-request-instead-of-merging). Built around "a
 * branch going into its base": a feature with no epic into the branch it was
 * cut from, an epic's branch into the project's base. The server pushes and
 * runs `gh` itself, with argument lists and no shell, and only from the tRPC
 * mutations the human's click calls: no agent tool reaches this file.
 */

/** A request was opened. */
export const PULL_REQUEST_OPENED = 'pull_request.opened'
/** Newer commits were pushed to an open request. */
export const PULL_REQUEST_UPDATED = 'pull_request.updated'
/** A request was found merged on GitHub; what finishing did rides on it. */
export const PULL_REQUEST_MERGED = 'pull_request.merged'
/** A request was found closed without merging: the local merge is back. */
export const PULL_REQUEST_CLOSED = 'pull_request.closed'
/** A merged request's work could not be finished on this machine. */
export const PULL_REQUEST_FINISH_FAILED = 'pull_request.finish_failed'

/** The ref the media branch's tip is kept under on this machine. Not a branch: nothing can check it out. */
const MEDIA_REF = 'refs/runcastle/media'

// --- processes ---------------------------------------------------------------

/** A command that could not start: not installed, or not on the path. */
class NotInstalled extends Error {}

/**
 * Run a command with an argument list (never a shell string) and answer its
 * output. A failure throws the command's own words: its stderr, else its
 * stdout. Prompts are off, so a push that wants a password fails rather than hangs.
 */
function run(cmd: string, args: readonly string[], opts: { cwd?: string; input?: string; timeoutMs?: number } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, [...args], {
      cwd: opts.cwd,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let out = ''
    let err = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, opts.timeoutMs ?? 120_000)
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk))
    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      reject(e.code === 'ENOENT' ? new NotInstalled(`${cmd} is not installed`) : e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve(out)
      if (timedOut) return reject(new Error(`${cmd} ${args[0] ?? ''} took too long and was stopped`))
      reject(new Error(err.trim() || out.trim() || `${cmd} ${args[0] ?? ''} failed (exit ${code ?? 'unknown'})`))
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(opts.input ?? '')
  })
}

const gitOut = (cwd: string, args: readonly string[], input?: string): Promise<string> => run('git', args, { cwd, input })

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * A request can only be opened against a branch GitHub has: one that lives on
 * this machine alone is refused with a line saying so, never pushed for the human.
 */
async function requireBaseOnRemote(repoPath: string, base: string): Promise<void> {
  const out = await gitOut(repoPath, ['ls-remote', '--heads', 'origin', `refs/heads/${base}`])
  if (!out.trim()) throw new GateError(`${base} is only on this machine, not on GitHub, so a pull request cannot be opened against it. Push ${base} first.`)
}

// --- whether the option is offered -------------------------------------------

/** Whether a project can open pull requests, and why not. */
export interface PullRequestSupport {
  ok: boolean
  /** `owner/name` when the origin is on GitHub. */
  repo: string | null
  reason: 'no-github-remote' | 'no-gh' | 'signed-out' | null
}

const SUPPORT_TTL_MS = 60_000
const supportCache = new Map<string, { at: number; value: PullRequestSupport }>()

/** `owner/name` when the project's origin is a GitHub remote: its address as git resolves it, else as its config writes it. */
async function originRepo(repoPath: string): Promise<string | null> {
  for (const args of [
    ['remote', 'get-url', 'origin'],
    ['config', '--get', 'remote.origin.url'],
  ]) {
    try {
      const repo = githubRepoOf(await gitOut(repoPath, args))
      if (repo) return repo
    } catch {
      // no origin
    }
  }
  return null
}

/**
 * Whether the pull request option is offered for the project: its origin is a
 * GitHub remote, `gh` is installed, and `gh` is signed in. Kept for a minute.
 * Never throws: anything it cannot tell reads as "not offered".
 */
export async function support(project: Pick<Project, 'id' | 'repoPath'>): Promise<PullRequestSupport> {
  const hit = supportCache.get(project.id)
  if (hit && Date.now() - hit.at < SUPPORT_TTL_MS) return hit.value
  let value: PullRequestSupport
  try {
    const repo = await originRepo(project.repoPath)
    if (!repo) value = { ok: false, repo: null, reason: 'no-github-remote' }
    else {
      try {
        await run('gh', ['auth', 'status', '--hostname', 'github.com'], { cwd: project.repoPath, timeoutMs: 15_000 })
        value = { ok: true, repo, reason: null }
      } catch (e) {
        value = { ok: false, repo, reason: e instanceof NotInstalled ? 'no-gh' : 'signed-out' }
      }
    }
  } catch {
    value = { ok: false, repo: null, reason: 'no-github-remote' }
  }
  supportCache.set(project.id, { at: Date.now(), value })
  return value
}

const SUPPORT_REFUSAL: Record<NonNullable<PullRequestSupport['reason']>, string> = {
  'no-github-remote': "This project's origin is not a GitHub repository, so a pull request cannot be opened for it.",
  'no-gh': 'The GitHub command line tool (gh) is not installed, so a pull request cannot be opened.',
  'signed-out': 'The GitHub command line tool (gh) is not signed in. Run `gh auth login`, then try again.',
}

async function requireSupport(project: Project): Promise<string> {
  const s = await support(project)
  if (!s.ok || !s.repo) throw new GateError(SUPPORT_REFUSAL[s.reason ?? 'no-github-remote'])
  return s.repo
}

// --- the remembered checkboxes -----------------------------------------------

/** The dialog's two checkboxes as the project last left them: pictures off until chosen once, the credit line on. */
export function choicesOf(ctx: AppCtx, projectId: string): { media: boolean; credit: boolean } {
  const row = ctx.db.select().from(pullRequestChoices).where(eq(pullRequestChoices.projectId, projectId)).get()
  return { media: row?.media ?? false, credit: row?.credit ?? true }
}

function rememberChoices(ctx: AppCtx, projectId: string, choices: { media: boolean; credit: boolean }): void {
  ctx.db
    .insert(pullRequestChoices)
    .values({ projectId, ...choices })
    .onConflictDoUpdate({ target: pullRequestChoices.projectId, set: choices })
    .run()
}

// --- what a request would carry ----------------------------------------------

/** One feature a request covers, with what its newest review left on this machine. */
interface Covered {
  feature: Feature
  /** The review pass whose pictures are shown; null when it had no review. */
  passId: string | null
  /** The pictures on disk, in the order the review took them. */
  shots: string[]
  video: boolean
  review: DescribedReview | null
  purpose: string | null
}

/** The work a request is for, checked and resolved. */
interface Plan {
  project: Project
  repo: string
  kind: 'feature' | 'epic'
  targetId: string
  completes: boolean
  owner: Owner
  /** The epic's row, for an epic. */
  session: SessionRow | null
  /** The epic's name; the feature's title. */
  name: string
  /** The folder's wanted name on the media branch. */
  slug: string
  branch: string
  base: string
  covered: Covered[]
}

/** What a feature's newest review left: the pass with pictures when one has them, else the newest. */
function reviewOf(ctx: AppCtx, feature: Feature): Pick<Covered, 'passId' | 'shots' | 'video' | 'review'> {
  const passes = finishedReviewPasses(ctx, feature.id)
  const withShots = passes.map((pass) => ({ pass, saw: readSaw(pass.id) })).find(({ saw }) => saw.some((e) => e.kind === 'shot'))
  const pass = withShots?.pass ?? passes[0]
  if (!pass) return { passId: null, shots: [], video: false, review: null }
  const saw = withShots?.saw ?? []
  const names = new Map<string, string>()
  const groups = new Map<string, DescribedScenario>()
  const loose: DescribedScenario = { name: null, shots: [] }
  const shots: string[] = []
  for (const entry of saw) {
    if (entry.kind === 'scenario') names.set(entry.file, entry.name)
    if (entry.kind !== 'shot' || !isReviewShotName(entry.image) || !existsSync(reviewShotPath(pass.id, entry.image))) continue
    if (shots.includes(entry.image)) continue
    shots.push(entry.image)
    const shot = { file: entry.image, caption: entry.caption }
    if (!entry.scenario) loose.shots.push(shot)
    else {
      const group = groups.get(entry.scenario) ?? { name: names.get(entry.scenario) ?? null, shots: [] }
      group.shots.push(shot)
      groups.set(entry.scenario, group)
    }
  }
  const findings = listFindings(ctx, feature.id).filter((f) => f.kind === 'defect')
  const video = existsSync(reviewWalkthroughPath(pass.id))
  return {
    passId: pass.id,
    shots,
    video,
    review: {
      mode: pass.reviewMode,
      failed: pass.failed,
      openDefects: findings.filter((f) => f.status === 'open' || f.status === 'fixing' || f.status === 'failed').length,
      scenarios: [...groups.values(), ...(loose.shots.length > 0 ? [loose] : [])],
      video,
      fixes: findings.filter((f) => f.status === 'fixed').map((f) => ({ title: f.title, detail: f.detail, fix: f.resolutionNote })),
    },
  }
}

/** A feature as a request covers it; its brief is read as `ref` holds it. */
async function cover(ctx: AppCtx, project: Project, feature: Feature, ref: string): Promise<Covered> {
  const brief = await git.fileAtRef(project.repoPath, ref, `${featureDocsRel(feature.slug)}/brief.md`)
  return { feature, purpose: brief ? briefPurpose(brief) : null, ...reviewOf(ctx, feature) }
}

/** Check the target may have a request opened for it now, and resolve what it would carry. Refusals are thrown. */
async function plan(ctx: AppCtx, target: PullRequestTarget): Promise<Plan> {
  if (target.kind === 'feature') {
    const feature = getFeatureRow(ctx, target.featureId)
    requireNotDraft(feature)
    if (feature.status === 'shipped') throw new GateError(`${feature.slug} has shipped already`)
    if (!feature.baseBranch) throw new GateError(`${feature.slug} has no recorded base branch`)
    // "Main only, for now": a feature of an epic reaches the base through its epic's request.
    if (git.isEpicBranch(feature.baseBranch)) {
      throw new GateError(`${feature.slug} merges into its epic's branch (${feature.baseBranch}). The pull request is opened from the epic.`)
    }
    refuseSecond(ctx, feature.id)
    const project = requireProjectById(ctx, feature.projectId)
    const repo = await requireSupport(project)
    return {
      project,
      repo,
      kind: 'feature',
      targetId: feature.id,
      completes: false,
      owner: { featureId: feature.id },
      session: null,
      name: feature.title,
      slug: feature.slug,
      branch: feature.branch,
      base: feature.baseBranch,
      covered: [await cover(ctx, project, feature, feature.branch)],
    }
  }
  const row = requireEpicRow(ctx, target.threadId)
  if (row.closedAt !== undefined) throw new GateError('This epic is completed already')
  if (!row.epicBranch) throw new GateError('This epic has no branch yet, so there is nothing to open a pull request for')
  // Complete's own refusals (a feature in progress, its agent working) hold for a request opened from Complete.
  if (target.completes) requireUnblocked(ctx, [row.id], 'complete')
  refuseSecond(ctx, row.id)
  const project = requireProjectById(ctx, row.projectId as string)
  const repo = await requireSupport(project)
  // The epic's own target, the branch "Merge to …" would reach (a-pull-request-targets-the-epic-s-real-branch).
  const base = await epicBaseOf(ctx, project, row)
  if (!refSha(project.repoPath, base)) throw new GateError(`${base} no longer exists. Choose where this epic merges first.`)
  const branch = row.epicBranch
  // Only what its base lacks: the features merged into the branch since it last reached the base (decision 4).
  const features = offMainNow(ctx, project, row).featureIds.flatMap((id) => tryGetFeature(ctx, id) ?? [])
  return {
    project,
    repo,
    kind: 'epic',
    targetId: row.id,
    completes: target.completes,
    owner: { threadId: row.id },
    session: row,
    name: chatNameOf(ctx, row.id),
    slug: branch.slice(git.EPIC_BRANCH_PREFIX.length) || 'epic',
    branch,
    base,
    covered: await Promise.all(features.map((f) => cover(ctx, project, f, branch))),
  }
}

function refuseSecond(ctx: AppCtx, targetId: string): void {
  const open = openRequestFor(ctx, targetId)
  if (open) throw new GateError(`Pull request #${open.number} is open for this work already (${open.url}).`)
}

/** A covered feature's folder on the media branch: the request's own for a feature, one inside it per feature for an epic. */
const folderOf = (p: Plan, top: string, c: Covered): string => (p.kind === 'feature' ? top : `${top}/${c.feature.slug}`)

const described = (p: Plan, top: string, c: Covered): DescribedFeature => ({
  title: c.feature.title,
  oneLiner: c.feature.oneLiner,
  purpose: c.purpose,
  // No record of the checks a review ran is kept, so the sentence is left out.
  checks: null,
  review: c.review,
  folder: folderOf(p, top, c),
})

/** A folder name a request may use on the media branch: one path segment of plain characters. */
const FOLDER = /^[a-z0-9][a-z0-9._-]{0,120}$/

function safeFolder(slug: string): string {
  const s = slug.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
  return FOLDER.test(s) ? s : 'request'
}

// --- the media branch (decision 5) -------------------------------------------

/** The media branch's tip on the remote; null when the remote has no such branch yet. */
async function remoteMediaTip(repoPath: string): Promise<string | null> {
  const out = await gitOut(repoPath, ['ls-remote', 'origin', `refs/heads/${MEDIA_BRANCH}`])
  return out.match(/^([0-9a-f]{40,64})\s/m)?.[1] ?? null
}

/** Make sure this machine has the remote tip's objects (fetched into {@link MEDIA_REF}, never into a branch). */
async function haveMediaTip(repoPath: string, tip: string): Promise<void> {
  try {
    await gitOut(repoPath, ['cat-file', '-e', `${tip}^{commit}`])
  } catch {
    await gitOut(repoPath, ['fetch', '--no-tags', 'origin', `+refs/heads/${MEDIA_BRANCH}:${MEDIA_REF}`])
  }
}

interface TreeEntry {
  mode: string
  type: string
  sha: string
  name: string
}

/** The entries at the root of a commit's tree. */
async function rootEntries(repoPath: string, commit: string): Promise<TreeEntry[]> {
  const out = await gitOut(repoPath, ['ls-tree', '-z', commit])
  return out
    .split('\0')
    .filter(Boolean)
    .flatMap((line) => {
      const m = line.match(/^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]+)$/)
      return m ? [{ mode: m[1] as string, type: m[2] as string, sha: m[3] as string, name: m[4] as string }] : []
    })
}

async function makeTree(repoPath: string, entries: readonly TreeEntry[]): Promise<string> {
  const input = entries.map((e) => `${e.mode} ${e.type} ${e.sha}\t${e.name}\0`).join('')
  return (await gitOut(repoPath, ['mktree', '-z'], input)).trim()
}

/** A file to keep on the media branch: its path inside the request's folder, and where it is on this machine. */
interface MediaFile {
  parts: string[]
  abs: string
}

/** Write the files into git's object store as one tree, folders nested as their paths say. */
async function treeOf(repoPath: string, files: readonly MediaFile[]): Promise<string> {
  const entries: TreeEntry[] = []
  const folders = new Map<string, MediaFile[]>()
  for (const file of files) {
    const [name = '', ...rest] = file.parts
    if (rest.length === 0) {
      const sha = (await gitOut(repoPath, ['hash-object', '-w', '--', file.abs])).trim()
      entries.push({ mode: '100644', type: 'blob', sha, name })
    } else folders.set(name, [...(folders.get(name) ?? []), { parts: rest, abs: file.abs }])
  }
  for (const [name, inside] of folders) entries.push({ mode: '040000', type: 'tree', sha: await treeOf(repoPath, inside), name })
  return makeTree(repoPath, entries)
}

/** The names the request's folder may not take: what is on the media branch already. */
async function takenFolders(repoPath: string, tip: string | null): Promise<Set<string>> {
  if (!tip) return new Set()
  await haveMediaTip(repoPath, tip)
  return new Set((await rootEntries(repoPath, tip)).map((e) => e.name))
}

/** The media a request would push: every picture and walkthrough its features' reviews kept. */
function mediaFiles(p: Plan): MediaFile[] {
  return p.covered.flatMap((c) => {
    if (!c.passId) return []
    const under = p.kind === 'feature' ? [] : [c.feature.slug]
    const pass = c.passId
    return [
      ...c.shots.map((file) => ({ parts: [...under, file], abs: reviewShotPath(pass, file) })),
      ...(c.video ? [{ parts: [...under, MEDIA_VIDEO], abs: reviewWalkthroughPath(pass) }] : []),
    ]
  })
}

/**
 * Add one folder to the media branch and push it, with git's plumbing only:
 * the files become objects, the folder is added to the remote tip's tree, and
 * a commit on top of that tip is pushed. No branch is checked out and no
 * folder on disk changes.
 */
async function pushMedia(repoPath: string, folder: string, files: readonly MediaFile[], message: string): Promise<void> {
  const tip = await remoteMediaTip(repoPath)
  if (tip) await haveMediaTip(repoPath, tip)
  const before = tip ? await rootEntries(repoPath, tip) : []
  if (before.some((e) => e.name === folder)) {
    throw new GateError(`The ${MEDIA_BRANCH} branch already has a folder named ${folder}. Open the dialog again to get a new one.`)
  }
  const tree = await makeTree(repoPath, [...before, { mode: '040000', type: 'tree', sha: await treeOf(repoPath, files), name: folder }])
  const commit = (await gitOut(repoPath, ['commit-tree', tree, ...(tip ? ['-p', tip] : []), '-m', message])).trim()
  await gitOut(repoPath, ['push', 'origin', `${commit}:refs/heads/${MEDIA_BRANCH}`])
  await gitOut(repoPath, ['update-ref', MEDIA_REF, commit])
}

// --- propose (decision 3) ----------------------------------------------------

/**
 * What the Open pull request dialog shows before anything is pushed: the
 * branch and the real base, the title and description filled in from the
 * review(s), how many pictures there are, whether pushing them would add the
 * media branch to the remote, and where the app loads each picture from for
 * the preview. Pushes nothing and writes nothing.
 */
export async function propose(ctx: AppCtx, target: PullRequestTarget): Promise<PullRequestProposal> {
  const p = await plan(ctx, target)
  let tip: string | null = null
  let taken = new Set<string>()
  let firstMedia = false
  try {
    tip = await remoteMediaTip(p.project.repoPath)
    firstMedia = tip === null
    taken = await takenFolders(p.project.repoPath, tip)
  } catch {
    // The remote could not be asked now; opening will say why if it still cannot.
  }
  const wanted = safeFolder(p.slug)
  let top = wanted
  for (let n = 2; taken.has(top); n++) top = `${wanted}-${n}`
  const features = p.covered.map((c) => described(p, top, c))
  const text = p.kind === 'feature' && features[0] ? describeFeature(p.repo, features[0]) : describeEpic(p.repo, { name: p.name, checks: null }, features)
  const pictures: Record<string, string> = {}
  for (const c of p.covered) {
    if (!c.passId) continue
    for (const file of c.shots) pictures[mediaPictureUrl(p.repo, folderOf(p, top, c), file)] = reviewShotUrl(c.passId, file)
  }
  const choices = choicesOf(ctx, p.project.id)
  return {
    branch: p.branch,
    base: p.base,
    repo: p.repo,
    title: text.title,
    body: text.body,
    shots: text.shots,
    video: text.video,
    firstMedia,
    pictures,
    mediaFolder: top,
    mediaDefault: choices.media,
    creditDefault: choices.credit,
    featureIds: p.covered.map((c) => c.feature.id),
  }
}

// --- open ----------------------------------------------------------------------

/** What the dialog sends: the text as the human left it, and the two checkboxes. */
export interface OpenInput {
  title: string
  /** The description as it is sent to GitHub, credit line included when it is wanted. */
  body: string
  /** Push the reviews' pictures and videos to the media branch. */
  media: boolean
  credit: boolean
  /** The folder the proposal named, which the description's picture links point into. */
  mediaFolder?: string
}

const sayFor = (ctx: AppCtx, pr: Pick<PullRequestRow, 'kind' | 'targetId' | 'projectId'>, e: EmitInput): void => {
  if (pr.kind === 'feature' && tryGetFeature(ctx, pr.targetId)) {
    emit(ctx, pr.targetId, e)
    return
  }
  const row = pr.kind === 'epic' ? getSessionRow(ctx, pr.targetId) : undefined
  if (row) emitForSession(ctx, row, e)
  else emitProject(ctx, pr.projectId, e)
}

const eventData = (pr: PullRequestRow): Record<string, unknown> => ({
  pullRequestId: pr.id,
  kind: pr.kind,
  ...(pr.kind === 'epic' ? { sessionId: pr.targetId } : {}),
  number: pr.number,
  url: pr.url,
  branch: pr.headBranch,
  base: pr.baseBranch,
  completes: pr.completes,
})

/**
 * Write the feature's review summary (an older feature's outcome.md) on its
 * own branch, in the folder that holds it, before the branch is pushed: the
 * record travels inside the request and reaches the base by the merge on
 * GitHub, so nothing is committed on this machine's base afterwards. Nothing
 * is committed when it already reads so; a failure is an event, not a refusal.
 */
async function recordOnBranch(ctx: AppCtx, project: Project, feature: Feature): Promise<void> {
  // Only in the feature's own folder: the human's checkout is never switched for it.
  const holder = await git.branchHolder(project.repoPath, feature.branch)
  if (!holder || git.canon(holder) === git.canon(project.repoPath)) return
  const delta = await git.mergeDelta(project, feature)
  await promoteOutcomeDoc(ctx, project, feature, feature.branch, delta, { ifChanged: true })
}

async function requireSha(repoPath: string, branch: string): Promise<string> {
  const sha = await git.headSha(repoPath, `refs/heads/${branch}`)
  if (!sha) throw new GateError(`The branch ${branch} does not exist on this machine`)
  return sha
}

/**
 * Open the pull request: the pictures pushed to the media branch when asked
 * for, the branch pushed, the request created with `gh`, then the row stored,
 * the checkboxes remembered and `pull_request.opened` emitted. The step shows
 * on the work's busy note. Nothing is recorded unless the request exists: a
 * failure is thrown in git's or gh's own words. What a failed attempt already
 * pushed stays on the remote; the next attempt pushes over it.
 */
export async function open(ctx: AppCtx, target: PullRequestTarget, input: OpenInput): Promise<PullRequestView> {
  const title = input.title.trim()
  if (!title) throw new GateError('The pull request needs a title')
  const p = await plan(ctx, target)
  const repoPath = p.project.repoPath
  if (busyOf(p.owner)) throw new GateError(`${p.name} is busy: ${busyOf(p.owner)?.step ?? 'working'}`)
  if ((await git.branchCommitsAhead(repoPath, p.base, p.branch)).length === 0) {
    throw new GateError(`${p.branch} has nothing ${p.base} lacks, so there is nothing to open a pull request for`)
  }
  const files = input.media ? mediaFiles(p) : []
  const folder = files.length > 0 ? (input.mediaFolder ?? safeFolder(p.slug)) : null
  if (folder !== null && !FOLDER.test(folder)) throw new GateError('That is not a folder name the media branch can take')

  await requireBaseOnRemote(repoPath, p.base)

  const row = await whileOpening(ctx, p.owner, folder ? 'Pushing the pictures…' : 'Pushing the branch…', async (step) => {
    if (folder) await pushMedia(repoPath, folder, files, `Media for ${title}`)
    step('Pushing the branch…')
    if (p.kind === 'feature' && p.covered[0]) await recordOnBranch(ctx, p.project, p.covered[0].feature)
    const sha = await requireSha(repoPath, p.branch)
    await gitOut(repoPath, ['push', 'origin', `${sha}:refs/heads/${p.branch}`])
    step('Opening the pull request…')
    const dir = await mkdtemp(join(tmpdir(), 'runcastle-pr-'))
    let url: string
    try {
      const bodyFile = join(dir, 'body.md')
      await writeFile(bodyFile, input.body, 'utf8')
      const out = await run(
        'gh',
        ['pr', 'create', '--repo', p.repo, '--base', p.base, '--head', p.branch, '--title', title, '--body-file', bodyFile],
        { cwd: repoPath },
      )
      const found = out.match(/https?:\/\/\S+\/pull\/(\d+)/)
      if (!found) throw new Error(`gh did not answer with the pull request's address: ${out.trim() || '(nothing)'}`)
      url = found[0]
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
    const now = Date.now()
    const values: PullRequestRow = {
      id: newId('pr'),
      projectId: p.project.id,
      kind: p.kind,
      targetId: p.targetId,
      number: Number(url.match(/\/pull\/(\d+)/)?.[1]),
      url,
      headBranch: p.branch,
      baseBranch: p.base,
      pushedSha: sha,
      state: 'open',
      completes: p.completes,
      featureIds: p.covered.map((c) => c.feature.id),
      mediaFolder: folder,
      openedAt: now,
      checkedAt: now,
      closedAt: null,
    }
    ctx.db.transaction(() => {
      ctx.db.insert(pullRequests).values(values).run()
      rememberChoices(ctx, p.project.id, { media: input.media, credit: input.credit })
    })
    return values
  })
  sayFor(ctx, row, {
    type: PULL_REQUEST_OPENED,
    message: `pull request #${row.number} opened for ${row.headBranch} into ${row.baseBranch}`,
    data: { ...eventData(row), features: row.featureIds, media: folder !== null },
  })
  arm(ctx)
  return requestView(repoPath, row)
}

// --- update --------------------------------------------------------------------

function requireRow(ctx: AppCtx, id: string): PullRequestRow {
  const row = ctx.db.select().from(pullRequests).where(eq(pullRequests.id, id)).get()
  if (!row) throw new GateError('That pull request is not known here')
  return row
}

const ownerOf = (pr: PullRequestRow): Owner => (pr.kind === 'feature' ? { featureId: pr.targetId } : { threadId: pr.targetId })

/**
 * "Update pull request": push the commits the branch gained since the last
 * push, once, on the human's click. Emits `pull_request.updated`; with nothing
 * new it pushes nothing and says nothing.
 */
export async function update(ctx: AppCtx, id: string): Promise<PullRequestView> {
  const row = requireRow(ctx, id)
  if (row.state !== 'open') throw new GateError(`Pull request #${row.number} is ${row.state}, so there is nothing to update`)
  const project = requireProjectById(ctx, row.projectId)
  const owner = ownerOf(row)
  if (busyOf(owner)) throw new GateError(`This work is busy: ${busyOf(owner)?.step ?? 'working'}`)
  if ((await requireSha(project.repoPath, row.headBranch)) === row.pushedSha) return requestView(project.repoPath, row)
  const sha = await whileOpening(ctx, owner, 'Pushing the branch…', async () => {
    const feature = row.kind === 'feature' ? tryGetFeature(ctx, row.targetId) : undefined
    if (feature) await recordOnBranch(ctx, project, feature)
    const tip = await requireSha(project.repoPath, row.headBranch)
    await gitOut(project.repoPath, ['push', 'origin', `${tip}:refs/heads/${row.headBranch}`])
    return tip
  })
  const commits = (await git.branchCommitsAhead(project.repoPath, row.pushedSha, row.headBranch)).length
  ctx.db.update(pullRequests).set({ pushedSha: sha }).where(eq(pullRequests.id, id)).run()
  const next = { ...row, pushedSha: sha }
  sayFor(ctx, next, {
    type: PULL_REQUEST_UPDATED,
    message: `pull request #${row.number} updated with ${commits === 1 ? 'one commit' : `${commits} commits`}`,
    data: { ...eventData(next), commits, sha },
  })
  return requestView(project.repoPath, next)
}

// --- check (decision 7) ----------------------------------------------------------

/** What one look at GitHub found. */
export interface CheckResult {
  /** How many open requests were asked about. */
  checked: number
  /** The ids of the requests found merged, and finished. */
  merged: string[]
  /** The ids of the requests found closed without merging. */
  closed: string[]
}

interface Remote {
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  mergeSha: string | null
}

/** Ask GitHub about several requests of one repository in one call. */
async function askGitHub(repoPath: string, repo: string, numbers: readonly number[]): Promise<Map<number, Remote>> {
  const [owner = '', name = ''] = repo.split('/')
  const asked = numbers.map((n) => `pr${n}: pullRequest(number: ${n}) { number state mergeCommit { oid } }`).join(' ')
  const query = `query { repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${asked} } }`
  const out = await run('gh', ['api', 'graphql', '-f', `query=${query}`], { cwd: repoPath, timeoutMs: 30_000 })
  const found = new Map<number, Remote>()
  let parsed: unknown
  try {
    parsed = JSON.parse(out)
  } catch {
    throw new Error(`gh answered something that is not JSON: ${out.trim().slice(0, 200)}`)
  }
  const repository = (parsed as { data?: { repository?: Record<string, unknown> | null } }).data?.repository ?? {}
  for (const value of Object.values(repository)) {
    const pr = value as { number?: unknown; state?: unknown; mergeCommit?: { oid?: unknown } | null } | null
    if (!pr || typeof pr.number !== 'number') continue
    if (pr.state !== 'OPEN' && pr.state !== 'CLOSED' && pr.state !== 'MERGED') continue
    found.set(pr.number, { state: pr.state, mergeSha: typeof pr.mergeCommit?.oid === 'string' ? pr.mergeCommit.oid : null })
  }
  return found
}

const repoOfRow = (pr: PullRequestRow): string | null => githubRepoOf(pr.url.replace(/\/pull\/\d+.*$/, ''))

/** One check per project at a time: a click during the timer's check waits for that one. */
const checking = new Map<string, Promise<CheckResult>>()

/**
 * Look at the project's open requests on GitHub, in one `gh` call (one per
 * repository, and a project has one). A merged request is finished as a local
 * merge is; a request closed without merging is marked closed, which brings
 * the merge button and the option back. Each change emits its event; a request
 * still open changes nothing but its checked time.
 */
export function check(ctx: AppCtx, projectId: string): Promise<CheckResult> {
  const running = checking.get(projectId)
  if (running) return running
  const work = checkNow(ctx, projectId).finally(() => checking.delete(projectId))
  checking.set(projectId, work)
  return work
}

async function checkNow(ctx: AppCtx, projectId: string): Promise<CheckResult> {
  const project = requireProjectById(ctx, projectId)
  const open = openRequestsOf(ctx, projectId)
  const result: CheckResult = { checked: open.length, merged: [], closed: [] }
  const byRepo = new Map<string, PullRequestRow[]>()
  for (const pr of open) {
    const repo = repoOfRow(pr)
    if (repo) byRepo.set(repo, [...(byRepo.get(repo) ?? []), pr])
  }
  for (const [repo, rows] of byRepo) {
    const remote = await askGitHub(project.repoPath, repo, rows.map((r) => r.number))
    const now = Date.now()
    for (const pr of rows) {
      const found = remote.get(pr.number)
      if (!found || found.state === 'OPEN') {
        ctx.db.update(pullRequests).set({ checkedAt: now }).where(eq(pullRequests.id, pr.id)).run()
        continue
      }
      if (found.state === 'CLOSED') {
        ctx.db.update(pullRequests).set({ state: 'closed', checkedAt: now, closedAt: now }).where(eq(pullRequests.id, pr.id)).run()
        sayFor(ctx, pr, {
          type: PULL_REQUEST_CLOSED,
          message: `pull request #${pr.number} was closed without merging; it can be merged on this machine again`,
          data: eventData(pr),
        })
        result.closed.push(pr.id)
        continue
      }
      ctx.db.update(pullRequests).set({ state: 'merged', checkedAt: now, closedAt: now }).where(eq(pullRequests.id, pr.id)).run()
      const merged: PullRequestRow = { ...pr, state: 'merged', checkedAt: now, closedAt: now }
      let notes: string[] = []
      try {
        notes = await finish(ctx, project, merged, found.mergeSha)
      } catch (e) {
        sayFor(ctx, merged, {
          type: PULL_REQUEST_FINISH_FAILED,
          message: `pull request #${pr.number} merged on GitHub, but finishing it here failed: ${words(e)}`,
          data: { ...eventData(merged), error: words(e) },
        })
      }
      sayFor(ctx, merged, {
        type: PULL_REQUEST_MERGED,
        message: [`pull request #${pr.number} was merged on GitHub`, ...notes].join('; '),
        data: { ...eventData(merged), sha: found.mergeSha, notes },
      })
      result.merged.push(pr.id)
    }
  }
  return result
}

// --- finishing a merged request (decision 1) -------------------------------------

/** What bringing the base down did: whether this machine's base now holds origin's, and what to say when it does not. */
interface BaseDown {
  holds: boolean
  note: string | null
}

/**
 * Fetch the base and move this machine's branch up to origin's when that is a
 * plain fast-forward: in the checkout that holds it (git itself refuses when
 * uncommitted files are in the way), else by moving the branch. A base that
 * has commits origin's lacks is left as it is, and the note says so.
 */
async function bringBaseDown(project: Project, base: string): Promise<BaseDown> {
  const repoPath = project.repoPath
  const remoteRef = `refs/remotes/origin/${base}`
  try {
    await gitOut(repoPath, ['fetch', '--no-tags', 'origin', `+refs/heads/${base}:${remoteRef}`])
  } catch (e) {
    return { holds: false, note: `${base} could not be fetched from origin (${words(e)})` }
  }
  const remote = await git.headSha(repoPath, remoteRef)
  const local = await git.headSha(repoPath, `refs/heads/${base}`)
  if (!remote) return { holds: false, note: `origin has no ${base}` }
  if (!local) return { holds: false, note: `there is no ${base} branch on this machine to bring down` }
  if (await git.isAncestor(repoPath, remote, local)) return { holds: true, note: null }
  if (!(await git.isAncestor(repoPath, local, remote))) {
    return { holds: false, note: `${base} on this machine has commits origin's does not, so it was left as it is: bring origin/${base} in yourself` }
  }
  const holder = await git.branchHolder(repoPath, base)
  if (!holder) {
    try {
      await gitOut(repoPath, ['update-ref', `refs/heads/${base}`, remote, local])
      return { holds: true, note: null }
    } catch (e) {
      return { holds: false, note: `${base} could not be moved up to origin's (${words(e)})` }
    }
  }
  if (git.canon(holder) === git.canon(repoPath) && git.activeDriveInfo(project.id)) {
    return { holds: false, note: `${base} was left as it is while a drive runs in your checkout: pull it when the drive stops` }
  }
  try {
    await gitOut(holder, ['merge', '--ff-only', remoteRef])
    return { holds: true, note: null }
  } catch (e) {
    return { holds: false, note: `${base} could not be brought down in ${holder} (${words(e).split('\n')[0]})` }
  }
}

/** Finish a request found merged; what it could not do, as notes for the event. */
async function finish(ctx: AppCtx, project: Project, pr: PullRequestRow, mergeSha: string | null): Promise<string[]> {
  return pr.kind === 'feature' ? finishFeature(ctx, project, pr, mergeSha) : finishEpic(ctx, project, pr, mergeSha)
}

/** A feature's request merged: end where {@link finishShipped} ends for a local merge. */
async function finishFeature(ctx: AppCtx, project: Project, pr: PullRequestRow, mergeSha: string | null): Promise<string[]> {
  const feature = tryGetFeature(ctx, pr.targetId)
  if (!feature) return ['its feature is gone']
  if (feature.status === 'shipped') return []
  // A test drive of this feature holds the checkout on its branch: stop it, as the local merge does.
  if (git.activeTestDriveFeatureId(project.id) === feature.id) await git.testDrive(ctx, project, feature, 'stop')
  // Counted before the base moves: afterwards the branch has nothing its base lacks.
  const delta = await git.mergeDelta(project, feature)
  const down = await bringBaseDown(project, pr.baseBranch)
  // The review summary went up inside the request: nothing is committed on this machine's base.
  await finishShipped(ctx, project, feature, {
    target: pr.baseBranch,
    sha: mergeSha,
    delta,
    pullRequest: { number: pr.number, url: pr.url },
    record: false,
  })
  return down.note ? [down.note] : []
}

/** Why an epic whose request (opened from Complete) merged cannot be closed now; null when it can. */
async function cannotClose(ctx: AppCtx, project: Project, row: SessionRow, pr: PullRequestRow): Promise<string | null> {
  const blocked = epicBlocked(ctx, row.id)
  if (blocked) return blocked
  if ((await folderDirt(row)).length > 0) return "its folder has uncommitted files"
  const extra = (await git.branchCommitsAhead(project.repoPath, pr.pushedSha, pr.headBranch)).length
  if (extra > 0) return `its branch has ${extra === 1 ? 'one commit' : `${extra} commits`} the request did not carry`
  return null
}

/**
 * An epic's request merged: recorded as "Merge to …" records it
 * (`epic.merged_to_main`); closed when it was opened from Complete and nothing
 * stands in the way; else the base is brought back into the epic's branch at
 * once, so a squash merge on GitHub does not become a conflict later.
 */
async function finishEpic(ctx: AppCtx, project: Project, pr: PullRequestRow, mergeSha: string | null): Promise<string[]> {
  const row = getSessionRow(ctx, pr.targetId)
  if (!row) return ['its epic is gone']
  const notes: string[] = []
  const down = await bringBaseDown(project, pr.baseBranch)
  if (down.note) notes.push(down.note)
  const name = chatNameOf(ctx, row.id)
  emitForSession(ctx, row, {
    type: EPIC_MERGED_TO_MAIN,
    message: `the epic "${name}" was merged to ${pr.baseBranch} through pull request #${pr.number} (${pr.headBranch})`,
    data: {
      sessionId: row.id,
      branch: pr.headBranch,
      target: pr.baseBranch,
      sha: mergeSha,
      features: pr.featureIds.length,
      pullRequest: { number: pr.number, url: pr.url },
    },
  })
  if (row.closedAt !== undefined || !row.epicBranch) return notes
  if (pr.completes) {
    const why = await cannotClose(ctx, project, row, pr)
    if (!why) {
      closeMergedEpic(ctx, row)
      return notes
    }
    notes.push(`the epic was left open: ${why}`)
  }
  const refused = await bringBaseIn(ctx, project, row, pr)
  if (refused) notes.push(refused)
  return notes
}

/**
 * Merge origin's base into the epic's branch, in the folder that holds it. A
 * conflict is aborted and reported as a refused merge is (`epic.merge_refused`),
 * never left half done. Answers what to say when it did not go in.
 */
async function bringBaseIn(ctx: AppCtx, project: Project, row: SessionRow, pr: PullRequestRow): Promise<string | null> {
  const branch = row.epicBranch as string
  const base = pr.baseBranch
  const from = `refs/remotes/origin/${base}`
  if (!(await git.headSha(project.repoPath, from))) return null
  if (await git.isAncestor(project.repoPath, from, branch)) return null
  const refuse = (kind: 'conflict' | 'dirty', files: string[], why: string): string => {
    emitForSession(ctx, row, {
      type: EPIC_MERGE_REFUSED,
      message: `${base} could not be brought back into "${chatNameOf(ctx, row.id)}" after pull request #${pr.number} merged: ${why}`,
      data: { sessionId: row.id, branch, target: base, kind, files, pullRequest: { number: pr.number, url: pr.url } },
    })
    return `${base} was not brought back into ${branch}: ${why}`
  }
  let holder: string
  try {
    holder = (await git.branchHolder(project.repoPath, branch)) ?? (await git.ensureEpicWorktree(project, branch, branch))
  } catch (e) {
    return refuse('dirty', [], words(e))
  }
  try {
    await gitOut(holder, ['merge', '--no-edit', '-m', `Merge ${base} into ${branch}`, from])
    return null
  } catch (e) {
    if (await git.mergeInProgressAt(holder)) {
      const files = (await gitOut(holder, ['diff', '--name-only', '--diff-filter=U']).catch(() => '')).split('\n').filter(Boolean)
      await gitOut(holder, ['merge', '--abort']).catch(() => undefined)
      return refuse('conflict', files, `it conflicts with the epic's work. Ask the epic to bring ${base} in.`)
    }
    return refuse('dirty', [], words(e).split('\n')[0] ?? 'git refused the merge')
  }
}

// --- the watch (decision 7) ------------------------------------------------------

/** How often open requests are checked while the app is in use. */
export const CHECK_EVERY_MS = 5 * 60_000
/** A client arriving this long after the last check counts as the human coming back. */
const BACK_AFTER_MS = 30_000

let watching: AppCtx | null = null
let timer: ReturnType<typeof setInterval> | null = null
let lastSweepAt = 0
let unhook: (() => void) | null = null

/** Start the five-minute timer when a request is open and none runs yet. */
function arm(ctx: AppCtx): void {
  if (!watching || timer) return
  if (projectsWithOpenRequests(ctx).length === 0) return
  timer = setInterval(() => {
    // Only while the app is in use: with no page attached to the live stream, nothing is asked.
    if (liveSubscriberCount() > 0) void sweep(ctx)
  }, CHECK_EVERY_MS)
  timer.unref?.()
}

function disarm(): void {
  if (timer) clearInterval(timer)
  timer = null
}

/** Check every project that has a request open; the timer stops once none has. */
export async function sweep(ctx: AppCtx): Promise<void> {
  lastSweepAt = Date.now()
  for (const projectId of projectsWithOpenRequests(ctx)) {
    if (!getProjectById(ctx, projectId)) continue
    try {
      await check(ctx, projectId)
    } catch (e) {
      console.error(`could not check the open pull requests of ${projectId}: ${words(e)}`)
    }
  }
  if (projectsWithOpenRequests(ctx).length === 0) disarm()
}

/**
 * Watch open requests by itself: every five minutes while a page is attached
 * and some project has a request open, and once when the first page attaches
 * after none was (the human coming back). Returns the stop.
 */
export function watchPullRequests(ctx: AppCtx): () => void {
  watching = ctx
  unhook?.()
  unhook = onLiveSubscribe(() => {
    if (liveSubscriberCount() > 1 || Date.now() - lastSweepAt < BACK_AFTER_MS) return
    if (projectsWithOpenRequests(ctx).length === 0) return
    arm(ctx)
    void sweep(ctx)
  })
  arm(ctx)
  return () => {
    disarm()
    unhook?.()
    unhook = null
    watching = null
  }
}

/** Whether the timer runs (tests). */
export function watchRunning(): boolean {
  return timer !== null
}

/** Forget what is kept in memory (tests). */
export function resetPullRequestsForTests(): void {
  disarm()
  unhook?.()
  unhook = null
  watching = null
  lastSweepAt = 0
  supportCache.clear()
  checking.clear()
}
