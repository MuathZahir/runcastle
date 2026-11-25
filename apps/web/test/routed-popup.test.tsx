// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoutedPiece } from '@runcastle/core'
import { ROUTED_POPUP_MS, RoutedPopup, routedTitle } from '../src/components/project/RoutedPopup'
import { GLOW_MS, glowRouted, routedPlaces, useRoutedGlow } from '../src/lib/routed-glow'

/**
 * Where routed work went (new-work-finds-its-own-home decision 13): the pop-up
 * on the fresh New screen fades after about ten seconds unless the pointer
 * rests on it, and the places that received work glow in the sidebar for a
 * while. Tier 2: timers and hover.
 */

const ROUTED: RoutedPiece[] = [
  { pieceId: 'a', title: 'Search matches slugs', home: { kind: 'epic', chatId: 'c1' }, chatId: 'c1' },
  { pieceId: 'b', title: 'Fix the typos', home: { kind: 'quick' }, featureId: 'f1' },
  { pieceId: 'c', title: 'Test note', home: { kind: 'dismiss' } },
]

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function mount() {
  const onClose = vi.fn()
  render(
    <RoutedPopup routed={ROUTED} notes={false} epics={[{ id: 'c1', title: 'Sidebar Cut' }]} onOpenChat={() => {}} onOpenFeature={() => {}} onClose={onClose} />,
  )
  return { onClose, popup: () => screen.getByRole('status') }
}

describe('the routed pop-up', () => {
  it('counts pieces or notes', () => {
    expect(routedTitle(3, false)).toBe('3 pieces routed')
    expect(routedTitle(6, true)).toBe('6 notes routed')
    expect(routedTitle(1, true)).toBe('1 note routed')
  })

  it('fades, then goes, about ten seconds after it shows', () => {
    const { onClose, popup } = mount()
    act(() => vi.advanceTimersByTime(ROUTED_POPUP_MS - 400))
    expect(popup().className).not.toContain('opacity-0')
    act(() => vi.advanceTimersByTime(200))
    expect(popup().className).toContain('opacity-0')
    expect(onClose).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(200))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('stays while the pointer rests on it, and counts again from when it leaves', () => {
    const { onClose, popup } = mount()
    act(() => vi.advanceTimersByTime(ROUTED_POPUP_MS - 100))
    fireEvent.mouseEnter(popup())
    expect(popup().className).not.toContain('opacity-0')
    act(() => vi.advanceTimersByTime(ROUTED_POPUP_MS * 3))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseLeave(popup())
    act(() => vi.advanceTimersByTime(ROUTED_POPUP_MS - 100))
    expect(onClose).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(100))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on its cross', () => {
    const { onClose } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('the sidebar glow', () => {
  it('marks each chat and quick feature that received work, once each, and lets go after a while', () => {
    expect(routedPlaces({ routed: [...ROUTED, { ...ROUTED[0]!, pieceId: 'd' }] })).toEqual(['c1', 'f1'])
    const { result } = renderHook(() => useRoutedGlow('p1'))
    expect(result.current.size).toBe(0)
    act(() => glowRouted('p1', ['c1', 'f1']))
    expect([...result.current]).toEqual(['c1', 'f1'])
    act(() => vi.advanceTimersByTime(GLOW_MS))
    expect(result.current.size).toBe(0)
  })

  it('glows only in the project the work went to', () => {
    const { result } = renderHook(() => useRoutedGlow('p2'))
    act(() => glowRouted('p1', ['c1']))
    expect(result.current.size).toBe(0)
  })
})
