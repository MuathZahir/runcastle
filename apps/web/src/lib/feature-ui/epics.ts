import type { FeatureListItem } from '../api'
import type { ThreadEntry } from '../chat-thread'
import { standingNeed, triageOf, type TriageKey } from './sidebar'
import type { EpicColor, EpicIconId } from '../epic-look'
import { relTime } from '../format'

/**
 * The sidebar as a list of epics (docs/features/orchestrator-chats-become-epics):
 * each orchestrator chat is an epic, and the features it cut sit under it. Pure
 * ordering and wording over wire data; the component is `SidebarEpics`.
 */

/** A feature in the epic list. */
export interface EpicFeature {
  feature: FeatureListItem
}

/** One epic: its chat, and the features it cut that are in motion or up next. */
export interface Epic {
  chat: ThreadEntry
  features: EpicFeature[]
  /** Its colour (epics-that-look-alive decision 2); blue until the server stores one. */
  color?: EpicColor | null
  /** Its icon id (decision 1); the default chat bubble while unset. */
  icon?: EpicIconId | null
  /** How many of its features shipped (decision 4): the slim row's "3 shipped". */
  shipped?: number
  /**
   * Its parked drafts, newest moved first (epics-hold-their-own-work decision 3):
   * behind the "2 parked" line. Up-next drafts are in `features`, with the work in motion.
   */
  parked?: FeatureListItem[]
  /**
   * How many of its features merged into its branch and not yet into main
   * (an-epic-has-its-own-branch): the tray's "3 not on main". Absent or 0 while
   * main has everything.
   */
  offMain?: number
  /** The branch the epic's work goes to, by its real name; absent when not known. */
  base?: string
}

/** One group of the list, in display order: an epic. Features with no epic have their own section (new-work-finds-its-own-home). */
export type EpicGroup = { kind: 'epic'; epic: Epic; yellow: boolean }

/** The lanes an epic nests, in the order it nests them (decision 8); the rest are the shelves' (decision 9). */
const EPIC_LANES: readonly TriageKey[] = ['needsYou', 'working', 'idle', 'upNext']

/** Whether a feature sits under its epic: in motion or up next. Parked, shipped and archived ones are on the shelves. */
export function inEpic(f: FeatureListItem): boolean {
  return EPIC_LANES.includes(triageOf(f))
}

/** A parked draft: not started and not up next. It sits behind its epic's "N parked" line (epics-hold-their-own-work decision 3). */
export function isParked(f: FeatureListItem): boolean {
  return triageOf(f) === 'drafts'
}

/** A feature needs the human: its own row wears the amber dot. */
export function featureIsYellow(f: FeatureListItem): boolean {
  return triageOf(f) === 'needsYou'
}

/** Something in the epic is yellow: its chat needs you, or one of its features does (decision 8). */
export function epicIsYellow(epic: Pick<Epic, 'chat' | 'features'>): boolean {
  return !!standingNeed(epic.chat.need) || epic.features.some((x) => featureIsYellow(x.feature))
}

/** Inside an epic: needs you first, then working, idle, up next; ties keep their order. */
export function orderInEpic<T>(items: readonly T[], featureOf: (x: T) => FeatureListItem): T[] {
  const rank = (x: T) => {
    const i = EPIC_LANES.indexOf(triageOf(featureOf(x)))
    return i < 0 ? EPIC_LANES.length : i
  }
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i)
    .map(({ x }) => x)
}

/**
 * The list's groups (decision 8): epics with something yellow first, then those
 * in motion, then idle ones (epics-that-look-alive decision 8), each group newest
 * started first. Each epic's features come in their own order, only those in
 * motion or up next.
 */
export function orderEpicList(epics: readonly Epic[]): EpicGroup[] {
  const byNewest = [...epics].sort((a, b) => b.chat.createdAt - a.chat.createdAt)
  const groups: EpicGroup[] = byNewest.map((e) => ({
    kind: 'epic',
    epic: { ...e, features: orderInEpic(e.features.filter((x) => inEpic(x.feature)), (x) => x.feature) },
    yellow: epicIsYellow(e),
  }))
  const yellow = groups.filter((g) => g.yellow)
  const busy = groups.filter((g) => !g.yellow && !epicIsIdle(g.epic))
  const resting = groups.filter((g) => !g.yellow && epicIsIdle(g.epic))
  return [...yellow, ...busy, ...resting]
}

/** The features with no epic, in their own section: needs you first, then working, idle, up next. */
export function orderLone(features: readonly FeatureListItem[]): FeatureListItem[] {
  return orderInEpic(features.filter(inEpic), (f) => f)
}

/**
 * An epic at rest (epics-that-look-alive decision 4): its chat neither works,
 * asks nor waits for the usage limit, and nothing it cut is in motion or up next. It sorts below busy ones.
 * Pass the epic as `orderEpicList` returns it (its features already filtered).
 */
export function epicIsIdle(epic: Pick<Epic, 'chat' | 'features'>): boolean {
  // A chat the usage limit holds is not at rest: it carries on by itself when the limit resets.
  return epic.chat.state !== 'working' && !standingNeed(epic.chat.need) && epic.chat.limitUntil === undefined && epic.features.length === 0
}

/**
 * A shelf row's words (decision 21): its epic's name in the quiet line. A
 * shipped or archived row's state is its shelf's name, so the epic stands
 * alone; a backlog row keeps what it says about starting.
 */
export function shelfFeatureWords(f: FeatureListItem, words: string, epic: string | null): string {
  if (!epic) return words
  if (f.status === 'shipped' || f.status === 'archived') return epic
  return `${epic} · ${words}`
}

/**
 * The epic list's input from wire data (decisions 4–7, 16): every orchestrator
 * chat `listed` says is listed becomes an epic with the features it cut
 * (`chatId`) that are in motion or up next. A feature
 * with no origin chat, or one not listed as an epic, goes to the Features section.
 */
export function epicsFrom(
  chats: readonly ThreadEntry[],
  features: readonly FeatureListItem[],
  listed: (chat: ThreadEntry) => boolean,
): { epics: Epic[]; other: FeatureListItem[] } {
  const epicChats = chats.filter((t) => t.role === 'project' && listed(t))
  const ids = new Set(epicChats.map((t) => t.id))
  const moving = features.filter(inEpic)
  const parked = features.filter(isParked).sort((a, b) => b.lastActivityAt - a.lastActivityAt)
  const epics = epicChats.map((chat) => ({
    chat,
    features: moving.filter((f) => f.chatId === chat.id).map((feature) => ({ feature })),
    parked: parked.filter((f) => f.chatId === chat.id),
    color: chat.color ?? null,
    icon: chat.icon ?? null,
    // The list carries shipped features for the Shipped shelf, so the count needs no server read.
    shipped: features.filter((f) => f.status === 'shipped' && f.chatId === chat.id).length,
    // The server counts what of the epic's branch main lacks (an-epic-has-its-own-branch decision 4).
    offMain: chat.featuresOffMain ?? 0,
    ...(chat.baseBranch ? { base: chat.baseBranch } : {}),
  }))
  const other = moving.filter((f) => !f.chatId || !ids.has(f.chatId))
  return { epics, other }
}

/**
 * A New chat still routing (new-work-finds-its-own-home decision 14): a project
 * chat nobody has named (neither its orchestrator nor the human) that cut no
 * feature. It is no epic yet: the sidebar lists it as a thin "Routing: …" line
 * under the Ask box, and the routing card's pickers leave it out.
 */
export function isRouting(chat: ThreadEntry, features: readonly Pick<FeatureListItem, 'chatId'>[]): boolean {
  return (
    chat.role === 'project' &&
    !chat.orchestrator &&
    !chat.hidden &&
    !chat.epicNamed &&
    !chat.humanNamed &&
    !features.some((f) => f.chatId === chat.id)
  )
}

/** A project chat that is no epic: the orchestrator, or an old New chat, hidden or not (decisions 6, 14). */
export function isNewChat(chat: ThreadEntry, features: readonly Pick<FeatureListItem, 'chatId'>[]): boolean {
  return !!chat.orchestrator || !!chat.hidden || isRouting(chat, features)
}

/** A shelf row's epic: its origin chat's name, when the chat list holds it (decision 21). */
export function epicNameOf(f: Pick<FeatureListItem, 'chatId'>, chats: readonly ThreadEntry[]): string | null {
  if (!f.chatId) return null
  return chats.find((t) => t.id === f.chatId && t.role === 'project')?.title ?? null
}

/**
 * Which epic each parked feature is filed under (a-backlog-you-can-see decision
 * 1): the epic it belongs to, else the one it came from. The second is only a
 * note: the feature starts off main and is on no epic's card. Null when neither
 * is an epic the chat list holds.
 */
export function backlogEpics(
  chats: readonly ThreadEntry[],
  features: readonly Pick<FeatureListItem, 'chatId'>[],
): (f: Pick<FeatureListItem, 'chatId' | 'startedInThreadId'>) => ThreadEntry | null {
  const projectChats = new Map(chats.filter((t) => t.role === 'project').map((t) => [t.id, t]))
  return (f) => {
    if (f.chatId) return projectChats.get(f.chatId) ?? null
    const from = f.startedInThreadId ? projectChats.get(f.startedInThreadId) : undefined
    return from && !isNewChat(from, features) ? from : null
  }
}

/**
 * The epic you are in (a-backlog-you-can-see decision 7), which the sidebar
 * keeps listed even when it is at rest or completed: the chat in front, else the
 * open feature's epic (a parked one's as the backlog files it), else the one All
 * features is narrowed to.
 */
export function epicInView(
  { chat, feature, narrowedTo }: { chat: string | null; feature: FeatureListItem | undefined; narrowedTo: string | null },
  chats: readonly ThreadEntry[],
  features: readonly FeatureListItem[],
): string | null {
  if (chat) return chat
  if (!feature) return narrowedTo
  return isParked(feature) ? (backlogEpics(chats, features)(feature)?.id ?? null) : (feature.chatId ?? null)
}

/**
 * The epic branch a feature merges into (an-epic-has-its-own-branch decision 2):
 * its base, when that is its origin epic's own branch; null for a lone feature
 * or one started before its epic had a branch (it merges into main).
 */
export function epicBaseOf(f: Pick<FeatureListItem, 'chatId' | 'baseBranch'>, chats: readonly ThreadEntry[]): string | null {
  if (!f.chatId || !f.baseBranch) return null
  const branch = chats.find((t) => t.id === f.chatId && t.role === 'project')?.epicBranch
  return branch && branch === f.baseBranch ? branch : null
}
