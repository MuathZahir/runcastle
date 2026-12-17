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

## Decisions

Check first: 2, 3, 4

### 1. One name for the branch the work reaches
**Decision:** A chat's entry carries one branch: for an epic with a branch, its own target (the one its bar names and changes); for any other project chat, the project's base. The pull request, "Merge to …", Complete, the sidebar's "3 not on dev" and the refusal lines all read it.
**Why:** Main had the project's base, this epic had the epic's own target; ADR-0026 says the epic's target is the truth. Two fields would let the button and the request disagree.
**Decided without you.** Alternative: keep both fields and pick per screen.

### 2. An open pull request holds the epic's target
**Decision:** While a pull request is open for an epic, its target cannot change. The bar's status shows the request instead of the "3 not on dev ▾" menu, the phone's "Merges into dev" row is hidden, and the server refuses with "Pull request #7 is open into main. Close it on GitHub to change where this epic merges."
**Why:** GitHub does not move a request's base when runcastle's target changes, so the two would point at different branches. Chosen over retargeting the request on GitHub for the human, which is an outward action they did not ask for.
**Decided without you.** Alternative: change the request's base on GitHub too (`gh pr edit --base`).

### 3. A target that exists only on this machine is refused, not pushed
**Decision:** Opening a pull request against a branch GitHub does not have stops before anything is pushed, with "dev is only on this machine, not on GitHub, so a pull request cannot be opened against it. Push dev first."
**Why:** Pushing the human's base branch for them is an outward action; the human pushes it once.
**Decided without you.** Alternative: push the target branch to GitHub as part of opening.

### 4. A gone target offers no pull request
**Decision:** When the epic's target branch no longer exists, "Open pull request" is gone from the bar, the phone sheet and the Complete card, as Merge is; the server refuses with "dev no longer exists. Choose where this epic merges first."
**Why:** The orchestrator's note asked for it, and it matches Merge.
**Decided without you.** Alternative: none worth keeping.

### 5. The settings placeholder keeps this epic's wording
**Decision:** The project setting for new work's branch keeps this epic's label "Branch for new work" with the placeholder "e.g. main", over main's "the base branch (detected)".
**Why:** ADR-0026 renamed the setting; main's placeholder described the old meaning.
**Decided without you.** Alternative: main's placeholder.

## Build notes

Main was merged into this feature's branch (not rebased). Main's two migrations keep their numbers; this epic's "epic base" column moved from 0089 to 0091, with its journal and snapshot regenerated. A database that already ran it under its old name (only dev machines on this epic's branch) has the record renamed on boot, so it is not run twice.

The request's base comes from the same function the merge uses for an epic (its stored target). A quick feature's request already used the branch the feature was cut from; a test now pins it. The wording helper for a conflicting merge is one function, named after the target. CONTEXT.md decision 6 holds both epics' sentences in one bullet, plus "against the same branch it would merge into".

Tested in the pull request service tests against a fake `gh` and a local bare remote: an epic retargeted to `dev` opens with `--base dev`; the target is held while a request is open; a local-only target and a gone target are refused before any push; a quick feature cut from `dev` opens against `dev`. The web tests cover the merged bar.

## Review summary

- Shipped: 2026-12-17
- 82 commits · 157 files

### Review · drive review

- Outcome: dropped

- **No scenario reaches an epic bar with "Open pull request into <target>"** (observation, low) — open
