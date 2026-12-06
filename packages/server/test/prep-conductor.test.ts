import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Project } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { prepView } from '../src/services/prep'
import { makeTestCtx } from './helpers/db'

/** setup-reads-a-repo-s-conductor-json decision 5: read live, read-only, never a throw. */
describe('prepView conductor.json', () => {
  let ctx: AppCtx
  let repoPath: string
  let project: Project

  beforeEach(async () => {
    ctx = await makeTestCtx()
    repoPath = mkdtempSync(join(tmpdir(), 'rc-prep-conductor-'))
    project = { id: 'proj_1', name: 'moved project', repoPath } as Project
  })

  afterEach(() => rmSync(repoPath, { recursive: true, force: true }))

  it('is null when the repo has no conductor.json', async () => {
    expect((await prepView(ctx, project)).conductor).toBeNull()
  })

  it('reads the scripts and leaves the file exactly as it was', async () => {
    const file = join(repoPath, 'conductor.json')
    const text = '{\n  "scripts": { "setup": "bun install", "run": "bun dev" },\n  "runScriptMode": "nonconcurrent"\n}\n'
    writeFileSync(file, text)
    const before = statSync(file).mtimeMs

    expect((await prepView(ctx, project)).conductor).toEqual({ ok: true, scripts: { setup: 'bun install', run: 'bun dev' } })
    expect(readFileSync(file, 'utf8')).toBe(text)
    expect(statSync(file).mtimeMs).toBe(before)
  })

  it('follows edits at once, since nothing is stored', async () => {
    const file = join(repoPath, 'conductor.json')
    writeFileSync(file, '{"scripts":{"run":"a"}}')
    expect((await prepView(ctx, project)).conductor).toEqual({ ok: true, scripts: { run: 'a' } })
    writeFileSync(file, '{"scripts":{"run":"b"}}')
    expect((await prepView(ctx, project)).conductor).toEqual({ ok: true, scripts: { run: 'b' } })
    rmSync(file)
    expect((await prepView(ctx, project)).conductor).toBeNull()
  })

  it('reports malformed JSON without throwing', async () => {
    writeFileSync(join(repoPath, 'conductor.json'), 'not json')
    expect((await prepView(ctx, project)).conductor).toEqual({ ok: false, reason: 'it is not valid JSON' })
  })

  it('reports a conductor.json it cannot read without throwing', async () => {
    mkdirSync(join(repoPath, 'conductor.json'))
    expect((await prepView(ctx, project)).conductor).toEqual({ ok: false, reason: 'it could not be read' })
  })
})
