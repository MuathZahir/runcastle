import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { resolveExecutable } from '../util/resolve-executable'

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

const MASK = '***'

/** Names that hold a secret however they are spelled. */
const SECRET_NAME = /(key|token|secret|passw(or)?d|pwd|auth|credential|cookie|session)/i

/**
 * The values a command assigns itself (`KEY=value`, `export KEY="value"`,
 * `--token value`), so a value echoed back with no name beside it is still
 * masked (decision 4). Short values are skipped: masking `1` everywhere would
 * wreck the output and protect nothing.
 */
export function assignedValues(command: string): string[] {
  const values = new Set<string>()
  const add = (raw: string | undefined): void => {
    const value = raw?.replace(/^['"]|['"]$/g, '')
    if (value && value.length >= 6) values.add(value)
  }
  // A value stops at a quote or a backslash too: `printf 'A=x\nB=y'` assigns two.
  for (const m of command.matchAll(/\b[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|[^\s;&|)\\'"]+)/g)) add(m[1])
  for (const m of command.matchAll(/--?[A-Za-z][\w-]*(?:=|\s+)("[^"]*"|'[^']*'|[^\s;&|)-][^\s;&|)]*)/g)) {
    if (SECRET_NAME.test(m[0])) add(m[1])
  }
  return [...values].sort((a, b) => b.length - a.length)
}

/**
 * `text` with anything that looks like a secret replaced by `***` (decision 4):
 * env-style or secret-named `NAME=value` and `NAME: value`, `Bearer …`, URL
 * passwords, long mixed letter-and-digit tokens, and each of `known` wherever
 * it appears.
 */
export function maskSecrets(text: string, known: readonly string[] = []): string {
  let out = text
  for (const value of known) out = out.split(value).join(MASK)
  // NAME=value where NAME is env-style (upper case) or names a secret.
  out = out.replace(/\b([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"';&|,)]+)/g, (all, name: string, eq: string, value: string) =>
    isSecretName(name) && value !== MASK ? `${name}${eq}${MASK}` : all,
  )
  out = out.replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (_all, word: string) => `${word} ${MASK}`)
  // NAME: value, as in YAML, JSON-ish dumps and HTTP headers.
  out = out.replace(/(["']?)\b([A-Za-z_][A-Za-z0-9_-]*)\1(\s*:\s*)("[^"]*"|'[^']*'|[^\s,}]+)/g, (all, q: string, name: string, colon: string, value: string) =>
    SECRET_NAME.test(name) && value !== MASK && !/^(Bearer|Basic|token)$/i.test(value) ? `${q}${name}${q}${colon}${MASK}` : all,
  )
  out = out.replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, `$1${MASK}@`)
  out = out.replace(/[A-Za-z0-9_\-+/]{20,}={0,2}/g, (token) => (looksLikeToken(token) ? MASK : token))
  return out
}

function isSecretName(name: string): boolean {
  return SECRET_NAME.test(name) || (name.length >= 2 && /^[A-Z][A-Z0-9_]*$/.test(name))
}

/** A long run with letters and digits both, and not a path: what keys look like. */
function looksLikeToken(run: string): boolean {
  if (run.includes('/') && !/^[A-Za-z0-9+/]+={0,2}$/.test(run)) return false
  return /[A-Za-z]/.test(run) && /[0-9]/.test(run)
}

/** How a setup run ended, as the runner saw it. */
export type SetupOutcome =
  | { kind: 'spawn-error'; code?: string; detail: string }
  | { kind: 'exit'; code: number | null }
  | { kind: 'timeout'; minutes: number }

/**
 * The one line a failed setup leaves (decision 5): how it ended, its masked last
 * output, and what to change. Never the command's text.
 */
export function setupFailureMessage(
  outcome: SetupOutcome,
  opts: { command: string; output: string; shell: SetupShell },
): string {
  const known = [opts.command, ...assignedValues(opts.command)]
  const how =
    outcome.kind === 'spawn-error'
      ? `the setup command could not start${outcome.code ? ` (${outcome.code})` : ''}: ${maskSecrets(outcome.detail, known)}`
      : outcome.kind === 'timeout'
        ? `the setup command was stopped after ${outcome.minutes} minutes`
        : outcome.code === null
          ? 'the setup command was stopped before it finished'
          : `the setup command failed (exit ${outcome.code})`
  // One line: the output's line breaks become ` | `, so the message reads as one line wherever it lands.
  const tail = maskSecrets(opts.output.trim(), known).slice(-1500).trim().split(/\s*\r?\n\s*/).filter(Boolean).join(' | ')
  const said = tail ? `. Its last output: ${tail}` : ''
  const bash =
    opts.shell.kind === 'bash'
      ? ' It ran in Git Bash, so it needs bash syntax and paths that exist on this machine.'
      : ''
  const missingProgram = outcome.kind === 'exit' && outcome.code === 127 ? ' Exit 127 means a program it calls was not found.' : ''
  return `${how}${said}.${missingProgram}${bash} ${WHERE_TO_CHANGE}`
}
