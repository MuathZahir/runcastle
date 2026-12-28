import { trpc } from '../../trpc'
import { reviewToolGaps } from '../../lib/first-run'
import { useToast } from '../../lib/toast'
import { Checklist, ChecklistRow, CommandLine } from '../Checklist'

/**
 * The two tools a review needs to drive the app and record its video —
 * agent-browser and ffmpeg — listed on the first-project screen when this host
 * lacks one or has too old a one, with how to install or update it. A warning,
 * never a gate: nothing here stops the user opening a project, and with both
 * installed and current it renders nothing.
 *
 * It reads the same doctor report the wizard does (one cached query), whose
 * rows come from the very probe a review runs before a drive.
 */
export function ReviewToolsNotice() {
  const doctor = trpc.setup.doctor.useQuery(undefined, { refetchOnWindowFocus: false })
  const toast = useToast()
  const gaps = reviewToolGaps(doctor.data?.results ?? [])
  if (gaps.length === 0) return null

  return (
    <section className="mt-10" aria-label="For review videos">
      <h2 className="text-sm font-medium text-text">For review videos (optional)</h2>
      <p className="mt-1 mb-3 text-xs text-text-secondary">
        {gaps.every((gap) => gap.outdated)
          ? 'Reviews drive your app in a browser and record a video of it. Update this any time.'
          : 'Reviews drive your app in a browser and record a video of it. Without these, they only read the code. Install them any time, then restart runcastle.'}
      </p>
      <Checklist>
        {gaps.map((gap) => (
          <ChecklistRow
            key={gap.id}
            label={gap.label}
            status={gap.status}
            detail={gap.detail}
            ok={false}
            // The command is long: on its own line under the text, never in the
            // narrow action column, where it squeezed the row into a strip.
            below={
              gap.fix && (
                <div className="col-span-2 col-start-2 min-w-0">
                  <CommandLine
                    command={gap.fix}
                    onCopy={() => {
                      void navigator.clipboard?.writeText(gap.fix ?? '')
                      toast.push('copied', 'info')
                    }}
                  />
                </div>
              )
            }
          />
        ))}
      </Checklist>
    </section>
  )
}
