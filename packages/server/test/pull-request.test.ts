import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { Feature, Project, SessionRow } from '@runcastle/core'
import { reviewShotPath, reviewWalkthroughPath, featureWorktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { simpleGit, type SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { projects, pullRequests, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow } from '../src/launcher/sessions'
import { allCleanupsDone, busyOf, resetBusyForTests } from '../src/services/busy'
import { claimEpicBranch, EPIC_MERGE_REFUSED, EPIC_MERGED_TO_MAIN, forgetOffMain, projectChatPlace } from '../src/services/epic-branch'
import { THREAD_COMPLETED } from '../src/services/epic-close'
import { listByProject } from '../src/services/events'
import { createFeature, getFeatureFull } from '../src/services/features'
import { __resetTestDriveState } from '../src/services/git'
import { mergeFeatureFlow } from '../src/services/merge'
import { openProject } from '../src/services/projects'
import {
  check,
  choicesOf,
  PULL_REQUEST_CLOSED,
  PULL_REQUEST_MERGED,
  PULL_REQUEST_OPENED,
  PULL_REQUEST_UPDATED,
  resetPullRequestsForTests,
  support,
  watchPullRequests,
  watchRunning,
} from '../src/services/pull-request'
import { appendSaw } from '../src/services/review-saw'
import { writeEpicName } from '../src/threads/epic-name'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { listThreads } from '../src/threads/read'
import { appendThreadEvent, type AgentHost } from '../src/threads/types'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedHostReview, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'

/**
 * Pull requests in place of a local merge
 * (docs/features/open-a-pull-request-instead-of-merging), against a real temp
 * repo whose origin reads as a GitHub address and is rewritten to a bare repo
 * on disk, with a stand-in `gh` on the path. Nothing here reaches a network.
 */

/** The stand-in `gh`: `auth status`, `pr create` and `api graphql`, driven by files in `GH_FAKE_DIR`. */
const FAKE_GH = `#!/usr/bin/env bun
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const dir = process.env.GH_FAKE_DIR
const args = process.argv.slice(2)
const at = (flag) => args[args.indexOf(flag) + 1]
const read = (name, otherwise) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : otherwise)
const record = { args }
if (args[0] === 'pr' && args[1] === 'create') record.body = readFileSync(at('--body-file'), 'utf8')
appendFileSync(join(dir, 'calls.jsonl'), JSON.stringify(record) + '\\n')
if (args[0] === 'auth') {
  if (existsSync(join(dir, 'signed-out'))) {
    console.error('You are not logged into any GitHub hosts.')
    process.exit(1)
  }
  process.exit(0)
}
if (args[0] === 'pr' && args[1] === 'create') {
  if (existsSync(join(dir, 'fail-create'))) {
    console.error('pull request create failed: GraphQL: No commits between base and head')
    process.exit(1)
  }
  const states = read('states.json', {})
  const number = Object.keys(states).length + 7
  states[number] = { state: 'OPEN', mergeSha: null }
  writeFileSync(join(dir, 'states.json'), JSON.stringify(states))
  console.log('https://github.com/' + at('--repo') + '/pull/' + number)
  process.exit(0)
}
if (args[0] === 'api' && args[1] === 'graphql') {
  const states = read('states.json', {})
  const query = args.find((a) => a.startsWith('query='))
  const repository = {}
  for (const m of query.matchAll(/pr(\\d+): pullRequest/g)) {
    const s = states[m[1]]
    repository['pr' + m[1]] = s ? { number: Number(m[1]), state: s.state, mergeCommit: s.mergeSha ? { oid: s.mergeSha } : null } : null
  }
  console.log(JSON.stringify({ data: { repository } }))
  process.exit(0)
}
console.error('unknown command: ' + args.join(' '))
process.exit(2)
`

const GITHUB_URL = 'https://github.com/acme/billing.git'

let ctx: AppCtx
let host: AgentHost
let repoPath: string
let origin: string
let ghDir: string
let g: SimpleGit
let project: Project
let restoreDataDir: () => void
let pathBefore: string | undefined
const temps: string[] = []

const temp = (): string => {
  const dir = tmpRepo()
  temps.push(dir)
  return dir
}

/** A repo on `base` with one commit, its origin a bare repo behind a GitHub address, opened as a project. */
async function setUp(base: string): Promise<void> {
  repoPath = temp()
  origin = temp()
  await simpleGit(origin).init(['--bare', '-b', base])
  g = simpleGit(repoPath)
  await g.init(['-b', base])
  await g.addConfig('user.email', 'test@runcastle.dev')
  await g.addConfig('user.name', 'Runcastle Test')
  await g.addConfig('core.autocrlf', 'false')
  await g.addRemote('origin', GITHUB_URL)
  await g.addConfig(`url.${origin}.insteadOf`, GITHUB_URL)
  writeFileSync(join(repoPath, 'README.md'), 'base\n')
  await g.add(['README.md'])
  await g.commit('initial commit')
  await g.push(['origin', base])
  project = await openProject(ctx, repoPath)
}

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  __resetTestDriveState()
  forgetOffMain()
  resetPullRequestsForTests()
  resetBusyForTests()
  ctx = await makeTestCtx()
  host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
  setRuntimeCtx(ctx)
  ghDir = temp()
  const bin = temp()
  writeFileSync(join(bin, 'gh'), FAKE_GH)
  chmodSync(join(bin, 'gh'), 0o755)
  pathBefore = process.env.PATH
  process.env.PATH = `${bin}${delimiter}${pathBefore ?? ''}`
  process.env.GH_FAKE_DIR = ghDir
  await setUp('main')
})

afterEach(async () => {
  await allCleanupsDone()
  resetPullRequestsForTests()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  clearRuntimeCtx()
  __resetTestDriveState()
  process.env.PATH = pathBefore
  delete process.env.GH_FAKE_DIR
  restoreDataDir()
  for (const dir of temps.splice(0)) rmTemp(dir)
})

const caller = () => createCallerFactory(appRouter)(ctx)
const row = (id: string) => getSessionRow(ctx, id) as SessionRow
const entry = (id: string) => listThreads(ctx, { projectId: project.id }).find((t) => t.id === id)
const eventsOf = (type: string) => listByProject(ctx, project.id).filter((e) => e.type === type)
const sha = async (ref: string, path = repoPath) => (await simpleGit(path).revparse([ref])).trim()
const remoteSha = (ref: string) => sha(ref, origin)
const requests = () => ctx.db.select().from(pullRequests).all()
const ghCalls = (): { args: string[]; body?: string }[] =>
  existsSync(join(ghDir, 'calls.jsonl'))
    ? readFileSync(join(ghDir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { args: string[]; body?: string })
    : []
const isAncestor = (a: string, b: string, path = repoPath) =>
  simpleGit(path).raw(['merge-base', '--is-ancestor', a, b]).then(() => true, () => false)

async function commitIn(path: string, file: string, body: string): Promise<void> {
  mkdirSync(join(path, file, '..'), { recursive: true })
  writeFileSync(join(path, file), body)
  await simpleGit(path).add([file])
  await simpleGit(path).commit(`add ${file}`)
}

/** A feature with no epic and one commit of work. */
async function loneFeature(title = 'Export CSV'): Promise<Feature> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: `${title} for everyone` })
  await commitIn(featureWorktreeDir(project.id, feature), 'export.txt', `${title}\n`)
  return feature
}

/** A finished review of the feature that kept two pictures and a walkthrough. */
function reviewed(feature: Feature): string {
  const session = seedHostReview(ctx, feature, featureWorktreeDir(project.id, feature), 'handed-back')
  ctx.db.update(workers).set({ handbackSummary: 'All good.' }).where(eq(workers.id, session.id)).run()
  appendSaw(session.id, { kind: 'shot', at: 1, caption: 'The export button', image: 'shot-1.png' })
  appendSaw(session.id, { kind: 'shot', at: 2, caption: 'The file it made', image: 'shot-2.png' })
  writeFileSync(reviewShotPath(session.id, 'shot-1.png'), 'png one')
  writeFileSync(reviewShotPath(session.id, 'shot-2.png'), 'png two')
  writeFileSync(reviewWalkthroughPath(session.id), 'webm')
  return session.id
}

async function epicWithFolder(name: string): Promise<{ e: SessionRow; branch: string; folder: string }> {
  const created = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  appendThreadEvent(created.id, { type: 'prompt', id: `p-${created.id}`, text: `work for ${name}`, source: 'human' })
  writeEpicName(created.id, name)
  const branch = await claimEpicBranch(ctx, project, created.id)
  await projectChatPlace(ctx, project, row(created.id))
  return { e: row(created.id), branch, folder: row(created.id).worktreePath }
}

/** A feature of the epic, built and merged into the epic's branch on this machine. */
async function epicFeature(e: SessionRow, title: string, file: string): Promise<Feature> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: title, chat: { threadId: e.id } })
  await commitIn(featureWorktreeDir(project.id, feature), file, `${title}\n`)
  await mergeFeatureFlow(ctx, feature.id)
  await allCleanupsDone()
  return feature
}

/** What GitHub's merge button does: the branch into the base on the remote, as a merge commit or squashed. */
async function mergeOnGitHub(number: number, branch: string, base: string, how: 'merge' | 'squash' = 'merge'): Promise<string> {
  const clone = temp()
  const c = simpleGit(clone)
  await simpleGit().clone(origin, clone)
  await c.addConfig('user.email', 'github@example.com')
  await c.addConfig('user.name', 'GitHub')
  await c.checkout(base)
  if (how === 'merge') await c.raw(['merge', '--no-ff', '-m', `Merge pull request #${number}`, `origin/${branch}`])
  else {
    await c.raw(['merge', '--squash', `origin/${branch}`])
    await c.commit(`Squashed #${number}`)
  }
  await c.push(['origin', base])
  const mergeSha = (await c.revparse(['HEAD'])).trim()
  setState(number, 'MERGED', mergeSha)
  return mergeSha
}

function setState(number: number, state: 'OPEN' | 'CLOSED' | 'MERGED', mergeSha: string | null = null): void {
  const file = join(ghDir, 'states.json')
  const states = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  states[String(number)] = { state, mergeSha }
  writeFileSync(file, JSON.stringify(states))
}

const posix = process.platform === 'win32' ? describe.skip : describe

posix('whether the option is offered', () => {
  it('is offered for a GitHub origin with gh signed in', async () => {
    expect(await caller().pullRequest.support({ projectId: project.id })).toEqual({ ok: true, repo: 'acme/billing', reason: null })
  })

  it('is not offered when gh is signed out, and does not throw', async () => {
    writeFileSync(join(ghDir, 'signed-out'), '')
    expect(await support(project)).toEqual({ ok: false, repo: 'acme/billing', reason: 'signed-out' })
  })

  it('is not offered when gh is not installed', async () => {
    process.env.PATH = '/usr/bin:/bin'
    const there = await support(project)
    // A machine with a real gh in /usr/bin answers signed in or out; either way it did not throw.
    expect(there.repo).toBe('acme/billing')
    if (!existsSync('/usr/bin/gh') && !existsSync('/bin/gh')) expect(there).toMatchObject({ ok: false, reason: 'no-gh' })
  })

  it('is not offered when the origin is not on GitHub', async () => {
    await g.remote(['set-url', 'origin', 'https://gitlab.com/acme/billing.git'])
    expect(await support(project)).toEqual({ ok: false, repo: null, reason: 'no-github-remote' })
  })
})

posix('a feature with no epic', () => {
  it('proposes the request from its review, with the real base and the pictures', async () => {
    const feature = await loneFeature()
    const pass = reviewed(feature)

    const p = await caller().pullRequest.propose({ target: { kind: 'feature', featureId: feature.id } })

    expect(p).toMatchObject({
      branch: feature.branch,
      base: 'main',
      repo: 'acme/billing',
      title: 'Export CSV',
      shots: 2,
      video: true,
      firstMedia: true,
      mediaFolder: feature.slug,
      mediaDefault: false,
      creditDefault: true,
      featureIds: [feature.id],
    })
    const link = `https://github.com/acme/billing/blob/runcastle-media/${feature.slug}/shot-1.png?raw=true`
    expect(p.body).toContain(link)
    expect(p.pictures[link]).toContain(pass)
    // Proposing pushes nothing.
    expect(await simpleGit(origin).branch()).toMatchObject({ all: ['main'] })
  })

  it('opens it without pictures: the branch pushed, gh called once, the row stored, the choices remembered', async () => {
    const feature = await loneFeature()
    reviewed(feature)

    const view = await caller().pullRequest.open({
      target: { kind: 'feature', featureId: feature.id },
      title: 'Export CSV',
      body: 'What it does\n',
      media: false,
      credit: false,
    })

    expect(view).toMatchObject({ number: 7, url: 'https://github.com/acme/billing/pull/7', state: 'open', base: 'main', unpushed: 0, completes: false })
    expect(await remoteSha(feature.branch)).toBe(await sha(feature.branch))
    expect((await simpleGit(origin).branch()).all).not.toContain('runcastle-media')
    const create = ghCalls().filter((c) => c.args[1] === 'create')
    expect(create).toHaveLength(1)
    expect(create[0]?.args).toEqual(expect.arrayContaining(['--repo', 'acme/billing', '--base', 'main', '--head', feature.branch, '--title', 'Export CSV']))
    expect(create[0]?.body).toBe('What it does\n')
    expect(requests()).toMatchObject([{ kind: 'feature', targetId: feature.id, number: 7, state: 'open', mediaFolder: null, pushedSha: await sha(feature.branch) }])
    expect(choicesOf(ctx, project.id)).toEqual({ media: false, credit: false })
    expect(eventsOf(PULL_REQUEST_OPENED)).toHaveLength(1)
    expect(busyOf({ featureId: feature.id })).toBeNull()
    // The feature's page reads it with the rest of its state.
    expect((await getFeatureFull(ctx, feature.id)).pullRequest).toMatchObject({ number: 7, state: 'open', unpushed: 0 })
  })

  it('opens it with pictures: the media branch is made on the remote, and no checkout moves', async () => {
    const feature = await loneFeature()
    reviewed(feature)
    const p = await caller().pullRequest.propose({ target: { kind: 'feature', featureId: feature.id } })

    await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: p.title, body: p.body, media: true, credit: true, mediaFolder: p.mediaFolder })

    const o = simpleGit(origin)
    const files = (await o.raw(['ls-tree', '-r', '--name-only', 'runcastle-media'])).trim().split('\n')
    expect(files).toEqual([`${feature.slug}/shot-1.png`, `${feature.slug}/shot-2.png`, `${feature.slug}/walkthrough.webm`])
    expect(await o.raw(['show', `runcastle-media:${feature.slug}/shot-2.png`])).toBe('png two')
    expect((await g.branchLocal()).all).not.toContain('runcastle-media')
    expect((await g.status()).current).toBe('main')
    expect((await g.status()).isClean()).toBe(true)
    expect(requests()[0]?.mediaFolder).toBe(feature.slug)
    expect(choicesOf(ctx, project.id)).toEqual({ media: true, credit: true })
  })

  it('adds a second folder on top of the media branch the remote already has', async () => {
    const first = await loneFeature('Export CSV')
    reviewed(first)
    const a = await caller().pullRequest.propose({ target: { kind: 'feature', featureId: first.id } })
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: first.id }, title: a.title, body: a.body, media: true, credit: true, mediaFolder: a.mediaFolder })
    const tipBefore = await remoteSha('runcastle-media')
    // Another machine's view: this one forgets the tip it kept.
    await g.raw(['update-ref', '-d', 'refs/runcastle/media'])

    const second = await loneFeature('Import CSV')
    reviewed(second)
    const b = await caller().pullRequest.propose({ target: { kind: 'feature', featureId: second.id } })
    expect(b.firstMedia).toBe(false)
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: second.id }, title: b.title, body: b.body, media: true, credit: true, mediaFolder: b.mediaFolder })

    const o = simpleGit(origin)
    expect((await o.raw(['ls-tree', '--name-only', 'runcastle-media'])).trim().split('\n')).toEqual([first.slug, second.slug])
    expect((await o.raw(['rev-parse', 'runcastle-media^'])).trim()).toBe(tipBefore)
  }, 20_000)

  it('records nothing when gh fails, and says why in its words', async () => {
    const feature = await loneFeature()
    writeFileSync(join(ghDir, 'fail-create'), '')

    await expect(
      caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true }),
    ).rejects.toThrow(/No commits between base and head/)

    expect(requests()).toEqual([])
    expect(eventsOf(PULL_REQUEST_OPENED)).toEqual([])
    expect(busyOf({ featureId: feature.id })).toBeNull()
    expect((await getFeatureFull(ctx, feature.id)).pullRequest).toBeNull()
  })

  it('refuses the merge on this machine while the request is open, and a second request', async () => {
    const feature = await loneFeature()
    const target = { kind: 'feature' as const, featureId: feature.id }
    await caller().pullRequest.open({ target, title: 'Export CSV', body: 'b', media: false, credit: true })

    await expect(caller().feature.merge({ featureId: feature.id })).rejects.toThrow(/Pull request #7 is open for this work/)
    await expect(mergeFeatureFlow(ctx, feature.id, { by: 'sess_orchestrator' })).rejects.toThrow(/Pull request #7 is open/)
    await expect(caller().pullRequest.propose({ target })).rejects.toThrow(/open for this work already/)
    expect(await sha('main')).toBe(await remoteSha('main'))
  })

  it('counts the commits not pushed yet, and pushes them on Update', async () => {
    const feature = await loneFeature()
    const view = await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    const folder = featureWorktreeDir(project.id, feature)
    await commitIn(folder, 'more.txt', 'more\n')
    await commitIn(folder, 'again.txt', 'again\n')

    expect((await getFeatureFull(ctx, feature.id)).pullRequest?.unpushed).toBe(2)
    // Nothing is pushed until the click.
    expect(await remoteSha(feature.branch)).not.toBe(await sha(feature.branch))

    const after = await caller().pullRequest.update({ id: view.id })

    expect(after.unpushed).toBe(0)
    expect(await remoteSha(feature.branch)).toBe(await sha(feature.branch))
    expect(requests()[0]?.pushedSha).toBe(await sha(feature.branch))
    expect(eventsOf(PULL_REQUEST_UPDATED).map((e) => (e.data as { commits: number }).commits)).toEqual([3]) // the two, and the review summary's own
  })

  it('ships the feature when the request is found merged, and brings main down', async () => {
    const feature = await loneFeature()
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    const merged = await mergeOnGitHub(7, feature.branch, 'main')

    const res = await caller().pullRequest.check({ projectId: project.id })
    await allCleanupsDone()

    expect(res).toMatchObject({ checked: 1, closed: [] })
    expect(res.merged).toHaveLength(1)
    // One gh call for the check.
    expect(ghCalls().filter((c) => c.args[0] === 'api')).toHaveLength(1)
    expect(await isAncestor(merged, 'main')).toBe(true)
    expect(readFileSync(join(repoPath, 'export.txt'), 'utf8')).toBe('Export CSV\n')
    const full = await getFeatureFull(ctx, feature.id)
    expect(full.feature.status).toBe('shipped')
    expect(full.pullRequest).toMatchObject({ number: 7, state: 'merged' })
    expect(eventsOf('feature.shipped').map((e) => e.data)).toMatchObject([{ base: 'main', sha: merged, pullRequest: { number: 7 } }])
    expect(eventsOf(PULL_REQUEST_MERGED)).toHaveLength(1)
    expect(existsSync(featureWorktreeDir(project.id, feature))).toBe(false)
  }, 20_000)

  it('carries the review summary inside the request, so main here ends exactly at origin after a merge or a squash', async () => {
    for (const how of ['merge', 'squash'] as const) {
      const feature = await loneFeature(how === 'merge' ? 'Export CSV' : 'Import CSV')
      const folder = featureWorktreeDir(project.id, feature)
      const brief = `docs/features/${feature.slug}/brief.md`
      // The human's uncommitted edit to another file stays as it is.
      writeFileSync(join(folder, 'draft.txt'), 'mine\n')
      const view = await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: feature.title, body: 'b', media: false, credit: true })

      expect(await simpleGit(origin).raw(['show', `${feature.branch}:${brief}`])).toContain('## Review summary')
      expect(await remoteSha(feature.branch)).toBe(await sha(feature.branch))
      expect(view.unpushed).toBe(0)
      expect(readFileSync(join(folder, 'draft.txt'), 'utf8')).toBe('mine\n')
      expect((await simpleGit(folder).status()).not_added).toEqual(['draft.txt'])
      // A second click with nothing new pushes nothing and commits nothing.
      const before = await sha(feature.branch)
      await caller().pullRequest.update({ id: view.id })
      expect(await sha(feature.branch)).toBe(before)

      const merged = await mergeOnGitHub(view.number, feature.branch, 'main', how)
      await check(ctx, project.id)
      await allCleanupsDone()

      expect(await sha('main')).toBe(merged)
      expect(await sha('main')).toBe(await remoteSha('main'))
      const text = await g.raw(['show', `main:${brief}`])
      expect(text.match(/^## Review summary$/gm)).toHaveLength(1)
      expect(eventsOf('feature.shipped').at(-1)?.data).toMatchObject({ outcome: brief, reviewSummary: expect.stringContaining('## Review summary') })
    }
  }, 40_000)

  it('pushes the summary again with newer commits on Update', async () => {
    const feature = await loneFeature()
    const folder = featureWorktreeDir(project.id, feature)
    const view = await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    await commitIn(folder, 'more.txt', 'more\n')
    await caller().pullRequest.update({ id: view.id })
    const text = await simpleGit(origin).raw(['show', `${feature.branch}:docs/features/${feature.slug}/brief.md`])
    expect(text.match(/^## Review summary$/gm)).toHaveLength(1)
    expect(await remoteSha(feature.branch)).toBe(await sha(feature.branch))
  })

  it('gives the merge back when the request is closed without merging', async () => {
    const feature = await loneFeature()
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    setState(7, 'CLOSED')

    const res = await check(ctx, project.id)

    expect(res.closed).toHaveLength(1)
    expect(requests()[0]).toMatchObject({ state: 'closed' })
    expect(eventsOf(PULL_REQUEST_CLOSED)).toHaveLength(1)
    expect((await getFeatureFull(ctx, feature.id)).pullRequest).toMatchObject({ state: 'closed' })
    const local = await caller().feature.merge({ featureId: feature.id })
    await allCleanupsDone()
    expect(local).toMatchObject({ ok: true })
    expect((await getFeatureFull(ctx, feature.id)).feature.status).toBe('shipped')
    // The summary the request carried is replaced, not doubled.
    const text = await g.raw(['show', `main:docs/features/${feature.slug}/brief.md`])
    expect(text.match(/^## Review summary$/gm)).toHaveLength(1)
    expect((await g.status()).isClean()).toBe(true)
  }, 20_000)

  it('leaves a request that is still open alone', async () => {
    const feature = await loneFeature()
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    expect(await check(ctx, project.id)).toEqual({ checked: 1, merged: [], closed: [] })
    expect(requests()[0]?.state).toBe('open')
  })
})

posix('a base that is not named main', () => {
  it('opens into master and brings master down when it merges', async () => {
    await setUp('master')
    const feature = await loneFeature()
    const target = { kind: 'feature' as const, featureId: feature.id }

    expect((await caller().pullRequest.propose({ target })).base).toBe('master')
    const view = await caller().pullRequest.open({ target, title: 'Export CSV', body: 'b', media: false, credit: true })
    expect(view.base).toBe('master')
    expect(ghCalls().find((c) => c.args[1] === 'create')?.args).toEqual(expect.arrayContaining(['--base', 'master']))

    const merged = await mergeOnGitHub(7, feature.branch, 'master')
    await check(ctx, project.id)
    await allCleanupsDone()

    expect(await isAncestor(merged, 'master')).toBe(true)
    expect(eventsOf('feature.shipped').map((e) => e.data)).toMatchObject([{ base: 'master' }])
  }, 20_000)

  it("says the epic's real base on its page", async () => {
    await setUp('master')
    const { e } = await epicWithFolder('Billing')
    expect(entry(e.id)?.baseBranch).toBe('master')
  })
})

posix('an epic', () => {
  it('covers the features merged into its branch, and refuses the merge to main while the request is open', async () => {
    const { e, branch } = await epicWithFolder('Billing')
    const a = await epicFeature(e, 'Export CSV', 'export.txt')
    const b = await epicFeature(e, 'Import CSV', 'import.txt')
    reviewed(a)
    const target = { kind: 'epic' as const, threadId: e.id, completes: false }

    const p = await caller().pullRequest.propose({ target })

    expect(p).toMatchObject({ branch, base: 'main', title: 'Billing: Export CSV, Import CSV', shots: 2 })
    expect([...p.featureIds].sort()).toEqual([a.id, b.id].sort())
    expect(p.body).toContain('<details>')
    expect(p.body).toContain(`/blob/runcastle-media/billing/${a.slug}/shot-1.png?raw=true`)
    expect(entry(e.id)?.baseBranch).toBe('main')

    await caller().pullRequest.open({ target, title: p.title, body: p.body, media: true, credit: true, mediaFolder: p.mediaFolder })

    expect((await simpleGit(origin).raw(['ls-tree', '-r', '--name-only', 'runcastle-media'])).trim().split('\n')).toContain(`billing/${a.slug}/shot-1.png`)
    expect(await remoteSha(branch)).toBe(await sha(branch))
    expect(entry(e.id)?.pullRequest).toMatchObject({ number: 7, state: 'open', unpushed: 0, completes: false })
    await expect(caller().thread.mergeToMain({ threadId: e.id })).rejects.toThrow(/Pull request #7 is open/)
    await expect(caller().thread.complete({ threadIds: [e.id] })).rejects.toThrow(/Pull request #7 is open/)
    // A feature of an epic gets no request of its own.
    const c = await createFeature(ctx, { projectId: project.id, title: 'Third', oneLiner: 't', chat: { threadId: e.id } })
    await expect(caller().pullRequest.propose({ target: { kind: 'feature', featureId: c.id } })).rejects.toThrow(/opened from the epic/)
  }, 30_000)

  it('records a squash merge as merged to main, and brings main back into its branch at once', async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await epicFeature(e, 'Export CSV', 'export.txt')
    const target = { kind: 'epic' as const, threadId: e.id, completes: false }
    await caller().pullRequest.open({ target, title: 'Billing', body: 'b', media: false, credit: true })
    const merged = await mergeOnGitHub(7, branch, 'main', 'squash')

    await check(ctx, project.id)
    await allCleanupsDone()

    expect(eventsOf(EPIC_MERGED_TO_MAIN).map((ev) => ev.data)).toMatchObject([{ sessionId: e.id, branch, target: 'main', sha: merged, pullRequest: { number: 7 } }])
    expect(eventsOf(EPIC_MERGE_REFUSED)).toEqual([])
    expect(await sha('main')).toBe(merged)
    expect(await isAncestor(merged, branch)).toBe(true)
    expect((await simpleGit(folder).status()).isClean()).toBe(true)
    // The epic stays open, with nothing off main, and the local merge is back.
    expect(row(e.id).closedAt).toBeUndefined()
    expect(entry(e.id)).toMatchObject({ featuresOffMain: 0, pullRequest: { state: 'merged' } })
    // A second request covers only what came after.
    const later = await epicFeature(e, 'Import CSV', 'import.txt')
    expect((await caller().pullRequest.propose({ target })).featureIds).toEqual([later.id])
  }, 30_000)

  it('closes the epic when a request opened from Complete merges', async () => {
    const { e, branch, folder } = await epicWithFolder('Billing')
    await epicFeature(e, 'Export CSV', 'export.txt')
    const view = await caller().pullRequest.open({ target: { kind: 'epic', threadId: e.id, completes: true }, title: 'Billing', body: 'b', media: false, credit: true })
    expect(view.completes).toBe(true)
    await mergeOnGitHub(7, branch, 'main')

    await check(ctx, project.id)
    await allCleanupsDone()

    expect(eventsOf(EPIC_MERGED_TO_MAIN)).toHaveLength(1)
    expect(eventsOf(THREAD_COMPLETED)).toHaveLength(1)
    expect(row(e.id).closedAt).toBeTypeOf('number')
    expect((await g.branchLocal()).all).not.toContain(branch)
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(repoPath, 'export.txt'), 'utf8')).toBe('Export CSV\n')
  }, 30_000)
})

posix("the branch the work really merges into (a-pull-request-targets-the-epic-s-real-branch)", () => {
  /** A `dev` branch off main, here and on the remote unless `local`. */
  const devBranch = async (local = false) => {
    await g.branch(['dev', 'main'])
    if (!local) await g.push(['origin', 'dev'])
  }
  const openEpic = (e: SessionRow) =>
    caller().pullRequest.open({ target: { kind: 'epic', threadId: e.id, completes: false }, title: 'Billing', body: 'b', media: false, credit: true })

  it("opens an epic's request against its own target, and names it", async () => {
    await devBranch()
    const { e, branch } = await epicWithFolder('Billing')
    await epicFeature(e, 'Export CSV', 'export.txt')
    await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })

    expect(entry(e.id)?.baseBranch).toBe('dev')
    expect((await caller().pullRequest.propose({ target: { kind: 'epic', threadId: e.id, completes: false } })).base).toBe('dev')
    const view = await openEpic(e)
    expect(view.base).toBe('dev')
    expect(ghCalls().find((c) => c.args[1] === 'create')?.args).toEqual(expect.arrayContaining(['--base', 'dev', '--head', branch]))
  }, 30_000)

  it("holds the epic's target while its request is open", async () => {
    await devBranch()
    const { e } = await epicWithFolder('Billing')
    await epicFeature(e, 'Export CSV', 'export.txt')
    await openEpic(e)

    await expect(caller().thread.setTarget({ threadId: e.id, branch: 'dev' })).rejects.toThrow('Pull request #7 is open into main. Close it on GitHub to change where this epic merges.')
    expect(entry(e.id)?.baseBranch).toBe('main')
  }, 30_000)

  it('refuses a target that is gone, and one only on this machine, before pushing anything', async () => {
    await devBranch(true)
    const { e, branch } = await epicWithFolder('Billing')
    await epicFeature(e, 'Export CSV', 'export.txt')
    await caller().thread.setTarget({ threadId: e.id, branch: 'dev' })

    await expect(openEpic(e)).rejects.toThrow('dev is only on this machine, not on GitHub, so a pull request cannot be opened against it. Push dev first.')
    expect(ghCalls().filter((c) => c.args[1] === 'create')).toEqual([])
    await expect(remoteSha(branch)).rejects.toThrow()

    await g.deleteLocalBranch('dev', true)
    expect(entry(e.id)).toMatchObject({ baseBranch: 'dev', baseBranchGone: true })
    await expect(caller().pullRequest.propose({ target: { kind: 'epic', threadId: e.id, completes: false } })).rejects.toThrow('dev no longer exists. Choose where this epic merges first.')
  }, 30_000)

  it("opens a quick feature's request against the branch it was cut from", async () => {
    await devBranch()
    ctx.db.update(projects).set({ sessionBranch: 'dev' }).where(eq(projects.id, project.id)).run()
    const feature = await loneFeature()
    expect(feature.baseBranch).toBe('dev')

    const view = await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    expect(view.base).toBe('dev')
    expect(ghCalls().find((c) => c.args[1] === 'create')?.args).toEqual(expect.arrayContaining(['--base', 'dev']))
  }, 30_000)
})

posix('the watch', () => {
  it('runs its timer only while a request is open', async () => {
    const stop = watchPullRequests(ctx)
    expect(watchRunning()).toBe(false)
    const feature = await loneFeature()
    await caller().pullRequest.open({ target: { kind: 'feature', featureId: feature.id }, title: 'Export CSV', body: 'b', media: false, credit: true })
    expect(watchRunning()).toBe(true)

    setState(7, 'CLOSED')
    const { sweep } = await import('../src/services/pull-request')
    await sweep(ctx)

    expect(requests()[0]?.state).toBe('closed')
    expect(watchRunning()).toBe(false)
    stop()
  })
})
