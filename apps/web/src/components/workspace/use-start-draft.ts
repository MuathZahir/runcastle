import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import type { SessionPurpose } from '@runcastle/core'
import type { FeatureFull, FeatureListItem } from '../../lib/api'
import { useLandOnChat } from '../../lib/land-on-chat'
import { applyOptimistic, edit } from '../../lib/optimistic'
import { trpc } from '../../trpc'

/**
 * A draft's Start (decision 7; clicks-respond-at-once decision 4): the page
 * reads as started and lands on the chat on the click, while the server cuts
 * the branch, commits the brief and activates the feature, and then the lead's
 * launch is chained after it — mirroring the New Feature form's
 * create-then-launch.
 *
 * A refused start puts the draft back, as the server still holds it, with the
 * toast. A refused launch leaves a started feature that never ran — the server
 * did start it — so its chat opens on Start with the refusal under it
 * (a-new-feature-waits-for-start decision 11), and the toast. One Start at a
 * time per feature: a second press while one is in flight does nothing.
 */
export interface StartDraft {
  /** Start the draft off `baseBranch`. */
  start: (baseBranch: string) => void
  /** A Start of this feature is in flight, launch included: the chat holds its own Start meanwhile. */
  starting: boolean
  /** The branch is still being cut: actions on the branch would be refused. */
  cutting: boolean
  /** Why the chained launch was refused, for the chat's Start. */
  refusal: string | undefined
  /** Resolves once this feature's Start in flight, if any, has finished. */
  settled: () => Promise<void>
}

/** The started state the server writes, applied to a feature row ahead of it. */
export function asStarted<T extends { status: string; baseBranch?: string | null; upNext?: boolean | null }>(
  row: T,
  baseBranch: string,
): T {
  return { ...row, status: 'active', baseBranch, upNext: false }
}

/**
 * A feature whose start after Accept is still running, as the page shows it: as
 * started, like one whose Start was just pressed (features-start-faster decision 1).
 */
export function startingShown(full: FeatureFull): FeatureFull {
  if (full.busy?.kind !== 'starting' || full.feature.status !== 'draft') return full
  return { ...full, feature: { ...full.feature, status: 'active', upNext: false } }
}

export function useStartDraft(
  featureId: string,
  opts: {
    /** How the lead launches, as the feature's level says (`startPurposeFor`). */
    purpose: SessionPurpose | undefined
    /** Refetch what the page reads once the lead is up. */
    refresh: () => Promise<unknown>
    report: (message: string) => void
  },
): StartDraft {
  const queryClient = useQueryClient()
  const land = useLandOnChat(featureId)
  const start = trpc.feature.start.useMutation({ onError: () => undefined })
  // Reported here, inline and as a toast; the handler keeps the global net quiet.
  const launch = trpc.feature.launchSession.useMutation({ onError: () => undefined })
  // The feature whose Start is in flight, and that Start. Keyed by feature:
  // the page is not remounted between features.
  const flight = useRef<{ featureId: string; done: Promise<void> } | null>(null)
  const [startingId, setStartingId] = useState<string | null>(null)
  const [cuttingId, setCuttingId] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<{ featureId: string; message: string } | null>(null)
  const latest = useRef(opts)
  latest.current = opts

  const startDraft = useCallback(
    (baseBranch: string) => {
      if (flight.current?.featureId === featureId) return
      const id = featureId
      setRefusal(null)
      setStartingId(id)
      setCuttingId(id)
      const change = applyOptimistic(queryClient, [
        edit<FeatureFull>([['feature', 'get'], { input: { id } }], (full) => ({
          ...full,
          feature: asStarted(full.feature, baseBranch),
          startFailed: null,
        })),
        edit<FeatureListItem[]>([['feature', 'list']], (rows) =>
          rows.map((row) => (row.id === id ? { ...asStarted(row, baseBranch), startFailed: null } : row)),
        ),
      ])
      land()
      const run = async () => {
        try {
          await start.mutateAsync({ featureId: id, baseBranch })
        } catch (e) {
          change.rollback()
          latest.current.report(e instanceof Error ? e.message : String(e))
          return
        } finally {
          setCuttingId(null)
          void change.settle()
          void queryClient.invalidateQueries({ queryKey: [['events']] })
        }
        const { purpose } = latest.current
        try {
          await launch.mutateAsync({ featureId: id, kind: 'chat', ...(purpose ? { purpose } : {}) })
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e)
          setRefusal({ featureId: id, message })
          latest.current.report(message)
          return
        }
        await latest.current.refresh()
      }
      const done = run().finally(() => {
        flight.current = null
        setStartingId(null)
      })
      flight.current = { featureId: id, done }
    },
    [featureId, queryClient, land, start, launch],
  )

  return {
    start: startDraft,
    starting: startingId === featureId,
    cutting: cuttingId === featureId,
    refusal: refusal?.featureId === featureId ? refusal.message : undefined,
    settled: async () => {
      if (flight.current?.featureId === featureId) await flight.current.done
    },
  }
}
