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
