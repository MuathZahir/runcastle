import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hostGatesReviewBriefing } from '../src/workers/review'
import { BROWSER_RULE } from '../src/workers/browser-rule'
import { WAIT_RULE } from '../src/workers/wait-rule'
import { type HostWorkerPlace, hostWorkerBriefing } from '../src/workers/worker'

/**
 * Leads and workers never sleep on a fixed timer, and run only the tests for
 * what they changed (agents-test-and-wait-without-wasting-time decisions 1, 2, 6).
 */
const place: HostWorkerPlace = {
  placement: 'own-folder',
  folder: '/repo-w',
  featureBranch: 'feature/x',
  branch: 'worker/x',
  port: null,
  previewUrl: null,
}
const skill = readFileSync(join(import.meta.dirname, '../../skills/packs/runcastle/skills/feature/SKILL.md'), 'utf8')

describe('the waiting rule', () => {
  it("every build worker's briefing carries it", () => {
    for (const kind of ['on-its-own', 'with-you', 'unassigned'] as const) {
      expect(hostWorkerBriefing({ label: 'Rename', kind, goal: 'g', doneWhen: 'd' }, place)).toContain(`- ${WAIT_RULE}\n`)
    }
  })

  it("the lead's skill holds the same words, plus ending the turn to wait for a worker", () => {
    expect(skill).toContain(`${WAIT_RULE} When you wait for a worker, end your turn: its hand-back wakes you.`)
  })

  it("the lead's skill runs the full checks once, before the review", () => {
    expect(skill).toContain('While building, run the typecheck and only the tests for what you changed.')
    expect(skill).toContain("Run the project's full checks once, before the review, and again only after a fix that changed code.")
  })

  it('the browser rule reaches leads and build workers in the same words', () => {
    expect(skill).toContain(BROWSER_RULE)
    expect(hostWorkerBriefing({ label: 'Rename', kind: 'on-its-own', goal: 'g', doneWhen: 'd' }, place)).toContain(`- ${BROWSER_RULE}\n`)
  })

  it("a review worker's briefing is left alone", () => {
    expect(hostGatesReviewBriefing({ label: 'Review', featureBranch: 'feature/x' }, '/repo')).not.toContain(WAIT_RULE)
  })
})
