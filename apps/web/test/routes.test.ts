import { describe, expect, it } from 'vitest'
import {
  addressedView, featureViewOf,
  insideProject,
  locationFor,
  parsePath,
  pathFor,
  projectIdOf,
  samePage,
  type AppLocation,
} from '../src/lib/routes'

/**
 * Ticket 1 / decision 1 — the URL is a projection of the navigation state
 * machine, so the codec is a pure function pair and is tested as one: no DOM,
 * no history, no react. What the DOM tier covers instead is the *history*
 * behaviour built on top (`test/history-sync.test.tsx`).
 */

const LOCATIONS: AppLocation[] = [
  { kind: 'home' },
  { kind: 'home', questions: true },
  { kind: 'project', projectId: 'proj_a' },
  { kind: 'questions', projectId: 'proj_a' },
  { kind: 'chat', projectId: 'proj_a' },
  { kind: 'conversations', projectId: 'proj_a' },
  { kind: 'features', projectId: 'proj_a' },
  { kind: 'features', projectId: 'proj_a', shelf: 'shipped' },
  { kind: 'features', projectId: 'proj_a', shelf: 'archived' },
  { kind: 'features', projectId: 'proj_a', epicId: 'th_9' },
  { kind: 'features', projectId: 'proj_a', shelf: 'shipped', epicId: 'th_9' },
  { kind: 'feature', projectId: 'proj_a', featureSlug: 'flow-redesign-shell' },
  { kind: 'feature', projectId: 'proj_a', featureSlug: 'flow-redesign-shell', view: 'chat' },
  { kind: 'feature', projectId: 'proj_a', featureSlug: 'flow-redesign-shell', view: 'details' },
]

describe('pathFor', () => {
  it('gives every location a canonical path', () => {
    expect(LOCATIONS.map(pathFor)).toEqual([
      '/',
      '/questions',
      '/p/proj_a',
      '/p/proj_a/questions',
      '/p/proj_a/chat',
      '/p/proj_a/conversations',
      '/p/proj_a/features',
      '/p/proj_a/features/shipped',
      '/p/proj_a/features/archived',
      '/p/proj_a/features/backlog/th_9',
      '/p/proj_a/features/shipped/th_9',
      '/p/proj_a/f/flow-redesign-shell',
      '/p/proj_a/f/flow-redesign-shell/chat',
      '/p/proj_a/f/flow-redesign-shell/details',
    ])
  })

  it('escapes ids and slugs, so a path never has an extra segment in it', () => {
    expect(pathFor({ kind: 'feature', projectId: 'a/b', featureSlug: 'c d' })).toBe(
      '/p/a%2Fb/f/c%20d',
    )
  })
})

describe('parsePath', () => {
  it('round-trips every location', () => {
    for (const location of LOCATIONS) {
      expect(parsePath(pathFor(location))).toEqual(location)
    }
  })

  // The Preparation page is gone (the-orchestrator-prepares-the-project
  // decision 13): a saved link to it opens the project home.
  it('reads a saved link to the retired Preparation page as the project home', () => {
    expect(parsePath('/p/proj_a/prepare')).toEqual({ kind: 'project', projectId: 'proj_a' })
    expect(insideProject(parsePath('/p/proj_a/prepare'), 'proj_a')).toBeNull()
  })

  it("reads the retired Tickets tab's path, the retired body and a hand-typed work as the feature's Work", () => {
    const work = { kind: 'feature', projectId: 'proj_a', featureSlug: 'flow-redesign-shell', namesWork: true }
    expect(parsePath('/p/proj_a/f/flow-redesign-shell/tickets')).toEqual(work)
    expect(parsePath('/p/proj_a/f/flow-redesign-shell/body')).toEqual(work)
    expect(parsePath('/p/proj_a/f/flow-redesign-shell/work')).toEqual(work)
  })

  // the-feature-s-right-panel decision 15: Review's findings are the review ticket's row.
  it('lands the retired Review address on Tickets', () => {
    expect(parsePath('/p/proj_a/f/flow-redesign-shell/review')).toEqual({
      kind: 'feature',
      projectId: 'proj_a',
      featureSlug: 'flow-redesign-shell',
      namesWork: true,
    })
  })

  // epics-hold-their-own-work decisions 2, 5: Back and a reload keep the shelf and the epic.
  it('reads the All features page with its shelf and epic, Backlog being the bare path', () => {
    expect(parsePath('/p/proj_a/features/backlog')).toEqual({ kind: 'features', projectId: 'proj_a' })
    expect(pathFor({ kind: 'features', projectId: 'proj_a', shelf: 'backlog' })).toBe('/p/proj_a/features')
    expect(parsePath('/p/proj_a/features/shipped/th%2F9')).toEqual({
      kind: 'features',
      projectId: 'proj_a',
      shelf: 'shipped',
      epicId: 'th/9',
    })
    expect(pathFor({ kind: 'features', projectId: 'proj_a', shelf: 'shipped', epicId: 'th/9' })).toBe(
      '/p/proj_a/features/shipped/th%2F9',
    )
  })

  it('knows no other shelf and no deeper path under All features', () => {
    expect(parsePath('/p/proj_a/features/drafts')).toBeNull()
    expect(parsePath('/p/proj_a/features/shipped/th_9/more')).toBeNull()
  })

  it('gives the questions page its own entry, apart from the page it opened over', () => {
    expect(samePage({ kind: 'home' }, { kind: 'home', questions: true })).toBe(false)
    expect(samePage({ kind: 'home', questions: true }, { kind: 'home', questions: true })).toBe(true)
    expect(samePage({ kind: 'project', projectId: 'p1' }, { kind: 'questions', projectId: 'p1' })).toBe(false)
    expect(parsePath('/questions/more')).toBeNull()
    expect(insideProject({ kind: 'questions', projectId: 'p1' }, 'p1')).toEqual({ kind: 'questions', projectId: 'p1' })
  })

  it('takes one shelf to another as the same page', () => {
    expect(
      samePage({ kind: 'features', projectId: 'p1' }, { kind: 'features', projectId: 'p1', shelf: 'archived' }),
    ).toBe(true)
    expect(samePage({ kind: 'features', projectId: 'p1' }, { kind: 'conversations', projectId: 'p1' })).toBe(false)
  })

  // A bare path restores the remembered view on landing; these must not.
  it('lands an address that names Work on Work, and leaves a bare one to what is remembered', () => {
    const at = (path: string) => {
      const location = parsePath(path)
      return location?.kind === 'feature' ? addressedView(location) : null
    }
    expect(at('/p/proj_a/f/slug/review')).toBe('work')
    expect(at('/p/proj_a/f/slug/work')).toBe('work')
    expect(at('/p/proj_a/f/slug/details')).toBe('details')
    expect(at('/p/proj_a/f/slug')).toBeUndefined()
  })

  // building-starts-without-a-plan-approval decision 6: the Plan tab and the
  // preview folded into it are gone; their docs are read in Details.
  it('reads the retired plan and preview addresses as the feature’s Details', () => {
    for (const retired of ['plan', 'preview']) {
      expect(parsePath(`/p/proj_a/f/flow-redesign-shell/${retired}`)).toEqual({
        kind: 'feature',
        projectId: 'proj_a',
        featureSlug: 'flow-redesign-shell',
        view: 'details',
      })
    }
  })

  // design-mode: the tabs became the panel. The old Overview link was the bare
  // path, which shows Work, the body's successor; the old Chat link is the chat alone.
  it('lands the old Overview and Chat links on Work and on the chat alone', () => {
    const feature = parsePath('/p/proj_a/f/slug')
    expect(feature && feature.kind === 'feature' && featureViewOf(feature)).toBe('work')
    const chat = parsePath('/p/proj_a/f/slug/chat')
    expect(chat && chat.kind === 'feature' && featureViewOf(chat)).toBe('chat')
  })

  it('names every panel view but Work by its own segment', () => {
    for (const view of ['design', 'drive', 'details'] as const) {
      expect(parsePath(`/p/proj_a/f/slug/${view}`)).toEqual({
        kind: 'feature',
        projectId: 'proj_a',
        featureSlug: 'slug',
        view,
      })
    }
  })

  it('round-trips ids and slugs that needed escaping', () => {
    const location: AppLocation = { kind: 'feature', projectId: 'a/b', featureSlug: 'c d' }
    expect(parsePath(pathFor(location))).toEqual(location)
  })

  it('reads the retired map address as unknown', () => {
    expect(parsePath('/p/proj_a/map')).toBeNull()
    expect(parsePath('/p/proj_a/map/checkout')).toBeNull()
  })

  it('reads a trailing slash as the same place', () => {
    expect(parsePath('/p/proj_a/')).toEqual({ kind: 'project', projectId: 'proj_a' })
    expect(parsePath('')).toEqual({ kind: 'home' })
  })

  it('has no opinion about a path this app does not own', () => {
    expect(parsePath('/projects/proj_a')).toBeNull()
    expect(parsePath('/p')).toBeNull()
    expect(parsePath('/p/proj_a/settings')).toBeNull()
    expect(parsePath('/p/proj_a/f')).toBeNull()
    expect(parsePath('/p/proj_a/f/slug/extra')).toBeNull()
    expect(parsePath('/p/proj_a/f/slug/board')).toBeNull()
    expect(parsePath('/p/proj_a/f/slug/chat/more')).toBeNull()
  })

  it('treats a malformed escape as an unknown path rather than throwing', () => {
    expect(parsePath('/p/%E0%A4%A')).toBeNull()
  })
})

describe('projectIdOf', () => {
  it('names the project a location is inside, and nothing for the home', () => {
    expect(projectIdOf({ kind: 'home' })).toBeNull()
    expect(projectIdOf({ kind: 'chat', projectId: 'proj_a' })).toBe('proj_a')
  })
})

describe('insideProject', () => {
  it('names the place inside the project it was asked about', () => {
    expect(insideProject({ kind: 'chat', projectId: 'p1' }, 'p1')).toEqual({
      kind: 'chat',
      projectId: 'p1',
    })
    expect(
      insideProject({ kind: 'feature', projectId: 'p1', featureSlug: 'a' }, 'p1')?.kind,
    ).toBe('feature')
    expect(insideProject({ kind: 'features', projectId: 'p1', shelf: 'shipped' }, 'p1')).toEqual({
      kind: 'features',
      projectId: 'p1',
      shelf: 'shipped',
    })
  })

  it('has nothing to say about a bare project path — where to land is undecided', () => {
    expect(insideProject({ kind: 'project', projectId: 'p1' }, 'p1')).toBeNull()
  })

  it('has nothing to say about the home, another project, or an unknown path', () => {
    expect(insideProject({ kind: 'home' }, 'p1')).toBeNull()
    expect(insideProject({ kind: 'chat', projectId: 'p2' }, 'p1')).toBeNull()
    expect(insideProject(null, 'p1')).toBeNull()
  })
})

describe('locationFor', () => {
  const base = { projectId: 'proj_a', projectSelected: false, featureSlug: null }

  it('follows the same precedence as the workspace body', () => {
    expect(locationFor({ ...base, projectSelected: true, featureSlug: 'x' })).toEqual({
      kind: 'chat',
      projectId: 'proj_a',
    })
    expect(locationFor({ ...base, featureSlug: 'x' })).toEqual({
      kind: 'feature',
      projectId: 'proj_a',
      featureSlug: 'x',
    })
  })

  it('names the questions page over everything else', () => {
    expect(
      locationFor({ ...base, projectSelected: true, featureSlug: 'x', allFeatures: { shelf: 'backlog', epicId: null }, questions: true }),
    ).toEqual({ kind: 'questions', projectId: 'proj_a' })
  })

  it('names the Conversations page, under the project selection only', () => {
    expect(locationFor({ ...base, projectSelected: true, conversations: true })).toEqual({
      kind: 'conversations',
      projectId: 'proj_a',
    })
    expect(locationFor({ ...base, conversations: true, featureSlug: 'x' }).kind).toBe('feature')
  })

  it('names the All features page over everything else, its shelf and epic with it', () => {
    expect(
      locationFor({ ...base, projectSelected: true, featureSlug: 'x', allFeatures: { shelf: 'backlog', epicId: null } }),
    ).toEqual({ kind: 'features', projectId: 'proj_a' })
    expect(locationFor({ ...base, allFeatures: { shelf: 'shipped', epicId: 'th_9' } })).toEqual({
      kind: 'features',
      projectId: 'proj_a',
      shelf: 'shipped',
      epicId: 'th_9',
    })
    expect(locationFor({ ...base, featureSlug: 'x', allFeatures: null }).kind).toBe('feature')
  })

  it("carries the selected feature's view, and none for Work", () => {
    const feature = { kind: 'feature', projectId: 'proj_a', featureSlug: 'x' }
    expect(locationFor({ ...base, featureSlug: 'x', featureView: 'work' })).toEqual(feature)
    expect(locationFor({ ...base, featureSlug: 'x', featureView: 'chat' })).toEqual({
      ...feature,
      view: 'chat',
    })
    expect(locationFor({ ...base, featureSlug: 'x', featureView: 'design' })).toEqual({
      ...feature,
      view: 'design',
    })
    // A view is the feature's; the project chat and preparation have none.
    expect(locationFor({ ...base, projectSelected: true, featureSlug: 'x', featureView: 'chat' })).toEqual({
      kind: 'chat',
      projectId: 'proj_a',
    })
  })

  it('is the project home when nothing inside it is selected', () => {
    expect(locationFor(base)).toEqual({ kind: 'project', projectId: 'proj_a' })
  })
})
