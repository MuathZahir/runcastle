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

## Decisions

Check first: 5, 6, 7

### 1. Where the choice lives
**Decision:** One remembered branch per project. The routing card (the card accepted to start an epic) shows it as "Starts from dev, merges back to dev", with a menu to change it. Changing it there also becomes the project's new default. An epic keeps the branch it started from for good.
**Why:** The human picked "Per project, shown on every epic's start", over a choice made fresh on every epic or one hidden in settings.

### 2. First time in a project
**Decision:** Runcastle never guesses silently. With one real candidate it uses that and shows it. When the candidates differ, the first routing card cannot be accepted until the human picks, and the pick is remembered.
**Why:** The human picked "Must pick when they differ", over always asking or always guessing.

### 3. Quick features
**Decision:** A quick feature starts from the project's branch and merges back to it, and the routing card names that branch with the same menu. The human's checkout sitting on a side branch no longer steers it.
**Why:** The human picked "Same project branch, shown on the card".

### 4. The cut
**Decision:** Epics that already exist keep the branch they were cut from. The settings field gets a true name and help text. The hidden "Lands on" menu under the empty New chat goes, since the card replaces it.
**Why:** Agreed by the human as proposed.

### 5. One branch line for the whole card
**Decision:** The card carries one branch line, above the accept button, that covers every new epic and quick feature on it. It shows only when at least one row starts new work; rows sent to an open epic or dismissed do not need it. The design page keeps "a line on each row" as a switch to compare.
**Why:** A pick on the card becomes the project's default, so two rows with two different branches would leave it unclear which one the project remembers. One line is also quieter on a card with several rows. Chosen over a line and menu on every row, which lets one card start an epic from `dev` and a quick fix from `main`.
**Decided without you.**

### 6. What counts as a candidate, and what gets remembered
**Decision:** Before a project has a remembered branch there are two candidates: the repo's main line (what the remote calls its default, else `main`, else `master`) and the branch the human's checkout is on. A checkout sitting on a branch runcastle made (`feature/…`, `epic/…`, `runcastle/…`) or on no branch does not count, so a test drive never forces a pick. If the two are the same branch the card shows it; accepting the card remembers it, exactly as a pick would. After that the project's branch changes only from the card's menu or from settings.
**Why:** The card showed the branch and the human accepted it, so that is an explicit choice. Chosen over leaving it unremembered, which would stop the card again the first time the checkout moves to another branch.
**Decided without you.**

### 7. The pick is saved when the card is accepted
**Decision:** Choosing a branch in the card's menu changes nothing by itself. Accepting the card starts the work from that branch and, in the same step, makes it the project's branch. The line says so once it differs: "New work in this project starts here from now on".
**Why:** The card already promises "Nothing moves until you accept". Chosen over saving at the moment of the pick, which would change the project's default even when the card is never accepted.
**Decided without you.**

### 8. Which branches the menu offers
**Decision:** Every local branch except the ones runcastle makes for itself, searchable. The checkout's branch and the main line sit on top, each with a word saying what it is ("your checkout", "main line").
**Why:** These are the branches a human means to work on. Chosen over also listing branches that exist only on the remote, which the draft Start menu does; it adds a long list for a rare need, and checking the branch out once makes it appear.
**Decided without you.**

### 9. A card that cannot be accepted says why in the branch line
**Decision:** While a pick is owed the branch line reads "Pick the branch this starts from" in the warning colour, with the two candidates named under it, and the accept button is off. A remembered branch that no longer exists gets the same treatment: "`dev` no longer exists. Pick another". A New chat still opens in that case, where today it fails with an error.
**Why:** The reason sits on the control that fixes it. Chosen over a separate caption under the button.
**Decided without you.**

### 10. The settings field
**Decision:** "Commits land on" becomes "Branch for new work". Help text: "The branch new epics and quick features start from and merge back to. An epic keeps the branch it started from, so changing this only affects work started later."
**Why:** The old name and help text describe behaviour that is gone.
**Decided without you.**

### 11. The orchestrator is told the branch
**Decision:** The orchestrator (the agent in a New chat that proposes the routing card) is told the project's branch for new work, or that none is picked yet and the human picks on the card. It no longer reports a branch read off the checkout.
**Why:** It can then name the right branch in words and never promise the wrong one.
**Decided without you.**
