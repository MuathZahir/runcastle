import { spawn } from 'node:child_process'

/**
 * runcastle-opens-the-browser-on-start: bare `runcastle` at a terminal opens the
 * app in the default browser once the server listens. Whether to open is the
 * pure `shouldOpenBrowser` (tested without launching anything); `openBrowser`
 * only runs the platform's own opener and never throws.
 */

export interface OpenInputs {
  /** True only for bare `runcastle` without `--no-open` (`runcastle serve` never opens). */
  openRequested: boolean
  env: Record<string, string | undefined>
  /** Whether standard output is a terminal a person is sitting at. */
  stdoutIsTTY: boolean
  platform: NodeJS.Platform
}

function isSet(value: string | undefined): boolean {
  return value !== undefined && value !== ''
}

export function shouldOpenBrowser(inputs: OpenInputs): boolean {
  const { env } = inputs
  if (!inputs.openRequested) return false
  if (!inputs.stdoutIsTTY) return false
  // Over SSH the browser would open on the far machine, or nowhere.
  if (isSet(env.SSH_CONNECTION) || isSet(env.SSH_TTY)) return false
  if (isSet(env.CI) && env.CI !== 'false' && env.CI !== '0') return false
  // Dev runs through `serve` already; this covers any other dev-flagged start.
  if (isSet(env.RUNCASTLE_DEV)) return false
  // A headless Linux box: `xdg-open` may start a text browser in this terminal.
  if (inputs.platform === 'linux' && !isSet(env.DISPLAY) && !isSet(env.WAYLAND_DISPLAY)) return false
  return true
}

/** The platform's own opener for `url`. */
export function openerCommand(platform: NodeJS.Platform, url: string): { command: string; args: string[] } {
  // `start` is a cmd builtin; its first quoted argument is the window title.
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '""', url] }
  if (platform === 'darwin') return { command: 'open', args: [url] }
  return { command: 'xdg-open', args: [url] }
}

/** Open `url` in the default browser; any failure is silent (the address is already printed). */
export function openBrowser(url: string, platform: NodeJS.Platform = process.platform): boolean {
  const { command, args } = openerCommand(platform, url)
  try {
    const child = spawn(command, args, {
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
      windowsVerbatimArguments: platform === 'win32',
    })
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}
