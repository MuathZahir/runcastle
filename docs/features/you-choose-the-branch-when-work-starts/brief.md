## Purpose

The human opened another project in runcastle, one where they work on a `dev` branch, and started a feature. Their words:

> "it seems that the epic was created from main not the branch (it didn't ask me for which branch I want to branch from in the router chat).. This is annoying. It needs to be explicit to the user what branch he'll work on. Maybe even make it possible to change the target branch or something. It's very important that you calculate this well"

This feature makes the branch explicit at the moment work starts, and stops runcastle guessing it silently. It is for every runcastle user, whatever their branch names are.

## Must not swallow

- The labels on a running epic ("Merge to main", "N not on main", "On main", the Complete card, the conflict message) and changing a running epic's target. Those are the next feature, `An epic names its real target, and you can change it`, which waits on this one.
- The "open a pull request instead of merging" option. Its code is on `epic/launch-features`, not on main, and is not in this branch.
- How a parked draft with no epic picks its branch at Start (it has its own "from" menu today). Leave it unless it breaks.

## Decided with the human

Each line is a question they answered on 2026-12-17, with the option they picked.

- **Where the choice lives:** "Per project, shown on every epic's start". One remembered branch per project. The routing card (the card accepted to start an epic) shows it as "Starts from dev, merges back to dev", with a menu to change it for that epic. Changing it there also becomes the project's new default. The epic then keeps its own branch for good, so a later change to the project's default cannot redirect an epic that is already running.
- **First time in a project:** "Must pick when they differ". Runcastle never guesses silently. If the repo has only one real candidate (the human's checkout is on the branch runcastle would guess anyway), it uses that and shows it. If they differ, the first routing card cannot be accepted until the human picks. The pick is remembered for the project.
- **Quick features:** "Same project branch, shown on the card". A quick feature starts from the project's branch and merges back to it, and its row on the routing card names that branch with the same menu to change it. The human's checkout being on a side branch no longer steers a quick feature there.
- **The cut:** agreed as proposed, including: epics that already exist keep the branch they were cut from; the settings field gets a true name and help text; the hidden "Lands on" menu under the empty New chat goes, since the card replaces it.

## Understood (the orchestrator's reading of the code on main, 2026-12-17; verify before relying on it)

- An epic's branch is cut in `packages/server/src/services/epic-branch.ts` (`cutEpicBranch`, about line 93) from `epicMain`, which is `git.resolveSessionBranch` (`services/git.ts`, about line 479): the project's stored `sessionBranch` column, else `detectMainBranch` (origin/HEAD, then local `main`, then `master`, then the checkout's branch, then the string `main`).
- `projects.sessionBranch` is null until a human sets it. It is set today by a "Lands on" menu shown only while a New chat is empty (`apps/web/src/.../project/ProjectChat.tsx`, `ThreadColumn.tsx`), and a settings field "Commits land on" whose help text is stale (`apps/web/src/lib/settings.ts`, about line 344).
- An epic stores only its own branch name (`sessions.epicBranch`). The branch it was cut from is not stored; `mergeEpicToMain` resolves the target again at merge time. The `epic.branch_cut` event carries the base in its data, which may serve to fill in existing epics.
- The pre-epic New chat folder is created detached on the same resolved base (`ensureNewChatWorktree`).
- A quick feature takes no base and falls to the human checkout's current branch (`services/features.ts`, about lines 418-433; `mcp/server.ts` about 1895-1909, whose error text speaks of a "project's base branch" that does not exist there).
- The routing card (`RoutingCard.tsx`) shows no branch today. The orchestrator's `get_project_context` tool reports `baseBranches` from the checkout and detection and ignores the stored branch, so the orchestrator can state the wrong one.
- There is a second, synchronous copy of the detection (`mainBranchSync` in `epic-branch.ts`).
- An earlier feature, `base-branch-control` (docs on disk), covered feature-level base branches before epics had their own branch.

## Open, for this feature's own grill and design

- How the card looks: where the branch line and menu sit on an epic row and a quick row, on desktop and phone, and how a card that cannot be accepted yet says why.
- What "only one real candidate" means exactly, and which branches the menu offers.
- The settings field's new name and help text.
- Whether the orchestrator should also be told the chosen branch so it can say it in words.
- A stored branch that no longer exists: today it throws. What the human sees.

## Ordering

Starts now. `An epic names its real target, and you can change it` waits on this, because it needs the per-epic record of the branch that this feature adds.

Involve me in: Designs and result
