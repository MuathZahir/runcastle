## Purpose

The epic "Base Branch Choice" gives each epic its own remembered target branch and lets the human change it. The "open a pull request instead of merging" option was built in another epic ("Launch Features", branch `epic/launch-features`) that was not on main when this was cut, so neither feature of this epic could touch it. This follow-up makes sure a pull request is opened against the branch the epic or feature really merges into, and that its wording names that branch.

## Must not swallow

Anything else about pull requests. Only the target branch and the wording that names it.

## Decided with the human

They agreed (2026-12-17) to park this as a follow-up: "I would park a small follow-up to check it uses the epic's real target once both are on main."

## Understood

On `epic/launch-features`, `packages/server/src/services/pull-request.ts` (about line 605) runs `gh pr create ... --base p.base`, so it already takes a target. Where `p.base` comes from was not traced.

## Open

Whether anything needs changing at all. If the base already comes from the same place as the merge target, this is a check and a test.

## Ordering

Backlog. Cannot start until `an-epic-names-its-real-target-and-you-can-change-it` has merged, and it is only meaningful once the Launch Features epic is on main too.

Involve me in: Result only

## Added by the orchestrator, 2026-12-17

## The scope grew: bring main in first (orchestrator, 2026-12-17)

The human said: "The Launch Features epic was merged. Finish up the backlog feature".

The pull request work is now on main (`4bc97e98 Merge epic/launch-features into main`), but it is **not** in the epic's branch you were cut from. The orchestrator tried `git merge main` on `epic/base-branch-choice` and backed it out: 18 files conflict, about 1,200 lines, because both epics rebuilt the same things. Settling that needs checks, a design look and a drive, so it is this feature's first job, in this feature's folder: `git merge main`, resolve, commit the merge. Never rebase.

What collides, as far as the orchestrator read it (verify):

- **Two migrations numbered 0089.** Ours is `0089_epic_base.sql`; main has `0089_pull_requests.sql` and `0090_projects_caught_up_at.sql`. Main's are published, so ours moves to the next free number, with `_journal.json` and the snapshot files redone to match. Installs that already ran `0089_epic_base` are only dev machines on this epic's branch; say what you decide about them.
- **Two answers to "what branch does this epic reach".** Main added `baseBranch` on the chat's entry (`packages/core/src/thread.ts`): the project's base, for every project chat, used to name labels and as the pull request's base. This epic added `epicTarget` and `epicTargetGone`: the epic's own stored target, which the human can change. The epic's own target is the truth (ADR-0026); end with one field, not two.
- **Two versions of the same wording helper** in `services/git.ts`: `epicMainConflict(base)` on main, `epicTargetConflict(target)` here, same sentence.
- **Two rebuilds of the epic's bar**: `EpicMainBar.tsx` (11 hunks), `project/EpicMerge.tsx` (7), plus `ProjectWorkspace.tsx`, `chat/thread/EpicClose.tsx`, `SidebarEpicFeatures.tsx`, `SidebarEpics.tsx`, `ConversationsPage.tsx`, the preview page `apps/web/preview/epic-branch.tsx`. Main's adds the pull request button and its states; this epic's makes the status the target menu ("3 not on dev ▾"), with a confirm card, a phone sheet row and a "dev is gone" state. Both must work on one bar.
- `services/epic-branch.ts` (3 hunks, 139 lines), `apps/web/src/lib/settings.ts` and its two tests, `packages/server/test/epic-branch.test.ts`.
- `CONTEXT.md` decision 6 conflicts too. Keep both sides' meaning in one bullet: this epic's sentences on the remembered branch and the epic's target (ADR-0026), and main's sentences on opening a pull request. Tell the epic the wording you settled on; it owns the charter.

Then the original purpose: a pull request for an epic is opened against that epic's own target, its wording names that target, and a quick feature's request goes against the branch the feature merges into.

Questions this raises, for you to settle or ask the human:

- An epic with an open pull request whose target the human then changes on the bar. A request's base on GitHub does not follow by itself.
- An epic whose target is gone: the pull request button should be off, as Merge is.
- A target that exists only locally and not on the remote: a request cannot be opened against it.

The human rejected a cluttered routing card earlier in this epic ("So cluttered. So much text. Box in a box in a box."), so keep the combined bar terse. This is a bigger and more visible change than the draft's settings assumed (Opus at medium effort, "Result only"); the human can raise the model or the level on this feature's header.
