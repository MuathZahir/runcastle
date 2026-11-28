import { describe, expect, it } from 'vitest'
import { assignedValues, maskSecrets, setupFailureMessage, setupShell } from '../src/workers/setup-command'
import { maskCommand } from '../src/util/mask-secrets'

/**
 * A worker's own-folder setup (worker-folder-setup-works-on-windows-and-never-prints-secrets):
 * the shell it runs in, and a failure that never prints the command or a key.
 * Windows cannot run here, so its shell choice is tested with an injected
 * platform, env and file check.
 */

const has = (...paths: string[]) => (p: string) => paths.includes(p)

describe('the shell a setup command runs in', () => {
  it('is the system shell off Windows, as before', () => {
    expect(setupShell({ platform: 'linux' })).toEqual({ kind: 'system' })
    expect(setupShell({ platform: 'darwin' })).toEqual({ kind: 'system' })
  })

  it('on Windows, takes CLAUDE_CODE_GIT_BASH_PATH first', () => {
    const pinned = 'D:\\tools\\Git\\bin\\bash.exe'
    const shell = setupShell({
      platform: 'win32',
      env: { CLAUDE_CODE_GIT_BASH_PATH: pinned, PATH: 'C:\\Program Files\\Git\\cmd', ProgramFiles: 'C:\\Program Files' },
      exists: has(pinned, 'C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\bash.exe'),
    })
    expect(shell).toEqual({ kind: 'bash', file: pinned })
  })

  it('on Windows, then finds bash beside the git on PATH', () => {
    const shell = setupShell({
      platform: 'win32',
      env: { Path: 'C:\\Windows\\System32;E:\\PortableGit\\cmd' },
      exists: has('E:\\PortableGit\\cmd\\git.exe', 'E:\\PortableGit\\bin\\bash.exe'),
    })
    expect(shell).toEqual({ kind: 'bash', file: 'E:\\PortableGit\\bin\\bash.exe' })
  })

  it("on Windows, finds bash from a git in Git's mingw64 folder", () => {
    const shell = setupShell({
      platform: 'win32',
      env: { PATH: 'E:\\Git\\mingw64\\bin' },
      exists: has('E:\\Git\\mingw64\\bin\\git.exe', 'E:\\Git\\bin\\bash.exe'),
    })
    expect(shell).toEqual({ kind: 'bash', file: 'E:\\Git\\bin\\bash.exe' })
  })

  it("on Windows, falls back to Git's usual install folder", () => {
    const shell = setupShell({
      platform: 'win32',
      env: { PATH: '', ProgramFiles: 'C:\\Program Files' },
      exists: has('C:\\Program Files\\Git\\bin\\bash.exe'),
    })
    expect(shell).toEqual({ kind: 'bash', file: 'C:\\Program Files\\Git\\bin\\bash.exe' })
  })

  it("never uses Windows' own WSL bash, even when pinned", () => {
    const wsl = 'C:\\Windows\\System32\\bash.exe'
    const shell = setupShell({
      platform: 'win32',
      env: { CLAUDE_CODE_GIT_BASH_PATH: wsl, PATH: 'C:\\Windows\\System32', SystemRoot: 'C:\\Windows' },
      exists: has(wsl),
    })
    expect(shell.kind).toBe('missing')
  })

  it('says plainly what to do when Git Bash is not found', () => {
    const shell = setupShell({ platform: 'win32', env: { PATH: '' }, exists: () => false })
    if (shell.kind !== 'missing') throw new Error('expected missing')
    expect(shell.message).toContain('Git Bash was not found')
    expect(shell.message).toContain('Install Git for Windows')
    expect(shell.message).toContain('CLAUDE_CODE_GIT_BASH_PATH')
  })
})

// The shape of the command that leaked in Helix, with made-up keys.
const HELIX =
  'mkdir -p /home/agent/cache/tmp && pnpm install --frozen-lockfile && ' +
  '{ touch apps/helix-backend/.env; sed -i "/^COMPOSIO_API_KEY=/d" apps/helix-backend/.env; ' +
  "printf 'COMPOSIO_API_KEY=ak_7Fq2Lm9XzR4tB8vN1cK3\\nTYPESAFE_API_KEY=ts-live-93hd8sk2la0q\\n' >> apps/helix-backend/.env; }"

describe('masking secrets in setup output', () => {
  it('masks env-style and secret-named assignments', () => {
    expect(maskSecrets('COMPOSIO_API_KEY=ak_abc123 and NODE_ENV=production')).toBe('COMPOSIO_API_KEY=*** and NODE_ENV=***')
    expect(maskSecrets('export apiToken="hello-there"')).toBe('export apiToken=***')
    expect(maskSecrets('lowercase=value stays')).toBe('lowercase=value stays')
  })

  it('masks secret-named colons, bearer tokens and URL passwords', () => {
    expect(maskSecrets('"api_key": "abc", name: helix')).toBe('"api_key": ***, name: helix')
    expect(maskSecrets('Authorization: Bearer abcdefgh12345678')).toContain('Bearer ***')
    expect(maskSecrets('postgres://helix:hunter22@db:5432/app')).toBe('postgres://helix:***@db:5432/app')
  })

  it('masks long token-like strings but leaves words and paths', () => {
    expect(maskSecrets('got sk1234567890abcdefghijkl back')).toBe('got *** back')
    expect(maskSecrets('ERR_PNPM_OUTDATED_LOCKFILE in /home/agent/cache/tmp/node_modules')).toBe(
      'ERR_PNPM_OUTDATED_LOCKFILE in /home/agent/cache/tmp/node_modules',
    )
  })

  it("masks a value the command assigns wherever it is echoed back", () => {
    const values = assignedValues(HELIX)
    expect(values).toContain('ak_7Fq2Lm9XzR4tB8vN1cK3')
    expect(maskSecrets('wrote ak_7Fq2Lm9XzR4tB8vN1cK3 to .env', values)).toBe('wrote *** to .env')
  })
})

describe('what a failed setup says', () => {
  const system = { kind: 'system' } as const
  const bash = { kind: 'bash', file: 'C:\\Program Files\\Git\\bin\\bash.exe' } as const
  const keys = ['ak_7Fq2Lm9XzR4tB8vN1cK3', 'ts-live-93hd8sk2la0q']

  it("never holds the command's text or a key, whatever the output echoes", () => {
    const output = `+ ${HELIX}\nCOMPOSIO_API_KEY=ak_7Fq2Lm9XzR4tB8vN1cK3\nThe syntax of the command is incorrect.`
    for (const outcome of [
      { kind: 'exit', code: 1 },
      { kind: 'timeout', minutes: 20 },
      { kind: 'spawn-error', code: 'ENOENT', detail: `spawn ${HELIX} ENOENT` },
    ] as const) {
      const message = setupFailureMessage(outcome, { command: HELIX, output, shell: system })
      expect(message).not.toContain(HELIX)
      for (const key of keys) expect(message).not.toContain(key)
      expect(message).toContain('Settings → This project → Setup')
    }
  })

  it('says how it ended and keeps the masked tail', () => {
    const message = setupFailureMessage(
      { kind: 'exit', code: 1 },
      { command: 'pnpm install', output: 'ERR_PNPM_OUTDATED_LOCKFILE  Cannot install', shell: system },
    )
    expect(message).toBe(
      'the setup command failed (exit 1). Its last output: ERR_PNPM_OUTDATED_LOCKFILE  Cannot install. Change it under Settings → This project → Setup.',
    )
  })

  it('is one line, however many lines the output had', () => {
    const message = setupFailureMessage(
      { kind: 'exit', code: 1 },
      { command: 'make', output: 'one\r\n\n  two\nthree\n', shell: system },
    )
    expect(message).not.toMatch(/\n/)
    expect(message).toContain('Its last output: one | two | three.')
  })

  it('on Windows, says it ran in Git Bash; exit 127 says a program is missing', () => {
    const message = setupFailureMessage(
      { kind: 'exit', code: 127 },
      { command: 'pnpm install', output: 'bash: pnpm: command not found', shell: bash },
    )
    expect(message).toContain('Exit 127 means a program it calls was not found.')
    expect(message).toContain('It ran in Git Bash, so it needs bash syntax and paths that exist on this machine.')
  })
})

// Passwords passed by short flags carry no secret-sounding name
// (the-drive-s-setup-never-prints-secrets-either review finding).
describe('passwords passed by short flags', () => {
  it('are masked in a command shown to an agent', () => {
    expect(maskCommand('docker login -u me -p hunter2pass registry.io')).toBe('docker login -u me -p *** registry.io')
    expect(maskCommand('mysql -u root -phunter2pass app < seed.sql')).toBe('mysql -u root -p*** app < seed.sql')
    expect(maskCommand('curl -u admin:pass https://x.io')).toBe('curl -u admin:*** https://x.io')
    expect(maskCommand('curl --user=admin:pass https://x.io')).toBe('curl --user=*** https://x.io')
    expect(maskCommand('sshpass -p "s3cret pw" ssh host')).toBe('sshpass -p *** ssh host')
  })

  it('and wherever the command echoes them back', () => {
    expect(assignedValues('docker login -u me -p hunter2pass')).toContain('hunter2pass')
    expect(maskSecrets('login with hunter2pass ok', assignedValues('docker login -u me -p hunter2pass'))).toBe('login with *** ok')
  })

  it('leave the other meanings of -p alone', () => {
    expect(maskCommand('mkdir -p node_modules/.cache && docker run -p 8080:80 app')).toBe(
      'mkdir -p node_modules/.cache && docker run -p 8080:80 app',
    )
    expect(assignedValues('mkdir -p node_modules/.cache')).toEqual([])
  })
})
