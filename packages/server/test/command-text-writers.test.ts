import type { Project, RuncastleConfig } from '@runcastle/core'
import { describe, expect, it } from 'vitest'
import { formatMoveInResult } from '../src/move/report'
import type { MoveInResult, MoveManifest } from '../src/move/types'
import { renderReport } from '../src/move/unpack'
import { buildChecksBlock } from '../src/workers/review'

/**
 * The writers the-event-log-holds-no-command-text's final search found printing
 * a project's commands (decision 5): each keeps the command's shape and masks
 * any key in it.
 */

const KEY = 'sk_live_9f8e7d6c5b4a3f2e1d0c'

describe('commands a writer shows are masked', () => {
  it("the Review worker's checks block", () => {
    const block = buildChecksBlock(
      { setupCommand: undefined, verifyCommands: undefined, knownFailures: undefined } as unknown as Pick<RuncastleConfig, 'setupCommand' | 'verifyCommands' | 'knownFailures'>,
      { verifyCommands: `DB_PASSWORD=${KEY} bun run test`, knownFailures: null } as Pick<Project, 'verifyCommands' | 'knownFailures'>,
    )
    expect(block).toContain('DB_PASSWORD=*** bun run test')
    expect(block).not.toContain(KEY)
  })

  const result = {
    repos: [],
    commandsChanged: [{ project: 'shop', field: 'devCommand', from: `TOKEN=${KEY} C:\\app\\dev.cmd`, to: `TOKEN=${KEY} /home/me/app/dev.sh` }],
    commandsWindows: [{ project: 'shop', field: 'setupCommand', value: `SECRET=${KEY} install.bat` }],
    envCarried: false,
    wipApplied: [],
    wipKept: [],
    wipStuck: [],
    unmappedPaths: 0,
    setAside: [],
    reportPath: '/tmp/report.md',
  } satisfies MoveInResult

  it('the move report in the terminal', () => {
    const text = formatMoveInResult(result)
    expect(text).toContain('shop, setupCommand: SECRET=*** install.bat')
    expect(text).not.toContain(KEY)
  })

  it('the move report file', () => {
    const manifest = { createdAt: 0, source: { platform: 'win32', home: 'C:\\Users\\me' } } as unknown as MoveManifest
    const text = renderReport(manifest, result)
    expect(text).toContain('`SECRET=*** install.bat`')
    expect(text).toContain('`TOKEN=*** /home/me/app/dev.sh`')
    expect(text).not.toContain(KEY)
  })
})
