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

## Decisions

Check first: 1, 3, 4

### 1. The click answers once the merge has landed
**Decision:** Merge answers as soon as the branch is merged, the outcome is written and the feature is marked merged. Starting the features waiting on it, stopping its design server, removing its workers, its scenario data and its folder all run after the answer, in the background, in the same order as today.
**Why:** Those are the steps that must happen before anything is deleted (the brief's "must not swallow"), and they take 0.4-2 s; the 4-15 s is the cleanup after. Chosen over answering before the git merge even starts, which would need a second way to report a conflict.
**Decided without you.**

### 2. The Merge dialog says which step it is on, and a reload still shows it
**Decision:** While a merge runs, the dialog's button names the step ("Stopping the test drive…", "Merging…", "Writing the outcome…") instead of only greying out. If the page reloads mid-merge, the feature's Merge button comes back busy, saying "Merging…", until the merge lands.
**Why:** The brief asks that a reload must show the merge still running. The server keeps a short-lived note of what it is doing for each feature, epic, or archive; it is lost on a server restart, which is fine since the work is too. Chosen over a database column, which would need a migration and a way to clear stale rows.
**Decided without you.**

### 3. A quiet "Cleaning up…" label after the merge
**Decision:** Once merged, the feature's header shows a small "Cleaning up…" label with a spinner while its workers and folder are removed; it disappears when they are done. The same label shows after Archive.
**Why:** It tells the human the app is not stuck without making them wait. Chosen over showing nothing (cleanup is invisible and harmless), which would leave a removed folder or a still-running worker unexplained for a few seconds.
**Decided without you.**

### 4. A cleanup that fails says so on the timeline only
**Decision:** If background cleanup cannot remove something, the label goes away and the timeline records what was kept, as it does today ("talk worktree kept — …"). No banner or toast. The server's existing boot and hourly sweeps collect what was left.
**Why:** The merge already succeeded and a leftover folder harms nothing. Chosen over a warning banner on the merged feature, which would ask the human to act on something the sweeps fix by themselves.
**Decided without you.**

### 5. A merge conflict answers as it does today
**Decision:** A conflict still comes back on the click, with the same toast, banner and "resolve with agent" button. Nothing about that path changes.
**Why:** The conflict is known as soon as git tries the merge, which stays inside the click.
**Decided without you.**

### 6. Archive answers at once
**Decision:** Archive marks the feature archived and answers; removing its workers and its folder (only when clean, as today) runs in the background behind the "Cleaning up…" label.
**Why:** Same reason as merging. If the feature is unarchived while cleanup still runs, its folder is re-made at its next chat launch, as already happens for any missing folder.
**Decided without you.**

### 7. Completing an epic answers once it is merged to main and closed
**Decision:** Complete answers once the epic's branch is merged to main and the epic is marked completed. Stopping its agent and removing its folder and branch run in the background. "Merge to main" on its own still waits for the git merge, since that is the merge itself, but its "Merging…" state survives a reload like a feature's.
**Why:** The merge to main switches the human's own checkout and cannot be moved out of the click without changing what it does.
**Decided without you.**

## Build notes

One small server module keeps an in-memory note of what is running for a feature or an epic: "merging" with its current step, or "cleaning up". Merge, Archive, Complete and Merge to main set it as they go and emit an event each time it changes, so the open page updates over the existing push stream. A feature's full read and the epic's list row carry it, which is what makes a reload show the merge still running. The same module runs the cleanup after the answer: each piece in the old order, each failure caught and recorded as an event, never thrown, and the note cleared at the end. A chat launch or a worktree re-add on a feature whose cleanup is still running waits for it to finish first, so the two never fight over the folder.

The folder delete that today falls back to a blocking `rmSync` (and the scenario-data delete) become non-blocking deletes, so a large `node_modules` can no longer freeze the server.

On the web, the Merge dialog reads the step for its busy button, the feature header shows "Cleaning up…" while the note says so, and the epic's Merge to main / Complete read their busy state from the list row as well as from their own click.

Tests: the existing merge, archive and epic-complete service tests keep their assertions about what happened, but await the background cleanup through the module before checking the folder and workers are gone. New tests prove the click returns before cleanup finishes, that a failing cleanup step does not stop the next one, and that the busy note shows in a feature's full read mid-merge. No new scenario: the busy note lives in the server's memory and lasts seconds, so no seed can reach it. The existing "Feature ready with scenarios" scenario lands on a feature ready to merge; merging it there shows the steps and the "Cleaning up…" label.

A server restart mid-cleanup: feature folders and workers are collected by the boot and hourly sweeps; an epic's folder and branch after Complete are not (those sweeps skip epic folders), which is rare and harmless, and left as is.

Left out: making the epic's merge to main itself faster (it switches the human's checkout to main and back; merging without a checkout is a separate change), offered as a backlog feature.

Review stall (finding: "the server stops answering while the folder is removed"): not reproduced. The review ran at load average ~31. On the branch's own server, seeded from "Feature ready with scenarios", with a 20,000-file folder, reads during the removal took 4-63 ms. With the CPU four times oversubscribed they took up to 111 ms. The "Cleaning up…" note was on the feature's read throughout. The removal path itself never blocks: a direct probe saw at most a 25 ms pause. No change made.

## Review summary

- Shipped: 2026-11-30
- 7 commits · 26 files

### Review · drive review

- Outcome: dropped

- **The page still waits for the folder removal: the server stops answering while it runs, so "Cleaning up…" never shows** (defect, high) — accepted, not fixed: Not reproduced. I ran the branch's own server on the same scenario with a 20,000-file folder: reads during the removal took 4–63 ms (up to 111 ms with the CPU four times oversubscribed), and feature.get showed "Cleaning up" the whole time. The removal path never blocks (a direct probe saw at most a 25 ms pause). The stall matches the review's load average of about 31 from another feature's tests, not this code. Recorded in brief.md build notes (2e… commit after 153c01ec).
- **No scenario reaches an epic with its own branch, so the epic's "Merging…" across a reload was not driven** (observation, low) — open
