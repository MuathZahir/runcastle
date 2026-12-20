/**
 * The chat's three materials (the-chat-looks-the-part decision 16). Every
 * container in a thread is one of these, by what it is, never styled on its
 * own:
 *
 * - `RAISED` floats over the thread: where you type (the composer, a message
 *   being edited), what the agent waits on you for (an ask), what calls you
 *   (a notice card). The raised ground and the popover elevation, the same
 *   edge every menu and dialog catches.
 * - `WELL` sits in the thread: what was said and done — your message, the
 *   changes a turn made, a subagent's work. A see-through tint of the text
 *   colour and a hairline edge.
 * - `INSET` is code-shaped, inside one of the two: a command, its output, a
 *   diff, an attached image. The same tint and hairline as the well, at the
 *   smaller radius so it nests.
 *
 * Well and inset are the one family of grounds (one-consistent-look-across-the-app):
 * the fill tint and the one hairline, no shadow and no highlight. Only raised,
 * which floats, wears the elevation. Each string is spelled whole so Tailwind
 * can see it.
 */

/** Floats over the thread. */
export const RAISED =
  'rounded-lg bg-surface-raised shadow-popover'

/**
 * A slot above the message box. The box and everything over it float on the
 * thread, which scrolls on underneath; a card or a bare line placed there
 * would let its text show through. The slot gives the page's own ground, so
 * what sits in it looks as it does on the page and stays solid
 * (nothing-above-the-message-box-shows-the-chat-through-it). Square, since it
 * is the page's own colour: a rounded corner let a letter behind peek out.
 */
export const OVER_THREAD = 'bg-surface'

/** Sits in the thread. */
export const WELL =
  'rounded-lg bg-fill ring-1 ring-inset ring-border'

/** Code-shaped, inside a raised or well surface. */
export const INSET = 'rounded-md bg-fill ring-1 ring-inset ring-border'
