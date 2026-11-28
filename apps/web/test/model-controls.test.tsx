// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Effort, ModelChoice } from '../src/lib/chat-thread'
import { ModelControls } from '../src/components/chat/thread/ComposerParts'

/**
 * The composer's model controls (chat-as-web-components decision 13): one
 * searchable list grouped by family, newest first, older versions folded;
 * effort and fast mode as their own controls, each offered only where the
 * model has it.
 */

const ALL: Effort[] = ['low', 'medium', 'high', 'max']
const CLAUDE: ModelChoice[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', note: 'Most capable for complex work', efforts: ALL, fast: true },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', note: 'Best for everyday tasks', efforts: ['low', 'medium', 'high'] },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', efforts: [] },
  { id: 'claude-opus-4-8', label: 'Opus 4.8', note: 'opus 4.8 — UI work' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
  { id: 'claude-opus-5', label: 'Opus 5' },
]

function controls(over: Partial<Parameters<typeof ModelControls>[0]> = {}) {
  const props = {
    runtime: 'claude-code' as const,
    models: CLAUDE,
    model: 'claude-opus-5-5',
    onModel: vi.fn(),
    effort: 'high' as Effort | undefined,
    onEffort: vi.fn(),
    fast: false,
    onFast: vi.fn(),
    ...over,
  }
  render(<ModelControls {...props} />)
  return props
}

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /^Model/ }))
const shown = () => screen.getAllByRole('option').map((o) => o.textContent)

afterEach(cleanup)

describe('the model picker', () => {
  it('names the model and its effort on its chip', () => {
    controls()
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toBe('Opus 5.5High')
  })

  it('groups the latest of each family, most capable family first, and folds the older versions', () => {
    controls()
    openPicker()
    const groups = screen.getAllByRole('group').map((g) => within(g).getAllByRole('option').map((o) => o.textContent))
    expect(groups).toEqual([['Fable 5.1'], ['Opus 5.5Most capable for complex work'], ['Sonnet 5.5Best for everyday tasks'], ['Haiku 4.5']])
    expect(shown()).not.toContain('Opus 4.8opus 4.8 — UI work')

    fireEvent.click(screen.getByRole('option', { name: /Older models/ }))
    const older = screen.getByRole('group', { name: 'Older models' })
    expect(within(older).getAllByRole('option').map((o) => o.textContent)).toEqual(['Opus 5', 'Opus 4.8opus 4.8 — UI work', 'Sonnet 4.6'])
    // Unfolding is not a pick: the list stays open.
    expect(screen.getByRole('listbox', { name: 'Models' })).toBeTruthy()
  })

  it('checks the current model, and opens with an older one in view when the thread is on it', () => {
    controls({ model: 'claude-opus-4-8' })
    openPicker()
    expect(screen.getByRole('option', { name: /Opus 4.8/ }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('option', { name: /Opus 5.5/ }).getAttribute('aria-current')).toBeNull()
  })

  it('filters as the search is typed, older versions included', () => {
    controls()
    openPicker()
    fireEvent.change(screen.getByLabelText('Search models'), { target: { value: 'opus' } })
    expect(shown()).toEqual(['Opus 5.5Most capable for complex work', 'Opus 5', 'Opus 4.8opus 4.8 — UI work'])
    fireEvent.change(screen.getByLabelText('Search models'), { target: { value: 'gemini' } })
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('No model matches.')).toBeTruthy()
  })

  it('picks with the arrows and Enter, and closes', () => {
    const { onModel } = controls()
    openPicker()
    const search = screen.getByLabelText('Search models')
    fireEvent.change(search, { target: { value: 'sonnet' } })
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onModel).toHaveBeenCalledWith('claude-sonnet-4-6')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('groups Codex models by GPT generation, the newest version’s variants in view', () => {
    controls({
      runtime: 'codex',
      model: 'gpt-5.5',
      models: [
        { id: 'gpt-5.4', label: '5.4' },
        { id: 'gpt-5.5', label: '5.5' },
        { id: 'gpt-5.5-mini', label: '5.5 Mini' },
        { id: 'gpt-5.3-codex', label: '5.3 Codex' },
      ],
    })
    openPicker()
    const group = screen.getByRole('group', { name: 'GPT-5' })
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['5.5', '5.5 Mini'])
    fireEvent.click(screen.getByRole('option', { name: /Older models/ }))
    expect(within(screen.getByRole('group', { name: 'Older models' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['5.4', '5.3 Codex'])
  })

  it('keeps the search focused when the older models unfold', () => {
    controls()
    openPicker()
    const search = screen.getByLabelText('Search models')
    search.focus()
    fireEvent.mouseDown(screen.getByRole('option', { name: /Older models/ }))
    expect(document.activeElement).toBe(search)
  })
})

describe('effort and fast mode', () => {
  const segments = () => within(screen.getByRole('radiogroup', { name: 'Effort' })).getAllByRole('radio').map((r) => r.textContent)

  it('offers only the levels the model takes, in the panel under the list', () => {
    const { onEffort } = controls({ model: 'claude-sonnet-5-5' })
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toContain('High')
    openPicker()
    expect(segments()).toEqual(['Low', 'Med', 'High'])
    fireEvent.click(screen.getByRole('radio', { name: 'Low' }))
    expect(onEffort).toHaveBeenCalledWith('low')
    // Choosing a level applies at once and leaves the panel open.
    expect(screen.getByRole('radiogroup', { name: 'Effort' })).toBeTruthy()
  })

  it('shows the level the model starts on when it does not take the one held', () => {
    controls({ models: [{ ...CLAUDE[1], defaultEffort: 'high' }], model: 'claude-sonnet-5-5', effort: 'max' })
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toContain('High')
    openPicker()
    expect(screen.getByRole('radio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
  })

  it('shows Default, never a guessed level, while the level the model starts on is not known', () => {
    const { onEffort } = controls({ model: 'claude-sonnet-5-5', effort: undefined })
    const trigger = screen.getByRole('button', { name: /^Model/ })
    expect(trigger.textContent).toContain('Default')
    expect(trigger.textContent).not.toContain('Med')
    openPicker()
    expect(segments()).toEqual(['Default', 'Low', 'Med', 'High'])
    expect(screen.getByRole('radio', { name: 'Default' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: 'Med' }))
    expect(onEffort).toHaveBeenCalledWith('medium')
    cleanup()
    // A held level the model does not take is no clue either.
    controls({ model: 'claude-sonnet-5-5', effort: 'max' })
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toContain('Default')
  })

  it('offers no Default once the level the model starts on is known', () => {
    controls({ models: [{ ...CLAUDE[1], defaultEffort: 'high' }], model: 'claude-sonnet-5-5', effort: undefined })
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toContain('High')
    openPicker()
    expect(segments()).toEqual(['Low', 'Med', 'High'])
  })

  it('has no effort control for a model that takes none, or whose levels are not known yet', () => {
    controls({ model: 'claude-haiku-4-5' })
    openPicker()
    expect(screen.queryByRole('radiogroup', { name: 'Effort' })).toBeNull()
    cleanup()
    controls({ model: 'claude-fable-5-1' })
    openPicker()
    expect(screen.queryByRole('radiogroup', { name: 'Effort' })).toBeNull()
  })

  it('offers a fast mode switch only where the model has it', () => {
    const { onFast } = controls()
    openPicker()
    const toggle = screen.getByRole('switch', { name: 'Fast mode' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(onFast).toHaveBeenCalledWith(true)
    cleanup()
    controls({ model: 'claude-sonnet-5-5' })
    openPicker()
    expect(screen.queryByRole('switch', { name: 'Fast mode' })).toBeNull()
  })

  it('names the effort and fast mode on the trigger, and shows only its icon when compact', () => {
    controls({ fast: true })
    const trigger = screen.getByRole('button', { name: /^Model/ })
    expect(trigger.getAttribute('aria-label')).toBe('Model, Opus 5.5, High effort, fast mode')
    expect(trigger.textContent).toBe('Opus 5.5High')
    cleanup()
    controls({ fast: true, compact: true })
    const small = screen.getByRole('button', { name: /^Model/ })
    expect(small.getAttribute('aria-label')).toBe('Model, Opus 5.5, High effort, fast mode')
    expect(small.textContent).toBe('')
  })

  it('picks an effort through the radio group like any other', () => {
    const { onEffort } = controls()
    openPicker()
    fireEvent.click(screen.getByRole('radio', { name: 'Max' }))
    expect(onEffort).toHaveBeenCalledWith('max')
  })
})
