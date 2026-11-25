import { useState } from 'react'
import { trpc } from '../../trpc'
import { pageRows, type SettingRow as Row, type SettingsGroup } from '../../lib/settings'
import type { ProjectFinding } from '../../lib/api'
import { DimLine } from '../../ui'
import { EvidencePopover } from './EvidencePopover'
import { ProjectModels } from './ModelsPage'
import { SettingGroup, SettingsSkeleton } from './SettingRow'
import type { FilterState, SettingsPageProps } from './types'

/** The model table stands while nothing is searched: its rows are not `settings.get` fields the filter knows. */
const showsModels = (filter: FilterState) => filter.query.trim() === ''

/**
 * This project: the fields a project may set for itself, grouped by task
 * (flow-redesign-settings, decisions 5 and 7).
 *
 * The global/project split is expressed *inside* a field rather than by a second
 * copy of it: a key with a global twin is ONE control, showing the inherited
 * value as ghost text under a `Global` chip until this project sets its own —
 * at which point the chip reads `This project` and carries the one action that
 * undoes it. The old surface said the same thing three times (an "Inherited
 * from global" sentence, an OVERRIDDEN badge and a "Clear override" link) and
 * still never showed what would actually run.
 *
 * Prepared values carry their provenance as a chip; the evidence behind it is a
 * popover, never the paragraphs it used to be.
 */

/**
 * The sections after the model table, in render order, with the heading each
 * one carries. The model section is the model table (`ProjectModels`), the
 * same one Settings → Models shows, over this project's own rows and notes.
 */
const GROUPS: readonly { group: SettingsGroup; title: string }[] = [
  { group: 'commands', title: 'Commands' },
  { group: 'chat', title: 'Epics' },
]

/** Label widths for the placeholder rows of the three sections, in the same order. */
export const PROJECT_SKELETON = [['w-24', 'w-32'], ['w-28', 'w-20', 'w-32'], ['w-24']] as const

export function ProjectPage({ scoped, projectId, filter, highlightField }: SettingsPageProps) {
  // The findings are the provenance behind the chips, and every write to a
  // prepared key re-sources one — so this query is invalidated alongside
  // `settings.get` by the row that issued the write.
  const prep = trpc.project.prep.useQuery({ projectId })
  /** The one row whose evidence is open — never two at once. */
  const [openEvidence, setOpenEvidence] = useState<string | null>(null)

  if (scoped.isLoading) return <SettingsSkeleton groups={PROJECT_SKELETON} />
  if (scoped.error) return <DimLine>Could not load settings: {scoped.error.message}</DimLine>
  if (!scoped.data) return null

  const findings = prep.data?.findings ?? []
  const byKey = new Map<string, ProjectFinding>(findings.map((f) => [f.key, f]))
  const rows = pageRows(scoped.data, 'project', findings)

  const evidence = (row: Row) => {
    const finding = byKey.get(row.key)
    if (openEvidence !== row.key || !finding?.evidence) return null
    return (
      <EvidencePopover
        source={finding.source}
        evidence={finding.evidence}
        onClose={() => setOpenEvidence(null)}
      />
    )
  }

  return (
    <>
      {showsModels(filter) && <ProjectModels projectId={projectId} />}
      {GROUPS.map(({ group, title }) => (
        <SettingGroup
          key={group}
          title={title}
          rows={rows.filter((row) => row.group === group)}
          projectId={projectId}
          filter={filter}
          highlightField={highlightField}
          onOpenEvidence={(key) => setOpenEvidence((open) => (open === key ? null : key))}
          evidence={evidence}
        />
      ))}
    </>
  )
}
