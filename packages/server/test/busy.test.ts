import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { listAfter } from '../src/services/events'
import { getFeatureFull } from '../src/services/features'
import { allCleanupsDone, busyOf, cleanupDone, cleanUpInBackground, resetBusyForTests, whileMerging } from '../src/services/busy'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/** A promise and the hand that settles it. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => undefined
  const wait = new Promise<void>((done) => {
    open = done
  })
  return { wait, open }
}

describe('what a merge is doing (merge-answers-right-away)', () => {
  let ctx: AppCtx
  let featureId: string
  let home: string
  let restoreDataDir: () => void

  beforeEach(async () => {
    home = tmpRepo()
    restoreDataDir = useDataDir(home)
    ctx = await makeTestCtx()
    featureId = seedFeature(ctx, seedProject(ctx).id, { status: 'active' }).id
    resetBusyForTests()
  })

  afterEach(() => {
    restoreDataDir()
    rmTemp(home)
  })

  it("shows on the feature's full read while it merges, so a reload still sees it (decision 2)", async () => {
    const g = gate()
    const merging = whileMerging(ctx, { featureId }, 'Getting ready…', async (step) => {
      step('Merging…')
      await g.wait
    })
    expect(getFeatureFull(ctx, featureId).busy).toEqual({ kind: 'merging', step: 'Merging…' })
    g.open()
    await merging
    expect(getFeatureFull(ctx, featureId).busy).toBeNull()
    expect(listAfter(ctx, featureId, 0).filter((e) => e.type === 'busy.changed').map((e) => e.message)).toEqual([
      'merging: Getting ready…',
      'merging: Merging…',
      'done',
    ])
  })

  it('answers before the cleanup finishes, and hands over from merging to cleaning with no gap (decisions 1, 3)', async () => {
    const g = gate()
    let cleaned = false
    await whileMerging(ctx, { featureId }, 'Merging…', async () => {
      void cleanUpInBackground(ctx, { featureId }, [
        {
          step: 'Removing workers…',
          run: async () => {
            await g.wait
            cleaned = true
          },
        },
      ])
    })
    expect(cleaned).toBe(false)
    expect(busyOf({ featureId })).toEqual({ kind: 'cleaning', step: 'Removing workers…' })
    g.open()
    await cleanupDone({ featureId })
    expect(cleaned).toBe(true)
    expect(busyOf({ featureId })).toBeNull()
  })

  it('runs every step in order, a failed one reported on the timeline and the next still run (decision 4)', async () => {
    const ran: string[] = []
    await cleanUpInBackground(ctx, { featureId }, [
      { step: 'one', run: () => void ran.push('one') },
      {
        step: 'two',
        run: () => {
          throw new Error('locked')
        },
      },
      { step: 'three', run: async () => void ran.push('three') },
    ])
    expect(ran).toEqual(['one', 'three'])
    const failed = listAfter(ctx, featureId, 0).filter((e) => e.type === 'cleanup.failed')
    expect(failed.map((e) => e.message)).toEqual(['two failed after the merge: locked'])
    expect(busyOf({ featureId })).toBeNull()
  })

  it('runs a second cleanup for the same feature after the first, never alongside it', async () => {
    const g = gate()
    const order: string[] = []
    void cleanUpInBackground(ctx, { featureId }, [
      {
        step: 'first',
        run: async () => {
          await g.wait
          order.push('first')
        },
      },
    ])
    void cleanUpInBackground(ctx, { featureId }, [{ step: 'second', run: () => void order.push('second') }])
    g.open()
    await allCleanupsDone()
    expect(order).toEqual(['first', 'second'])
  })
})
