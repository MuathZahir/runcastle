// @vitest-environment happy-dom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkingNow, workingWhere, workingWords, type WorkingEntry, type WorkingNowProps } from '../src/components/WorkingNow'
import { toWorkingEntry } from '../src/components/LiveWorkingNow'
import { SidebarFootChrome } from '../src/components/Sidebar'
import { waitingWords } from '../src/components/SidebarEpicFeatures'
import { PENDING_WORKER_MS, setPendingWorker, takePendingWorker } from '../src/lib/pending-worker'

/**
 * Who is working on this machine (no-worker-limit-and-the-foot-shows-everyone-working
 * decisions 2, 4–7): the foot line's words, hidden when no one works, the
 * list's rows and order, a row opening its chat, and a waiting worker's words.
 */
const NOW = 1_800_000_000_000
const agent = (id: string, over: Partial<WorkingEntry> = {}): WorkingEntry => ({
  id,
  role: 'lead',
  name: `Feature ${id}`,
  featureId: `f-${id}`,
  featureTitle: `Feature ${id}`,
  projectId: 'p1',
  projectName: 'Shop',
  since: NOW - 60_000,
  ...over,
})

const base: WorkingNowProps = { agents: [], currentProjectId: 'p1', onOpen: () => undefined, now: NOW }
const line = (over: Partial<WorkingNowProps>) => renderToStaticMarkup(createElement(WorkingNow, { ...base, ...over }))

afterEach(cleanup)

describe('the working line', () => {
  it('says how many agents are working, with no limit', () => {
    expect(workingWords(1)).toBe('1 working')
    expect(workingWords(6)).toBe('6 working')
  })

  it('is hidden while no one works', () => {
    expect(line({})).toBe('')
  })

  it('shows on the foot, between the drives and the status line', () => {
    const html = renderToStaticMarkup(
      createElement(SidebarFootChrome, {
        health: 'ok',
        origin: 'http://localhost:4513',
        notify: null,
        theme: 'dark',
        onToggleTheme: () => undefined,
        workingNow: createElement(WorkingNow, { ...base, agents: [agent('a'), agent('b', { role: 'worker' })] }),
      }),
    )
    expect(html).toContain('data-working-now')
    expect(html).toContain('2 working')
    expect(html).not.toContain(' of ')
  })
})

describe('a row’s second line', () => {
  it('names what the agent is, the feature a worker builds for, and another project', () => {
    expect(workingWhere(agent('a'), 'p1')).toBe('Lead')
    expect(workingWhere(agent('a', { role: 'orchestrator', featureId: null, featureTitle: null }), 'p1')).toBe('Orchestrator')
    expect(workingWhere(agent('a', { role: 'worker', featureTitle: 'Coupons' }), 'p1')).toBe('Worker · Coupons')
    expect(workingWhere(agent('a', { role: 'review', featureTitle: 'Coupons', projectId: 'p2', projectName: 'Blog' }), 'p1')).toBe(
      'Review · Coupons · Blog',
    )
    expect(workingWhere(agent('a', { projectId: 'p2', projectName: 'Blog' }), 'p1')).toBe('Lead · Blog')
  })
})

describe('the list', () => {
  it('lists every agent in the order given, with its age, and a row opens its chat', async () => {
    const onOpen = vi.fn()
    render(
      createElement(WorkingNow, {
        ...base,
        onOpen,
        agents: [
          agent('a', { name: 'Coupons', since: NOW - 12 * 60_000 }),
          agent('b', { role: 'worker', name: 'Build totals', featureTitle: 'Coupons', since: NOW - 3 * 60_000 }),
          agent('c', { role: 'orchestrator', name: 'Plan the blog', projectId: 'p2', projectName: 'Blog', since: NOW - 30_000 }),
        ],
      }),
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /show who/ })))
    const panel = await screen.findByLabelText('Agents working on this machine')
    const text = panel.textContent ?? ''
    expect(text).toContain('Working3')
    expect(text.indexOf('Coupons')).toBeLessThan(text.indexOf('Build totals'))
    expect(text.indexOf('Build totals')).toBeLessThan(text.indexOf('Plan the blog'))
    expect(text).toContain('Worker · Coupons')
    expect(text).toContain('Orchestrator · Blog')
    expect(text).not.toContain('Limit')
    await act(async () => fireEvent.click(screen.getByText('Plan the blog')))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'c', projectId: 'p2', role: 'orchestrator' }))
  })

  it('keeps each age counting while the list stays open, with nothing refetched', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      vi.setSystemTime(NOW)
      const { now: _fixed, ...live } = base
      render(createElement(WorkingNow, { ...live, agents: [agent('a', { name: 'Coupons', since: NOW - 12_000 })] }))
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /show who/ })))
      const panel = await screen.findByLabelText('Agents working on this machine')
      expect(panel.textContent).toContain('12s')
      await act(async () => vi.advanceTimersByTime(25_000))
      expect(panel.textContent).toContain('37s')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the server entry', () => {
  it('maps onto the list’s entry, keeping the feature’s slug', () => {
    const e = toWorkingEntry({
      threadId: 'w1',
      role: 'review',
      name: 'Review',
      featureId: 'f1',
      featureSlug: 'coupons',
      featureTitle: 'Coupons',
      projectId: 'p1',
      projectName: 'Shop',
      since: NOW,
    })
    expect(e).toEqual({
      id: 'w1',
      role: 'review',
      name: 'Review',
      featureId: 'f1',
      featureSlug: 'coupons',
      featureTitle: 'Coupons',
      projectId: 'p1',
      projectName: 'Shop',
      since: NOW,
    })
  })
})

describe('a waiting row', () => {
  it('says held, or waiting, with no place in line, and nothing when not waiting', () => {
    expect(waitingWords({ status: 'queued', heldBy: 'usage limit' })).toBe('held')
    expect(waitingWords({ status: 'queued' })).toBe('waiting')
    expect(waitingWords({ status: 'working' })).toBeUndefined()
  })
})

describe('a worker asked for from another project', () => {
  it('is taken once, and only by its own project', () => {
    setPendingWorker({ projectId: 'p2', featureId: 'f9', workerId: 'w9' })
    expect(takePendingWorker('p1')).toBeNull()
    expect(takePendingWorker('p2')).toEqual({ projectId: 'p2', featureId: 'f9', workerId: 'w9' })
    expect(takePendingWorker('p2')).toBeNull()
  })

  it('lapses when its project never landed in time', () => {
    setPendingWorker({ projectId: 'p2', featureId: 'f9', workerId: 'w9' }, NOW)
    expect(takePendingWorker('p2', NOW + PENDING_WORKER_MS + 1)).toBeNull()
  })
})
