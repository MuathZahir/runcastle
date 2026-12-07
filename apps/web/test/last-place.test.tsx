// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { lastPlace, rememberAddress, rememberWorkerInFront } from '../src/lib/last-place'
import { takePendingWorker } from '../src/lib/pending-worker'
import { replacePath } from '../src/lib/use-history-sync'
import { useProjectNav } from '../src/lib/use-project-nav'
import type { Project } from '../src/lib/api'

/**
 * Each project reopens where you left it: the place you were in a project is
 * remembered in the browser, and switching back to the project (the rail,
 * Alt+digit, a Home card, the palette — all `enterProject` with no feature
 * named) opens it there instead of on the project's home.
 */

let list: Project[] = []
const setUpHost = [
  { id: 'git-identity', status: 'ok', detail: 'You <you@example.com>' },
  { runtime: 'claude-code', check: 'binary', status: 'ok', detail: 'claude 1.0.0' },
  { runtime: 'claude-code', check: 'auth', status: 'ok', detail: 'logged in' },
]
vi.mock('../src/trpc', () => ({
  trpc: {
    project: { list: { useQuery: () => ({ data: list, isLoading: false }) } },
    setup: { doctor: { useQuery: () => ({ data: { results: setUpHost }, isLoading: false }) } },
  },
}))
const proj = (id: string): Project => ({ id, name: id, repoPath: `/code/${id}` }) as Project

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/')
  takePendingWorker('p1')
})

describe('what is remembered', () => {
  it('remembers a feature, a chat with its thread, and the All features page, per project', () => {
    rememberAddress('/p/p1/f/login/details', '')
    rememberAddress('/p/p2/chat', '?thread=sess_epic')
    expect(lastPlace('p1')?.address).toBe('/p/p1/f/login/details')
    expect(lastPlace('p2')?.address).toBe('/p/p2/chat?thread=sess_epic')
    rememberAddress('/p/p1/features/shipped', '')
    expect(lastPlace('p1')?.address).toBe('/p/p1/features/shipped')
  })

  it('ignores the portfolio home and a bare project address', () => {
    rememberAddress('/p/p1/f/login', '')
    rememberAddress('/p/p1', '')
    rememberAddress('/', '')
    expect(lastPlace('p1')?.address).toBe('/p/p1/f/login')
    expect(lastPlace('p3')).toBeNull()
  })

  it('keeps a worker in front only while the address is its feature', () => {
    rememberAddress('/p/p1/f/login', '')
    rememberWorkerInFront('p1', { id: 'f1', slug: 'login' }, 'w1')
    rememberAddress('/p/p1/f/login/details', '')
    expect(lastPlace('p1')?.worker).toEqual({ featureId: 'f1', featureSlug: 'login', workerId: 'w1' })
    rememberAddress('/p/p1/f/signup', '')
    expect(lastPlace('p1')?.worker).toBeUndefined()
  })

  it('keeps a worker noted just before the address moves onto its feature', () => {
    // The page's effect runs before the shell writes the address.
    rememberAddress('/p/p1/f/login', '')
    rememberWorkerInFront('p1', { id: 'f2', slug: 'signup' }, 'w2')
    rememberAddress('/p/p1/f/signup', '')
    expect(lastPlace('p1')?.worker?.workerId).toBe('w2')
  })

  it('forgets the worker when the lead comes back to the front', () => {
    rememberAddress('/p/p1/f/login', '')
    rememberWorkerInFront('p1', { id: 'f1', slug: 'login' }, 'w1')
    rememberWorkerInFront('p1', { id: 'f1', slug: 'login' }, null)
    expect(lastPlace('p1')?.worker).toBeUndefined()
  })

  it('is fed by the address the app writes', () => {
    replacePath('/p/p1/f/login')
    expect(lastPlace('p1')?.address).toBe('/p/p1/f/login')
  })
})

describe('switching back to a project', () => {
  beforeEach(() => {
    list = [proj('p1'), proj('p2')]
  })

  it('reopens the place left there', () => {
    rememberAddress('/p/p1/f/login/details', '')
    const { result } = renderHook(() => useProjectNav())
    act(() => result.current.enterProject('p2'))
    act(() => result.current.enterProject('p1'))
    expect(location.pathname).toBe('/p/p1/f/login/details')
    expect(result.current.currentProjectId).toBe('p1')
  })

  it('reopens an epic chat on its thread', () => {
    rememberAddress('/p/p1/chat', '?thread=sess_epic')
    const { result } = renderHook(() => useProjectNav())
    act(() => result.current.enterProject('p1'))
    expect(`${location.pathname}${location.search}`).toBe('/p/p1/chat?thread=sess_epic')
  })

  it('carries a worker in front across to come forward again', () => {
    rememberAddress('/p/p1/f/login', '')
    rememberWorkerInFront('p1', { id: 'f1', slug: 'login' }, 'w1')
    const { result } = renderHook(() => useProjectNav())
    act(() => result.current.enterProject('p1'))
    expect(takePendingWorker('p1')).toEqual({ projectId: 'p1', featureId: 'f1', workerId: 'w1' })
  })

  it('opens a project with nothing remembered on its bare address, as before', () => {
    const { result } = renderHook(() => useProjectNav())
    act(() => result.current.enterProject('p2'))
    expect(location.pathname).toBe('/p/p2')
  })

  it('opens the feature a door names, whatever was remembered', () => {
    rememberAddress('/p/p1/f/login', '')
    const { result } = renderHook(() => useProjectNav())
    act(() => result.current.enterProject('p1', 'signup'))
    expect(location.pathname).toBe('/p/p1/f/signup')
  })
})
