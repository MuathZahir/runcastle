import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import type { SessionRow } from '@runcastle/core'
import { featureWorktreeDir } from '@runcastle/core/paths'
import { simpleGit } from 'simple-git'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { devPaneLive, spawnDevPane, stopDevPane } from '../pty/dev-pane'
import { exitTail } from '../pty/exit-tail'
import { maskCommandOutput } from '../util/mask-secrets'
import { ptyRegistry } from '../pty/registry'
import { emit } from './events'
import { getFeatureRow, projectForFeature } from './repo'

/**
 * The design server (design-mode decisions 3 and 10): the project's own frontend
 * dev server, serving the chat's preview pages from the feature's talk worktree.
 *
 * Runcastle never understands the framework. The agent supplies the command and
 * puts `$RUNCASTLE_DESIGN_PORT` in it; runcastle picks that port, runs the
 * command in a pane it owns, sniffs the URL the server prints and hands it back.
 * The command is recorded in the worktree's `.runcastle/design.json` so later
 * starts — the web's Open in design, another feature — need none.
 *
 * One server per feature, no per-project slot: a frontend-only dev server is
 * cheap, unlike the whole app ADR-0014 rations. It stops when the feature's chat
 * session ends, when the feature ships, or after {@link IDLE_MS} without a
 * heartbeat from a visible design view. A headless run (a self-planning run
 * checking the screens it designed, designs-wait-for-you decision 3) stops only
 * the server it started itself, when it ends.
 */

/** Why a design server stopped — carried on `design.server_stopped`. */
export type DesignStopReason = 'session-ended' | 'idle' | 'shipped' | 'stopped' | 'restarted' | 'failed'

/** A running design server, as start returns it. */
export interface DesignServerInfo {
  url: string
  port: number
  command: string
}

/** What the web asks about a feature's design server. */
export interface DesignServerStatus {
  running: boolean
  url?: string
  port?: number
  /** The running server's pane, whose output the terminal websocket streams (the view's Show output). */
  paneId?: string
  hasRecordedCommand: boolean
  /** While down after dying on its own, the last lines it printed. */
  lastError?: string
  /** The last path the design view was opened at, so a bare reopen lands there rather than on `/`. */
  lastPath?: string
}

/** The env var the agent's command reads its port from. */
export const DESIGN_PORT_ENV = 'RUNCASTLE_DESIGN_PORT'

/** The recorded command's file, relative to the worktree. */
const DESIGN_JSON = join('.runcastle', 'design.json')

/** A server silent this long — no heartbeat from a visible design view — is stopped (the-design-tab-shows-it-is-loading decision 4: 2 hours, up from 30 minutes, so most clicks find it warm). */
export const IDLE_MS = 2 * 60 * 60_000
/** How often the idle sweep looks. */
const SWEEP_MS = 60_000
/** How long a start waits for the server to print its URL. */
const DEFAULT_URL_TIMEOUT_MS = 60_000

/** Design ports sit above the drives' 20000-29999 window, so the two never contend. */
const PORT_BASE = 30000
const PORT_SPAN = 10000
const PORT_PROBES = 200

/** Registry-id prefix for design panes: never a session id, never a drive's. */
const DESIGN_PREFIX = 'design:'

/** The registry id for a feature's design pane — distinct from its drive's `drive:<id>`. */
export function designPaneId(featureId: string): string {
  return `${DESIGN_PREFIX}${featureId}`
}

interface DesignServer {
  ctx: AppCtx
  paneId: string
  port: number
  command: string
  url?: string
  /**
   * The headless session that started this server and still owns it, so its end
   * stops it. Cleared once the human is on it: a start from the web, or a
   * heartbeat from a visible design view.
   */
  startedBy?: string
  lastHeartbeat: number
  /** Which start this is, so a page loaded from an earlier one can be told apart. */
  startId: string
  /** Its pane died on a taken port and another attempt is starting; `ready` carries over to it. */
  retrying?: boolean
  /** Settles once: the URL arrives, the timeout lapses, the process dies, or it is stopped. */
  ready: Promise<DesignServerInfo>
  /** Fail a start still waiting on its URL; a no-op once it has settled. */
  abort: (reason: string) => void
}

const servers = new Map<string, DesignServer>()
/** Per feature, the last start or restart taking its turn: see {@link inTurn}. */
const turns = new Map<string, Promise<unknown>>()
/** Per feature, the design view's last path. Apart from `servers`: it outlives a stop and a restart. */
const lastPaths = new Map<string, string>()
/** Per feature, the output tail of a server that died on its own; cleared by the next start. */
const lastErrors = new Map<string, string>()
let sweepTimer: ReturnType<typeof setInterval> | undefined

let now: () => number = Date.now
let urlTimeoutMs = DEFAULT_URL_TIMEOUT_MS

/** Test seam: inject the clock and the URL timeout. Omitted fields reset to the defaults. */
export function configureDesignServers(opts: { now?: () => number; urlTimeoutMs?: number }): void {
  now = opts.now ?? Date.now
  urlTimeoutMs = opts.urlTimeoutMs ?? DEFAULT_URL_TIMEOUT_MS
}

/**
 * Run `work` once every earlier start or restart of the feature has its server
 * in {@link servers}. A start picks its port before it is in there, so two at
 * once (the feature opened and its Design tab clicked, two browsers) would
 * otherwise each spawn a server and lose track of one.
 */
async function inTurn<T>(featureId: string, work: () => Promise<T>): Promise<T> {
  const before = turns.get(featureId)
  const mine = (before ?? Promise.resolve()).then(work, work)
  // Kept settled, so a failed turn neither fails the next nor goes unhandled.
  const settled = mine.then(() => undefined, () => undefined)
  turns.set(featureId, settled)
  try {
    return await mine
  } finally {
    if (turns.get(featureId) === settled) turns.delete(featureId)
  }
}

/** The feature's talk worktree, or a refusal when it has none yet. */
function talkWorktreeFor(ctx: AppCtx, featureId: string): string {
  const feature = getFeatureRow(ctx, featureId)
  const project = projectForFeature(ctx, feature)
  const dir = featureWorktreeDir(project.id, feature)
  if (!existsSync(dir)) {
    throw new GateError(`feature ${feature.slug} has no talk worktree yet — open its chat first`)
  }
  return dir
}

/** The command recorded in the worktree's `.runcastle/design.json`, if any. */
function recordedCommand(worktree: string): string | undefined {
  const file = join(worktree, DESIGN_JSON)
  if (!existsSync(file)) return undefined
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    const command = (parsed as { command?: unknown } | null)?.command
    return typeof command === 'string' && command.trim() !== '' ? command : undefined
  } catch {
    return undefined
  }
}

/** Record the command for later starts. Never committed here: the agent commits it with its design. */
function recordCommand(worktree: string, command: string): void {
  const file = join(worktree, DESIGN_JSON)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ command }, null, 2)}\n`)
}

/**
 * Every address a dev server may listen on. Vite's `localhost` is `::1` on most
 * Windows machines, and Windows lets a 127.0.0.1 bind succeed over a server on
 * the wildcard, so probing 127.0.0.1 alone hands out ports already held.
 */
const PROBE_HOSTS = ['127.0.0.1', '::1', '0.0.0.0', '::']

/** Errors that mean the machine lacks the address (no IPv6), not that the port is held. */
const NO_SUCH_ADDRESS = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EPROTONOSUPPORT', 'EINVAL'])

/** One bind probe on one address: true when free, or when the machine has no such address. */
function isFreeOn(port: number, host: string): Promise<boolean> {
  return new Promise((resolveP) => {
    const server = createServer()
    server.once('error', (err: NodeJS.ErrnoException) => resolveP(NO_SUCH_ADDRESS.has(err.code ?? '')))
    server.once('listening', () => server.close(() => resolveP(true)))
    server.listen(port, host)
  })
}

/** Free-port probe. Bind rather than scan: nothing else answers truthfully. Free only on every address. */
async function isFree(port: number): Promise<boolean> {
  for (const host of PROBE_HOSTS) {
    if (!(await isFreeOn(port, host))) return false
  }
  return true
}

/**
 * A port derived from the feature, so its design URL stays put across restarts,
 * probed upward past anything already bound — including a sibling design server
 * still booting, which has its port but has not bound it yet — and past `avoid`,
 * the ports an earlier attempt of this start found taken.
 */
async function pickPort(featureId: string, avoid: ReadonlySet<number> = new Set()): Promise<number> {
  const digest = createHash('sha1').update(featureId).digest()
  const base = PORT_BASE + (digest.readUInt32BE(0) % PORT_SPAN)
  const taken = new Set([...servers.values()].map((s) => s.port))
  for (let port = base; port < base + PORT_PROBES; port++) {
    if (!taken.has(port) && !avoid.has(port) && (await isFree(port))) return port
  }
  throw new GateError(`no free design port in ${base}..${base + PORT_PROBES}`)
}

/** How many ports one start tries when the dev server reports its port taken. */
const PORT_ATTEMPTS = 3

/** Output a dev server prints when its port is held: Vite, Node's EADDRINUSE, and the generic wording. */
const PORT_IN_USE = /already in use|EADDRINUSE|address in use/i

/** Whether a dev server's last output says its port was taken. Exported for tests. */
export function saysPortInUse(tail: string): boolean {
  return PORT_IN_USE.test(tail)
}

/** The pane's output so far, as the readable tail a refusal carries. */
function paneTail(paneId: string): string {
  const entry = ptyRegistry().get(paneId)
  return entry ? exitTail(entry.buffer.snapshot()) : ''
}

/**
 * Start the feature's design server, or return the one already running.
 *
 * `command` is recorded in `.runcastle/design.json`; without it the recorded one
 * runs, and with neither this refuses. A start while a server runs with the same
 * command returns that server; a different command restarts it. Resolves once
 * the URL is sniffed; a server that prints none within the timeout is stopped
 * (`design.server_stopped {reason: 'failed'}`) and the call rejects with its
 * output tail. A start counts as a heartbeat.
 */
export async function startDesignServer(
  ctx: AppCtx,
  featureId: string,
  command?: string,
  opts: { sessionId?: string } = {},
): Promise<DesignServerInfo> {
  const worktree = talkWorktreeFor(ctx, featureId)
  const given = command?.trim() || undefined
  const resolved = given ?? recordedCommand(worktree)
  if (!resolved) {
    throw new GateError(
      `no design command: pass one (e.g. "bunx vite --port $${DESIGN_PORT_ENV} --strictPort"), ` +
        `it is then recorded in ${DESIGN_JSON.replaceAll('\\', '/')} for later starts`,
    )
  }
  if (given) recordCommand(worktree, given)

  // The turn ends once the server is in `servers`; its URL is waited for outside it.
  const server = await inTurn(featureId, async () => {
    const existing = servers.get(featureId)
    if (existing) {
      if (existing.command === resolved && (devPaneLive(existing.paneId) || existing.retrying)) {
        existing.lastHeartbeat = now()
        // The web asking for it takes it over; another session's start leaves the owner be.
        if (opts.sessionId === undefined) existing.startedBy = undefined
        return existing
      }
      await stopDesignServer(ctx, featureId, 'stopped')
    }
    return spawnDesignServer(ctx, featureId, worktree, resolved, opts.sessionId)
  })
  return server.ready
}

/**
 * Restart the feature's design server from its recorded command — the design
 * view's way out when the server is wedged on a build error or has died. Stops
 * any running one (`design.server_stopped {reason: 'restarted'}`), then starts
 * afresh; refuses before stopping anything when no command is recorded.
 */
export async function restartDesignServer(ctx: AppCtx, featureId: string): Promise<DesignServerInfo> {
  const worktree = talkWorktreeFor(ctx, featureId)
  const command = recordedCommand(worktree)
  if (!command) {
    throw new GateError(
      `no design command recorded in ${DESIGN_JSON.replaceAll('\\', '/')}: ask the chat to start the design server`,
    )
  }
  const server = await inTurn(featureId, async () => {
    await stopDesignServer(ctx, featureId, 'restarted')
    return spawnDesignServer(ctx, featureId, worktree, command)
  })
  return server.ready
}

/**
 * The command with `$RUNCASTLE_DESIGN_PORT`, `${RUNCASTLE_DESIGN_PORT}` and
 * `%RUNCASTLE_DESIGN_PORT%` replaced by the port: `cmd.exe` expands none of the
 * first two, so substituting here makes one recorded command work on every OS.
 */
export function substituteDesignPort(command: string, port: number): string {
  return command.replace(
    new RegExp(`\\$\\{${DESIGN_PORT_ENV}\\}|\\$${DESIGN_PORT_ENV}\\b|%${DESIGN_PORT_ENV}%`, 'g'),
    String(port),
  )
}

/** The sniffed URL, given the server's own port if it printed none. */
export function withPort(url: string, port: number): string {
  try {
    const parsed = new URL(url)
    if (parsed.port) return url
    parsed.port = String(port)
    return parsed.toString()
  } catch {
    return url
  }
}

/** Spawn the server and put it in {@link servers}; its `ready` settles later, on its URL. */
async function spawnDesignServer(
  ctx: AppCtx,
  featureId: string,
  worktree: string,
  command: string,
  startedBy?: string,
  retry?: { avoid: Set<number>; replacing: DesignServer },
): Promise<DesignServer> {
  const avoid = retry?.avoid ?? new Set<number>()
  const port = await pickPort(featureId, avoid)
  // A stop that landed while this retry picked its port wins: it no longer holds the slot.
  if (retry && servers.get(featureId) !== retry.replacing) {
    throw new GateError('the design server was stopped before it started')
  }
  const paneId = designPaneId(featureId)

  let settle!: { resolve: (info: DesignServerInfo) => void; reject: (err: Error) => void }
  let settled = false
  const ready = new Promise<DesignServerInfo>((resolve, reject) => {
    settle = { resolve, reject }
  })
  const server: DesignServer = {
    ctx,
    paneId,
    port,
    command,
    ...(startedBy !== undefined ? { startedBy } : {}),
    lastHeartbeat: now(),
    startId: randomUUID(),
    ready,
    abort: (reason) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      settle.reject(new GateError(reason))
    },
  }
  servers.set(featureId, server)
  lastErrors.delete(featureId)

  // Both failure paths abort with the output tail BEFORE stopping, so the stop's
  // own generic abort finds the start already settled. The tail is kept for
  // `design.status`, since the pane and its output go with the stop.
  const fail = (what: string, rawTail: string) => {
    // Masked like any configured command's output (the-drive-s-setup-never-prints-secrets-either decision 6).
    const tail = maskCommandOutput(rawTail, command)
    lastErrors.set(featureId, tail || `${what} and printed nothing`)
    server.abort(what + (tail ? `. Its output ended:\n${tail}` : ' and printed nothing'))
    void stopDesignServer(ctx, featureId, 'failed')
  }
  const timer = setTimeout(() => {
    fail(`the design server printed no localhost URL within ${Math.round(urlTimeoutMs / 1000)}s`, paneTail(paneId))
  }, urlTimeoutMs)

  // The old server stays in the map while its pane is cleared, so a stop in the
  // meantime still finds it — and the new attempt, seeing it gone, does not start.
  const retryOnAnotherPort = async () => {
    try {
      await stopDevPane(paneId)
      const next = await spawnDesignServer(ctx, featureId, worktree, command, server.startedBy, {
        avoid: new Set([...avoid, port]),
        replacing: server,
      })
      settle.resolve(await next.ready)
    } catch (err) {
      // No attempt took the slot over (no free port left, or the spawn itself threw): stop it as failed.
      if (servers.get(featureId) === server) {
        lastErrors.set(featureId, err instanceof Error ? err.message : String(err))
        void stopDesignServer(ctx, featureId, 'failed')
      }
      settle.reject(err instanceof Error ? err : new Error(String(err)))
    }
  }

  try {
    spawnDevPane({
      paneId,
      cwd: worktree,
      command: substituteDesignPort(command, port),
      env: { ...process.env, [DESIGN_PORT_ENV]: String(port) },
      onUrl: (sniffed) => {
        if (settled || servers.get(featureId) !== server) return
        settled = true
        clearTimeout(timer)
        const url = withPort(sniffed, port)
        server.url = url
        const skipped = avoid.size > 0 ? ` (port ${[...avoid].join(', ')} was taken)` : ''
        emit(ctx, featureId, {
          type: 'design.server_started',
          message: `design server at ${url}${skipped}`,
          // No command text in the event log (the-drive-s-setup-never-prints-secrets-either decision 4).
          data: { url, port },
        })
        settle.resolve({ url, port, command })
      },
      onExit: () => {
        // A server that dies on its own is a failure; one we stopped is already gone from the map.
        if (servers.get(featureId) !== server) return
        const tail = paneTail(paneId)
        // Its port was taken after all (held where the probe cannot see, or bound in
        // between): before it ever served, try the next free port instead of failing.
        if (!settled && saysPortInUse(tail) && avoid.size + 1 < PORT_ATTEMPTS) {
          settled = true
          server.retrying = true
          clearTimeout(timer)
          void retryOnAnotherPort()
          return
        }
        fail('the design server exited', tail)
      },
    })
  } catch (err) {
    servers.delete(featureId)
    clearTimeout(timer)
    throw new GateError(`design server failed to start: ${maskCommandOutput(err instanceof Error ? err.message : String(err), command)}`)
  }
  ensureSweep()
  return server
}

/**
 * Stop the feature's design server, saying why on the timeline. Idempotent:
 * false (and no event) when none runs. A start still waiting on its URL rejects.
 */
export async function stopDesignServer(
  ctx: AppCtx,
  featureId: string,
  reason: DesignStopReason,
): Promise<boolean> {
  const server = servers.get(featureId)
  if (!server) return false
  servers.delete(featureId)
  if (servers.size === 0) stopSweep()
  server.abort(`the design server was stopped (${reason}) before it printed a URL`)
  await stopDevPane(server.paneId)
  emit(ctx, featureId, {
    type: 'design.server_stopped',
    message: `design server stopped: ${reason}`,
    data: { reason },
  })
  return true
}

/**
 * Stamp that a design view is on screen. Not a timeline event: it lands every
 * few seconds while the pane is visible, and it changes nothing the UI shows.
 * Returns whether a server was there to stamp.
 */
export function heartbeatDesignServer(featureId: string): boolean {
  const server = servers.get(featureId)
  if (!server) return false
  server.lastHeartbeat = now()
  // A design view on screen means the human is looking: the server is theirs now.
  server.startedBy = undefined
  return true
}

/**
 * Remember the path the design view was just opened at — by the agent's
 * `show_panel` or the human's Open in design — so reopening it from the topbar,
 * after another view, feature or a reload, lands there. Like the heartbeat, not
 * a timeline event: the view that opened it already shows it.
 */
export function rememberDesignPath(featureId: string, path: string): void {
  lastPaths.set(featureId, path)
}

/**
 * Whether the feature's design server is up, where and in which pane, whether a
 * command is recorded, its last path, and — down after dying — its last output.
 */
export function designServerStatus(ctx: AppCtx, featureId: string): DesignServerStatus {
  const feature = getFeatureRow(ctx, featureId)
  const project = projectForFeature(ctx, feature)
  const worktree = featureWorktreeDir(project.id, feature)
  const hasRecordedCommand = recordedCommand(worktree) !== undefined
  const lastPath = lastPaths.get(featureId)
  const remembered = lastPath !== undefined ? { lastPath } : {}
  const server = servers.get(featureId)
  if (!server?.url || !devPaneLive(server.paneId)) {
    const lastError = server ? undefined : lastErrors.get(featureId)
    return { running: false, hasRecordedCommand, ...remembered, ...(lastError !== undefined ? { lastError } : {}) }
  }
  return {
    running: true,
    url: server.url,
    port: server.port,
    paneId: server.paneId,
    hasRecordedCommand,
    ...remembered,
  }
}

/**
 * What a design page loaded now is made of, as one opaque value: which start of
 * the server serves it, and the path, size and time of every file in the
 * worktree git does not ignore. The web keeps it with a page it loads ahead and
 * asks again when the human opens the design: a different answer means the page
 * may be old (designs-open-ready decision 4). Null when no server runs or git
 * cannot list the files, which never counts as unchanged.
 */
export async function designStamp(ctx: AppCtx, featureId: string): Promise<string | null> {
  const server = servers.get(featureId)
  if (!server?.url) return null
  const worktree = talkWorktreeFor(ctx, featureId)
  let listed: string
  try {
    listed = await simpleGit(worktree).raw(['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
  } catch {
    return null
  }
  const files = [...new Set(listed.split('\0').filter((f) => f !== ''))].sort()
  const hash = createHash('sha1').update(server.startId)
  for (let i = 0; i < files.length; i += STAT_BATCH) {
    const batch = files.slice(i, i + STAT_BATCH)
    const stats = await Promise.all(batch.map((f) => stat(join(worktree, f)).catch(() => null)))
    stats.forEach((s, at) => hash.update(`\0${batch[at]}\0${s ? `${s.size}:${s.mtimeMs}` : 'gone'}`))
  }
  return hash.digest('hex')
}

/** How many files {@link designStamp} looks at together. */
const STAT_BATCH = 256

/**
 * Whether a session's end stops the server: the human's feature chat owns the
 * design server, so its end always does. A headless run's end stops only the
 * server it started and nobody has taken over since (designs-wait-for-you
 * decision 3), so it never takes down one the human is looking at.
 */
export function sessionEndStopsServer(
  session: Pick<SessionRow, 'id' | 'kind' | 'headless' | 'featureId' | 'purpose'>,
  startedBy: string | undefined,
): boolean {
  if (session.kind !== 'chat' || !session.featureId) return false
  return !(session.headless || session.purpose === 'self-plan') || startedBy === session.id
}

/** The stop rule for a chat session ending: {@link sessionEndStopsServer}. */
export function stopDesignServerForSession(ctx: AppCtx, session: SessionRow): void {
  if (!session.featureId) return
  const server = servers.get(session.featureId)
  if (!server || !sessionEndStopsServer(session, server.startedBy)) return
  void stopDesignServer(ctx, session.featureId, 'session-ended').catch(() => {})
}

/** Stop every design server silent for {@link IDLE_MS}. The interval's body; exported for tests. */
export async function sweepIdleDesignServers(): Promise<void> {
  const cutoff = now() - IDLE_MS
  const idle = [...servers.entries()].filter(([, s]) => s.lastHeartbeat <= cutoff)
  for (const [featureId, server] of idle) {
    await stopDesignServer(server.ctx, featureId, 'idle').catch(() => {})
  }
}

function ensureSweep(): void {
  if (sweepTimer) return
  sweepTimer = setInterval(() => void sweepIdleDesignServers(), SWEEP_MS)
  sweepTimer.unref?.()
}

function stopSweep(): void {
  if (!sweepTimer) return
  clearInterval(sweepTimer)
  sweepTimer = undefined
}

// --- whether a design page can be framed (small-defects-from-the-audit decision 6) ---

/** A `frame-ancestors` source that lets runcastle's own page frame the design. */
function allowsRuncastle(source: string): boolean {
  const s = source.toLowerCase()
  return s === '*' || s === 'http:' || s === 'https:' || /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(s)
}

/**
 * Which response header stops a page from showing in the Design tab's frame,
 * quoted as sent, or undefined when none does: any `X-Frame-Options` (runcastle
 * is always another origin, so `SAMEORIGIN` blocks too), or a CSP
 * `frame-ancestors` rule with no source that lets a localhost page frame it.
 */
export function frameBlocker(headers: Headers): string | undefined {
  const xfo = headers.get('x-frame-options')
  if (xfo?.trim()) return `X-Frame-Options: ${xfo.trim()}`
  const csp = headers.get('content-security-policy')
  if (!csp) return undefined
  for (const directive of csp.split(/[;,]/)) {
    const [name, ...sources] = directive.trim().split(/\s+/)
    if (name?.toLowerCase() !== 'frame-ancestors') continue
    if (!sources.some(allowsRuncastle)) return `Content-Security-Policy: ${directive.trim()}`
  }
  return undefined
}

/**
 * Ask the design server for `path` and say which header stops it being framed,
 * if one does. A server that does not answer within `timeoutMs` (or at all) says
 * nothing: other checks own a server that is down.
 */
export async function designFrameBlocker(serverUrl: string, path: string, timeoutMs = 3_000): Promise<string | undefined> {
  try {
    const res = await fetch(new URL(path, serverUrl), { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' })
    await res.body?.cancel().catch(() => undefined)
    return frameBlocker(res.headers)
  } catch {
    return undefined
  }
}
