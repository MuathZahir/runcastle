/**
 * Scenario: an epic whose target branch was deleted
 * (an-epic-names-its-real-target decision 8). It merges into `release-2`,
 * which the repo no longer has: the bar reads "release-2 is gone ▾" in the
 * warning colour, with no Merge button, and the same menu picks another branch
 * through the same confirm (no count, as there is nothing to count from).
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the epic's chat as `ENTRY_URL=…`. See
 * `_fixtures/epic-target.ts` for what it seeds.
 */
import { epicTargetScenario } from '../_fixtures/epic-target.ts'

await epicTargetScenario({ name: 'epic-target-is-gone', gone: true })
