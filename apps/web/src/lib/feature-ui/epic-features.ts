import type { FeatureListItem } from '../api'
import type { ThreadEntry } from '../chat-thread'
import { backlogEpics, inEpic, isParked, orderInEpic } from './epics'
import { needsMe, rowChip, upNextProblem } from './sidebar'
import { relTimeAgo } from '../format'
import { isReadyToTestWhy } from '@runcastle/core'

/**
 * An epic page's Features panel (docs/features/an-epic-s-page-lists-its-features):
 * which features it lists, in which group, and the few words at a row's end.
 * Pure; the component is `project/EpicFeatures`.
 */

export interface EpicFeatureGroups {
  /** In motion or up next: needs you first, then working, idle, up next. */
  inProgress: FeatureListItem[]
  /** Drafts not started, newest moved first: the epic's own, and the follow-ups that only came from it. */
  parked: FeatureListItem[]
  /** How many of the parked only came from this epic: listed, but no part of how far it is (decision 10). */
  followUps: number
  /** Newest first, dated by the last activity: the merge is a shipped feature's last. */
  shipped: FeatureListItem[]
  /** How many are archived: counted, never listed (decision 7). */
  archived: number
}

const newestMoved = (a: FeatureListItem, b: FeatureListItem) => b.lastActivityAt - a.lastActivityAt

/**
 * The one rule for what the panel lists: the features that belong to the epic,
 * and the parked ones the backlog files under it (decision 10).
 */
export function epicFeatureGroups(
  epicId: string,
  features: readonly FeatureListItem[],
  chats: readonly ThreadEntry[],
): EpicFeatureGroups {
  const own = features.filter((f) => f.chatId === epicId)
  const filedUnder = backlogEpics(chats, features)
  const followUps = features.filter((f) => !f.chatId && isParked(f) && filedUnder(f)?.id === epicId)
  return {
    inProgress: orderInEpic(own.filter(inEpic), (f) => f),
    parked: [...own.filter(isParked), ...followUps].sort(newestMoved),
    followUps: followUps.length,
    shipped: own.filter((f) => f.status === 'shipped').sort(newestMoved),
    archived: own.filter((f) => f.status === 'archived').length,
  }
}

/**
 * The quiet line under a row in progress, only where its mark cannot say it:
 * what the agent asks of you, or why a queued one cannot start. Everything
 * else is its mark alone, with its words on hover (decision 9).
 */
export function epicRowNote(f: FeatureListItem): string | null {
  const need = needsMe(f)
  if (need) return isReadyToTestWhy(need.why) ? 'Ready to test' : need.why
  const problem = upNextProblem(f)
  // One narrow line: what went, by its title. What to do about it is on the
  // feature's own page, and in the row's hover.
  const gone = problem && !f.upNextProblem && f.dependsOn.find((d) => !d.satisfied && d.status === 'archived')
  return gone ? `${gone.title} was archived` : problem
}

/** A row's hover: its title, and its state in words. */
export function epicRowHover(f: FeatureListItem, now: number = Date.now()): string {
  const ago = relTimeAgo(f.lastActivityAt, now)
  if (f.status === 'shipped') return `${f.title} — shipped ${ago}`
  const chip = rowChip(f, now)
  if (chip.kind === 'age') return `${f.title} — idle, last active ${ago}`
  return `${f.title} — ${chip.kind === 'needsMe' || chip.kind === 'limit' ? chip.title : chip.text}`
}

/** A run of shipped features under one heading: "This week", "Last week", "November". */
export interface ShippedSpan {
  label: string
  rows: FeatureListItem[]
}

const DAY = 24 * 60 * 60_000

function spanLabel(at: number, now: number): string {
  const days = (now - at) / DAY
  if (days < 7) return 'This week'
  if (days < 14) return 'Last week'
  const then = new Date(at)
  const today = new Date(now)
  const sameYear = then.getFullYear() === today.getFullYear()
  if (sameYear && then.getMonth() === today.getMonth()) return 'Earlier this month'
  return then.toLocaleDateString('en', sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
}

/** Newest-first rows cut into spans, so a date is said once and not on every row. */
export function shippedSpans(rows: readonly FeatureListItem[], now: number = Date.now()): ShippedSpan[] {
  const spans: ShippedSpan[] = []
  for (const f of rows) {
    const label = spanLabel(f.lastActivityAt, now)
    const last = spans.at(-1)
    if (last?.label === label) last.rows.push(f)
    else spans.push({ label, rows: [f] })
  }
  return spans
}

/** The features whose title holds every word typed, in any order. */
export function findFeatures(rows: readonly FeatureListItem[], typed: string): FeatureListItem[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((f) => words.every((w) => f.title.toLowerCase().includes(w)))
}

/** The phone menu's hint: "4 in progress · 3 parked · 12 shipped", the empty groups left out. */
export function epicFeaturesHint(g: EpicFeatureGroups): string {
  const parts = [
    g.inProgress.length > 0 && `${g.inProgress.length} in progress`,
    g.parked.length > 0 && `${g.parked.length} parked`,
    g.shipped.length > 0 && `${g.shipped.length} shipped`,
  ].filter(Boolean)
  return parts.join(' · ') || 'None yet'
}
