// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryWrapper } from './query-wrapper'
import type { ProjectFinding, SettingField, SettingsView } from '../src/lib/api'
import { pickOption } from './floating'
import { modelServer, resetModelServer } from './model-table-server'

/**
 * "This project" (flow-redesign-settings, ticket 8). Tier 2: the whole point of
 * the page is what an interaction does — the chip that flips when a value is
 * set, the link that hands the field back to the global, the popover the
 * provenance chip opens and the Escape that must close only that popover. None
 * of it is visible in a rendered string.
 *
 * The two data boundaries are `settings.get` / `settings.update` (with a
 * `projectId`) and `project.prep`, so the tRPC client is stood up here rather
 * than a QueryClient and a server: what matters is the mutations the page
 * issues and the queries it invalidates afterwards.
 */
const DAY = 24 * 60 * 60 * 1000
const now = Date.now()

const server = vi.hoisted(() => ({
  globals: { fields: [] } as { fields: unknown[] },
  scoped: { fields: [] } as { fields: unknown[] },
  findings: [] as unknown[],
  updates: [] as Record<string, unknown>[],
  invalidated: [] as string[],
}))

vi.mock('../src/trpc', async () => {
  const { modelTableProcedures, modelTableUtils } = await import('./model-table-server')
  return {
  // Cast because tRPC's generated proxy type cannot be partially implemented;
  // everything below is exactly what the dialog calls.
  trpc: {
    useUtils: () => ({
      settings: { get: { invalidate: () => server.invalidated.push('settings.get') }, ...modelTableUtils },
      project: { prep: { invalidate: () => server.invalidated.push('project.prep') } },
      thread: { models: { invalidate: () => undefined } },
    }),
    settings: {
      ...modelTableProcedures,
      get: {
        useQuery: (input?: { projectId?: string }) => ({
          data: input?.projectId ? server.scoped : server.globals,
          isLoading: false,
          error: null,
        }),
      },
      update: {
        useMutation: (opts?: { onSuccess?: () => void }) => ({
          isPending: false,
          mutate: (input: Record<string, unknown>) => {
            server.updates.push(input)
            opts?.onSuccess?.()
          },
        }),
      },
    },
    project: {
      prep: { useQuery: () => ({ data: { findings: server.findings }, isLoading: false }) },
      showLetters: { useMutation: () => ({ isPending: false, mutate: (input: Record<string, unknown>) => server.updates.push(input) }) },
    },
  } as unknown as typeof import('../src/trpc').trpc,
  }
})

const { SettingsDialog } = await import('../src/components/settings/SettingsDialog')

const field = (over: Partial<SettingField>): SettingField =>
  ({
    value: '',
    source: 'default',
    editable: true,
    restartRequired: false,
    scope: 'project',
    ...over,
  }) as SettingField

const view = (fields: SettingField[]): SettingsView => ({ fields }) as SettingsView

/** What this project's owner says a driver may do inside the running app. */
const DRIVE_INSTRUCTIONS =
  'Drive the sample project at ./examples/demo — change anything in it.\n' +
  'To reach a deep phase, tell the session agent this is a test and to advance.'

/** The fields a project may set, as the scoped view reports them; its model is its model table. */
const projectFields: SettingField[] = [
  // Twin, set here — and prepared, long enough ago to be stale.
  field({ key: 'setupCommand', value: 'bun install', source: 'project' }),
  field({ key: 'verifyCommands', value: 'bun run test', source: 'file' }),
  field({ key: 'knownFailures', value: '', source: 'default' }),
  // Project-only: no twin to inherit from, so no chip.
  field({ key: 'devCommand', value: 'bun dev', source: 'project' }),
  field({ key: 'driveSetupCommand', value: 'bun .runcastle/drive-setup.ts', source: 'project' }),
  field({ key: 'driveStopCommand', value: 'bun .runcastle/drive-stop.ts', source: 'project' }),
  field({ key: 'scenarioRunner', value: 'bun {file}', source: 'project' }),
  field({ key: 'dbResetCommand', value: 'del runcastle.db', source: 'project' }),
  field({ key: 'driveInstructions', value: DRIVE_INSTRUCTIONS, source: 'project' }),
  field({ key: 'sessionBranch', value: '', source: 'default' }),
]

const SETUP_EVIDENCE = 'Root package.json is still a bun workspace, so one root install covers all.'

const findings: ProjectFinding[] = [
  {
    key: 'setupCommand',
    source: 'prep',
    evidence: SETUP_EVIDENCE,
    establishedAt: now - 11 * DAY,
    staleCommits: 213,
  },
  {
    key: 'devCommand',
    source: 'session',
    evidence: 'Pane spawned: devConfigured true, devPaneLive true.',
    establishedAt: now - 11 * DAY,
    verifiedAt: now - 10 * DAY,
  },
  // No evidence: the chip stays a chip, with nothing to open.
  { key: 'dbResetCommand', source: 'human', establishedAt: now - 17 * DAY },
] as ProjectFinding[]

function open(onClose: () => void = () => undefined) {
  return render(
    <SettingsDialog
      projectId="proj_1"
      projectName="runcastle"
      location={{ page: 'project' }}
      onClose={onClose}
    />,
    { wrapper: QueryWrapper },
  )
}

/** The provenance chip of one row, by the text it carries. */
const chip = (text: string) => screen.getByText(text)

describe('Settings — This project', () => {
  beforeEach(() => {
    server.globals = view([field({ key: 'serverPort', value: 4512, scope: 'global' })])
    server.scoped = view(projectFields)
    server.findings = findings
    server.updates = []
    server.invalidated = []
    resetModelServer()
  })
  afterEach(cleanup)

  it('shows the model table, then the ten fields in two groups, with example placeholders and no retired text', () => {
    open()

    for (const title of ['Model', 'Commands', 'Epics']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    }
    expect(screen.queryByText(/sandbox/i)).toBeNull()
    expect(screen.getByLabelText('Model for Running a feature').textContent).toContain('Global · Opus 5.5')
    const labels = [
      'Setup',
      'Verify',
      'Known failing tests',
      'Dev server',
      'Before a test drive',
      'After a test drive',
      'Scenario runner',
      'Reset dev database',
      'How to drive this app',
      'Branch for new work',
    ]
    for (const label of labels) expect(screen.getByLabelText(label)).toBeTruthy()

    expect(screen.getByLabelText('Branch for new work').getAttribute('placeholder')).toBe(
      'e.g. main',
    )
    expect(screen.getByLabelText('Known failing tests').getAttribute('placeholder')).toContain(
      'e.g. 2 failing',
    )

    // The three redundant signals the redesign replaced with one chip, and the
    // evidence that used to be a wall of prose under the control.
    for (const gone of [/OVERRIDDEN/i, /Clear override/i, /Inherited from global/i]) {
      expect(screen.queryByText(gone)).toBeNull()
    }
    expect(screen.queryByText(SETUP_EVIDENCE)).toBeNull()
  })

  it('shows an unset twin as ghost text under a Global chip', () => {
    open()

    // A text control ghosts through its placeholder…
    expect(screen.getByLabelText('Verify').getAttribute('placeholder')).toBe('bun run test')
    expect(screen.getAllByText('Global').length).toBe(2)
    // Project-only fields have no twin, so nothing to say about where the
    // value came from.
    const devRow = screen.getByLabelText('Dev server').closest('div.border-b')
    expect(devRow?.textContent).not.toContain('Global')
  })

  it('flips the chip to This project when the field is set, and hands it back', () => {
    open()

    const setupRow = screen.getByLabelText('Setup').closest('div.border-b')
    expect(setupRow?.textContent).toContain('This project')

    fireEvent.click(screen.getAllByRole('button', { name: 'Use global' })[0]!)

    expect(server.updates).toEqual([
      { projectId: 'proj_1', key: 'setupCommand', value: null },
    ])
    // The chip is only offered where there is a global to fall back to.
    expect(screen.getAllByRole('button', { name: 'Use global' }).length).toBe(1)
  })

  it('writes a picked model to this project’s own row, which then beats the global one', () => {
    open()

    pickOption(screen.getByLabelText('Model for Reviewing'), 'Haiku 4.5')

    expect(modelServer.writes).toEqual([
      { proc: 'setModelRow', input: { projectId: 'proj_1', row: 'review', change: { model: 'claude-haiku-4-5' } } },
    ])
  })

  it('changes the models agents choose from for this project only', () => {
    open()

    const sonnet = screen.getByLabelText('When agents should use Sonnet 5.5') as HTMLInputElement
    expect(sonnet.placeholder).toBe('Global · Most work')
    fireEvent.change(sonnet, { target: { value: 'Anything but the parser' } })
    fireEvent.blur(sonnet)
    fireEvent.click(screen.getByLabelText('Don’t offer Sonnet 5.5 in this project'))

    expect(modelServer.writes).toEqual([
      { proc: 'setModelNote', input: { projectId: 'proj_1', id: 'claude-sonnet-5-5', note: 'Anything but the parser' } },
      { proc: 'setModelNote', input: { projectId: 'proj_1', id: 'claude-sonnet-5-5', note: null, hidden: true } },
    ])
  })

  it('refetches the findings as well as the settings after a write', () => {
    open()

    const branch = screen.getByLabelText('Branch for new work')
    fireEvent.change(branch, { target: { value: 'trunk' } })
    fireEvent.blur(branch)

    // A human edit re-sources the finding and clears its dry-run stamp, so the
    // chip under the field has to be refetched with the value.
    expect(server.invalidated).toEqual(['settings.get', 'project.prep'])
  })

  /**
   * The field an operator amends right after watching a drive go wrong: prose,
   * so a multiline control; and clearing it is a real unset, which is also how
   * the field is handed back to preparation to re-derive.
   */
  it('round-trips the drive instructions, and clears them to an unset', () => {
    open()

    const box = screen.getByLabelText('How to drive this app')
    expect(box.tagName).toBe('TEXTAREA')
    expect((box as HTMLTextAreaElement).value).toBe(DRIVE_INSTRUCTIONS)
    // The scope contract sits beside the field being authored, not behind the ⓘ
    // with the rest of the explanation.
    expect(screen.getByText(/Applies inside the app under test only/)).toBeTruthy()

    const amended = `${DRIVE_INSTRUCTIONS}\nThe seeded login is demo@example.com.`
    fireEvent.change(box, { target: { value: amended } })
    fireEvent.blur(box)

    expect(server.updates).toEqual([
      { projectId: 'proj_1', key: 'driveInstructions', value: amended },
    ])

    fireEvent.change(box, { target: { value: '' } })
    fireEvent.blur(box)

    expect(server.updates.at(-1)).toEqual({
      projectId: 'proj_1',
      key: 'driveInstructions',
      value: null,
    })
  })

  it('states who established each prepared value, in one chip', () => {
    open()

    expect(chip('Prepared · 11d ago · base +213')).toBeTruthy()
    expect(chip('Set in a chat · 11d ago · verified by a dry run 10d ago')).toBeTruthy()
    expect(chip('You · 17d ago')).toBeTruthy()
  })

  it('flags a value the repo has moved a long way past', () => {
    open()

    const stale = screen.getByText('Stale')
    expect(stale.getAttribute('title')).toContain('ask an epic')
    // The setup finding is the stale one; the fresher two carry no flag.
    expect(screen.getAllByText('Stale').length).toBe(1)
  })

  it('keeps the evidence behind the chip, and closes it on Escape without closing the dialog', () => {
    const onClose = vi.fn()
    open(onClose)

    fireEvent.click(chip('Prepared · 11d ago · base +213'))

    expect(screen.getByText(/Evidence · measured by an older automatic run/)).toBeTruthy()
    expect(screen.getByText(SETUP_EVIDENCE)).toBeTruthy()

    fireEvent.keyDown(chip('Prepared · 11d ago · base +213'), { key: 'Escape' })

    expect(screen.queryByText(SETUP_EVIDENCE)).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('opens a select over the dialog, and closes only the select on Escape', () => {
    const onClose = vi.fn()
    open(onClose)

    const model = screen.getByLabelText('Model for Reviewing')
    fireEvent.click(model)
    // One band above the dialog's own backdrop, or it would open behind it.
    expect(screen.getByRole('listbox').className).toContain('z-[300]')

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('closes the evidence on a click outside it', () => {
    open()

    fireEvent.click(chip('Set in a chat · 11d ago · verified by a dry run 10d ago'))
    expect(screen.getByText(/Evidence · established in a chat/)).toBeTruthy()

    fireEvent.mouseDown(document.body)

    expect(screen.queryByText(/Evidence ·/)).toBeNull()
  })

  it('leaves a finding with nothing behind it as a plain chip', () => {
    open()

    expect(screen.queryByRole('button', { name: /You · 17d ago/ })).toBeNull()
    expect(chip('You · 17d ago')).toBeTruthy()
  })

  it('filters this page and highlights the field a deep link named', () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const { unmount } = render(
      <SettingsDialog
        projectId="proj_1"
        projectName="runcastle"
        location={{ page: 'project', field: 'dbResetCommand' }}
        onClose={() => undefined}
      />,
      { wrapper: QueryWrapper },
    )

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect(
      screen.getByLabelText('Reset dev database').closest('div.border-b')?.className,
    ).toContain('outline-accent')
    unmount()

    open()
    fireEvent.change(screen.getByLabelText('Filter settings'), { target: { value: 'verify' } })

    expect(screen.getByLabelText('Verify')).toBeTruthy()
    expect(screen.queryByLabelText('Setup')).toBeNull()
    expect(screen.queryByText('Epics')).toBeNull()
  })
})

// `one-orchestrator-no-mode`: the project session is always the orchestrator.
describe('Settings — no Orchestrator switch', () => {
  beforeEach(() => {
    server.globals = view([])
    server.findings = []
    server.updates = []
    server.invalidated = []
    resetModelServer()
  })
  afterEach(cleanup)

  it('offers no Orchestrator field on the project page', () => {
    server.scoped = view(projectFields)
    open()

    expect(screen.queryByRole('switch', { name: 'Orchestrator' })).toBeNull()
    expect(screen.queryByLabelText('Orchestrator')).toBeNull()
  })
})

// `the-feature-lead-runs-rounds` decision 23: the agent judges when to ask.
describe('Settings — no default autonomy', () => {
  beforeEach(() => {
    server.globals = view([])
    server.findings = []
    server.updates = []
    server.invalidated = []
    resetModelServer()
  })
  afterEach(cleanup)

  it('offers no autonomy setting on the project page', () => {
    server.scoped = view(projectFields)
    open()

    expect(screen.queryByLabelText('Default autonomy')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Run until ready|Ask before each round/)
  })
})

// projects-show-their-own-logo decision 7: the one place a person changes the icon.
describe('Settings — the project’s icon', () => {
  const project = { id: 'proj_1', name: 'my-notes', repoPath: '/code/my-notes', position: 0 }
  const drawn = { svg: '<svg/>', drawnFrom: 'public/logo.png', letters: false }
  const onDrawIcon = vi.fn()
  const openWith = (icon?: typeof drawn) =>
    render(
      <SettingsDialog
        projectId="proj_1"
        projectName="my-notes"
        project={{ ...project, ...(icon ? { icon } : {}) }}
        location={{ page: 'project' }}
        onClose={() => undefined}
        onDrawIcon={onDrawIcon}
      />,
      { wrapper: QueryWrapper },
    )

  beforeEach(() => {
    server.globals = view([])
    server.scoped = view(projectFields)
    server.findings = []
    server.updates = []
    server.invalidated = []
    onDrawIcon.mockClear()
    resetModelServer()
  })
  afterEach(cleanup)

  it('asks a project chat to draw one while there is none', () => {
    openWith()
    expect(screen.getByText('MN')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Draw one in a chat' }))
    expect(onDrawIcon).toHaveBeenCalledOnce()
  })

  it('names the file it was drawn from, and switches to letters and back', () => {
    openWith(drawn)
    expect(screen.getByText('public/logo.png')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Use letters' }))
    cleanup()
    openWith({ ...drawn, letters: true })
    fireEvent.click(screen.getByRole('button', { name: 'Use the icon' }))
    expect(server.updates).toEqual([
      { projectId: 'proj_1', letters: true },
      { projectId: 'proj_1', letters: false },
    ])
  })

  it('is found by the filter', () => {
    openWith(drawn)
    fireEvent.change(screen.getByRole('textbox', { name: /filter|search/i }), { target: { value: 'logo' } })
    expect(screen.getByRole('button', { name: 'Use letters' })).toBeTruthy()
  })
})
