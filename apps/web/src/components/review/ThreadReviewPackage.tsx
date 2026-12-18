import { useContext } from 'react'
import type { FeatureSummary } from '@runcastle/core'
import { ThreadCardsContext } from '../design/ThreadCards'
import { FeatureLinksContext } from '../chat/thread/FeatureCardItems'
import { ReviewPackageItem } from './ReviewPackageItem'

/**
 * What "Drive this" on a package in a thread does (ready-hands-you-what-to-test
 * decision 12). On the feature's own page it starts or switches the drive and
 * opens the drive view; in another chat (an orchestrator's) it opens the
 * feature, where its drive starts. Undefined when neither is reachable.
 */
export function usePackageDrive(featureId: string | undefined): ((file: string) => void) | undefined {
  const page = useContext(ThreadCardsContext)
  const links = useContext(FeatureLinksContext)
  if (page?.onDriveScenario && (!featureId || featureId === page.featureId)) return page.onDriveScenario
  if (featureId && links) return () => links.openFeature(featureId)
  return undefined
}

/** A review package in a thread, with its "Drive this" wired; `older` when the same package was posted again below; under a `summary` when it closes a finished feature. */
export function ThreadReviewPackage({
  ticketId,
  featureId,
  older,
  summary,
}: {
  ticketId: string
  featureId?: string
  older?: boolean
  summary?: FeatureSummary
}) {
  const onDrive = usePackageDrive(featureId)
  return <ReviewPackageItem ticketId={ticketId} older={older} onDrive={onDrive} {...(summary ? { summary } : {})} />
}
