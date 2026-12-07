import { describe, expect, it } from 'vitest'
import { featureCheckWords, withPullRequest } from '../src/components/workspace/FeaturePullRequest'
import type { FeatureStatus } from '../src/lib/feature-ui/status-line'

const pr = { number: 131, url: 'https://github.com/acme/billing/pull/131', unpushed: 0 }

describe('a feature whose pull request is open', () => {
  it('says so in place of Idle', () => {
    const s = withPullRequest({ kind: 'idle', label: 'Idle' }, pr, 'feature/x', 'master', false)
    expect(s.label).toBe('Pull request #131 open')
    expect(s.why).toContain('into master')
    expect(s.why).toContain('ships when it merges')
  })

  it('counts the commits not pushed yet', () => {
    const s = withPullRequest({ kind: 'idle', label: 'Idle' }, { ...pr, unpushed: 2 }, 'feature/x', 'main', false)
    expect(s.label).toBe('Pull request #131 open · 2 not pushed')
  })

  it('takes Ready to test’s place and keeps its Start test drive', () => {
    const ready: FeatureStatus = { kind: 'needsYou', label: 'Ready to test', primary: 'testDriveStart', threadId: 't1', lands: 'package' }
    const s = withPullRequest(ready, pr, 'feature/x', 'main', true)
    expect(s.label).toBe('Pull request #131 open')
    expect(s.primary).toBe('testDriveStart')
    expect(s.threadId).toBeUndefined()
  })

  it('gives way to a question, to work and to the usage limit', () => {
    const asked: FeatureStatus = { kind: 'needsYou', label: 'Needs you', why: 'which colour?' }
    expect(withPullRequest(asked, pr, 'feature/x', 'main', false)).toBe(asked)
    const working: FeatureStatus = { kind: 'working', label: 'Working' }
    expect(withPullRequest(working, pr, 'feature/x', 'main', true)).toBe(working)
  })

  it('is untouched with no open request', () => {
    const idle: FeatureStatus = { kind: 'idle', label: 'Idle' }
    expect(withPullRequest(idle, null, 'feature/x', 'main', false)).toBe(idle)
  })

  it('words what Check now found', () => {
    expect(featureCheckWords('merged', 131, 'Export as CSV', 'prod')).toBe('Pull request #131 merged into prod: Export as CSV is shipped')
    expect(featureCheckWords('closed', 131, 'Export as CSV', 'prod')).toBe('Pull request #131 was closed without merging')
    expect(featureCheckWords('open', 131, 'Export as CSV', 'prod')).toBe('Pull request #131 is still open')
  })
})
