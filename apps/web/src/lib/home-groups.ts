import { isReadyToTestWhy } from '@runcastle/core'
import type { FeatureListItem } from './api'
import type { ThreadEntry } from '@runcastle/core'
import { isRouting } from './feature-ui/epics'
import { standingNeed } from './feature-ui/sidebar'

/**
 * The home's quick access (a-home-screen-worth-opening decisions 2, 9–13, 16):
 * two groups, each only when it has something. "Waiting on you" is what waits
 * on an answer first, then what is ready to try; "Open notes" is the newest
 * notes still unsorted.
 */
export type HomeItem =
  | { kind: 'feature'; id: string; feature: FeatureListItem; why: string; threadId: string | null }
  | { kind: 'chat'; id: string; chat: ThreadEntry; why: string }
  | { kind: 'note'; id: string; text: string; at: number }

export type HomeGroupKey = 'needs' | 'notes'

export interface HomeGroup {
  key: HomeGroupKey
  label: string
  items: HomeItem[]
  /** How many it holds in all; the rows shown are its first few. */
  total: number
}

const SHOWN: Record<HomeGroupKey, number> = { needs: 4, notes: 3 }

const LABEL: Record<HomeGroupKey, string> = {
  needs: 'Waiting on you',
  notes: 'Open notes',
}

export function homeGroups(
  features: readonly FeatureListItem[],
  chats: readonly ThreadEntry[],
  notes: readonly { id: string; text: string; status: string; createdAt: number }[] = [],
): HomeGroup[] {
  const active = features.filter((f) => f.status === 'active')
  // A need whose chat works reads working until the turn ends (dots-go-when-you-ve-seen-them decision 4).
  const waiting = active.filter((f) => standingNeed(f.need) && !isReadyToTestWhy(f.need!.why))
  const ready = active.filter((f) => standingNeed(f.need) && isReadyToTestWhy(f.need!.why))
  const projectChats = chats.filter((c) => c.role === 'project' && !c.closedAt)
  // An epic chat whose agent waits on an answer. Never the orchestrator: this list is its own screen's.
  const waitingChats = projectChats.filter((c) => standingNeed(c.need) && !c.hidden && !c.orchestrator)
  const since = (x: { need: { since: number } | null }) => -(x.need?.since ?? 0)

  const needs: HomeItem[] = [
    ...waiting.map((f) => ({ f, at: f.need!.since })),
    ...waitingChats.map((c) => ({ c, at: c.need!.since })),
  ]
    .sort((a, b) => b.at - a.at)
    .map((x) =>
      'f' in x
        ? { kind: 'feature' as const, id: x.f.id, feature: x.f, why: x.f.need!.why, threadId: x.f.need!.threadId ?? null }
        : {
            kind: 'chat' as const,
            id: x.c.id,
            chat: x.c,
            why: isRouting(x.c, features) ? 'Where the work goes' : x.c.need!.why,
          },
    )

  const readyItems: HomeItem[] = [...ready].sort((a, b) => since(a) - since(b)).map((f) => ({
    kind: 'feature',
    id: f.id,
    feature: f,
    why: f.need!.why,
    threadId: f.need!.threadId ?? null,
  }))

  const noteItems: HomeItem[] = notes
    .filter((n) => n.status === 'open')
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((n) => ({ kind: 'note', id: n.id, text: n.text, at: n.createdAt }))

  const group = (key: HomeGroupKey, items: HomeItem[]): HomeGroup | null =>
    items.length === 0 ? null : { key, label: LABEL[key], items: items.slice(0, SHOWN[key]), total: items.length }
  return [group('needs', [...needs, ...readyItems]), group('notes', noteItems)].filter(
    (g): g is HomeGroup => g !== null,
  )
}
