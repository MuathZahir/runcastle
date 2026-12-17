## Purpose

The human works on a `dev` branch in one of their projects, and an epic there was cut from `main` without asking. Their words: "It needs to be explicit to the user what branch he'll work on. Maybe even make it possible to change the target branch or something. It's very important that you calculate this well".

The feature before this one makes the branch explicit when work starts. This one covers a running epic: everything it shows names the branch it really merges into, and the human can change that branch. It also rescues an epic that was cut from the wrong branch.

## Must not swallow

- The routing card, the first-time pick, the per-epic record of the branch, and quick features' branch. Those are `you-choose-the-branch-when-work-starts`; build on what it left, do not redo it.
- The "open a pull request instead of merging" option. Its code is on `epic/launch-features` and not on main. A parked follow-up covers it.
- Moving or rebuilding an epic's work. Changing the target changes where the epic merges; nothing is rebased or re-cut.

## Decided with the human

- **Changing a running epic's target:** they picked "Yes, on the epic's merge bar" (2026-12-17). The epic's merge bar names its target ("Merge to dev", "3 not on dev") and has a menu to change it. After a change, the epic's agent brings the new target branch into the epic's branch and settles any conflicts, as it already does to keep up with main. An epic cut from `main` and then pointed at `dev` carries along whatever `main` has that `dev` lacks; runcastle shows that count before the human confirms.
- **The cut:** agreed as proposed. "Merge to main", "3 not on main", "On main", the Complete card and the conflict message all name the epic's real branch. The agents' own guidance names the real branch too.

## Understood (the orchestrator's reading of the code on main, 2026-12-17; verify, and read what the first feature changed)

- Fixed "main" wording: `EpicMainBar.tsx` (status, tooltip, button, conflict text "Main has moved"), `project/EpicMerge.tsx`, `epic-actions.tsx` ("Complete epic"), the Complete card in `ProjectWorkspace.tsx`, a line in `ConversationsPage`, and a message in `services/git.ts` near `mergeEpicToMain`.
- `mergeEpicToMain` (`services/epic-branch.ts`, about line 238) resolved the target at merge time from the project's branch before the first feature; it should now read the epic's own.
- Nothing in runcastle merges the target into an epic's branch; the epic's agent does it by its skill (`packages/skills/packs/runcastle/skills/project/references/epic-branch.md`, which says "main" throughout) and by a briefing line (`launcher/artifacts.ts`, about lines 635-667).
- Other fixed fallbacks worth a look: `workers/review.ts` about line 264 (`feature.baseBranch ?? 'main'`), and the code-review skill's fallback order.
- ADR-0025 and CONTEXT.md decisions 6 and 18 say "main" for an epic's target. The orchestrator amends those, not this feature; tell the epic what wording changed.

## Open, for this feature's own grill and design

- How the merge bar shows the target and its menu, on desktop and phone, and how the confirm step shows what extra comes along.
- How the epic's agent learns of a changed target so it brings the new one in.
- What happens to the epic's features in progress when the target changes (they merge into the epic's branch, so likely nothing).
- An epic whose target branch was deleted.

## Ordering

Waits on `you-choose-the-branch-when-work-starts`, and starts by itself when that merges.

Involve me in: Designs and result

## Decisions

Check first: 3, 4, 6, 9

### 1. A running epic's target can change, on its merge bar
**Decision:** The epic's merge bar names its target ("Merge to dev", "3 not on dev") and has a menu to change it. After a change, the epic's agent brings the new target branch into the epic's branch and settles any conflicts, as it already does to keep up with main. An epic cut from `main` and then pointed at `dev` carries along whatever `main` has that `dev` lacks; runcastle shows that count before the human confirms. Nothing is rebased or re-cut.
**Why:** The human picked "Yes, on the epic's merge bar" (2026-12-17).

### 2. Every epic label names its real branch
**Decision:** "Merge to main", "3 not on main", "On main", the Complete card, the conflict message, the sidebar's "not on main" and the agents' own guidance all name the epic's real target branch.
**Why:** Agreed with the human as proposed (2026-12-17).

### 3. The menu is the bar's status itself
**Decision:** The status slot becomes the menu: "3 not on dev ▾", "On dev ▾". Clicking it opens the shared branch list (searchable, the main line and your checkout on top, the current target ticked). The Merge button keeps its words, "Merge to dev". No sentence is added to the bar.
**Why:** The status is always on the bar, even when nothing waits to merge, so the target can be changed in every state, and the branch name shows once rather than twice. It follows the routing card the human approved: the branch name is the control, the sentence lives elsewhere.
**Decided without you.** Alternative: a plain "Merge" button followed by a small `to dev ▾` menu, as the routing card's `[Accept] from dev ▾`. It is on the design's Tweaks menu.

### 4. Changing the target asks once, with the count of what comes along
**Decision:** Picking a branch opens a small card under the menu: "Merge into dev from now on?", then one line, "12 commits from main that dev lacks come along", and the buttons "Change to dev" and "Cancel". When nothing comes along the second line is left out. On a phone the same words show as a sheet, never as a hover.
**Why:** It is the one moment the human can see that the epic drags extra work onto `dev`, which is the mistake this feature rescues. A confirm with no count would be noise.
**Decided without you.** Alternative: change at once with no confirm when nothing comes along.

### 5. On a phone the target lives in the "…" sheet
**Decision:** The epic's phone "…" sheet gets a row "Merges into dev"; tapping it opens a sheet of branches, then the confirm sheet. "Merge to dev" stays a row of the same sheet.
**Why:** The phone bar has no status slot for the epic, and a hover reason is invisible on a phone (the first feature's review).
**Decided without you.** Alternative: make the phone bar's status line tappable.

### 6. The epic's agent is told at once
**Decision:** On a change, runcastle posts a line into the epic's chat that wakes its agent: "This epic now merges into dev (it was main). Bring dev into epic/x and settle any conflicts." The epic's guidance and briefing name its real target from then on.
**Why:** The brief asks the agent to bring the new target in; waiting for the human's next message would leave the bar's count and any conflict stale.
**Decided without you.** Alternative: queue the line until the human next writes to the epic.

### 7. The epic's features in progress are untouched
**Decision:** Changing the target changes nothing for features already in the epic: they still start from and merge into the epic's branch.
**Why:** They never touch the target; only the epic does.
**Decided without you.** Alternative: none worth weighing.

### 8. A target branch that was deleted
**Decision:** The status reads "dev is gone ▾" in the warning colour, the count and the Merge button go, and the same menu picks another branch (with the same confirm). Complete is refused with a line naming the missing branch. Runcastle never falls back to another branch by itself.
**Why:** Today the bar wrongly reads "On main" when the target is missing. This matches the routing card's "is gone. Pick a branch" and the first feature's rule that runcastle never guesses silently.
**Decided without you.** Alternative: fall back to the project's branch for new work.

### 9. Only this epic changes, not the project's default
**Decision:** Changing an epic's target changes that epic alone. The project's branch for new work stays as the routing card left it.
**Why:** The rescue case is one epic cut from the wrong branch; the routing card already owns the project's default.
**Decided without you.** Alternative: also make the picked branch the project's default, as the routing card's pick does.

### 10. The menu is off while a merge runs
**Decision:** While "Merge to dev" or Complete is running, the menu is disabled. A completed or archived epic has no bar, so no menu.
**Why:** Changing the target mid-merge would make the merge land somewhere the human did not see.
**Decided without you.** Alternative: none worth weighing.

## Build notes

The epic's stored base (the nullable column the first feature added beside the epic's branch) is the one record of its target; this feature reads it everywhere and adds the one way to change it. No second record. The thread list sends the web the epic's target and whether that branch still exists, so the bar, the phone sheet, the sidebar's "not on" mark and the Complete card all read the same value. Today a missing target makes the "not on" count read zero, which the bar shows as "On main"; the count must report the branch as missing instead.

Changing the target is one server call: it checks the branch exists and is not the epic's own, refuses while a merge or Complete runs, writes the stored base, emits an event, and posts the waking `[runcastle]` line into the epic's chat (the same path the parked-feature news uses). A second read-only call counts what comes along for the confirm: the commits the old target gave the epic (up to where the epic took them) that the new branch lacks. Nothing is rebased; the epic's agent merges the new target in as it already does for main.

The agents' words follow the stored base: the epic briefing line, the epic-branch skill page ("Keeping up with main" becomes keeping up with its target), the conflict message and the "Merge to" refusals on the server, the review worker's fallback, and the code-review skill's fallback order. CONTEXT.md and ADR-0025 are the orchestrator's to amend; the epic is told which wording changed.

Seams: server tests at the service level for the change, the count and the missing-branch case; the web's static-markup component tests for the wording; the existing epic wiring test for the menu and confirm. A new scenario next to "Epic ahead of main" seeds an epic cut from main in a repo that also has `dev`, so a drive lands on "3 not on main ▾" ready to change; a second seeds a deleted target.

The design is `apps/web/preview/epic-target.html`; the components are the real ones in the epic bar file. Once approved, the Tweaks menu goes and the pick is written into the code. Built by the lead alone; one drive review at the end.

## Review summary

- Shipped: 2026-12-17
- 8 commits · 28 files

### Review · drive review

- Outcome: dropped

- **"Epic cut from the wrong branch" scenario cuts the epic from dev, so the rescue state is never reached** (defect, medium) — fixed: Fixed in 046781c8: the fixture cuts the epic and its merged feature while the demo checkout is on main, and only then checks out dev, so the epic stores main and the bar reads "1 not on main".
- **Sidebar shows no mark for an epic whose target branch is gone** (observation, low) — open
