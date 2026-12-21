## Purpose

An audit of a real epic (the "Targeted Ads" epic in the qisuite project, 2026-12-20/21) found six small defects that waste agents' turns or show the human something untrue. They are unrelated to each other and small, so they travel as one feature. The pieces touch different files, so they suit workers started together.

## Must not swallow

- No change to levels, merging, or what waits for the human.
- No change to how many checks run; that was fixed by `agents-test-and-wait-without-wasting-time`.
- Shorter folder paths are the sibling feature "Shorter feature folder paths".
- Each fix stays the size of its defect. If one turns out to need a redesign, stop and say so.

## Decided with the human

The human agreed the cut that lists these six, in these words of mine:

1. **An observation can be closed.** `resolve_finding` refuses anything but an open defect ("is not an open defect of this feature", `packages/server/src/services/review-findings.ts`, `requireDispositionable`). In the audit 9 calls failed this way. Let a lead close an observation, or make the tool say plainly that observations need no closing; pick whichever leaves no failed call.
2. **Review stops offering a drive on a project with no dev command.** `start_review` offers drive mode whatever the project has, then refuses at call time (`chooseReviewMode`, `packages/server/src/workers/review.ts`). In the audit 4 calls failed. The lead should know before it calls.
3. **A lead's commit is not counted as its worker's.** A feature-folder worker's commits are every commit between its turn's start and end (`packages/server/src/workers/drive.ts`, `services/git.ts`), with no check of who made them, so a lead's docs commit in the shared folder shows as the worker's ("committed 5").
4. **A file with only line-ending changes is not counted as changed.** The changes card (`packages/server/src/threads/acp-map.ts`, `ChangesCard` in `apps/web/src/components/chat/thread/Work.tsx`) showed "71 changed files +0 −0" on a Windows project with mixed line endings.
5. **A design the lead settles itself no longer shows as waiting.** At the levels "Result only" and "Nothing" the lead settles designs with no approval, but `recordDesign` (`packages/server/src/services/designs.ts`) always stores `waiting`, so the UI counts designs waiting on the human that nobody will approve. In the audit 6 designs sat that way.
6. **A design page that refuses to be framed is reported before it is shown.** The Design tab shows the page in a frame. An app that sends `X-Frame-Options: DENY` (or a frame-ancestors rule) never appears, and nothing tells the lead; in the audit the human found out 77 minutes later. Before `show_design` records the design, check that the page can be framed and tell the lead which header blocks it.

## Understood

- For 5, the level is on the feature; the design's state should follow who settles it. The human's own approval at "Everything" and "Designs and result" must work exactly as now.
- For 6, read `docs/features/approve-waits-until-the-design-is-on-screen/brief.md` and `docs/features/the-design-tab-shows-it-is-loading/brief.md` first: they already hide Approve until the page loads and offer "Open it in a new tab" after a delay. This fix is the earlier warning to the lead, not a new screen.
- Every mutation emits an event (CLAUDE.md), so a design whose state changes must emit one.

## Open

- For 1, closing versus not needing to close. For 4, whether the file is hidden or shown as "line endings only". Decide and list under "Decided without you".

## Ordering

Waits on nothing; nothing waits on it. The sibling "Leads and the orchestrator work in parallel" also edits tool descriptions in `packages/server/src/mcp/server.ts`, at other tools; expect at most a small merge conflict.

Involve me in: Result only

## Decisions

Check first: 1, 6

### 1. Closing an observation answers "nothing to close"
**Decision:** `resolve_finding` on an observation succeeds and changes nothing: it answers with the observation's id and a line saying observations need no closing. Its description says so too.
**Why:** No call fails, and observations keep meaning what they mean now (never counted open). Chosen over letting a lead mark an observation dismissed or addressed, which would add a status to something nothing waits on.
**Decided without you.**

### 2. The lead learns a drive review is unavailable from its feature context
**Decision:** When this machine cannot drive the project (no dev command, no browser, no recorder), `get_feature_context` carries a `reviewDriveWithheld` line saying why, and `start_review`'s description tells the lead to look there before picking `drive`.
**Why:** The lead reads its context before it reviews, so it picks `gates` on the first try. Chosen over a tool description that changes per project, which the tool list cannot do per call.
**Decided without you.**

### 3. Commits that touch only the feature's docs folder are not the worker's
**Decision:** When a worker builds in the lead's folder (or a drive worker commits onto the driven branch), a commit made during its turn that changes only files in `docs/features/<slug>/`, or whose subject starts `runcastle:`, is not counted as the worker's.
**Why:** Both workers and the lead commit as the same git user, so the files are the only honest signal: while a worker holds the folder, the lead writes only its docs. Chosen over tracking each session's own commit calls, a much larger change.
**Worth knowing:** A worker that commits only a change to the feature's docs folder would not see that commit counted as its own.
**Decided without you.**

### 4. A file whose only change is line endings is left off the changes card
**Decision:** A file whose text is the same once line endings are ignored is dropped from the changes card and the edit's diff, so "71 changed files +0 −0" no longer appears. A new empty file and a binary file still show.
**Why:** The card is for changes a person can read; nothing on it would show what changed. Chosen over a "line endings only" label, which adds a new piece of UI for noise.
**Decided without you.**

### 5. At "Result only" and "Nothing" a shown design is recorded as approved by the lead
**Decision:** `show_design` at those two levels stores the design as approved by the lead, not waiting, and its event says so. At "Everything" and "Designs and result" nothing changes.
**Why:** The lead settles designs itself at those levels, so nothing waits on the human. A design shown while the level was higher keeps its state if the level later drops; the lead can mark it with `set_design_state`.
**Decided without you.**

### 6. `show_design` refuses a page that cannot be framed
**Decision:** Before recording a design, `show_design` asks the running design server for the page. If it sends `X-Frame-Options`, or a `Content-Security-Policy` `frame-ancestors` rule that does not allow any origin or localhost, the call is refused with the header's text and how to drop it in development. If the server does not answer within a few seconds, the design is recorded as now.
**Why:** A design the human can never see should not be recorded as waiting on them. Chosen over recording it with a warning, which leads skim past.
**Decided without you.**

## Build notes

All six are small server changes, built by the lead alone, each tested at the seam its existing tests already use: the resolve-finding tool, the feature context, the drive-turn commit tally, the worktree diff, `recordDesign`, and `toolShowDesign` against a tiny local HTTP server sending the headers. No screen changes: the changes card simply receives fewer files. One gates review at the end, since nothing a person meets on screen changes beyond that card.

## Review summary

- Shipped: 2026-12-21
- 5 commits · 13 files

### Review · gates review

- Outcome: dropped

- **Feature context runs a blocking agent-browser spawn on every build** (defect, medium) — fixed: 88b3250b: the feature context now reads the 5-minute cached drive-host probe (reviewDriveWithheldCached), so no agent-browser spawn runs per context build; start_review keeps its fresh probe.
