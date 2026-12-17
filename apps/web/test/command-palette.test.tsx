// @vitest-environment happy-dom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from '../src/components/CommandPalette'
import { FeatureCommandsValue } from '../src/lib/feature-commands'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { ProjectNavApi } from '../src/lib/use-project-nav'
import { listItem } from './fixtures'
import { Dialog } from '../src/ui'

const nav: ProjectNavApi = {
  projects: [],
  loading: false,
  doctorError: null,
  recheckDoctor: vi.fn(),
  view: 'project',
  currentProjectId: 'project-1',
  currentProject: undefined,
  goHome: vi.fn(),
  enterProject: vi.fn(),
  showOpen: vi.fn(),
  cancelOpen: vi.fn(),
}

const epicThread = (over: Partial<ThreadEntry>): ThreadEntry => ({
  id: 'th',
  title: 'Epic',
  role: 'project',
  state: 'idle',
  createdAt: 0,
  updatedAt: 0,
  runtime: 'claude-code',
  need: null,
  epicNamed: true,
  ...over,
})

describe('CommandPalette', () => {
  afterEach(cleanup)

  it('closes above Settings without passing Escape through to the dialog', () => {
    function Harness() {
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [paletteOpen, setPaletteOpen] = useState(false)
      return (
        <>
          <button onClick={() => setSettingsOpen(true)}>Settings</button>
          <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} label="Settings">
            <button onClick={() => setPaletteOpen(true)}>Open palette</button>
          </Dialog>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            features={[]}
            threads={[]}
            onOpenEpic={vi.fn()}
            selectedFeatureId={null}
            onSelect={vi.fn()}
            onOpenSettings={vi.fn()}
            onOpenProjectChat={vi.fn()}
            onOpenNote={vi.fn()}
            nav={nav}
          />
        </>
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open palette' }))
    const escapedToWindow = vi.fn()
    window.addEventListener('keydown', escapedToWindow)

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })

    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
    expect(escapedToWindow).not.toHaveBeenCalled()
    window.removeEventListener('keydown', escapedToWindow)
  })

  /**
   * The three labeled groups are drawn separately but index into one flat row
   * list, so ↑ from the first row has to land on the last ACTION — the group
   * boundaries are arithmetic over that list, not three keyboardable lists.
   */
  it('wraps from the first row up to the last action and activates it', () => {
    const showOpen = vi.fn()
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        features={[]}
        threads={[]}
        onOpenEpic={vi.fn()}
        selectedFeatureId={null}
        onSelect={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenProjectChat={vi.fn()}
        onOpenNote={vi.fn()}
        nav={{ ...nav, showOpen }}
      />,
    )

    const input = screen.getByRole('textbox')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(showOpen).toHaveBeenCalledOnce()
  })

  /**
   * The capture popover's third door (project-notes decisions #3). The hotkey
   * is the ten-second path, but someone who has not learned it has to be able
   * to find capture by typing what it is.
   */
  it('finds and opens note capture by the words someone would type for it', () => {
    const onOpenNote = vi.fn()
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        features={[]}
        threads={[]}
        onOpenEpic={vi.fn()}
        selectedFeatureId={null}
        onSelect={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenProjectChat={vi.fn()}
        onOpenNote={onOpenNote}
        nav={nav}
      />,
    )

    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'jot' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onOpenNote).toHaveBeenCalledOnce()
  })

  /** ready-to-publish decisions 9, 16: the Glossary and the phone setup, found by old words too. */
  describe('the Glossary and phone entries', () => {
    const palette = (extra: { onOpenGlossary?: () => void; onOpenPhoneSetup?: () => void }) =>
      render(
        <CommandPalette
          open
          onClose={vi.fn()}
          features={[]}
          threads={[]}
          onOpenEpic={vi.fn()}
          selectedFeatureId={null}
          onSelect={vi.fn()}
          onOpenSettings={vi.fn()}
          onOpenProjectChat={vi.fn()}
          onOpenNote={vi.fn()}
          nav={nav}
          {...extra}
        />,
      )
    const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })

    it('finds the Glossary by a word it replaced, and opens it', () => {
      const onOpenGlossary = vi.fn()
      palette({ onOpenGlossary, onOpenPhoneSetup: vi.fn() })
      type('burn')
      fireEvent.click(screen.getByRole('option', { name: 'Glossary' }))
      expect(onOpenGlossary).toHaveBeenCalledOnce()
    })

    it('finds the phone setup by tailscale, and opens it', () => {
      const onOpenPhoneSetup = vi.fn()
      palette({ onOpenGlossary: vi.fn(), onOpenPhoneSetup })
      type('tailscale')
      fireEvent.click(screen.getByRole('option', { name: 'Use runcastle on your phone' }))
      expect(onOpenPhoneSetup).toHaveBeenCalledOnce()
    })

    it('leaves the phone entry out when there is nowhere to open it', () => {
      palette({ onOpenGlossary: vi.fn() })
      type('phone')
      expect(screen.queryByRole('option', { name: 'Use runcastle on your phone' })).toBeNull()
    })
  })

  /** you-always-know-what-s-waiting decision 8: the open feature's header actions come first. */
  it('lists the open feature’s actions first, and a disabled one says why and does nothing', () => {
    const openPlan = vi.fn()
    const drive = vi.fn()
    const onClose = vi.fn()
    render(
      <FeatureCommandsValue
        value={{
          title: 'Checkout redesign',
          commands: [
            { key: 'openPlan', label: 'Open plan', run: openPlan },
            { key: 'newThread', label: 'New chat', kbd: 'Ctrl+Shift+O', run: vi.fn() },
            { key: 'testDriveStart', label: 'Start test drive', disabled: 'Nothing declared ready yet', run: drive },
          ],
        }}
      >
        <CommandPalette
          open
          onClose={onClose}
          features={[listItem()]}
          threads={[]}
          onOpenEpic={vi.fn()}
          selectedFeatureId={null}
          onSelect={vi.fn()}
          onOpenSettings={vi.fn()}
          onOpenProjectChat={vi.fn()}
          onOpenNote={vi.fn()}
          nav={nav}
        />
      </FeatureCommandsValue>,
    )

    const rows = screen.getAllByRole('option').map((o) => o.textContent)
    expect(rows.slice(0, 4)).toEqual(['Open plan', 'New chatCtrl+Shift+O', 'Start test driveNothing declared ready yet', expect.stringContaining('Demo')])
    expect(screen.getByText('Checkout redesign')).toBeTruthy()

    fireEvent.click(screen.getByRole('option', { name: /Start test drive/ }))
    expect(drive).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(openPlan).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  /** search-finds-epics-and-works-on-the-phone decisions 2–6. */
  it('lists epics above features with their state, shows a feature’s epic, and Enter opens the epic’s chat', () => {
    const onOpenEpic = vi.fn()
    render(
      <CommandPalette
        open
        onClose={vi.fn()}
        features={[{ ...listItem({ id: 'f1', slug: 'receipts' }), title: 'Receipts', chatId: 'th_bill' }]}
        threads={[epicThread({ id: 'th_bill', title: 'Billing', closedAt: Date.now() - 3 * 86_400_000 })]}
        onOpenEpic={onOpenEpic}
        selectedFeatureId={null}
        onSelect={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenProjectChat={vi.fn()}
        onOpenNote={vi.fn()}
        nav={nav}
      />,
    )
    const input = screen.getByRole('textbox')
    expect(screen.queryByRole('option', { name: /Completed/ })).toBeNull()
    fireEvent.change(input, { target: { value: 'billing' } })

    const rows = screen.getAllByRole('option').map((o) => o.textContent)
    expect(rows[0]).toBe('BillingCompleted 3d ago')
    expect(rows[1]).toMatch(/^ReceiptsBilling/)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onOpenEpic).toHaveBeenCalledExactlyOnceWith('th_bill')
  })
})
