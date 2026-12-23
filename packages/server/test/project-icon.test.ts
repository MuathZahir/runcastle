import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionRow } from '@runcastle/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { InvalidInputError } from '../src/errors'
import { RUNCASTLE_MCP_ALLOW_RULES } from '../src/launcher/artifacts'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { toolSetProjectIcon } from '../src/mcp/orchestrator-tools'
import { toolGetProjectContext, toolsForAudience } from '../src/mcp/server'
import { listByProject } from '../src/services/events'
import { checkIconSvg, ICON_SVG_MAX } from '../src/services/icon-svg'
import { claimIconAsk, setProjectIcon, showProjectLetters } from '../src/services/project-icon'
import { getProjectById } from '../src/services/repo'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedProject, tmpRepo } from './helpers/fixtures'

/** A project's icon (projects-show-their-own-logo): the drawing's check, who saves it, and when it is asked for. */

const svg = (inner: string, root = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${root}>${inner}</svg>`
const GOOD = svg('<path d="M4 20V9l8-5 8 5v11"/><g transform="translate(1 1)"><circle cx="12" cy="12" r="3"/></g>', ' fill="none" stroke="currentColor" stroke-width="2"')

describe('checkIconSvg', () => {
  it.each([
    ['stroked shapes in a group', GOOD],
    ['a hole cut with evenodd', svg('<path fill-rule="evenodd" d="M2 2h20v20H2z M8 8h8v8H8z"/>')],
    ['an implicit line', svg('<path fill="none" stroke="currentColor" d="M5 5 10 10"/>')],
    ['a drawing over several lines, closed tags and all', svg('\n  <rect x="3" y="3" width="8" height="8" rx="1.5"></rect>\n')],
    ['an outline of the whole square', svg('<rect width="24" height="24" fill="none" stroke="currentColor"/>')],
  ])('takes %s', (_, text) => {
    expect(checkIconSvg(`  ${text}\n`)).toBe(text)
  })

  it.each([
    ['nothing', '', /empty/],
    ['a repeated attribute', svg('<path stroke-width="2" stroke-width="3" d="M2 2h9v9z"/>'), /stroke-width twice/],
    ['a tag left open', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g><path d="M2 2h9v9z"/></svg>', /closes <g>/],
    ['an svg left open', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h9v9z"/>', /never closed/],
    ['script', svg('<script>alert(1)</script>'), /<script> is not allowed/],
    ['a handler', svg('<path onload="alert(1)" d="M2 2h9v9z"/>'), /may not have onload/],
    ['an outside image', svg('<image href="https://example.com/a.png"/>'), /<image> is not allowed/],
    ['a link attribute', svg('<path xlink:href="#a" d="M2 2h9v9z"/>'), /may not have xlink:href/],
    ['a style', svg('<path style="fill:url(#a)" d="M2 2h9v9z"/>'), /may not have style/],
    ['an attribute named like a built-in', svg('<path constructor="1" d="M2 2h9v9z"/>'), /may not have constructor/],
    ['text', svg('hello'), /cannot be read/],
    ['a comment', svg('<!-- logo --><path d="M2 2h9v9z"/>'), /cannot be read/],
    ['a doctype', `<!DOCTYPE svg [<!ENTITY a "b">]>${GOOD}`, /cannot be read/],
    ['a colour', svg('<path fill="#fff" d="M2 2h9v9z"/>'), /only currentColor or none/],
    ['another canvas', GOOD.replace('0 0 24 24', '0 0 100 100'), /viewBox="0 0 24 24"/],
    ['no namespace', GOOD.replace(' xmlns="http://www.w3.org/2000/svg"', ''), /needs xmlns/],
    ['bad path data', svg('<path d="M2 2 url(x)"/>'), /not a value/],
    ['a path with no data', svg('<path/>'), /needs d/],
    ['nothing painted', svg('<path d="M2 2h9v9z"/>', ' fill="none"'), /draws nothing/],
    ['a path that only moves', svg('<path d="M2 2"/>'), /draws nothing/],
    ['no shapes', svg(''), /draws nothing/],
    ['a full background', svg('<rect width="24" height="24"/><circle cx="12" cy="12" r="4"/>'), /covers the whole icon/],
    ['two drawings', GOOD + GOOD, /after <\/svg>/],
    ['a traced logo', svg(`<path d="M2 2${'h1v1'.repeat(ICON_SVG_MAX / 4)}"/>`), /most is 4096/],
  ])('refuses %s, saying why', (_, text, why) => {
    expect(() => checkIconSvg(text)).toThrow(InvalidInputError)
    expect(() => checkIconSvg(text)).toThrow(why)
  })
})

describe('a project’s icon', () => {
  let ctx: AppCtx
  let repoPath: string
  let projectId: string
  let restoreDataDir: () => void

  beforeEach(async () => {
    restoreDataDir = withTempDataDir()
    ctx = await makeTestCtx()
    repoPath = tmpRepo()
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@runcastle.dev', ...args], { cwd: repoPath })
    git('init', '-q', '-b', 'main')
    git('commit', '-q', '--allow-empty', '-m', 'first')
    projectId = seedProject(ctx, repoPath).id
    setRuntimeCtx(ctx)
  })
  afterEach(() => {
    clearRuntimeCtx()
    restoreDataDir()
    rmTemp(repoPath)
  })

  const project = () => getProjectById(ctx, projectId)!
  const iconEvents = () => listByProject(ctx, projectId, 0).filter((e) => e.type === 'project.icon_set')

  function chat(): SessionRow {
    const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: repoPath })
    markSessionLive(ctx, row.id, { ccSessionId: `cc-${row.id}` })
    return getSessionRow(ctx, row.id) as SessionRow
  }

  it('is saved by the project’s agent, listed with the project, and announced', async () => {
    toolSetProjectIcon(ctx, chat(), { svg: GOOD, drawnFrom: 'public/logo.png' })
    const [listed] = await createCallerFactory(appRouter)(ctx).project.list()
    expect(listed!.icon).toEqual({ svg: GOOD, drawnFrom: 'public/logo.png', letters: false })
    expect(iconEvents()).toHaveLength(1)
  })

  it('changes nothing when the drawing is refused', () => {
    expect(() => toolSetProjectIcon(ctx, chat(), { svg: svg('') })).toThrow(/draws nothing/)
    expect(project().icon).toBeUndefined()
    expect(iconEvents()).toHaveLength(0)
  })

  it('remembers that a project has no logo, and never drops an icon for it', () => {
    toolSetProjectIcon(ctx, chat(), {})
    expect(project().icon).toEqual({ svg: null, drawnFrom: null, letters: true })
    setProjectIcon(ctx, projectId, { svg: GOOD })
    expect(toolSetProjectIcon(ctx, chat(), {}).note).toMatch(/already has an icon/)
    expect(project().icon?.svg).toBe(GOOD)
  })

  it('goes to letters and back without losing the drawing', async () => {
    const caller = createCallerFactory(appRouter)(ctx)
    await expect(caller.project.showLetters({ projectId, letters: true })).rejects.toThrow(/no icon yet/)
    setProjectIcon(ctx, projectId, { svg: GOOD, drawnFrom: 'a.svg' })
    await caller.project.showLetters({ projectId, letters: true })
    expect(project().icon).toEqual({ svg: GOOD, drawnFrom: 'a.svg', letters: true })
    await caller.project.showLetters({ projectId, letters: false })
    expect(project().icon?.letters).toBe(false)
  })

  it('is the project chat’s tool alone, needs no permission, and stays out of what agents read', async () => {
    expect(toolsForAudience('project')).toContain('set_project_icon')
    for (const audience of ['chat', 'side', 'review'] as const) expect(toolsForAudience(audience)).not.toContain('set_project_icon')
    expect(RUNCASTLE_MCP_ALLOW_RULES).toContain('mcp__runcastle__set_project_icon')
    setProjectIcon(ctx, projectId, { svg: GOOD })
    const context = await toolGetProjectContext(ctx, chat(), { full: true })
    expect(JSON.stringify(context)).not.toContain('<svg')
  })

  it('is asked for once a day, until an agent has looked, and never in an empty repo', async () => {
    const day = 24 * 60 * 60 * 1000
    expect(await claimIconAsk(ctx, project(), 1_000)).toBe(false)
    mkdirSync(join(repoPath, 'src'))
    writeFileSync(join(repoPath, 'src', 'a.ts'), '')
    expect(await claimIconAsk(ctx, project(), 1_000)).toBe(true)
    expect(await claimIconAsk(ctx, project(), 2_000)).toBe(false)
    expect(await claimIconAsk(ctx, project(), 1_000 + day)).toBe(true)
    setProjectIcon(ctx, projectId, {})
    expect(await claimIconAsk(ctx, project(), 1_000 + 3 * day)).toBe(false)
  })

  it('keeps the drawing while the letters show', () => {
    setProjectIcon(ctx, projectId, { svg: GOOD })
    showProjectLetters(ctx, projectId, true)
    showProjectLetters(ctx, projectId, true)
    expect(iconEvents()).toHaveLength(2)
  })
})
