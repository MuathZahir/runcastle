import type { ProjectDriveCard } from '../../lib/project-drive'
import type { ScenarioMenu } from '../../lib/feature-ui/scenarios'
import { IconArrowRight, IconPlay, IconShield } from '../../icons'
import { Button, SplitButton } from '../../ui'
import { ScenarioPickerContent } from '../review/ScenarioPicker'

/**
 * The Orchestrator's door to a project drive, in its header: Test drive with
 * the scenario picker on its caret, disabled with its reason while another
 * drive holds the slot; Set up drives (a new Orchestrator chat) with no command
 * set; Back to the drive
 * while this project's drive runs; nothing on a born-empty project. On an
 * epic with its own branch it drives that branch (an-epic-has-its-own-branch),
 * and says so: everything the epic merged, before it reaches main.
 */
export function ProjectDriveButton({
  card,
  starting,
  scenarios,
  onStart,
  onSetUp,
  onReturn,
  branch,
}: {
  card: ProjectDriveCard
  starting: boolean
  /** What the drive can land on, from `scenarioMenu` without an own section. */
  scenarios: ScenarioMenu
  /** Start the drive on a scenario file, or on the blank app with `null`. */
  onStart: (scenario: string | null) => void
  /** Neither command is set: a new Orchestrator chat sets them up. */
  onSetUp: () => void
  /** This project's drive is live: back to its page. */
  onReturn: () => void
  /** The epic's own branch, e.g. `epic/billing-export`: the drive runs it instead of main. */
  branch?: string
}) {
  if (card.state === 'setUp') {
    return (
      <Button size="sm" variant="ghost" icon={<IconShield />} className="mr-1" title="No setup or dev command yet — ask an epic" onClick={onSetUp}>
        Set up drives
      </Button>
    )
  }
  if (card.state === 'running') {
    return (
      <Button size="sm" variant="ghost" icon={<IconArrowRight />} className="mr-1" onClick={onReturn}>
        Back to the drive
      </Button>
    )
  }
  if (card.state === 'hidden') return null
  return (
    // A project drive has no feature to own a scenario, so the main click is
    // always the blank app (drive-scenarios decision 7).
    // Bordered, as the feature bar's buttons are, so its caret reads as part of it beside Merge to main.
    <SplitButton
      size="sm"
      variant="secondary"
      icon={<IconPlay />}
      className="mr-1"
      loading={starting}
      disabled={card.state === 'blocked'}
      title={
        card.state === 'blocked'
          ? card.reason
          : branch
            ? `Run ${branch}, the epic's branch with all it merged, and jot what you notice`
            : 'Run everything that has shipped and jot what you notice'
      }
      onClick={() => onStart(null)}
      menuLabel="Choose a scenario"
      picker={<ScenarioPickerContent menu={scenarios} onPick={onStart} align="end" />}
    >
      Test drive
    </SplitButton>
  )
}
