import { homedir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * Filesystem paths for runcastle's data dir (`~/.runcastle/`). These are the
 * only IO-adjacent bits of core, and they perform no IO themselves — they just
 * compute absolute paths via node:os + node:path (Windows-safe).
 *
 * Repo-relative paths (`featureDocsRel`) intentionally use forward slashes:
 * they are logical git/repo paths, not host filesystem paths.
 *
 * Everything below derives from {@link dataDir}, so redirecting that one
 * function relocates the db, config, env file, logs, session artifacts, talk
 * worktrees and caches together — which is exactly what `bun run dev` does to
 * keep a contributor's experiments off their real install (see
 * {@link devDataDir}). Every path is computed lazily inside its function (never
 * captured at module load), so setting the env var before the first *call* is
 * enough — module import order does not matter.
 */

/** Data dir a published `runcastle` install owns: `~/.runcastle/`. */
export function prodDataDir(): string {
  return join(homedir(), '.runcastle')
}

/**
 * Data dir `bun run dev` runs against: `~/.runcastle-dev/`. A separate tree —
 * own db, own config, own `.env`, own worktrees — so wiping projects or forcing
 * phases while testing can never touch the real install. `RUNCASTLE_DEV_DATA_DIR`
 * overrides the location (the dev tooling still refuses to point it at
 * {@link prodDataDir}).
 */
export function devDataDir(): string {
  const override = process.env.RUNCASTLE_DEV_DATA_DIR
  return override ? resolve(override) : join(homedir(), '.runcastle-dev')
}

/**
 * The active data dir. `RUNCASTLE_DATA_DIR` wins when set — `scripts/dev.ts`
 * sets it to {@link devDataDir} for the dev server; the published bin never
 * sets it, so a real install always lands on {@link prodDataDir}.
 *
 * Under Vitest it refuses to resolve to the developer's real `~/.runcastle`:
 * `vitest.setup.ts` pins a temp data dir for every test file, so reaching the
 * real one means a test cleared that pin, and before the pin existed the suite
 * leaked thousands of worktree dirs into the real install.
 */
export function dataDir(): string {
  const override = process.env.RUNCASTLE_DATA_DIR
  const dir = override ? resolve(override) : prodDataDir()
  if (process.env.VITEST && sameDataDir(dir, join(realHomeDir(), '.runcastle'))) {
    throw new Error(
      `dataDir() resolved to the real ${dir} under Vitest; a test must run against a temp data dir (useDataDir / withTempDataDir)`,
    )
  }
  return dir
}

/**
 * The account's home from the user database, which — unlike `homedir()` — does
 * not follow a test's HOME/USERPROFILE override, so a temp home stays usable.
 * Falls back to `homedir()` where the account has no database entry.
 */
function realHomeDir(): string {
  try {
    return userInfo().homedir
  } catch {
    return homedir()
  }
}

/**
 * Compare two data-dir paths for identity, folding the case- and
 * slash-insensitivity Windows has and POSIX does not. Used by the dev tooling's
 * "never touch the real install" guard, where a false negative would be
 * destructive.
 */
export function sameDataDir(a: string, b: string): boolean {
  const canon = (p: string): string => {
    const abs = resolve(p).replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? abs.toLowerCase().replace(/\//g, '\\') : abs
  }
  return canon(a) === canon(b)
}

export function dbPath(): string {
  return join(dataDir(), 'runcastle.db')
}

export function configPath(): string {
  return join(dataDir(), 'config.json')
}

export function envPath(): string {
  return join(dataDir(), '.env')
}

/**
 * The anonymous install ID the boot update-check sends: `<dataDir>/install-id`.
 * Deliberately its own plain-text file rather than a `config.json` key — it is
 * not a setting, and it must survive a config reset. Deriving from
 * {@link dataDir} means a dev checkout counts separately from a real install.
 */
export function installIdPath(): string {
  return join(dataDir(), 'install-id')
}

/**
 * The marker that the one-off epic naming pass ran on this install
 * (orchestrator-chats-become-epics decision 13): `<dataDir>/epic-naming-pass`.
 */
export function epicNamingPassMarkerPath(): string {
  return join(dataDir(), 'epic-naming-pass')
}

/**
 * The marker that the one-off masking of command text in stored events ran on
 * this install (the-event-log-holds-no-command-text decision 3):
 * `<dataDir>/command-text-masked`, holding what it masked.
 */
export function commandTextMaskMarkerPath(): string {
  return join(dataDir(), 'command-text-masked')
}

/**
 * The marker that the features parked before their epic was remembered were
 * reconnected to it on this install (a-backlog-you-can-see decision 5):
 * `<dataDir>/epic-origins-found`, holding how many were.
 */
export function epicOriginsMarkerPath(): string {
  return join(dataDir(), 'epic-origins-found')
}

/**
 * The marker that the New chats that never went anywhere were ended on this
 * install, once each project got its lasting orchestrator
 * (one-lasting-orchestrator-chat decision 7): `<dataDir>/new-chats-ended`.
 */
export function newChatsEndedMarkerPath(): string {
  return join(dataDir(), 'new-chats-ended')
}

export function logsDir(): string {
  return join(dataDir(), 'logs')
}

/**
 * The models a runtime's adapter last offered, kept so the composer's model
 * picker reads the same list with no agent running:
 * `~/.runcastle/model-catalog/<runtime>.json`.
 */
export function modelCatalogPath(runtime: string): string {
  return join(dataDir(), 'model-catalog', `${runtime}.json`)
}

/**
 * Runcastle's own copies of a feature's design pictures (`show_design`):
 * `~/.runcastle/designs/<featureId>/`, so a card keeps its picture after the
 * agent's temp file is gone.
 */
export function designPicturesDir(featureId: string): string {
  return join(dataDir(), 'designs', featureId)
}

/**
 * A feature's scenario data — copies of real data its scenarios build state
 * from: `~/.runcastle/scenario-data/<featureId>/`. Outside the repo so nothing
 * in it is ever committed; a drive of the feature hands it to every child
 * process as `RUNCASTLE_SCENARIO_DATA`. Gone with the feature on merge or delete.
 */
export function scenarioDataDir(featureId: string): string {
  return join(dataDir(), 'scenario-data', featureId)
}

/** Launch artifacts for a Claude Code session: `~/.runcastle/sessions/<id>/`. */
export function sessionDir(id: string): string {
  return join(dataDir(), 'sessions', id)
}

/**
 * Scratch space for one review ticket's host-side agent:
 * `~/.runcastle/reviews/<ticketId>/`. Its `mcp.json`, and the `DIGEST.md` /
 * `BLOCKED.md` it reports through, live here rather than in the repo — the
 * review agent works in the human's real checkout, where an untracked file of
 * ours would show up as their dirty tree.
 */
export function reviewDir(ticketId: string): string {
  return join(dataDir(), 'reviews', ticketId)
}

/**
 * The walkthrough recording a browser review leaves behind:
 * `<reviewDir>/walkthrough.webm`. One fixed filename under {@link reviewDir} is
 * the whole artifact record — its presence on disk IS the fact that a review
 * recorded a video — and computing it here is what lets the route that serves it
 * resolve a path from a ticket id alone, never from anything a caller sent.
 */
export function reviewWalkthroughPath(ticketId: string): string {
  return join(reviewDir(ticketId), 'walkthrough.webm')
}

/** What one review pass saw: `<reviewDir>/saw/`, its log and the pictures the log names. */
export function reviewSawDir(ticketId: string): string {
  return join(reviewDir(ticketId), 'saw')
}

/** The pass's log, one entry per line. Created when the pass starts, so its absence means an older pass. */
export function reviewSawLogPath(ticketId: string): string {
  return join(reviewSawDir(ticketId), 'saw.jsonl')
}

export function reviewShotPath(ticketId: string, file: string): string {
  return join(reviewSawDir(ticketId), file)
}

/** A picture's name as the pass's store writes it. */
export function isReviewShotName(file: string): boolean {
  return /^shot-\d+\.png$/.test(file)
}

/**
 * Captured output of the server's gate run for one review pass:
 * `<reviewDir>/gates/`. One `<i>.log` per verify command, plus `run.log` when
 * the run as a whole could not complete.
 */
export function reviewGateLogDir(ticketId: string): string {
  return join(reviewDir(ticketId), 'gates')
}

/** A gate-log name the gate run writes: `run.log` or `<digits>.log`. */
export function isReviewGateLogName(log: string): boolean {
  return log === 'run.log' || /^\d+\.log$/.test(log)
}

/**
 * One gate log inside {@link reviewGateLogDir}. Throws on any name the gate run
 * never writes, so a caller-supplied name can never traverse out of the dir.
 */
export function reviewGateLogPath(ticketId: string, log: string): string {
  if (!isReviewGateLogName(log)) throw new Error(`not a gate log name: ${log}`)
  return join(reviewGateLogDir(ticketId), log)
}

/**
 * Annotated-frame screenshots, one per test note:
 * `~/.runcastle/annotations/`. Note-keyed rather than review-keyed on purpose
 * (decisions.md #4) — {@link reviewDir} is wiped when a review re-burns, and a
 * note outlives the review it was captured from.
 */
export function annotationsDir(): string {
  return join(dataDir(), 'annotations')
}

/**
 * One note's annotated frame: `<annotationsDir>/<noteId>.png`. Its presence on
 * disk IS the record that the note has a screenshot — there is no row for it —
 * so, exactly like {@link reviewWalkthroughPath}, the route that serves it
 * resolves a path from a note id it looked up, never from anything a caller
 * sent.
 */
export function annotationPath(noteId: string): string {
  return join(annotationsDir(), `${noteId}.png`)
}

export function projectNotesDir(): string {
  return join(dataDir(), 'project-notes')
}

export function projectNotePath(noteId: string): string {
  return join(projectNotesDir(), `${noteId}.png`)
}

/**
 * A feature's design-view crops, the PNGs Select area sends to the chat
 * (design-mode spec, "The design loop" step 5): `<dataDir>/design-crops/<featureId>/`.
 * Under the data dir so a crop never lands in the repo the chat commits from.
 */
export function designCropsDir(featureId: string): string {
  return join(dataDir(), 'design-crops', featureId)
}

/**
 * The workspace-relative directory an annotated note's screenshot is copied
 * into for the burn that fixes it (spec.md "Riding into the burn"). Excluded
 * from git in the workspace it lands in and deleted after the run, so it can
 * never ride a commit.
 */
export const ATTACHMENTS_DIR = '.runcastle-attachments'

/**
 * Where a note's screenshot sits inside the burning ticket's
 * workspace: `.runcastle-attachments/<noteId>.png`. This exact string is what
 * a ticket made from the note carries in its context and what the burner scans back
 * out of it — the path convention IS the contract between the two, since the
 * ticket payload carries no attachment field.
 *
 * Forward-slashed on purpose, and therefore NOT built with `join`: it is read
 * by an agent whose workspace may be a Linux container even when the host that
 * wrote it is Windows. Host-side code resolves it with
 * `join(workspace, ATTACHMENTS_DIR, ...)` instead.
 */
export function attachmentRelPath(noteId: string): string {
  return `${ATTACHMENTS_DIR}/${noteId}.png`
}

/** Every project's talk worktrees: `~/.runcastle/worktrees/`. */
export function worktreesRoot(): string {
  return join(dataDir(), 'worktrees')
}

/** Every talk worktree of one project: `~/.runcastle/worktrees/<projectId>/`. */
export function projectWorktreesDir(projectId: string): string {
  return join(worktreesRoot(), projectId)
}

/**
 * A folder by name under a project's worktrees:
 * `~/.runcastle/worktrees/<projectId>/<name>/`. For a feature's own folder use
 * {@link featureWorktreeDir}: a feature's folder name is not always its slug.
 */
export function worktreeDir(projectId: string, name: string): string {
  return join(projectWorktreesDir(projectId), name)
}

/**
 * The name of a feature's folder: the one it stored at creation, or its slug
 * for a feature older than short names (shorter-feature-folder-paths decision 2).
 */
export function featureFolderName(feature: { slug: string; folder?: string | null }): string {
  return feature.folder ?? feature.slug
}

/** A feature's own folder: `~/.runcastle/worktrees/<projectId>/<folder>/`. */
export function featureWorktreeDir(projectId: string, feature: { slug: string; folder?: string | null }): string {
  return worktreeDir(projectId, featureFolderName(feature))
}

/**
 * The longest a runcastle-picked folder name gets before a `-2` or a hash
 * (shorter-feature-folder-paths decisions 1, 3): long slugs pushed deep project
 * paths past what Windows test runners accept.
 */
export const SHORT_FOLDER_MAX = 24

/** `name` cut at its last hyphen within {@link SHORT_FOLDER_MAX} characters (a hard cut when that leaves too little), no trailing hyphen. */
export function cutFolderName(name: string, max: number = SHORT_FOLDER_MAX): string {
  if (name.length <= max) return name
  const head = name.slice(0, max)
  const lastHyphen = head.lastIndexOf('-')
  const cut = lastHyphen >= Math.floor(max / 2) ? head.slice(0, lastHyphen) : head
  return cut.replace(/-+$/, '')
}

/**
 * A new feature's folder name (shorter-feature-folder-paths decision 1): its
 * slug cut short, then `-2`, `-3`… past any name `isTaken` says is in use.
 * Never starts with `_`, so it cannot meet the `__project`/`__new`/`__epic-*` folders.
 */
export function shortFeatureFolder(slug: string, isTaken: (name: string) => boolean): string {
  const base = cutFolderName(slug)
  if (!isTaken(base)) return base
  let n = 2
  while (isTaken(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

/**
 * The slug the project session's worktree occupies inside
 * {@link projectWorktreesDir} — it is not a feature, so it needs a name no
 * feature can take. Verified safe: feature slugs come from `slugify`, which
 * lowercases, collapses every non-alphanumeric run to a single `-` and trims
 * leading/trailing `-`, so a slug can never begin with an underscore (or
 * contain one at all).
 */
export const PROJECT_WORKTREE_SLUG = '__project'

/**
 * The one folder every New chat still routing shares (an-epic-has-its-own-branch
 * decision 1): main, detached, written by nobody. Underscored like
 * {@link PROJECT_WORKTREE_SLUG}, so no feature slug can take it.
 */
export const NEW_CHAT_WORKTREE_SLUG = '__new'

/**
 * The folder name the epic on `branch` had before short names
 * (`epic/<slug>` → `__epic-<slug>`), at any length. An epic whose folder
 * already has this name keeps it (shorter-feature-folder-paths decision 3).
 */
export function legacyEpicWorktreeSlug(branch: string): string {
  return `__epic-${branch.replace(/^epic\//, '').replace(/[^a-zA-Z0-9-]+/g, '-')}`
}

/**
 * The folder name of the epic on `branch`: `__epic-<name>`, one per epic
 * branch, never a feature's. A name over {@link SHORT_FOLDER_MAX} is cut and
 * gets 4 characters hashed from the whole branch, so two long epics sharing a
 * start never share a folder (shorter-feature-folder-paths decision 3).
 */
export function epicWorktreeSlug(branch: string): string {
  const name = legacyEpicWorktreeSlug(branch).slice('__epic-'.length)
  if (name.length <= SHORT_FOLDER_MAX) return `__epic-${name}`
  return `__epic-${cutFolderName(name, SHORT_FOLDER_MAX - 5)}-${shortHash(branch)}`
}

/** 4 base-36 characters from `text` (FNV-1a): a pure, stable tag, not a security hash. */
function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % 36 ** 4).toString(36).padStart(4, '0')
}

/** Feature docs location relative to the TARGET repo (forward slashes). */
export function featureDocsRel(slug: string): string {
  return `docs/features/${slug}`
}
