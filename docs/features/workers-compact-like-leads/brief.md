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

## Ordering

Nothing before it. Sibling features in this epic: "Reviews skip repeat work" and "Leads may hand code reading to a helper" (both skill text; no overlap with this launcher change).

Involve me in: Result only
