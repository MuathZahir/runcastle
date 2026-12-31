import { execFile } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type {
  DriveDenial,
  DriveDenialCode,
  DriveScenario,
  Feature,
  PreparedKey,
  Project,
  ScenarioEntry,
  ScenarioFailure,
} from '@runcastle/core'
import { DEFAULT_DOCS_COMMIT_PREFIX, DRIVE_LOOP_KEYS, driveDenialOf, newId } from '@runcastle/core'
import { NEW_CHAT_WORKTREE_SLUG, epicWorktreeSlug, legacyEpicWorktreeSlug, scenarioDataDir, worktreeDir, featureWorktreeDir } from '@runcastle/core/paths'
import { simpleGit } from 'simple-git'
import type { SimpleGit } from 'simple-git'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import { devPaneLive, startDevPane, stopDevPane } from '../pty/dev-pane'
import type { Containment } from '../pty/job-object'
import type { AppReadyTiming } from './app-readiness'
import { pollAppReady } from './app-readiness'
import type { DriveHookFailure, DriveHookResult } from './drive-hooks'
import { DRIVE_HOOK_SETTING, describeHookResult, driveHookSubject, runDriveHook } from './drive-hooks'
import type { DriveIdentity } from './drive-env'
import { describeDriveEnv, driveIdentityEnv, driveProcessEnv, parseEnvFile } from './drive-env'
import type { EmitScope } from './events'
import { emit, emitProject, emitScoped, newestProjectEvent } from './events'
import { markVerified } from './findings'
import { fillHttpRequest, parseHttpRequest } from './http-request'
import { maskCommand } from '../util/mask-secrets'
import { allProjects, getProjectById, hasActiveRun, tryGetFeature } from './repo'
import type { ScenarioRunResult } from './scenarios'
import {
  callFileOf,
  isScenarioPath,
  isScenarioRunnerSet,
  latestReadyScenarios,
  listFeatureScenarios,
  listScenarios,
  runScenario,
  scenarioName,
  withHanded,
} from './scenarios'

/**
 * Git service (SPEC §7) — the only wave-B service that shells out to real git
 * (via `simple-git`). It manages the feature-branch / talk-worktree lifecycle
 * plus the two human gates that touch the working copy: the checkout-switch
 * "test drive" and the `--no-ff` merge back to the feature's recorded base.
 *
 * Path handling is Windows-safe: repo paths are computed with `node:path` and
 * compared against `git worktree list` output through `canon()`, which collapses
 * slash direction, casing and 8.3 short-paths to a single canonical form.
 *
 * Event note: only `testDrive` receives an `AppCtx`, so it is the only function
 * here that emits timeline events directly. The other mutations
 * (`createFeatureBranch`, `ensureTalkWorktree`, `commitDocs`, `mergeFeature`)
 * are called with `project`/`worktreePath` and no `ctx`; their events are
 * emitted at the A1 call sites (`features.createFeature`, the feature tRPC
 * router) — we do not widen the pinned signatures to inject `ctx`.
 */

/** The refusal fields come whole from {@link DriveDenial} — core owns that shape. */
export interface TestDriveResult extends DriveDenial {
  ok: boolean
  branch?: string
  /**
   * Uncommitted paths that travelled across the branch switch on `stop`. git
   * carries dirty files with you, so work done during a drive lands on the
   * branch you return to — reported rather than silently allowed.
   */
  carriedChanges?: string[]
  /** Set on `stop` when the drive may have left the dev database ahead (§drift). */
  dbDrift?: DbDrift
  /**
   * The project's `driveSetupCommand` (on `start`) or `driveStopCommand` (on
   * `stop`) when it ran and failed. Absent means "no hook, or it succeeded" —
   * a successful hook is timeline material, not something to interrupt over.
   */
  hookFailure?: DriveHookFailure
}

/**
 * A stopped test drive whose branch carried migrations the branch you returned
 * to does not have.
 *
 * Test drive switches FILES. It cannot switch the dev database, and the dev
 * pane inherits the same environment — so a migration applied during a drive
 * outlives it, and the next `migrate dev` on the original branch reports drift
 * against a schema whose migration files are no longer on disk. The user finds
 * out much later, from a tool that cannot know a test drive ever happened.
 *
 * We cannot fix that from git, so we do the next best thing: notice at the
 * exact moment it becomes true, name it, and hand over the project's own reset
 * command. Running it is the human's call — a dev database can hold hand-built
 * state that a silent auto-reset would destroy.
 */
export interface DbDrift {
  /** Migration-ish paths that differ between the drive branch and this one. */
  files: string[]
  /** The project's `dbResetCommand`, when preparation or a human established one. */
  resetCommand?: string
}

/** Active test-drive info the UI polls (`feature.driveInfo`): the branch under
 *  the wheel plus the embedded dev pane's PTY id and its sniffed "Open app" URL. */
export interface DriveInfo {
  state: import('@runcastle/core').DriveState
  /** Absent for a preparation dry run — that drive belongs to no feature. */
  featureId?: string
  /**
   * True for a preparation dry-run drive (decision 9). It holds the same
   * per-project slot as a real test drive, so the UI shows it as the active drive
   * with a working Stop — `dryRun` with no `featureId` is how it is told apart.
   */
  dryRun?: boolean
  /**
   * True for a project drive (project-level-test-drive decision 3): the
   * project's checkout driven as it is, belonging to no feature. `projectId`,
   * `commit` and `startedAt` ride along only on this kind.
   */
  projectDrive?: true
  /** The project a project drive belongs to. */
  projectId?: string
  /** Short HEAD SHA when the project drive started, `+dirty` on a dirty tree. */
  commit?: string
  /** Epoch ms the project drive started — the UI's "this drive" boundary. */
  startedAt?: number
  /**
   * Who holds the slot, in words the UI shows verbatim wherever this drive
   * blocks something ("a project drive of main"). Every kind has one.
   */
  holderLabel: string
  /**
   * Whose feature drive this is (improve-workflow decision 10). Absent for a
   * dry run, which belongs to no feature and so to neither purpose. The UI
   * reads it to stop announcing "test drive active" over a drive the review
   * agent is holding. See {@link DrivePurpose}.
   */
  purpose?: DrivePurpose
  /**
   * The Review worker holding a `review` drive (triage-batch decisions 5, 15):
   * its id, which opens its chat, and its label. Absent on a human drive, and
   * on a review drive whose worker runcastle could not name.
   */
  workerId?: string
  workerLabel?: string
  branch: string
  /** Registry id of the drive's embedded dev pane, if a dev command spawned. */
  devPaneId?: string
  /** First localhost URL the dev server printed, if any (sticky per drive). */
  devUrl?: string
  /**
   * Whether that URL actually answers an HTTP request yet. A dev server prints
   * its address well before it serves, so "Open app" stays a plain "starting…"
   * until this turns true and only then becomes a link the human can trust.
   */
  devReady: boolean
  /**
   * Set only when the readiness poll exhausted its budget. The URL stays
   * openable-by-hand and the drive is untouched — this is the hint that says
   * we stopped waiting, not that anything failed.
   */
  devReadyTimedOut?: boolean
  /**
   * Whether the project had a `devCommand` to run at all. A drive is a `git
   * checkout` plus, optionally, a dev server — and with no command configured
   * the checkout is the whole of it. The UI needs the two cases apart to stop
   * claiming "driving now" over a process that was never started (findings F22):
   * `devPaneId` absent with this `false` means nothing was meant to start,
   * absent with `true` means the spawn failed and the timeline says why.
   */
  devConfigured: boolean
  /**
   * The setup hook's failure, when this drive's setup command did not exit 0.
   * Only ever a `setup` failure: a teardown failure ends the drive, and this
   * state goes with it.
   *
   * It rides the polled drive rather than only the start result because the
   * failure is what the human is looking at for the rest of the drive — the
   * review panel surfaces its output and offers "Fix drive" from it, and a
   * one-shot toast on the click that caused it is not a surface you can come
   * back to.
   */
  hookFailure?: DriveHookFailure
  /**
   * NAMES of the variables the setup script wrote to `.runcastle/drive.env` —
   * never their values, which can hold connection strings with credentials.
   * What the drive-fix session is told this drive actually ran with.
   */
  envKeys?: string[]
  /**
   * The scenario this drive is in (drive-scenarios spec, "Drive state and
   * events"): running with its live output, landed on an entry URL, or failed
   * with the reason the human is shown. Absent until one runs.
   */
  scenario?: DriveScenario
  /** The `scenario` session docked beside this drive, while one is attached. */
  scenarioSessionId?: string
  /**
   * A drive a server restart cut off, put back in the slot at boot
   * ({@link recoverCutOffDrives}): nothing of it is running any more, and Stop
   * is what runs its stop script and, for a feature drive, returns the checkout.
   */
  cutOff?: true
}

type DriveStateInput = Omit<DriveInfo, 'state' | 'holderLabel'>

export function deriveDriveState(info: DriveStateInput | null): import('@runcastle/core').DriveState {
  if (!info) return 'idle'
  if (info.cutOff) return 'cut-off'
  if (info.hookFailure) return 'setup-failed'
  // The lead's drive (features-set-up-scenarios-themselves) shows as an agent's, like the review's.
  if (info.purpose === 'review' || info.purpose === 'lead') return 'review-agent-driving'
  if (!info.devConfigured) return 'bare-checkout'
  if (info.devReady) return 'serving'
  return 'starting'
}

export interface MergeResult {
  ok: boolean
  conflict?: boolean
  /** The branch the feature was merged into — the base it was cut from. */
  target: string
  /** Repo-relative paths that conflicted (only on `conflict`), for the review UI. */
  files?: string[]
}

/** Repo-relative dir (forward slashes) holding every feature's knowledge docs. */
const DOCS_PATHSPEC = 'docs/features'

/**
 * Paths that look like database migrations, across the conventions runcastle
 * actually meets: a `migrations/` or `migrate/` directory segment covers
 * Prisma, Django, Rails, Laravel, Supabase, Alembic and golang-migrate, and
 * `.sql` files under a `drizzle/` segment cover Drizzle Kit's default output.
 *
 * Deliberately a heuristic over paths rather than a per-ORM detector: the cost
 * of a false positive is one dismissible warning, and the cost of a false
 * negative is the silent drift this exists to catch.
 */
const MIGRATION_DIR_RE = /(^|\/)(migrations|migrate)\//i
const DRIZZLE_SQL_RE = /(^|\/)drizzle\/.*\.sql$/i

/** The migration-looking subset of a diff's paths. Pure. */
export function migrationPaths(paths: readonly string[]): string[] {
  return paths.filter((p) => MIGRATION_DIR_RE.test(p) || DRIZZLE_SQL_RE.test(p))
}

/** Human-readable test-drive denial reasons (surfaced verbatim in the UI). */
const DENY_DIRTY = 'Working tree has uncommitted changes — commit or stash first'
const DENY_ACTIVE_RUN = 'Feature has an active run — wait for it to finish'
const DENY_NONE_ACTIVE = 'No test drive is active'
const DENY_NO_DRY_RUN = 'No preparation dry-run is in progress'
const DENY_NO_REVIEW_DRIVE = 'No review drive is in progress for this feature'

/**
 * A refused `start`, classified. `retriable` is derived here and never passed
 * in, so the rule "only a held slot frees itself" lives in exactly one place.
 */
function deniedStart(
  deniedReason: string,
  deniedCode: DriveDenialCode,
  dirtyFiles?: string[],
): TestDriveResult {
  return {
    ok: false,
    deniedReason,
    deniedCode,
    retriable: deniedCode === 'slot_held',
    ...(dirtyFiles ? { dirtyFiles } : {}),
  }
}

/** The first few of a file list, for a message that must not run away. */
export function truncatedFileList(files: readonly string[]): string {
  return `${files.slice(0, 5).join(', ')}${files.length > 5 ? ', …' : ''}`
}

/** Branch name for a feature slug. */
function featureBranch(slug: string): string {
  return `feature/${slug}`
}

/**
 * The branch a feature was cut from — the one it merges back into, and the one
 * its branch is recut from if it ever goes missing. It is recorded on the row at
 * creation and read from nowhere else: there is no project-level fallback, so a
 * feature cut from `develop` can never be measured against `main` (decision 4).
 *
 * Only a draft carries no base, and a draft has cut no branch to merge or recut,
 * so an absent one here is a caller error and says so rather than guessing.
 */
function featureBase(feature: Feature): string {
  if (!feature.baseBranch) {
    throw new GateError(
      `feature ${feature.slug} has no recorded base branch — it has not been cut from one yet`,
    )
  }
  return feature.baseBranch
}

function git(repoPath: string): SimpleGit {
  return simpleGit(repoPath)
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Canonical path key: absolute and `realpath`-resolved when the path exists.
 * On Windows the filesystem is case-insensitive and uses `\` separators, so we
 * forward-slash, lower-case and 8.3-expand to a single key. On POSIX paths are
 * case-sensitive and `\` is a legal filename character, so we preserve both —
 * lower-casing there would fold distinct directories (`/u/Repo` vs `/u/repo`)
 * into one key.
 */
export function canon(p: string): string {
  let abs = resolve(p)
  try {
    abs = realpathSync.native(abs)
  } catch {
    // Path may not exist (stale registry entry) — fall back to the resolved form.
  }
  return process.platform === 'win32' ? abs.replace(/\\/g, '/').toLowerCase() : abs
}

// --- local branches ---------------------------------------------------------

/** The repo's local branches, and the one its checkout is on (`''` on a detached or unborn HEAD). */
interface LocalBranches {
  all: string[]
  current: string
}

/**
 * The local branches by name alone. simple-git's `branchLocal()` runs `git
 * branch -v`, which opens every branch's tip commit to print its subject: with
 * a few hundred branches that is most of what a listing costs, and nothing here
 * reads it (features-start-faster).
 */
async function readBranches(g: SimpleGit): Promise<LocalBranches> {
  const out = await g.raw(['for-each-ref', '--format=%(HEAD)%(refname)', 'refs/heads'])
  const all: string[] = []
  let current = ''
  for (const line of out.split('\n')) {
    const m = line.match(/^([* ])refs\/heads\/(.+)$/)
    if (!m?.[2]) continue
    all.push(m[2])
    if (m[1] === '*') current = m[2]
  }
  return { all, current }
}

/** {@link readBranches} once HEAD has a commit: a checkout on a listed branch has one, so only an odd HEAD is looked at. */
async function readHealedBranches(repoPath: string, onHealed?: HeadHealedReporter): Promise<LocalBranches> {
  const g = git(repoPath)
  const local = await readBranches(g)
  if (local.current || (await headSha(repoPath, 'HEAD'))) return local
  await healUnbornHead(repoPath, onHealed)
  return readBranches(g)
}

/** A remote-tracking branch's own name: `dev` for `origin/dev`. */
const remoteShortName = (ref: string): string => ref.replace(/^[^/]+\//, '')

/**
 * The remote-tracking branches with no local branch of the same name, as
 * `<remote>/<name>`, `origin/HEAD` left out. As this machine last fetched them:
 * see {@link fetchRemotes}. None when the repo cannot be read.
 */
async function remoteOnlyBranches(g: SimpleGit, local: readonly string[]): Promise<string[]> {
  const out = await g.raw(['for-each-ref', '--format=%(refname)', 'refs/remotes']).catch(() => '')
  const known = new Set(local)
  return out
    .split('\n')
    .map((line) => line.trim().replace(/^refs\/remotes\//, ''))
    .filter((r) => r && !r.endsWith('/HEAD') && !known.has(remoteShortName(r)))
}

/** The fetches running now, by repo: a menu opened twice asks the remotes once. */
const fetching = new Map<string, Promise<void>>()

/**
 * Ask every remote for branches pushed since the last fetch. Never throws and
 * never asks for a password: offline, or with a login git would have to ask
 * for, the branches already known stay as they are. It moves only the
 * remote-tracking branches: FETCH_HEAD is left for the human's own `git pull`,
 * nothing is pruned, and `origin/HEAD` is not made, as {@link detectMainBranch}
 * reads the main line off it.
 */
export function fetchRemotes(project: Project): Promise<void> {
  const { repoPath } = project
  const running = fetching.get(repoPath)
  if (running) return running
  const run = fetchEachRemote(repoPath)
    .catch(() => undefined)
    .finally(() => fetching.delete(repoPath))
  fetching.set(repoPath, run)
  return run
}

async function fetchEachRemote(repoPath: string): Promise<void> {
  const g = git(repoPath)
  const remotes = (await g.getRemotes()).map((r) => r.name)
  if (remotes.length === 0) return
  const ssh = process.env.GIT_SSH_COMMAND || (await g.raw(['config', '--get', 'core.sshCommand']).catch(() => '')).trim() || 'ssh'
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    // Set but empty: no password window from git, nor from the credential manager.
    GIT_ASKPASS: '',
    GCM_INTERACTIVE: 'never',
    // A human's own GIT_SSH program may not take OpenSSH's options.
    ...(process.env.GIT_SSH ? {} : { GIT_SSH_COMMAND: `${ssh} -o BatchMode=yes` }),
  }
  await Promise.allSettled(
    remotes.map((remote) =>
      promisify(execFile)(
        'git',
        [
          '-c',
          `remote.${remote}.followRemoteHEAD=never`,
          'fetch',
          '--quiet',
          '--no-tags',
          '--no-prune',
          '--no-write-fetch-head',
          '--no-recurse-submodules',
          remote,
        ],
        { cwd: repoPath, env, timeout: 30_000, windowsHide: true },
      ),
    ),
  )
}

// --- repo detection ---------------------------------------------------------

/** Assert `repoPath` is a git repository (else throw `InvalidInputError`). */
export async function assertRepo(repoPath: string): Promise<void> {
  if (!existsSync(repoPath)) {
    throw new InvalidInputError(`path does not exist: ${repoPath}`)
  }
  let isRepo = false
  try {
    isRepo = await git(repoPath).checkIsRepo()
  } catch (e) {
    throw new InvalidInputError(`not a git repository: ${repoPath} (${errMsg(e)})`)
  }
  if (!isRepo) throw new InvalidInputError(`not a git repository: ${repoPath}`)
}

/**
 * Detect the repo's main branch: prefer origin's default, then a local
 * `main`/`master`, then the currently checked-out branch, then `main`.
 * `known` is the local branches, from a caller that has just listed them.
 */
export async function detectMainBranch(repoPath: string, known?: readonly string[]): Promise<string> {
  const g = git(repoPath)
  try {
    const ref = (await g.raw(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim()
    const name = ref.replace(/^origin\//, '')
    if (name) return name
  } catch {
    // no origin/HEAD — fall through to local heuristics
  }
  try {
    const names = known ?? (await readBranches(g)).all
    if (names.includes('main')) return 'main'
    if (names.includes('master')) return 'master'
  } catch {
    // unborn / empty repo — fall through
  }
  try {
    const cur = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
    if (cur && cur !== 'HEAD') return cur
  } catch {
    // detached / unborn HEAD
  }
  return 'main'
}

const INITIAL_COMMIT_SUBJECT = 'runcastle: initial commit'

/** Notification boundary for callers that own a project or feature timeline. */
export type HeadHealedReporter = () => void

/**
 * Give an unborn repository the commit every downstream git operation needs.
 * Identity remains the user's configuration; runcastle never manufactures it.
 */
export async function makeInitialCommit(repoPath: string): Promise<void> {
  try {
    await git(repoPath).raw([
      'commit',
      '--allow-empty',
      '--no-verify',
      '-m',
      INITIAL_COMMIT_SUBJECT,
    ])
  } catch (error) {
    const message = errMsg(error)
    if (/author identity unknown|unable to auto-detect email address|empty ident name/i.test(message)) {
      throw new InvalidInputError(
        'Git user.name and user.email are not configured. Run `git config --global user.name "Your Name"` and `git config --global user.email "you@example.com"`, then try again.',
      )
    }
    throw error
  }
}

/**
 * Initialize a repository in a folder that is not one yet, and give it the
 * commit every downstream branch cut needs (decisions 2–3). `-b main` matches
 * {@link detectMainBranch}'s fallback, but a user who configured
 * `init.defaultBranch` keeps their name — detection reads any real branch once
 * a commit exists. Nothing but the repo is scaffolded: no README, no
 * `.gitignore`, which would be stack-specific.
 */
export async function initRepository(repoPath: string): Promise<void> {
  if (!existsSync(repoPath)) {
    throw new InvalidInputError(`path does not exist: ${repoPath}`)
  }
  const g = git(repoPath)
  if (await g.checkIsRepo()) {
    throw new InvalidInputError(`already a git repository: ${repoPath}`)
  }
  const configured = await hasConfiguredDefaultBranch(repoPath)
  await g.init(configured ? [] : ['-b', 'main'])
  await makeInitialCommit(repoPath)
}

/** Whether the user named their own `init.defaultBranch` for git to honour. */
async function hasConfiguredDefaultBranch(repoPath: string): Promise<boolean> {
  try {
    return (await git(repoPath).raw(['config', '--get', 'init.defaultBranch'])).trim() !== ''
  } catch {
    // `git config --get` exits non-zero when the key is unset anywhere.
    return false
  }
}

/** Heal HEAD exactly while it is unborn; a normal repository is untouched. */
async function healUnbornHead(repoPath: string, onHealed?: HeadHealedReporter): Promise<void> {
  if (await headSha(repoPath, 'HEAD')) return
  await makeInitialCommit(repoPath)
  onHealed?.()
}

/**
 * Where the orchestrator's work lands: the stored pick if a human made one,
 * otherwise the detected main line (decisions 5–6). Detection NEVER writes the
 * column — a zero-config project resolves fresh on every read, which is what
 * lets the field stay null until somebody deliberately chooses.
 *
 * A stored branch that no longer exists is loud, not silent: re-detecting would
 * quietly land a session's charter commits somewhere the human never picked, so
 * this throws and names the picker instead.
 */
export async function resolveSessionBranch(
  project: Project,
  onHealed?: HeadHealedReporter,
): Promise<string> {
  await healUnbornHead(project.repoPath, onHealed)
  const stored = project.sessionBranch?.trim()
  if (!stored) return detectMainBranch(project.repoPath)
  const local = await readBranches(git(project.repoPath))
  if (!local.all.includes(stored)) {
    throw new GateError(
      `the configured session landing branch \`${stored}\` no longer exists in ${project.repoPath} — pick where this chat's work should land`,
    )
  }
  return stored
}

/** Branch name prefixes runcastle makes for itself: never a branch a human starts new work from. */
const OWN_BRANCH_PREFIXES = ['feature/', 'epic/', 'runcastle/']

/** Whether runcastle made the branch (a feature's, an epic's, or one of its own). */
export function isOwnBranch(name: string): boolean {
  return OWN_BRANCH_PREFIXES.some((p) => name.startsWith(p))
}

/**
 * The project's branch for new work (you-choose-the-branch-when-work-starts
 * decisions 2, 6, 8): what a new epic or quick feature starts from and merges
 * back to, as the orchestrator's top bar shows it.
 */
export interface NewWorkBranch {
  /** The branch new work starts from; null while the human owes a pick (the candidates differ, or the remembered one is gone). */
  value: string | null
  /** What the project remembers, or null while nobody picked. */
  stored: string | null
  /** The remembered branch, when it no longer exists in the repo. */
  gone?: string
  /** The repo's main line, as {@link detectMainBranch} reads it. */
  detected: string
  /** The branch the human's checkout is on; `''` when it is on none, or on one runcastle made. */
  checkout: string
  /** The branches the menu offers: every local one runcastle did not make. */
  branches: string[]
  /**
   * The branches only a remote has, as `origin/<name>`, runcastle's own left
   * out. The menu offers them too; accepting one makes its local branch.
   */
  remoteBranches: string[]
}

/**
 * {@link NewWorkBranch} for the project; never throws on a vanished pick and
 * never writes. With no remembered branch the candidates are the main line and
 * the checkout's branch: one candidate is the answer, two leave it to the human.
 */
export async function newWorkBranch(project: Project): Promise<NewWorkBranch> {
  const g = git(project.repoPath)
  // An unborn or unreadable repo has no branch to offer yet.
  const local = await readBranches(g).catch(() => ({ all: [], current: '' }))
  const [view, remote] = await Promise.all([newWorkBranchAmong(project, local), remoteOnlyBranches(g, local.all)])
  return { ...view, remoteBranches: remote.filter((r) => !isOwnBranch(remoteShortName(r))) }
}

async function newWorkBranchAmong(project: Project, { all, current }: LocalBranches): Promise<Omit<NewWorkBranch, 'remoteBranches'>> {
  const stored = project.sessionBranch?.trim() || null
  const detected = await detectMainBranch(project.repoPath, all)
  const branches = all.filter((n) => !isOwnBranch(n))
  const checkout = branches.includes(current) ? current : ''
  const base = { stored, detected, checkout, branches }
  if (stored) return all.includes(stored) ? { ...base, value: stored } : { ...base, value: null, gone: stored }
  const candidates = new Set([...(branches.includes(detected) ? [detected] : []), ...(checkout ? [checkout] : [])])
  const [only] = [...candidates]
  return { ...base, value: candidates.size === 1 && only ? only : null }
}

/**
 * The branch work nobody picked a branch for sits on (the
 * orchestrator's folder, before a pick): the project's branch for new work, else the
 * checkout's branch, else the main line. Never throws on a vanished pick.
 */
export async function newWorkBranchOrGuess(project: Project, onHealed?: HeadHealedReporter): Promise<string> {
  const view = await newWorkBranchAmong(project, await readHealedBranches(project.repoPath, onHealed))
  return view.value ?? (view.checkout || view.detected)
}

// --- feature branch ---------------------------------------------------------

/**
 * The branch the project checkout is on right now — what a feature forks from
 * when its creator named no base (decision 2). The branch a human is standing on
 * is the branch they chose to work on, which is exactly why it beats a stored
 * default: it is a choice somebody actually made.
 *
 * A detached checkout is standing on no branch at all, so there is nothing to
 * fall back to and this says so.
 */
export async function currentCheckoutBranch(
  project: Project,
  onHealed?: HeadHealedReporter,
): Promise<string> {
  const local = await readHealedBranches(project.repoPath, onHealed)
  if (!local.current) {
    throw new InvalidInputError(
      `${project.repoPath} has no branch checked out (detached HEAD) — name the branch to fork from`,
    )
  }
  return local.current
}

/**
 * Create branch `feature/<slug>` from `base` WITHOUT switching the main working
 * copy (`git branch <name> <base>`). `base` is required and names any existing
 * local branch — the current branch, another feature, a release line: every
 * caller has already decided which, and there is no default to fall back to
 * (decision 4). Idempotent: if the branch already exists this is a no-op (the
 * base is ignored). Throws a clear error if `base` is not an existing local
 * branch. Returns the branch name.
 */
export async function createFeatureBranch(
  project: Project,
  slug: string,
  base: string,
  onHealed?: HeadHealedReporter,
): Promise<string> {
  return createFeatureBranchAmong(project, slug, base.trim(), (await readHealedBranches(project.repoPath, onHealed)).all)
}

async function createFeatureBranchAmong(project: Project, slug: string, from: string, local: readonly string[]): Promise<string> {
  const branch = featureBranch(slug)
  if (local.includes(branch)) return branch
  if (!local.includes(from)) {
    throw new Error(`base branch "${from}" does not exist in ${project.repoPath}`)
  }
  await git(project.repoPath).raw(['branch', branch, from])
  return branch
}

/**
 * Resolve a base pick ({@link resolveBaseBranch}) and cut `feature/<slug>` from
 * it ({@link createFeatureBranch}) off one listing of the branches. Returns the
 * local base branch.
 */
export async function cutFeatureBranch(project: Project, slug: string, base: string, onHealed?: HeadHealedReporter): Promise<string> {
  const local = (await readHealedBranches(project.repoPath, onHealed)).all
  const from = await resolveBaseAmong(project, base, local)
  // A remote pick may have just made its local branch, after the listing.
  await createFeatureBranchAmong(project, slug, from, [...local, from])
  return from
}

export interface BranchList {
  /**
   * The branch the main checkout is on right now (the "use current" default),
   * or `''` when HEAD is detached — a detached checkout is on no branch, so
   * there is nothing to default to.
   */
  current: string
  /** The repository's detected main line, used when the checkout is not a usable base. */
  detected: string
  /** Local branches; feature branches are included only when explicitly requested. */
  branches: string[]
  /**
   * Remote-tracking branches with NO local counterpart, as `origin/<name>` — for
   * teams whose base line (`develop`, `release/*`) lives only on the remote after
   * a fresh clone. Picking one materializes a local tracking branch (see
   * `resolveBaseBranch`), so it becomes a real, push-able ship destination.
   */
  remoteBranches: string[]
}

/**
 * List branches for the create-feature base picker (§4 `project.branches`). You
 * fork a NEW feature off a base, not off another in-flight talk branch, so
 * `feature/*` is excluded by default for create-feature base pickers, but the
 * project-chat landing picker may request it. Remote refs already shadowed by a
 * local branch of the same name are dropped (the local one is the real target).
 */
export async function listBranches(
  project: Project,
  options: { includeFeatureBranches?: boolean } = {},
): Promise<BranchList> {
  const g = git(project.repoPath)
  const local = await readBranches(g)
  const branches = local.all.filter((name) => options.includeFeatureBranches || !name.startsWith('feature/'))

  const remoteBranches = (await remoteOnlyBranches(g, local.all)).filter((r) => !remoteShortName(r).startsWith('feature/'))

  const detected = await detectMainBranch(project.repoPath, local.all)
  return { current: local.current, detected, branches, remoteBranches }
}

/**
 * Resolve a base-branch pick to the LOCAL branch a feature forks from and later
 * merges back into. A local branch passes through unchanged. A remote-tracking
 * pick (`origin/<name>`) is materialized into a local `<name>` tracking it —
 * created at the remote tip when absent, an existing local `<name>` reused (never
 * clobbered) — so a feature forked off a remote line still has a real, local,
 * push-able ship destination. Throws if the pick names neither.
 */
export async function resolveBaseBranch(
  project: Project,
  base: string,
  onHealed?: HeadHealedReporter,
): Promise<string> {
  return resolveBaseAmong(project, base, (await readHealedBranches(project.repoPath, onHealed)).all)
}

async function resolveBaseAmong(project: Project, base: string, local: readonly string[]): Promise<string> {
  if (local.includes(base)) return base

  const g = git(project.repoPath)
  const remotes = (await g.getRemotes()).map((r) => r.name)
  for (const rem of remotes) {
    const prefix = `${rem}/`
    if (!base.startsWith(prefix)) continue
    const name = base.slice(prefix.length)
    if (!name || name.endsWith('/HEAD')) break
    if (local.includes(name)) return name
    await g.raw(['branch', '--track', name, base])
    return name
  }

  throw new Error(`base branch "${base}" does not exist in ${project.repoPath}`)
}

// --- talk worktree ----------------------------------------------------------

/** `git worktree add`, writing the new folder's files on every core (0 = one worker per core): about a third off its time. */
const WORKTREE_ADD = ['-c', 'checkout.workers=0', 'worktree', 'add'] as const

/**
 * Ensure the feature's talk worktree exists at `featureWorktreeDir(projectId, feature)`
 * checked out to `feature/<slug>`. Reuses a valid existing worktree; on a
 * stale/corrupt state (dir gone but still registered, etc.) prunes the worktree
 * registry and retries once, erroring clearly if that also fails.
 */
export async function ensureTalkWorktree(
  project: Project,
  feature: Feature,
  onHealed?: HeadHealedReporter,
): Promise<string> {
  const worktreePath = featureWorktreeDir(project.id, feature)
  const branch = featureBranch(feature.slug)
  const g = git(project.repoPath)

  // The usual case, asked at every launch: the folder stands on its branch.
  const found = await worktreeAt(g, worktreePath)
  if (found?.branch === branch) return worktreePath

  await healUnbornHead(project.repoPath, onHealed)
  // The worktree can only be checked out to an existing branch. Normally the
  // branch already exists (created at feature.create); this only recreates it if
  // it went missing — from the feature's own recorded base, the same branch it
  // was cut from the first time.
  await ensureBranchExists(project.repoPath, branch, featureBase(feature))

  // A worktree parked on its chat temp branch is the burn-coexistence state, not
  // a broken one (`one-chat-per-feature` decision 2): checking the feature branch
  // back out here would steal it from the run that claimed it and move the
  // session's files under it. The run's own boundary puts it back.
  if (found && (await chatBranchInWorktree(worktreePath))) return worktreePath

  // A registered worktree that is merely DETACHED just needs the branch checked
  // out again — `worktree add` would refuse the path git still owns. This is the
  // post-test-drive state (the drive detaches the talk worktree to take the
  // branch, and the reattach on stop is best-effort), which used to make the next
  // terminal on the feature unlaunchable — findings F3. Same move as
  // `ensureEpicWorktree`.
  if (found) {
    if (await checkoutInWorktree(worktreePath, branch)) return worktreePath
    return reclaimTalkBranch(g, project.repoPath, worktreePath, branch)
  }

  return addWorktree(g, worktreePath, branch, 'talk worktree')
}

/**
 * The talk worktree while a drive of the feature has `feature/<slug>` checked
 * out on the main checkout — where {@link ensureTalkWorktree} can only fail,
 * because git will not check the branch out a second time. The drive's start
 * detached the worktree at the branch tip, and that detached worktree is used as
 * it stands: whatever the chat commits there lands when the drive stops
 * (`the-feature-lead-runs-rounds` decisions 18 and 19). With no worktree at
 * all, one is added detached at the branch tip. Returns whether it was added,
 * since the drive's stop only knows about the worktree it detached itself.
 */
export async function ensureDetachedTalkWorktree(
  project: Project,
  feature: Feature,
): Promise<{ worktreePath: string; added: boolean }> {
  const worktreePath = featureWorktreeDir(project.id, feature)
  return { worktreePath, added: await addDetachedFolder(project.repoPath, worktreePath, [featureBranch(feature.slug)]) }
}

/**
 * A folder at `path` on no branch, at the first of the local branches `refs`
 * that exists; one git already tracks there is left as it stands. Returns
 * whether it was added.
 */
export async function addDetachedFolder(repoPath: string, path: string, refs: readonly string[]): Promise<boolean> {
  const g = git(repoPath)
  if (await worktreeAt(g, path)) return false
  let from: string | undefined
  for (const ref of refs) if (!from && (await headSha(repoPath, `refs/heads/${ref}`))) from = ref
  if (!from) throw new InvalidInputError(`could not create the folder at ${path}: ${refs.join(' and ')} do not exist`)
  try {
    await g.raw(['worktree', 'prune'])
  } catch {
    // best-effort — the add below surfaces whatever is still in the way
  }
  mkdirSync(dirname(path), { recursive: true })
  await g.raw([...WORKTREE_ADD, '--detach', path, from])
  return true
}

/** Whether removing the folder at `path` loses nothing and takes it from nobody: on no branch, nothing uncommitted, its commit on some branch. */
export async function holdsNothing(path: string): Promise<boolean> {
  if ((await worktreeState(path)) !== 'clean') return false
  try {
    const g = git(path)
    if ((await g.revparse(['--abbrev-ref', 'HEAD'])).trim() !== 'HEAD') return false
    return (await g.raw(['for-each-ref', '--count=1', '--contains', 'HEAD', 'refs/heads'])).trim() !== ''
  } catch {
    return false
  }
}

/**
 * The talk worktree is registered but could not take `feature/<slug>` back, so
 * something else holds the branch — git checks a branch out in one worktree at a
 * time. Free it from the stray worktree still holding it and retry the checkout
 * once; otherwise say plainly who holds it.
 *
 * Detaching a stray is non-destructive (its files stay, at the same commit) and
 * safe: `assertSpawnable` guarantees no branch-claiming run is live when a
 * terminal spawns, so any non-main holder — the burner's `.sandcastle/worktrees/*`
 * checkout, a session's abandoned scratch worktree — is stale. The main checkout
 * is the one exception: it holds the branch only during a live test drive, so it
 * is named, never detached.
 *
 * Falling through to {@link addWorktree} from here, as this used to, could only
 * ever produce `fatal: '<path>' already exists` on a path git still owns —
 * masking the real cause.
 */
async function reclaimTalkBranch(
  g: SimpleGit,
  repoPath: string,
  worktreePath: string,
  branch: string,
): Promise<string> {
  // `worktreesOnBranch` excludes the main checkout, so these are exactly the
  // holders that may be detached. The talk worktree is not among them — it is
  // detached already, which is why the checkout was needed.
  const strays = await worktreesOnBranch(g, branch, repoPath)
  for (const stray of strays) await detachWorktree(stray)
  if (strays.length > 0 && (await checkoutInWorktree(worktreePath, branch))) return worktreePath

  throw new InvalidInputError(
    `${branch} is checked out at ${strays[0] ?? repoPath}; end the test drive or remove that worktree`,
  )
}

/**
 * `git worktree add <path> <branch>`, retried once through the two repairs that
 * cover the two ways the path gets stuck — mirror images of each other:
 * `worktree prune` for a registration whose checkout is gone, and
 * {@link reclaimOrphanedWorktree} for a checkout whose registration is gone.
 * `label` names the worktree in the error a second failure raises, so the
 * message says which one could not be created.
 */
async function addWorktree(
  g: SimpleGit,
  worktreePath: string,
  branch: string,
  label: string,
): Promise<string> {
  // The parent (`worktrees/<projectId>/`) must exist for the add, but a failed
  // add must not leave it behind: one empty dir per project that never got a
  // worktree is how thousands of `proj_<id>/` piled up in the data dir.
  const parent = dirname(worktreePath)
  mkdirSync(parent, { recursive: true })
  try {
    return await addWorktreeOrRepair(g, worktreePath, branch, label)
  } catch (e) {
    removeIfEmpty(parent)
    throw e
  }
}

/**
 * A worker's own folder (workers-build-in-the-feature-s-folder decision 3): a
 * new worktree at `path` on a new `branch` cut from `from`'s tip.
 */
export async function addWorkerWorktree(repoPath: string, path: string, branch: string, from: string): Promise<void> {
  const parent = dirname(path)
  mkdirSync(parent, { recursive: true })
  try {
    await git(repoPath).raw([...WORKTREE_ADD, '-b', branch, path, from])
  } catch (e) {
    removeIfEmpty(parent)
    throw new InvalidInputError(`could not create the worker's folder at ${path}: ${errMsg(e)}`)
  }
}

/** `rmdir`, which refuses a non-empty dir — so a sibling worktree is never at risk. */
function removeIfEmpty(dir: string): void {
  try {
    rmdirSync(dir)
  } catch {
    // not empty, or already gone — either way there is nothing of ours to clear
  }
}

async function addWorktreeOrRepair(
  g: SimpleGit,
  worktreePath: string,
  branch: string,
  label: string,
): Promise<string> {
  try {
    await g.raw([...WORKTREE_ADD, worktreePath, branch])
    return worktreePath
  } catch {
    try {
      await g.raw(['worktree', 'prune'])
    } catch {
      // best-effort — a failed prune just means the retry below will surface it
    }
    if (await reclaimOrphanedWorktree(g, worktreePath, branch)) return worktreePath
    try {
      await g.raw([...WORKTREE_ADD, worktreePath, branch])
      return worktreePath
    } catch (e) {
      throw new InvalidInputError(`could not create ${label} at ${worktreePath}: ${errMsg(e)}`)
    }
  }
}

/**
 * Re-adopt a checkout that survived on disk after its `.git/worktrees/<id>`
 * admin entry went missing — the mirror image of the stale-registry case
 * `prune` handles, and a dead end for every git command: `worktree add` refuses
 * the path forever (`fatal: '<path>' already exists`), `--force` refuses it too
 * (that flag is about the branch, not the directory), `prune` only drops
 * entries whose checkout is gone, and `repair` needs the entry it is missing.
 * Seen in the wild on the project worktree, which left the project terminal
 * unlaunchable until the directory was deleted by hand.
 *
 * Rebuilds the entry rather than clearing the path, because clearing the path is
 * the repair that cannot be undone — and on Windows it is also the one that
 * fails, since a single open handle anywhere inside blocks both delete and
 * rename. The entry is three small files: `gitdir` and `commondir` relink the
 * two halves, and HEAD is written DETACHED at the branch tip so re-registering
 * can never collide with a worktree that already holds the branch.
 *
 * The working tree is then reset to that tip, which is the one place this does
 * discard something. It has to: git kept no record of the commit the orphan was
 * checked out at, so its files are of unknown vintage, and adopting them as-is
 * presents a months-old checkout to the session as a mountain of pending edits —
 * edits a session could commit, reverting real work on the branch. Only
 * uncommitted, unrecorded bytes go; commits are on the branch and never at risk,
 * and ignored files (`node_modules`, `.env`) survive the clean.
 *
 * Returns whether the worktree is now registered AND on `branch`; false leaves
 * everything as it was, so an ordinary `add` failure still reports itself
 * unchanged.
 */
async function reclaimOrphanedWorktree(
  g: SimpleGit,
  worktreePath: string,
  branch: string,
): Promise<boolean> {
  if (!existsSync(worktreePath)) return false
  if ((await registeredWorktrees(g)).has(canon(worktreePath))) return false

  // The orphan's own `.git` file names the admin dir it lost — more reliable
  // than deriving it from the path, since git's id is not always the basename.
  const adminDir = worktreeAdminDir(worktreePath)
  if (!adminDir || existsSync(adminDir)) return false
  const commonDir = resolve(adminDir, '..', '..')
  if (!existsSync(join(commonDir, 'objects'))) return false

  let tip: string
  try {
    tip = (await g.revparse([branch])).trim()
  } catch {
    return false // the branch vanished too — a plain `add` will say so better
  }

  try {
    mkdirSync(adminDir, { recursive: true })
    writeFileSync(join(adminDir, 'gitdir'), `${slash(join(worktreePath, '.git'))}\n`)
    writeFileSync(join(adminDir, 'commondir'), '../..\n')
    writeFileSync(join(adminDir, 'HEAD'), `${tip}\n`)
    const gw = git(worktreePath)
    await gw.raw(['reset', '--hard', '--quiet', tip]) // rebuilds the missing index too
    await gw.raw(['clean', '-fdq']) // stale files the tip no longer tracks; keeps ignored ones
  } catch {
    rmSync(adminDir, { recursive: true, force: true })
    return false
  }

  if (!(await registeredWorktrees(g)).has(canon(worktreePath))) {
    rmSync(adminDir, { recursive: true, force: true })
    return false
  }
  return checkoutInWorktree(worktreePath, branch)
}

/**
 * The `.git/worktrees/<id>` dir a linked worktree's `.git` file points at, or
 * `undefined` when `path` holds no readable `gitdir:` pointer (a real repo with
 * a `.git` DIRECTORY included — that is not an orphaned worktree).
 */
function worktreeAdminDir(path: string): string | undefined {
  let contents: string
  try {
    contents = readFileSync(join(path, '.git'), 'utf8')
  } catch {
    return undefined
  }
  const pointer = contents.match(/^gitdir:\s*(.+)$/m)?.[1].trim()
  return pointer ? resolve(pointer) : undefined
}

/** git writes POSIX separators inside its own metadata files, on Windows too. */
function slash(path: string): string {
  return path.replace(/\\/g, '/')
}

// --- epic branches and folders (an-epic-has-its-own-branch) -----------------

/** Every epic's branch lives under this prefix: `epic/<slug of its name>` (decision 1). */
export const EPIC_BRANCH_PREFIX = 'epic/'

/** Whether `branch` is an epic's own branch. */
export function isEpicBranch(branch: string | null | undefined): branch is string {
  return !!branch && branch.startsWith(EPIC_BRANCH_PREFIX)
}

/** The repository's local branch names. */
export async function localBranches(repoPath: string): Promise<string[]> {
  return (await readBranches(git(repoPath))).all
}

/** Whether `ref` (`origin/dev`) is a branch a remote had when it was last fetched. */
export async function isRemoteBranch(repoPath: string, ref: string): Promise<boolean> {
  return (await remoteOnlyBranches(git(repoPath), [])).includes(ref)
}

/** Create `branch` at `from` (`git branch`); one that exists already is left where it is. */
export async function createBranchAt(repoPath: string, branch: string, from: string): Promise<void> {
  await ensureBranchExists(repoPath, branch, from)
}

/**
 * The epic's own folder: one worktree per epic branch, under the project's
 * worktrees. An epic whose folder already has its old, uncut name keeps it
 * (shorter-feature-folder-paths decision 3).
 */
export function epicFolder(projectId: string, branch: string): string {
  const legacy = worktreeDir(projectId, legacyEpicWorktreeSlug(branch))
  const short = worktreeDir(projectId, epicWorktreeSlug(branch))
  return short !== legacy && existsSync(legacy) ? legacy : short
}

/**
 * An unused epic branch name for `slug`: `epic/<slug>`, then `-2`, `-3` on a
 * clash with a local branch or a name in `taken` (another epic's, whose branch
 * may not be cut yet). `known` is the local branches, from a caller that has just
 * listed them.
 */
export async function uniqueEpicBranch(
  repoPath: string,
  slug: string,
  taken: ReadonlySet<string> = new Set(),
  known?: ReadonlySet<string>,
): Promise<string> {
  const local = known ?? new Set(await localBranches(repoPath))
  const used = (name: string) => local.has(name) || taken.has(name)
  const first = `${EPIC_BRANCH_PREFIX}${slug}`
  if (!used(first)) return first
  let n = 2
  while (used(`${first}-${n}`)) n += 1
  return `${first}-${n}`
}

/**
 * The epic's folder, checked out on its branch: the branch cut from `base`
 * first if it is missing (an epic open at the upgrade, or one reopened after
 * Complete removed it). Reuses a valid folder; a registered one on another
 * commit just checks the branch out again; a stray worktree holding the branch
 * is detached, since git checks a branch out in one place at a time.
 */
export async function ensureEpicWorktree(project: Project, branch: string, base: string): Promise<string> {
  const worktreePath = epicFolder(project.id, branch)
  const g = git(project.repoPath)
  const found = await worktreeAt(g, worktreePath)
  if (found?.branch === branch) return worktreePath
  await ensureBranchExists(project.repoPath, branch, base)
  for (const stray of await worktreesOnBranch(g, branch, project.repoPath)) {
    if (canon(stray) !== canon(worktreePath)) await detachWorktree(stray)
  }
  if (found && (await checkoutInWorktree(worktreePath, branch))) return worktreePath
  return addWorktree(g, worktreePath, branch, 'epic folder')
}

/** Why the orchestrator's folder stayed where it was instead of following its branch. */
export type HeldBack = { by: 'files'; files: string[] } | { by: 'commits' } | { by: 'git'; error: string }

/** The orchestrator's folder after it was asked to follow its branch. */
export interface FollowedFolder {
  worktreePath: string
  /** Set when the folder is not on the branch's tip, with what kept it. */
  heldBack?: HeldBack
}

/** The folder the orchestrator and New chats share: {@link followBranch}, for a caller that only needs the path. */
export async function ensureNewChatWorktree(project: Project, base: string): Promise<string> {
  return (await followBranch(project, base)).worktreePath
}

/**
 * The folder the project's orchestrator works in (and New chats shared before
 * it): on `base`, detached, so nothing it could commit lands on a branch. Moved
 * up to the base's tip each time, so what the chat reads of the code is not
 * weeks old (one-lasting-orchestrator-chat). Nothing in it is ever lost: a
 * folder holding uncommitted files, or commits no branch has, stays as it is
 * and the answer says why.
 */
export async function followBranch(project: Project, base: string): Promise<FollowedFolder> {
  const worktreePath = worktreeDir(project.id, NEW_CHAT_WORKTREE_SLUG)
  const g = git(project.repoPath)
  if (existsSync(worktreePath) && (await registeredWorktrees(g)).has(canon(worktreePath))) {
    const here = git(worktreePath)
    try {
      const [head, tip] = await Promise.all([here.revparse(['HEAD']), here.revparse([`${base}^{commit}`])])
      if (head.trim() === tip.trim()) return { worktreePath }
      const files = await dirtyPaths(here)
      if (files.length > 0) return { worktreePath, heldBack: { by: 'files', files } }
      const onABranch = (await here.raw(['for-each-ref', '--count=1', '--contains', head.trim(), 'refs/heads', 'refs/remotes', 'refs/tags'])).trim()
      if (!onABranch) return { worktreePath, heldBack: { by: 'commits' } }
      await here.raw(['checkout', '--detach', base])
      return { worktreePath }
    } catch (e) {
      // An older checkout is still a place to work from; the agent is told it may be behind.
      return { worktreePath, heldBack: { by: 'git', error: errMsg(e) } }
    }
  }
  mkdirSync(dirname(worktreePath), { recursive: true })
  try {
    await g.raw(['worktree', 'prune'])
  } catch {
    // best-effort — the add below surfaces whatever is still in the way
  }
  try {
    await g.raw([...WORKTREE_ADD, '--detach', worktreePath, base])
  } catch (e) {
    throw new InvalidInputError(`could not create the orchestrator's folder at ${worktreePath}: ${errMsg(e)}`)
  }
  return { worktreePath }
}

/**
 * Remove the epic's folder and delete its branch, after Complete merged it
 * (decision 8). Best-effort for the folder (a locked file survives, swept
 * later); returns whether the branch is gone.
 */
export async function removeEpicBranch(project: Project, branch: string): Promise<boolean> {
  await discardWorktree(project.repoPath, epicFolder(project.id, branch), { attempts: 2, delayMs: 300 })
  return deleteBranchDetachingWorktrees(git(project.repoPath), project.repoPath, branch)
}

/** One commit on the epic branch's own line that main lacks (see {@link epicLineAhead}). */
export interface EpicLineCommit {
  sha: string
  /** A merge commit: a feature merged in, or main brought in. */
  merge: boolean
  subject: string
}

/**
 * The commits on `branch`'s first-parent line that `main` lacks, newest
 * first: a feature merged into the epic is one merge commit there, and the
 * epic's own notes are plain commits. `[]` when either ref is missing.
 */
export async function epicLineAhead(repoPath: string, main: string, branch: string): Promise<EpicLineCommit[]> {
  try {
    const out = await git(repoPath).raw(['log', '--first-parent', '--format=%H %P%x09%s', `${main}..${branch}`, '--'])
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [head = '', subject = ''] = line.split('\t')
        const [sha = '', ...parents] = head.trim().split(' ')
        return { sha, merge: parents.length > 1, subject }
      })
  } catch {
    return []
  }
}

/** The worktree that has `branch` checked out, the human's checkout included; undefined when none does. */
export async function branchHolder(repoPath: string, branch: string): Promise<string | undefined> {
  return (await listWorktrees(git(repoPath))).find((e) => e.branch === branch)?.path
}

/**
 * Check `branch` out in an existing worktree: plainly first, so any uncommitted
 * work there survives where git can carry it over, then forced when it cannot
 * (an abandoned edit must not leave the project terminal unlaunchable). Returns
 * whether the worktree now holds the branch.
 */
async function checkoutInWorktree(worktreePath: string, branch: string): Promise<boolean> {
  const gw = git(worktreePath)
  try {
    await gw.raw(['checkout', branch])
    return true
  } catch {
    // carrying the changes over failed — take them out of the way instead
  }
  try {
    await gw.raw(['checkout', '--force', branch])
    return true
  } catch {
    return false // caller recreates the worktree from scratch
  }
}

async function ensureBranchExists(repoPath: string, branch: string, from: string): Promise<void> {
  if (await headSha(repoPath, `refs/heads/${branch}`)) return
  await git(repoPath).raw(['branch', branch, from])
}

/**
 * The worktree git tracks at `worktreePath` and the branch it stands on, in one
 * call; undefined when the folder is gone or git does not track it. A branch
 * deleted from under it counts as none, so it is made again.
 */
async function worktreeAt(g: SimpleGit, worktreePath: string): Promise<WorktreeEntry | undefined> {
  if (!existsSync(worktreePath)) return undefined
  const at = canon(worktreePath)
  const entry = (await listWorktrees(g)).find((e) => canon(e.path) === at)
  if (!entry?.branch) return entry
  // No commit behind the branch, or a folder that lost its link to the repo: tracked, but on nothing.
  const usable = !!entry.head && !/^0+$/.test(entry.head) && existsSync(join(worktreePath, '.git'))
  return usable ? entry : { path: entry.path }
}

/** One worktree as `git worktree list` tells it. */
interface WorktreeEntry {
  path: string
  /** The short branch name; undefined when it is detached or bare. */
  branch?: string
  head?: string
}

/**
 * Parse `git worktree list --porcelain` into its entries.
 */
async function listWorktrees(g: SimpleGit): Promise<WorktreeEntry[]> {
  let out = ''
  try {
    out = await g.raw(['worktree', 'list', '--porcelain'])
  } catch {
    return []
  }
  const entries: WorktreeEntry[] = []
  let cur: WorktreeEntry | undefined
  for (const line of out.split('\n')) {
    const w = line.match(/^worktree\s+(.+)$/)
    if (w) {
      if (cur) entries.push(cur)
      cur = { path: w[1].trim() }
      continue
    }
    const h = line.match(/^HEAD\s+(\S+)$/)
    if (h && cur) cur.head = h[1]
    const b = line.match(/^branch\s+refs\/heads\/(.+)$/)
    if (b && cur) cur.branch = b[1].trim()
  }
  if (cur) entries.push(cur)
  return entries
}

/** Canonical paths of all worktrees git currently tracks for this repo. */
async function registeredWorktrees(g: SimpleGit): Promise<Set<string>> {
  return new Set((await listWorktrees(g)).map((e) => canon(e.path)))
}

/**
 * Paths of worktrees — EXCLUDING the main checkout at `mainRepoPath` — that
 * currently have `branch` checked out. git refuses to check the same branch out
 * in a second worktree, so every one of these must be detached before the main
 * checkout (test drive) or a merge can take the branch. Covers both the talk
 * worktree and the sandcastle burner's `.sandcastle/worktrees/*` checkout.
 */
async function worktreesOnBranch(
  g: SimpleGit,
  branch: string,
  mainRepoPath: string,
): Promise<string[]> {
  const main = canon(mainRepoPath)
  return (await listWorktrees(g))
    .filter((e) => e.branch === branch && canon(e.path) !== main)
    .map((e) => e.path)
}

// --- worktree branch release (integration fix) ------------------------------

/**
 * Detach the git worktree at `path` from whatever branch it currently holds
 * (`git checkout --detach`), FREEING that branch to be checked out elsewhere.
 *
 * The talk worktree keeps `feature/<slug>` checked out; git refuses to let a
 * second worktree (the sandcastle burner's own `.sandcastle/worktrees/*`, or the
 * main checkout during a test drive) check out the same branch. Detaching parks
 * the talk worktree on the same commit as a detached HEAD, releasing the branch.
 * Working-tree files are untouched (same commit), so the feature's docs stay on
 * disk for the gate checks and the burner's docs digest.
 *
 * Returns `true` iff it actually detached (was on a branch); `false` when the
 * path is absent or already detached — so the caller only reattaches what it
 * itself detached.
 */
export async function detachWorktree(path: string): Promise<boolean> {
  if (!existsSync(path)) return false
  const g = git(path)
  let head: string
  try {
    head = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  } catch {
    return false
  }
  if (head === 'HEAD') return false // already detached
  await g.raw(['checkout', '--detach'])
  return true
}

/**
 * Re-checkout `branch` in the worktree at `path` — the inverse of
 * `detachWorktree`. Best-effort: silently does nothing when the path is gone or
 * the branch cannot be checked out right now (e.g. it is momentarily checked out
 * elsewhere), since a detached worktree is still fully usable for reads.
 */
export async function reattachWorktree(path: string, branch: string): Promise<void> {
  if (!existsSync(path)) return
  try {
    await git(path).checkout(branch)
  } catch {
    // best-effort — leaving the worktree detached keeps its files present
  }
}

/**
 * Start `branch` at the worktree's CURRENT commit and check it out there
 * (`git checkout -b`), freeing whatever branch the worktree held — the chat's
 * alternative to {@link detachWorktree} while a round claims the feature branch
 * (`one-chat-per-feature` decision 9).
 *
 * No start point is passed on purpose: the worktree stays exactly where it is,
 * so working files do not move and a live session inside it sees nothing change
 * beyond the name of the branch its next commit lands on. Works from a detached
 * HEAD too (the crashed-drive state), which is the other way a worktree arrives
 * here.
 *
 * Returns whether the worktree is now on `branch`; `false` for a missing path or
 * a checkout git refused, so the caller can fall back to detaching.
 */
export async function startBranchInWorktree(path: string, branch: string): Promise<boolean> {
  if (!existsSync(path)) return false
  try {
    await git(path).raw(['checkout', '-b', branch])
    return true
  } catch {
    return false
  }
}

/**
 * The chat temp branch the worktree at `path` is on, or `undefined` when it is
 * on anything else (the feature branch, a detached HEAD, or no worktree at all).
 * The worktree's own HEAD — not a recorded name — is what the boundary handoff
 * reads, because each mid-run landing replaces the branch with a fresh one.
 */
export async function chatBranchInWorktree(path: string): Promise<string | undefined> {
  if (!existsSync(path)) return undefined
  let head: string
  try {
    head = (await git(path).revparse(['--abbrev-ref', 'HEAD'])).trim()
  } catch {
    return undefined
  }
  return head.startsWith(CHAT_BRANCH_PREFIX) ? head : undefined
}

// --- runcastle temp branches -------------------------------------------------

/**
 * Namespace for AFK-run temp branches. Distinctively runcastle-owned so boot
 * cleanup can never touch a user's own branches (a bare `ticket/*` prefix would
 * be too easy to collide with). It encodes `<slug-segment>/<seq>-<unique>` after
 * the prefix so cleanup can map a leftover branch back to its feature branch.
 */
export const TICKET_BRANCH_PREFIX = 'runcastle/ticket/'
/**
 * The branch the feature chat commits its docs to while a branch-claiming run
 * holds `feature/<slug>` (`one-chat-per-feature` decision 2). Same namespace and
 * same lifecycle as the ticket branches: cut from the feature tip, landed through the
 * feature's serial landing queue, swept at boot when it is fully merged.
 */
export const CHAT_BRANCH_PREFIX = 'runcastle/chat/'
const TEMP_BRANCH_PREFIXES = [
  TICKET_BRANCH_PREFIX,
  CHAT_BRANCH_PREFIX,
] as const

const TEMP_BRANCH_SLUG_MAX = 16

/**
 * The slug segment embedded in temp branch names: the feature slug truncated to
 * 16 chars (ADR-0003). Sandcastle keys its worktree DIRECTORY on the branch
 * name (`.sandcastle/worktrees/<branch>`), so a full 60+-char slug lands in
 * every checked-out file path and blows past Windows' 260-char MAX_PATH in
 * repos with deep trees ("Filename too long" mid-checkout). Truncation keeps
 * the mapping human-readable while capping the path contribution; `unique`
 * already guarantees branch-name uniqueness.
 */
export function tempBranchSlugSegment(slug: string): string {
  return slug.slice(0, TEMP_BRANCH_SLUG_MAX).replace(/-+$/, '')
}

/**
 * Branch the feature chat commits to while a round holds the feature branch:
 * `runcastle/chat/<slug-segment>/<unique>`. There is no seq — the chat is one
 * conversation, not one of N lanes; the unique suffix is what keeps a new place
 * to commit available after each landing consumes the previous branch.
 */
export function chatBranchName(slug: string, unique: string): string {
  return `${CHAT_BRANCH_PREFIX}${tempBranchSlugSegment(slug)}/${unique}`
}

/**
 * Remove the worktree at `path` (registered in `repoPath`'s repo, or a stray
 * dir that merely sits where one was): retried `worktree remove --force`, a direct recursive delete as the
 * fallback, and an unconditional prune. NEVER throws; returns whether the dir is
 * actually gone — callers decide whether a survivor is an error.
 */
export async function discardWorktree(
  repoPath: string,
  path: string,
  opts: { attempts?: number; delayMs?: number } = {},
): Promise<boolean> {
  const attempts = Math.max(1, opts.attempts ?? 3)
  const delayMs = opts.delayMs ?? 750
  // `simpleGit` itself throws when the repo dir is gone, so it is constructed
  // inside the guard too — the direct delete below still gets its chance.
  const gitQuietly = async (args: string[]): Promise<void> => {
    try {
      await git(repoPath).raw(args)
    } catch {
      // Still locked, not a registered worktree, or no repo — callers read the
      // outcome off the filesystem, never off git.
    }
  }

  for (let attempt = 1; attempt <= attempts && existsSync(path); attempt++) {
    await gitQuietly(['worktree', 'remove', '--force', path])
    if (existsSync(path) && attempt < attempts) await sleep(delayMs)
  }
  if (existsSync(path)) {
    try {
      // Never the blocking `rmSync`: a large node_modules would freeze the whole server.
      await rm(path, { recursive: true, force: true })
    } catch {
      // best-effort — a locked file just means the dir survives this pass
    }
  }
  // Always prune: a leftover registry entry is harmless once the dir is gone.
  await gitQuietly(['worktree', 'prune'])
  return !existsSync(path)
}

/** `resolve` is `node:path`'s here — name the callback so it is not shadowed. */
function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms))
}

/**
 * Commit shas reachable from `branch` but not from `base`, oldest first — the
 * work a round attempt chain has accumulated over the feature branch. `[]` when
 * either ref is missing (a crashed attempt may die before its branch is ever
 * created) or the ranges cannot be compared; callers treat that as "nothing to
 * salvage", never as an error.
 */
export async function branchCommitsAhead(
  repoPath: string,
  base: string,
  branch: string,
): Promise<string[]> {
  try {
    const out = await git(repoPath).raw(['rev-list', '--reverse', `${base}..${branch}`])
    return out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Whether `branch` contains commit `sha`. `false` when either is missing — a
 * commit that never reached this repo is exactly what callers are asking about.
 * Compares merge-base to the sha rather than using `merge-base --is-ancestor`,
 * whose "no" is a silent exit 1 that simple-git resolves.
 */
export async function branchContains(repoPath: string, branch: string, sha: string): Promise<boolean> {
  try {
    return (await git(repoPath).raw(['merge-base', sha, branch])).trim() === sha
  } catch {
    return false
  }
}

/** One commit as a landing reports it. */
export interface CommitSummary {
  sha: string
  subject: string
}

/**
 * The commits `branch` carries over `base` (oldest first, with their subjects)
 * and the files they touch — what a chat landing is about to bring onto the
 * feature branch. Empty lists on anything git cannot answer, as
 * {@link branchCommitsAhead} does.
 */
export async function branchChangesAhead(
  repoPath: string,
  base: string,
  branch: string,
): Promise<{ commits: CommitSummary[]; files: string[] }> {
  try {
    const g = git(repoPath)
    const log = await g.raw(['log', '--reverse', '--format=%H%x09%s', `${base}..${branch}`])
    const names = await g.raw(['diff', '--name-only', `${base}...${branch}`])
    const commits = log
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((l) => {
        const tab = l.indexOf('\t')
        return { sha: l.slice(0, tab), subject: l.slice(tab + 1) }
      })
    const files = names
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    return { commits, files }
  } catch {
    return { commits: [], files: [] }
  }
}

/** One commit with the files it touches. */
export interface CommitWithFiles extends CommitSummary {
  files: string[]
}

/**
 * The commits `tip` carries over `base`, oldest first, each with the files it
 * touches — so a caller can tell one author's commits from another's by what
 * they changed. Empty on anything git cannot answer.
 */
export async function commitsWithFiles(repoPath: string, base: string, tip: string): Promise<CommitWithFiles[]> {
  try {
    const out = await git(repoPath).raw(['log', '--reverse', '--no-renames', '--format=%x00%H%x09%s', '--name-only', `${base}..${tip}`])
    return out
      .split('\0')
      .filter((block) => block.trim().length > 0)
      .map((block) => {
        const [head = '', ...rest] = block.split('\n')
        const tab = head.indexOf('\t')
        return {
          sha: head.slice(0, tab),
          subject: head.slice(tab + 1),
          files: rest.map((l) => l.trim()).filter(Boolean),
        }
      })
  } catch {
    return []
  }
}

/**
 * How many commits the feature branch carries that its base does not, and which
 * base that is — the honest answer to "what is about to be merged", read from git
 * rather than from ticket rows (a branch a human or an Iterate session committed
 * to has commits and no ticket commit rows at all: findings F23).
 *
 * The base is {@link featureBase}, the very branch {@link mergeFeature} will merge into,
 * so the figure the review summary paints cannot drift from what the click does.
 * `rev-list <base>..<branch>` is merge-base-relative, so a base that moved ahead
 * underneath the feature does not inflate the count.
 *
 * `count` is `undefined` (unknown) rather than `0` when the branch is missing or
 * git fails: reporting "no commits" for "cannot tell" is the reassuring lie.
 */
export async function reviewCommitCount(
  project: Project,
  feature: Feature,
): Promise<{ base: string; count?: number }> {
  const base = featureBase(feature)
  const branch = featureBranch(feature.slug)
  try {
    const out = (
      await git(project.repoPath).raw(['rev-list', '--count', `${base}..${branch}`])
    ).trim()
    const n = Number(out)
    return { base, count: Number.isInteger(n) && n >= 0 ? n : undefined }
  } catch {
    return { base }
  }
}

/** Commit and file scale of the feature branch over the branch it will merge into. */
export async function mergeDelta(
  project: Project,
  feature: Feature,
): Promise<{ base: string; commits?: number; files?: number }> {
  const counted = await reviewCommitCount(project, feature)
  const branch = featureBranch(feature.slug)
  try {
    const files = (await git(project.repoPath).raw(['diff', '--name-only', `${counted.base}...${branch}`]))
      .split('\n')
      .map((path) => path.trim())
      .filter(Boolean).length
    return { base: counted.base, commits: counted.count, files }
  } catch {
    return { base: counted.base, commits: counted.count }
  }
}

/** What a feature branch changed against its base — the drive-fix agent's map. */
export interface BranchDelta {
  /** The branch this feature was cut from and merges back into. */
  base: string
  branch: string
  /** `git diff --stat <base>...<branch>`, empty when the diff cannot be taken. */
  stat: string
}

/**
 * The feature branch's delta against its base, as `--stat` text.
 *
 * Three-dot, so it reads "what this branch added" rather than "how the two
 * differ" — a base that moved ahead underneath the feature is not this branch's
 * doing, and listing its files would send a fix agent hunting in the wrong half
 * of the diff. Never throws over git: a delta is context, and a drive-fix session
 * with no delta is still worth opening.
 */
export async function featureBranchDelta(
  project: Project,
  feature: Feature,
): Promise<BranchDelta> {
  const base = featureBase(feature)
  const branch = featureBranch(feature.slug)
  try {
    const out = await git(project.repoPath).raw(['diff', '--stat', `${base}...${branch}`])
    return { base, branch, stat: out.trim() }
  } catch {
    return { base, branch, stat: '' }
  }
}

/**
 * The commit sha `ref` points at, or `undefined` when it cannot be resolved
 * (unborn branch, missing ref, not a repo). Used to pin a preparation run's
 * findings to the main-branch commit they were measured at.
 */
export async function headSha(repoPath: string, ref: string): Promise<string | undefined> {
  try {
    const out = (await git(repoPath).revparse([ref])).trim()
    return out.length > 0 ? out : undefined
  } catch {
    return undefined
  }
}

/**
 * A file's text as `ref` holds it (`git show <ref>:<path>`, `path` repo-relative
 * with forward slashes); null when the ref or the file does not exist there.
 */
export async function fileAtRef(repoPath: string, ref: string, path: string): Promise<string | null> {
  try {
    return await git(repoPath).show([`${ref}:${path}`])
  } catch {
    return null
  }
}

/**
 * How many commits `branch` has gained since `sha` — the staleness distance for
 * a prepared finding. `undefined` (unknown) rather than `0` whenever the answer
 * cannot be trusted: the sha may have been rewritten out of history by a rebase
 * or dropped by a shallow fetch, and reporting an unreachable baseline as
 * "0 commits behind" would present the most dangerous case as the safest one.
 */
export async function commitsSince(
  repoPath: string,
  sha: string,
  branch: string,
): Promise<number | undefined> {
  try {
    const out = (await git(repoPath).raw(['rev-list', '--count', `${sha}..${branch}`])).trim()
    const n = Number(out)
    return Number.isFinite(n) ? n : undefined
  } catch {
    return undefined
  }
}

/**
 * Repo-relative paths that differ between two refs, or `[]` when the diff
 * cannot be taken. Used by the test-drive stop to ask a narrower question than
 * "did anything change": did files under a migrations directory change, i.e.
 * could this drive have moved the dev database's schema out from under the
 * branch being returned to. `throwOnError` is for a caller to whom an empty
 * diff and a failed one mean opposite things, as gate reuse: there, `[]` would
 * read as "nothing changed" and reuse a stale result.
 */
export async function diffPaths(
  repoPath: string,
  from: string,
  to: string,
  opts: { throwOnError?: boolean } = {},
): Promise<string[]> {
  try {
    const out = (await git(repoPath).raw(['diff', '--name-only', from, to])).trim()
    return out ? out.split('\n').map((s) => s.trim()).filter(Boolean) : []
  } catch (err) {
    if (opts.throwOnError) throw err
    return []
  }
}

/**
 * One-line summaries (`<short sha> <subject>`) of the commits reachable from
 * `branch` but not from `base`, newest first, capped at `limit`. The conflict
 * resolver briefs its agent with these: "what landed underneath you while you
 * were working" is the other side of the merge it has to reconcile with, and a
 * list of subjects is the cheapest way to convey it. `[]` on any git failure —
 * a missing brief must never fail a resolve.
 */
export async function commitSummaries(
  repoPath: string,
  base: string,
  branch: string,
  limit = 20,
): Promise<string[]> {
  try {
    const out = await git(repoPath).raw([
      'log',
      `--max-count=${limit}`,
      '--format=%h %s',
      `${base}..${branch}`,
    ])
    return out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Best-effort delete of a round temp branch (the "retry fresh" path: the user
 * discards a preserved attempt chain). Detaches any sandcastle worktree still
 * pinning the branch first; returns whether the branch is actually gone.
 */
export async function deleteTempBranch(repoPath: string, branch: string): Promise<boolean> {
  try {
    return await deleteBranchDetachingWorktrees(git(repoPath), repoPath, branch)
  } catch {
    return false
  }
}

export interface TempBranchMergeResult {
  ok: boolean
  /** True when a real merge conflict was hit (merge aborted, temp branch kept). */
  conflict?: boolean
  /**
   * Repo-relative paths that conflicted (only on `conflict`). Captured while the
   * merge is still in progress — `merge --abort` clears the unmerged index — so
   * the resolver agent and the round get a real file list instead of having
   * to parse git's error prose. Empty when git could not report them.
   */
  files?: string[]
  error?: string
}

/**
 * Land an AFK run's temp branch on the feature branch.
 * The temp branch was created from the feature branch tip, so this is a
 * fast-forward unless the feature branch moved mid-run (docs committed by a
 * parallel HITL session, or another concurrent ticket landed first) — then it
 * is a plain merge, and on conflict we abort, keep the temp branch (with the
 * conflicting paths in `files`) and report `conflict` — the burner's landing
 * loop then runs a resolver agent on that branch and comes back.
 *
 * Merge site: git only allows a merge inside a checkout of the target branch,
 * so if any worktree (normally the talk worktree; the main checkout during a
 * test drive) holds the feature branch, the merge runs THERE. When nobody holds
 * it (the talk worktree is detached or gone), `git fetch . <temp>:<feature>`
 * fast-forwards the ref with no checkout at all; if that refuses because the
 * feature branch moved mid-run, the merge happens in a disposable worktree —
 * a refused fast-forward is NOT conflict-shaped, it is the normal shape of two
 * parallel tickets landing (the first one moves the tip out from under the
 * second).
 *
 * After a successful merge the temp branch is deleted (best-effort — a
 * preserved sandcastle worktree pinning it is detached first; a branch that
 * still cannot be deleted is swept by boot cleanup once merged).
 */
export async function mergeTempBranch(
  repoPath: string,
  featureBranchName: string,
  tempBranch: string,
  /** Keep the temp branch after a successful merge — for a writer still working on it. */
  opts: { keepTemp?: boolean } = {},
): Promise<TempBranchMergeResult> {
  const g = git(repoPath)
  let branches: LocalBranches
  try {
    branches = await readBranches(g)
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  }
  if (!branches.all.includes(tempBranch)) {
    return { ok: false, error: `temp branch ${tempBranch} not found` }
  }
  if (!branches.all.includes(featureBranchName)) {
    return { ok: false, error: `feature branch ${featureBranchName} not found` }
  }

  const holder = (await listWorktrees(g)).find((e) => e.branch === featureBranchName)

  if (holder) {
    const gw = git(holder.path)
    try {
      await gw.merge([tempBranch]) // plain merge: fast-forwards when it can
    } catch (e) {
      if (await mergeInProgress(gw)) {
        const files = await conflictedFiles(gw) // before the abort clears the index
        await gw.raw(['merge', '--abort'])
        return { ok: false, conflict: true, files, error: errMsg(e) }
      }
      return { ok: false, error: errMsg(e) }
    }
  } else {
    try {
      // No checkout holds the branch: fast-forward the ref in place. Refuses
      // non-fast-forward (feature branch moved mid-run) rather than clobbering.
      await g.raw(['fetch', '.', `${tempBranch}:${featureBranchName}`])
    } catch {
      // Non-fast-forward: the feature branch moved mid-run (normal under burn
      // concurrency — a parallel ticket landed first, and this ticket's branch
      // forked from the older tip). A real merge needs a checkout of the
      // target branch and nobody holds one, so merge in a disposable worktree.
      const merged = await mergeInDisposableWorktree(g, featureBranchName, tempBranch)
      if (!merged.ok) return merged
    }
  }

  if (!opts.keepTemp) await deleteBranchDetachingWorktrees(g, repoPath, tempBranch)
  return { ok: true }
}

/**
 * Merge `tempBranch` into `featureBranchName` when no existing checkout holds
 * the feature branch and the ref cannot fast-forward: check the feature branch
 * out in a short-lived worktree under the OS temp dir (short path — Windows
 * MAX_PATH), merge there, then remove the worktree. On conflict the merge is
 * aborted and the worktree removed, leaving the feature branch untouched and
 * the temp branch preserved for manual recovery.
 */
async function mergeInDisposableWorktree(
  g: SimpleGit,
  featureBranchName: string,
  tempBranch: string,
): Promise<TempBranchMergeResult> {
  let dir: string
  try {
    dir = mkdtempSync(join(tmpdir(), 'rc-land-'))
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  }
  const wt = join(dir, 'wt')
  try {
    await g.raw([...WORKTREE_ADD, wt, featureBranchName])
    const gw = git(wt)
    try {
      await gw.merge([tempBranch])
    } catch (e) {
      if (await mergeInProgress(gw)) {
        const files = await conflictedFiles(gw) // before the abort clears the index
        await gw.raw(['merge', '--abort'])
        return { ok: false, conflict: true, files, error: errMsg(e) }
      }
      return { ok: false, error: errMsg(e) }
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: errMsg(e) }
  } finally {
    try {
      await g.raw(['worktree', 'remove', '--force', wt])
    } catch {
      // best-effort — a leftover dir under tmp is harmless and swept below
    }
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // best-effort
    }
  }
}

/**
 * Delete a local branch, first detaching any worktree that pins it (git refuses
 * to delete a checked-out branch — a dirty sandcastle worktree survives its run
 * and keeps the temp branch checked out). Best-effort: returns whether the
 * branch is actually gone.
 */
async function deleteBranchDetachingWorktrees(
  g: SimpleGit,
  repoPath: string,
  branch: string,
): Promise<boolean> {
  for (const holder of await worktreesOnBranch(g, branch, repoPath)) {
    try {
      await detachWorktree(holder)
    } catch {
      // best-effort — the delete below surfaces the pin if it remains
    }
  }
  try {
    await g.raw(['branch', '-D', branch])
    return true
  } catch {
    return false
  }
}

export interface TempBranchCleanup {
  deleted: string[]
  kept: string[]
}

// --- feature deletion (decision #8) -----------------------------------------

/**
 * Remove a feature's talk worktree at `worktreePath` (feature delete, decision
 * #8). Tries `git worktree remove --force`, falling back to a direct recursive
 * delete of the dir (a stale/unregistered leftover), then prunes the worktree
 * registry. THROWS when the dir still exists afterwards — on Windows a locked
 * file survives both removals, and the caller must surface that clearly and stop
 * BEFORE deleting DB rows so the half-cleanup is retryable, never half-deleted.
 */
export async function removeTalkWorktree(repoPath: string, worktreePath: string): Promise<void> {
  if (!(await discardWorktree(repoPath, worktreePath, { attempts: 1 }))) {
    throw new InvalidInputError(
      `could not remove talk worktree at ${worktreePath} — a file may be locked; ` +
        'close anything using it and retry the delete',
    )
  }
}

/**
 * What a talk worktree dir holds, for deciding whether removing it is safe:
 * `clean`/`dirty` by `git status --porcelain` (untracked files count as dirty —
 * `--force` would destroy them too), `not-a-checkout` for a dir with no `.git`
 * entry (a leftover git never owned), `missing` when there is no dir, and
 * `unreadable` when git cannot answer — which callers must treat as unsafe.
 *
 * The `.git` probe comes first so `git status` never runs in a bare dir, where it
 * would walk up and report on whatever repo happens to enclose the data dir.
 */
export type WorktreeState = 'clean' | 'dirty' | 'not-a-checkout' | 'missing' | 'unreadable'

export async function worktreeState(path: string): Promise<WorktreeState> {
  if (!existsSync(path)) return 'missing'
  if (!existsSync(join(path, '.git'))) return 'not-a-checkout'
  try {
    return (await git(path).raw(['status', '--porcelain'])).trim() === '' ? 'clean' : 'dirty'
  } catch {
    return 'unreadable'
  }
}

/**
 * Delete a feature's git branches (feature delete, decision #8): `feature/<slug>`
 * plus every runcastle temp branch (`runcastle/ticket/<seg>/*`,
 * `runcastle/chat/<seg>/*`) whose segment matches the feature's slug. Detaches
 * any sandcastle worktree (`.sandcastle/worktrees/*`) still pinning a branch first.
 * Best-effort per branch (matches `deleteTempBranch`): a branch git refuses to
 * delete is reported in `kept`, the rest in `deleted` — the caller does not fail
 * the delete over an orphaned branch (the feature-side commits orphan naturally).
 */
export async function deleteFeatureBranches(
  repoPath: string,
  slug: string,
): Promise<TempBranchCleanup> {
  const deleted: string[] = []
  const kept: string[] = []
  const g = git(repoPath)

  const featureBranchName = featureBranch(slug)
  const seg = tempBranchSlugSegment(slug)
  const tempPrefixes = TEMP_BRANCH_PREFIXES.map((p) => `${p}${seg}/`)

  let all: string[]
  try {
    all = (await readBranches(g)).all
  } catch {
    return { deleted, kept }
  }

  const targets = all.filter(
    (b) => b === featureBranchName || tempPrefixes.some((p) => b.startsWith(p)),
  )
  for (const branch of targets) {
    if (await deleteBranchDetachingWorktrees(g, repoPath, branch)) deleted.push(branch)
    else kept.push(branch)
  }
  return { deleted, kept }
}

// --- docs checkpoint --------------------------------------------------------

/** Build every runcastle-owned docs subject through the project's one prefix. */
export function docsCommitMessage(
  summary: string,
  prefix: string | undefined = DEFAULT_DOCS_COMMIT_PREFIX,
): string {
  return `${prefix} ${summary}`
}

/** A file's text as `HEAD` holds it in `repoPath` (a repo-relative, `/`-separated path), or null when HEAD has no such file. */
export async function readCommitted(repoPath: string, rel: string): Promise<string | null> {
  try {
    return await git(repoPath).show([`HEAD:${rel}`])
  } catch {
    return null
  }
}

/**
 * Stage ONLY `docs/features/**` within `worktreePath` and commit if anything is
 * staged there (no-op otherwise). Uses a pathspec commit so pre-staged changes
 * to other paths are never swept into the commit.
 */
export async function commitDocs(worktreePath: string, message: string, pathspec: string = DOCS_PATHSPEC): Promise<void> {
  if (!existsSync(resolve(worktreePath, pathspec))) return
  const g = git(worktreePath)
  await g.add([pathspec])

  const staged = (await g.raw(['diff', '--cached', '--name-only']))
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const docsStaged = staged.some((p) => p === pathspec || p.startsWith(`${pathspec}/`))
  if (!docsStaged) return

  // Pathspec commit: only changes under `pathspec` land, other staged paths stay put.
  await g.raw(['commit', '--no-verify', '-m', message, '--', pathspec])
}

/** Commit generated docs on a named branch in the main checkout, then restore its prior branch. */
export async function onBranch<T>(
  repoPath: string,
  branch: string,
  action: () => Promise<T>,
): Promise<T> {
  const g = git(repoPath)
  const previous = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  if (previous !== branch) await g.checkout(branch)
  try {
    return await action()
  } finally {
    if (previous !== branch && previous !== 'HEAD') await g.checkout(previous)
  }
}

/**
 * Land the docs runcastle itself wrote, before a guard reads the tree.
 *
 * `docs/features/**` is the pipeline's own artifact: every creation path
 * scaffolds `brief.md` there and commits it best-effort, so a commit that does
 * not land — an unset git identity, a hook that refused — leaves the brief
 * STAGED. The next drive is then denied over a file the human never wrote and
 * cannot be asked to explain; that is how three of four review drives were
 * refused with nothing dirty but a brief.
 *
 * Committing rather than looking away, because those docs are meant to be
 * versioned (CONTEXT.md decision 5) — and on the branch the checkout is on,
 * which is where the creation paths commit them too. Best-effort like every
 * other `commitDocs` caller: if it still cannot commit, the dirty check denies
 * exactly as before and the file it names is at least a visible one.
 */
async function commitPipelineDocs(repoPath: string, docsCommitPrefix?: string): Promise<void> {
  try {
    await commitDocs(repoPath, docsCommitMessage('docs the pipeline left uncommitted', docsCommitPrefix))
  } catch {
    // best-effort — the dirty check still denies, and now names a real edit
  }
}

/**
 * The uncommitted paths a drive `start` would refuse over, pipeline docs landed
 * first so they are never counted as the human's dirt.
 *
 * The `start` guard below is the primary caller. It is exported for the review
 * retry, which has to ask the same question BEFORE it burns an agent that would
 * only be denied again on arrival — asking it here keeps "dirty enough to
 * refuse a drive" a single definition rather than two git calls that drift.
 *
 * Unlike `dirtyPaths` this does not swallow a git failure: a tree we cannot
 * read is not a tree we may declare clean.
 */
export async function driveBlockingPaths(repoPath: string, docsCommitPrefix?: string): Promise<string[]> {
  await commitPipelineDocs(repoPath, docsCommitPrefix)
  return porcelainPaths((await git(repoPath).raw(['status', '--porcelain'])).trimEnd())
}

// --- test drive -------------------------------------------------------------

/** Module-level in-memory drive state (SPEC §7). At most one active per project,
 *  of any kind — inside a project a preparation dry run, a feature test drive
 *  and a project drive all collide over the same repo, ports, dev pane and
 *  database server, so they share that project's slot (decision 9, ADR-0014).
 *  `detachedWorktree` records the talk worktree we detached to free the feature
 *  branch for the main checkout, so `stop` reattaches exactly what it detached.
 *  `devPaneId`/`devUrl` track the embedded dev pane and its sniffed localhost URL. */
/**
 * Who a feature drive belongs to: the `human` clicking Test drive, or a
 * `review` ticket booting the integrated branch at the tail of its own burn
 * (improve-workflow decision 4). The machinery is identical — same checkout
 * switch, same hooks, same dev pane — and the purpose decides only two things:
 * whether the active-run denial applies, and who may stop it.
 */
export type DrivePurpose = 'human' | 'review' | 'lead'

/** An agent's drive (the Review worker's or the feature lead's): named as its holder's, ended by the human's Stop like any other. */
function agentPurpose(purpose: DrivePurpose): boolean {
  return purpose !== 'human'
}

/**
 * What a human or project drive carries for scenarios. The `drive.env` values
 * are kept (not only their names) because a scenario runs with them long after
 * setup read the file; they never leave the server.
 */
interface ScenarioDriveFields {
  /** The parsed `drive.env` values setup handed back. */
  envOverlay?: Record<string, string>
  /** The scenario chosen at start, run once the app answers. */
  pendingScenario?: string
  scenario?: DriveScenario
  scenarioSessionId?: string
  /** True while a scenario process runs; a second run is refused. */
  scenarioRunning?: boolean
}

/** What every kind of drive in the slot can carry. */
interface CommonDriveFields {
  /** Put back by {@link recoverCutOffDrives}: a restart cut this drive off. */
  cutOff?: true
}

type DriveState = CommonDriveFields &
  (
  | (ScenarioDriveFields & {
      kind: 'feature'
      purpose: DrivePurpose
      /** The Review worker driving a `review` drive (see {@link DriveInfo.workerId}). */
      worker?: DriveWorker
      projectId: string
      featureId: string
      branch: string
      previousBranch: string
      detachedWorktree?: string
      devPaneId?: string
      devUrl?: string
      devReadiness?: DevReadiness
      readyPoll?: AbortController
      /** Whether the project had a dev command to start (see {@link DriveInfo}). */
      devConfigured: boolean
      /** The setup hook's failure, when it failed (see {@link DriveInfo}). */
      hookFailure?: DriveHookFailure
      /** Names of the variables setup handed back (see {@link DriveInfo}). */
      envKeys?: string[]
      /** The setup hook's Job Object, held for the drive's life (see {@link holdSetupJob}). */
      setupJob?: Containment
    })
  | {
      kind: 'dryRun'
      projectId: string
      /** The repo's real current branch — a dry run switches nothing (decision 5). */
      branch: string
      devPaneId?: string
      devUrl?: string
      devReadiness?: DevReadiness
      readyPoll?: AbortController
      devConfigured: boolean
      /** What the machinery observed, which is all the verification stamp reads. */
      observed: DryRunObservables
      setupJob?: Containment
    }
  | (ScenarioDriveFields & {
      kind: 'project'
      projectId: string
      /** The repo's real current branch — a project drive switches nothing — or the epic's branch an epic drive drives. */
      branch: string
      /** Short HEAD SHA at start, `+dirty` when the tree had uncommitted changes. */
      commit: string
      startedAt: number
      /** An epic drive's: where the human's checkout was (a branch, or a sha when detached), put back on stop. */
      previousBranch?: string
      devPaneId?: string
      devUrl?: string
      devReadiness?: DevReadiness
      readyPoll?: AbortController
      devConfigured: boolean
      hookFailure?: DriveHookFailure
      envKeys?: string[]
      setupJob?: Containment
    })
  )

/**
 * Where the sniffed URL is in its journey from printed to openable. Absent
 * until a URL is sniffed at all; `starting` while the readiness poll runs
 * (app-readiness.ts), and either of the other two once it has ruled.
 */
type DevReadiness = 'starting' | 'ready' | 'timedOut'

/**
 * The drive slots, one per project, keyed by project id. Inside a project the
 * slot is single (decision 9 of preparation-proves-its-findings and of
 * project-level-test-drive); across projects nothing is shared — their
 * checkouts, dev panes and drive env files are all distinct (ADR-0014).
 */
const drives = new Map<string, DriveState>()

/** The drive holding `projectId`'s slot, or `undefined` when it is free. */
function driveOf(projectId: string): DriveState | undefined {
  return drives.get(projectId)
}

/**
 * How to end each project's live review drive, remembered from the call that
 * started it, keyed by project id.
 *
 * The burner has to be able to release the slot on every exit path — an agent
 * that crashes holding the drive would otherwise leave the human's checkout
 * parked on the feature branch with a dev server running — but workflows are
 * deliberately `AppCtx`-free (the burner never touches the db). So the drive
 * keeps the context that started it, and hands out the ctx-free
 * {@link releaseReviewDrive}. Cleared whenever the drive stops, by whoever
 * stopped it.
 */
const reviewDriveReleases = new Map<string, () => Promise<unknown>>()

/** What a drive's end tells its listeners (drive-chats-become-workers decision 12). */
export interface DriveEnded {
  projectId: string
  /** The feature a feature drive belongs to; null for a project drive. */
  featureId: string | null
  /** The driven branch. */
  branch: string
  /** Files left dirty that came back with the checkout. */
  carriedChanges: string[]
  /** The stop of a `retry_drive`: the drive is about to start again, so nothing ended. */
  retry: boolean
}

const driveEndedListeners: Array<(ended: DriveEnded) => Promise<void>> = []

/** Be told when a drive stops, after its checkout is back (registered at boot; git.ts imports no workers). */
export function onDriveEnded(fn: (ended: DriveEnded) => Promise<void>): void {
  driveEndedListeners.push(fn)
}

async function notifyDriveEnded(ended: DriveEnded): Promise<void> {
  for (const fn of driveEndedListeners) {
    await fn(ended).catch((err) => console.error('drive-ended listener failed', err))
  }
}

/**
 * The machinery's own account of a dry run, accumulated as it goes: the only
 * input to the verification verdict (decision 3). The agent's deeper checks —
 * is the database fresh, did migrations apply — decide whether to fix and
 * re-run; they never reach this.
 */
interface DryRunObservables {
  /** `undefined` when the project configured no setup hook. */
  setupOk?: boolean
  /** `undefined` when no stop hook ran (or the run never reached the stop half). */
  teardownOk?: boolean
}

/** Test-only: clear every project's in-memory drive state (not called by any router). */
export function __resetTestDriveState(): void {
  for (const state of drives.values()) {
    state.readyPoll?.abort()
    void state.setupJob?.kill()
  }
  drives.clear()
  reviewDriveReleases.clear()
  driveEndedListeners.length = 0
}

/** Every event that starts or stops a drive holding the slot, of all three kinds. */
const DRIVE_START_TYPES = ['testdrive.started', 'projectdrive.started', 'prep.dryrun.started'] as const
const DRIVE_EVENT_TYPES = [
  ...DRIVE_START_TYPES,
  'testdrive.stopped',
  'projectdrive.stopped',
  'prep.dryrun.stopped',
] as const

/**
 * Put back every drive a server restart cut off (small-fixes-before-publish
 * decisions 4 and 14), once at boot. The slot lives only in memory, so a
 * restart mid-drive leaves its stop script unrun — and, for a feature drive,
 * the human's checkout parked on the feature branch — while the app says
 * nothing is driving.
 *
 * Per project, the slot held one drive at a time, so only the project's newest
 * drive event can describe a drive still up: when it is a start, that drive
 * never stopped. It comes back `cutOff`, with no dev pane and no readiness poll,
 * and from then on it is an ordinary slot holder — named wherever it blocks, and
 * ended by the normal stop of its kind (stop script, then for a feature drive
 * the return to the branch its start recorded). A feature drive is recovered
 * only while the checkout is still on that feature's branch: a checkout the
 * human moved since has nothing left to return.
 *
 * Shutdown deliberately stops nothing (decision 5); this is the one path back,
 * for a crash and a clean exit alike. Returns the projects it recovered a drive in.
 */
export async function recoverCutOffDrives(ctx: AppCtx): Promise<string[]> {
  const recovered: string[] = []
  for (const project of allProjects(ctx)) {
    if (driveOf(project.id)) continue
    try {
      const state = await cutOffDriveOf(ctx, project)
      if (state) {
        drives.set(project.id, state)
        recovered.push(project.id)
        // Not one of DRIVE_EVENT_TYPES on purpose: the drive's own unmatched start
        // stays the newest of those, so a second restart recovers it again.
        emitProject(ctx, project.id, {
          type: 'drive.cut_off',
          message: `${holderLabel(state)} holds the drive slot; Stop runs its stop script`,
          data: { kind: state.kind, branch: state.branch, ...(state.kind === 'feature' ? { featureId: state.featureId } : {}) },
        })
      }
    } catch {
      // A project whose repo is gone or unreadable has no checkout to return.
    }
  }
  return recovered
}

/** The cut-off drive `project`'s events describe, or `undefined` when none is. */
async function cutOffDriveOf(ctx: AppCtx, project: Project): Promise<DriveState | undefined> {
  const last = newestProjectEvent(ctx, project.id, DRIVE_EVENT_TYPES)
  if (!last || !(DRIVE_START_TYPES as readonly string[]).includes(last.type)) return undefined
  const data = (last.data ?? {}) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
  const g = git(project.repoPath)
  const head = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  const common = { projectId: project.id, devConfigured: !!project.devCommand, cutOff: true as const }

  switch (last.type) {
    case 'testdrive.started': {
      const feature = last.featureId ? tryGetFeature(ctx, last.featureId) : null
      if (!feature) return undefined
      const branch = featureBranch(feature.slug)
      if (head !== branch) return undefined
      return {
        ...common,
        kind: 'feature',
        purpose: data.purpose === 'review' || data.purpose === 'lead' ? data.purpose : 'human',
        ...((data.purpose === 'review' || data.purpose === 'lead') && text(data.workerId) && text(data.workerLabel)
          ? { worker: { id: text(data.workerId)!, label: text(data.workerLabel)! } }
          : {}),
        featureId: feature.id,
        branch,
        previousBranch:
          text(data.previousBranch) ?? feature.baseBranch ?? (await detectMainBranch(project.repoPath)),
      }
    }
    case 'projectdrive.started':
      return {
        ...common,
        kind: 'project',
        branch: text(data.branch) ?? head,
        commit: text(data.commit) ?? '',
        startedAt: last.ts,
        ...(text(data.previousBranch) ? { previousBranch: text(data.previousBranch) } : {}),
      }
    default:
      return { ...common, kind: 'dryRun', branch: text(data.branch) ?? head, observed: {} }
  }
}

/** Overridden only by the test hook below; `undefined` means the shipped timing. */
let readinessTiming: AppReadyTiming | undefined

/**
 * Test-only: run the readiness poll on a compressed clock, so a timeout is a
 * test that takes milliseconds instead of two minutes. `undefined` restores the
 * shipped timing; nothing in production ever calls this.
 */
export function __setAppReadinessTiming(timing?: AppReadyTiming): void {
  readinessTiming = timing
}

/**
 * Feature id of the project's active test drive, or `undefined` when none is
 * active. The merge flow uses this to stop a drive of the SAME feature (which
 * holds the main checkout on the feature branch) before merging.
 */
export function activeTestDriveFeatureId(projectId: string): string | undefined {
  const state = driveOf(projectId)
  return state?.kind === 'feature' ? state.featureId : undefined
}

/**
 * The project's active drive info for the UI (dev pane + Open app link), or
 * null. Asked per project on purpose: no caller can see another project's drive.
 */
export function activeDriveInfo(projectId: string): DriveInfo | null {
  const state = driveOf(projectId)
  if (!state) return null
  const info: DriveStateInput = {
    // What a feature drive has and a dry run does not: the feature it belongs
    // to, who is driving it, and what its setup made of the world (a dry run
    // reports all of that through its own `DryRunResult` instead). A project
    // drive belongs to no feature but reports its setup the same way.
    ...(state.kind === 'feature'
      ? {
          featureId: state.featureId,
          purpose: state.purpose,
          // A lead's holder is its chat session, not a worker: only its label goes out.
          ...(state.worker
            ? state.purpose === 'lead'
              ? { workerLabel: state.worker.label }
              : { workerId: state.worker.id, workerLabel: state.worker.label }
            : {}),
        }
      : state.kind === 'project'
        ? {
            projectDrive: true as const,
            projectId: state.projectId,
            commit: state.commit,
            startedAt: state.startedAt,
          }
        : { dryRun: true }),
    ...(state.kind !== 'dryRun' && state.hookFailure ? { hookFailure: state.hookFailure } : {}),
    ...(state.kind !== 'dryRun' && state.envKeys ? { envKeys: state.envKeys } : {}),
    ...(state.kind !== 'dryRun' && state.scenario ? { scenario: { ...state.scenario } } : {}),
    ...(state.kind !== 'dryRun' && state.scenarioSessionId
      ? { scenarioSessionId: state.scenarioSessionId }
      : {}),
    branch: state.branch,
    devPaneId: state.devPaneId,
    devUrl: state.devUrl,
    devReady: state.devReadiness === 'ready',
    ...(state.devReadiness === 'timedOut' ? { devReadyTimedOut: true } : {}),
    devConfigured: state.devConfigured,
    ...(state.cutOff ? { cutOff: true as const } : {}),
  }
  return { ...info, holderLabel: holderLabel(state), state: deriveDriveState(info) }
}

/** Who holds the slot, as every refusal and disabled state names it. */
function holderLabel(state: DriveState): string {
  const label = liveHolderLabel(state)
  return state.cutOff ? `${label} (cut off by a restart)` : label
}

function liveHolderLabel(state: DriveState): string {
  switch (state.kind) {
    case 'project':
      return `a project drive of ${state.branch}`
    case 'dryRun':
      return 'a preparation dry-run'
    case 'feature':
      return state.purpose === 'review'
        ? `the Review worker's drive of ${state.branch}`
        : state.purpose === 'lead'
          ? `the feature lead's drive of ${state.branch}`
          : `a test drive of ${state.branch}`
  }
}

/** A refusal that names the drive holding the slot. */
function slotHeldReason(state: DriveState): string {
  // The Review worker's live drive is not the human's to stop from a refusal
  // (triage-batch decision 16): it is named, and the drive waits for the review.
  if (state.kind === 'feature' && state.purpose === 'review' && !state.cutOff) {
    return `The Review worker is trying ${state.branch} — it holds the drive slot until the review hands back`
  }
  const label = holderLabel(state)
  return `${label[0].toUpperCase()}${label.slice(1)} is running — stop it first`
}

/**
 * Why a drive cannot start on `projectId` right now, or `undefined` when its
 * slot is free. For a caller with work to do before the start (the
 * orchestrator's landing) that must not happen when the start is refused.
 */
export function driveSlotHeldReason(projectId: string): string | undefined {
  const held = driveOf(projectId)
  return held ? slotHeldReason(held) : undefined
}

/**
 * The branch and commit a project note taken right now was seen on, or
 * `undefined` unless a project drive of THIS project holds the slot
 * (project-level-test-drive decision 5). The notes service stamps it onto every
 * note it creates, so no client has to remember to.
 */
export function activeProjectDriveStamp(
  projectId: string,
): { driveBranch: string; driveCommit: string } | undefined {
  const state = driveOf(projectId)
  if (state?.kind !== 'project') return undefined
  return { driveBranch: state.branch, driveCommit: state.commit }
}

/**
 * Record the first localhost URL sniffed from the drive's dev pane (the "Open
 * app" link). Sticky per drive — the first URL wins — and ignored once the drive
 * has stopped or moved to another feature. Emits `testdrive.url` for the timeline
 * and starts the readiness poll that eventually makes the link clickable.
 */
export function recordDriveUrl(
  ctx: AppCtx,
  projectId: string,
  featureId: string,
  url: string,
): void {
  const state = driveOf(projectId)
  if (state?.kind !== 'feature') return
  if (state.featureId !== featureId || state.devUrl) return
  state.devUrl = url
  emit(ctx, featureId, {
    type: 'testdrive.url',
    message: `dev server printed ${url} — waiting for it to answer`,
    data: { url },
  })
  watchAppReadiness(ctx, projectId, { featureId }, url, 'testdrive')
}

/**
 * Start polling a freshly-sniffed URL and record what comes back (decision 5).
 *
 * Fire-and-forget by construction: the drive result never waits on this, so a
 * dev server that takes a minute to compile costs the human nothing but a
 * "starting…" label. A poll that outlives its drive — stopped, or replaced by
 * another — reports nothing at all, which is what keeps a late answer from
 * landing on the timeline of a drive that has already gone. Only `projectId`'s
 * own slot is consulted, so another project's drives never silence it.
 */
function watchAppReadiness(
  ctx: AppCtx,
  projectId: string,
  scope: EmitScope,
  url: string,
  eventPrefix: 'testdrive' | 'prep.dryrun' | 'projectdrive',
): void {
  const state = driveOf(projectId)
  if (!state) return
  const poll = new AbortController()
  state.readyPoll = poll
  state.devReadiness = 'starting'

  void pollAppReady(url, { ...readinessTiming, signal: poll.signal }).then((outcome) => {
    if (driveOf(projectId) !== state || outcome === 'cancelled') return
    state.readyPoll = undefined
    state.devReadiness = outcome === 'ready' ? 'ready' : 'timedOut'
    emitScoped(ctx, scope, {
      type: `${eventPrefix}.${outcome === 'ready' ? 'ready' : 'ready_timeout'}`,
      message:
        outcome === 'ready'
          ? `app is serving at ${url} — open it`
          : `gave up waiting for ${url} to answer — the drive is unaffected, and the link is ` +
            'still there to try by hand',
      data: { url },
    })
    // The scenario chosen at start runs the moment the app answers — never
    // awaited here, and a failure leaves the drive on its plain URL.
    if (outcome === 'ready' && state.kind !== 'dryRun' && state.pendingScenario) {
      const file = state.pendingScenario
      state.pendingScenario = undefined
      void runScenarioOnDrive(ctx, projectId, file)
    }
  })
}

/**
 * Guarded checkout-switch test drive of the feature branch on the MAIN checkout
 * (SPEC §7). `start` records the current branch and switches to the feature
 * branch after passing the deny checks; `stop` restores the recorded branch.
 *
 * `purpose` distinguishes the human's drive from a review ticket's (see
 * {@link DrivePurpose}) and applies to `start` alone: `stop` restores a checkout,
 * which is the same act whoever asks for it — deliberately, so the human's Stop
 * can reclaim the slot from a review agent that died holding it. `reviewDrive`
 * is the review side's entry point and the only caller that passes a purpose.
 */
export async function testDrive(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  action: 'start' | 'stop',
  purpose: DrivePurpose = 'human',
  opts: DriveStartOptions = {},
): Promise<TestDriveResult> {
  const g = git(project.repoPath)
  const branch = featureBranch(feature.slug)
  const scope: EmitScope = { featureId: feature.id }

  if (action === 'stop') {
    const held = driveOf(project.id)
    if (!held) return { ok: false, deniedReason: DENY_NONE_ACTIVE }
    // The dry run holds the slot but has no branch to come back from, and only
    // `dryRunDrive` knows how to end it — stopping it from here would strand it.
    // A project drive is the same: only `projectDrive` ends it.
    if (held.kind === 'project') {
      return { ok: false, deniedReason: slotHeldReason(held) }
    }
    if (held.kind !== 'feature') return { ok: false, deniedReason: slotHeldReason(held) }
    const previousBranch = held.previousBranch
    const detachedWorktree = held.detachedWorktree
    const devPaneId = held.devPaneId
    const stoppedPurpose = held.purpose
    const setupJob = held.setupJob
    // Cancel any in-flight readiness poll: the app is about to stop answering,
    // and a timer still ticking against a dead drive is an orphan by definition.
    held.readyPoll?.abort()
    // Kill the whole dev-server process tree first so its port is freed with no
    // orphan (the drive owns the pane; its URL is cleared when state resets).
    if (devPaneId) await stopDevPane(devPaneId)

    // Teardown runs BEFORE the switch back, while the feature branch is still
    // checked out: the environment being torn down belongs to that branch, and
    // so do the files describing it (compose file, migrations, `drive.env`).
    // Running it after the switch would hand the command a different repo than
    // the one it built. It reads `drive.env` where the setup script left it, so
    // `dropdb "$DB_NAME"` names the database `createdb "$DB_NAME"` made.
    const teardown = await runDriveHookStep(
      ctx,
      scope,
      project.repoPath,
      'teardown',
      project.driveStopCommand,
      driveOverlay({ slug: feature.slug, branch, featureId: feature.id }, readDriveEnvFile(project.repoPath)),
    )
    // Only now, with teardown done, may what setup left running die with its job.
    await setupJob?.kill()
    // The drive's own scratch artifact, gone with the drive: left behind it
    // would ride back to the branch you return to as a carried change, and deny
    // the next start on a dirty tree.
    rmSync(driveEnvFilePath(project.repoPath), { force: true })

    // Capture the dirty tree BEFORE the switch. `start` denies on a dirty tree
    // but `stop` cannot — refusing would strand the user on the feature branch
    // with no way back — so git carries these files across with them. That is
    // how a migration generated during a drive ends up sitting untracked on the
    // branch you returned to; naming it is the whole fix available here.
    const carriedChanges = await dirtyPaths(g)

    await g.checkout(previousBranch)
    drives.delete(project.id)
    // Whoever stopped it — the agent, the burner's finally, or the human's Stop
    // reclaiming the slot from a dead agent — there is nothing left to release.
    reviewDriveReleases.delete(project.id)
    // The main checkout has released the feature branch — land what the chat
    // committed while the drive held it, and restore the talk worktree to it
    // (best-effort) so a resumed session picks up where it left. Imported at
    // call time: chat-branch is built on this module.
    const { landChatCommitsAfterDrive } = await import('./chat-branch')
    await landChatCommitsAfterDrive(ctx, project, feature, detachedWorktree)
    emit(ctx, feature.id, {
      type: 'testdrive.stopped',
      message:
        stoppedPurpose === 'review'
          ? `review drive stopped — back on ${previousBranch}`
          : stoppedPurpose === 'lead'
            ? `the lead's drive stopped — back on ${previousBranch}`
            : `test drive stopped — back on ${previousBranch}`,
      data: { branch: previousBranch, purpose: stoppedPurpose },
    })

    if (carriedChanges.length > 0) {
      emit(ctx, feature.id, {
        type: 'testdrive.carried_changes',
        message: `${carriedChanges.length} uncommitted file(s) came back with you onto ${previousBranch}: ${truncatedFileList(carriedChanges)}`,
        data: { branch: previousBranch, files: carriedChanges },
      })
    }
    await notifyDriveEnded({
      projectId: project.id,
      featureId: feature.id,
      branch,
      carriedChanges,
      retry: opts.retry === true,
    })

    const dbDrift = await detectDbDrift(ctx, project, feature, previousBranch, branch)
    return {
      ok: true,
      branch: previousBranch,
      ...(carriedChanges.length > 0 ? { carriedChanges } : {}),
      ...(dbDrift ? { dbDrift } : {}),
      ...(teardown?.failure ? { hookFailure: teardown.failure } : {}),
    }
  }

  // A project drive runs on the checkout as it is, uncommitted edits included —
  // so it is refused as the slot holder it is, before the dirty check would
  // blame the human's edits (non-retriable) or commit docs underneath it.
  const projectHeld = driveOf(project.id)
  if (projectHeld?.kind === 'project') {
    return deniedStart(slotHeldReason(projectHeld), 'slot_held')
  }

  // action === 'start' — deny checks in SPEC order: dirty | active | active-run.
  // Runcastle's own docs are landed first, never counted as the human's dirt.
  const dirtyFiles = await driveBlockingPaths(project.repoPath, project.docsCommitPrefix)
  if (dirtyFiles.length > 0) {
    // The human is the only one who can clear this, and until now they heard
    // about it from the review's digest long afterwards. A review-purpose
    // denial says so on the timeline at the moment it happens, while they can
    // still act on it. The human's own drive already reports its refusal inline
    // where they clicked, so it needs no event.
    if (purpose === 'review') {
      emit(ctx, feature.id, {
        type: 'reviewdrive.denied',
        message: `review drive denied — ${dirtyFiles.length} uncommitted file(s) in the working tree: ${truncatedFileList(dirtyFiles)}`,
        data: { code: 'dirty', dirtyFiles },
      })
    }
    return deniedStart(DENY_DIRTY, 'dirty', dirtyFiles)
  }
  const held = driveOf(project.id)
  if (held) {
    return deniedStart(slotHeldReason(held), 'slot_held')
  }
  // The review carve-out (improve-workflow decision 4): a review ticket burns at
  // the tail of its own run, once every implementation ticket is terminal and
  // the branch is quiet — so the active run it would trip over here is the very
  // one that launched it. Nothing else is waived: the two checks above still
  // deny, and they deny immediately rather than waiting for the slot.
  if (purpose === 'human' && hasActiveRun(ctx, feature.id)) {
    return deniedStart(DENY_ACTIVE_RUN, 'active_run')
  }

  // The feature's scenario-data folder exists before anything is handed its
  // path. Not best-effort: scenarios that cannot find their data make a broken
  // drive, so a failure here fails the start, before the checkout is touched.
  mkdirSync(scenarioDataDir(feature.id), { recursive: true })

  // Free the feature branch from EVERY worktree that currently holds it so the
  // main checkout can switch onto it — git refuses two worktrees on one branch.
  // This is the talk worktree AND the sandcastle burner's `.sandcastle/worktrees/*`
  // checkout, which pins the branch after any burn. We remember only the talk
  // worktree to reattach on stop; the burner's is left detached (its files stay on
  // disk and it re-checks-out the branch itself on the next run).
  const talkWorktree = featureWorktreeDir(project.id, feature)
  let detachedWorktree: string | undefined
  for (const holder of await worktreesOnBranch(g, branch, project.repoPath)) {
    const didDetach = await detachWorktree(holder)
    if (didDetach && canon(holder) === canon(talkWorktree)) detachedWorktree = holder
  }

  const previousBranch = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  await g.checkout(branch)
  const driving: Extract<DriveState, { kind: 'feature' }> = {
    kind: 'feature',
    purpose,
    ...(agentPurpose(purpose) && opts.worker ? { worker: opts.worker } : {}),
    projectId: project.id,
    featureId: feature.id,
    branch,
    previousBranch,
    detachedWorktree,
    devConfigured: !!project.devCommand,
    // A review drive improvises its own setup; only the human's lands on a scenario.
    ...(purpose === 'human' && opts.scenario ? { pendingScenario: opts.scenario } : {}),
  }
  drives.set(project.id, driving)

  emit(ctx, feature.id, {
    type: 'testdrive.started',
    message:
      purpose === 'review'
        ? `review agent driving ${branch} (was on ${previousBranch})`
        : purpose === 'lead'
          ? `the feature's lead driving ${branch} (was on ${previousBranch})`
          : `test driving ${branch} (was on ${previousBranch})`,
    data: {
      branch,
      previousBranch,
      purpose,
      // Kept so a drive a restart cut off still names its worker.
      ...(driving.worker ? { workerId: driving.worker.id, workerLabel: driving.worker.label } : {}),
    },
  })

  // Bring the project's environment up before the dev server, so the dev
  // command starts against services that exist. What that means is the
  // project's business — we hand it the drive's identity, run its string and
  // report the exit code.
  const identity: DriveIdentity = { slug: feature.slug, branch, featureId: feature.id }
  const setup = await runDriveHookStep(
    ctx,
    scope,
    project.repoPath,
    'setup',
    project.driveSetupCommand,
    driveProcessEnv(driveIdentityEnv(identity, driving.pendingScenario)),
  )
  holdSetupJob(driving, setup)

  // Whatever the setup script computed — ports, database names, a compose
  // project name — comes back through `.runcastle/drive.env`, and the dev pane
  // gets it verbatim. Read even after a failing hook: a script that wrote the
  // file before dying still described the world the stop hook has to tear down.
  const fileVars = readDriveEnvFile(project.repoPath)
  const envKeys = Object.keys(fileVars)
  emitDriveEnv(ctx, scope, envKeys)
  const driveEnv = driveOverlay(identity, fileVars)
  // Both outlive the click that produced them, on the drive itself: the review
  // panel reads the failure for the rest of the drive, and a drive-fix session
  // is briefed with what this drive actually ran with.
  driving.envKeys = envKeys
  driving.envOverlay = fileVars
  if (setup?.failure) driving.hookFailure = setup.failure

  // Best-effort: spawn the dev command in a drive-owned embedded PTY pane and
  // sniff its localhost URL for the "Open app" link. A spawn failure never fails
  // the drive (startDevPane emits its own event and returns undefined). Started
  // even after a failed setup hook — the pane is where the user debugs it, and
  // withholding it removes the tool at the moment they need it.
  if (project.devCommand) {
    const devPaneId = startDevPane({
      ctx,
      scope,
      repoPath: project.repoPath,
      devCommand: project.devCommand,
      env: driveEnv,
      onUrl: (url) => recordDriveUrl(ctx, project.id, feature.id, url),
    })
    if (devPaneId) driving.devPaneId = devPaneId
  }

  return { ok: true, branch, ...(setup?.failure ? { hookFailure: setup.failure } : {}) }
}

// --- review drive -----------------------------------------------------------

/**
 * What one `reviewDrive` action reports back to the review agent. The refusal
 * fields are {@link DriveDenial}'s, carried across this boundary unchanged —
 * `ok` is false exactly when `deniedReason` is set.
 */
export interface ReviewDriveResult extends DriveDenial {
  ok: boolean
  action: 'start' | 'status' | 'stop'
  /**
   * The live drive — branch, dev pane, and the `devUrl` sniffed from the dev
   * server's output — or null once it has stopped. The URL is what the agent
   * points its browser at, and it appears on `status` rather than `start`
   * because the dev server has to print it first.
   */
  drive: DriveInfo | null
  /** The drive hook that ran and failed, when one did (setup on `start`, stop on `stop`). */
  hookFailure?: DriveHookFailure
}

/**
 * The review drive: the real feature test drive, started by a review ticket
 * instead of a human (improve-workflow decisions 3, 4).
 *
 * Same machinery as {@link testDrive} — the same checkout switch of the real
 * repo, the same `driveEnv`/setup/dev-pane sequence — because review must
 * exercise the merged branch the human is about to be asked to ship, not a
 * re-enactment of it. Only the run denial is carved out (see the start path).
 *
 * Three actions, because the drive outlives the call that starts it: `start`
 * brings the branch and its dev server up, `status` answers "is there a URL yet"
 * while the agent drives, and `stop` puts the checkout back. Contention is never
 * waited on HERE — the server queues nothing — but a refused start says which
 * kind it is (`deniedCode`, `retriable`), so the agent can poll a held slot out
 * itself instead of downgrading to a repo-only review.
 */
export async function reviewDrive(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  action: 'start' | 'status' | 'stop',
  /** On `start`: the Review worker taking the slot, which the drive then names. */
  worker?: DriveWorker,
): Promise<ReviewDriveResult> {
  if (action === 'start') return startReviewDrive(ctx, project, feature, worker)

  // Only this feature's own review drive is the agent's to look at or end. The
  // human's drive holding the slot is somebody else's — and the human's Stop in
  // the UI remains able to end a review drive, which is how the slot is
  // reclaimed if a review agent dies still holding it.
  if (!reviewDriveFor(project.id, feature.id)) {
    return { ok: false, action, deniedReason: DENY_NO_REVIEW_DRIVE, drive: null }
  }
  if (action === 'status') return { ok: true, action: 'status', drive: activeDriveInfo(project.id) }

  const stop = await testDrive(ctx, project, feature, 'stop')
  return {
    ok: stop.ok,
    action: 'stop',
    ...driveDenialOf(stop),
    drive: activeDriveInfo(project.id),
    ...(stop.hookFailure ? { hookFailure: stop.hookFailure } : {}),
  }
}

/** True while THIS feature's review drive holds its project's slot. */
export function reviewDriveFor(projectId: string, featureId: string): boolean {
  const state = driveOf(projectId)
  return state?.kind === 'feature' && state.purpose === 'review' && state.featureId === featureId
}

/**
 * Stop the project's live review drive, if there still is one. The burner's
 * `finally` path: a no-op when the agent already stopped what it started, which
 * is the ordinary case. Another project's review drive is never touched.
 */
export async function releaseReviewDrive(projectId: string): Promise<void> {
  const release = reviewDriveReleases.get(projectId)
  if (!release) return
  await release()
}

// --- the lead's drive (features-set-up-scenarios-themselves decision 5) -------

/** What one `leadDrive` action reports back to the feature's lead: the review drive's shape. */
export type LeadDriveResult = ReviewDriveResult

const DENY_NO_LEAD_DRIVE = "No drive of this feature is held by its lead — feature_drive({ action: 'start' }) first"

/**
 * The feature lead's drive: the same real test drive of the feature branch as
 * the review's ({@link reviewDrive}), held under its own purpose so neither
 * side's checks mistake one for the other. It names the lead as its holder, and
 * the human's Stop ends it like any drive. A held slot is a retriable refusal.
 */
export async function leadDrive(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  action: 'start' | 'status' | 'stop',
  /** On `start`: the lead's session taking the slot, which the drive then names. */
  holder?: DriveWorker,
): Promise<LeadDriveResult> {
  if (action === 'start') {
    let start: TestDriveResult
    try {
      start = await testDrive(ctx, project, feature, 'start', 'lead', holder ? { worker: holder } : {})
    } catch (e) {
      if (leadDriveFor(project.id, feature.id)) await testDrive(ctx, project, feature, 'stop')
      throw e
    }
    return {
      ok: start.ok,
      action: 'start',
      ...driveDenialOf(start),
      drive: activeDriveInfo(project.id),
      ...(start.hookFailure ? { hookFailure: start.hookFailure } : {}),
    }
  }
  if (!leadDriveFor(project.id, feature.id)) {
    return { ok: false, action, deniedReason: DENY_NO_LEAD_DRIVE, drive: null }
  }
  if (action === 'status') return { ok: true, action: 'status', drive: activeDriveInfo(project.id) }
  const stop = await testDrive(ctx, project, feature, 'stop')
  return {
    ok: stop.ok,
    action: 'stop',
    ...driveDenialOf(stop),
    drive: activeDriveInfo(project.id),
    ...(stop.hookFailure ? { hookFailure: stop.hookFailure } : {}),
  }
}

/** True while THIS feature's lead holds its project's drive slot. */
export function leadDriveFor(projectId: string, featureId: string): boolean {
  const state = driveOf(projectId)
  return state?.kind === 'feature' && state.purpose === 'lead' && state.featureId === featureId
}

/**
 * Give back the drive a lead's session holds when that session ends, as a
 * review's drive goes back when its worker ends. A no-op unless the slot is a
 * lead drive held by exactly this session.
 */
export async function releaseLeadDrive(ctx: AppCtx, sessionId: string, featureId: string): Promise<void> {
  const feature = tryGetFeature(ctx, featureId)
  if (!feature) return
  const project = getProjectById(ctx, feature.projectId)
  if (!project) return
  const state = driveOf(project.id)
  if (state?.kind !== 'feature' || state.purpose !== 'lead' || state.featureId !== featureId) return
  if (state.worker?.id !== sessionId) return
  await testDrive(ctx, project, feature, 'stop')
}

/**
 * The start half. Everything a human drive's start does, minus the active-run
 * denial (the run asking for the drive is the review ticket's own) — and with
 * the slot released again if anything after the checkout switch throws, so a
 * failed start never strands the human on the feature branch.
 */
async function startReviewDrive(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  worker: DriveWorker | undefined,
): Promise<ReviewDriveResult> {
  let start: TestDriveResult
  try {
    start = await testDrive(ctx, project, feature, 'start', 'review', worker ? { worker } : {})
  } catch (e) {
    if (reviewDriveFor(project.id, feature.id)) await testDrive(ctx, project, feature, 'stop')
    throw e
  }
  // The slot is now the review's; remember how to give it back (see
  // `reviewDriveReleases`). A denied start took no slot and gets no releaser.
  if (reviewDriveFor(project.id, feature.id)) {
    reviewDriveReleases.set(project.id, () => reviewDrive(ctx, project, feature, 'stop'))
  }
  return {
    ok: start.ok,
    action: 'start',
    ...driveDenialOf(start),
    drive: activeDriveInfo(project.id),
    ...(start.hookFailure ? { hookFailure: start.hookFailure } : {}),
  }
}

// --- preparation dry-run drive ----------------------------------------------

/**
 * The reserved slug a dry run takes its identity from (decision 5), so
 * `RUNCASTLE_ID` is `prep_dry_run` and the temp database a setup script derives
 * from it says what left it. Deliberately fixed: a retry wanting the same name
 * is the point — a leftover database from a failed teardown makes `createdb`
 * fail loudly, which is the "make sure it is new" check enforced by the
 * machinery itself.
 */
const DRY_RUN_SLUG = 'prep-dry-run'

/** A hook as the dry-run result reports it — the tail is what the agent debugs from. */
export interface DryRunHookReport {
  /** The hook's setting ("Before a test drive"); never the command's text. */
  setting: string
  ok: boolean
  exitCode: number | null
  timedOut: boolean
  /** Trailing lines of the command's own output (tail-limited and masked by the runner). */
  output: string
}

/** What one `dryRunDrive` action observed, as the MCP tool hands it to the agent. */
export interface DryRunResult {
  ok: boolean
  action: 'start' | 'status' | 'stop'
  /** Why the action was refused. `ok` is false exactly when this is set. */
  deniedReason?: string
  /** The synthetic identity the run renders under (decision 5). */
  identity?: DriveIdentity
  /** NAMES of the variables the setup script wrote to `.runcastle/drive.env` —
   *  never their values, which can hold connection strings with credentials. */
  envKeys?: string[]
  setup?: DryRunHookReport
  teardown?: DryRunHookReport
  /** Whether the project has a `devCommand` for this run to start at all. */
  devConfigured?: boolean
  /** Whether the dev pane spawned and its process is still alive. */
  devPaneLive?: boolean
  /** The sniffed localhost URL, once the dev server has printed one. */
  devUrl?: string
  /** Whether that URL answers HTTP yet — the agent's view of "Open app" being
   *  live, absent until there is a URL to poll at all. */
  devReady?: boolean
  /** `stop` only: the drive-loop keys this pass stamped verified — `[]` on a
   *  failed pass, because verification is all-or-nothing (decision 3). */
  verified?: PreparedKey[]
  /** `stop` only: the observable that failed, when nothing was stamped. */
  failure?: string
}

type DryRunState = Extract<DriveState, { kind: 'dryRun' }>

/**
 * The preparation dry-run drive: the real drive machinery, run under a synthetic
 * identity so a prep session can prove the keys it just recorded (decision 1).
 *
 * Everything a feature drive does except the branch switch — there is no feature
 * and no branch to move to, so the repo stays exactly where it is. It takes the
 * project's drive slot (decision 9), which is what makes it mutually exclusive
 * with feature drives and visible to the UI as a stoppable active drive.
 *
 * Three actions, because the flow has a hole in the middle by design: `start`
 * brings the environment up, `status` answers "is it up yet" while the agent
 * does the stack-aware checks the server refuses to model, and `stop` tears it
 * down and rules on what the machinery saw.
 */
export async function dryRunDrive(
  ctx: AppCtx,
  project: Project,
  action: 'start' | 'status' | 'stop',
): Promise<DryRunResult> {
  if (action === 'start') return startDryRun(ctx, project)

  const state = driveOf(project.id)
  if (state?.kind !== 'dryRun') {
    return { ok: false, action, deniedReason: DENY_NO_DRY_RUN }
  }
  if (action === 'status') return { ok: true, action, ...liveFields(state) }
  return stopDryRun(ctx, project, state)
}

/**
 * The start half: render the environment, bring the project up, spawn the dev
 * pane. No checkout, no worktree detach — a dry run proves the environment, and
 * moving someone's checkout to prove it would be a worse trade than not proving
 * it at all.
 */
async function startDryRun(ctx: AppCtx, project: Project): Promise<DryRunResult> {
  const held = driveOf(project.id)
  if (held) {
    return { ok: false, action: 'start', deniedReason: slotHeldReason(held) }
  }

  const scope: EmitScope = { projectId: project.id }
  const branch = (await git(project.repoPath).revparse(['--abbrev-ref', 'HEAD'])).trim()
  const identity: DriveIdentity = { slug: DRY_RUN_SLUG, branch }

  emitProject(ctx, project.id, {
    type: 'prep.dryrun.started',
    message: `preparation dry-run drive on ${branch} as \`${DRY_RUN_SLUG}\``,
    data: { branch, slug: DRY_RUN_SLUG },
  })

  const state: DryRunState = {
    kind: 'dryRun',
    projectId: project.id,
    branch,
    devConfigured: !!project.devCommand,
    observed: {},
  }
  drives.set(project.id, state)

  const setup = await runDriveHookStep(
    ctx,
    scope,
    project.repoPath,
    'setup',
    project.driveSetupCommand,
    driveProcessEnv(driveIdentityEnv(identity)),
  )
  holdSetupJob(state, setup)
  state.observed.setupOk = setup?.result.ok

  const fileVars = readDriveEnvFile(project.repoPath)
  const keys = Object.keys(fileVars)
  emitDriveEnv(ctx, scope, keys)
  const env = driveOverlay(identity, fileVars)

  // Same best-effort spawn a feature drive does: a failed spawn emits its own
  // event and leaves `devPaneId` unset, which is the observable `devCommand`
  // then fails on at stop.
  if (project.devCommand) {
    const devPaneId = startDevPane({
      ctx,
      scope,
      repoPath: project.repoPath,
      devCommand: project.devCommand,
      env,
      onUrl: (url) => recordDryRunUrl(ctx, project.id, url),
    })
    if (devPaneId) state.devPaneId = devPaneId
  }

  return {
    ok: true,
    action: 'start',
    envKeys: keys,
    ...(setup ? { setup: hookReport(setup, 'setup') } : {}),
    ...liveFields(state),
  }
}

/**
 * The stop half: free the port, tear the environment down, then rule on the
 * whole run.
 *
 * The ruling is the point of the feature. It reads ONLY what the machinery
 * observed — never the agent's own account of it — and stamps all-or-nothing
 * (decision 3), so a run that failed one observable leaves every key exactly as
 * unverified as it was.
 */
async function stopDryRun(
  ctx: AppCtx,
  project: Project,
  state: DryRunState,
): Promise<DryRunResult> {
  const scope: EmitScope = { projectId: project.id }
  // As a feature drive does: no poll survives the drive it was watching.
  state.readyPoll?.abort()
  // The pane dies first so the dev server has released its port by the time the
  // stop hook goes looking for the things it has to drop.
  if (state.devPaneId) await stopDevPane(state.devPaneId)

  const teardown = await runDriveHookStep(
    ctx,
    scope,
    project.repoPath,
    'teardown',
    project.driveStopCommand,
    driveOverlay({ slug: DRY_RUN_SLUG, branch: state.branch }, readDriveEnvFile(project.repoPath)),
  )
  state.observed.teardownOk = teardown?.result.ok
  await state.setupJob?.kill()
  // As a feature drive does: the file belongs to the drive, not to the repo.
  rmSync(driveEnvFilePath(project.repoPath), { force: true })
  drives.delete(project.id)

  emitProject(ctx, project.id, {
    type: 'prep.dryrun.stopped',
    message: `preparation dry-run drive stopped on ${state.branch}`,
    data: { branch: state.branch },
  })

  const { participating, failure } = dryRunVerdict(project, state)
  if (!failure && participating.length > 0) {
    const sha = (await headSha(project.repoPath, await detectMainBranch(project.repoPath))) ?? null
    markVerified(ctx, project.id, participating, sha)
    emitProject(ctx, project.id, {
      type: 'prep.dryrun.verified',
      message: `dry-run drive verified ${participating.join(', ')}`,
      data: { keys: participating, sha },
    })
  }

  return {
    ok: true,
    action: 'stop',
    identity: { slug: DRY_RUN_SLUG, branch: state.branch },
    ...(teardown ? { teardown: hookReport(teardown, 'teardown') } : {}),
    verified: failure ? [] : participating,
    ...(failure ? { failure } : {}),
  }
}

/**
 * Record the dry run's first sniffed localhost URL — the observable `devCommand`
 * is verified by. Spawning is too weak on its own: a server that crashes on boot
 * still spawns, and the URL is what "Open app" actually depends on. Readiness is
 * polled from here exactly as a feature drive polls it, so the prep agent's
 * `status` reads the same state the human's drive panel does.
 */
export function recordDryRunUrl(ctx: AppCtx, projectId: string, url: string): void {
  const state = driveOf(projectId)
  if (state?.kind !== 'dryRun' || state.devUrl) return
  state.devUrl = url
  emitProject(ctx, projectId, {
    type: 'prep.dryrun.url',
    message: `dry-run dev server printed ${url} — waiting for it to answer`,
    data: { url },
  })
  watchAppReadiness(ctx, projectId, { projectId }, url, 'prep.dryrun')
}

/**
 * Which drive-loop keys this run PARTICIPATED in, and the first observable that
 * failed. A key with no value is simply not part of the run (decision 2), which
 * is why a project with no `devCommand` can still pass cleanly on setup + stop.
 */
function dryRunVerdict(
  project: Project,
  state: DryRunState,
): { participating: PreparedKey[]; failure?: string } {
  const participating: PreparedKey[] = []
  let failure: string | undefined
  for (const key of DRIVE_LOOP_KEYS) {
    if (!project[key]?.trim()) continue
    participating.push(key)
    failure ??= observableFailure(key, state)
  }
  return { participating, ...(failure ? { failure } : {}) }
}

/** Why `key`'s one observable did not pass on this run, or `undefined` when it did. */
function observableFailure(
  key: (typeof DRIVE_LOOP_KEYS)[number],
  state: DryRunState,
): string | undefined {
  const { setupOk, teardownOk } = state.observed
  switch (key) {
    case 'driveSetupCommand':
      return setupOk ? undefined : 'driveSetupCommand did not exit 0'
    case 'devCommand':
      if (!state.devPaneId) return 'devCommand never spawned a dev pane'
      return state.devUrl
        ? undefined
        : 'devCommand spawned but printed no localhost URL — "Open app" depends on one'
    case 'driveStopCommand':
      return teardownOk ? undefined : 'driveStopCommand did not exit 0'
  }
}

/** The live half of a dry run's report, shared by every action that has one. */
function liveFields(
  state: DryRunState,
): Pick<DryRunResult, 'identity' | 'devConfigured' | 'devPaneLive' | 'devUrl' | 'devReady'> {
  return {
    identity: { slug: DRY_RUN_SLUG, branch: state.branch },
    devConfigured: state.devConfigured,
    devPaneLive: !!state.devPaneId && devPaneLive(state.devPaneId),
    ...(state.devUrl ? { devUrl: state.devUrl, devReady: state.devReadiness === 'ready' } : {}),
  }
}

function hookReport(run: DriveHookRun, phase: 'setup' | 'teardown'): DryRunHookReport {
  const { ok, exitCode, timedOut, output } = run.result
  return { setting: DRIVE_HOOK_SETTING[phase], ok, exitCode, timedOut, output }
}

// --- project drive ----------------------------------------------------------

/**
 * The fixed identity every project drive runs under (project-level-test-drive
 * decision 8), so `RUNCASTLE_ID` is `project_drive`. Stable across drives on
 * purpose: driving main is ongoing use of the app, so what one drive built is
 * there for the next — and it is never `prep-dry-run`, whose proof runs would
 * otherwise trample the same database.
 */
const PROJECT_DRIVE_SLUG = 'project-drive'

const DENY_NO_PROJECT_DRIVE = 'No project drive is running for this project'

type ProjectDriveState = Extract<DriveState, { kind: 'project' }>

/**
 * The project drive: the project's checkout driven exactly as it is — whatever
 * branch HEAD is on, uncommitted edits included (decision 3).
 *
 * Shaped on the preparation dry run, which already drives the current HEAD:
 * no checkout, no worktree detach, no dirty-tree guard, and so no branch to
 * restore and no database drift to detect on `stop`. It holds its project's
 * drive slot like any other drive; nothing preempts it (decision 9).
 */
export async function projectDrive(
  ctx: AppCtx,
  project: Project,
  action: 'start' | 'stop',
  opts: DriveStartOptions = {},
): Promise<TestDriveResult> {
  const held = driveOf(project.id)
  if (action === 'stop') {
    if (held?.kind !== 'project') return { ok: false, deniedReason: DENY_NO_PROJECT_DRIVE }
    const result = await stopProjectDrive(ctx, project, held)
    await notifyDriveEnded({ projectId: project.id, featureId: null, branch: held.branch, carriedChanges: [], retry: false })
    return result
  }

  if (held) return deniedStart(slotHeldReason(held), 'slot_held')

  const scope: EmitScope = { projectId: project.id }
  const g = git(project.repoPath)
  // An epic drive (decision 12): the epic's branch tip, detached in the human's
  // checkout, which goes back where it was on stop. Refused over uncommitted
  // files, as a feature drive is: they would ride along into the drive.
  let previousBranch: string | undefined
  if (opts.epicBranch) {
    const dirty = await dirtyPaths(g)
    if (dirty.length > 0) return deniedStart(DENY_DIRTY, 'dirty', dirty)
    const head = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
    previousBranch = head === 'HEAD' ? (await g.revparse(['HEAD'])).trim() : head
    await g.raw(['checkout', '--detach', opts.epicBranch])
  }
  const branch = opts.epicBranch ?? (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  const sha = (await g.revparse(['--short', 'HEAD'])).trim()
  const commit = (await dirtyPaths(g)).length > 0 ? `${sha}+dirty` : sha
  const identity: DriveIdentity = { slug: PROJECT_DRIVE_SLUG, branch }

  const state: ProjectDriveState = {
    kind: 'project',
    projectId: project.id,
    branch,
    commit,
    startedAt: Date.now(),
    devConfigured: !!project.devCommand,
    ...(opts.scenario ? { pendingScenario: opts.scenario } : {}),
    ...(previousBranch ? { previousBranch } : {}),
  }
  drives.set(project.id, state)

  emitProject(ctx, project.id, {
    type: 'projectdrive.started',
    message: `project drive of ${branch} @ ${commit} as \`${PROJECT_DRIVE_SLUG}\``,
    data: { branch, commit, slug: PROJECT_DRIVE_SLUG, ...(previousBranch ? { previousBranch, epic: true } : {}) },
  })

  const setup = await runDriveHookStep(
    ctx,
    scope,
    project.repoPath,
    'setup',
    project.driveSetupCommand,
    driveProcessEnv(driveIdentityEnv(identity, state.pendingScenario)),
  )
  holdSetupJob(state, setup)

  // As a feature drive does: read even after a failing hook, and keep both the
  // failure and the key names on the drive for as long as it lives.
  const fileVars = readDriveEnvFile(project.repoPath)
  const envKeys = Object.keys(fileVars)
  emitDriveEnv(ctx, scope, envKeys)
  state.envKeys = envKeys
  state.envOverlay = fileVars
  if (setup?.failure) state.hookFailure = setup.failure

  if (project.devCommand) {
    const devPaneId = startDevPane({
      ctx,
      scope,
      repoPath: project.repoPath,
      devCommand: project.devCommand,
      env: driveOverlay(identity, fileVars),
      onUrl: (url) => recordProjectDriveUrl(ctx, project.id, url),
    })
    if (devPaneId) state.devPaneId = devPaneId
  }

  return { ok: true, branch, ...(setup?.failure ? { hookFailure: setup.failure } : {}) }
}

/** The stop half: free the port, tear the environment down, free the slot. */
async function stopProjectDrive(
  ctx: AppCtx,
  project: Project,
  state: ProjectDriveState,
): Promise<TestDriveResult> {
  state.readyPoll?.abort()
  if (state.devPaneId) await stopDevPane(state.devPaneId)

  const teardown = await runDriveHookStep(
    ctx,
    { projectId: project.id },
    project.repoPath,
    'teardown',
    project.driveStopCommand,
    driveOverlay({ slug: PROJECT_DRIVE_SLUG, branch: state.branch }, readDriveEnvFile(project.repoPath)),
  )
  await state.setupJob?.kill()
  rmSync(driveEnvFilePath(project.repoPath), { force: true })
  // An epic drive puts the human's checkout back where it was (best-effort: the drive is over either way).
  if (state.previousBranch) {
    const g = git(project.repoPath)
    try {
      if (/^[0-9a-f]{40}$/.test(state.previousBranch)) await g.raw(['checkout', '--detach', state.previousBranch])
      else await g.checkout(state.previousBranch)
    } catch {
      // left on the epic's commit; the human's branch is untouched
    }
  }
  drives.delete(project.id)

  emitProject(ctx, project.id, {
    type: 'projectdrive.stopped',
    message: `project drive of ${state.branch} stopped`,
    data: { branch: state.branch, commit: state.commit },
  })

  return {
    ok: true,
    branch: state.branch,
    ...(teardown?.failure ? { hookFailure: teardown.failure } : {}),
  }
}

/** Record the project drive's first sniffed URL and start its readiness poll. */
function recordProjectDriveUrl(ctx: AppCtx, projectId: string, url: string): void {
  const state = driveOf(projectId)
  if (state?.kind !== 'project' || state.devUrl) return
  state.devUrl = url
  emitProject(ctx, projectId, {
    type: 'projectdrive.url',
    message: `project drive dev server printed ${url} — waiting for it to answer`,
    data: { url },
  })
  watchAppReadiness(ctx, projectId, { projectId }, url, 'projectdrive')
}

// --- drive scenarios ----------------------------------------------------------

/** What a human feature drive or a project drive may be started with. */
export interface DriveStartOptions {
  /** A scenario file to run once the app answers (drive-scenarios decision 7). */
  scenario?: string
  /** On `stop`: this is `retry_drive`'s stop-and-start, which does not end the drive's workers. */
  retry?: boolean
  /** On a review drive's `start`: the Review worker taking the slot (triage-batch decision 5). */
  worker?: DriveWorker
  /**
   * On a project drive's `start` from an epic's page: the epic's branch, driven
   * detached in the human's checkout (an-epic-has-its-own-branch decision 12),
   * since the epic's folder holds the branch itself.
   */
  epicBranch?: string
}

/** The worker driving an agent's drive: its id, to open its chat, and its label, to name it. */
export interface DriveWorker {
  id: string
  label: string
}

const DENY_NO_SCENARIO_DRIVE = 'No test drive or project drive is running for this project'
const DENY_APP_NOT_READY = 'The app is not answering yet — a scenario runs once Open app is live'
const DENY_SCENARIO_RUNNING = 'A scenario is already running on this drive — wait for it to land'

/** Why a scenario failed, in the words the timeline shows. */
function describeScenarioFailure(failure: ScenarioFailure): string {
  switch (failure.reason) {
    case 'exit':
      return `exited ${failure.exitCode ?? 'without a code'}`
    case 'no-entry-url':
      return 'printed no ENTRY_URL'
    case 'timeout':
      return 'timed out'
    case 'no-runner':
      return 'no scenario runner is set'
  }
}

/**
 * Run one scenario against the project's live human or project drive, with no
 * restart (drive-scenarios decision 7): the drive's identity plus its
 * `drive.env` values plus a fresh `RUNCASTLE_SCENARIO_RUN`, in the drive's
 * checkout. The drive records the run as it goes — running with live output,
 * then landed (entry URL + a fresh landing id) or failed — and each status
 * change emits at the drive's scope so the stream invalidates `driveInfo`. A
 * failure leaves the drive exactly as it was. Refused, never queued, when there
 * is no such drive, the app does not answer yet, or a run is in progress.
 */
export async function runScenarioOnDrive(
  ctx: AppCtx,
  projectId: string,
  file: string,
  opts: ScenarioDriveOptions = {},
): Promise<ScenarioRunResult | ScenarioDenial> {
  const started = startScenarioOnDrive(ctx, projectId, file, opts)
  return started.ok ? started.result : started
}

/** Which drives a scenario may run against beyond the human and project drives. */
export interface ScenarioDriveOptions {
  /**
   * Admit a feature's review drive too (drive-scenarios decision 12). Only the
   * review agent's `review_drive` passes it; the human's surfaces never drive a
   * review drive.
   */
  allowReview?: boolean
  /** Admit the feature lead's drive too: only the lead's `feature_drive` passes it. */
  allowLead?: boolean
}

/** A scenario run refused before it started; nothing about the drive changed. */
export interface ScenarioDenial {
  ok: false
  denied: string
}

/**
 * {@link runScenarioOnDrive}'s start half, synchronous so a caller that does
 * not wait for the landing (the fire-and-forget mutation) still hears a
 * refusal: every guard runs, and the run is marked in progress, before this
 * returns.
 */
export function startScenarioOnDrive(
  ctx: AppCtx,
  projectId: string,
  file: string,
  opts: ScenarioDriveOptions = {},
): ScenarioDenial | { ok: true; result: Promise<ScenarioRunResult> } {
  if (!isScenarioPath(file)) return { ok: false, denied: `${file} is not a scenario under .runcastle/scenarios/` }
  const state = driveOf(projectId)
  const admitted =
    state?.kind === 'feature' && state.purpose === 'review'
      ? opts.allowReview === true
      : state?.kind === 'feature' && state.purpose === 'lead'
        ? opts.allowLead === true
        : true
  if (!state || state.kind === 'dryRun' || !admitted) {
    return { ok: false, denied: DENY_NO_SCENARIO_DRIVE }
  }
  const project = getProjectById(ctx, projectId)
  if (!project) return { ok: false, denied: DENY_NO_SCENARIO_DRIVE }
  if (state.devReadiness !== 'ready' || !state.devUrl) return { ok: false, denied: DENY_APP_NOT_READY }
  if (state.scenarioRunning) return { ok: false, denied: DENY_SCENARIO_RUNNING }

  const driven = scenarioDriveScope(ctx, state)
  if (!driven) return { ok: false, denied: DENY_NO_SCENARIO_DRIVE }
  const { scope, identity } = driven

  const name = scenarioName(file)
  const driveUrl = state.devUrl
  state.scenarioRunning = true
  state.scenario = { file, name, status: 'running', output: '' }
  emitScoped(ctx, scope, { type: 'scenario.started', message: `running ${name}`, data: { file } })

  const result = runScenario({
    runner: project.scenarioRunner,
    file,
    cwd: project.repoPath,
    env: { ...driveIdentityEnv(identity), ...state.envOverlay },
    driveUrl,
    onOutput: (tail) => {
      if (state.scenario?.status === 'running') state.scenario.output = tail
    },
  }).then((outcome) => {
    state.scenarioRunning = false
    // A drive stopped (or replaced) mid-run has nothing left to land on.
    if (driveOf(projectId) === state) {
      recordScenarioOutcome(ctx, state, scope, file, outcome, { repoPath: project.repoPath, driveUrl })
    }
    return outcome
  })
  return { ok: true, result }
}

/** Where a scenario drive emits and who it runs as, or null if its feature is gone. */
function scenarioDriveScope(
  ctx: AppCtx,
  state: Extract<DriveState, { kind: 'feature' | 'project' }>,
): { scope: EmitScope; identity: DriveIdentity } | null {
  if (state.kind === 'project') {
    return { scope: { projectId: state.projectId }, identity: { slug: PROJECT_DRIVE_SLUG, branch: state.branch } }
  }
  const feature = tryGetFeature(ctx, state.featureId)
  if (!feature) return null
  return { scope: { featureId: state.featureId }, identity: { slug: feature.slug, branch: state.branch, featureId: state.featureId } }
}

/**
 * The environment a scenario on the project's live human or project drive runs
 * with — the `RUNCASTLE_*` identity and the `drive.env` values — for the
 * scenario session's briefing. Server-only: `driveInfo` carries names, never
 * values. Null when no such drive is live.
 */
export function scenarioDriveEnv(
  ctx: AppCtx,
  projectId: string,
): { identity: Record<string, string>; envOverlay: Record<string, string> } | null {
  const state = driveOf(projectId)
  if (!state || state.kind === 'dryRun') return null
  const driven = scenarioDriveScope(ctx, state)
  if (!driven) return null
  return { identity: driveIdentityEnv(driven.identity), envOverlay: { ...state.envOverlay } }
}

/**
 * A landed scenario's API call (drive-scenarios decision 10): its `.http`
 * sibling read from the drive checkout — the chat commits before landing, so
 * the checkout holds it — filled with this run's token, run id and the drive
 * URL. Nothing when there is no sibling; a request that will not parse or
 * resolve is reported as `callError`, never a failed landing. Only the `.http`
 * is read, never the scenario itself.
 */
function scenarioCall(
  file: string,
  result: Extract<ScenarioRunResult, { ok: true }>,
  drive: { repoPath: string; driveUrl: string },
): Pick<DriveScenario, 'call' | 'callError'> {
  const callPath = join(drive.repoPath, ...callFileOf(file).split('/'))
  if (!existsSync(callPath)) return {}
  try {
    const parsed = parseHttpRequest(readFileSync(callPath, 'utf8'))
    if (!parsed.ok) return { callError: parsed.error }
    return {
      call: fillHttpRequest(parsed.request, {
        ...(result.token !== undefined ? { token: result.token } : {}),
        run: result.run,
        driveUrl: drive.driveUrl,
      }),
    }
  } catch (err) {
    return { callError: err instanceof Error ? err.message : String(err) }
  }
}

/** Record a finished run on its drive, and say so at the drive's scope. */
function recordScenarioOutcome(
  ctx: AppCtx,
  state: ScenarioDriveFields,
  scope: EmitScope,
  file: string,
  result: ScenarioRunResult,
  drive: { repoPath: string; driveUrl: string },
): void {
  const name = scenarioName(file)
  if (result.ok) {
    state.scenario = {
      file,
      name,
      status: 'landed',
      entryUrl: result.entryUrl,
      landingId: newId('land'),
      run: result.run,
      ...(result.token !== undefined ? { token: result.token } : {}),
      ...scenarioCall(file, result, drive),
    }
    emitScoped(ctx, scope, {
      type: 'scenario.landed',
      message: `landed on ${name} at ${result.entryUrl}`,
      data: { file, entryUrl: result.entryUrl },
    })
  } else {
    state.scenario = { file, name, status: 'failed', failure: result.failure }
    emitScoped(ctx, scope, {
      type: 'scenario.failed',
      message: `scenario ${name} failed — ${describeScenarioFailure(result.failure)}`,
      data: { file, reason: result.failure.reason, exitCode: result.failure.exitCode ?? null },
    })
  }
}

/**
 * Dock (or undock, with `undefined`) the `scenario` session beside the
 * project's live drive. A no-op when no human or project drive is live; the
 * attachment ends with the drive.
 */
export function attachScenarioSession(projectId: string, sessionId: string | undefined): void {
  const state = driveOf(projectId)
  if (!state || state.kind === 'dryRun') return
  state.scenarioSessionId = sessionId
}

/**
 * The scenarios a drive can land on: a feature's (`feature/<slug>`, own ones
 * against its base, with what its latest ready handed over joined on) or, with
 * no feature, the project's checked-out `HEAD`. `runnerConfigured` says whether
 * any of them can run at all.
 */
export async function listDriveScenarios(
  ctx: AppCtx,
  projectId: string,
  featureId?: string,
): Promise<{ runnerConfigured: boolean; scenarios: ScenarioEntry[]; handedAtReady: boolean }> {
  const project = getProjectById(ctx, projectId)
  if (!project) throw new InvalidInputError(`unknown project ${projectId}`)
  if (featureId === undefined) {
    return {
      runnerConfigured: isScenarioRunnerSet(project.scenarioRunner),
      scenarios: await listScenarios(project.repoPath, { ref: 'HEAD' }),
      handedAtReady: false,
    }
  }
  const feature = tryGetFeature(ctx, featureId)
  if (!feature || feature.projectId !== projectId) {
    throw new InvalidInputError(`unknown feature ${featureId}`)
  }
  const { runnerConfigured, scenarios } = await listFeatureScenarios(project, feature)
  return { runnerConfigured, ...withHanded(scenarios, latestReadyScenarios(ctx, featureId)) }
}

/**
 * Where the setup script hands its computed variables back to the server. Built
 * with `node:path` rather than concatenated, like every other path here.
 */
function driveEnvFilePath(repoPath: string): string {
  return join(repoPath, '.runcastle', 'drive.env')
}

/**
 * The variables the setup script wrote, or `{}` when it wrote none.
 *
 * Read leniently and never fatally: a project whose setup needs no variables is
 * the ordinary case, and a drive that died on an unreadable scratch file would
 * be a worse outcome than one that simply runs without the overlay.
 */
function readDriveEnvFile(repoPath: string): Record<string, string> {
  const file = driveEnvFilePath(repoPath)
  if (!existsSync(file)) return {}
  try {
    return parseEnvFile(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

/**
 * The environment the dev pane and the stop hook run with: the drive's identity
 * plus whatever the setup script computed, overlaid on the inherited
 * environment. The setup script's values win over the identity it was handed —
 * a script that recomputes one is entitled to its own answer.
 */
function driveOverlay(
  identity: DriveIdentity,
  fileVars: Record<string, string>,
): NodeJS.ProcessEnv {
  return driveProcessEnv({ ...driveIdentityEnv(identity), ...fileVars })
}

/** Record WHICH variables the setup script handed back, once per drive. */
function emitDriveEnv(ctx: AppCtx, scope: EmitScope, keys: string[]): void {
  if (keys.length === 0) return
  emitScoped(ctx, scope, {
    type: 'testdrive.env',
    message: describeDriveEnv(keys),
    // Values can hold credentials; the timeline records WHICH vars, not what.
    data: { keys },
  })
}

/** One hook step that actually ran: what it did, and the failure a drive reports. */
interface DriveHookRun {
  command: string
  result: DriveHookResult
  /** Absent when the hook exited 0 — a success is timeline material, not an alarm. */
  failure?: DriveHookFailure
}

/**
 * Keep the setup hook's Job Object on the drive it brought up, so whatever the
 * hook left running (a local Postgres) lives exactly as long as that drive: each
 * stop path kills it once teardown has finished. A drive already gone by the
 * time setup returned — stopped while the hook ran — has no stop left to come,
 * so the job dies now instead.
 */
function holdSetupJob(state: DriveState, setup: DriveHookRun | undefined): void {
  const job = setup?.result.containment
  if (!job) return
  if (driveOf(state.projectId) === state) state.setupJob = job
  else void job.kill()
}

/**
 * Run one drive hook, narrating it into the timeline the drive belongs to.
 * Returns `undefined` when the project configured no hook for this phase.
 *
 * A hook failure never fails the drive: on `start` the checkout has already
 * switched, and on `stop` the user is mid-exit. Both cases are better served by
 * a loud event quoting the command's own output than by a refusal.
 */
async function runDriveHookStep(
  ctx: AppCtx,
  scope: EmitScope,
  repoPath: string,
  phase: 'setup' | 'teardown',
  command: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<DriveHookRun | undefined> {
  const cmd = command?.trim()
  if (!cmd) return undefined

  // Every event names the hook by its setting, never quotes it: a project may
  // write keys into the command (the-drive-s-setup-never-prints-secrets-either
  // decision 4). `result.output` arrives masked from the runner.
  emitScoped(ctx, scope, {
    type: `testdrive.${phase}_started`,
    message:
      phase === 'setup'
        ? `preparing environment: running ${driveHookSubject(phase)}`
        : `tearing down environment: running ${driveHookSubject(phase)}`,
    data: { setting: DRIVE_HOOK_SETTING[phase] },
  })

  // A setup hook's job is held and handed back on `result.containment`: what it
  // brought up in the background lives as long as the drive (decision 10).
  const result = await runDriveHook(cmd, { cwd: repoPath, env, holdJob: phase === 'setup' })
  if (result.ok) {
    emitScoped(ctx, scope, {
      type: `testdrive.${phase}_ok`,
      message: describeHookResult(phase, cmd, result),
      data: { setting: DRIVE_HOOK_SETTING[phase], durationMs: result.durationMs },
    })
    return { command: cmd, result }
  }

  emitScoped(ctx, scope, {
    type: `testdrive.${phase}_failed`,
    message: describeHookResult(phase, cmd, result),
    data: {
      setting: DRIVE_HOOK_SETTING[phase],
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      output: result.output,
    },
  })
  return {
    command: cmd,
    result,
    failure: {
      phase,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      output: result.output,
    },
  }
}

/**
 * The paths uncommitted in a worktree (tracked or not), or `[]` when there are
 * none or the folder cannot be read. Best effort: never throws.
 */
export async function uncommittedPaths(worktreePath: string): Promise<string[]> {
  try {
    return await dirtyPaths(git(worktreePath))
  } catch {
    // simple-git refuses a folder that does not exist.
    return []
  }
}

/** Repo-relative paths with uncommitted changes (tracked or not), or `[]`. */
async function dirtyPaths(g: SimpleGit): Promise<string[]> {
  try {
    return porcelainPaths((await g.raw(['status', '--porcelain'])).trimEnd())
  } catch {
    return []
  }
}

/** The paths in `git status --porcelain` output. Pure — the start path already
 *  holds the output it denied on, and re-running git to name the files would
 *  read a tree that may have moved since. */
function porcelainPaths(out: string): string[] {
  if (!out) return []
  return out
    .split('\n')
    // Porcelain v1: two status chars, a space, then the path. A rename is
    // `R  old -> new`; the destination is the file that actually exists now.
    .map((line) => line.slice(3).trim())
    .map((p) => (p.includes(' -> ') ? (p.split(' -> ').at(-1) ?? p) : p))
    .map((p) => p.replace(/^"|"$/g, ''))
    .filter(Boolean)
}

/**
 * Whether the drive just stopped could have left the dev database ahead of the
 * branch the user returned to, and what to do about it.
 *
 * The question asked is narrow on purpose: not "did anything change" but "do
 * the two branches disagree about migration files". A drive of a UI-only
 * feature costs nothing here, which is what keeps the warning meaningful when
 * it does fire.
 *
 * Emits `testdrive.db_drift` and returns the drift. Never throws and never
 * fails the stop — the drive HAS stopped by the time this runs, and a git
 * failure here must not turn that into an error.
 */
async function detectDbDrift(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  previousBranch: string,
  driveBranch: string,
): Promise<DbDrift | undefined> {
  let files: string[]
  try {
    files = migrationPaths(await diffPaths(project.repoPath, previousBranch, driveBranch))
  } catch {
    return undefined
  }
  if (files.length === 0) return undefined

  // Shown so the human can run it, so it stays, with its keys masked (decision 6).
  const configuredReset = project.dbResetCommand?.trim()
  const resetCommand = configuredReset ? maskCommand(configuredReset) : undefined
  const drift: DbDrift = { files, ...(resetCommand ? { resetCommand } : {}) }

  emit(ctx, feature.id, {
    type: 'testdrive.db_drift',
    message:
      `${driveBranch} and ${previousBranch} differ by ${files.length} migration file(s) — ` +
      'anything you migrated during the drive is still applied to your dev database, so the next ' +
      `migrate on ${previousBranch} may report drift. ` +
      (resetCommand
        ? `Rebuild it with: ${resetCommand}`
        : 'Set a "Database reset command" in project settings to get a one-click fix here.'),
    data: { files, previousBranch, driveBranch, resetCommand: resetCommand ?? null },
  })
  return drift
}

// --- merge ------------------------------------------------------------------

/**
 * Merge `feature/<slug>` into its base branch (`feature.baseBranch`) with
 * `--no-ff` — a feature lands back on the branch it was forked from, and on no
 * other, main included. Denies (via `GateError` → PRECONDITION_FAILED) while a
 * drive holds the slot, naming it, or while an uncommitted path is one the merge
 * would touch, naming those ({@link mergeBlockingPaths}). On conflict it aborts and
 * reports `{ ok: false, conflict: true }`, leaving the checkout clean either
 * way. The resolved `target` is always returned so the caller can report/record
 * it.
 *
 * The merge has to check out `target` to build the `--no-ff` commit, but the
 * user's checkout is a shared surface — silently parking them on `develop` after
 * shipping a develop-based feature is a footgun (accidental commits to the wrong
 * branch). So we record where the checkout was and restore it afterwards
 * (best-effort — the merge has already landed; a failed restore must not fail
 * the ship). A detached HEAD is left as-is.
 *
 * The active-drive guard is a safety net: the merge tRPC handler already stops a
 * drive of the SAME feature first (via `activeTestDriveFeatureId`), so in the
 * normal flow this only fires when a DIFFERENT feature is being test-driven.
 * It protects this repo's checkout, so only a drive of THIS project denies — a
 * drive of another project never touches this repo.
 */
export async function mergeFeature(project: Project, feature: Feature): Promise<MergeResult> {
  const target = featureBase(feature)
  // An epic's feature merges into the epic's branch, in the epic's own folder:
  // the human's checkout and the drive slot are not involved (an-epic-has-its-own-branch decision 2).
  if (isEpicBranch(target)) return mergeIntoEpic(project, feature, target)

  const held = driveOf(project.id)
  if (held) {
    throw new GateError(`Cannot merge while ${holderLabel(held)} is running — stop it first`)
  }

  const g = git(project.repoPath)
  const branches = await readBranches(g)
  if (!branches.all.includes(target)) {
    throw new GateError(`Cannot merge — base branch "${target}" no longer exists`)
  }

  const previous = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  const branch = featureBranch(feature.slug)

  // Never committed for the human (decision 18): only an uncommitted path the
  // merge would actually touch refuses it, and git carries the rest through.
  const blocking = await mergeBlockingPaths(g, { head: previous, target, branch })
  if (blocking.length > 0) {
    throw new GateError(
      `Cannot merge — ${blocking.length} uncommitted file(s) the merge would touch: ` +
        `${truncatedFileList(blocking)}. Commit or discard them first.`,
    )
  }

  await g.checkout(target)

  try {
    await g.merge(['--no-ff', branch])
    await restoreBranch(g, previous, target)
    return { ok: true, target }
  } catch (e) {
    if (await mergeInProgress(g)) {
      // Capture the conflicting files WHILE the merge is still in progress (the
      // abort clears the unmerged index), so the review UI can list them and
      // brief the resolve-with-agent session.
      const files = await conflictedFiles(g)
      await g.raw(['merge', '--abort'])
      await restoreBranch(g, previous, target)
      return { ok: false, conflict: true, target, files }
    }
    // Not a conflict (e.g. unknown branch) — surface the real failure.
    throw e instanceof Error ? e : new Error(errMsg(e))
  }
}

/**
 * Merge an epic's feature into the epic's branch, inside the folder that holds
 * it (the epic's own; brought back when it went missing), never by checking
 * the branch out in the human's checkout. Refused when the folder's
 * uncommitted files would be touched; a conflict is aborted and reported as a
 * feature merge's is.
 */
async function mergeIntoEpic(project: Project, feature: Feature, target: string): Promise<MergeResult> {
  const g = git(project.repoPath)
  if (!(await readBranches(g)).all.includes(target)) {
    throw new GateError(`Cannot merge — the epic's branch "${target}" no longer exists`)
  }
  const holder = (await branchHolder(project.repoPath, target)) ?? (await ensureEpicWorktree(project, target, target))
  const gw = git(holder)
  const branch = featureBranch(feature.slug)
  const blocking = await mergeBlockingPaths(gw, { head: target, target, branch })
  if (blocking.length > 0) {
    throw new GateError(
      `Cannot merge into ${target} — ${blocking.length} uncommitted file(s) in the epic's folder the merge would touch: ` +
        `${truncatedFileList(blocking)}. Ask the epic to commit or discard them first.`,
    )
  }
  try {
    await gw.merge(['--no-ff', branch])
    return { ok: true, target }
  } catch (e) {
    if (await mergeInProgress(gw)) {
      const files = await conflictedFiles(gw)
      await gw.raw(['merge', '--abort'])
      return { ok: false, conflict: true, target, files }
    }
    throw e instanceof Error ? e : new Error(errMsg(e))
  }
}

/**
 * Run `action` in a checkout of `branch`: the worktree that holds it when one
 * other than the human's does (an epic's folder), else the human's checkout
 * switched to it and back ({@link onBranch}). `action` gets the checkout's root.
 */
export async function inCheckoutOf<T>(repoPath: string, branch: string, action: (root: string) => Promise<T>): Promise<T> {
  const holder = await branchHolder(repoPath, branch)
  if (holder && canon(holder) !== canon(repoPath)) return action(holder)
  return onBranch(repoPath, branch, () => action(repoPath))
}

/** What "Merge to main" answers (decision 3): merged (or nothing to merge), or why not. */
export type EpicMainMerge =
  | { ok: true; merged: boolean; target: string; sha?: string | null }
  | { ok: false; kind: 'dirty'; target: string; files: string[]; message: string }
  | { ok: false; kind: 'conflict'; target: string; files: string[]; message: string }

/**
 * What a conflicting merge of an epic into its target says (decision 7: the
 * epic's agent brings the target in), naming the branch as it is called
 * (open-a-pull-request-instead-of-merging decision 6).
 */
export function epicTargetConflict(target: string): string {
  return `${target} has moved and conflicts with this epic. Ask the epic to bring ${target} in.`
}

/**
 * Merge the epic's branch into `main` in the human's checkout, as a feature
 * merge is (decision 3): refused while a drive holds the slot (thrown, as
 * {@link mergeFeature} does); refused, naming them, when uncommitted files the
 * merge would touch are in the way; the checkout put back on the branch (or
 * the detached commit) it was on; a conflict aborted. Nothing ahead of main
 * merges nothing and answers `merged: false`.
 */
export async function mergeEpicToMain(project: Project, branch: string, main: string): Promise<EpicMainMerge> {
  const held = driveOf(project.id)
  if (held) throw new GateError(`Cannot merge to ${main} while ${holderLabel(held)} is running — stop it first`)
  const g = git(project.repoPath)
  const local = (await readBranches(g)).all
  if (!local.includes(main)) throw new GateError(`${main} no longer exists. Pick the branch this epic merges into on its bar`)
  if (!local.includes(branch)) return { ok: true, merged: false, target: main }
  if ((await branchCommitsAhead(project.repoPath, main, branch)).length === 0) return { ok: true, merged: false, target: main }

  const previous = (await g.revparse(['--abbrev-ref', 'HEAD'])).trim()
  const previousSha = previous === 'HEAD' ? (await g.revparse(['HEAD'])).trim() : null
  const blocking = await mergeBlockingPaths(g, { head: previous === 'HEAD' ? (previousSha as string) : previous, target: main, branch })
  if (blocking.length > 0) {
    return {
      ok: false,
      kind: 'dirty',
      target: main,
      files: blocking,
      message: `${blocking.length} uncommitted file(s) in your checkout the merge would touch: ${truncatedFileList(blocking)}. Commit or discard them first.`,
    }
  }
  const putBack = async (): Promise<void> => {
    if (previousSha) {
      try {
        await g.raw(['checkout', '--detach', previousSha])
      } catch {
        // leave the checkout on main — the merge's outcome stands either way
      }
    } else await restoreBranch(g, previous, main)
  }
  if (previous !== main) await g.checkout(main)
  try {
    await g.merge(['--no-ff', '-m', `Merge ${branch} into ${main}`, branch])
    const sha = (await headSha(project.repoPath, main)) ?? null
    await putBack()
    return { ok: true, merged: true, target: main, sha }
  } catch (e) {
    if (await mergeInProgress(g)) {
      const files = await conflictedFiles(g)
      await g.raw(['merge', '--abort'])
      await putBack()
      return { ok: false, kind: 'conflict', target: main, files, message: epicTargetConflict(main) }
    }
    await putBack()
    throw e instanceof Error ? e : new Error(errMsg(e))
  }
}

/**
 * The uncommitted paths that refuse a merge (decision 18), sorted: the dirty
 * paths — tracked changes and untracked files — that the merge would touch,
 * plus every staged path whatever it is, since git would record it into the
 * merge commit. The merge touches what the feature branch changed since it
 * split from `target`, and, when it has to switch away from `head` to build
 * the commit, whatever differs between `head` and `target`.
 *
 * Asks git and commits nothing: a dirty path outside that set is carried
 * through the checkout and the merge untouched.
 */
export async function mergeBlockingPaths(
  g: SimpleGit,
  { head, target, branch }: { head: string; target: string; branch: string },
): Promise<string[]> {
  const names = async (args: string[]) =>
    porcelainNames((await g.raw(['diff', '--name-only', '--no-renames', ...args])).trim())
  const touched = new Set(await names([`${target}...${branch}`]))
  if (head !== target) for (const p of await names([head, target])) touched.add(p)
  // `trimEnd`, never `trim`: the first line's leading status column is a
  // space for an unstaged edit (` M path`), and the path is read by offset.
  const dirty = porcelainPaths(
    (await g.raw(['status', '--porcelain', '--untracked-files=all'])).trimEnd(),
  )
  const blocking = new Set([...dirty.filter((p) => touched.has(p)), ...(await names(['--cached']))])
  return [...blocking].sort()
}

/** One path per line of `--name-only` output, unquoted as {@link porcelainPaths} does. */
function porcelainNames(out: string): string[] {
  return out ? out.split('\n').map((p) => p.trim().replace(/^"|"$/g, '')).filter(Boolean) : []
}

/**
 * Restore the checkout to `previous` after a merge that had to check out
 * `target`. No-op when they match or when `previous` is a detached HEAD (git
 * reports `HEAD`), which we can't meaningfully return to by name. Best-effort:
 * the merge already landed, so a restore failure is swallowed (the caller keeps
 * the checkout on `target` rather than turning a shipped feature into an error).
 */
async function restoreBranch(g: SimpleGit, previous: string, target: string): Promise<void> {
  if (previous === target || previous === 'HEAD' || !previous) return
  try {
    await g.checkout(previous)
  } catch {
    // leave the checkout on `target` — a shipped feature must never fail here
  }
}

/**
 * Repo-relative paths with unresolved conflicts in the in-progress merge
 * (`--diff-filter=U`). Called before `merge --abort`, which clears the unmerged
 * index. Returns `[]` on any parse failure — a missing list must not turn a
 * reported conflict into a thrown error.
 */
async function conflictedFiles(g: SimpleGit): Promise<string[]> {
  try {
    const out = (await g.raw(['diff', '--name-only', '--diff-filter=U'])).trim()
    return out ? out.split('\n').map((s) => s.trim()).filter(Boolean) : []
  } catch {
    return []
  }
}

/**
 * Is a merge in progress in the checkout at `worktreePath`? The edit guard's
 * probe (a `resolve-conflict` session may write files only while its merge is
 * unresolved), asked of a path rather than of a `SimpleGit` the caller had to
 * build.
 *
 * Deliberately a git question, not a file test: a talk worktree's `.git` is a
 * FILE pointing at the real git dir, so `<worktree>/.git/MERGE_HEAD` never
 * exists there and a naive check would deny every resolve. Never throws — a
 * worktree that has been removed, or a path that was never a repo, answers
 * false, which just means the guard applies its ordinary rules.
 */
export async function mergeInProgressAt(worktreePath: string): Promise<boolean> {
  try {
    return await mergeInProgress(git(worktreePath))
  } catch {
    return false
  }
}

/**
 * The paths staged in the checkout at `worktreePath` (`git diff --cached
 * --name-only`) — the checkout guard's probe before a host-side commit. Never
 * throws: a path that is not a repo answers none, and the guard fails open.
 */
export async function stagedPathsAt(worktreePath: string): Promise<string[]> {
  try {
    // Unquoted as the porcelain readers do: git quotes a path with spaces or
    // special characters, and the guard compares these against plain paths.
    return porcelainNames(await git(worktreePath).raw(['diff', '--cached', '--name-only']))
  } catch {
    return []
  }
}

/**
 * Is `ancestor` reachable from `descendant` in the repo at `repoPath` — i.e. has
 * the merge landed? Asked at the end of a `resolve-conflict` session: once the
 * resolver commits `git merge <mergeFrom>`, the branch it merged from is an
 * ancestor of the branch it merged into, which is what `merge.resolved` reports.
 *
 * Not `merge-base --is-ancestor` despite that being the natural spelling: it
 * answers with its EXIT CODE and prints nothing, and simple-git resolves a
 * silent non-zero exit rather than rejecting it (the same trap
 * {@link mergeInProgress} documents) — every pair would answer true. Counting
 * the commits `ancestor` has that `descendant` lacks decides on the output:
 * none means it landed, and an identical pair counts zero exactly as git's own
 * `--is-ancestor` answers yes. Never throws — an unknown branch or a worktree
 * that has gone missing answers false, i.e. "not landed as far as we can tell",
 * and the enabled Merge & ship retry carries the load.
 */
export async function isAncestor(
  repoPath: string,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  try {
    const out = await git(repoPath).raw(['rev-list', '--count', ancestor, `^${descendant}`])
    return out.trim() === '0'
  } catch {
    return false
  }
}

/**
 * True iff a merge is currently in progress (MERGE_HEAD present).
 *
 * Decided on the OUTPUT, not on whether the call threw: `--quiet` suppresses
 * git's stderr on a missing ref, and simple-git resolves a silent non-zero exit
 * rather than rejecting it — so "it did not throw" answered true for every repo,
 * merge or no merge. An absent MERGE_HEAD prints nothing; a present one prints
 * its sha.
 */
async function mergeInProgress(g: SimpleGit): Promise<boolean> {
  try {
    return (await g.raw(['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'])).trim() !== ''
  } catch {
    return false
  }
}
