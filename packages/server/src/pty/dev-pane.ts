import type { AppCtx } from '../db/types'
import { emitScoped, type EmitScope } from '../services/events'
import { ptyRegistry, type TerminalSink } from './registry'
import { maskCommandOutput } from '../util/mask-secrets'

/**
 * Test-drive dev pane (SPEC §7 / issue #41). A test drive spawns the project's
 * `devCommand` inside a server-owned PTY that the drive — not a session — owns:
 * it registers under a NON-session id (`drive:<featureId>`), so the one-live-
 * session guard, `--resume` semantics and session-end hooks (all keyed on
 * session ROWS) never apply to it. The in-app xterm view streams it over the
 * same `/ws/terminal/:id` endpoint the embedded session terminals use.
 *
 * On start we sniff the first localhost URL out of the PTY output (surfaced as a
 * plain "Open app" link, sticky per drive); on stop we ask the PTY backend to
 * kill the whole process tree (`PtySession.killTree`) so the dev server frees its
 * port with no orphan. Which pid that tree is rooted at is the BACKEND's to know,
 * not ours: the server never infers a pid it does not own.
 */

/** Registry-id prefix for drive-owned PTYs. Deliberately not a `sess_` id. */
const DRIVE_PREFIX = 'drive:'

/**
 * The registry id for a drive's dev pane (never a session id). Keyed on whatever
 * the drive belongs to: a feature for a test drive, a project for a preparation
 * dry run — the two id spaces are disjoint, and at most one drive per project is ever live.
 */
export function drivePaneId(ownerId: string): string {
  return `${DRIVE_PREFIX}${ownerId}`
}

/** True for a drive-owned PTY id (guards that never treat it as a session). */
export function isDrivePaneId(id: string): boolean {
  return id.startsWith(DRIVE_PREFIX)
}

/**
 * The first localhost dev URL in a chunk of PTY output, or `undefined`. Matches
 * `http(s)://` on `localhost` / `127.0.0.1` / `[::1]` (what dev servers print as
 * their "Local:" address), tolerating ANSI colour codes and OSC-8 hyperlink
 * wrappers around the address. Network/LAN URLs are intentionally ignored — the
 * link opens the app on THIS machine.
 */
export function sniffDevUrl(rawText: string): string | undefined {
  // Strip OSC (incl. OSC-8 hyperlink wrappers) and CSI sequences first: Vite
  // prints `http://localhost:\x1b[1m5173\x1b[22m/`, and the escape in the middle
  // would otherwise cut the match at `http://localhost`, port lost.
  const text = rawText
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  // \x1b excluded from the path segment too: an ANSI colour reset or an OSC-8
  // terminator butts directly against the URL with no whitespace between them,
  // and would otherwise be swallowed into the captured string.
  const m = text.match(
    /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/[^\s"'<>`\x1b]*)?/i,
  )
  return m ? m[0] : undefined
}

/**
 * The `{file, args}` to run a dev command inside a PTY. On Windows we go through
 * `cmd.exe /d /s /c <command>` — the generalized cmd shim — so script-shim dev
 * commands (`npm`/`vite`/… resolve to `.cmd`/`.bat`, which ConPTY cannot exec
 * directly) run correctly. On POSIX a plain `sh -c <command>` shell hosts it;
 * `forkpty` makes that shell a session + process-group leader, which `stopDevPane`
 * relies on to signal the whole tree.
 */
export function devSpawnTarget(devCommand: string): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    return { file: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', devCommand] }
  }
  return { file: '/bin/sh', args: ['-c', devCommand] }
}

/** How many trailing bytes of output we keep scanning for the dev URL. */
const SNIFF_WINDOW = 8192

export interface StartDevPaneInput {
  ctx: AppCtx
  /** The drive this pane belongs to — a feature's timeline, or a project's. */
  scope: EmitScope
  repoPath: string
  devCommand: string
  /**
   * Environment for the dev server. Defaults to this process's, which is what
   * makes a drive share the developer's dev database; the drive passes an
   * overlay here to point it somewhere branch-specific instead.
   */
  env?: NodeJS.ProcessEnv
  /** Called once, with the first sniffed localhost URL. */
  onUrl: (url: string) => void
}

export interface SpawnDevPaneInput {
  /** The registry id the pane lives under — never a session id. */
  paneId: string
  cwd: string
  command: string
  env?: NodeJS.ProcessEnv
  /** Called once, with the first sniffed localhost URL. */
  onUrl: (url: string) => void
  /** Called once when the process exits, for whatever reason. */
  onExit?: () => void
}

/**
 * Spawn a dev command in a server-owned PTY under `paneId` and sniff its output
 * for a localhost URL. Emits nothing and throws on a spawn failure: the owner —
 * a drive ({@link startDevPane}) or a design server (`services/design.ts`) —
 * decides what that means on its own timeline.
 */
export function spawnDevPane(input: SpawnDevPaneInput): void {
  const { paneId, cwd, command, env, onUrl, onExit } = input
  const { file, args } = devSpawnTarget(command)

  ptyRegistry().create({
    sessionId: paneId,
    cmd: file,
    args,
    opts: { cwd, env: env ?? process.env, cols: 80, rows: 24, ctrlCEndsTree: true },
    ...(onExit ? { onExit: () => onExit() } : {}),
  })

  // The URL sniffer is just another sink on the registry entry, so it sees the
  // exact byte stream the xterm view will. It keeps a sliding window (a URL line
  // can arrive split across chunks) and self-disarms once a URL is found.
  let scanned = ''
  let found = false
  const sniffer: TerminalSink = {
    sendData(chunk) {
      if (found) return
      scanned = (scanned + chunk.toString('utf8')).slice(-SNIFF_WINDOW)
      const url = sniffDevUrl(scanned)
      if (url) {
        found = true
        onUrl(url)
      }
    },
    sendControl() {
      // status/resize frames are irrelevant to the sniffer
    },
  }
  ptyRegistry().attach(paneId, sniffer)
}

/**
 * Spawn the dev command in a drive-owned PTY and start sniffing its output for a
 * localhost URL. Best-effort: a spawn failure emits `testdrive.dev_failed` and
 * returns `undefined` (the test drive itself still succeeds). Returns the pane
 * id so the caller can stream/stop it.
 */
export function startDevPane(input: StartDevPaneInput): string | undefined {
  const { ctx, scope, repoPath, devCommand, env, onUrl } = input
  const paneId = drivePaneId('featureId' in scope ? scope.featureId : scope.projectId)

  try {
    spawnDevPane({ paneId, cwd: repoPath, command: devCommand, env, onUrl })
  } catch (err) {
    emitScoped(ctx, scope, {
      type: 'testdrive.dev_failed',
      message: `dev server failed to start: ${maskCommandOutput(err instanceof Error ? err.message : String(err), devCommand)}`,
      data: { paneId },
    })
    return undefined
  }

  emitScoped(ctx, scope, {
    type: 'testdrive.dev_started',
    // Named by its setting, never quoted: a project may write keys into it
    // (the-drive-s-setup-never-prints-secrets-either decision 4).
    message: 'dev server spawned: running the "Dev server" command',
    data: { paneId },
  })
  return paneId
}

/** Whether a drive's dev pane is registered and its process still running. */
export function devPaneLive(paneId: string): boolean {
  const entry = ptyRegistry().get(paneId)
  return !!entry && !entry.exited
}

/**
 * Kill a drive's dev pane and forget it. The registry's awaited teardown kills
 * the process TREE first, so the dev server has freed its port by the time the
 * caller's teardown hook runs (attached sinks still get their `ended` status
 * frame from the PTY's own exit). Idempotent — a no-op for an unknown /
 * already-dead pane.
 */
export async function stopDevPane(paneId: string): Promise<void> {
  const reg = ptyRegistry()
  await reg.killTree(paneId)
  reg.remove(paneId)
}
