import { USAGE_LIMIT_WORDS, type Need } from '@runcastle/core'
import { PANEL_VIEW_LABEL, type PanelView } from '../../lib/feature-ui/panel'
import type { FeatureStatus } from '../../lib/feature-ui/status-line'
import { ticketCount, ticketCountText } from '../../lib/feature-ui/tickets'
import type { DesignEntry } from '../../lib/feature-ui/designs'
import type { ThreadState } from '../../lib/chat-thread'
import { standingNeed } from '../../lib/feature-ui/sidebar'
import type { PhoneChatStatus, PhoneViewChoice } from './PhoneChatBar'

/** The views a phone opens from a chat, read-only and full screen (decision 3): never Details, never a drive. */
export const PHONE_VIEWS: readonly PanelView[] = ['work', 'design']

/** The phone shows `view` full screen, or null: Details and a drive show the chat. */
export function phoneViewOf(view: PanelView | null): PanelView | null {
  return view && PHONE_VIEWS.includes(view) ? view : null
}

/** What the phone's Design line says it holds: the designs waiting, else how many there are. */
export function phoneDesignHint(designs: readonly DesignEntry[]): string {
  const waiting = designs.filter((d) => d.state === 'waiting').length
  if (waiting > 0) return `${waiting} waiting for you`
  return designs.length === 1 ? '1 design' : `${designs.length} designs`
}

/**
 * The "…" sheet's lines: of the views a feature offers, the ones a phone shows,
 * each with what it holds. The phone has no design list (decision 16), so
 * Design is offered only once the feature has a recorded design to open.
 */
export function phoneViewChoices(
  views: readonly PanelView[],
  tickets: Parameters<typeof ticketCount>[0],
  designs: readonly DesignEntry[] = [],
): PhoneViewChoice[] {
  const hint: Partial<Record<PanelView, string>> = {
    work: ticketCountText(ticketCount(tickets)),
    design: phoneDesignHint(designs),
  }
  return views
    .filter((v) => PHONE_VIEWS.includes(v))
    .filter((v) => v !== 'design' || designs.length > 0)
    .map((view) => ({ view, label: PANEL_VIEW_LABEL[view], ...(hint[view] ? { hint: hint[view] } : {}) }))
}

/**
 * A feature's status in the chat bar's terms (a-simpler-feature-top-bar
 * decision 12): the same short words the desktop bar shows, never the reason,
 * which the chat it opens says. "Needs you" and "Ready to test" wear the amber
 * dot; with `onOpen`, a tap goes where the desktop click goes. A feature the
 * usage limit holds says the short form: the phone's bar has no room for when it resumes.
 */
export function featurePhoneStatus(status: FeatureStatus | undefined, onOpen?: () => void): PhoneChatStatus | undefined {
  if (!status) return undefined
  const tone =
    status.kind === 'needsYou'
      ? status.label === 'Ready to test'
        ? 'done'
        : 'waiting'
      : status.kind === 'working'
        ? 'working'
        : 'quiet'
  const words = status.kind === 'limit' ? USAGE_LIMIT_WORDS : status.label
  return { words, tone, ...(onOpen ? { onOpen } : {}) }
}

/** A thread's need or state in the chat bar's terms, in the words every thread list uses. */
export function threadPhoneStatus(
  thread: { state: ThreadState; need: Need | null; limitUntil?: number | undefined } | undefined,
): PhoneChatStatus | undefined {
  const need = standingNeed(thread?.need)
  if (need) return { words: `Needs you · ${need.why}`, tone: 'waiting' }
  if (thread?.state === 'working') return { words: 'Working', tone: 'working' }
  if (thread?.limitUntil !== undefined) return { words: USAGE_LIMIT_WORDS, tone: 'quiet' }
  return undefined
}
