import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { constants } from 'node:os'
import { join } from 'node:path'
import { NO_ENV_FILE, bunSpawn } from './bun-launch'

/**
 * the-runcastle-server-ignores-a-project-s-bunfig-toml: Bun reads the
 * `bunfig.toml` of the exact folder a process starts in (not its parents), and
 * runs its `preload` before a line of our code. The `runcastle` bin is a
 * `#!/usr/bin/env bun` script, so it cannot pass `--config` through its shebang,
 * and a human who starts runcastle inside their project would get that
 * project's preload inside runcastle's server.
 *
 * So the bin's first act is to start itself again, as a child Bun pointed at
 * runcastle's empty config, whenever the start folder has a `bunfig.toml`. The
 * preload has already run once in this first process (nothing can stop that);
 * this process only waits for the child and passes on its exit code, so what the
 * preload did in memory never reaches the server. It runs after the bin's `.env`
 * step, so the child inherits the cleaned environment and carries `--no-env-file`.
 */

export interface RestartInputs {
  /** The folder this process started in. */
  cwd: string
  /** Bun's own flags this process got (`process.execArgv`). */
  execArgv: readonly string[]
  /** The script Bun is running (`Bun.main`). */
  main: string
  /** The script's arguments (`process.argv.slice(2)`). */
  argv: readonly string[]
  exists: (path: string) => boolean
}

/** A Bun flag naming the config to read, in any spelling Bun takes (`--config=x`, `-c=x`). */
function isConfigFlag(arg: string): boolean {
  return /^(?:--config|-c)(?:=|$)/.test(arg)
}

/**
 * The Bun arguments to start this script again without the start folder's
 * bunfig (before the helper's own flags are added), or null when there is
 * nothing to restart for: no `bunfig.toml` there, or a config already chosen
 * (the restarted child, or a human who passed one).
 */
export function restartArgs(inputs: RestartInputs): string[] | null {
  if (inputs.execArgv.some(isConfigFlag)) return null
  if (!inputs.exists(join(inputs.cwd, 'bunfig.toml'))) return null
  // `bunSpawn` adds --no-env-file itself; keep the rest (`--hot` in dev).
  const own = inputs.execArgv.filter((arg) => arg !== NO_ENV_FILE)
  return [...own, inputs.main, ...inputs.argv]
}

/** The exit code to pass on for a child that ended with `code` or `signal`. */
export function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code
  const n = signal ? constants.signals[signal] : undefined
  return n ? 128 + n : 1
}

/**
 * Start this runcastle again without the start folder's `bunfig.toml` when it
 * has one, and resolve with the child's exit code once it ends; resolve null
 * (carry on in this process) when no restart is needed or it cannot be done.
 */
export function restartedWithoutBunfig(): Promise<number | null> {
  // Under `bun --hot` a file change re-runs the bin in this same process; the
  // child it already started is still the server, so wait on it again rather
  // than start a second one. `globalThis` outlives a hot reload.
  const held = globalThis as { __runcastleBunfigRestart?: Promise<number | null> }
  held.__runcastleBunfigRestart ??= restart()
  return held.__runcastleBunfigRestart
}

async function restart(): Promise<number | null> {
  if (typeof Bun === 'undefined') return null
  const args = restartArgs({
    cwd: process.cwd(),
    execArgv: process.execArgv,
    main: Bun.main,
    argv: process.argv.slice(2),
    exists: existsSync,
  })
  if (!args) return null

  let launch: { command: string; args: string[] }
  try {
    launch = bunSpawn(args)
  } catch (err) {
    // The empty config lives in the data dir; if it cannot be written, run as before.
    const why = err instanceof Error ? err.message : String(err)
    console.error(`runcastle: this folder's bunfig.toml applies to runcastle, because its empty Bun config could not be written (${why})`)
    return null
  }

  console.error("runcastle: ignoring this folder's bunfig.toml (starting again without it)")
  const child = spawn(launch.command, launch.args, { stdio: 'inherit', env: process.env })

  // Ctrl+C reaches the child straight from the terminal; passing it on as well
  // would be a second SIGINT, which makes the server quit without cleaning up.
  const ignore = () => {}
  process.on('SIGINT', ignore)
  const forwards = (['SIGTERM', 'SIGHUP'] as const).map((sig) => {
    const pass = () => {
      child.kill(sig)
    }
    try {
      process.on(sig, pass)
    } catch {
      // A signal this platform cannot listen for.
    }
    return [sig, pass] as const
  })

  try {
    return await new Promise<number>((resolve) => {
      child.on('error', (err) => {
        console.error(`runcastle: could not start again without this folder's bunfig.toml (${err.message})`)
        resolve(1)
      })
      child.on('exit', (code, signal) => resolve(exitCodeOf(code, signal)))
    })
  } finally {
    process.off('SIGINT', ignore)
    for (const [sig, pass] of forwards) process.off(sig, pass)
  }
}
