## Purpose

The Efficiency Audit epic (2026-12-04) found builders are the single largest avoidable cost. Builder workers run on Opus with the 1M context and never compact: half their spend is in turns above 200k context, some ran to 500–750k (the three "backend-layout" builders cost about $270 between them). Every turn re-reads the whole conversation, so a turn at 600k costs ~3x one at 200k.

The cause: the human's own Claude Code settings say `autoCompactEnabled: false`. Runcastle overrides that, and sets a 200k auto-compact window, only for feature leads and orchestrator (project) chats — `autoCompactWindow()` in `packages/server/src/launcher/runtimes/types.ts:83` returns a window only for `kind === 'chat'` with a feature, or `'project'`. The session `settings.json` gets `autoCompactEnabled: true` only when that returns a window (`launcher/artifacts.ts` ~1131). Workers get neither. Confirmed: the three newest worker sessions' settings.json have no `autoCompactEnabled`.

## Decided with the human

- "Builders should autocompact like the other chats, make sure of that."
- In scope: every worker — builders and Review workers alike (reviews run ~5 minutes and rarely get near 200k, so it costs them nothing).
- Same ceiling as leads: the existing 200k window (`RUNCASTLE_AUTOCOMPACT_WINDOW`), on both runtimes (Claude Code's `CLAUDE_CODE_AUTO_COMPACT_WINDOW` + `autoCompactEnabled`, Codex's `model_auto_compact_token_limit`).

## Must not swallow

- No runcastle-driven "quiet moment" compaction for workers (the `threads/host.ts` mechanism for leads) — just the runtime's own auto-compact at the ceiling. Raise it with the human if you think workers need more.
- Don't change how leads or project chats compact.

## Understood

- A worker that compacts mid-build loses detail; its assignment and the feature's brief are still on disk to re-read. If the worker's assignment or briefing needs one line telling it to re-read its assignment after a compaction, that is in scope.
- Comments that say only leads compact (e.g. the re-entry cap note in `launcher/sessions.ts` ~414) should be updated to match.

## Open

- Nothing for the human.

## Decisions

Check first: 2.

1. **Decided without you.** "Every worker" includes drive workers (the fix and scenario workers started from a test drive), not only builders and Review workers. They are the same kind of session, and the brief says every worker. Alternative: keep drive workers out, which needs a special case.
2. **Decided without you.** When a worker's conversation compacts, runcastle hands it its own assignment again (a builder's goal and "done when", a Review worker's full assignment), with a line saying to re-read it before acting on the summary. The feature read tools never return a worker's own assignment, so a plain "call get_feature_context" would not get it back. Alternative: one line telling it to re-read, with nothing to re-read from.

## Build notes

- `autoCompactWindow()` (`launcher/runtimes/types.ts`) now includes `kind === 'worker'`; that one switch gives workers the Claude Code window env var, `autoCompactEnabled: true` in their settings, and Codex's `model_auto_compact_token_limit`.
- The after-compaction start context for a worker is built in `routes/hooks.ts` (`workerAfterCompaction`). It adds "Then call get_feature_context." only when that session can reach the tool (scenario workers cannot). A worker with no assignment (the human's "+") gets the lead's line unchanged.
- Comments that said only leads compact are updated (`launcher/sessions.ts`, `launcher/artifacts.ts`).
- Drive workers (fix and scenario) get no assignment block after a compaction, since their work is the human's asks under a briefing that is rebuilt each launch. They get a line saying their briefing still holds. A project drive's workers belong to no feature, so their start goes through the project path, which now adds the same line.
- A worker's assignment text comes from one function (`workerAssignment` in `workers/service.ts`), shared with its first prompt.
- Built by the lead alone; no workers.

## Ordering

Nothing before it. Sibling features in this epic: "Reviews skip repeat work" and "Leads may hand code reading to a helper" (both skill text; no overlap with this launcher change).

Involve me in: Result only

## Review summary

- Shipped: 2026-12-04
- 4 commits · 10 files

### Review · gates review

- Outcome: dropped

- **The worker's assignment text is built twice, in the hooks route and in the worker's first prompt** (defect, low) — fixed: 90b5e4b8: one function (workerAssignment / goalText in workers/service.ts) builds the text for both the first prompt and the after-compaction context.
- **No test covers a Review worker's or a no-feature-tools worker's after-compaction text** (defect, low) — fixed: 90b5e4b8: hook tests added for a Review worker, a feature fix-drive worker and a project Scenarios worker (no feature tools).
- **Renamed Codex test says workers and leads get the limit "and nobody else", but orchestrator chats get it too** (observation, low) — open
- **A project drive's Scenarios or Fix-drive worker compacts but gets no after-compaction line at all** (defect, medium) — fixed: 90b5e4b8: the project start path now adds the worker's after-compaction line; tested with a project drive's Scenarios worker.
- **After a compaction a drive worker is told to re-read "your assignment" but gets only a stock label** (defect, low) — fixed: 90b5e4b8: drive workers get no assignment block; they get a line saying their briefing still holds and to finish the human's last ask. Tested.
- **Two comments still say only a feature lead compacts** (defect, low) — fixed: 90b5e4b8: the Claude and Codex launch comments now name leads, orchestrator chats and workers.
- **The review's base branch exists only locally; origin has no epic/efficiency-audit** (observation, low) — open
