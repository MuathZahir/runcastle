import { type FocusEvent, useEffect, useState } from 'react'
import { AGENT_RUNTIMES, type AgentRuntime } from '@runcastle/core'
import { IconPlus, IconRefresh, IconTrash, IconUndo, IconX } from '../../icons'
import { RUNTIME_LABEL } from '../../lib/settings'
import { Button, cx, IconButton, TextField } from '../../ui'
import { SELECT_FIELD, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../../ui/select'
import { REVEAL, RuntimeIcon } from './table-parts'
import { ROW, type TableModel } from './ModelTable'
import { SaveMark } from './SettingRow'

/**
 * The models agents choose from, as rows of the Models table itself
 * (a-models-page-you-can-scan, decisions 4, 14 and 20): each model is a row,
 * named in the left column like a kind of work, with its note — when to use it —
 * across the setting columns. Writing a note offers a model; an empty one takes
 * it back. The always-open last row adds one, so nothing hides behind a fold.
 *
 * Render inside `ModelTable` (its `children`): every row here is a row of its
 * grid. Presentational: the offered notes, every model, and callbacks.
 */

export interface OfferedModel {
  id: string
  /** Its own note here; empty while it follows. */
  note: string
  /** In a project: the global note it follows until it sets its own. */
  inherited?: string
  /** In a project: a globally offered model this project does not offer. */
  hidden?: boolean
}

export function OfferedRows({
  offered,
  models,
  onNote,
  onRemove,
  onReset,
  onAdd,
  saved,
  followFrom = 'Global',
  description = 'When an epic plans a feature or a feature’s agent starts a worker, it picks one of these. Your note tells it when.',
}: {
  offered: OfferedModel[]
  /** In a project: go back to the global note, or offer a hidden model again. */
  onReset?: (id: string) => void
  /** Where an inherited note comes from, as an unset cell names it. */
  followFrom?: string
  description?: string
  /** Every model this machine offers, readable. */
  models: TableModel[]
  onNote: (id: string, note: string) => void
  onRemove: (id: string) => void
  onAdd: (entry: OfferedModel) => void
  /** The model whose write just landed. */
  saved?: string | null
}) {
  const taken = new Set(offered.map((o) => o.id))
  return (
    <>
      <div className={cx(ROW, 'mt-8 border-b border-border px-2 pb-2')}>
        <span className="col-span-full flex flex-col gap-0.5">
          <span className="text-md font-medium text-text">Models agents choose from</span>
          <span className="text-xs text-pretty text-text-tertiary">{description}</span>
        </span>
      </div>
      {offered.map((o) => (
        <OfferedRow
          key={o.id}
          entry={o}
          models={models}
          saved={saved === o.id}
          followFrom={followFrom}
          onNote={onNote}
          onRemove={onRemove}
          onReset={onReset}
        />
      ))}
      <AddRow models={models.filter((m) => !taken.has(m.id))} onAdd={onAdd} first={offered.length === 0} />
    </>
  )
}

const NOTE_INPUT = cx(
  '-ml-2 h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm text-text',
  'transition-colors duration-(--dur-1) ease-app placeholder:text-text-tertiary',
  'hover:border-border focus:border-accent focus:bg-fill',
)

function OfferedRow({
  entry,
  models,
  saved,
  followFrom,
  onNote,
  onRemove,
  onReset,
}: {
  entry: OfferedModel
  models: TableModel[]
  saved: boolean
  followFrom: string
  onNote: (id: string, note: string) => void
  onRemove: (id: string) => void
  onReset: ((id: string) => void) | undefined
}) {
  const [draft, setDraft] = useState(entry.note)
  useEffect(() => setDraft(entry.note), [entry.note])
  const model = models.find((m) => m.id === entry.id)
  const label = model?.label ?? entry.id
  const follows = entry.inherited !== undefined
  const commit = () => {
    const next = draft.trim()
    if (next === entry.note.trim()) return
    // Emptying a note: a project's own goes back to following, anything else stops being offered.
    if (next === '') (follows && onReset ? onReset : onRemove)(entry.id)
    else onNote(entry.id, next)
  }
  // An unset note shows, in grey, the one it follows, like an unset cell above.
  const placeholder = entry.hidden ? 'Not offered in this project' : follows ? `${followFrom} · ${entry.inherited}` : ''
  const changed = follows && (entry.hidden || entry.note !== '')
  return (
    <div
      className={cx(
        ROW,
        'group min-h-12 border-b border-border px-2 py-1.5 transition-colors duration-(--dur-1) ease-app hover:bg-fill',
      )}
    >
      <span className={cx('flex min-w-0 items-center gap-2 text-md', entry.hidden ? 'text-text-tertiary' : 'text-text')}>
        {model && <RuntimeIcon runtime={model.runtime} />}
        <span className="truncate" title={entry.id}>
          {label}
        </span>
        {saved && <SaveMark />}
      </span>
      <span className="col-span-3 flex min-w-0 items-center pl-2">
        <input
          type="text"
          aria-label={`When agents should use ${label}`}
          className={NOTE_INPUT}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </span>
      {changed && onReset ? (
        <IconButton
          label={entry.hidden ? `Offer ${label} here again` : `Reset ${label} to ${followFrom.toLowerCase()}`}
          size="sm"
          icon={<IconUndo />}
          onClick={() => onReset(entry.id)}
          className={REVEAL}
        />
      ) : (
        <IconButton
          label={follows ? `Don’t offer ${label} in this project` : `Stop offering ${label} to agents`}
          size="sm"
          icon={<IconTrash />}
          variant="danger-ghost"
          onClick={() => onRemove(entry.id)}
          className={REVEAL}
        />
      )}
    </div>
  )
}

/**
 * The last row, always open: a model and a note offer it, saved on their own
 * like every other row (picking-a-model-adds-it) — on leaving the note, on
 * Enter, or on picking the model once the note is written. No button to miss.
 */
function AddRow({ models, onAdd, first }: { models: TableModel[]; onAdd: (entry: OfferedModel) => void; first: boolean }) {
  const [note, setNote] = useState('')
  const [id, setId] = useState('')
  const add = (model: string, text: string) => {
    if (model === '' || text.trim() === '') return
    onAdd({ id: model, note: text.trim() })
    setNote('')
    setId('')
  }
  const pick = (model: string) => {
    setId(model)
    add(model, note)
  }
  // Leaving the row saves it; moving between its note, its picker and the
  // picker's open list does not, so the model can still change after the note.
  const leave = (e: FocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget
    if (to && (e.currentTarget.contains(to) || to.closest('[role="listbox"]'))) return
    add(id, note)
  }
  // A picked model waits only on its note: say so where the note goes.
  const placeholder =
    id !== '' ? 'Add a note to offer it' : first ? 'When should agents use it? e.g. “Simple, mechanical work”' : 'When should agents use it?'
  return (
    <div className={cx(ROW, 'group min-h-12 border-b border-border px-2 py-1.5')} onBlur={leave}>
      <span className="-ml-2 min-w-0">
        <ModelPicker label="Model to offer" value={id} models={models} placeholder={first ? 'Choose a model' : 'Offer another model'} onPick={pick} />
      </span>
      <span className="col-span-3 flex min-w-0 items-center pl-2">
        <input
          type="text"
          aria-label="When agents should use it"
          placeholder={placeholder}
          className={NOTE_INPUT}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add(id, note)}
        />
      </span>
      <span aria-hidden />
    </div>
  )
}

function ModelPicker({
  label,
  value,
  models,
  placeholder,
  onPick,
}: {
  label: string
  value: string
  models: TableModel[]
  placeholder?: string
  onPick: (id: string) => void
}) {
  const picked = models.find((m) => m.id === value)
  const runtimes = [...new Set(models.map((m) => m.runtime))]
  return (
    <Select value={value} onValueChange={onPick}>
      <SelectTrigger aria-label={label} className={cx(SELECT_FIELD, 'w-full', value === '' && 'text-text-tertiary')}>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {picked && <RuntimeIcon runtime={picked.runtime} />}
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent>
        {placeholder && <SelectItem value="">{placeholder}</SelectItem>}
        {runtimes.map((runtime) => (
          <SelectGroup key={runtime}>
            <SelectLabel>{RUNTIME_LABEL[runtime]}</SelectLabel>
            {models
              .filter((m) => m.runtime === runtime)
              .map((m) =>
                m.hint ? (
                  <SelectItem key={m.id} value={m.id} description={m.hint}>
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

/**
 * Where the models come from, one quiet line under the table: each runtime's
 * count or why it could not list (decision 5), Refresh, and adding a model by
 * id. Models added by hand show here, each removable.
 */
export function ModelSources({
  lines,
  added,
  refreshing = false,
  onRefresh,
  onAddById,
  onRemove,
  addOpen: addOpenInitial = false,
}: {
  lines: { runtime: AgentRuntime; text: string; trouble?: boolean }[]
  /** Models added by hand. */
  added: { id: string; label: string }[]
  refreshing?: boolean
  onRefresh: () => void
  onAddById: (entry: { id: string; runtime: AgentRuntime }) => void
  onRemove: (id: string) => void
  addOpen?: boolean
}) {
  const [addOpen, setAddOpen] = useState(addOpenInitial)
  return (
    <div className="mt-4 px-2 text-xs text-text-tertiary">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {lines.map((line) => (
          <span key={line.runtime} className={cx('inline-flex items-center gap-1.5', line.trouble && 'text-text-secondary')}>
            <RuntimeIcon runtime={line.runtime} />
            {line.text}
          </span>
        ))}
        <span className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" icon={<IconRefresh />} loading={refreshing} onClick={onRefresh}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
          <Button variant="ghost" size="sm" icon={<IconPlus />} aria-expanded={addOpen} onClick={() => setAddOpen(!addOpen)}>
            Add by id
          </Button>
        </span>
      </div>
      {added.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span>Added by you:</span>
          {added.map((m) => (
            <span key={m.id} className="inline-flex h-6 items-center gap-1 rounded-md bg-fill pr-0.5 pl-2 font-mono text-text-secondary">
              {m.id}
              <IconButton label={`Remove ${m.label}`} size="sm" icon={<IconX />} onClick={() => onRemove(m.id)} />
            </span>
          ))}
        </div>
      )}
      {addOpen && <AddById onAdd={(e) => (onAddById(e), setAddOpen(false))} />}
    </div>
  )
}

function AddById({ onAdd }: { onAdd: (entry: { id: string; runtime: AgentRuntime }) => void }) {
  const [id, setId] = useState('')
  const [runtime, setRuntime] = useState('')
  const add = () => {
    if (id.trim() === '' || runtime === '') return
    onAdd({ id: id.trim(), runtime: runtime as AgentRuntime })
  }
  return (
    <div className="mt-3 grid animate-rise-in grid-cols-[minmax(0,1fr)_148px_auto] items-center gap-2">
      <TextField
        mono
        autoFocus
        aria-label="Model id"
        placeholder="A model id your runtime accepts, e.g. claude-opus-4-8"
        value={id}
        onChange={(e) => setId(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
      />
      <Select value={runtime} onValueChange={setRuntime}>
        <SelectTrigger aria-label="Runtime" className={cx(SELECT_FIELD, 'w-full', runtime === '' && 'text-text-tertiary')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">Runs on…</SelectItem>
          {AGENT_RUNTIMES.map((r) => (
            <SelectItem key={r} value={r}>
              {RUNTIME_LABEL[r]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button onClick={add}>Add</Button>
    </div>
  )
}
