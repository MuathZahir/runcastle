import type { RouterOutputs } from '../src/lib/api'

/**
 * The phone clip's own sample (clip-phone.tsx). The rest, pagekiln and its
 * "Seats page" design waiting for the human, is the designs clip's sample
 * (clip-designs-data.ts), which this clip continues. Every name and address
 * here is made up: the link is no real machine or tailnet.
 */

type PhoneLinkStatus = RouterOutputs['phoneLink']['status']

/** The private link, on a made-up machine of a made-up tailnet. */
export const LINK_URL = 'https://studio.tail7c3f2.ts.net:4512'

/** The commands the server would offer to run by hand. */
const COMMANDS = [
  'tailscale serve --bg --https=4512 http://127.0.0.1:4512',
  'tailscale serve --bg --https=4514 http://127.0.0.1:4514',
]

/** Before Turn on: Tailscale runs on this computer, the link is off. */
export const LINK_OFF: PhoneLinkStatus = { tailscale: 'running', on: false, url: LINK_URL, commands: COMMANDS }

/** After Turn on, as the server answers it. */
export const LINK_ON: PhoneLinkStatus = { tailscale: 'running', on: true, url: LINK_URL, commands: COMMANDS }

/** How long Turn on takes: long enough to see the button working. */
export const TURN_ON_MS = 900

/**
 * The phone's screen in CSS pixels: the app lays out at this size inside the
 * page's frame, so it takes its own phone layout. Each cut gives its own.
 */
export const PHONE_SIZE = {
  /** The tall cut: the questions clip's phone, filling the narrow window. */
  tall: { w: 430, h: 640 },
  /** The wide cut: a whole phone, shown in its rounded frame in the middle. */
  wide: { w: 430, h: 880 },
} as const
