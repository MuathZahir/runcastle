## Purpose

The routing card (the card accepted to start an epic or quick feature) has a `from <branch>` menu. The human could not pick the branch they wanted. Their words:

> "There seems to be an issue where I don't see a branch I want. There's dev in origin but I don't see it here. Then I did git switch dev and it's still at aws_prod"

Their screenshots show the menu listing only `aws_prod` ("main line, your checkout"), and "No branch matches" when they type `dev`.

## Must not swallow

- How runcastle chooses the suggested branch, or when a pick is owed (`you-choose-the-branch-when-work-starts`, decisions 2 and 6).
- The menu that changes a running epic's target, and a parked draft's Start menu. Leave them working as they are.

## Decided with the human

- **What:** a branch that exists only on origin can be found and picked in this menu, and after `git switch` in a terminal the menu shows the new branch and the new checkout.
- **Where:** the branch menu on the routing card.
- **Who:** every runcastle user.

This reverses one earlier choice. `you-choose-the-branch-when-work-starts` left remote-only branches out as "a long list for a rare need", made without the human.

## Understood (the orchestrator's reading of the code on main, 2026-12-28; not reproduced in a running app)

- **Remote branches are never listed.** `newWorkBranch` in `packages/server/src/services/git.ts` reads only `refs/heads`. `listBranches` in the same file already returns `remoteBranches`, and `resolveBaseBranch` already turns an `origin/<name>` pick into a local tracking branch. `BaseSelect.tsx` shows them under "Remote (creates a local branch)".
- **Accepting one would be refused today.** `startBranch` in `packages/server/src/services/routing.ts` accepts only local branches. It must make the local branch first, then store the local name as the project's branch, never `origin/dev`.
- **The menu goes stale after a switch.** `project.newWorkBranch` is in `LIVE_COVERED_PATHS` in `apps/web/src/lib/live.ts`, so returning to the tab does not refetch it while the live stream is up. A `git switch` in a terminal emits no event, so nothing else refreshes it promptly. This is the likely cause of the second symptom.
- `newWorkBranch` is also read by `get_project_context` and `features.ts`; keep what they get correct.

## Open, for the lead

- A branch pushed since the last `git fetch` has no local record, so listing remote refs alone would still miss it. Suggested: fetch in the background when the menu opens, never blocking it, and quietly keep the known list when offline or when git wants a password.
- Another possible reason for the second symptom: the switch was made in a different clone from the one runcastle has open. The code cannot tell; ask the human if the fix does not cure it.
- Remote branches runcastle made (`feature/`, `epic/`, `runcastle/`) should stay out of the list, as local ones do.

## Ordering

Waits on nothing; nothing waits on it.

## Decisions

### 1. Branches that exist only on origin can be picked
**Decision:** A branch that exists only on origin can be found and picked in the routing card's branch menu.
**Why:** The human could not pick `dev`, which was on origin. It reverses the earlier choice to leave such branches out as "a long list for a rare need", made without them.

### 2. The menu follows a git switch
**Decision:** After `git switch` in a terminal, the menu shows the new branch and the new checkout.
**Why:** The human ran `git switch dev` and the menu still showed `aws_prod`.

## Build notes

The project's branch-for-new-work read (`newWorkBranch`) also lists the branches only a remote has, runcastle's own left out; the suggestion ignores them. Accepting one makes the local tracking branch first, and everything after works with the local name.

Opening the menu shows the known list at once, rereads the branches, and asks the remotes in the background (`project.fetchBranches`). That fetch never asks for a password, never fails to the page, and leaves `FETCH_HEAD` and `origin/HEAD` alone: a newer git would otherwise create `origin/HEAD`, which the main line is read from, and so move the suggestion.

The branch read is no longer counted as kept fresh by the live stream, since a `git switch` sends no event. The card also rereads it when the window gets the focus, because a terminal beside the browser never hides the tab.

Tested at the git service, the routing service and the chat column. The scenario `routing/branch-only-on-origin.ts` lands on the card. The epic target menu and a draft's Start menu are untouched.

## Review summary

- Shipped: 2026-12-28
- 2 commits · 19 files

### Review · drive review

- Outcome: handed-back

- **A branch deleted on origin stays in the card's menu until someone prunes by hand** (observation, low) — open
