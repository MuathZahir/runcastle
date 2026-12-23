// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesignEntry } from '@runcastle/core'
import { DesignView } from '../src/components/design/DesignView'
import { PhoneDesignView } from '../src/components/phone/PhoneDesignView'
import { dropReadyDesigns, readyDesigns, releaseReadyDesign } from '../src/lib/ready-designs'
import { ToastProvider } from '../src/lib/toast'
import { useDesignRecord } from '../src/lib/use-designs'
import { designsToLoadAhead, useDesignsAhead } from '../src/lib/use-designs-ahead'
import { TooltipProvider } from '../src/ui/tooltip'
import { fakeTrpc, type FakeHandlers } from './fake-trpc'

/**
 * Designs open ready (designs-open-ready decisions 1 to 6): while a feature is
 * open, the designs waiting for the human are loaded out of sight, and opening
 * one shows that very page if nothing changed since. Tier 2: the feature page's
 * loader and the two design views over a faked server at the tRPC edge; the
 * browser's state-keeping move and the frames' `load` are the boundary.
 */

type Happy = { happyDOM: { settings: { disableIframePageLoading: boolean } } }
;(window as unknown as Happy).happyDOM.settings.disableIframePageLoading = true

const design = (id: string, shownAt: number, state: DesignEntry['state'] = 'waiting'): DesignEntry => ({
  id,
  title: id,
  path: `/${id}.html`,
  width: 390,
  state,
  isNew: false,
  shownAt,
  report: null,
})

/** The fake server's state, which a test may change under the page. */
let world: { running: boolean; stamp: string | null; designs: DesignEntry[]; lastError?: string; startFails: boolean }

function server(extra: FakeHandlers = {}) {
  return fakeTrpc({
    'design.list': () => ({ designs: world.designs }),
    'design.status': () => ({
      running: world.running,
      ...(world.running ? { url: 'http://localhost:30001/', port: 30001 } : {}),
      ...(world.lastError ? { lastError: world.lastError } : {}),
      hasRecordedCommand: true,
      passPort: 4514,
    }),
    'design.start': () => {
      if (world.startFails) {
        world.lastError = 'no such command'
        throw new Error('no such command')
      }
      world.running = true
      return {}
    },
    'design.stamp': () => ({ stamp: world.stamp }),
    'design.heartbeat': () => ({ running: true }),
    'design.showPath': () => ({}),
    'design.report': () => ({}),
    'design.seen': () => ({}),
    ...extra,
  })
}

/** The feature page as far as designs go: the loader, and the design open on it. */
function Feature({ open, phone = false, active = true }: { open?: string; phone?: boolean; active?: boolean }) {
  const { designs } = useDesignRecord('f1')
  useDesignsAhead({ featureId: 'f1', designs, active, phone, designOpen: open !== undefined })
  if (open === undefined || !designs) return null
  const path = `/${open}.html`
  if (phone) return <PhoneDesignView featureId="f1" path={path} title="Design" sub="" onOpen={() => undefined} onBack={() => undefined} />
  return <DesignView key={open} featureId="f1" path={path} width={390} />
}

function show(ui: ReactNode, api: ReturnType<typeof server>) {
  const wrap = (node: ReactNode) => (
    <StrictMode>
      <TooltipProvider>
        <ToastProvider>{node}</ToastProvider>
      </TooltipProvider>
    </StrictMode>
  )
  const view = render(wrap(ui), { wrapper: api.Wrapper })
  return { ...view, show: (next: ReactNode) => view.rerender(wrap(next)) }
}

const parked = () => [...document.querySelectorAll<HTMLIFrameElement>('[data-ready-designs] iframe')]
const pathOf = (frame: HTMLIFrameElement) => new URL(frame.src).searchParams.get('path')
const cover = () => document.querySelector('[data-frame-loading]')
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))

/** Wait for the hidden page number `n` and let it load. */
async function loadHidden(n: number): Promise<HTMLIFrameElement> {
  await waitFor(() => expect(parked()).toHaveLength(n))
  const frame = parked().find((f) => !readyDesigns().find((r) => r.iframe === f)?.loaded)!
  act(() => {
    fireEvent.load(frame)
  })
  return frame
}

let visibility: DocumentVisibilityState
beforeEach(() => {
  world = { running: false, stamp: 's1', designs: [design('a', 3)], startFails: false }
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
  ;(Element.prototype as { moveBefore?: unknown }).moveBefore = function (this: Element, node: Node, child: Node | null) {
    this.insertBefore(node, child)
  }
})

afterEach(() => {
  cleanup()
  readyDesigns().forEach(releaseReadyDesign)
  dropReadyDesigns(() => true)
  vi.unstubAllGlobals()
  delete (Element.prototype as { moveBefore?: unknown }).moveBefore
})

describe('which designs are loaded ahead', () => {
  const all = [design('a', 1), design('b', 2, 'approved'), design('c', 3), design('d', 4), design('e', 5)]
  it('is the three newest waiting on a computer, and on a phone the one its Design button opens', () => {
    expect(designsToLoadAhead(all, false).map((d) => d.id)).toEqual(['e', 'd', 'c'])
    expect(designsToLoadAhead(all, true).map((d) => d.id)).toEqual(['a'])
    expect(designsToLoadAhead([design('b', 2, 'approved')], true)).toEqual([])
  })
})

describe('opening a feature with a design waiting', () => {
  it('starts its server once and loads the pages out of sight, one after another', async () => {
    world.designs = [design('a', 3), design('b', 2)]
    const api = server()
    show(<Feature />, api)
    const first = await loadHidden(1)
    expect(pathOf(first)).toBe('/a.html')
    expect(first.style.width).toBe('390px')
    expect(first.getAttribute('sandbox')).toContain('allow-scripts')
    expect(first.closest('[inert]')).toBeTruthy()
    expect(pathOf(await loadHidden(2))).toBe('/b.html')
    expect(api.inputs('design.start')).toEqual([{ featureId: 'f1' }])
    // Nothing the human did: not seen, and no sign of life to the idle stop.
    expect(api.inputs('design.seen')).toEqual([])
    expect(api.inputs('design.heartbeat')).toEqual([])
  })

  it('starts and loads nothing with no design waiting, or in a feature that is over', async () => {
    world.designs = [design('a', 1, 'approved')]
    const api = server()
    show(<Feature />, api)
    await settle()
    world.designs = [design('a', 1)]
    const over = server()
    show(<Feature active={false} />, over)
    await settle()
    for (const calls of [api, over]) {
      expect(calls.inputs('design.status')).toEqual([])
      expect(calls.inputs('design.start')).toEqual([])
    }
    expect(parked()).toEqual([])
  })

  it('waits until the tab is looked at', async () => {
    visibility = 'hidden'
    const api = server()
    show(<Feature />, api)
    await settle()
    expect(api.inputs('design.start')).toEqual([])
    visibility = 'visible'
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await loadHidden(1)
    expect(api.inputs('design.start')).toHaveLength(1)
  })

  it('tries again the next time the feature is opened, after a server that failed', async () => {
    world.lastError = 'exited with code 1'
    const api = server()
    show(<Feature />, api)
    await waitFor(() => expect(api.inputs('design.start')).toHaveLength(1))
    await loadHidden(1)
  })

  it('says nothing when the server cannot start, and does not try again', async () => {
    world.startFails = true
    const api = server()
    show(<Feature />, api)
    await waitFor(() => expect(api.inputs('design.start')).toHaveLength(1))
    await settle()
    expect(api.inputs('design.start')).toHaveLength(1)
    expect(screen.queryByText(/no such command/)).toBeNull()
    expect(parked()).toEqual([])
  })

  it('leaves a server that stopped alone, until a design is shown again', async () => {
    const api = server()
    show(<Feature />, api)
    await loadHidden(1)
    world.running = false
    await act(() => api.queryClient.invalidateQueries())
    await waitFor(() => expect(parked()).toEqual([]))
    await settle()
    expect(api.inputs('design.start')).toHaveLength(1)
    world.designs = [design('a', 9)]
    await act(() => api.queryClient.invalidateQueries())
    await loadHidden(1)
    expect(api.inputs('design.start')).toHaveLength(2)
  })

  it('drops the page of a design approved elsewhere, and every page when the feature closes', async () => {
    world.designs = [design('a', 3), design('b', 2)]
    const api = server()
    const view = show(<Feature />, api)
    await loadHidden(1)
    await loadHidden(2)
    world.designs = [design('a', 3, 'approved'), design('b', 2)]
    await act(() => api.queryClient.invalidateQueries())
    await waitFor(() => expect(parked().map(pathOf)).toEqual(['/b.html']))
    view.unmount()
    expect(parked()).toEqual([])
  })
})

describe.each([
  ['a computer', false],
  ['a phone', true],
])('opening the design on %s', (_where, phone) => {
  it('shows the page loaded ahead, uncovered once nothing is found changed', async () => {
    const api = server()
    const view = show(<Feature phone={phone} />, api)
    const ready = await loadHidden(1)
    view.show(<Feature phone={phone} open="a" />)
    expect([...document.querySelectorAll('iframe')]).toEqual([ready])
    expect(parked()).toEqual([])
    // Covered until the answer, without a word about loading.
    expect(cover()?.textContent).toBe('')
    await waitFor(() => expect(cover()).toBeNull())
    expect([...document.querySelectorAll('iframe')]).toEqual([ready])
    expect(ready.getAttribute('sandbox') === null).toBe(phone)
  })

  it('loads the page again when something changed', async () => {
    const api = server()
    const view = show(<Feature phone={phone} />, api)
    const ready = await loadHidden(1)
    world.stamp = 's2'
    view.show(<Feature phone={phone} open="a" />)
    await waitFor(() => expect(ready.isConnected).toBe(false))
    const fresh = document.querySelector('iframe')!
    expect(fresh.src).toBe(ready.src)
    expect(cover()?.textContent).toContain('Loading the design')
    act(() => {
      fireEvent.load(fresh)
    })
    expect(cover()).toBeNull()
  })

  it('covers a page still loading until it has', async () => {
    const api = server()
    const view = show(<Feature phone={phone} />, api)
    await waitFor(() => expect(parked()).toHaveLength(1))
    const [ready] = parked()
    view.show(<Feature phone={phone} open="a" />)
    await settle()
    expect(cover()?.textContent).toContain('Loading the design')
    act(() => {
      fireEvent.load(ready!)
    })
    expect(cover()).toBeNull()
  })

  it('closes the page on leaving and makes a new one ready', async () => {
    const api = server()
    const view = show(<Feature phone={phone} />, api)
    const ready = await loadHidden(1)
    view.show(<Feature phone={phone} open="a" />)
    await waitFor(() => expect(cover()).toBeNull())
    view.show(<Feature phone={phone} />)
    const next = await loadHidden(1)
    expect(next).not.toBe(ready)
    expect(ready.isConnected).toBe(false)
  })

  it('loads its own page in a browser that cannot move one', async () => {
    delete (Element.prototype as { moveBefore?: unknown }).moveBefore
    const api = server()
    const view = show(<Feature phone={phone} />, api)
    const warmed = await loadHidden(1)
    expect(warmed.isConnected).toBe(false)
    view.show(<Feature phone={phone} open="a" />)
    await waitFor(() => expect(document.querySelector('iframe')).toBeTruthy())
    expect(document.querySelector('iframe')).not.toBe(warmed)
  })
})

it('Reload gives up the page loaded ahead for a fresh one', async () => {
  const view = show(<Feature />, server())
  const ready = await loadHidden(1)
  view.show(<Feature open="a" />)
  await waitFor(() => expect(cover()).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
  expect(ready.isConnected).toBe(false)
  expect(document.querySelectorAll('iframe')).toHaveLength(1)
  expect(cover()).toBeTruthy()
})

it('gives the keyboard back when a hidden page takes it, and lets an opened page have it', async () => {
  const view = show(<Feature />, server())
  const frame = await loadHidden(1)
  const typing = document.body.appendChild(document.createElement('textarea'))
  typing.focus()
  const grab = () => {
    // What a browser does as a frame's page takes the keyboard; happy-dom has no focus across frames.
    typing.blur()
    Object.defineProperty(document, 'activeElement', { configurable: true, value: frame })
    window.dispatchEvent(new Event('blur'))
  }
  const given = vi.spyOn(typing, 'focus')
  grab()
  await settle()
  expect(given).toHaveBeenCalledTimes(1)

  const told = vi.fn()
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: { postMessage: told } })
  view.show(<Feature open="a" />)
  expect(told).toHaveBeenCalledWith({ type: 'runcastle-shown' }, '*')
  grab()
  await settle()
  expect(given).toHaveBeenCalledTimes(1)
  delete (document as { activeElement?: unknown }).activeElement
  typing.remove()
})

it('keeps what a hidden page said of its state for when it is opened', async () => {
  const api = server()
  const view = show(<Feature />, api)
  await waitFor(() => expect(parked()).toHaveLength(1))
  const [frame] = parked()
  const source = { postMessage: () => undefined }
  Object.defineProperty(frame, 'contentWindow', { configurable: true, value: source })
  act(() => {
    const said = new MessageEvent('message', { data: { type: 'runcastle-design-report', state: 'empty', tweaks: {} } })
    Object.defineProperty(said, 'source', { value: source })
    window.dispatchEvent(said)
  })
  fireEvent.load(frame!)
  await settle()
  expect(api.inputs('design.report')).toEqual([])
  view.show(<Feature open="a" />)
  await waitFor(() => expect(api.inputs('design.report')).toMatchObject([{ designId: 'a', report: { state: 'empty' } }]), { timeout: 3000 })
})
