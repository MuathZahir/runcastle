import { useEffect } from 'react'
import { trpc } from '../../trpc'
import { useLivePoll } from '../../lib/live'
import { dropKeptFrame, keptFrames, shouldDropKept, useKeptFrameList, type FrameKeep } from '../../lib/kept-frame'

/**
 * Drops a parked drive frame once its drive ends or moves, so a hidden app
 * runs only while its drive is up (the-drive-keeps-your-place decision 1). It
 * sits above every project: the human may be in another project when the drive
 * stops.
 */
export function KeptFrameWatch() {
  useKeptFrameList()
  return (
    <>
      {keptFrames()
        .filter((f) => !f.held)
        .map((f) => (
          <WatchOne key={f.projectId} keep={f.keep} />
        ))}
    </>
  )
}

function WatchOne({ keep }: { keep: FrameKeep }) {
  const drive = trpc.feature.driveInfo.useQuery({ projectId: keep.projectId }, { refetchInterval: useLivePoll() }).data
  const gone = shouldDropKept(keep, drive)
  useEffect(() => {
    if (gone) dropKeptFrame(keep.projectId)
  }, [gone, keep.projectId])
  return null
}
