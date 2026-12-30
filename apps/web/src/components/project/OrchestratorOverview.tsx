import type { CatchUpMerge } from '@runcastle/core'
import type { HomeGroup } from '../../lib/home-groups'
import { cx } from '../../ui'
import { CatchUp } from './CatchUp'
import { HomeQuickAccess, type HomeOpeners } from './HomeQuickAccess'

/** The groups the Overview shows. The notes are the panel's own tab, so the panel leaves them out; a phone has no such tab. */
function panelGroups(groups: readonly HomeGroup[], phone: boolean): HomeGroup[] {
  return groups.filter((g) => phone || g.key !== 'notes')
}

/** Whether there is anything to look at: something merged while you were away, or something waits on you. */
export function hasOverview(merged: readonly CatchUpMerge[], groups: readonly HomeGroup[], phone: boolean): boolean {
  return merged.length > 0 || panelGroups(groups, phone).length > 0
}

/** What the phone's "Overview" line says it holds. */
export function overviewHint(merged: readonly CatchUpMerge[], groups: readonly HomeGroup[]): string {
  const total = (key: HomeGroup['key']) => groups.find((g) => g.key === key)?.total ?? 0
  const waiting = total('needs')
  const notes = total('notes')
  const words = [
    ...(waiting ? [`${waiting} waiting on you`] : []),
    ...(merged.length ? [`${merged.length} merged`] : []),
    ...(notes ? [`${notes} ${notes === 1 ? 'note' : 'notes'}`] : []),
  ]
  // "Else": this chat's own question is not listed here, and its title already says it.
  return words.join(' · ') || 'Nothing else waits on you'
}

/**
 * What the project did without you (one-lasting-orchestrator-chat decision 6):
 * what merged while you were away, and what waits on you. Under the composer
 * while the orchestrator's conversation is empty (its home, notes included),
 * and in the panel beside it once it has begun.
 */
export function OrchestratorOverview({
  place,
  merged,
  groups,
  phone,
  onMarkCaughtUp,
  ...open
}: {
  place: 'home' | 'panel'
  merged: CatchUpMerge[]
  groups: HomeGroup[]
  phone: boolean
  onMarkCaughtUp: () => void
} & HomeOpeners) {
  const shown = place === 'panel' ? panelGroups(groups, phone) : groups
  if (place === 'panel' && !hasOverview(merged, groups, phone)) {
    return <p className="m-0 px-6 pt-5 text-sm text-text-tertiary">Nothing merged while you were away, and nothing else waits on you.</p>
  }
  return (
    <div className={place === 'panel' ? cx('flex flex-col gap-3 px-3 pb-3', phone ? 'pt-3' : 'pt-0.5') : 'flex flex-col gap-3'}>
      <CatchUp merged={merged} inPanel={place === 'panel'} onMarkCaughtUp={onMarkCaughtUp} onOpenFeature={(m) => open.onOpenFeature(m.featureId)} />
      <HomeQuickAccess groups={shown} phone={phone} inPanel={place === 'panel'} {...open} />
    </div>
  )
}
