## Purpose

The human said: "When I merge a feature, it also takes very long, sometimes it takes so long it feels like it's stuck and I have to reload the page." The merge itself takes a second or two; the wait is cleanup done inside the same request, with nothing on screen saying what is happening. This feature makes merging feel instant and honest.

## Decided with the human (2026-11-30)

- What: a merge answers right away. Agreed direction: the merge itself finishes quickly, the cleanup moves to the background, and the page shows where the merge is up to. The same for Archive and for closing an epic, which wait on folder deletion the same way. After the audit they agreed the cut this feature is part of ("Go for it").
- Where: the Merge button and dialog in a feature, Archive, and an epic's "Merge to main" / "Complete"; the server's merge and cleanup code.
- Who: the human, over an SSH tunnel.
- A reload in the middle must show the merge still running, not a page that looks as if nothing happened.

## Understood (audit by the orchestrator's subagents, 2026-11-30 — verify before relying on a line number)

- The Merge dialog calls `runMerge` (`apps/web/src/components/Workspace.tsx:827`); the only feedback is `merge.isPending` disabling the dialog (`:1397`). No step label, no timeout, and a reload loses it while the server carries on.
- The server route (`packages/server/src/trpc/routers/feature.ts:261`) awaits all of `mergeFeatureFlow` (`services/merge.ts:41`) inside the request: stop a test drive, running the project's own stop command, unbounded (`merge.ts:50`, `git.ts:2448`); the git merge (`git.ts:3862`); the outcome docs commit (`outcome.ts:208`); marking it shipped; starting each waiting feature and launching its lead, one at a time (`up-next.ts:21`, `merge.ts:103`); removing every worker with its folder and branch, one after another (`merge.ts:119`, `workers/service.ts:1679`); `rmSync` of scenario data (`merge.ts:123`); removing the feature's worktree with up to 3 tries and 750 ms sleeps, then a recursive delete (`merge.ts:132`, `feature-worktrees.ts:36`, `git.ts:1300`).
- Measured from 40 recent merges: merge commit to shipped event 0.4-2 s; cleanup after it 0.1-15.7 s, 4-8 s when the worktree is removed. Epic merges: 4.1 s median, 18 s p90, 44 s worst (n=66).
- The `rmSync` fallback in `discardWorktree` (`git.ts:1324`) is synchronous: on a worktree with a 1.9 GB `node_modules` it would freeze the whole server.
- Archive waits on worker and worktree removal (`services/features.ts:872-874`). `completeEpics` waits for the agent to stop and the epic folder to be removed (`epic-close.ts:94-120`). `mergeEpicToMain` is at `git.ts:3976`.
- No tests, installs or LLM calls run during a merge.

## Open

- What the human should see if background cleanup fails after the merge succeeded (today a failed removal is recorded as an event).
- Whether a merge conflict path needs any change: it should keep answering as it does today.

## Must not swallow

- What a merge does: the same steps still happen, in the same order where order matters (the merge and the shipped mark before anything is deleted). Only when the human's click is answered changes.
- Optimistic updates on other buttons (Start, Accept, settings): that is "Clicks respond at once".
- The Merge dialog's design beyond showing progress.

## Ordering

Starts now, alongside "Chats open fast", "Updates fetch only what changed" and "The Design tab shows it is loading". Nothing waits on it.

Involve me in: Result only
