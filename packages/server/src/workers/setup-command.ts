import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { resolveExecutable } from '../util/resolve-executable'
import { type CommandOutcome, commandFailureMessage } from '../util/mask-secrets'

export { assignedValues, maskSecrets } from '../util/mask-secrets'

/**
 * The pieces of running a project's setup command in a worker's own folder that
 * need no process: which shell runs it, how its output is masked, and how a
 * failure is worded (worker-folder-setup-works-on-windows decisions 1–5).
 *
 * The failure message never carries the command's text: a project may write
 * keys into its command, and the message goes to the worker's row, its
 * worker-failed event, the lead's tool result and the UI.
 */

/** Where the setup page names the field, for "what to change". */
const WHERE_TO_CHANGE = 'Change it under Settings → This project → Setup.'

/** How the setup command is started: a plain shell off Windows, Git Bash on it. */
export type SetupShell =
  | { kind: 'system' }
  | { kind: 'bash'; file: string }
  | { kind: 'missing'; message: string }

export interface SetupShellOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  exists?: (path: string) => boolean
}

/**
 * The shell for a setup command. Off Windows it is the system shell, as before.
 * On Windows it is Git Bash, found the way Claude Code finds it (decision 3):
 * `CLAUDE_CODE_GIT_BASH_PATH`, then the Git install owning the `git` on PATH,
 * then Git's usual install folders. Windows' own `System32\bash.exe` starts WSL,
 * not Git Bash, so it is never picked.
 */
export function setupShell(opts: SetupShellOptions = {}): SetupShell {
  const platform = opts.platform ?? process.platform
  if (platform !== 'win32') return { kind: 'system' }
  const bash = findGitBash(opts.env ?? process.env, opts.exists ?? existsSync)
  if (bash) return { kind: 'bash', file: bash }
  return {
    kind: 'missing',
    message:
      'the setup command could not run: on Windows runcastle runs it in Git Bash, and Git Bash was not found. ' +
      'Install Git for Windows, or set CLAUDE_CODE_GIT_BASH_PATH to its bash.exe, then start the worker again.',
  }
}

function findGitBash(env: NodeJS.ProcessEnv, exists: (path: string) => boolean): string | null {
  const usable = (path: string | undefined): path is string => !!path && !isWindowsWslBash(path, env) && exists(path)
  const pinned = env.CLAUDE_CODE_GIT_BASH_PATH?.trim()
  if (usable(pinned)) return pinned
  const git = resolveExecutable('git', { platform: 'win32', pathEnv: env.PATH ?? env.Path ?? '', exts: ['.exe'], exists })
  if (git !== 'git') {
    // git.exe sits in `<root>\cmd`, `<root>\bin` or `<root>\mingw64\bin`; `<root>\bin\bash.exe` is the wrapper that sets bash's PATH.
    let dir = win32.dirname(git)
    for (let up = 0; up < 3; up++) {
      const candidate = win32.join(dir, 'bin', 'bash.exe')
      if (usable(candidate)) return candidate
      dir = win32.dirname(dir)
    }
  }
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, 'Programs')]
  for (const root of roots) {
    if (!root) continue
    const candidate = win32.join(root, 'Git', 'bin', 'bash.exe')
    if (usable(candidate)) return candidate
  }
  return null
}

/** `C:\Windows\System32\bash.exe` (and SysWOW64's) start WSL, which cannot see the worker's Windows folder as such. */
function isWindowsWslBash(path: string, env: NodeJS.ProcessEnv): boolean {
  const systemRoot = (env.SystemRoot ?? env.windir ?? 'C:\\Windows').toLowerCase()
  const p = win32.normalize(path).toLowerCase()
  return p.startsWith(win32.join(systemRoot, '\\').toLowerCase()) || /\\windows\\(system32|syswow64|sysnative)\\bash\.exe$/.test(p)
}

/** How a setup run ended, as the runner saw it. */
export type SetupOutcome = CommandOutcome

/**
 * The one line a failed setup leaves (decision 5): how it ended, its masked last
 * output, and what to change. Never the command's text.
 */
export function setupFailureMessage(
  outcome: SetupOutcome,
  opts: { command: string; output: string; shell: SetupShell },
): string {
  const bash = opts.shell.kind === 'bash' ? ['It ran in Git Bash, so it needs bash syntax and paths that exist on this machine.'] : []
  return commandFailureMessage(outcome, {
    subject: 'the setup command',
    command: opts.command,
    output: opts.output,
    whereToChange: WHERE_TO_CHANGE,
    notes: bash,
  })
}
