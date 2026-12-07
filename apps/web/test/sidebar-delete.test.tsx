// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const deleteMutation = vi.hoisted(() => ({
  onSuccess: undefined as undefined | ((result: unknown, variables: { featureId: string }) => void),
}))

vi.mock('../src/trpc', () => ({
  trpc: {
    useUtils: () => ({ feature: { list: { invalidate: vi.fn() }, get: { invalidate: vi.fn() } } }),
    useQueries: () => [],
    events: { listByProject: { useQuery: () => ({ data: undefined }) } },
    feature: {
      testDrive: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      list: { useQuery: () => ({ data: [], isLoading: false }) },
      archive: { useMutation: () => ({ mutate: vi.fn() }) },
      moveToEpic: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      unarchive: { useMutation: () => ({ mutate: vi.fn() }) },
      delete: {
        useMutation: (options: typeof deleteMutation) => {
          deleteMutation.onSuccess = options.onSuccess
          return { isPending: false, mutate: vi.fn() }
        },
      },
    },
    project: {
      prep: { useQuery: () => ({ data: { pendingKeys: [], findings: [] } }) },
      list: { useQuery: () => ({ data: [{ id: 'project-1', name: 'Project' }] }) },
    },
    // The feature rows' nested workers (workers-nest-under-their-feature).
    worker: {
      listLive: { useQuery: () => ({ data: [] }) },
      list: { useQuery: () => ({ data: undefined }) },
      startUnassigned: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    projectNotes: { openCount: { useQuery: () => ({ data: 0 }) } },
    thread: {
      waitingQuestions: { useQuery: () => ({ data: [] }) },
      list: { useQuery: () => ({ data: [] }) },
      // The sidebar thread rows' Rename (threads-in-the-sidebar decision 5).
      rename: { useMutation: () => ({ mutate: () => {} }) },
      // epic lifecycle (close-and-delete-epics; an-epic-has-its-own-branch)
      complete: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      reopen: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      archive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      unarchive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      mergeToMain: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      dismissCloseOffer: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
    },
  },
}))

import { Sidebar } from '../src/components/Sidebar'
import { ToastProvider } from '../src/lib/toast'
import type { ProjectNavApi } from '../src/lib/use-project-nav'

const nav: ProjectNavApi = {
  projects: [{ id: 'project-1', name: 'Project', repoPath: '/repo', position: 0 }],
  loading: false,
  doctorError: null,
  recheckDoctor: vi.fn(),
  view: 'project',
  currentProjectId: 'project-1',
  currentProject: { id: 'project-1', name: 'Project', repoPath: '/repo', position: 0 },
  goHome: vi.fn(),
  enterProject: vi.fn(),
  showOpen: vi.fn(),
  cancelOpen: vi.fn(),
}

describe('Sidebar delete navigation', () => {
  afterEach(cleanup)

  it('leaves a feature route after the selected feature is deleted', () => {
    const onSelect = vi.fn()
    const onSelectProject = vi.fn()

    render(
      <ToastProvider>
        <Sidebar
          projectId="project-1"
          nav={nav}
          view="feature"
          selectedFeatureId="feat_deleted"
          onSelect={onSelect}
          onSelectProject={onSelectProject}
          onNewChat={() => {}}
        />
      </ToastProvider>,
    )

    act(() => deleteMutation.onSuccess?.({}, { featureId: 'feat_deleted' }))

    expect(onSelect).toHaveBeenCalledWith(null)
    expect(onSelectProject).toHaveBeenCalledOnce()
  })
})
