// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The drive keeps your place (the-drive-keeps-your-place decisions 1, 4, 6):
 * a drive's frame outlives the page that shows it, parked and still running,
 * and comes back as the same page. It is replaced only when what it shows
 * changes, and dropped when its drive ends.
 *
 * Tier 1: the panel is rendered, mounted and unmounted the way leaving and
 * coming back does it. The browser's state-keeping move is the boundary.
 */

vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: vi.fn() }) }))

const { DrivePanel } = await import('../src/components/review/DrivePanel')
const { dropKeptFrame, forgetKeptFrames, keptFrames, shouldDropKept } = await import('../src/lib/kept-frame')

const KEEP = { projectId: 'proj_1', devUrl: 'about:blank', branch: 'feature/x' }
const frame = () => screen.getByTitle('the app on this branch') as HTMLIFrameElement
const parked = () => document.querySelector('[data-kept-frames]')

afterEach(() => {
  cleanup()
  forgetKeptFrames()
  vi.restoreAllMocks()
  delete (Element.prototype as { moveBefore?: unknown }).moveBefore
})

describe('a drive’s frame', () => {
  it('is parked when the page goes, and the same frame comes back with it', () => {
    const first = render(<DrivePanel url="about:blank#cart" frameKey="l1" keep={KEEP} />)
    const kept = frame()
    expect(kept.getAttribute('src')).toBe('about:blank#cart')
    expect(kept.parentElement?.hasAttribute('data-drive-frame')).toBe(true)

    first.unmount()
    expect(parked()?.contains(kept)).toBe(true)
    expect(keptFrames()).toEqual([{ projectId: 'proj_1', keep: KEEP, held: false }])

    render(<DrivePanel url="about:blank#cart" frameKey="l1" keep={KEEP} />)
    expect(frame()).toBe(kept)
    expect(kept.parentElement?.hasAttribute('data-drive-frame')).toBe(true)
  })

  it('moves with the browser’s state-keeping move where it has one', () => {
    const moveBefore = vi.fn(function (this: Element, node: Node, child: Node | null) {
      this.insertBefore(node, child)
    })
    ;(Element.prototype as { moveBefore?: unknown }).moveBefore = moveBefore
    const first = render(<DrivePanel url="about:blank#cart" frameKey="l1" keep={KEEP} />)
    first.unmount()
    render(<DrivePanel url="about:blank#cart" frameKey="l1" keep={KEEP} />)
    // Out to the parking spot and back: both moves keep the page alive.
    expect(moveBefore).toHaveBeenCalledTimes(2)
  })

  it('loads fresh on a new landing, a new address or another branch', () => {
    const view = render(<DrivePanel url="about:blank#cart" frameKey="l1" keep={KEEP} />)
    const kept = frame()
    view.rerender(<DrivePanel url="about:blank#cart" frameKey="l2" keep={KEEP} />)
    const landed = frame()
    expect(landed).not.toBe(kept)
    expect(kept.isConnected).toBe(false)

    view.rerender(<DrivePanel url="about:blank" frameKey="plain" keep={KEEP} />)
    expect(frame()).not.toBe(landed)
    expect(frame().getAttribute('src')).toBe('about:blank')

    const plain = frame()
    view.rerender(<DrivePanel url="about:blank" frameKey="plain" keep={{ ...KEEP, branch: 'feature/y' }} />)
    expect(frame()).not.toBe(plain)
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
  })

  it('Reload replaces the frame in its place, and the next visit keeps the reloaded one', () => {
    const view = render(<DrivePanel url="about:blank" frameKey="plain" keep={KEEP} />)
    const before = frame()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    const after = frame()
    expect(after).not.toBe(before)
    expect(after.getAttribute('src')).toBe('about:blank')
    view.unmount()
    render(<DrivePanel url="about:blank" frameKey="plain" keep={KEEP} />)
    expect(frame()).toBe(after)
  })

  it('takes Reload’s place for another action, with its own words', () => {
    const onReload = vi.fn()
    render(
      <DrivePanel
        url="about:blank#cart"
        frameKey="l1"
        keep={KEEP}
        reload={{ label: 'Restart scenario', onReload }}
        openLabel="Open the scenario’s start in a new tab"
      />,
    )
    const kept = frame()
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restart scenario' }))
    expect(onReload).toHaveBeenCalledOnce()
    expect(frame()).toBe(kept)
    expect(screen.getByRole('link', { name: 'Open the scenario’s start in a new tab' }).getAttribute('href')).toBe(
      'about:blank#cart',
    )
  })

  it('is dropped once its drive ends, but never while it is on screen', () => {
    const view = render(<DrivePanel url="about:blank" frameKey="plain" keep={KEEP} />)
    const kept = frame()
    act(() => dropKeptFrame('proj_1'))
    expect(frame()).toBe(kept)

    view.unmount()
    act(() => dropKeptFrame('proj_1'))
    expect(kept.isConnected).toBe(false)
    expect(keptFrames()).toEqual([])
  })
})

describe('when a parked frame’s drive is gone', () => {
  it('drops it once the drive stops or moves, and waits while nothing has answered', () => {
    expect(shouldDropKept(KEEP, undefined)).toBe(false)
    expect(shouldDropKept(KEEP, null)).toBe(true)
    expect(shouldDropKept(KEEP, { devUrl: undefined, branch: KEEP.branch })).toBe(true)
    expect(shouldDropKept(KEEP, { devUrl: 'http://localhost:5174', branch: KEEP.branch })).toBe(true)
    expect(shouldDropKept(KEEP, { devUrl: KEEP.devUrl, branch: 'main' })).toBe(true)
    expect(shouldDropKept(KEEP, { devUrl: KEEP.devUrl, branch: KEEP.branch })).toBe(false)
  })
})
