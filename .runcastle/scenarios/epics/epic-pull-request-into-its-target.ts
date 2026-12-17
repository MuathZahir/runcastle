/**
 * Scenario: an epic that merges into `dev`, in a project whose origin is on
 * GitHub (a-pull-request-targets-the-epic-s-real-branch). The bar reads
 * "1 not on dev ▾" with "Merge to dev", and its menu offers "Open pull request
 * into dev…"; the dialog names `dev` as where the request goes.
 *
 * The origin only looks like GitHub: pushes land in a bare repo in the drive's
 * data dir, and the GitHub repo it names does not exist, so pressing Open in
 * the dialog fails at GitHub and opens nothing. The button shows only where
 * `gh` is installed and signed in. See `_fixtures/epic-target.ts`.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the epic's chat as `ENTRY_URL=…`.
 */
import { epicTargetScenario } from '../_fixtures/epic-target.ts'

await epicTargetScenario({ name: 'epic-pull-request-into-its-target', pullRequest: true })
