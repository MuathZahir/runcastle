// @vitest-environment happy-dom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PanelView } from '../src/lib/feature-ui/panel'
import type { FeatureView } from '../src/lib/routes'
import { FeaturePanel, PanelSplit, PanelToggle, usePanel } from '../src/components/workspace/FeaturePanel'

/**
 * The panel's behaviour a static string cannot show (design-mode decision 5):
 * the divider's drag and double-click, its tabs, and the size surviving a
 * reload and a storage that throws.
 */
const VIEWS = ['work', 'details'] as const

function Page({ start = 'work' as FeatureView, views = VIEWS as readonly PanelView[] }) {
  const [view, setView] = useState<FeatureView>(start)
  const panel = usePanel(view === 'chat' ? null : view, setView)
  const shown = panel.state.view
  return (
    <PanelSplit
      chat={
        <div>
          the chat
          <PanelToggle open={!!shown} views={VIEWS} onToggle={() => panel.dispatch({ type: 'toggle', views: VIEWS })} />
          {/* The address bar, history: the shell changing the view without the panel. */}
          <button type="button" onClick={() => setView('details')}>Go to details</button>
          <button type="button" onClick={() => setView('work')}>Go to work</button>
        </div>
      }
      panel={
        shown && (
          <FeaturePanel
            view={shown}
            views={views}
            label={(v) => v}
            onSwitch={(v) => panel.dispatch({ type: 'switch', view: v })}
          >
            the body
            {panel.state.doc ? (
              <p>reading {panel.state.doc}</p>
            ) : (
              <button type="button" onClick={() => panel.dispatch({ type: 'openDoc', doc: 'spec.md' })}>
                Read the spec
              </button>
            )}
          </FeaturePanel>
        )
      }
      share={panel.state.share}
      onResize={(share) => panel.dispatch({ type: 'setWidth', share })}
      onToggleFull={() => panel.dispatch({ type: 'toggleFull' })}
    />
  )
}

const panelWidth = () => (document.querySelector('[data-panel]') as HTMLElement | null)?.style.width
const divider = () => screen.getByRole('separator', { name: 'Resize the panel' })

/** Drag the divider from x=500 to `to` over a 1000px row. */
function drag(to: number) {
  fireEvent.mouseDown(divider(), { clientX: 500 })
  fireEvent.mouseMove(document, { clientX: to })
  fireEvent.mouseUp(document)
}

describe('the feature panel', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1000 } as DOMRect)
  })
  afterEach(() => {
    cleanup()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('opens at an even split beside the chat', () => {
    render(<Page />)
    expect(screen.getByText('the chat')).toBeTruthy()
    expect(panelWidth()).toBe('50%')
  })

  it('drags either side down to nothing, and no further', () => {
    render(<Page />)
    drag(800)
    expect(panelWidth()).toBe('20%')
    drag(1700)
    expect(panelWidth()).toBe('0%')
    drag(-900)
    expect(panelWidth()).toBe('100%')
  })

  it('toggles an even split and the panel full on double-click', () => {
    render(<Page />)
    drag(800)
    fireEvent.doubleClick(divider())
    expect(panelWidth()).toBe('100%')
    fireEvent.doubleClick(divider())
    expect(panelWidth()).toBe('50%')
  })

  it('is closed and reopened by the page header alone, at the size it had', () => {
    render(<Page />)
    drag(700)
    const panel = within(screen.getByRole('region', { name: 'work' }))
    expect(panel.queryByRole('button', { name: /fold|close/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hide the panel' }))
    expect(screen.queryByRole('separator')).toBeNull()
    expect(screen.queryByText('the body')).toBeNull()
    expect(screen.getByText('the chat')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show the panel' }))
    expect(panelWidth()).toBe('30%')
  })

  it('switches views by tabs, each named by its word', () => {
    render(<Page />)
    const tabs = within(screen.getByRole('tablist', { name: 'Panel views' })).getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['work', 'details'])
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: 'details' }))
    expect(screen.getByRole('tab', { name: 'details' }).getAttribute('aria-selected')).toBe('true')
  })

  it('has its name in place of a lone tab', () => {
    render(<Page views={['work']} />)
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByRole('heading', { name: 'work' })).toBeTruthy()
  })

  it('reads a doc in the view it was opened in, and leaves it behind when the shell shows another', () => {
    render(<Page />)
    fireEvent.click(screen.getByRole('button', { name: 'Read the spec' }))
    expect(screen.getByText('reading spec.md')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Go to work' }))
    expect(screen.queryByText('reading spec.md')).toBeNull()
  })

  it('remembers the size across a reload', () => {
    const first = render(<Page />)
    drag(800)
    first.unmount()
    render(<Page />)
    expect(panelWidth()).toBe('20%')
  })

  it('still opens and drags when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    render(<Page />)
    expect(panelWidth()).toBe('50%')
    drag(600)
    expect(panelWidth()).toBe('40%')
  })
})
