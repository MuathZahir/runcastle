/**
 * Scenario: an epic cut from `main` in a project whose human works on `dev`
 * (an-epic-names-its-real-target). Its bar reads "1 not on main ▾"; the menu
 * lists the branches, and picking `dev` asks "Merge into dev from now on?"
 * with "3 commits from main that dev lacks come along". Confirming points the
 * epic at `dev` for real and posts the waking line into its chat.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the epic's chat as `ENTRY_URL=…`. See
 * `_fixtures/epic-target.ts` for what it seeds.
 */
import { epicTargetScenario } from '../_fixtures/epic-target.ts'

await epicTargetScenario({ name: 'epic-cut-from-the-wrong-branch' })
