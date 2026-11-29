import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exitCodeOf, restartArgs } from '../src/util/bunfig-restart'
import { resolveBun } from './helpers/bun'
import { envWithoutAnthropicKey, SENTINEL_KEY } from './helpers/dotenv-sentinel'

/**
 * the-runcastle-server-ignores-a-project-s-bunfig-toml: started in a folder with
 * a bunfig.toml, the runcastle bin starts itself again without it. Bun runs the
 * folder's preload in the first process before any of our code, so the proof is
 * that the preload never runs in the process that goes on to run runcastle.
 */

const bun = resolveBun()
const serverSrc = resolve(__dirname, '..', 'src')
const RESTART_LINE = "ignoring this folder's bunfig.toml"

interface Folder {
  dir: string
  /** A script that runs the bin's two boot steps, then prints what its process saw. */
  probe: string
  /** The pids of every process the folder's preload ran in. */
  preloadPids: () => number[]
  cleanup: () => void
}

/**
 * A project folder whose bunfig.toml preloads a script that records the pid of
 * each process it runs in and marks that process's globals.
 */
function makeFolder(withBunfig = true): Folder {
  const dir = mkdtempSync(join(tmpdir(), 'rc-bunfig-restart-'))
  const record = join(dir, 'preload-pids.txt')
  if (withBunfig) writeFileSync(join(dir, 'bunfig.toml'), 'preload = ["./preload.ts"]\n')
  writeFileSync(
    join(dir, 'preload.ts'),
    `require('node:fs').appendFileSync(${JSON.stringify(record)}, process.pid + '\\n');\n(globalThis as any).__preloaded = true\n`,
  )
  const probe = join(dir, 'probe.ts')
  writeFileSync(
    probe,
    `import ${JSON.stringify(join(serverSrc, 'bin', 'no-dotenv.ts'))}\n` +
      `import { restartedWithoutBunfig } from ${JSON.stringify(join(serverSrc, 'util', 'bunfig-restart.ts'))}\n` +
      'const code = await restartedWithoutBunfig()\n' +
      'if (code !== null) process.exit(code)\n' +
      'process.stdout.write(JSON.stringify({ pid: process.pid, preloaded: (globalThis as any).__preloaded === true, args: process.argv.slice(2), key: process.env.ANTHROPIC_API_KEY ?? "<unset>" }))\n' +
      'process.exit(Number(process.env.PROBE_EXIT ?? 0))\n',
  )
  return {
    dir,
    probe,
    preloadPids: () =>
      existsSync(record)
        ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map(Number)
        : [],
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function runIn(folder: Folder, args: readonly string[], env: NodeJS.ProcessEnv = envWithoutAnthropicKey()) {
  return spawnSync(bun!, args, { cwd: folder.dir, env, encoding: 'utf8', timeout: 30_000 })
}

describe('the restart plan', () => {
  const base = { cwd: '/p', main: '/rc/bin/runcastle.js', argv: ['serve'], exists: () => true }

  it('restarts the same script with the same arguments, keeping Bun flags but the ones the helper adds', () => {
    expect(restartArgs({ ...base, execArgv: ['--hot', '--no-env-file'] })).toEqual(['--hot', '/rc/bin/runcastle.js', 'serve'])
  })

  it('does nothing without a bunfig.toml in the start folder', () => {
    expect(restartArgs({ ...base, execArgv: [], exists: () => false })).toBeNull()
  })

  it('does nothing once a config is chosen, in any spelling Bun takes', () => {
    for (const flag of ['--config=/x.toml', '-c=/x.toml', '--config', '-c'])
      expect(restartArgs({ ...base, execArgv: [flag] })).toBeNull()
  })

  it('passes on the child\'s exit code, or 128 plus its signal', () => {
    expect(exitCodeOf(3, null)).toBe(3)
    expect(exitCodeOf(0, null)).toBe(0)
    if (process.platform !== 'win32') expect(exitCodeOf(null, 'SIGTERM')).toBe(143)
  })
})

describe.skipIf(!bun)('real Bun started in a folder whose bunfig.toml preloads a script', () => {
  let folder: Folder
  beforeEach(() => {
    folder = makeFolder()
  })
  afterEach(() => folder.cleanup())

  it('runs the preload in a plain Bun process (the control)', () => {
    const plain = join(folder.dir, 'plain.ts')
    writeFileSync(plain, 'process.stdout.write(String(process.pid))\n')
    const r = runIn(folder, ['run', plain])
    expect(r.status, r.stderr).toBe(0)
    expect(folder.preloadPids()).toEqual([Number(r.stdout)])
  })

  it('never runs the preload in the process that goes on to run runcastle', () => {
    const r = runIn(folder, ['run', folder.probe])
    expect(r.status, r.stderr).toBe(0)
    const seen = JSON.parse(r.stdout) as { pid: number; preloaded: boolean }
    expect(seen.preloaded).toBe(false)
    const pids = folder.preloadPids()
    expect(pids).toHaveLength(1) // the first process only
    expect(pids).not.toContain(seen.pid)
    expect(r.stderr).toContain(RESTART_LINE)
  })

  it('passes the arguments through and the exit code back', () => {
    const r = runIn(folder, ['run', folder.probe, 'serve', '--flag'], { ...envWithoutAnthropicKey(), PROBE_EXIT: '3' })
    expect(r.status, r.stderr).toBe(3)
    expect((JSON.parse(r.stdout) as { args: string[] }).args).toEqual(['serve', '--flag'])
  })

  it('keeps a .env in the same folder out of the restarted process', () => {
    writeFileSync(join(folder.dir, '.env'), `ANTHROPIC_API_KEY=${SENTINEL_KEY}\n`)
    const r = runIn(folder, ['run', folder.probe])
    expect(r.status, r.stderr).toBe(0)
    expect((JSON.parse(r.stdout) as { key: string }).key).toBe('<unset>')
    expect(r.stderr).not.toContain(SENTINEL_KEY)
  })

  it('starts one child however often the bin runs again in the first process (a `bun --hot` reload)', () => {
    const twice = join(folder.dir, 'twice.ts')
    writeFileSync(
      twice,
      `import { restartedWithoutBunfig } from ${JSON.stringify(join(serverSrc, 'util', 'bunfig-restart.ts'))}\n` +
        'const [a, b] = await Promise.all([restartedWithoutBunfig(), restartedWithoutBunfig()])\n' +
        'if (a !== null) process.exit(a === b ? a : 99)\n' +
        "process.stdout.write('child\\n')\n",
    )
    const r = runIn(folder, ['run', twice])
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toBe('child\n')
    expect(r.stderr.split(RESTART_LINE)).toHaveLength(2)
  })

  it('works through the real bin', () => {
    const r = runIn(folder, [join(serverSrc, 'bin', 'runcastle.ts'), '--version'])
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/)
    expect(r.stderr).toContain(RESTART_LINE)
    expect(folder.preloadPids()).toHaveLength(1)
  })
})

describe.skipIf(!bun)('real Bun started in a folder with no bunfig.toml', () => {
  it('runs in place, with no restart', () => {
    const folder = makeFolder(false)
    try {
      const r = runIn(folder, ['run', folder.probe])
      expect(r.status, r.stderr).toBe(0)
      expect(r.stderr).not.toContain(RESTART_LINE)
      expect(folder.preloadPids()).toEqual([])
    } finally {
      folder.cleanup()
    }
  })
})
