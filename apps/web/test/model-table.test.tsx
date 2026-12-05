// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModelTable, RuntimeTrouble, type TableModel, type TableRow } from '../src/components/settings/ModelTable'
import { OfferedRows, type OfferedModel } from '../src/components/settings/OfferedModels'

/**
 * The model table and the models agents choose from (a-models-page-you-can-scan),
 * as Settings → Models and This project render them. Tier 2: what an unset
 * cell follows, which levels the effort picker offers and what a change sends
 * are only visible once the pickers open and the inputs blur.
 */

const OPUS = ['low', 'medium', 'high', 'xhigh', 'max']
const MODELS: TableModel[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', runtime: 'claude-code', efforts: OPUS, fast: true },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', runtime: 'claude-code', efforts: ['low', 'medium', 'high', 'max'], fast: false, note: 'Most work' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', runtime: 'claude-code', efforts: [], fast: false },
  { id: 'gpt-5.6-sol', label: '5.6 Sol', runtime: 'codex', efforts: ['low', 'medium', 'high', 'xhigh'], fast: false, hint: 'New' },
]

const UNSET = { model: null, effort: null, fast: null }
const follows = { from: 'Default', model: 'claude-opus-5-5', effort: 'xhigh', fast: true }
const ROWS: TableRow[] = [
  { key: 'default', label: 'Default', description: 'Any work below you leave unset', own: { model: 'claude-opus-5-5', effort: 'xhigh', fast: true } },
  { key: 'chat', label: 'Running a feature', description: 'The agent you talk with', own: UNSET, follows },
  { key: 'worker', label: 'Building parts', description: 'Workers', own: { model: 'claude-sonnet-5-5', effort: null, fast: null }, follows },
  { key: 'prepare', label: 'Test drives', description: 'Gets the app ready', own: { model: 'claude-haiku-4-5', effort: null, fast: null }, follows },
]

function table(onChange = vi.fn(), rows = ROWS) {
  render(<ModelTable rows={rows} models={MODELS} onChange={onChange} />)
  return onChange
}

/** The options a picker offers once opened. */
function options(label: string): string[] {
  fireEvent.click(screen.getByLabelText(label))
  const shown = screen.getAllByRole('option').map((o) => o.textContent ?? '')
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  return shown
}

describe('ModelTable', () => {
  afterEach(cleanup)

  it('heads its columns Work, Model, Effort and Fast, the Default row first', () => {
    table()
    expect(screen.getByText('Work')).toBeTruthy()
    const rows = screen.getAllByText(/^(Default|Running a feature|Building parts|Test drives)$/).map((e) => e.textContent)
    expect(rows).toEqual(['Default', 'Running a feature', 'Building parts', 'Test drives'])
  })

  it('shows an unset cell as the value it follows, named by where it comes from', () => {
    table()
    expect(screen.getByLabelText('Model for Running a feature').textContent).toContain('Default · Opus 5.5')
    expect(screen.getByLabelText('Effort for Running a feature').textContent).toContain('Default · Extra high')
    // The fast switch shows what the row ends up with, followed or set.
    expect(screen.getByRole('switch', { name: 'Fast mode for Running a feature' }).getAttribute('aria-checked')).toBe('true')
  })

  it('offers exactly the levels the row’s model offers, and its own default where it lacks the followed one', () => {
    table()
    expect(options('Effort for Running a feature')).toEqual(['Default · Extra high', 'Low', 'Medium', 'High', 'Extra high', 'Max'])
    // Sonnet has no Extra high: the unset cell follows the model's own default level.
    expect(options('Effort for Building parts')).toEqual(['Default · Model’s', 'Low', 'Medium', 'High', 'Max'])
  })

  it('shows a dash for a model with no effort levels, and no fast switch where fast mode is unknown', () => {
    table()
    expect(screen.queryByLabelText('Effort for Test drives')).toBeNull()
    expect(screen.getByTitle('This model has no effort levels').textContent).toBe('—')
    expect(screen.queryByLabelText('Fast mode for Test drives')).toBeNull()
    expect(screen.queryByLabelText('Fast mode for Building parts')).toBeNull()
  })

  it('lists models readably by runtime, a noted one with its note, and follows when the followed value is picked', () => {
    const onChange = table()
    expect(options('Model for Building parts')).toEqual([
      'Default · Opus 5.5',
      'Opus 5.5',
      'Sonnet 5.5Most work',
      'Haiku 4.5',
      '5.6 SolNew',
    ])
    fireEvent.click(screen.getByLabelText('Model for Building parts'))
    fireEvent.click(screen.getByRole('option', { name: /Default · Opus 5.5/ }))
    expect(onChange).toHaveBeenCalledWith('worker', { model: null })
  })

  it('sends a set level, a fast toggle, and a reset for a row that sets something', () => {
    const onChange = table()
    fireEvent.click(screen.getByLabelText('Effort for Running a feature'))
    fireEvent.click(screen.getByRole('option', { name: 'Low' }))
    expect(onChange).toHaveBeenLastCalledWith('chat', { effort: 'low' })
    fireEvent.click(screen.getByLabelText('Fast mode for Running a feature'))
    expect(onChange).toHaveBeenLastCalledWith('chat', { fast: false })
    // Only a row that sets something can be reset; the Default row follows nothing.
    expect(screen.queryByLabelText('Reset Running a feature to Default')).toBeNull()
    expect(screen.queryByLabelText(/Reset Default/)).toBeNull()
    fireEvent.click(screen.getByLabelText('Reset Building parts to Default'))
    expect(onChange).toHaveBeenLastCalledWith('worker', 'reset')
  })

  it('says a runtime’s trouble under the rows that run on it', () => {
    render(
      <ModelTable
        rows={ROWS}
        models={MODELS}
        onChange={() => {}}
        notice={<RuntimeTrouble runtime="codex" rows={['Reviewing']} error="no Codex models cache, log in to Codex" />}
      />,
    )
    expect(screen.getByText(/Reviewing runs on Codex, which can’t list its models: no Codex models cache, log in to Codex\./)).toBeTruthy()
  })
})

describe('OfferedRows', () => {
  afterEach(cleanup)

  function offered(entries: OfferedModel[], project = false) {
    const h = {
      onNote: vi.fn<(id: string, note: string) => void>(),
      onRemove: vi.fn<(id: string) => void>(),
      onAdd: vi.fn<(entry: OfferedModel) => void>(),
      onReset: vi.fn<(id: string) => void>(),
    }
    render(
      <ModelTable rows={[]} models={MODELS} onChange={() => {}}>
        <OfferedRows offered={entries} models={MODELS} onNote={h.onNote} onRemove={h.onRemove} onAdd={h.onAdd} {...(project ? { onReset: h.onReset } : {})} />
      </ModelTable>,
    )
    return h
  }

  it('lists each offered model by name beside its note, and saves a reworded note on blur', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    expect(screen.getByText('Models agents choose from')).toBeTruthy()
    const note = screen.getByLabelText('When agents should use Sonnet 5.5') as HTMLInputElement
    expect(note.value).toBe('Most work')
    fireEvent.change(note, { target: { value: 'Anything but the parser' } })
    fireEvent.blur(note)
    expect(h.onNote).toHaveBeenCalledWith('claude-sonnet-5-5', 'Anything but the parser')
  })

  it('takes a model back when its note is emptied, or by its remove button', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    const note = screen.getByLabelText('When agents should use Sonnet 5.5')
    fireEvent.change(note, { target: { value: '' } })
    fireEvent.blur(note)
    expect(h.onRemove).toHaveBeenCalledWith('claude-sonnet-5-5')
    fireEvent.click(screen.getByLabelText('Stop offering Sonnet 5.5 to agents'))
    expect(h.onRemove).toHaveBeenCalledTimes(2)
  })

  it('offers another model on its own once both a model and a note are given, from those not yet offered', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    expect(screen.queryByLabelText('Offer to agents')).toBeNull()
    expect(options('Model to offer')).toEqual(['Offer another model', 'Opus 5.5', 'Haiku 4.5', '5.6 SolNew'])
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Haiku 4.5' }))
    const note = screen.getByLabelText('When agents should use it') as HTMLInputElement
    expect(h.onAdd).not.toHaveBeenCalled()
    expect(note.placeholder).toBe('Add a note to offer it')
    fireEvent.change(note, { target: { value: 'Mechanical work' } })
    fireEvent.blur(note)
    expect(h.onAdd).toHaveBeenCalledWith({ id: 'claude-haiku-4-5', note: 'Mechanical work' })
  })

  it('offers it when the model is picked after the note is written, and saves once on Enter', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    const note = screen.getByLabelText('When agents should use it')
    fireEvent.change(note, { target: { value: 'Hard work' } })
    fireEvent.blur(note)
    expect(h.onAdd).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5.5' }))
    expect(h.onAdd).toHaveBeenCalledWith({ id: 'claude-opus-5-5', note: 'Hard work' })
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Haiku 4.5' }))
    fireEvent.change(note, { target: { value: 'Mechanical work' } })
    fireEvent.keyDown(note, { key: 'Enter' })
    fireEvent.blur(note)
    expect(h.onAdd).toHaveBeenCalledTimes(2)
    expect(h.onAdd).toHaveBeenLastCalledWith({ id: 'claude-haiku-4-5', note: 'Mechanical work' })
  })

  it('lets the model change after the note is written, saving only the one finally picked', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5.5' }))
    const note = screen.getByLabelText('When agents should use it')
    fireEvent.change(note, { target: { value: 'Hard work' } })
    fireEvent.blur(note, { relatedTarget: screen.getByLabelText('Model to offer') })
    expect(h.onAdd).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Haiku 4.5' }))
    expect(h.onAdd).toHaveBeenCalledTimes(1)
    expect(h.onAdd).toHaveBeenCalledWith({ id: 'claude-haiku-4-5', note: 'Hard work' })
  })

  it('saves when focus leaves the row from the picker, not only from the note', () => {
    const h = offered([{ id: 'claude-sonnet-5-5', note: 'Most work' }])
    fireEvent.click(screen.getByLabelText('Model to offer'))
    fireEvent.click(screen.getByRole('option', { name: 'Opus 5.5' }))
    const note = screen.getByLabelText('When agents should use it')
    fireEvent.change(note, { target: { value: 'Hard work' } })
    const picker = screen.getByLabelText('Model to offer')
    fireEvent.blur(note, { relatedTarget: picker })
    expect(h.onAdd).not.toHaveBeenCalled()
    fireEvent.blur(picker, { relatedTarget: document.body })
    expect(h.onAdd).toHaveBeenCalledWith({ id: 'claude-opus-5-5', note: 'Hard work' })
  })

  it('in a project, shows the global note it follows, a hidden model, and resets either', () => {
    const h = offered(
      [
        { id: 'claude-sonnet-5-5', note: '', inherited: 'Most work', hidden: false },
        { id: 'claude-haiku-4-5', note: '', inherited: 'Mechanical work', hidden: true },
        { id: 'claude-opus-5-5', note: 'Only here', inherited: 'Hard work', hidden: false },
      ],
      true,
    )
    expect((screen.getByLabelText('When agents should use Sonnet 5.5') as HTMLInputElement).placeholder).toBe('Global · Most work')
    expect((screen.getByLabelText('When agents should use Haiku 4.5') as HTMLInputElement).placeholder).toBe('Not offered in this project')
    fireEvent.click(screen.getByLabelText('Don’t offer Sonnet 5.5 in this project'))
    expect(h.onRemove).toHaveBeenCalledWith('claude-sonnet-5-5')
    fireEvent.click(screen.getByLabelText('Offer Haiku 4.5 here again'))
    expect(h.onReset).toHaveBeenCalledWith('claude-haiku-4-5')
    fireEvent.click(screen.getByLabelText('Reset Opus 5.5 to global'))
    expect(h.onReset).toHaveBeenCalledWith('claude-opus-5-5')
    // Emptying a project's own note goes back to following the global one.
    const own = screen.getByLabelText('When agents should use Opus 5.5')
    fireEvent.change(own, { target: { value: '' } })
    fireEvent.blur(own)
    expect(h.onReset).toHaveBeenCalledTimes(3)
    expect(screen.queryByLabelText(/Stop offering/)).toBeNull()
  })
})
