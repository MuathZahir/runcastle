import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { dataDir } from '@runcastle/core/paths'
import { OWN_GROUP, processAlive, stopProcessTree } from '../pty/kill-tree'
import { spawnTargetFor } from '../util/resolve-executable'
import { listProcesses, type ProcInfo } from './leftover-agents'

/**
 * The browsers agents open with agent-browser, and closing them
 * (agents-leave-no-browsers-behind).
 *
 * agent-browser runs one helper process per named session, detached from
 * whoever asked for it; Chrome and the recorder's ffmpeg are the helper's
 * children. So stopping an agent never stops its browsers. Every chat, worker
 * and review therefore gets its own folder for agent-browser's session files
 * (decision 1): whatever an agent names a session, its `<session>.pid` lands
 * there, and closing a thread's browsers is closing what its folder lists. The
 * human's own sessions are never in one.
 */

/** The CLI agents drive a browser with. */
export const AGENT_BROWSER_BIN = 'agent-browser'

/**
 * The oldest agent-browser the health check is happy with (decision 4). Older
 * ones can hang `record stop` for good: ffmpeg fills an error pipe nobody reads.
 * By 0.41.1 ffmpeg logs errors only and waits on it are bounded, a helper quits
 * after an idle hour, and on Windows same-named sessions in different folders
 * stay apart.
 */
export const MIN_AGENT_BROWSER_VERSION = '0.41.1'

/** Resolve an executable directly from PATH without a platform-specific shell command. */
export function findOnPath(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  const suffixes = platform === 'win32'
    ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : ['']
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const candidate = join(dir, `${bin}${suffix}`)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

// --- where a thread's sessions live ------------------------------------------------

/**
 * How long the root may be before it moves to `/tmp`: a session's Unix socket
 * path (`<root>/<thread id>/<session>.sock`) may not pass 103 bytes, and
 * agent-browser refuses to start past that.
 */
const ROOT_MAX = 45

/** The folder every thread's agent-browser folder sits in: this install's data folder, or a short stand-in for a long one. */
export function browsersRoot(platform: NodeJS.Platform = process.platform): string {
  const root = join(dataDir(), 'browsers')
  if (platform === 'win32' || root.length <= ROOT_MAX) return root
  return `/tmp/runcastle-browsers-${createHash('sha256').update(root).digest('hex').slice(0, 10)}`
}

/** One thread's agent-browser folder. */
export function browsersDir(threadId: string): string {
  return join(browsersRoot(), threadId)
}

/** The session a drive review's browser runs in, which its screenshots are taken from. */
export function reviewBrowserSession(workerId: string): string {
  return `review-${workerId}`
}

/**
 * What points agent-browser at one thread's folder: for the agent's process,
 * and for every call the server makes on its sessions. Only where the files are
 * and the default session name, never a launch setting: agent-browser relaunches
 * a session whose launch settings differ between two callers, which once made
 * every review screenshot a fresh blank page.
 *
 * The default name is the thread's own because agent-browser before 0.40 can, on
 * Windows, connect two same-named sessions in different folders. The namespace
 * is emptied because one set on the machine would move the files into a subfolder.
 */
export function agentBrowserEnv(threadId: string, session = threadId): Record<string, string> {
  return {
    AGENT_BROWSER_SOCKET_DIR: browsersDir(threadId),
    AGENT_BROWSER_SESSION: session,
    AGENT_BROWSER_NAMESPACE: '',
  }
}

// --- running agent-browser ----------------------------------------------------------

export interface RunCommandOptions {
  timeoutMs?: number
  /** Set over the server's own environment. */
  env?: Record<string, string>
}

const COMMAND_TIMEOUT_MS = 10_000

/**
 * Run one command to its end, or to its time limit, when it is ended with
 * everything it started. Spawned without a shell, and settles under Bun/Windows
 * even when a child misbehaves. `bin` is usually npm's `agent-browser.CMD` shim
 * on Windows, which cannot be started directly (EINVAL), so it goes through its
 * interpreter. True when it exited 0 in time.
 */
export function runCommand(bin: string, args: readonly string[], opts: RunCommandOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const settle = (ok: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    let pid: number | undefined
    const timer = setTimeout(() => {
      if (pid !== undefined && !settled) void stopProcessTree(pid, { group: OWN_GROUP, graceMs: 500, label: `${AGENT_BROWSER_BIN} ${args.join(' ')}` })
      settle(false)
    }, opts.timeoutMs ?? COMMAND_TIMEOUT_MS)
    timer.unref?.()

    try {
      const target = spawnTargetFor(bin, [...args])
      const child = spawn(target.file, target.args, {
        windowsHide: true,
        stdio: 'ignore',
        detached: OWN_GROUP,
        env: { ...process.env, ...opts.env },
      })
      pid = child.pid
      child.on('exit', (code) => settle(code === 0))
      child.on('close', (code) => settle(code === 0))
      child.on('error', () => settle(false))
    } catch {
      settle(false)
    }
  })
}

// --- closing a thread's browsers ------------------------------------------------------

export interface CloseBrowsersDeps {
  /** Resolve the agent-browser executable, or undefined when it is unavailable. */
  readonly findBrowser: () => string | undefined
  /** Run one agent-browser command to its end or its time limit. */
  readonly run: (bin: string, args: readonly string[], opts: RunCommandOptions) => Promise<boolean>
  /** Every process this user can see; empty when the platform would not say. */
  readonly list: () => Promise<ProcInfo[]>
  readonly alive: (pid: number) => boolean
  readonly stop: typeof stopProcessTree
}

export interface CloseBrowsersOptions {
  /** Each agent-browser command's own time limit. */
  readonly commandTimeoutMs?: number
  /** How long the helper and its children get to go after a close. */
  readonly goneMs?: number
  /** System boundaries exposed for tests. */
  readonly deps?: Partial<CloseBrowsersDeps>
}

export interface CloseBrowsersOutcome {
  /** Nothing the thread's sessions ran is left. */
  readonly gone: boolean
  /** The processes that had to be killed. */
  readonly killed: number[]
}

/** How long the helper and its children get to go once they said they closed. */
const GONE_MS = 3_000
const GONE_POLL_MS = 100
/** How long each process gets to quit when asked, before it is forced. */
const KILL_GRACE_MS = 1_000

/**
 * How much later than its own pid file a helper may read as started: the file is
 * written just after the start, and the two clocks round differently. A process
 * that got the pid later, once the helper had gone, starts after that.
 */
const START_SLACK_MS = 5_000

/** The profile folder agent-browser makes for a Chrome it starts; the person's own Chrome never has one. */
const TEMP_PROFILE = 'agent-browser-chrome-'
/** Where agent-browser keeps the Chrome it downloads. */
const OWN_CHROMES = '/.agent-browser/browsers/'

const REAL_DEPS: CloseBrowsersDeps = {
  findBrowser: () => findOnPath(AGENT_BROWSER_BIN),
  run: runCommand,
  list: () => listProcesses(),
  alive: processAlive,
  stop: stopProcessTree,
}

function log(message: string): void {
  console.error(`[agent-browsers] ${message}`)
}

/** One `<session>.pid` in a thread's folder. */
interface SessionFile {
  name: string
  pid: number
  /** When the file was written, which is when the helper started. */
  writtenAt: number
}

function readSession(dir: string, name: string): SessionFile | undefined {
  try {
    const path = join(dir, `${name}.pid`)
    const pid = Number(readFileSync(path, 'utf8').trim())
    return Number.isInteger(pid) && pid > 1 ? { name, pid, writtenAt: statSync(path).mtimeMs } : undefined
  } catch {
    return undefined
  }
}

function readSessions(dir: string): SessionFile[] {
  let files: string[]
  try {
    files = readdirSync(dir)
  } catch {
    return []
  }
  return files.flatMap((file) => (file.endsWith('.pid') ? (readSession(dir, file.slice(0, -'.pid'.length)) ?? []) : []))
}

/** The program a process runs, for a log line and to tell agent-browser's own. */
function programOf(p: ProcInfo): string {
  return (p.exe ?? p.command.split(' ')[0] ?? '').split(/[\\/]/).pop() || 'unknown'
}

function isAgentBrowser(p: ProcInfo): boolean {
  return programOf(p).toLowerCase().startsWith(AGENT_BROWSER_BIN)
}

/**
 * `roots` and everything under them: children by parent, and on POSIX the
 * members of every process group one of them leads, since a Chrome child whose
 * parent exited is init's by then but still in Chrome's group.
 */
function treeOf(procs: readonly ProcInfo[], roots: readonly ProcInfo[]): ProcInfo[] {
  const tree = new Map(roots.map((p) => [p.pid, p]))
  for (let grew = true; grew; ) {
    grew = false
    for (const p of procs) {
      if (tree.has(p.pid)) continue
      const leader = p.pgid !== undefined ? tree.get(p.pgid) : undefined
      if (tree.has(p.ppid) || (leader && leader.pgid === leader.pid)) {
        tree.set(p.pid, p)
        grew = true
      }
    }
  }
  return [...tree.values()]
}

/** Whether a process was started with a thread's agent-browser folder in its environment; false where that cannot be read (Windows). */
function carries(p: ProcInfo, dir: string): boolean {
  if (!p.env) return false
  if ('raw' in p.env && typeof p.env.raw === 'string') return ` ${p.env.raw} `.includes(` AGENT_BROWSER_SOCKET_DIR=${dir} `)
  return (p.env as Record<string, string>).AGENT_BROWSER_SOCKET_DIR === dir
}

/**
 * The Chromes helpers that are gone left behind. Windows keeps a dead parent's
 * pid on its children. Elsewhere they are init's by then, but they still carry
 * the thread's folder; one whose helper lives is that helper's.
 */
function orphansOf(session: SessionFile, procs: readonly ProcInfo[], dir: string): ProcInfo[] {
  const helpers = new Set(procs.filter(isAgentBrowser).map((p) => p.pid))
  const helped = new Set(treeOf(procs, procs.filter((p) => helpers.has(p.pid))).map((p) => p.pid))
  return procs.filter((p) => {
    if (helped.has(p.pid)) return false
    if (p.ppid === session.pid && p.command.includes(TEMP_PROFILE)) return true
    return carries(p, dir) && (p.command.includes(TEMP_PROFILE) || (p.exe ?? '').includes(OWN_CHROMES))
  })
}

/**
 * What of `procs` belongs to a session: its helper with everything it started,
 * when the pid in its file is still an agent-browser process started by the time
 * the file was written. Pids get reused, so anything else there is left alone.
 * With the helper gone, the Chromes it left behind.
 */
function ownedBy(session: SessionFile, procs: readonly ProcInfo[], dir: string, where: string): { helper?: ProcInfo; tree: ProcInfo[] } {
  const at = procs.find((p) => p.pid === session.pid)
  if (!at) return { tree: treeOf(procs, orphansOf(session, procs, dir)) }
  if (isAgentBrowser(at) && at.startedAt !== undefined && at.startedAt <= session.writtenAt + START_SLACK_MS) {
    return { helper: at, tree: treeOf(procs, [at]) }
  }
  log(`${where}: its helper is gone and pid ${at.pid} is now ${programOf(at)}, left alone`)
  return { tree: [] }
}

/** The same process, and not a later one with its pid. The start is read off the clock each time, so it may shift a little. */
function same(a: ProcInfo, b: ProcInfo): boolean {
  return a.pid === b.pid && Math.abs((a.startedAt ?? 0) - (b.startedAt ?? 0)) < START_SLACK_MS
}

async function goneWithin(pids: number[], ms: number, alive: (pid: number) => boolean): Promise<boolean> {
  const until = Date.now() + ms
  while (pids.some(alive)) {
    if (Date.now() >= until) return false
    await new Promise((resolve) => setTimeout(resolve, GONE_POLL_MS))
  }
  return true
}

/** Close one session: ask agent-browser, each command within its own limit, then kill whatever is left. */
async function closeSession(
  threadId: string,
  dir: string,
  session: SessionFile,
  before: readonly ProcInfo[],
  deps: CloseBrowsersDeps,
  options: CloseBrowsersOptions,
): Promise<CloseBrowsersOutcome> {
  const where = `${threadId} session ${session.name}`
  const { helper, tree } = ownedBy(session, before, dir, where)
  // With no process list (the platform would not say) agent-browser can still be asked.
  const listed = before.length > 0
  const bin = deps.findBrowser()
  // `dashboard.pid` is agent-browser's own dashboard, not a session: there is nothing to ask.
  if (bin && session.name !== 'dashboard' && (helper || !listed)) {
    const ask = async (...args: string[]): Promise<void> => {
      // A chat that started again may have opened the name anew: that session is not this one's to close.
      if (readSession(dir, session.name)?.pid !== session.pid) return
      const ok = await deps.run(bin, ['--session', session.name, ...args], {
        env: agentBrowserEnv(threadId, session.name),
        timeoutMs: options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS,
      })
      if (!ok) log(`${where}: \`${args.join(' ')}\` failed or did not answer in time`)
    }
    // Only a session that records is asked to stop recording, so its video is finished before the close.
    if (!listed || tree.some((p) => programOf(p).toLowerCase().startsWith('ffmpeg'))) await ask('record', 'stop')
    await ask('close')
  }
  if (!listed) {
    const gone = await goneWithin([session.pid], options.goneMs ?? GONE_MS, deps.alive)
    if (!gone) log(`${where}: pid ${session.pid} still runs and could not be checked, so it was not killed`)
    return { gone, killed: [] }
  }
  if (tree.length === 0) return { gone: true, killed: [] }
  if (await goneWithin(tree.map((p) => p.pid), helper ? (options.goneMs ?? GONE_MS) : 0, deps.alive)) return { gone: true, killed: [] }

  const now = await deps.list()
  const roots = tree.flatMap((was) => now.find((p) => same(p, was)) ?? [])
  // What it started since the first look goes too.
  const left = treeOf(now, roots)
  if (now.length > 0 && left.length === 0) return { gone: true, killed: [] }
  // The helper first: it takes most of its tree along. Then whatever outlived it.
  for (const p of left) {
    if (deps.alive(p.pid)) await deps.stop(p.pid, { group: p.pgid === p.pid, graceMs: KILL_GRACE_MS, label: `${where}: ${programOf(p)}` })
  }
  const gone = now.length > 0 && !left.some((p) => deps.alive(p.pid))
  const names = left.map((p) => `${programOf(p)} (${p.pid})`).join(', ')
  log(gone ? `${where}: did not close by itself, killed ${names}` : `${where}: NOT confirmed closed; still running or unknown: ${names || `pid ${session.pid}`}`)
  return { gone, killed: left.map((p) => p.pid) }
}

async function closeFolder(threadId: string, options: CloseBrowsersOptions): Promise<CloseBrowsersOutcome> {
  const deps = { ...REAL_DEPS, ...options.deps }
  const dir = browsersDir(threadId)
  try {
    const sessions = readSessions(dir)
    const procs = sessions.length > 0 ? await deps.list() : []
    const outcomes = await Promise.all(sessions.map((s) => closeSession(threadId, dir, s, procs, deps, options)))
    const gone = outcomes.every((o) => o.gone)
    // Kept while anything is unaccounted for, or a session opened meanwhile: the next close reads it.
    if (gone && readSessions(dir).every((s) => sessions.some((was) => was.name === s.name && was.pid === s.pid))) {
      rmSync(dir, { recursive: true, force: true })
    }
    return { gone, killed: outcomes.flatMap((o) => o.killed) }
  } catch (err) {
    log(`${threadId}: closing its browsers failed: ${err instanceof Error ? err.message : String(err)}`)
    return { gone: false, killed: [] }
  }
}

const closing = new Map<string, Promise<CloseBrowsersOutcome>>()

/**
 * Close every browser a thread's agent opened, with its recorder and helper,
 * killing what does not close. Two callers at once share one close. Never rejects.
 */
export function closeBrowsers(threadId: string, options: CloseBrowsersOptions = {}): Promise<CloseBrowsersOutcome> {
  const running = closing.get(threadId)
  if (running) return running
  const close = closeFolder(threadId, options).finally(() => closing.delete(threadId))
  closing.set(threadId, close)
  return close
}

/** Resolves once every close now under way is done: the shutdown waits on it, within its own limit. */
export async function browsersClosed(): Promise<void> {
  await Promise.all(closing.values())
}

/**
 * The clean at start (decision 5): close what threads no longer running left
 * open, after a crash, a restart, or a close that could not be finished. Only
 * this install's own folders are read.
 */
export async function closeLeftoverBrowsers(
  isRunning: (threadId: string) => boolean,
  options: CloseBrowsersOptions = {},
): Promise<{ threads: number; left: number }> {
  let ids: string[]
  try {
    ids = readdirSync(browsersRoot())
  } catch {
    return { threads: 0, left: 0 }
  }
  const open = ids.filter((id) => !isRunning(id))
  const outcomes = await Promise.all(open.map((id) => closeBrowsers(id, options)))
  return { threads: open.length, left: outcomes.filter((o) => !o.gone).length }
}
