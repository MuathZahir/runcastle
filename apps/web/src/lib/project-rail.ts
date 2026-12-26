import type { FeatureListItem, Project } from './api'
import { projectAllDone, projectNeedsYou } from './projects'

/**
 * The project rail's pure half (docs/features/a-better-way-to-move-between-projects):
 * what each tile shows, where a dragged tile lands, and which tile Alt+digit
 * names. The rail component, the phone row and the window's shortcut handler
 * all read these, so the three can never disagree about the order.
 */

/**
 * A project's icon as an image address, or null when it shows its letters. The
 * drawing goes in whole, so there is no file to serve; it is only ever used as
 * a mask, where an SVG cannot run anything.
 */
export function iconSrc(project: Pick<Project, 'icon'>): string | null {
  const { icon } = project
  return icon?.svg && !icon.letters ? svgSrc(icon.svg) : null
}

/** An SVG's text as an image address. */
export function svgSrc(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** One tile on the rail, in rail order. */
export interface RailTile {
  id: string
  name: string
  /** Two letters from the name's first two words; one for a one-word name. */
  initials: string
  /** Its simple one-colour icon, in the letters' place and colour (projects-show-their-own-logo). */
  icon?: string | null
  /** Something is working here: a small spinner in the corner, unless the dot is there. */
  working?: boolean
  /** Something here waits on the human (never true for the project in front). */
  needsYou: boolean
  /** Everything here that waits on the human is ready to test or to complete: the dot is the green done mark (a-green-dot-when-work-is-done decision 5). */
  done?: boolean
  /** The Alt+digit that reaches it (1–9), or null past the ninth tile. */
  shortcut: number | null
}

/** How many tiles have a shortcut: Alt+1 … Alt+9. */
export const RAIL_SHORTCUTS = 9

/**
 * A name's initials: "JanaLearn_Updated" → "JL", "runcastle-demo" → "RD",
 * "runcastle" → "R". Words split on `-`, `_`, `.`, whitespace and camelCase.
 */
export function initialsOf(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase()
  return (words[0]?.[0] ?? '?').toUpperCase()
}

/**
 * The rail's tiles. `featureLists[i]` is `projects[i]`'s feature list (empty
 * while it loads); a project needs you by the same rule as the sidebar's
 * Needs-you section and the tab title, except the one in front, whose sidebar
 * already says so.
 */
export function railTiles(
  projects: readonly Project[],
  featureLists: readonly (readonly FeatureListItem[] | undefined)[],
  currentProjectId: string | null,
  /** `projects[i]`'s epic chats waiting on the human unseen (the overview's `chatsNeedYou`). */
  chatsNeedYou: readonly (number | undefined)[] = [],
  /** Whether something works in `projects[i]`; shown on the project in front too. */
  working: readonly boolean[] = [],
  /** `projects[i]`'s epics ready to complete and not opened since. */
  offers: readonly number[] = [],
): RailTile[] {
  return projects.map((p, i) => {
    const needsYou = p.id !== currentProjectId && projectNeedsYou(featureLists[i] ?? [], chatsNeedYou[i] ?? 0, offers[i] ?? 0)
    return {
      id: p.id,
      name: p.name,
      initials: initialsOf(p.name),
      icon: iconSrc(p),
      working: working[i] ?? false,
      needsYou,
      ...(needsYou && projectAllDone(featureLists[i] ?? [], chatsNeedYou[i] ?? 0, offers[i] ?? 0) ? { done: true } : {}),
      shortcut: i < RAIL_SHORTCUTS ? i + 1 : null,
    }
  })
}

/**
 * `ids` with `id` moved to `toIndex` (clamped to the list), the rest keeping
 * their order. An id not in the list, or a move to where it already is,
 * returns the list unchanged.
 */
export function moveInList<T extends string>(ids: readonly T[], id: T, toIndex: number): T[] {
  const from = ids.indexOf(id)
  if (from < 0) return [...ids]
  const to = Math.max(0, Math.min(ids.length - 1, toIndex))
  if (to === from) return [...ids]
  const rest = ids.filter((_, i) => i !== from)
  rest.splice(to, 0, id)
  return rest
}

/** The minimal subset of `KeyboardEvent` {@link railShortcutIndex} reads. */
export interface RailShortcutEvent {
  code: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/**
 * Alt+1 … Alt+9 → the tile index 0 … 8; anything else → null. Read from the
 * physical key (`code`), since macOS Option composes the digit into another
 * character. With Ctrl, Meta or Shift held the chord is someone else's (and
 * Ctrl+Alt is AltGr on Windows), so it is left alone; Alt+0 names no tile.
 */
export function railShortcutIndex(ev: RailShortcutEvent): number | null {
  if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return null
  const m = /^Digit([1-9])$/.exec(ev.code)
  return m ? Number(m[1]) - 1 : null
}
