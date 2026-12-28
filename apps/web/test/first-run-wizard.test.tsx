// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FirstRunWizard } from '../src/components/first-run/FirstRunWizard'
import { ToastProvider } from '../src/lib/toast'
import { atWidth } from './phone-width'

/**
 * Walking the wizard the way a first-time user does (decision 4): forward, back,
 * and out the far side. The component is all tRPC, so the client is stubbed with
 * a doctor report the test chooses per case — that report is what decides which
 * step comes first, which is the whole of the Back behaviour under test.
 */

type Probe = { id?: string; status: string; detail: string; fix?: string; runtime?: string; check?: string }

const stub = vi.hoisted(() => ({
  /** What `setup.doctor` answers this test. */
  probes: [] as Probe[],
  /** Every `setup.seedModelDefaults` call, in order. */
  seeded: [] as { runtimes: string[] }[],
  /** The machine-wide `usageSignal` field `settings.get` answers with, if any. */
  usageField: undefined as { key: string; value: unknown; editable: boolean } | undefined,
  /** Every `settings.update` call, in order. */
  settingsWrites: [] as { key: string; value: unknown }[],
}))

vi.mock('../src/trpc', () => {
  const query = (data: () => unknown) => ({
    useQuery: () => ({
      data: data(),
      isLoading: false,
      isError: false,
      error: null,
      refetch: () => undefined,
    }),
  })
  /** A mutation that resolves at once, so an `onSuccess` that advances runs. */
  const mutation = (onCall: (input: never) => void = () => undefined) => ({
    useMutation: (opts?: { onSuccess?: (out: unknown) => void }) => ({
      isPending: false,
      error: null,
      reset: () => undefined,
      mutate: (input: never) => {
        onCall(input)
        opts?.onSuccess?.({ sessionId: 'session-1' })
      },
    }),
  })
  const invalidate = async () => undefined
  return {
    trpc: {
      useUtils: () => ({
        setup: { doctor: { invalidate } },
        project: { list: { invalidate } },
      }),
      setup: {
        doctor: query(() => ({ results: stub.probes })),
        gitIdentity: mutation(),
        startTerminal: mutation(),
        seedModelDefaults: mutation((input) => stub.seeded.push(input)),
      },
      settings: {
        get: query(() => ({ fields: stub.usageField ? [stub.usageField] : [] })),
        update: mutation((input) => stub.settingsWrites.push(input)),
      },
      project: {
        open: mutation(),
        initRepo: mutation(),
        roots: query(() => []),
        browse: query(() => undefined),
      },
      system: { version: query(() => ({ version: 'test', platform: 'linux' })) },
    },
  }
})

const identity = (status: string): Probe => ({
  id: 'git-identity',
  status,
  detail: status === 'ok' ? 'Ada Lovelace <ada@example.com>' : 'user.email not set',
})
const codexSignedIn: Probe[] = [
  { status: 'ok', detail: 'codex 0.9', runtime: 'codex', check: 'binary' },
  { status: 'ok', detail: 'signed in', runtime: 'codex', check: 'auth' },
]

const onOpened = vi.fn()
const onCancel = vi.fn()

function open(probes: Probe[]) {
  stub.probes = probes
  return render(
    <ToastProvider>
      <FirstRunWizard onOpened={onOpened} onCancel={onCancel} />
    </ToastProvider>,
  )
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const rail = () => screen.queryByRole('list', { name: 'Setup progress' })

describe('FirstRunWizard', () => {
  beforeEach(() => {
    stub.seeded = []
    stub.usageField = undefined
    stub.settingsWrites = []
    onOpened.mockClear()
    onCancel.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  // The intro is the screen that was missing (finding F13): it is not a setup
  // step, so it carries neither the rail nor a Back.
  it('opens on the intro, with no rail and nowhere back', () => {
    open([identity('unset')])
    expect(screen.getByRole('heading', { name: /driven through a pipeline/ })).toBeTruthy()
    expect(rail()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  })

  // It asks nothing (the-orchestrator-prepares-the-project decision 16): the
  // usage ping is on by default, its switch is in Settings.
  it('asks nothing about the usage ping, and writes nothing on the way past', () => {
    open([identity('unset')])
    expect(screen.queryByRole('checkbox')).toBeNull()
    click('Set up runcastle')
    expect(stub.settingsWrites).toEqual([])
  })

  it('shows the rail from the first setup step on', () => {
    open([identity('unset')])
    click('Set up runcastle')
    expect(screen.getByRole('heading', { name: 'Set your git identity' })).toBeTruthy()
    expect(rail()?.textContent).toContain('Coding agents')
  })

  it('goes back to the intro from the first step it showed', () => {
    open([identity('unset')])
    click('Set up runcastle')
    click('Back')
    expect(screen.getByRole('heading', { name: /driven through a pipeline/ })).toBeTruthy()
  })

  // The bug decision 4 removes in reverse: Back onto a step the host satisfied
  // would ask for an identity git already has.
  it('never walks back onto an identity the host already had', () => {
    open([identity('ok'), ...codexSignedIn])
    click('Set up runcastle')
    expect(screen.getByRole('heading', { name: 'Connect a coding agent' })).toBeTruthy()
    expect(rail()?.textContent).toContain('Git identity')

    click('Back')
    expect(screen.getByRole('heading', { name: /driven through a pipeline/ })).toBeTruthy()
  })

  // sandboxes-are-removed decision 5: workers run on the host under the same
  // sign-in, so there is no "Unattended workers" step between the two.
  it('has no unattended-workers step on the rail', () => {
    open([identity('unset')])
    click('Set up runcastle')
    const steps = [...(rail()?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '')
    expect(steps.some((t) => t.includes('Coding agents'))).toBe(true)
    expect(steps.some((t) => t.includes('First project'))).toBe(true)
    expect(rail()?.textContent).not.toMatch(/Unattended/i)
  })

  // sessions-never-pick-up-a-project-s-api-key, decision 6: the doctor's billing
  // note shows on the Claude Code row of the agent step, and only when a key is set.
  it('notes on the Claude Code row when its sessions will bill an API key', () => {
    const note = 'Sessions will bill the API key in ANTHROPIC_API_KEY, not your Claude subscription.'
    const claudeSignedIn: Probe[] = [
      { status: 'ok', detail: 'claude 2.1', runtime: 'claude-code', check: 'binary' },
      { status: 'ok', detail: 'signed in', runtime: 'claude-code', check: 'auth' },
    ]
    open([identity('ok'), ...claudeSignedIn, { id: 'api-key-billing', status: 'api-key', detail: note }])
    click('Set up runcastle')
    expect(screen.getByRole('heading', { name: 'Connect a coding agent' })).toBeTruthy()
    expect(screen.getByText(note)).toBeTruthy()
    cleanup()

    open([identity('ok'), ...claudeSignedIn, { id: 'api-key-billing', status: 'ok', detail: 'Sessions use your Claude subscription.' }])
    click('Set up runcastle')
    expect(screen.queryByText('Sessions use your Claude subscription.')).toBeNull()
  })

  it('goes from the agents step straight to the first project, seeding the ready runtimes', () => {
    open([identity('ok'), ...codexSignedIn])
    click('Set up runcastle')
    expect(screen.getByRole('heading', { name: 'Connect a coding agent' })).toBeTruthy()
    click('Continue')

    expect(stub.seeded).toEqual([{ runtimes: ['codex'] }])
    expect(screen.getByRole('heading', { name: 'Open your first project' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  // first-run-warns-about-the-tools-review-videos-need: a warning on the
  // first-project screen, never a gate.
  it('lists the missing review tools on the first-project screen, with how to install them', () => {
    open([
      identity('ok'),
      ...codexSignedIn,
      { id: 'agent-browser', status: 'missing', detail: 'agent-browser not found on PATH.', fix: 'npm install -g agent-browser && agent-browser install' },
      { id: 'ffmpeg', status: 'ok', detail: '/usr/bin/ffmpeg' },
    ])
    click('Set up runcastle')
    click('Continue')

    expect(screen.getByRole('heading', { name: 'For review videos (optional)' })).toBeTruthy()
    expect(screen.getByText('npm install -g agent-browser && agent-browser install')).toBeTruthy()
    expect(screen.queryByText('/usr/bin/ffmpeg')).toBeNull()
    expect(screen.getByLabelText('Repository path')).toBeTruthy()
  })

  it('asks only for an update when the browser is there but too old', () => {
    open([
      identity('ok'),
      ...codexSignedIn,
      { id: 'agent-browser', status: 'stale', detail: 'agent-browser 0.27.0 is older than 0.41.1.', fix: 'agent-browser upgrade' },
      { id: 'ffmpeg', status: 'ok', detail: '/usr/bin/ffmpeg' },
    ])
    click('Set up runcastle')
    click('Continue')

    expect(screen.getByText('agent-browser upgrade')).toBeTruthy()
    expect(screen.getByText(/Update this any time/)).toBeTruthy()
    expect(screen.queryByText(/Without these/)).toBeNull()
  })

  it('says nothing about review tools when both are installed', () => {
    open([
      identity('ok'),
      ...codexSignedIn,
      { id: 'agent-browser', status: 'ok', detail: '/usr/bin/agent-browser' },
      { id: 'ffmpeg', status: 'ok', detail: '/usr/bin/ffmpeg' },
    ])
    click('Set up runcastle')
    click('Continue')
    expect(screen.queryByRole('heading', { name: 'For review videos (optional)' })).toBeNull()
  })

  // Legacy rules are unlayered and beat utilities (apps/web/STYLE.md), so a
  // leftover class name would silently override the new styling.
  it('carries no retired class names on any step', () => {
    const retired = /class="[^"]*\b(wizard-|op-|open-project)/
    const walk = (probes: Probe[], steps: string[]) => {
      const { container } = open(probes)
      expect(container.innerHTML).not.toMatch(retired)
      for (const step of steps) {
        click(step)
        expect(container.innerHTML).not.toMatch(retired)
      }
      cleanup()
    }
    // Intro → identity, then intro → runtimes → first project on a host that has one.
    walk([identity('unset')], ['Set up runcastle'])
    walk([identity('ok'), ...codexSignedIn], ['Set up runcastle', 'Continue'])
  })

  it('on a phone, says to set up on the computer and offers no step', () => {
    atWidth(true)
    open([identity('unset')])
    expect(screen.getByText('Set this up on your computer.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
