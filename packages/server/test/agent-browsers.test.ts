import { spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  agentBrowserEnv,
  browsersDir,
  browsersRoot,
  closeBrowsers,
  type CloseBrowsersDeps,
  closeLeftoverBrowsers,
  runCommand,
} from '../src/services/agent-browsers'
import type { ProcInfo } from '../src/services/leftover-agents'
import { processesWith, until } from './helpers/processes'

/**
 * Closing what agents opened with agent-browser (agents-leave-no-browsers-behind):
 * everything a thread's own sessions run goes, and nothing else is touched.
 */

const STARTED = 1_800_000_000_000
const CHROME = '/opt/chrome --user-data-dir=/tmp/agent-browser-chrome-1'

/** A helper with its Chrome (in a group of its own, as agent-browser starts it), and a recorder when it records. */
function browserOf(pid: number, opts: { recording?: boolean } = {}): ProcInfo[] {
  const at = { startedAt: STARTED }
  return [
    { pid, ppid: 1, pgid: pid, command: '/x/agent-browser-linux-x64', exe: '/x/agent-browser-linux-x64', ...at },
    { pid: pid + 1, ppid: pid, pgid: pid + 1, command: CHROME, exe: '/opt/chrome', ...at },
    // Its own parent exited, so it is init's by now, still in Chrome's group.
    { pid: pid + 2, ppid: 1, pgid: pid + 1, command: '/opt/chrome --type=zygote', exe: '/opt/chrome', ...at },
    ...(opts.recording ? [{ pid: pid + 3, ppid: pid, pgid: pid, command: 'ffmpeg -y', exe: '/usr/bin/ffmpeg', ...at }] : []),
  ]
}

/** The person's own Chrome, and an agent-browser session of theirs. */
const PERSONS: ProcInfo[] = [
  { pid: 900, ppid: 1, pgid: 900, command: '/opt/chrome', exe: '/opt/chrome', startedAt: STARTED },
  ...browserOf(950),
]

/** A machine of canned processes: `onRun` is what an agent-browser command does to it, killing removes one and its children. */
function machine(procs: ProcInfo[], onRun: (args: string[], kill: (pid: number) => void) => boolean | Promise<boolean>) {
  const live = new Map(procs.map((p) => [p.pid, p]))
  const kill = (pid: number): void => {
    live.delete(pid)
    for (const p of [...live.values()]) if (p.ppid === pid) kill(p.pid)
  }
  const ran: string[][] = []
  const envs: (Record<string, string> | undefined)[] = []
  const stopped: number[] = []
  const deps: CloseBrowsersDeps = {
    findBrowser: () => '/bin/agent-browser',
    run: async (_bin, args, opts) => {
      ran.push([...args])
      envs.push(opts.env)
      return onRun([...args], kill)
    },
    list: async () => [...live.values()],
    alive: (pid) => live.has(pid),
    stop: async (pid) => {
      stopped.push(pid)
      kill(pid)
      return { gone: true, forced: true }
    },
  }
  return { deps, ran, envs, stopped, live: () => [...live.keys()].sort((a, b) => a - b) }
}

/** agent-browser that does as asked: `close` ends the helper on `pid` and all it runs. */
const obedient = (pids: Record<string, number>) => (args: string[], kill: (pid: number) => void) => {
  if (args[2] === 'close') {
    const pid = pids[args[1]!]!
    for (const p of [pid, pid + 2]) kill(p)
  }
  return true
}

/** What a helper leaves in its thread's folder as it starts. */
function opened(threadId: string, session: string, pid: number, at = STARTED): void {
  const dir = browsersDir(threadId)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${session}.pid`)
  writeFileSync(file, String(pid))
  utimesSync(file, at / 1000, at / 1000)
}

let logged: string[]
beforeEach(() => {
  logged = []
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(browsersRoot(), { recursive: true, force: true })
})

const quick = { goneMs: 0 }

describe('closeBrowsers', () => {
  it('stops the recording, then closes, in the thread’s own folder, and kills nothing that closed', async () => {
    opened('wkr_1', 'review-wkr_1', 100)
    const m = machine([...browserOf(100, { recording: true }), ...PERSONS], obedient({ 'review-wkr_1': 100 }))

    expect(await closeBrowsers('wkr_1', { ...quick, deps: m.deps })).toEqual({ gone: true, killed: [] })
    expect(m.ran).toEqual([
      ['--session', 'review-wkr_1', 'record', 'stop'],
      ['--session', 'review-wkr_1', 'close'],
    ])
    expect(m.envs[0]).toEqual(agentBrowserEnv('wkr_1', 'review-wkr_1'))
    expect(m.stopped).toEqual([])
    expect(m.live()).toEqual([900, 950, 951, 952])
    expect(existsSync(browsersDir('wkr_1'))).toBe(false)
  })

  it('closes a review that recorded no video', async () => {
    opened('wkr_1', 'review-wkr_1', 100)
    const m = machine(browserOf(100), obedient({ 'review-wkr_1': 100 }))

    expect(await closeBrowsers('wkr_1', { ...quick, deps: m.deps })).toEqual({ gone: true, killed: [] })
    expect(m.ran).toEqual([['--session', 'review-wkr_1', 'close']])
    expect(m.live()).toEqual([])
  })

  it('kills the whole tree of a helper that never answers, and says what it killed', async () => {
    opened('wkr_1', 'review-wkr_1', 100)
    const m = machine([...browserOf(100, { recording: true }), ...PERSONS], () => false)

    const outcome = await closeBrowsers('wkr_1', { ...quick, deps: m.deps })
    expect(outcome.gone).toBe(true)
    expect(outcome.killed.sort()).toEqual([100, 101, 102, 103])
    expect(m.live()).toEqual([900, 950, 951, 952])
    expect(logged.join('\n')).toContain('`record stop` failed or did not answer in time')
    expect(logged.join('\n')).toMatch(/killed .*agent-browser-linux-x64 \(100\).*chrome \(101\)/)
    expect(logged.join('\n')).toContain('ffmpeg (103)')
  })

  it('never takes a command’s word for it: a helper that said it closed and still runs is killed', async () => {
    opened('wkr_1', 'review-wkr_1', 100)
    const m = machine(browserOf(100, { recording: true }), () => true)

    expect((await closeBrowsers('wkr_1', { ...quick, deps: m.deps })).killed).toContain(100)
    expect(m.live()).toEqual([])
  })

  it('kills the Chrome a closed helper left behind', async () => {
    opened('sess_1', 'ch1', 100)
    const procs = browserOf(100)
    // The helper goes alone, as after a forced end of its own: its Chrome is init's now.
    const m = machine(procs, (args, kill) => {
      if (args[2] === 'close') {
        procs[1]!.ppid = 1
        kill(100)
      }
      return true
    })

    await closeBrowsers('sess_1', { ...quick, deps: m.deps })
    expect(m.live()).toEqual([])
  })

  it.each<[string, (dir: string) => ProcInfo['env']]>([
    ['Linux', (dir) => ({ AGENT_BROWSER_SOCKET_DIR: dir })],
    ['macOS', (dir) => ({ raw: `${CHROME} HOME=/x AGENT_BROWSER_SOCKET_DIR=${dir} LANG=C` })],
  ])('kills the Chrome of a helper that died earlier, by the folder it carries (%s)', async (_os, envFor) => {
    opened('sess_1', 'ch1', 100)
    opened('sess_1', 'ch2', 200)
    const [, chrome, zygote] = browserOf(100)
    const orphan = (p: ProcInfo, dir: string, by: number): ProcInfo => ({ ...p, pid: p.pid + by, pgid: p.pgid! + by, ppid: 1, env: envFor(dir) })
    const mine = [chrome!, zygote!].map((p) => orphan(p, browsersDir('sess_1'), 0))
    const theirs = [chrome!, zygote!].map((p) => orphan(p, browsersDir('sess_2'), 300))
    // The agent's own shell carries the folder too, and is not a browser.
    const shell: ProcInfo = { pid: 500, ppid: 1, pgid: 500, command: 'bash', exe: '/bin/bash', startedAt: STARTED, env: envFor(browsersDir('sess_1')) }
    const m = machine([...mine, ...theirs, shell, ...browserOf(200), ...PERSONS], obedient({ ch2: 200 }))

    expect((await closeBrowsers('sess_1', { ...quick, deps: m.deps })).gone).toBe(true)
    expect(m.live()).toEqual([401, 402, 500, 900, 950, 951, 952])
    expect(m.stopped.filter((pid) => pid >= 200)).toEqual([])
  })

  it('kills nothing when the pid now belongs to another program', async () => {
    opened('wkr_1', 'review-wkr_1', 900)
    const m = machine(PERSONS, () => true)

    expect(await closeBrowsers('wkr_1', { ...quick, deps: m.deps })).toEqual({ gone: true, killed: [] })
    expect(m.ran).toEqual([])
    expect(m.stopped).toEqual([])
    expect(m.live()).toEqual([900, 950, 951, 952])
    expect(logged.join('\n')).toContain('pid 900 is now chrome, left alone')
  })

  it('kills nothing when the pid now belongs to an agent-browser started later', async () => {
    opened('wkr_1', 'review-wkr_1', 950, STARTED - 3_600_000)
    const m = machine(PERSONS, () => true)

    await closeBrowsers('wkr_1', { ...quick, deps: m.deps })
    expect(m.live()).toEqual([900, 950, 951, 952])
  })

  it('closes every session a chat opened, whatever it named them, and no other chat’s', async () => {
    opened('sess_1', 'ch1', 100)
    opened('sess_1', 'login check', 200)
    opened('sess_2', 'ch1', 300)
    const m = machine([...browserOf(100), ...browserOf(200), ...browserOf(300), ...PERSONS], obedient({ ch1: 100, 'login check': 200 }))

    expect((await closeBrowsers('sess_1', { ...quick, deps: m.deps })).gone).toBe(true)
    expect(m.live()).toEqual([300, 301, 302, 900, 950, 951, 952])
    expect(existsSync(browsersDir('sess_2'))).toBe(true)
  })

  it('leaves alone a session the chat opened again meanwhile', async () => {
    opened('sess_1', 'ch1', 100)
    const m = machine([...browserOf(100, { recording: true }), ...browserOf(200)], (args, kill) => {
      if (args[2] === 'record') {
        for (const pid of [100, 102]) kill(pid)
        opened('sess_1', 'ch1', 200)
      }
      return true
    })

    expect((await closeBrowsers('sess_1', { ...quick, deps: m.deps })).gone).toBe(true)
    expect(m.ran).toEqual([['--session', 'ch1', 'record', 'stop']])
    expect(m.live()).toEqual([200, 201, 202])
    expect(existsSync(browsersDir('sess_1'))).toBe(true)
  })

  it('asks but never kills when the machine will not list its processes, and says it is not confirmed', async () => {
    opened('sess_1', 'ch1', 100)
    const m = machine(browserOf(100), () => false)

    expect(await closeBrowsers('sess_1', { ...quick, deps: { ...m.deps, list: async () => [] } })).toEqual({ gone: false, killed: [] })
    expect(m.ran).toHaveLength(2)
    expect(m.stopped).toEqual([])
    expect(existsSync(browsersDir('sess_1'))).toBe(true)
  })

  it('does nothing for a thread that opened no browser, and never rejects', async () => {
    const m = machine(PERSONS, () => true)
    expect(await closeBrowsers('sess_none', { deps: m.deps })).toEqual({ gone: true, killed: [] })
    opened('sess_1', 'ch1', 100)
    const broken = { ...m.deps, list: () => Promise.reject(new Error('no ps')) }
    expect(await closeBrowsers('sess_1', { deps: broken })).toEqual({ gone: false, killed: [] })
  })

  it('shares one close between two callers', async () => {
    opened('wkr_1', 'review-wkr_1', 100)
    const m = machine(browserOf(100), obedient({ 'review-wkr_1': 100 }))
    await Promise.all([closeBrowsers('wkr_1', { ...quick, deps: m.deps }), closeBrowsers('wkr_1', { ...quick, deps: m.deps })])
    expect(m.ran).toHaveLength(1)
  })
})

describe('closeLeftoverBrowsers', () => {
  it('closes what threads no longer running left, and leaves a running one’s', async () => {
    opened('sess_gone', 'ch1', 100)
    opened('sess_live', 'ch2', 200)
    const m = machine([...browserOf(100), ...browserOf(200), ...PERSONS], obedient({ ch1: 100, ch2: 200 }))

    expect(await closeLeftoverBrowsers((id) => id === 'sess_live', { ...quick, deps: m.deps })).toEqual({ threads: 1, left: 0 })
    expect(m.live()).toEqual([200, 201, 202, 900, 950, 951, 952])
  })

  it('is nothing on an install where no agent opened a browser', async () => {
    expect(await closeLeftoverBrowsers(() => false)).toEqual({ threads: 0, left: 0 })
  })
})

describe('the folder', () => {
  it('leaves room for a session’s socket path, whatever the data folder', () => {
    const longest = join(browsersRoot('linux'), 'sess_WSLn3lGWa7m_', `${'n'.repeat(30)}.sock`)
    expect(longest.length).toBeLessThanOrEqual(103)
  })
})

// A real helper that ignores everything, with children in and out of its group.
describe.runIf(process.platform === 'linux')('against real processes', () => {
  it('kills a helper that hangs with all it started, once the commands ran out of time', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'rc-ab-'))
    try {
      const helper = join(bin, 'agent-browser-fake')
      copyFileSync('/bin/bash', helper)
      chmodSync(helper, 0o755)
      const cli = join(bin, 'agent-browser')
      writeFileSync(cli, '#!/bin/bash\nsleep 987654\n')
      chmodSync(cli, 0o755)
      const dir = browsersDir('sess_real')
      mkdirSync(dir, { recursive: true })
      const pidFile = join(dir, 'ch1.pid')
      const child = spawn(helper, ['-c', `trap '' TERM; setsid sleep 987655 & sleep 987656 & echo $$ > '${pidFile}'; while :; do sleep 1; done`], {
        detached: true,
        stdio: 'ignore',
      })
      await until(() => existsSync(pidFile) && processesWith('987655').length > 0 && processesWith('987656').length > 0, 'the helper to start')

      const outcome = await closeBrowsers('sess_real', { commandTimeoutMs: 300, goneMs: 200, deps: { findBrowser: () => cli } })
      expect(outcome.gone).toBe(true)
      expect(outcome.killed).toContain(child.pid)
      await until(() => ['987654', '987655', '987656'].every((n) => processesWith(`sleep ${n}`).length === 0), 'everything to be gone')
    } finally {
      rmSync(bin, { recursive: true, force: true })
    }
  }, 20_000)
})

// The real command runner, against the shim npm installs on Windows: a `.CMD`
// that cannot be spawned directly. Before it went through its interpreter, every
// stop/close failed silently with EINVAL and the recording was never finalized.
describe.runIf(process.platform === 'win32')('runCommand against an npm .cmd shim', () => {
  it('runs it, from a path with a space, with its arguments intact', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rc shim '))
    try {
      const shim = join(dir, 'agent-browser.CMD')
      writeFileSync(shim, '@if "%~1 %~2 %~3 %~4"=="--session review-tkt_abc record stop" (exit /b 0) else (exit /b 9)\r\n')
      expect(await runCommand(shim, ['--session', 'review-tkt_abc', 'record', 'stop'])).toBe(true)
      expect(await runCommand(shim, ['--session', 'review-tkt_abc', 'close'])).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
