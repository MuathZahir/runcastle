import { Button, Dialog, DialogFooter, DialogHeader, StatusDot } from '../../ui'
import { Tooltip } from '../../ui/tooltip'
import type { StatusTone } from '../../ui'
import { IconStop } from '../../icons'
import type { FeatureStatus, FeatureStatusKind } from '../../lib/feature-ui/status-line'

/** Shape first, hue confirms (DESIGN.md principle 3) — one tone per status. */
const STATUS_TONE: Record<FeatureStatusKind, StatusTone> = {
  needsYou: 'warning',
  working: 'live',
  limit: 'neutral',
  idle: 'neutral',
  merged: 'success',
  shelf: 'neutral',
}

/**
 * The feature's status, quiet, beside the title in the page's one header row
 * (a-simpler-feature-top-bar decision 2): a dot and two or three words —
 * "Needs you", "Ready to test", "Working", "Waiting for the usage limit ·
 * resumes 14:05", "Idle", "Merged". The agent's
 * longer line is the hover tip, never on the bar. When the status points at
 * something (the question, the review package), clicking it goes there
 * (decision 10); the others are plain text.
 *
 * Facts are text (DESIGN.md principle 2): no pill, no box.
 */
export function FeatureStatusLine({
  status,
  onOpen,
  onOpenThread,
}: {
  status: FeatureStatus
  /** Go to what the status refers to; absent, the status is plain text. */
  onOpen?: () => void
  /** The older wiring: open the chat the question waits in. */
  onOpenThread?: (threadId: string) => void
}) {
  const threadId = status.threadId
  const open = onOpen ?? (threadId && onOpenThread ? () => onOpenThread(threadId) : undefined)
  const words = (
    <>
      <StatusDot tone={STATUS_TONE[status.kind]} />
      {/* On a bar down to the status's dot (`PageTopbar` with `actionsGiveWay`, below 440px) the words hide whole rather than show a sliver. */}
      <span className="min-w-0 truncate @max-[440px]/topbar:sr-only">{status.label}</span>
    </>
  )
  return (
    <p className="m-0 flex min-w-0 items-center text-sm text-text-secondary" role="status">
      {open ? (
        <Tooltip label={status.why} side="bottom" align="start">
          <button
            type="button"
            className="-mx-1.5 flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover hover:text-text"
            onClick={open}
          >
            {words}
          </button>
        </Tooltip>
      ) : (
        <Tooltip label={status.why} side="bottom" align="start">
          <span className="flex min-w-0 items-center gap-2" {...(status.why ? { tabIndex: 0 } : {})}>
            {words}
          </span>
        </Tooltip>
      )}
    </p>
  )
}

/**
 * Stop asks once (decision 23): it ends the lead's turn and every working
 * worker's (burns-become-workers decision 15) — they stay where they are —
 * and nothing new starts until the human replies.
 */
export function StopAgentDialog({
  open,
  busy = false,
  onStop,
  onClose,
}: {
  open: boolean
  busy?: boolean
  onStop: () => void
  onClose: () => void
}) {
  return (
    <Dialog open={open} onClose={onClose} size="sm" label="Stop the agent?">
      <DialogHeader
        title="Stop the agent?"
        description="The agent and its workers stop where they are — you can still open each one — and nothing new starts until you reply to the agent."
      />
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Keep going
        </Button>
        <Button
          variant="danger"
          icon={<IconStop />}
          disabled={busy}
          onClick={() => {
            onClose()
            onStop()
          }}
        >
          Stop
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
