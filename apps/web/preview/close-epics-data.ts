import type { ThreadEntry } from '../src/lib/chat-thread'
import type { EpicColor, EpicIconId } from '../src/lib/epic-look'
import { now, project } from './epics-hold-work-data'

/**
 * Sample data for the close-and-delete-epics design pages: the
 * epics-hold-their-own-work project at the human's real size once they have
 * cleaned up, 15 epics open and 90 closed, with what each would take with it.
 */

const DAY = 24 * 60 * 60_000
const COLORS: EpicColor[] = ['blue', 'teal', 'violet', 'amber', 'green', 'rose']
const ICONS: EpicIconId[] = ['rocket', 'compass', 'layout', 'palette', 'bot', 'workflow']

const OLD_TITLES = [
  'Phone Push Setup', 'Design Mode Tweaks', 'Review Worker Prompts', 'Scenario Runner', 'Docs Pages', 'Install Flow', 'Glossary Page',
  'Terminal Theme', 'Codex Runtime', 'Merge Queue', 'Ticket Board', 'Burn Engine Retire', 'Sandbox Removal', 'Landing Page', 'Launch Film',
  'Voice Over', 'README Shots', 'Command Palette', 'Project Rail', 'Status Words', 'Hand Back Flow', 'Worker Timeline', 'Context Meter',
  'Model Picker', 'Notes From Phone', 'Owner Switcher', 'Lead First', 'Calm Sidebar', 'Needs You Line', 'Rest State',
]

export interface EpicSample {
  chats: ThreadEntry[]
  /** Per epic: its parked drafts, its shipped features, its features in progress. */
  counts: Map<string, { drafts: number; shipped: number; active: number }>
}

export function epics(): EpicSample {
  const p = project()
  const counts = new Map<string, { drafts: number; shipped: number; active: number }>()
  for (const f of p.features) {
    if (!f.chatId) continue
    const c = counts.get(f.chatId) ?? { drafts: 0, shipped: 0, active: 0 }
    if (f.status === 'draft') c.drafts += 1
    else if (f.status === 'shipped') c.shipped += 1
    else if (f.status === 'active') c.active += 1
    counts.set(f.chatId, c)
  }
  // The project's own 13, the six oldest of them now closed; then two more open.
  const open = p.chats.slice(0, 7)
  const extra: ThreadEntry[] = ['Keyboard Map', 'Phone Layout', 'Search Everywhere', 'Export Settings', 'Notification Sounds', 'Diff Viewer', 'Team Seats', 'Docs Search'].map((title, i) => ({
    ...open[3]!,
    id: `open_${i}`,
    title,
    color: COLORS[i % COLORS.length]!,
    icon: ICONS[i % ICONS.length]!,
    createdAt: now - (3 + i) * DAY,
    updatedAt: now - (2 + i * 1.5) * DAY,
  }))
  const closed: ThreadEntry[] = [...p.chats.slice(7), ...Array.from({ length: 84 }, (_, i) => ({
    ...open[3]!,
    id: `closed_${i}`,
    title: i < OLD_TITLES.length ? OLD_TITLES[i]! : `${OLD_TITLES[i % OLD_TITLES.length]} ${Math.floor(i / OLD_TITLES.length) + 1}`,
    color: COLORS[i % COLORS.length]!,
    icon: ICONS[(i + 2) % ICONS.length]!,
    createdAt: now - (40 + i) * DAY,
    updatedAt: now - (30 + i) * DAY,
  }))].map((t, i) => ({ ...t, closedAt: now - (i < 6 ? (i + 1) * 3 * 60 * 60_000 : i < 40 ? (1 + (i % 6)) * DAY : (8 + i) * DAY) }))
  for (const [i, t] of closed.entries()) if (!counts.has(t.id)) counts.set(t.id, { drafts: i % 9 === 0 ? 1 : 0, shipped: (i * 7) % 5, active: 0 })
  for (const [i, t] of extra.entries()) counts.set(t.id, { drafts: i % 3, shipped: 2 + i, active: 0 })
  return { chats: [...open, ...extra, ...closed], counts }
}

/** Why an epic cannot be closed or deleted now (decision 7), or null. */
export function blockedReason(t: ThreadEntry, s: EpicSample): string | null {
  const active = s.counts.get(t.id)?.active ?? 0
  if (active > 0) return `${active} ${active === 1 ? 'feature' : 'features'} still in progress`
  if (t.state === 'working') return 'Working — wait for it or stop it'
  return null
}
