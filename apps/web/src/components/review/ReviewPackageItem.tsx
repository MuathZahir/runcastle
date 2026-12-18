import { useState } from 'react'
import type { FeatureSummary, ReviewPackage } from '@runcastle/core'
import { useReviewArtifacts, useReviewPackage } from '../../lib/reviews'
import { EvidenceStage } from './EvidenceStage'
import { ReviewPackageCard, ReviewPackageOlderLine, ReviewStrip } from './ReviewPackageCard'
import { FeatureSummaryCard } from '../summary/FeatureSummary'
import { ReviewPackagePage } from './ReviewPackagePage'

/** The page with its real walkthrough: the pass's recording on the stage it plays on elsewhere. */
function OpenPackage({ pack, onClose, onDrive }: { pack: ReviewPackage; onClose: () => void; onDrive?: (file: string) => void }) {
  const artifacts = useReviewArtifacts(pack.featureId, pack.hasWalkthrough)
  const recording = artifacts.data?.find((row) => row.ticketId === pack.ticketId && row.videoUrl)
  return (
    <ReviewPackagePage
      pack={pack}
      onClose={onClose}
      onDrive={onDrive}
      walkthrough={recording && <EvidenceStage featureId={pack.featureId} recordings={[recording]} notes={[]} readonly />}
    />
  )
}

/** A package opened from outside a chat, by the ticket it belongs to. */
export function ReviewPackageDialog({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const { data } = useReviewPackage(ticketId)
  return data ? <OpenPackage pack={data} onClose={onClose} /> : null
}

/**
 * A package in a thread. Nothing shows until it reads, and nothing if its pass is
 * gone. An `older` copy, one posted again further down, is a single line. With a
 * `summary`, the package is the lower half of the finished feature's one card,
 * and the summary stands alone when the pass is gone.
 */
export function ReviewPackageItem({
  ticketId,
  older = false,
  summary,
  onDrive,
}: {
  ticketId: string
  older?: boolean
  summary?: FeatureSummary
  onDrive?: (file: string) => void
}) {
  const { data, isPending } = useReviewPackage(ticketId)
  const [open, setOpen] = useState(false)
  if (summary) {
    if (isPending) return null
    return (
      <>
        <FeatureSummaryCard summary={summary}>
          {data && (
            <div className="border-t border-border">
              <ReviewStrip pack={data} onOpen={() => setOpen(true)} onDrive={onDrive} />
            </div>
          )}
        </FeatureSummaryCard>
        {open && data && <OpenPackage pack={data} onClose={() => setOpen(false)} onDrive={onDrive} />}
      </>
    )
  }
  if (!data) return null
  return (
    <>
      {older ? <ReviewPackageOlderLine onOpen={() => setOpen(true)} /> : <ReviewPackageCard pack={data} onOpen={() => setOpen(true)} onDrive={onDrive} />}
      {open && <OpenPackage pack={data} onClose={() => setOpen(false)} onDrive={onDrive} />}
    </>
  )
}
