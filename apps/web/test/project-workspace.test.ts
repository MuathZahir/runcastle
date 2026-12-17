import { describe, expect, it } from 'vitest'
import { matchesProjectChat, projectSessionState, workspaceView } from '../src/lib/project-workspace'
import type { ProjectSession } from '../src/lib/api'

/**
 * The project workspace's swap rules and its chrome (decision 20). The rail
 * gains one row that is not a feature, and everything downstream of selecting it
 * — which body renders, whether the Inspector exists, what the chrome promises
 * about where commits go — is decided here.
 */

const session = (status: 'launching' | 'live' | 'ended'): ProjectSession =>
  ({ id: 'sess_1', projectId: 'proj_1', kind: 'project', status, worktreePath: '/w' }) as ProjectSession

/** Nothing selected — the resting case every test varies. */
const state = (over: Partial<Parameters<typeof workspaceView>[0]> = {}) => ({
  projectSelected: false,
  selectedFeatureId: null,
  ...over,
})

describe('workspaceView', () => {
  it('swaps to the project workspace when the pinned row is selected', () => {
    expect(workspaceView(state({ projectSelected: true, selectedFeatureId: 'f1' }))).toBe('project')
  })

  // Selecting any feature must restore the feature workspace — the pinned row is
  // a selection, not a mode you have to leave.
  it('restores the feature workspace once a feature is selected', () => {
    expect(workspaceView(state({ selectedFeatureId: 'f1' }))).toBe('feature')
  })

  /**
   * Nothing selected is the project home, which a new project opens on Start the
   * project (the-orchestrator-prepares-the-project decision 1): whether to
   * prepare is the Orchestrator's call, so no state yields a Preparation view.
   */
  it('falls back to the project home with neither selected', () => {
    expect(workspaceView(state())).toBe('project')
  })

  // epics-hold-their-own-work decision 2: the page fills the body over the project row and the feature.
  it('gives the body to the All features page when it is open', () => {
    const page = { shelf: 'backlog', epicId: null }
    expect(workspaceView(state({ allFeatures: page, projectSelected: true, selectedFeatureId: 'f1' }))).toBe('features')
  })

  // one-queue-for-every-waiting-question: "a full page. Not an overlay" — it takes the body over everything else.
  it('gives the body to the questions page when it is open', () => {
    const page = { shelf: 'backlog', epicId: null }
    expect(workspaceView(state({ questions: true, allFeatures: page, projectSelected: true, selectedFeatureId: 'f1' }))).toBe('questions')
  })
})

describe('matchesProjectChat', () => {
  it('answers to the words an idea is brought in by', () => {
    for (const q of ['orchestrator', 'talk', 'ask', 'chat', 'project chat', 'conversation', 'idea', 'discuss'])
      expect(matchesProjectChat(q)).toBe(true)
  })

  it('stays out of the way of unrelated queries', () => {
    expect(matchesProjectChat('merge')).toBe(false)
    expect(matchesProjectChat('baseline')).toBe(false)
  })

  // Decision 12 — the palette opens on its whole hand.
  it('shows on an empty query', () => {
    expect(matchesProjectChat('')).toBe(true)
  })
})

describe('projectSessionState', () => {
  it('reads the polled session row, including while it launches', () => {
    expect(projectSessionState(null)).toBe('none')
    expect(projectSessionState(undefined)).toBe('none')
    expect(projectSessionState(session('launching'))).toBe('launching')
    expect(projectSessionState(session('live'))).toBe('live')
  })

  // The row is the single source of truth: a session ended from anywhere stops
  // showing a live indicator on the pinned row.
  it('never reads an ended session as live', () => {
    expect(projectSessionState(session('ended'))).toBe('none')
  })
})

