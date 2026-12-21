import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Feature, Project } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, markSessionLive } from '../src/launcher/sessions'
import { featureContext, OBSERVATION_NEEDS_NO_CLOSING, toolResolveFinding } from '../src/mcp/server'
import { designFrameBlocker, frameBlocker } from '../src/services/design'
import { recordDesign } from '../src/services/designs'
import { listAfter } from '../src/services/events'
import { listByFeature as listFindings, reportFinding } from '../src/services/review-findings'
import { toolDiffs } from '../src/threads/acp-map'
import { snapshotWorktree, worktreeChanges } from '../src/threads/worktree-changes'
import { setReviewDriveHostForTests } from '../src/workers/review'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/** The six small defects an audit of a real epic found (small-defects-from-the-audit). */

let ctx: AppCtx
let repo: string
let project: Project
let feature: Feature

beforeEach(async () => {
  ctx = await makeTestCtx()
  repo = tmpRepo()
  project = seedProject(ctx, repo)
  feature = seedFeature(ctx, project.id, { slug: 'audit' })
  setRuntimeCtx(ctx)
})

afterEach(() => {
  clearRuntimeCtx()
  setReviewDriveHostForTests(undefined)
  rmTemp(repo)
})

describe('resolve_finding on an observation', () => {
  it('answers that it needs no closing, and changes nothing', () => {
    const session = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repo })
    markSessionLive(ctx, session.id)
    const { finding } = reportFinding(ctx, {
      featureId: feature.id,
      lead: true,
      input: { kind: 'observation', severity: 'low', title: 'Copy reads oddly', location: 'a.ts:1', citation: 'brief', detail: 'd' },
    })
    const receipt = toolResolveFinding(ctx, session, { findingId: finding.id, disposition: 'dismissed', note: 'fine' })
    expect(receipt).toEqual({ ok: true, findingId: finding.id, status: finding.status, note: OBSERVATION_NEEDS_NO_CLOSING })
    expect(listFindings(ctx, feature.id).find((f) => f.id === finding.id)?.status).toBe(finding.status)
  })
})

describe('the feature context says when a drive review cannot run here', () => {
  const host = (withheld: string | undefined) => ({
    withheld: () => withheld,
    take: async () => ({ ok: true as const }),
    give: async () => undefined,
  })

  it('carries the reason when the host withholds a drive', () => {
    setReviewDriveHostForTests(host('this project has no dev command.'))
    expect(featureContext(ctx, { featureId: feature.id }).reviewDriveWithheld).toBe('this project has no dev command.')
  })

  it('leaves it out when a drive can run', () => {
    setReviewDriveHostForTests(host(undefined))
    expect(featureContext(ctx, { featureId: feature.id })).not.toHaveProperty('reviewDriveWithheld')
  })
})

describe('a file whose only change is its line endings', () => {
  it('is no tool diff, while a real edit and a new empty file still are', () => {
    const diffs = toolDiffs([
      { type: 'diff', path: 'crlf.ts', oldText: 'a\r\nb\r\n', newText: 'a\nb\n' },
      { type: 'diff', path: 'real.ts', oldText: 'a\n', newText: 'b\n' },
      { type: 'diff', path: 'empty.ts', oldText: null, newText: '' },
    ])
    expect(diffs.map((d) => d.path)).toEqual(['real.ts', 'empty.ts'])
  })

  it('is left out of the worktree changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rc-crlf-'))
    const g = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
    g('init', '-q')
    g('config', 'user.email', 't@t')
    g('config', 'user.name', 't')
    g('config', 'core.autocrlf', 'false')
    writeFileSync(join(dir, 'crlf.txt'), 'a\nb\n')
    writeFileSync(join(dir, 'real.txt'), 'a\n')
    g('add', '.')
    g('commit', '-qm', 'init')
    const snap = await snapshotWorktree(dir)
    writeFileSync(join(dir, 'crlf.txt'), 'a\r\nb\r\n')
    writeFileSync(join(dir, 'real.txt'), 'b\n')
    const changes = await worktreeChanges(snap!)
    expect(changes.map((d) => d.path)).toEqual(['real.txt'])
    rmTemp(dir)
  })
})

describe('a design shown at a level where the lead settles designs', () => {
  it('is recorded approved by the lead at Result only and Nothing, and waiting otherwise', () => {
    for (const [involvement, state, approvedBy] of [
      ['everything', 'waiting', undefined],
      ['designsAndResult', 'waiting', undefined],
      ['resultOnly', 'approved', 'lead'],
      ['nothing', 'approved', 'lead'],
    ] as const) {
      const f = seedFeature(ctx, project.id, { slug: `at-${involvement}`, involvement })
      const design = recordDesign(ctx, f.id, { path: '/preview/a.html', title: 'A' })
      expect(design.state, involvement).toBe(state)
      expect(design.approvedBy, involvement).toBe(approvedBy)
      const shown = listAfter(ctx, f.id).filter((e) => e.type === 'design.shown')
      expect(shown.at(-1)?.data, involvement).toMatchObject({ state })
    }
  })
})

describe('a design page that refuses to be framed', () => {
  it('names the header that blocks the frame', () => {
    expect(frameBlocker(new Headers({ 'x-frame-options': 'DENY' }))).toBe('X-Frame-Options: DENY')
    expect(frameBlocker(new Headers({ 'x-frame-options': 'SAMEORIGIN' }))).toBe('X-Frame-Options: SAMEORIGIN')
    expect(frameBlocker(new Headers({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" }))).toBe(
      "Content-Security-Policy: frame-ancestors 'none'",
    )
    expect(frameBlocker(new Headers({ 'content-security-policy': "frame-ancestors 'self'" }))).toBe("Content-Security-Policy: frame-ancestors 'self'")
  })

  it('lets through a page with no such header, or one that allows any origin or localhost', () => {
    expect(frameBlocker(new Headers({ 'content-type': 'text/html' }))).toBeUndefined()
    expect(frameBlocker(new Headers({ 'content-security-policy': "default-src 'self'" }))).toBeUndefined()
    expect(frameBlocker(new Headers({ 'content-security-policy': 'frame-ancestors *' }))).toBeUndefined()
    expect(frameBlocker(new Headers({ 'content-security-policy': "frame-ancestors 'self' http://localhost:4513" }))).toBeUndefined()
  })

  it('asks the design server for the page, and says nothing when no server answers', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/locked.html') res.setHeader('x-frame-options', 'DENY')
      res.end('<p>page</p>')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    try {
      expect(await designFrameBlocker(url, '/locked.html')).toBe('X-Frame-Options: DENY')
      expect(await designFrameBlocker(url, '/open.html')).toBeUndefined()
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
    expect(await designFrameBlocker(url, '/locked.html', 500)).toBeUndefined()
  })
})
