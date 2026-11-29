import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bunHookCommand, bunSpawn, ensureEmptyBunfig, sdkExecutableArgs } from '../src/util/bun-launch'
import { resolveBun } from './helpers/bun'

/**
 * a-project-s-bunfig-toml-stays-out-of-runcastle-s-own-processes: Bun reads the
 * `bunfig.toml` of the folder it starts in, so a project's `preload` would run
 * inside runcastle's adapters and hook client. Every runcastle Bun launch points
 * Bun at runcastle's own empty config instead. The ACP launch specs' arguments
 * are pinned to `bunSpawn`'s in `launch-artifacts` and `codex-acp-launch`;
 * `bun-launch-guard` keeps new launches on the helper.
 */

const bun = resolveBun()

/** The mark the project's preload script leaves. */
const MARK = 'PRELOADED'

interface BunfigFolder {
  dir: string
  /** A script in the folder that prints `ran`. */
  entry: string
  /** Whether the project's preload ran (it writes this file). */
  preloaded: () => boolean
  cleanup: () => void
}

/** A project folder whose bunfig.toml preloads a script that writes a mark file. */
function makeBunfigFolder(): BunfigFolder {
  const dir = mkdtempSync(join(tmpdir(), 'rc-bunfig-'))
  const mark = join(dir, 'mark.txt')
  writeFileSync(join(dir, 'bunfig.toml'), 'preload = ["./preload.ts"]\n')
  writeFileSync(join(dir, 'preload.ts'), `require('node:fs').writeFileSync(${JSON.stringify(mark)}, '${MARK}')\n`)
  const entry = join(dir, 'entry.ts')
  writeFileSync(entry, "process.stdout.write('ran')\n")
  return {
    dir,
    entry,
    preloaded: () => existsSync(mark) && readFileSync(mark, 'utf8') === MARK,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

function run(args: readonly string[], cwd: string): string {
  const r = spawnSync(bun!, args, { cwd, encoding: 'utf8', timeout: 30_000 })
  expect(r.status, r.stderr).toBe(0)
  return r.stdout
}

describe('runcastle\'s empty Bun config', () => {
  it('is written when missing, and holds no setting', () => {
    const path = ensureEmptyBunfig()
    rmSync(path, { force: true })
    expect(ensureEmptyBunfig()).toBe(path)
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(path, 'utf8').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'))).toEqual([])
  })
})

describe.skipIf(!bun)('real Bun from a folder whose bunfig.toml preloads a script', () => {
  let folder: BunfigFolder
  beforeEach(() => {
    folder = makeBunfigFolder()
  })
  afterEach(() => folder.cleanup())

  it("control: the project's own Bun commands run its preload, so the tests below would catch a leak", () => {
    expect(run(['run', folder.entry], folder.dir)).toBe('ran')
    expect(folder.preloaded()).toBe(true)
  })

  it('a bunSpawn launch (the session adapters) does not', () => {
    expect(run(bunSpawn([folder.entry]).args, folder.dir)).toBe('ran')
    expect(folder.preloaded()).toBe(false)
  })

  it('the hook command a session runs through its shell does not', () => {
    const env = { ...process.env, PATH: `${dirname(bun!)}${delimiter}${process.env.PATH ?? ''}` }
    const r = spawnSync(bunHookCommand(folder.entry, 'stop'), { shell: true, cwd: folder.dir, env, encoding: 'utf8', timeout: 30_000 })
    expect(r.stderr).toBe('')
    expect(r.stdout).toBe('ran')
    expect(folder.preloaded()).toBe(false)
  })

  it('a JavaScript claude CLI started by the Agent SDK under Bun does not', () => {
    const cli = join(folder.dir, 'cli.js')
    writeFileSync(cli, "process.stdout.write('ran')\n")
    const { executableArgs } = sdkExecutableArgs(cli, true)
    // The SDK spawns `bun <executableArgs> <cli.js> ...`.
    expect(run([...(executableArgs ?? []), cli], folder.dir)).toBe('ran')
    expect(folder.preloaded()).toBe(false)
  })

  it('recreates the empty config if it went missing, since Bun refuses a config that does not exist', () => {
    rmSync(ensureEmptyBunfig(), { force: true })
    expect(run(bunSpawn([folder.entry]).args, folder.dir)).toBe('ran')
    expect(folder.preloaded()).toBe(false)
  })
})
