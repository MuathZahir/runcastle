/**
 * Keeping a project's keys out of what runcastle prints about its commands
 * (worker-folder-setup-works-on-windows-and-never-prints-secrets decisions 1, 4, 5;
 * the-drive-s-setup-never-prints-secrets-either decisions 1, 2, 7).
 *
 * A project may write keys into a configured command (setup, the drive's
 * commands, a scenario runner), and the command's output may echo them. So a
 * failure never quotes the command, and the output it keeps is masked first.
 * One masking and one failure line, shared by the worker's setup and the drive.
 */

const MASK = '***'

/** Names that hold a secret however they are spelled. */
const SECRET_NAME = /(key|token|secret|passw(or)?d|pwd|auth|credential|cookie|session)/i

/**
 * The values a command assigns itself (`KEY=value`, `export KEY="value"`,
 * `--token value`), so a value echoed back with no name beside it is still
 * masked. Short values are skipped: masking `1` everywhere would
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
  for (const rule of PASSWORD_FLAGS) for (const m of command.matchAll(rule.find)) add(m[rule.value])
  return [...values].sort((a, b) => b.length - a.length)
}

/**
 * Passwords passed by short flags, which carry no secret-sounding name: each
 * rule keeps everything before the password (`$1`, plus `$2` when the rule has
 * one) and names the group holding it. Tied to the tools that take them, since
 * `-p` alone also means `mkdir -p` and `docker run -p 8080:80`.
 */
const PASSWORD_FLAGS: ReadonlyArray<{ find: RegExp; value: number }> = [
  // `mysql -phunter2`: MySQL and MariaDB take the password glued to `-p`.
  { find: /(\b(?:mysql\w*|mariadb\w*)\b[^;&|\n]*?\s-p)("[^"]*"|'[^']*'|[^\s;&|'"]+)/g, value: 2 },
  // `docker login -u me -p hunter2`, `sshpass -p hunter2 ssh …`.
  { find: /(\b(?:login|sshpass)\b[^;&|\n]*?\s-p)(\s*)("[^"]*"|'[^']*'|[^\s;&|'"]+)/g, value: 3 },
  // `curl -u admin:pass`, `--user=admin:pass`: the part after the colon.
  { find: /((?:\s-u\s*|\s--user[=\s]\s*)["']?[^\s:;&|'"]+:)([^\s;&|'"]+)/g, value: 2 },
]

function maskPasswordFlags(text: string): string {
  let out = text
  for (const { find, value } of PASSWORD_FLAGS) {
    out = out.replace(find, (...m: string[]) => {
      if (m[value] === MASK) return m[0] as string
      return m.slice(1, value).join('') + MASK
    })
  }
  return out
}

/**
 * `text` with anything that looks like a secret replaced by `***`:
 * env-style or secret-named `NAME=value` and `NAME: value`, `Bearer …`, URL
 * passwords, long mixed letter-and-digit tokens, and each of `known` wherever
 * it appears.
 */
export function maskSecrets(text: string, known: readonly string[] = []): string {
  let out = text
  for (const value of known) out = out.split(value).join(MASK)
  out = maskPasswordFlags(out)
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

/** The secrets a command carries: its whole text, then each value it assigns itself. */
export function commandSecrets(command: string): string[] {
  const trimmed = command.trim()
  return trimmed ? [trimmed, ...assignedValues(trimmed)] : []
}

/** `output` masked against `command`'s own values and anything secret-looking. */
export function maskCommandOutput(output: string, command: string): string {
  return maskSecrets(output, commandSecrets(command))
}

/**
 * A command's text fit to show to someone who needs to see it (a Fix drive
 * agent, a "rebuild it with" hint): the values it assigns and anything
 * secret-looking masked, the rest kept.
 */
export function maskCommand(command: string): string {
  return maskSecrets(command, assignedValues(command))
}

/** How a command run ended, as the runner saw it. */
export type CommandOutcome =
  | { kind: 'spawn-error'; code?: string; detail: string }
  | { kind: 'exit'; code: number | null }
  | { kind: 'timeout'; minutes: number }

/** The masked last output of a command, as one line: line breaks become ` | `. */
export function outputTailLine(output: string, command: string): string {
  return maskCommandOutput(output.trim(), command).slice(-1500).trim().split(/\s*\r?\n\s*/).filter(Boolean).join(' | ')
}

/**
 * The one line a failed command leaves: how it ended, its masked last output,
 * any notes, and what to change. Never the command's text. `subject` names the
 * command by its setting ("the setup command").
 */
export function commandFailureMessage(
  outcome: CommandOutcome,
  opts: { subject: string; command: string; output: string; whereToChange: string; notes?: readonly string[] },
): string {
  const known = commandSecrets(opts.command)
  const { subject } = opts
  const how =
    outcome.kind === 'spawn-error'
      ? `${subject} could not start${outcome.code ? ` (${outcome.code})` : ''}: ${maskSecrets(outcome.detail, known)}`
      : outcome.kind === 'timeout'
        ? `${subject} was stopped after ${outcome.minutes} minutes`
        : outcome.code === null
          ? `${subject} was stopped before it finished`
          : `${subject} failed (exit ${outcome.code})`
  const tail = outputTailLine(opts.output, opts.command)
  const said = tail ? `. Its last output: ${tail}` : ''
  const missingProgram = outcome.kind === 'exit' && outcome.code === 127 ? ' Exit 127 means a program it calls was not found.' : ''
  const notes = (opts.notes ?? []).map((n) => ` ${n}`).join('')
  return `${how}${said}.${missingProgram}${notes} ${opts.whereToChange}`
}
