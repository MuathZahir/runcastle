## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. Someone who leaves features running on their own overnight comes back not knowing what happened. This gives them one calm summary of it, and nothing at all when nothing happened.

## Must not swallow

- The queue that answers every waiting question ("One queue for every waiting question"). This feature only opens it.
- A dashboard. The human: "must feel calm and minimalist, never like a noisy dashboard".
- Changing how features merge themselves, how reviews finish, or how a chat's dot clears once seen.
- Reverting anything. It shows where the revert instruction is; it does not run it.

## Decided with the human

Their words, from the brief they brought:

- **Who sees it:** "Solo developers returning to runcastle after running parallel features at `Result only` or `Nothing` overnight or over a few hours."
- **What:** "Tracks a simple `lastSeenAt` cursor (or acknowledges items cleanly) and surfaces a calm, collapsible/dismissible Catch-Up summary on Project Home (and Portfolio Home when returning across projects) only when meaningful autonomous work happened since you last looked".
- **Its three parts:** "Auto-merged while away (`Nothing` level): list of features that merged themselves, with expandable "Decided without you" highlights and one-click revert reference." "Ready to test drive: features that finished review and are waiting for your eyes/merge, linking directly to their Review Package / Test Drive." "Questions waiting: total open Async Grill questions with a one-click "Answer all N questions" button that opens the Global Grill Queue (Feature 1)."
- **Clearing it:** "One-click "Mark caught up" clears the digest cleanly. When nothing happened while away, the digest does not render at all (zero clutter)."
- **Where it lives:** "Digest query/state in `packages/server` + SQLite preference/cursor, calm component in `apps/web` (`ProjectWorkspace` / `PortfolioHome`), tests."
- **Level:** Everything. "design in Design Mode first".
- **Packaging:** everything "must work in the published npm package … on macOS, Windows, and Linux — not just in a monorepo dev checkout."

## Understood

What the epic found in the code on 2026-12-06. Check it on your branch; it settles nothing.

- The project's home is the New screen in `ProjectWorkspace.tsx`. Under its message box it already shows a "Waiting on you" group (up to 4, features ready to test included) and "Open notes" (`HomeQuickAccess`, `lib/home-groups.ts`). Two of the digest's three parts would repeat that group. Only "merged while away" is not on the home screen today.
- A feature merging itself is recorded as a `feature.shipped` event with `mergedBy: 'runcastle'`, the commit, and the "Decided without you" list on the event (`packages/server/src/services/merge.ts`). The revert line ("To undo it: git revert -m 1 <sha>") is written into the lead's chat (`selfMergeNotice` in `services/features.ts`). So the merged part can be read from events after a cursor, with no new record.
- "Ready to test" is a wait on the feature whose reason starts "Ready to test" (`isReadyToTestWhy` in `packages/core/src/feature-need.ts`).
- There is no per-project "last looked" today. What exists is per chat: `sessions.seen_at`, set when a chat is opened, which clears that chat's dot.
- Runcastle already raises one "Nothing is running" notice on the orchestrator chat when work stops (`services/quiet-watch.ts`). The digest should not say the same thing twice.
- Portfolio Home loads one overview per project; there is no cross-project query. The queue feature will have added a cross-project list of questions by then: read what it built before adding another.

## Open

- Whether the digest keeps all three parts, or is the "merged while away" part plus the question button, leaving "ready to test drive" to the "Waiting on you" group already on the home screen. The epic is asking the human; grill it with them either way.
- What moves the cursor: only "Mark caught up", or also opening the home screen.

## Ordering

Starts by itself when "One queue for every waiting question" merges. Before the epic closes, `bun run typecheck`, `bun run test` and `bun run --filter @runcastle/server build:pkg` must pass.

Involve me in: Everything

## Added by the orchestrator, 2026-12-07

The human settled the first point under "Open". The epic asked: "Which parts should the catch-up have?", explaining that the home screen's "Waiting on you" group already lists features ready to test and features with questions. They answered: "Smaller." That option read: "Merged while away, plus the line with the button."

So the catch-up has two parts, not three:

- the list of features that merged themselves while the human was away, with their "Decided without you" highlights and the revert reference;
- one line saying how many questions wait, with the "Answer all N questions" button that opens the question queue.

"Ready to test drive" is not a part of the catch-up. It stays in the "Waiting on you" group on the home screen. This replaces the three-part list quoted under "Decided with the human".

It follows, as the epic's reading and not the human's words: the catch-up shows only when something merged itself since they last looked. Waiting questions alone should not make it appear, since the home screen and the sidebar already show them. Confirm that with the human when you design it.

Also: `runcastle demo` was dropped from this epic on 2026-12-07, so there is no sample project to account for.

## Decisions

### 1. Who sees it, and where
**Decision:** Solo developers coming back after features ran on their own. It sits on the project's home and on Portfolio Home, and shows only when something happened while they were away; otherwise nothing renders.
**Why:** The human's brief, quoted under "Decided with the human".

### 2. The catch-up is smaller: merges, not "ready to test"
**Decision:** The catch-up lists the features that merged while the human was away, each with its "Decided without you" highlights and the undo command. "Ready to test drive" stays in the home's "Waiting on you" group.
**Why:** The human picked "Smaller" over the three-part list, since "Waiting on you" already lists features ready to test.

### 3. "Mark caught up" empties it
**Decision:** One click on "Mark caught up" clears it. It never reverts anything: it shows the undo command with a copy button.
**Why:** The human's brief.

### 4. No questions line
**Decision:** The catch-up has no line counting waiting questions. It is only the list of what merged while the human was away, so it shows only when something merged.
**Why:** The "Questions waiting" card in the sidebar's foot (and under Portfolio Home's header) already does that job; a second copy inches away would be clutter. The human picked "Drop the line" over keeping it.
Supersedes: the questions line in 2.
