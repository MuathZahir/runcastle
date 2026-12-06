import { describe, expect, it } from 'vitest'
import { openerCommand, shouldOpenBrowser, type OpenInputs } from '../src/bin/open-browser'
import { bunTooOldLine, parseCommand } from '../src/bin/runcastle'
import { MIN_BUN_VERSION } from '../src/setup/plan'

/**
 * Issue #51 — the published `runcastle` bin dispatches subcommands. Bare
 * `runcastle` boots the server (serving the SPA); `runcastle doctor` runs the
 * pre-boot diagnostic and forwards its flags; `--version`/`--help` are handled
 * without booting anything. `parseCommand` is the pure dispatch so the routing
 * is tested without spawning a server.
 */
describe('parseCommand', () => {
  it('defaults to serve with no args', () => {
    expect(parseCommand([])).toEqual({ command: 'serve', args: [], openBrowser: true })
  })

  it('boots without opening for --no-open and for the spelled-out serve', () => {
    expect(parseCommand(['--no-open'])).toEqual({ command: 'serve', args: [], openBrowser: false })
    expect(parseCommand(['serve'])).toEqual({ command: 'serve', args: [], openBrowser: false })
    expect(parseCommand(['serve', '--no-open'])).toEqual({ command: 'serve', args: [], openBrowser: false })
    expect(parseCommand(['--no-open', 'serve'])).toEqual({ command: 'serve', args: [], openBrowser: false })
  })

  it('routes the doctor subcommand and forwards its flags', () => {
    expect(parseCommand(['doctor'])).toEqual({ command: 'doctor', args: [] })
    expect(parseCommand(['doctor', '--gate'])).toEqual({ command: 'doctor', args: ['--gate'] })
  })

  it('routes setup and service, forwarding their arguments', () => {
    expect(parseCommand(['setup', '--yes'])).toEqual({ command: 'setup', args: ['--yes'] })
    expect(parseCommand(['service', 'install'])).toEqual({ command: 'service', args: ['install'] })
  })

  it('handles --version / -v without booting', () => {
    expect(parseCommand(['--version']).command).toBe('version')
    expect(parseCommand(['-v']).command).toBe('version')
  })

  it('handles --help / -h', () => {
    expect(parseCommand(['--help']).command).toBe('help')
    expect(parseCommand(['-h']).command).toBe('help')
  })

  it('treats an unknown subcommand as help (never a silent boot)', () => {
    expect(parseCommand(['bogus']).command).toBe('help')
  })
})

describe('bunTooOldLine', () => {
  it('stops serve on a Bun older than the floor, naming both versions and the fix', () => {
    const line = bunTooOldLine('1.3.4')
    expect(line).toContain('1.3.4')
    expect(line).toContain(MIN_BUN_VERSION)
    expect(line).toContain('bun upgrade')
  })

  it('lets the floor and anything newer through', () => {
    expect(bunTooOldLine(MIN_BUN_VERSION)).toBeNull()
    expect(bunTooOldLine('1.4.0')).toBeNull()
    expect(bunTooOldLine('1.3.15-canary.1+abc')).toBeNull()
  })
})

/** runcastle-opens-the-browser-on-start: when bare `runcastle` opens the app, as a pure function. */
describe('shouldOpenBrowser', () => {
  const desk: OpenInputs = {
    openRequested: true,
    env: { DISPLAY: ':0' },
    stdoutIsTTY: true,
    platform: 'linux',
  }
  const withEnv = (env: Record<string, string>) => ({ ...desk, env: { ...desk.env, ...env } })

  it('opens for bare runcastle at a desktop terminal', () => {
    expect(shouldOpenBrowser(desk)).toBe(true)
    expect(shouldOpenBrowser({ ...desk, env: { WAYLAND_DISPLAY: 'wayland-0' } })).toBe(true)
    expect(shouldOpenBrowser({ ...desk, env: {}, platform: 'darwin' })).toBe(true)
    expect(shouldOpenBrowser({ ...desk, env: {}, platform: 'win32' })).toBe(true)
  })

  it('never opens for serve or --no-open', () => {
    expect(shouldOpenBrowser({ ...desk, openRequested: false })).toBe(false)
  })

  it('never opens when output is not a terminal (piped, started by a program)', () => {
    expect(shouldOpenBrowser({ ...desk, stdoutIsTTY: false })).toBe(false)
  })

  it('never opens over SSH', () => {
    expect(shouldOpenBrowser(withEnv({ SSH_CONNECTION: '10.0.0.1 5 10.0.0.2 22' }))).toBe(false)
    expect(shouldOpenBrowser(withEnv({ SSH_TTY: '/dev/pts/0' }))).toBe(false)
    expect(shouldOpenBrowser({ ...desk, platform: 'darwin', env: { SSH_TTY: '/dev/ttys001' } })).toBe(false)
  })

  it('never opens in CI, but CI=false is not CI', () => {
    expect(shouldOpenBrowser(withEnv({ CI: 'true' }))).toBe(false)
    expect(shouldOpenBrowser(withEnv({ CI: '1' }))).toBe(false)
    expect(shouldOpenBrowser(withEnv({ CI: 'false' }))).toBe(true)
  })

  it('never opens on Linux with no desktop running', () => {
    expect(shouldOpenBrowser({ ...desk, env: {} })).toBe(false)
  })

  it('never opens for a dev-flagged start', () => {
    expect(shouldOpenBrowser(withEnv({ RUNCASTLE_DEV: '1' }))).toBe(false)
  })
})

describe('openerCommand', () => {
  const url = 'http://localhost:4512'
  it('uses the platform\'s own opener', () => {
    expect(openerCommand('win32', url)).toEqual({ command: 'cmd', args: ['/c', 'start', '""', url] })
    expect(openerCommand('darwin', url)).toEqual({ command: 'open', args: [url] })
    expect(openerCommand('linux', url)).toEqual({ command: 'xdg-open', args: [url] })
  })
})
