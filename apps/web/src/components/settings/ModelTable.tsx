import type { ReactNode } from 'react'
import type { AgentRuntime } from '@runcastle/core'
import { IconUndo } from '../../icons'
import { cx, IconButton, StatusDot, Switch } from '../../ui'
import {
  SELECT_FIELD,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../../ui/select'
import { RUNTIME_LABEL } from '../../lib/settings'
import { REVEAL, RuntimeIcon, TABLE_HEAD } from './table-parts'
import { SaveMark } from './SettingRow'

/**
 * One table of which model runs each kind of chat (a-models-page-you-can-scan,
 * decisions 1, 2, 9–11): a Default row on top, then a row per kind of chat, each
 * with a model, an effort and fast mode. Shared by Settings → Models, which adds
 * the models agents choose from as more rows of the same grid, and the model
 * part of "This project"; the only difference is what an unset cell follows.
 *
 * An unset cell is never blank: it shows, in grey, the value it follows — so a
 * reader sees what will run without reading the row above (decision 10).
 * Presentational: rows, the models a row may pick, and one change callback.
 */

/** A level as the picker names it. Unknown levels a model reports show as reported. */
const EFFORT_LABEL: Record<string, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
}
export const effortLabel = (level: string) => EFFORT_LABEL[level] ?? level

/** A model a row may run, as the table needs it. */
export interface TableModel {
  id: string
  /** Readable: "Opus 5.5 · 1M", never the raw id. */
  label: string
  runtime: AgentRuntime
  note?: string
  /** The effort levels it offers; empty when it has none (decision 11). */
  efforts: string[]
  /** Known to have fast mode (decision 12). */
  fast: boolean
  /** A quiet word for the picker when it has no note: "New", "Retires 15 Dec". */
  hint?: string
}

/** What one cell, or the row, is set to on its own; `null` follows. */
export interface RowSetting {
  model: string | null
  effort: string | null
  fast: boolean | null
}

export interface TableRow {
  key: string
  label: string
  description: string
  own: RowSetting
  /**
   * What each unset cell follows, already resolved, and from where ("Default",
   * "Global", "Project default"). Absent on the global Default row, which
   * follows nothing: its model is always set and its effort falls to the
   * model's own.
   */
  follows?: { from: string; model: string; effort: string | null; fast: boolean; /** Where the effort comes from, when not `from`. */ effortFrom?: string }
}

export type RowChange = Partial<RowSetting> | 'reset'

/**
 * One grid for the whole table, every row a subgrid of it, so the columns line
 * up while Model and Effort grow to their longest value ("Project default ·
 * Sonnet 5.5") instead of cutting it. Their floors fit the global page's
 * longest follow text, so that page never shifts as values change. The last
 * track holds the 24px reset plus the row's 8px right padding.
 */
const GRID = 'grid grid-cols-[minmax(0,1fr)_minmax(204px,auto)_minmax(160px,auto)_32px_32px] gap-x-3'
/** A row of the table's grid; pieces rendered inside the table (`children`) use it to line up. */
export const ROW = 'col-span-full grid grid-cols-subgrid items-center'

export function ModelTable({
  rows,
  models,
  onChange,
  saved,
  notice,
  children,
}: {
  rows: TableRow[]
  models: TableModel[]
  onChange: (row: string, change: RowChange) => void
  /** The row whose write just landed. */
  saved?: string | null
  /** Under the rows: a runtime's error that touches a row (decision 5). */
  notice?: ReactNode
  /** More rows in the same grid, after the kinds of work: the models agents choose from. */
  children?: ReactNode
}) {
  return (
    <div>
      <div className={GRID}>
        <div className={cx(ROW, TABLE_HEAD)}>
          <span>Work</span>
          <span>Model</span>
          <span>Effort</span>
          <span>Fast</span>
          <span />
        </div>
        {rows.map((row, i) => (
          <ModelTableRow
            key={row.key}
            row={row}
            models={models}
            first={i === 0}
            saved={saved === row.key}
            onChange={(change) => onChange(row.key, change)}
          />
        ))}
        {notice && <div className="col-span-full">{notice}</div>}
        {children}
      </div>
    </div>
  )
}

function ModelTableRow({
  row,
  models,
  first,
  saved,
  onChange,
}: {
  row: TableRow
  models: TableModel[]
  first: boolean
  saved: boolean
  onChange: (change: RowChange) => void
}) {
  const { own, follows } = row
  const modelId = own.model ?? follows?.model ?? ''
  const model = models.find((m) => m.id === modelId)
  const anySet = follows !== undefined && (own.model !== null || own.effort !== null || own.fast !== null)

  return (
    <div
      className={cx(
        ROW,
        'group min-h-12 border-b px-2 py-1.5 transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover',
        // The Default row is what every other row falls back to: a firmer rule under it.
        first ? 'border-border-strong' : 'border-border-subtle',
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className={cx('flex items-center gap-2 text-md text-text', first && 'font-medium')}>
          {row.label}
          {saved && <SaveMark />}
        </span>
        <span className="text-xs text-pretty text-text-tertiary">
          {row.description}
        </span>
      </span>
      <ModelCell row={row} models={models} model={model} onChange={onChange} />
      <EffortCell row={row} model={model} onChange={onChange} />
      <span className="flex items-center">
        {model?.fast && (
          <Switch
            aria-label={`Fast mode for ${row.label}`}
            checked={own.fast ?? follows?.fast ?? false}
            onChange={(fast) => onChange({ fast })}
          />
        )}
      </span>
      {anySet ? (
        <IconButton
          label={`Reset ${row.label} to ${follows?.from ?? 'default'}`}
          size="sm"
          icon={<IconUndo />}
          onClick={() => onChange('reset')}
          className={REVEAL}
        />
      ) : (
        <span />
      )}
    </div>
  )
}

function ModelCell({
  row,
  models,
  model,
  onChange,
}: {
  row: TableRow
  models: TableModel[]
  model: TableModel | undefined
  onChange: (change: RowChange) => void
}) {
  const { own, follows } = row
  const followed = follows ? models.find((m) => m.id === follows.model) : undefined
  const runtimes = [...new Set(models.map((m) => m.runtime))]
  return (
    <Select
      value={own.model ?? ''}
      onValueChange={(next) => onChange({ model: next === '' ? null : next })}
    >
      <SelectTrigger
        aria-label={`Model for ${row.label}`}
        className={cx(SELECT_FIELD, 'w-full', own.model === null && 'text-text-tertiary')}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {model && <RuntimeIcon runtime={model.runtime} />}
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent>
        {follows && (
          <SelectItem value="">
            {follows.from} · {followed?.label ?? follows.model}
          </SelectItem>
        )}
        {runtimes.map((runtime) => (
          <SelectGroup key={runtime}>
            <SelectLabel>{RUNTIME_LABEL[runtime]}</SelectLabel>
            {models
              .filter((m) => m.runtime === runtime)
              .map((m) =>
                m.note || m.hint ? (
                  <SelectItem key={m.id} value={m.id} description={m.note || m.hint}>
                    {m.label}
                  </SelectItem>
                ) : (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label}
                  </SelectItem>
                ),
              )}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

function EffortCell({
  row,
  model,
  onChange,
}: {
  row: TableRow
  model: TableModel | undefined
  onChange: (change: RowChange) => void
}) {
  const { own, follows } = row
  if (!model || model.efforts.length === 0) {
    return (
      <span title="This model has no effort levels" className="px-2.5 text-sm text-text-disabled">
        —
      </span>
    )
  }
  // What an unset cell follows, unless this model does not offer it: then the
  // model's own default level runs (decision 10).
  const followed = follows?.effort && model.efforts.includes(follows.effort) ? follows.effort : null
  const followText = follows
    ? `${follows.effortFrom ?? follows.from} · ${followed ? effortLabel(followed) : 'Model’s'}`
    : 'Model’s default'
  // A level set for another model that this one lacks reads as unset.
  const value = own.effort && model.efforts.includes(own.effort) ? own.effort : ''
  return (
    <Select value={value} onValueChange={(next) => onChange({ effort: next === '' ? null : next })}>
      <SelectTrigger
        aria-label={`Effort for ${row.label}`}
        className={cx(SELECT_FIELD, 'w-full', value === '' && 'text-text-tertiary')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="">{followText}</SelectItem>
        {model.efforts.map((level) => (
          <SelectItem key={level} value={level}>
            {effortLabel(level)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * A runtime's error, in orange, when a row runs on that runtime (decision 5).
 * Elsewhere the same error is one grey line in the sources line under the table.
 */
export function RuntimeTrouble({ runtime, rows, error }: { runtime: AgentRuntime; rows: string[]; error: string }) {
  return (
    <p className="m-0 flex items-start gap-2 border-b border-border-subtle px-2 py-2.5 text-xs text-warning-text">
      <StatusDot tone="warning" className="mt-1.5" />
      <span>
        {rows.join(' and ')} {rows.length === 1 ? 'runs' : 'run'} on {RUNTIME_LABEL[runtime]}, which can’t list
        its models: {error}.
      </span>
    </p>
  )
}
