import { describe, expect, it } from 'vitest'
import { gitCause } from '../src/util/failure-line'

describe('gitCause', () => {
  it('is what git says went wrong first, not what it gave up on after', () => {
    expect(
      gitCause([
        "Preparing worktree (new branch 'feature/x')",
        "fatal: cannot lock ref 'refs/heads/feature/x': no space left on device",
        'fatal: ref updates aborted by hook',
      ]),
    ).toBe("cannot lock ref 'refs/heads/feature/x': no space left on device")
  })

  it('is nothing when no line is git’s', () => {
    expect(gitCause(['no runtime', ''])).toBeUndefined()
  })
})
