import { useEffect, useRef, useState } from 'react'
import type { ModelRowKey } from '@runcastle/core'
import { trpc } from '../../trpc'
import type { ModelTableView } from '../../lib/api'
import { apiKeyBillingNote } from '../../lib/first-run'
import {
  addedByHand,
  globalTableRows,
  offeredGlobal,
  offeredGlobally,
  offeredProject,
  projectTableRows,
  rowWrite,
  runtimeTroubles,
  sourceLines,
  tableModels,
  withRowChange,
} from '../../lib/model-table'
import { DimLine } from '../../ui'
import { ModelTable, RuntimeTrouble, type RowChange } from './ModelTable'
import { ModelSources, OfferedRows } from './OfferedModels'
import { SettingSection, SettingsSkeleton } from './SettingRow'
import type { FilterState, SettingsPageProps } from './types'

/**
 * Settings → Models (a-models-page-you-can-scan): one table of which model,
 * effort and fast mode each kind of work runs on, under a Default row; in the
 * same table, the models agents choose from, each beside the note that offers
 * it; and one quiet line under it saying where the models come from. The model
 * part of "This project" ({@link ProjectModels}) is the same table over the
 * project's own rows and notes.
 *
 * The components are presentational and approved as designed
 * (`preview/models-page.html`, `preview/project-models.html`); this file only
 * feeds them `settings.modelTable` and sends their changes back.
 */

/** How long "Saved" stays up after a write lands, as on the shared setting row. */
const SAVED_MS = 1400

/** Placeholder rows while the table loads: the Default row and five kinds of work, then the models agents choose from. */
export const MODELS_SKELETON = [['w-16', 'w-24', 'w-28', 'w-28', 'w-20', 'w-24'], ['w-32']] as const

/**
 * The table's reads and writes, globally or for one project: the view, each
 * write with its "Saved" mark and refusal, and the row changes shown at once
 * rather than after the round trip.
 */
function useModelTable(projectId?: string) {
  const utils = trpc.useUtils()
  const input = projectId ? { projectId } : undefined
  const table = trpc.settings.modelTable.useQuery(input)
  const [saved, setSaved] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const landed = (key: string) => {
    setRefusal(null)
    setSaved(key)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaved(null), SAVED_MS)
    void utils.settings.modelTable.invalidate()
    // The chats' pickers start on what the table sets, and list the same models.
    void utils.thread.models.invalidate()
    void utils.settings.get.invalidate()
  }
  const refused = (e: { message: string }) => {
    setRefusal(e.message)
    void utils.settings.modelTable.invalidate()
  }
  const opts = (key: string) => ({ onSuccess: () => landed(key), onError: refused })

  const setRow = trpc.settings.setModelRow.useMutation()
  const setNote = trpc.settings.setModelNote.useMutation()
  const add = trpc.settings.addModel.useMutation()
  const remove = trpc.settings.removeModel.useMutation()
  const refresh = trpc.settings.refreshModels.useMutation({
    onSuccess: () => {
      void utils.settings.modelTable.invalidate()
      void utils.thread.models.invalidate()
    },
    onError: refused,
  })

  return {
    table,
    saved,
    refusal,
    refreshing: refresh.isPending,
    refresh: () => refresh.mutate(),
    row: (row: string, change: RowChange) => {
      const key = row as ModelRowKey
      // Shown at once; the write's answer (or its refusal) settles it.
      utils.settings.modelTable.setData(input, (view) => (view ? withRowChange(view, key, change) : view))
      setRow.mutate({ ...input, row: key, change: rowWrite(change) }, opts(row))
    },
    note: (id: string, note: string | null, hidden?: boolean) =>
      setNote.mutate({ ...input, id, note, ...(hidden ? { hidden } : {}) }, opts(id)),
    addModel: (entry: { id: string; runtime: 'claude-code' | 'codex' }) => add.mutate(entry, opts(entry.id)),
    removeModel: (id: string) => remove.mutate({ id }, opts(id)),
  }
}

type Table = ReturnType<typeof useModelTable>

/** A refused write, said where the table ends: which row runs on the model, which value it would not take. */
function Refusal({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="m-0 mt-2 px-2 text-xs text-danger-text">
      {message}
    </p>
  )
}

/** Whether the filter box leaves the Models page's table standing. */
function tableShown(filter: FilterState): boolean {
  return filter.query.trim() === '' || filter.counts.models > 0
}

export function ModelsPage({ filter }: SettingsPageProps) {
  const t = useModelTable()
  if (t.table.isLoading) return <SettingsSkeleton groups={MODELS_SKELETON} />
  if (t.table.error) return <DimLine>Could not load the models: {t.table.error.message}</DimLine>
  if (!t.table.data || !tableShown(filter)) return null
  return <GlobalModels view={t.table.data} t={t} />
}

function GlobalModels({ view, t }: { view: ModelTableView; t: Table }) {
  // The same report the shell already asked for: a cached read, not a new run.
  const doctor = trpc.setup.doctor.useQuery(undefined, { refetchOnWindowFocus: false })
  const apiKeyNote = apiKeyBillingNote(doctor.data?.results ?? [])
  const rows = globalTableRows(view)
  const models = tableModels(view)
  const troubles = runtimeTroubles(view, rows)
  // Claude Code billing an API key is worth a word on its line (sessions-never-pick-up-a-project-s-api-key decision 6).
  const lines = sourceLines(view).map((line) =>
    line.runtime === 'claude-code' && apiKeyNote ? { ...line, text: `${line.text} · ${apiKeyNote}`, trouble: true } : line,
  )
  return (
    <>
      <ModelTable
        rows={rows}
        models={models}
        saved={t.saved}
        onChange={t.row}
        notice={
          troubles.length > 0 && (
            <>
              {troubles.map((trouble) => (
                <RuntimeTrouble key={trouble.runtime} runtime={trouble.runtime} rows={trouble.rows} error={trouble.error} />
              ))}
            </>
          )
        }
      >
        <OfferedRows
          offered={offeredGlobal(view)}
          models={models}
          saved={t.saved}
          onNote={(id, note) => t.note(id, note)}
          onRemove={(id) => t.note(id, null)}
          onAdd={(entry) => t.note(entry.id, entry.note)}
        />
      </ModelTable>
      <ModelSources
        lines={lines}
        added={addedByHand(view)}
        refreshing={t.refreshing}
        onRefresh={t.refresh}
        onAddById={t.addModel}
        onRemove={t.removeModel}
      />
      <Refusal message={t.refusal} />
    </>
  )
}

/**
 * The model part of "This project" (decisions 6, 13 and 20): the same table,
 * each row following the global one until the project sets it, and the models
 * agents choose from with the project's own changes.
 */
export function ProjectModels({ projectId }: { projectId: string }) {
  const t = useModelTable(projectId)
  if (t.table.isLoading) return <SettingsSkeleton groups={[MODELS_SKELETON[0]]} />
  if (t.table.error) return <DimLine>Could not load the models: {t.table.error.message}</DimLine>
  const view = t.table.data
  if (!view) return null
  const models = tableModels(view)
  return (
    <SettingSection title="Model" description="Anything left unset follows Models. This project’s Default covers every row it does not set.">
      <div className="mt-2">
        <ModelTable rows={projectTableRows(view)} models={models} saved={t.saved} onChange={t.row}>
          <OfferedRows
            offered={offeredProject(view)}
            models={models}
            saved={t.saved}
            description="The global list, with this project’s changes. Reword a note, stop offering a model here, or offer one only here."
            onNote={(id, note) => t.note(id, note)}
            onRemove={(id) => (offeredGlobally(view, id) ? t.note(id, null, true) : t.note(id, null))}
            onReset={(id) => t.note(id, null)}
            onAdd={(entry) => t.note(entry.id, entry.note)}
          />
        </ModelTable>
        <Refusal message={t.refusal} />
      </div>
    </SettingSection>
  )
}
