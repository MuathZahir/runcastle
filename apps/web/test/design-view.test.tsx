// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openMenu } from './floating'

/**
 * The panel's design view (design-mode spec, "The design loop" steps 4-5 and
 * "Stopping the design server"): the live preview in the drive's frame, the
 * server started from its recorded command when needed, a heartbeat while it
 * is on screen, and the stopped state once the server goes.
 *
 * Tier 2: what it does depends on effects over time. The tRPC hooks are the
 * boundary and are stubbed; what Select area sends is `drive-panel-target`'s.
 */

type Status = {
  running: boolean
  url?: string
  port?: number
  paneId?: string
  hasRecordedCommand: boolean
  lastPath?: string
  lastError?: string
  passPort?: number
}
let status: Status | undefined
let start: { isPending: boolean; isError: boolean; error: { message: string } | null }
let restart: { isPending: boolean }
const startMutate = vi.fn()
const restartMutate = vi.fn()
const heartbeat = vi.fn()
const showPath = vi.fn()

vi.mock('../src/trpc', () => ({
  trpc: {
    useUtils: () => ({ design: { status: { invalidate: vi.fn() } } }),
    design: {
      status: { useQuery: () => ({ data: status }) },
      start: { useMutation: () => ({ mutate: startMutate, ...start }) },
      restart: { useMutation: () => ({ mutate: restartMutate, ...restart }) },
      heartbeat: { useMutation: () => ({ mutate: heartbeat }) },
      showPath: { useMutation: () => ({ mutate: showPath }) },
      list: { useQuery: () => ({ data: undefined }) },
      report: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    notes: { add: { useMutation: () => ({ mutateAsync: vi.fn() }) } },
  },
}))
vi.mock('../src/lib/live', () => ({ useLivePoll: () => 1500 }))
// The pass-through's ping is a network boundary: whether it answers is set per test.
let reach: 'checking' | 'reachable' | 'unreachable' = 'reachable'
const retry = vi.fn()
vi.mock('../src/lib/design-address', async (original) => ({
  ...(await original<typeof import('../src/lib/design-address')>()),
  usePassReachable: () => ({ reach, retry }),
}))
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: vi.fn() }) }))
vi.mock('../src/lib/reviews', () => ({ uploadScreenshot: vi.fn() }))
vi.mock('../src/lib/project-notes', () => ({ uploadProjectNoteScreenshot: vi.fn() }))
// The terminal websocket is a boundary: the stand-in shows which pane it streams.
vi.mock('../src/components/TerminalView', () => ({
  TerminalView: ({ sessionId }: { sessionId: string }) => <div data-testid="terminal">{sessionId}</div>,
}))

const { DesignView, DESIGN_HEARTBEAT_MS } = await import('../src/components/design/DesignView')

const RUNNING: Status = { running: true, url: 'http://localhost:30001/', port: 30001, hasRecordedCommand: true, passPort: 4514 }
/** The pass-through's entry on this page's own host — never the design server's localhost:30001. */
const PASS = `${location.protocol}//${location.hostname}:4514/__runcastle/open/f1?path=`

// The frame points at a dev server that is not there; nothing should try to load it.
;(window as unknown as { happyDOM: { settings: { disableIframePageLoading: boolean } } }).happyDOM.settings.disableIframePageLoading = true

let visibility: DocumentVisibilityState
beforeEach(() => {
  status = undefined
  reach = 'reachable'
  start ={ isPending: false, isError: false, error: null }
  restart = { isPending: false }
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  // A Chromium that can capture its own tab, so Select area is offered.
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getDisplayMedia: vi.fn() },
  })
  Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: {} })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('DesignView', () => {
  it('shows the running server at its URL plus the path, under the drive toolbar', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)

    const frame = document.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Finvites`)
    expect(frame.getAttribute('title')).toBe('the design preview')
    expect(screen.getByRole('button', { name: 'Select area' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open in a new tab' }).getAttribute('href')).toBe(
      `${PASS}%2Fpreview%2Finvites`,
    )
    expect(startMutate).not.toHaveBeenCalled()
  })

  it('when this browser cannot reach the pass-through, says which port to forward in place of the frame, with Retry', () => {
    status = RUNNING
    reach = 'unreachable'
    render(<DesignView featureId="f1" path="/preview/invites" />)
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.getByText(new RegExp(`cannot reach port 4514 on ${location.hostname}`))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('holds every control in one toolbar row above the preview, with nothing else above it', () => {
    status = { ...RUNNING, paneId: 'design:f1' }
    const { container } = render(<DesignView featureId="f1" path="/preview/invites" />)

    const frame = document.querySelector('iframe')!
    const [bar, ...more] = screen.getAllByRole('toolbar')
    expect(more).toHaveLength(0)
    const controls = [
      screen.getByRole('combobox', { name: 'Screen width' }),
      screen.getByRole('button', { name: 'Back to /preview/invites' }),
      screen.getByRole('button', { name: 'Reload' }),
      screen.getByRole('button', { name: 'Select area' }),
      screen.getByRole('link', { name: 'Open in a new tab' }),
      screen.getByRole('button', { name: 'Design server' }),
    ]
    for (const control of controls) expect(bar!.contains(control), control.textContent ?? '').toBe(true)
    expect(frame.parentElement!.contains(bar!)).toBe(false)
    expect(bar!.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // No second line of chrome: every control before the frame is in the bar.
    const before = [...container.querySelectorAll('button, a, [role="combobox"]')].filter(
      (el) => el.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(before.every((el) => bar!.contains(el))).toBe(true)

    openMenu(screen.getByRole('button', { name: 'Design server' }))
    expect(screen.getByRole('menuitem', { name: 'Restart server' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Show output' })).toBeTruthy()
  })

  it('tells the server the path it opened, so a bare reopen lands there', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    expect(showPath).toHaveBeenCalledWith({ featureId: 'f1', path: '/preview/invites' })
  })

  it('reopened with no path, loads the last path the server remembers, else the root', () => {
    status = { ...RUNNING, lastPath: '/preview/invites' }
    const { rerender } = render(<DesignView featureId="f1" />)
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Finvites`)
    expect(showPath).not.toHaveBeenCalled()

    rerender(<DesignView featureId="f1" path="/preview/empty" />)
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Fempty`)

    status = RUNNING
    rerender(<DesignView featureId="f1" />)
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe(`${PASS}%2F`)
  })

  it('starts the server from the recorded command when none runs, saying so', () => {
    status = { running: false, hasRecordedCommand: true }
    const { rerender } = render(<DesignView featureId="f1" path="/preview/invites" />)
    expect(startMutate).toHaveBeenCalledTimes(1)
    expect(startMutate).toHaveBeenCalledWith({ featureId: 'f1' })

    start = { ...start, isPending: true }
    rerender(<DesignView featureId="f1" path="/preview/invites" />)
    expect(screen.getByText('Starting the design server…')).toBeTruthy()

    start = { ...start, isPending: false }
    status = RUNNING
    rerender(<DesignView featureId="f1" path="/preview/invites" />)
    expect(document.querySelector('iframe')?.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Finvites`)
    expect(startMutate).toHaveBeenCalledTimes(1)
  })

  it('with neither a server nor a recorded command, says the chat starts it', () => {
    status = { running: false, hasRecordedCommand: false }
    render(<DesignView featureId="f1" />)

    expect(screen.getByText('No design server yet')).toBeTruthy()
    expect(document.querySelector('iframe')).toBeNull()
    expect(startMutate).not.toHaveBeenCalled()
  })

  it('heartbeats every 60s while visible, and not while hidden', () => {
    vi.useFakeTimers()
    status = RUNNING
    render(<DesignView featureId="f1" />)
    expect(heartbeat).toHaveBeenCalledTimes(1)
    expect(heartbeat).toHaveBeenCalledWith({ featureId: 'f1' })

    act(() => void vi.advanceTimersByTime(DESIGN_HEARTBEAT_MS - 1))
    expect(heartbeat).toHaveBeenCalledTimes(1)
    act(() => void vi.advanceTimersByTime(1))
    expect(heartbeat).toHaveBeenCalledTimes(2)

    visibility = 'hidden'
    act(() => void vi.advanceTimersByTime(DESIGN_HEARTBEAT_MS * 3))
    expect(heartbeat).toHaveBeenCalledTimes(2)

    visibility = 'visible'
    act(() => void vi.advanceTimersByTime(DESIGN_HEARTBEAT_MS))
    expect(heartbeat).toHaveBeenCalledTimes(3)
  })

  it('shows the stopped state once the server stops, without restarting it behind the human', () => {
    vi.useFakeTimers()
    status = RUNNING
    const { rerender } = render(<DesignView featureId="f1" />)

    // design.server_stopped invalidates the status; the refetch says it is down.
    status = { running: false, hasRecordedCommand: true }
    rerender(<DesignView featureId="f1" />)

    expect(screen.getByText('The design server stopped')).toBeTruthy()
    expect(document.querySelector('iframe')).toBeNull()
    expect(startMutate).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(DESIGN_HEARTBEAT_MS * 2))
    expect(heartbeat).toHaveBeenCalledTimes(1)

    act(() => screen.getByRole('button', { name: 'Start it again' }).click())
    expect(startMutate).toHaveBeenCalledWith({ featureId: 'f1' })
  })

  it('after the frame navigates away, Back returns it to the agent’s page', () => {
    status = { ...RUNNING, lastPath: '/preview/invites' }
    render(<DesignView featureId="f1" />)
    const before = document.querySelector('iframe')!
    // A link inside the cross-origin preview took the frame to the project's own route.
    before.setAttribute('src', 'http://localhost:30001/dashboard')

    act(() => screen.getByRole('button', { name: 'Back to /preview/invites' }).click())

    const after = document.querySelector('iframe')!
    expect(after).not.toBe(before)
    expect(after.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Finvites`)
  })

  it('Back names the root when no path was opened', () => {
    status = RUNNING
    render(<DesignView featureId="f1" />)
    expect(screen.getByRole('button', { name: 'Back to /' })).toBeTruthy()
  })

  it('Restart server restarts it, says it is starting, then reloads the frame at the path', () => {
    status = RUNNING
    const { rerender } = render(<DesignView featureId="f1" path="/preview/invites" />)
    const before = document.querySelector('iframe')!

    openMenu(screen.getByRole('button', { name: 'Design server' }))
    act(() => fireEvent.click(screen.getByRole('menuitem', { name: 'Restart server' })))
    expect(restartMutate).toHaveBeenCalledWith({ featureId: 'f1' }, expect.anything())

    restart = { isPending: true }
    status = { running: false, hasRecordedCommand: true }
    rerender(<DesignView featureId="f1" path="/preview/invites" />)
    expect(screen.getByText('Restarting the design server…')).toBeTruthy()

    restart = { isPending: false }
    status = RUNNING
    act(() => restartMutate.mock.calls[0][1].onSuccess())
    rerender(<DesignView featureId="f1" path="/preview/invites" />)
    const after = document.querySelector('iframe')!
    expect(after).not.toBe(before)
    expect(after.getAttribute('src')).toBe(`${PASS}%2Fpreview%2Finvites`)
  })

  it('Show output opens the design server’s own terminal', async () => {
    status = { ...RUNNING, paneId: 'design:f1' }
    render(<DesignView featureId="f1" />)
    expect(screen.queryByTestId('terminal')).toBeNull()

    openMenu(screen.getByRole('button', { name: 'Design server' }))
    act(() => fireEvent.click(screen.getByRole('menuitem', { name: 'Show output' })))

    // The terminal loads on first use (a-faster-web-app decision 9).
    expect((await screen.findByTestId('terminal')).textContent).toBe('design:f1')
    openMenu(screen.getByRole('button', { name: 'Design server' }))
    act(() => fireEvent.click(screen.getByRole('menuitem', { name: 'Hide output' })))
    expect(screen.queryByTestId('terminal')).toBeNull()
  })

  it('when the server dies, shows that it stopped with its last output and Restart server', () => {
    status = RUNNING
    const { rerender } = render(<DesignView featureId="f1" />)

    status = {
      running: false,
      hasRecordedCommand: true,
      lastError: "Module not found: Can't resolve <dynamic>\n  in @met4citizen/talkinghead",
    }
    rerender(<DesignView featureId="f1" />)

    expect(screen.getByText('The design server stopped')).toBeTruthy()
    expect(screen.getByText(/Module not found: Can't resolve <dynamic>/).textContent).toContain(
      '@met4citizen/talkinghead',
    )
    expect(document.querySelector('iframe')).toBeNull()
    act(() => screen.getByRole('button', { name: 'Restart server' }).click())
    expect(restartMutate).toHaveBeenCalledWith({ featureId: 'f1' }, expect.anything())
  })
})

describe('DesignView while the design loads (the-design-tab-shows-it-is-loading)', () => {
  const cover = () => document.querySelector('[data-frame-loading]')
  // The frame loads nothing here, so it has no window of its own: it is given one to post from.
  const frameWindow = (frame: HTMLIFrameElement): Window => {
    if (!frame.contentWindow) Object.defineProperty(frame, 'contentWindow', { configurable: true, value: {} as Window })
    return frame.contentWindow!
  }
  const signal = (frame: HTMLIFrameElement, data: unknown, source: Window = frameWindow(frame)) =>
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data, source }))
    })
  // What Chrome delivers for a message a page sends as it unloads: its window
  // has gone by then, so there is no source, only the origin it came from.
  const fromGonePage = (frame: HTMLIFrameElement, data: unknown, origin = new URL(frame.src).origin) => {
    frameWindow(frame)
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data, source: null, origin }))
    })
  }

  it('covers the frame with what it waits for until the page has loaded', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    expect(screen.getByText('Loading the design…')).toBeTruthy()
    expect(screen.getByText('Waiting for the design server to send the page')).toBeTruthy()

    act(() => {
      fireEvent.load(document.querySelector('iframe')!)
    })
    expect(cover()).toBeNull()
  })

  it('counts the files the page says have arrived', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    signal(document.querySelector('iframe')!, { type: 'runcastle-frame', phase: 'loading', files: 84 })
    expect(screen.getByText('84 files so far')).toBeTruthy()
  })

  it('covers a page that reloads itself, until it has loaded again', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    const frame = document.querySelector('iframe')!
    act(() => {
      fireEvent.load(frame)
    })
    expect(cover()).toBeNull()

    fromGonePage(frame, { type: 'runcastle-frame', phase: 'leaving' })
    expect(screen.getByText('Reloading the design…')).toBeTruthy()
    act(() => {
      fireEvent.load(frame)
    })
    expect(cover()).toBeNull()
  })

  it('hears only its own frame, and only a frame signal', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    const frame = document.querySelector('iframe')!
    act(() => {
      fireEvent.load(frame)
    })
    signal(frame, { type: 'runcastle-frame', phase: 'leaving' }, window)
    signal(frame, { type: 'runcastle-design-report', state: null })
    signal(frame, { type: 'runcastle-frame', phase: 'gone' })
    fromGonePage(frame, { type: 'runcastle-frame', phase: 'leaving' }, 'http://elsewhere.test')
    fromGonePage(frame, { type: 'runcastle-frame', phase: 'loading', files: 3 })
    expect(cover()).toBeNull()
  })

  it('also hears a leaving page that still has its window', () => {
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    const frame = document.querySelector('iframe')!
    act(() => {
      fireEvent.load(frame)
    })
    signal(frame, { type: 'runcastle-frame', phase: 'leaving' })
    expect(screen.getByText('Reloading the design…')).toBeTruthy()
  })

  it('after a slow wait says why and offers a new tab, in place of the "Can’t embed?" note', () => {
    vi.useFakeTimers()
    status = RUNNING
    render(<DesignView featureId="f1" path="/preview/invites" />)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByText(/builds the page the first time it opens/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open it in a new tab' }).getAttribute('href')).toBe(`${PASS}%2Fpreview%2Finvites`)
    expect(screen.getByText('9 s')).toBeTruthy()
    expect(screen.queryByText(/Can’t embed/)).toBeNull()
  })

  it('counts the seconds a start takes', () => {
    vi.useFakeTimers()
    const now = Date.now()
    status = { running: false, hasRecordedCommand: true }
    start = { isPending: true, isError: false, error: null, submittedAt: now } as typeof start
    render(<DesignView featureId="f1" />)
    expect(screen.getByText('Starting the design server…')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByText('5 s')).toBeTruthy()
  })
})
