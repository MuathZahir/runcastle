## Purpose

Today an epic's own commits (decision records, the project's CONTEXT.md) sit on a side branch, `runcastle/project`, and reach the base branch only when the epic's agent process stops, or just before a feature start or a dry-run drive. Its features are cut from the base branch and merge straight into it. So the human cannot tell what is on main, and an epic in another project told them "Close this chat before you push. The migration date fix only reaches master when this session closes." There is no chat to close: the agent was repeating runcastle's own briefing line, "Your commits land on <base> when this terminal closes" (`packages/server/src/launcher/artifacts.ts`, near line 665).

The human's reaction (2026-11-24): "What does this even mean?? Why would the changes only land when I close the chat. This is a weird thing to tell the user".

This feature makes an epic work the way a feature does: it has its own branch, and the human decides when that branch reaches main.

## Must not swallow

- Lone features (a feature with no epic). They keep being cut from the base branch and merging into it, as today.
- The Close state, Delete and multi-select themselves ("Close and delete epics" builds them; this feature builds on them).
- First-turn routing of new work ("New work finds its own home").
- A full pull-request system. The human raised it as a "maybe"; keep the design open to it, do not build it here unless they ask.

## Decided with the human (2026-11-24)

The model is the human's own. I first proposed landing an epic's commits at the end of every turn; they rejected it as messy ("one lands unfinished work on main and one lands the finished work (maybe even add a PR system)") and proposed this instead: "can't we make it so that the epic has its own branch and the features cut from that?" and "it would work like the feature, there would be a merge button and the epic will stay in the sidebar until merged".

- Each epic has its own branch. The epic's agent works on it, so its own commits need no landing step. The stop-time and mid-chat landing machinery (`landProjectSession`, `landProjectBranchNow` in `packages/server/src/launcher/sessions.ts`, and the retry in `git.ensureProjectWorktree`) goes away, along with the "when this terminal closes" briefing line.
- An epic's features are cut from the epic's branch and merge back into it.
- Two actions with different names, so that nobody expects the first to close the epic the way merging a feature closes the feature:
  - "Merge to main": sends what is finished to main. The epic stays open. Usable at any time.
  - "Complete": merges anything left and closes the epic. This is the one that behaves like merging a feature.
- The epic shows what is not on main yet, in a short line such as "3 features not on main", turning into "everything is on main" after a merge.
- The epic's agent suggests merging at milestones, in one line, once per milestone, and never merges on its own. The human's words: "the agent should just tell the user that he can merge to main when finishing big milestones or something."
- The normal flow is one merge at the end. Merging early is extra; nobody has to learn it. The human's condition: "As long as it's not confusing."
- An epic's agent does not edit code. A code change goes to a feature (a one-off feature if it is small). This is a rule in the orchestrator's skill.

## Understood

- The design must cover two things teams handle with ordinary git practice: bringing main into an epic's branch when main has moved (other epics, lone features), and who fixes the conflicts (the epic's agent is the natural owner). The human sees these as normal, not as costs.
- Deleting an epic can now drop its branch and leave main untouched; say what happens to features already merged into an epic branch that is deleted before it reached main.
- A whole-epic test drive before merging to main becomes possible. Not asked for; raise it, do not assume it.
- `PROJECT_BRANCH` is one constant today. Check how "Epics hold their own work" gave several epics their own worktrees before designing the branch naming.
- Existing open epics and their in-flight features (cut from main) need an upgrade path. Ask the human.
- This changes the charter's decisions 6 and 18. The orchestrator writes the ADR once the design is settled; tell the epic when it is.
- Changes to skills and briefing text reach live sessions only after the human publishes and reinstalls.

## Open

- Branch naming, and what "Merge to main" does when the human's checkout is on another branch or has uncommitted edits touching the same files.
- Where the two buttons and the "not on main" line live (epic header, sidebar row, All epics page).
- Whether a feature set to "Nothing" still merges itself (now into the epic's branch).
- What "Close" from the earlier feature becomes: the human agreed "Complete" merges what is left and closes; settle whether a plain Close without merging remains.

## Ordering

Waits on "Close and delete epics" and "New work finds its own home", which both touch the epic's actions and the orchestrator's skill.

Involve me in: Everything

## Decisions

### 1. Each epic has its own branch
**Decision:** Each epic has its own branch, and its agent works on it, so its commits need no landing step. The landing at stop time and mid-chat, its retry at launch, and the "when this terminal closes" briefing line go away.
**Why:** The human's own model (2026-11-24), chosen over landing the epic's commits at the end of every turn, which they called messy.

### 2. An epic's features are cut from its branch and merge back into it
**Decision:** A feature with an epic is cut from the epic's branch and merges into it. A lone feature keeps main.
**Why:** The human's words: "can't we make it so that the epic has its own branch and the features cut from that?"

### 3. Two actions: "Merge to main" and "Complete"
**Decision:** "Merge to main" sends what is finished to main and keeps the epic open; usable at any time. "Complete" merges anything left and closes the epic, like merging a feature.
**Why:** Different names so nobody expects the first to close the epic.

### 4. The epic shows what is not on main yet
**Decision:** A short line such as "3 features not on main", turning into "everything is on main" after a merge.
**Why:** The human could not tell what was on main.

### 5. The epic's agent suggests merging, never merges
**Decision:** At big milestones the epic's agent says once, in one line, that the human can merge to main. It never merges on its own. The normal flow is one merge at the end; merging early is extra.
**Why:** The human's words: "the agent should just tell the user that he can merge to main when finishing big milestones or something", "As long as it's not confusing."

### 6. An epic's agent does not edit code
**Decision:** A code change goes to a feature, a one-off feature if small. A rule in the orchestrator's skill.
**Why:** Agreed with the human 2026-11-24.

### 7. The epic's agent keeps its branch up to date with main, by its skill
**Decision:** Nothing in runcastle merges main into an epic's branch. The orchestrator's skill tells the epic's agent to bring main in itself (before it starts a feature, and before it suggests merging to main) and to fix any conflict on its branch, the one code edit it makes.
**Why:** The human's words: "this shouldn't be mechanical. Just a prompt thing." Chosen over runcastle merging main in automatically at feature start and before a merge to main.

### 8. "Complete" replaces Close
**Decision:** The epic's "…" menu loses Close; "Complete" takes its place. With everything already on main it only closes the epic; otherwise it merges what is left, then closes. Throwing the unmerged work away is Delete.
**Why:** The human's yes (2026-11-27). A Close that leaves work off main would bring back finished work that never reaches main. Chosen over keeping Close, greyed out until everything is on main.

### 9. Archive replaces Delete for epics
**Decision:** The epic's "…" menu (and multi-select) offers Archive instead of Delete. Archive hides the epic and keeps its branch, features, parked drafts and chat untouched. An archived epic shows under an "Archived" filter on the All epics page, and Unarchive puts it back in the sidebar, where it can be merged or completed. There is no "gone for good" button for epics; Delete's code from "Close and delete epics" goes.
**Why:** The human's question, "Should we change delete to archive for epics?", then their yes (2026-11-27). Deleting an epic whose work is not on main would lose finished work; Archive loses nothing and matches a feature's Archive. Chosen over Delete removing everything not on main behind a confirmation. Cost accepted: an archived epic's branch stays in git.

### 10. Upgrade: work in progress finishes the old way
**Decision:** At the upgrade, whatever sits on the shared side branch lands on main one last time, and that branch goes. Each open epic gets its own branch, cut from main, the first time it needs one (its first commit or its first feature start); an epic that never writes gets none. Features already started keep main as their base and merge into main. A parked draft started after the upgrade is cut from its epic's branch.
**Why:** The human's yes (2026-11-27). Chosen over moving in-progress features onto their epic's branch, which rewrites live branches under their leads.

### 11. A "Nothing" feature still merges itself, into its epic's branch
**Decision:** An epic's feature at "Involve me in: Nothing" merges itself into the epic's branch when ready, as before. A lone one keeps merging itself into main.
**Why:** The human's yes (2026-11-27). Nothing reaches main without their "Merge to main" or "Complete", so this is safer than today. Chosen over making epic features wait for a click.

### 12. An epic can be test-driven as a whole
**Decision:** The epic offers a test drive of its own branch, so the human can try its features together before "Merge to main". It reuses the drive that exists (the project drive, on the epic's branch): same slot, same scenarios.
**Why:** The human's words: "I dont get why we would park this. The functionality is already there. Theres not much to build". Chosen over parking it as a backlog draft, which was my pick.

### 13. Where the epic's merge lives
**Decision:** The epic's page top bar shows "N features not on main" with a "Merge to main" button beside it (both hide or say "everything is on main" once nothing is left), and its drive button drives the epic's branch. The epic's "…" menu, in the sidebar and on the All epics page, offers "Complete" and "Archive". The wrap-up card the epic's agent offers after its last merge becomes the Complete card. The sidebar epic card shows a small "N not on main" mark in its row of counts, beside "shipped".
**Why:** The human's yes (2026-11-27). "Merge to main" stays off the sidebar so the sidebar remains a list, not a control panel.

### 14. The epic's top bar gets a proper design; the selector's look came from "A simpler feature top bar"
**Decision:** The epic's top bar is regrouped, with clear separation and icons, so the branch group ("3 not on main" and "Merge to main"), the drive and the "⋯" read as distinct groups, in the family of the feature bar that "A simpler feature top bar" shipped (quiet Merge, short words, steps down by its own width). The "Involve me in" selector's look across the app is that feature's decision 13, approved by the human there, so this feature leaves it alone.
**Why:** The human's words (2026-11-27): "The top bar still needs better layouting, separation, grouping, icons, etc.. Its still very messy. The \"involve me in\" selector looks bad. I want you to make it look good throughout the app (even in the feature card in chat). It looks very basic." They then noticed the other feature owned the bar ("we have another feature that does the top bar"); it merged on 2026-11-27 with the selector redone everywhere.

## Build notes

**Branches and folders.** An epic's branch is `epic/<slug of its name>`, made when the chat becomes an epic (its routing card accepted) or, for an epic open at the upgrade, at its next launch. Each epic gets its own folder (worktree) on that branch, in place of the one shared `__project` folder; a New chat still routing sits on main, detached, and writes nothing. A rename of the epic does not rename the branch. The shared `runcastle/project` branch, `landProjectSession`, `landProjectBranchNow`, the landing retry in `ensureProjectWorktree` and the "when this terminal closes" briefing line go; the briefing names the epic's branch and says the human merges it to main.

**Features.** A feature created by an epic records the epic's branch as its base; `mergeFeature` already lands a feature on its base, but must merge inside the folder that holds the epic's branch (the epic's own), not by checking the branch out in the human's checkout. A lone feature keeps main. A "Nothing" feature merges itself into its base, as now. Features started before the upgrade keep main.

**Merge to main / Complete.** One server merge of the epic's branch into main, run in the human's checkout like a feature merge: refused while a drive holds the slot, refused naming the uncommitted files it would touch, the checkout put back on the branch it was on, a conflict aborted and reported ("Main has moved and conflicts with this epic. Ask the epic to bring main in."). Complete is that merge (skipped when nothing is ahead) then the existing close, and deletes the epic's branch and folder after. "Not on main" counts the epic's features merged into its branch but not yet reachable from main, plus whether the epic's own commits are ahead. Each emits an event.

**A feature's Merge in an epic.** The feature bar's quiet Merge (from "A simpler feature top bar") merges an epic's feature into the epic's branch, not main; its tip says so ("Merge into epic/billing-export"), so the button never claims to ship to main.

**Archive.** Archive replaces Delete: a state beside closed (hidden from the sidebar and from routing targets), Unarchive clears it; branch, folder and features untouched. The delete service and its dialog go. An archived epic's page shows only "Archived · Unarchive" above the composer, with no branch status or Merge to main; a message written in it unarchives it (as in the approved design).

**Designs.** Approved 2026-11-28: "An epic's page" (`apps/web/preview/epic-branch.html`: the bar's `EpicMainStatus` and `EpicMergeButton` from `EpicMainBar.tsx`, the Complete card, the Completed and Archived lines, the sidebar's "N not on main") and "All epics" (`apps/web/preview/all-epics-archive.html`: Open, Completed and Archived tabs). The wiring connects them to real data and never restyles.

**Epic drive.** The project drive started from an epic's page drives the epic's branch (detached in the human's checkout, since the epic's folder holds the branch).

**Upgrade.** A one-off step at boot: land what sits on `runcastle/project` on main one last time (as today's landing does), then remove that branch and the `__project` folder; existing closed epics become completed.

**Skill.** Done: the orchestrator's skill says it never edits code and points at `references/epic-branch.md` (bring main in before starting a feature and before suggesting a merge, resolve conflicts, never merge to main itself, suggest it once per milestone).

**Testing.** Server seams: the git service against a temp repo (epic branch cut, feature cut from it and merged into it in the epic's folder, merge to main refused on dirty and on conflict, Complete closing and removing the branch, the upgrade step), the tRPC routers for the new actions, and the briefing text. The web: the component tests of the approved designs.

**Left out.** A pull-request flow; renaming a branch with its epic.

## Review summary

- Shipped: 2026-11-28
- 23 commits · 77 files

### Review · drive review

- Outcome: dropped

- **An epic's chat still says "Lands on main" under its composer, though its work now lands on its own branch** (defect, medium) — fixed: c9485dd9: an epic's chat now reads "Works on epic/<slug>" under its composer (no line before its branch exists); a New chat keeps "Lands on main". Test in project-live.test.tsx.
- **The sidebar's drive chip says "Test drive · main" while it drives an epic's branch** (defect, low) — fixed: c9485dd9: the sidebar's drive chip reads "Test drive", the branch it drives shown beside it as before.
