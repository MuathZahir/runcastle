import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dataDir } from '@runcastle/core/paths'

/**
 * The one way runcastle starts Bun (sessions-never-pick-up-a-project-s-api-key,
 * a-project-s-bunfig-toml-stays-out-of-runcastle-s-own-processes).
 *
 * Bun reads two things from the folder any Bun process starts in, before a line
 * of our code runs: the `.env` files (`.env`, `.env.local`, `.env.<mode>`,
 * `.env.<mode>.local`) and `bunfig.toml`. Runcastle starts Bun in project folders
 * (the ACP adapters and the hook client run in the feature worktree, or the
 * human's checkout for host workers), so a project's `ANTHROPIC_API_KEY` would
 * reach Claude Code and be billed over the human's subscription, and a project's
 * `preload` script would run inside runcastle's own process. Every runcastle Bun
 * launch therefore carries `--no-env-file` and `--config=<runcastle's empty Bun
 * config>`: `--config` replaces the start folder's `bunfig.toml` rather than
 * adding to it, and `bun run` never reads the global `~/.bunfig.toml`.
 *
 * A guard test (`bun-launch-guard.test.ts`) fails on any Bun launch in the
 * server's source that does not come through here. The project's own commands
 * (dev pane, drive hooks, scenarios, design server) are not runcastle launches
 * and must keep reading the project's `.env` and `bunfig.toml`: they never come
 * through here.
 */

/** Bun's switch that turns off its `.env` autoload for one process. */
export const NO_ENV_FILE = '--no-env-file'

/** What runcastle's empty Bun config says; a comment, so Bun reads no setting from it. */
const EMPTY_BUNFIG = '# runcastle: an empty Bun config, so a project folder\'s bunfig.toml never applies to runcastle\'s own Bun processes.\n'

/**
 * Runcastle's empty Bun config, `<data dir>/bunfig.empty.toml`, written when
 * missing: Bun exits with an error when the config it is pointed at does not exist.
 */
export function emptyBunfigPath(): string {
  const path = join(dataDir(), 'bunfig.empty.toml')
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, EMPTY_BUNFIG)
  }
  return path
}

/**
 * Bun's flag naming the config to read instead of the start folder's. Bun takes
 * the value only after `=`: `--config <path>` is silently ignored.
 */
export function configFlag(path: string = emptyBunfigPath()): string {
  return `--config=${path}`
}

/** The flags every runcastle Bun launch carries, before the script. */
export function bunLaunchFlags(): string[] {
  return [NO_ENV_FILE, configFlag()]
}

/** A direct spawn of this Bun with `.env` and the project's bunfig off: `{ command, args }`. */
export function bunSpawn(args: readonly string[]): { command: string; args: string[] } {
  return { command: process.execPath, args: [...bunLaunchFlags(), ...args] }
}

/**
 * The shell line Claude Code or Codex runs for one hook event. It names the
 * `bun` on PATH, as the hook client always has: the hook runs from the agent's
 * shell, not from this process. The config flag is quoted whole, like the hook
 * client's path, so a data dir with spaces stays one argument.
 */
export function bunHookCommand(hookClient: string, event: string): string {
  return `bun ${NO_ENV_FILE} "${configFlag()}" run "${hookClient}" ${event}`
}

/**
 * The Agent SDK options that keep a JavaScript `claude` CLI off the project's
 * `.env` and `bunfig.toml`. Under Bun the SDK starts a `.js` CLI with `bun`; the
 * native binary reads neither and takes no runtime arguments, so it gets none.
 * Off Bun (node runs the tests) the SDK picks `node`, which has no such flags.
 */
export function sdkExecutableArgs(
  pathToClaudeCodeExecutable: string,
  underBun: boolean = process.versions.bun !== undefined,
): { executableArgs?: string[] } {
  return underBun && /\.(c|m)?js$/i.test(pathToClaudeCodeExecutable) ? { executableArgs: bunLaunchFlags() } : {}
}
