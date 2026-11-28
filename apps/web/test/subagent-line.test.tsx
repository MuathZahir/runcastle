// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { SubagentLine } from '../src/components/chat/thread/ComposerParts'
import { WorkerStatusLine } from '../src/components/workers/WorkerParts'
import { TooltipProvider } from '../src/ui/tooltip'

afterEach(cleanup)

const S = 1000
const agent = (id: string, title: string, secondsAgo: number) => ({ id, title, startedAt: Date.now() - secondsAgo * S })

describe('the line of running subagents on the message box (a-better-message-box)', () => {
  it('takes no room while none runs', () => {
    const { container } = render(<SubagentLine agents={[]} />)
    expect(container.innerHTML).toBe('')
  })

  it('names the one that runs and how long it has run, with nothing to open', () => {
    render(<SubagentLine agents={[agent('a', 'Read the export tests', 9)]} />)
    const line = screen.getByRole('button')
    expect(line.textContent).toContain('Subagent')
    expect(line.textContent).toContain('Read the export tests')
    expect(line.textContent).toContain('9s')
    expect((line as HTMLButtonElement).disabled).toBe(true)
  })

  it('counts several, names the newest, and opens to all of them', () => {
    render(
      <SubagentLine
        agents={[agent('a', 'Find how Markdown renders', 72), agent('b', '', 41), agent('c', 'Read the export tests', 9)]}
      />,
    )
    const line = screen.getByRole('button')
    expect(line.textContent).toContain('3 subagents')
    expect(line.textContent).toContain('Read the export tests')
    expect(screen.queryByRole('list')).toBeNull()
    fireEvent.click(line)
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('Find how Markdown renders')
    expect(rows[0]).toContain('1m 12s')
    expect(rows[1]).toContain('Untitled subagent')
  })
})

describe('a worker’s status on its chat’s bar', () => {
  it('keeps what it needs you for off the bar, as the feature’s bar does: the reason is the hover tip', () => {
    render(
      <TooltipProvider>
        <WorkerStatusLine status="needs-you" tip="Which of the two export layouts do you want?" />
      </TooltipProvider>,
    )
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('Needs you')
  })

  it('still says what failed beside the status', () => {
    render(<WorkerStatusLine status="failed" why="its tests never ran" />)
    expect(screen.getByRole('status').textContent).toContain('· its tests never ran')
  })
})
