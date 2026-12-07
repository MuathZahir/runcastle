## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. This replaces "Copy a review for a pull request", which the human stopped: "I feel like this whole feature is kind of useless. What's the point of just "Copy for PR"? The info copied is not that useful. I feel like we have to add a PR option when merging (epic or feature, not sure). That actually creates the PR with real information, even show some of the screenshots or walkthroughs, etc.. This would actually be useful."

So: when work is about to reach the project's base branch, the human can open a real pull request for it instead of merging on their machine, and the request carries what the review found and saw.

## Must not swallow

- Pull requests for a feature merging into its epic's branch. The human chose "Main only, for now". Build around "a branch going into its base" so that case is a later setting and not a rewrite, but do not build it.
- GitLab or any other host. GitHub through the `gh` command only, for now.
- A "Copy for PR" button or any copied-text fallback. It was dropped with the old feature.
- Pushing anything without the human's own click, each time. Runcastle has never pushed; agents stay blocked from pushing (`launcher/*-guard.ts`, `remote-guard.ts`). The server pushes, only as the direct result of the human choosing the pull request.
- Merging on GitHub for the human, or changing the repo's settings there.
- The local merge. It stays as it is and stays the default.

## Decided with the human

- **What:** an option to open a pull request when merging, in their words one "that actually creates the PR with real information, even show some of the screenshots or walkthroughs".
- **Where it sits:** asked whether it should appear "only where work lands on main, built so that per-feature requests inside an epic can be added later", they answered: "Main only, for now (remember that to some people, main might not be the "main" branch. It might be "master", "prod", or some other branch." That means two places: an epic's "Merge to main" / "Complete", and the Merge of a feature that has no epic. The request targets the branch that work would have merged into, whatever it is called. Never assume the name "main".
- **Pictures:** asked how the review's screenshots get into the request, they answered "Media branch." As put to them: runcastle pushes the screenshots to a separate branch in their repo that holds only media and is never merged; the description shows them inline; the walkthrough video can only be a link, plus a button that opens the media folder so they can drag the video into GitHub's page; and it is switched on by a checkbox the first time, because it adds a branch to their remote.
- **When:** "Build it now." They accepted the risk of changing how work finishes shortly before launch.
- **Who sees it:** the developer merging, and through GitHub their reviewers and CI. It is offered only when the repo has a GitHub remote and `gh` is installed and signed in, so there is no setup step. (This and the GitHub-only limit are the epic's calls, told to the human, who did not object.)
- **Not in the description:** "Decided without you". Their words to the previous lead: "This isn't something I would put in my PRs".
- **Level:** Everything. Design it with them before building.
- **Packaging:** everything in this epic "must work in the published npm package … on macOS, Windows, and Linux — not just in a monorepo dev checkout."

## Understood

What the epic found on 2026-12-07. Check it on your branch; it settles nothing.

- Every merge is local today. An epic reaches its base through `services/epic-branch.ts` and `services/epic-close.ts`, with the buttons in `apps/web/src/components/EpicMainBar.tsx`; a feature merges through `services/merge.ts` and `MergeFeatureDialog.tsx`. Read ADR-0025 (`docs/adr/0025-an-epic-has-its-own-branch.md`) first: only the human moves an epic's work to its base, and "Merge to main" keeps the epic open while "Complete" closes it.
- A local merge also writes the review summary into the brief, emits `feature.shipped`, wakes the epic and cleans up folders. A pull request merged on GitHub must end in the same place, or shipped work never shows as shipped. The parked feature "A catch-up after time away" will read `feature.shipped` events, so a request that merges must emit the same event.
- This is a second way for work to finish. The hard part is the wait: after the request opens, runcastle has to show that state honestly, notice the merge on GitHub (or be told), bring the base branch down and tidy up. Also what happens when the request is closed unmerged, or new commits are added after it opened.
- An open epic can send finished work to its base more than once, so it can open more than one request over its life. If a request is squash-merged on GitHub while the epic stays open, the epic's branch and its base no longer share history, and bringing the base back in can conflict. Decide what runcastle does about that.
- The base branch is already found without assuming a name (`services/git.ts`, around the `origin/HEAD` lookup), but the button's label is the fixed text "Merge to main" in `EpicMainBar.tsx`. A project whose base is `master` or `prod` reads the wrong word today. Your new option must name the real branch; whether you also fix the existing label is a question for the human.
- GitHub gives tools no way to attach images to a description, which is why the media branch exists. Check how images from a branch render in a private repo's pull request before relying on it, and find a link form that keeps working after the feature branch is deleted.
- The review's shape is `ReviewPackage` in `packages/core/src/review-package.ts`; its media is in the review's folder in the data dir (`reviewDir(ticketId)` in `packages/core/src/paths.ts`): `saw/shot-N.png` and sometimes `walkthrough.webm`. An epic's request covers several features, so several reviews.
- The stopped feature's folder (`feature/copy-a-review-for-a-pull-request`, uncommitted) holds design pages `apps/web/preview/copy-for-pr-*`, a share row, an empty `share` slot on the review page, the review card and the merge dialog, and a clipboard helper. None is committed. Look only if a slot helps you; nothing there was approved.
- The charter says "Individual developers first… teammates working outside it are out of scope." The human knows this option leans against that line; the epic will amend the charter when this merges. Design for the solo developer with protected branches or CI on pull requests first.

## Open

For your grill with the human; the previous lead raised most of these:

- Whether opening a request replaces the local merge for that work (push, open, merge on GitHub, runcastle notices and tidies up) or can sit alongside it.
- How runcastle learns the request merged: checking with `gh` when the app is looked at, a button, or both.
- What the description holds. The previous lead's list: what it does and why, what changed, scenarios with screenshots, the walkthrough, findings and their fixes, decisions made while building, and a credit line. The human has ruled out "Decided without you"; the credit line "Built & verified with runcastle", on by default with a remembered checkbox, was in their first brief and has not been re-confirmed.
- Whether the human can read and edit the description before it is sent.
- What an epic's request shows when it covers many features: every review, or a summary with one section per feature.
- The media branch's name, and whether old media is ever removed from it.

## Ordering

Starts now. Nothing waits on it. It touches the merge code and bars; "One queue for every waiting question" (sidebar, shortcuts) and "First run warns about the tools review videos need" (the doctor) are in progress beside it and should not meet it, though a `gh` check in the doctor would touch the second: tell the epic before adding one. Before the epic closes, `bun run typecheck`, `bun run test` and `bun run --filter @runcastle/server build:pkg` must pass.

Involve me in: Everything

## Decisions

### 1. An open pull request takes over for that work
**Decision:** While a pull request is open for some work, the local merge is hidden for it. When the request merges on GitHub, runcastle brings the base branch down and finishes as a local merge does (shipped, review summary, cleanup; an epic's "Complete" closes the epic then, not when the request opens). If the request is closed unmerged, the merge button and the pull request option come back. New commits while it is open are offered as "Update pull request", one click per push.
**Why:** The human picked "Request takes over" over keeping both available, so the same work cannot land by two routes.

### 2. What the description holds
**Decision:** Top to bottom: what it does and why (the feature's one-liner and purpose); how it was checked (the review's verdict in one line, the checks that ran, each scenario the reviewer drove with its screenshots inline); a link to the walkthrough video when there is one; found and fixed (the review's defects and what fixed each, left out when none); and the credit line "Built & verified with runcastle" with a link, on by default, with a checkbox that remembers the choice. No file list of what changed, no decisions list, no "Decided without you".
**Why:** The human accepted this list, credit line included. GitHub already shows the diff, and the decisions read as internal notes.

### 3. A dialog with editable text before sending
**Decision:** "Open pull request" opens a dialog with the title and description filled in and editable, a preview of how it renders, the branch it targets, and the checkboxes (screenshots, credit line). The button in the dialog then pushes and creates the request.
**Why:** The human picked this over opening straight away and editing on GitHub. The request is visible to reviewers the moment it opens, and the dialog is the one place to see what gets pushed first.

### 4. An epic's request: a section per feature, the rest folded
**Decision:** An epic's pull request opens with the epic's name and the list of features, then one section per feature with its one-liner, the review's verdict and its two or three most telling screenshots. The rest of that feature's screenshots and its "found and fixed" list sit in a closed fold-out under the section. If the epic merged to the base before, the request covers only the features new since then.
**Why:** The human picked this over every review in full and over a summary with no screenshots. Full reviews for many features make a description nobody reads and can pass GitHub's size limit.

### 5. The media branch
**Decision:** Screenshots go to a branch named `runcastle-media`, with one folder per request. Nothing is ever removed from it. The walkthrough video is pushed there too, so its link works for reviewers.
**Why:** The human accepted the name, keeping everything and pushing the video. Removing media would break the pictures in old merged requests.

### 6. Every label names the real base branch
**Decision:** The existing labels that say "main" ("Merge to main", "N not on main", "Merged to main" and the like) name the project's real base branch, in this feature.
**Why:** The human picked fixing them here over parking it. The new option names the real branch, so on a `master` or `prod` project it would sit beside a button that says "main".

### 7. Runcastle checks open requests by itself, cheaply, plus "Check now"
**Decision:** Runcastle asks GitHub about a project's open requests in one call per project, every five minutes, only while that project has a request open and the app is in use, and once when the human comes back. A "Check now" button checks right away. Merged and closed are found the same way; watching stops once a request is merged or closed.
**Why:** The human picked this over a button alone, after asking whether automatic checking is wasteful. With a button alone, merged work keeps showing as open and features waiting on it do not start.

## Build notes

**Approach.** One new server service owns pull requests, built around "a branch going into its base" so a feature inside an epic can be added later as a setting. It keeps one row per request (which feature or epic, number, link, branch, base, the last commit pushed, open/merged/closed, whether it completes the epic, which features it covers). The server runs `git push` and `gh` itself, with argument lists and no shell, so it works on macOS, Windows and Linux from the published package. No agent tool opens or updates a request: only the human's click in the app does. The orchestrator's merge tool and the automatic merge at "Nothing" keep merging on this machine, and refuse while a request is open for that work.

**Offered only where it works.** The option shows when the project has a GitHub remote and `gh` is installed and signed in. Otherwise the bars look as they do today. Nothing is added to the doctor.

**Pictures.** The media branch is written with git's low-level commands, never by checking it out, so no folder on disk changes. Each request gets its own folder on that branch. The dialog's preview shows the same pictures from the review's folder on this machine.

**When a request merges.** The server fetches the base, moves the local base branch up to it when that is a plain fast-forward, and then finishes as the local merge does: the same `feature.shipped` event, the same cleanup. A feature's review summary is written on the feature's own branch just before each push, so it travels inside the request and nothing is committed on the local base afterwards. For an epic it records the merge to the base, and closes the epic if the request was opened from Complete. It then brings the base back into the epic's branch at once, so a squash merge on GitHub does not turn into a conflict later.

**When a request closes unmerged.** The row is marked closed, one line says so, and Merge and its pull request option come back. A request reopened on GitHub afterwards is not noticed; the human opens a new one.

**Checking.** One `gh` call per project with open requests, every five minutes while the app is in use and once when the human returns, plus "Check now".

**Where to test.** The service is tested against a real local git repo with a bare repo standing in for GitHub and a fake `gh` on the path; the description builder is tested as plain text in, text out. The screens are tested at the components the design pages use.

**Known gaps.** The description has no "checks that ran" line, because runcastle keeps no record of them. github.com only, not GitHub Enterprise.

**Left out.** Requests for a feature going into its epic's branch, other hosts, any copied-text fallback, merging on GitHub for the human.

## Review summary

- Shipped: 2026-12-07
- 19 commits · 65 files

### Review · drive review

- Outcome: queued

- No findings
