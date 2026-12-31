import type { BlockRef, DependencyRef } from '@runcastle/core'
import type { FeatureFull } from '../../lib/api'
import { dependencyState } from '../../lib/feature-ui'
import { useToast } from '../../lib/toast'
import { IconBranch } from '../../icons'
import { PropertyList, cx, type PropertyItem, type StatusTone } from '../../ui'
import { copyText } from '../workspace/copy-text'

function stateTone(d: DependencyRef): StatusTone {
  if (d.satisfied) return 'success'
  return d.status === 'archived' || d.status === 'draft' ? 'neutral' : 'accent'
}

/**
 * The feature's facts at the top of Details (the-feature-s-right-panel
 * decision 9): what the views' old page header carried and the page's header
 * row does not. The branch (a click copies it), when it started or merged,
 * the features on either side of it, each with its state, and for a quick
 * feature the chat that started it ("Where this started",
 * new-work-finds-its-own-home decision 6), which `onOpenThread` opens.
 */
export function FeatureFacts({
  feature,
  when,
  dependsOn,
  blocks,
  onOpenThread,
}: {
  feature: FeatureFull['feature']
  /** "Started 1d ago", "Merged 3h ago". */
  when: { label: string; value: string }
  dependsOn: DependencyRef[]
  blocks: BlockRef[]
  /** Opens a project chat: the "Where this started" link. Without it the row reads as plain text. */
  onOpenThread?: (threadId: string) => void
}) {
  const toast = useToast()
  const items: PropertyItem[] = [
    {
      label: 'Branch',
      leading: <IconBranch />,
      value: (
        <button
          type="button"
          title="Copy branch name"
          onClick={() => copyText(feature.branch, toast)}
          className={cx(
            'max-w-full cursor-pointer truncate rounded-sm font-mono text-xs text-text-secondary',
            'transition-colors duration-(--dur-1) ease-app hover:text-text',
          )}
        >
          {feature.branch}
        </button>
      ),
    },
    { label: when.label, value: when.value },
    ...dependsOn.map((d, i) => ({
      label: i === 0 ? 'Waits on' : '',
      tone: stateTone(d),
      value: d.title,
      sub: dependencyState(d),
    })),
    ...blocks.map((b, i) => ({
      label: i === 0 ? 'Waited on by' : '',
      value: b.title,
      sub: b.upNext ? 'starts when this ships' : 'in the backlog',
    })),
    ...(feature.startedInThreadId ? [startedIn(feature.startedInThreadId, onOpenThread)] : []),
  ]
  return <PropertyList items={items} />
}

/** The "Where this started" row: the orchestrator or old New chat that started a feature with no epic, or the epic it came from. */
function startedIn(threadId: string, onOpenThread: ((threadId: string) => void) | undefined): PropertyItem {
  const words = 'The chat it came from'
  return {
    label: 'Where this started',
    value: onOpenThread ? (
      <button
        type="button"
        onClick={() => onOpenThread(threadId)}
        className={cx(
          'max-w-full cursor-pointer truncate rounded-sm text-text-secondary underline-offset-2',
          'transition-colors duration-(--dur-1) ease-app hover:text-text hover:underline',
        )}
      >
        {words}
      </button>
    ) : (
      words
    ),
  }
}
