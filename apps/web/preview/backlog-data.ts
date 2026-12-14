import type { FeatureListItem } from '../src/lib/api'
import { isParked } from '../src/lib/feature-ui/epics'
import { listItem } from '../test/fixtures'
import { now, type Project } from './epics-hold-work-data'
import { withLone } from './lone-features-data'

/**
 * Sample data for the Backlog design: the epics-hold-their-own-work project,
 * plus two completed epics whose parked features only remember them
 * (`startedInThreadId`), and one such feature of an open epic.
 */

const DAY = 24 * 3_600_000

function remembered(title: string, chatId: string, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id: `rem_${slug}`, slug, status: 'draft', lastActivityAt: now - ago }),
    title,
    branch: `feature/${slug}`,
    chatId: null,
    startedInThreadId: chatId,
  } as FeatureListItem
}

export function backlogProject(): Project {
  const p = withLone('many')
  const id = (title: string) => p.chats.find((t) => t.title === title)!.id
  const done: Record<string, number> = { 'Phone Notifications': 3 * DAY, 'Review Worker': 18 * DAY }
  const chats = p.chats.map((t) => (done[t.title] ? { ...t, closedAt: now - done[t.title]!, archivedAt: undefined } : t))
  return {
    chats: chats.map(({ archivedAt: _, ...t }) => t),
    features: [
      ...p.features,
      remembered('Choose which epics ping the phone', id('Phone Notifications'), 1.2 * DAY),
      remembered('A quiet summary instead of ten pings', id('Phone Notifications'), 4 * DAY),
      remembered('Snooze a ping until tomorrow', id('Phone Notifications'), 5 * DAY),
      remembered('Review only what changed since the last round', id('Review Worker'), 19 * DAY),
      remembered('Match the phone’s sheet corners to the cards', id('Epic Rail Polish'), 12 * DAY),
    ],
  }
}

/** The same project with nothing parked. */
export function emptyBacklog(): Project {
  const p = backlogProject()
  return { ...p, features: p.features.filter((f) => !isParked(f)) }
}
