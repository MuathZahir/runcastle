## Purpose

Today an open epic vanishes from the sidebar about a day after the human last wrote in it, unless it is working, needs them, is in view, has a feature in flight or a draft marked up next, holds unsent words, or is held for the usage limit. So an epic with unfinished business drops out of sight: all its features merged but not yet completed, only backlog drafts left, or one still being planned in. The human wants an epic to leave the sidebar only when it is actually done.

The rule lives in `threadIsActive()` in `apps/web/src/lib/sidebar-threads.tsx` (the 24-hour constant is `WRITTEN_KEEPS_LISTED_MS`). It is copied on the server in `packages/server/src/threads/epic-naming-pass.ts` and `packages/server/src/threads/epic-look.ts`, both of which say they mirror the sidebar.

## Decided with the human

- The human's words: "I think we have to make it so that it only happens when the epic is actually in a complete state."
- **What they get:** an open epic stays in the sidebar until they complete it or archive it. Completed and archived epics behave as today: archived never shows, and completed shows only while you are in it.
- **Empty or abandoned epics:** "All stay, I tidy once." Every open epic stays listed, even one with no features. There is no separate rule for empty epics. The human will archive or complete the stale ones by hand after this merges.
- **Where:** the project sidebar, for every runcastle user.
- **Level:** Result only. Model Opus 5.5, medium effort.

## Understood

- A New chat whose routing card the human never answered is open too, so it stays until archived, under the same rule. Hidden New chats (ones that routed their work elsewhere) stay hidden.
- The two server copies must follow the sidebar, or the server and the web will disagree about which epics are listed.
- The landing rule (`orchestratorLanding`) uses the same check to pick which chat to open. With every open epic counted, it will pick the newest-moving open chat. Check that this still reads right.

## Open

- The epic-naming pass calls a model for listed chats. Once every open epic counts as listed, make sure it does not start naming, or re-naming, many old epics again and again. If listing them all would cost tokens on every pass, keep that pass bounded and say how in the review.
- Tests and preview data that pin the 24-hour behaviour (`apps/web/test/active-threads.test.ts`, `apps/web/preview/active-threads-data.ts`, `apps/web/test/epic-branch-wiring.test.tsx`) change with it.

## Must not swallow

- No cleanup of the human's existing epics: they tidy those by hand.
- No change to how completing or archiving works, to the All epics page, or to how features or worker threads are listed under an epic.
- No new setting or timer.

## Ordering

Nothing must merge first, and nothing waits on it.

Involve me in: Result only

## Decisions

Check first: 4

### 1. An open epic stays until you complete or archive it
**Decision:** an open epic stays in the sidebar until the human completes or archives it. Completed and archived epics behave as today: archived never shows, and completed shows only while you are in it.
**Why:** the human's words: "I think we have to make it so that it only happens when the epic is actually in a complete state."

### 2. Empty or abandoned epics stay too
**Decision:** "All stay, I tidy once." Every open epic stays listed, even one with no features; the human archives or completes the stale ones by hand after this merges.
**Why:** the human's choice, over a separate rule for empty epics.

### 3. Where
**Decision:** the project sidebar, for every runcastle user.
**Why:** the human's words in the brief.

### 4. Arriving at the Orchestrator opens the open epic that moved last
**Decision:** with no chat addressed, the Orchestrator opens the open epic that moved last. It goes to the Conversations page only when every epic is completed or archived.
**Why:** the landing rule picks among listed chats, and every open epic is now listed. Kept rather than adding a separate landing rule.
**Decided without you.** Alternative: keep landing on the Conversations page when no epic is busy or recently written in.

## Build notes

The sidebar's listing rule treats any open epic (a project chat with no completed or archived mark) as listed; the 24-hour window and the other reasons stay only for other thread kinds, so features and worker threads list as before. Routed New chats stay hidden by the existing separate check. The two server copies (the colour picker's "listed now" and the one-off naming pass) follow the same rule.

The naming pass runs once per install (a marker file is written before its first model call), so counting every open epic cannot make it re-run; on an install that has not run it yet, it names each unnamed open epic once. Installs that already ran it make no new model calls.

Tests: the web listing and landing tests and the server tests for both copies; the sidebar preview data loses its 24-hour sample. Built by the lead alone, then one gates review.

## Review summary

- Shipped: 2026-12-17
- 4 commits · 13 files

### Review · drive review

- Outcome: dropped

- No findings
