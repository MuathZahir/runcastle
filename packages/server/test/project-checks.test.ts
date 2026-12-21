import { describe, expect, it } from 'vitest'
import type { Feature } from '@runcastle/core'
import { renderSystemPrompt } from '../src/launcher/artifacts'
import { projectChecksSection } from '../src/workers/project-checks'
import { hostWorkerBriefing, type HostWorkerPlace } from '../src/workers/worker'

/**
 * leads-and-the-orchestrator-work-in-parallel decision 4: a project's test
 * commands and its known failures reach the lead and its build workers in their
 * opening briefing, not only the Review worker.
 */

const feature: Feature = {
  id: 'feat_abc',
  projectId: 'proj_1',
  slug: 'dark-mode',
  title: 'Dark mode',
  oneLiner: 'a dark theme',
  branch: 'feature/dark-mode',
  status: 'active',
  createdAt: 0,
}

const ownFolder: HostWorkerPlace = {
  placement: 'own-folder',
  folder: '/wt/w1',
  featureBranch: 'feature/dark-mode',
  branch: 'worker/w1',
  port: null,
  previewUrl: null,
}

const brief = { label: 'Header', kind: 'on-its-own' as const, goal: 'Build the header.', doneWhen: 'It renders.' }

describe("the project's checks in a briefing", () => {
  it('shows nothing when the project records neither', () => {
    expect(projectChecksSection({}, 'lead')).toEqual([])
    expect(renderSystemPrompt(feature, 'chat')).not.toContain("## This project's checks")
  })

  it("puts the commands and the known failures in the lead's briefing", () => {
    const prompt = renderSystemPrompt(feature, 'chat', undefined, undefined, false, {
      verifyCommands: 'bun run typecheck && bun run test',
      knownFailures: 'test/flaky.test.ts > times out',
    })
    expect(prompt).toContain("## This project's checks")
    expect(prompt).toContain('bun run typecheck && bun run test')
    expect(prompt).toContain('which you run once before the review')
    expect(prompt).toContain('test/flaky.test.ts > times out')
    expect(prompt.indexOf("## This project's checks")).toBeLessThan(prompt.indexOf('## Your task'))
  })

  it("puts them in a build worker's briefing, telling it the lead runs them whole", () => {
    const text = hostWorkerBriefing(brief, ownFolder, { verifyCommands: 'make check', knownFailures: 'lint: old warning' })
    expect(text).toContain('make check')
    expect(text).toContain('your lead runs them whole')
    expect(text).toContain('lint: old warning')
  })

  it("masks a value a command assigns", () => {
    const text = projectChecksSection({ verifyCommands: 'API_KEY=sk-live-123456 bun test' }, 'lead').join('\n')
    expect(text).not.toContain('sk-live-123456')
  })

  it("tells a worker in its own folder that the setup command prepared it, when one is set", () => {
    expect(hostWorkerBriefing(brief, ownFolder, { setupCommand: 'bun install' })).toContain('setup command prepared this folder')
    expect(hostWorkerBriefing(brief, ownFolder)).toContain('no installed packages or local env files')
  })
})
