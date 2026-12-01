## Purpose

The human said: "I feel like the whole thing is not as snappy as it needs to be." They use runcastle over an SSH tunnel, where every round trip is felt. Today most clicks wait for the server's answer, then a refetch, before the screen changes. This feature makes the screen respond to the click itself.

## Decided with the human (2026-11-30)

- What: clicks and navigation respond at once. After a full audit they agreed the cut this feature is part of ("Go for it").
- Where: the runcastle web app.
- Who: the human, over an SSH tunnel.
- Behaviour and looks stay the same, only faster. If the server refuses an action, the screen must go back and say so.

## Understood (audit by the orchestrator's subagents, 2026-11-30 — verify before relying on a line number; "Updates fetch only what changed" will have changed the refresh code by the time this starts)

- Opening a feature for the first time shows a skeleton (`apps/web/src/components/Workspace.tsx:171`, `FeatureSkeleton`): `feature.get` has no placeholder data, no prefetch on hover and no seed from its list row.
- About 99 `useMutation` sites; only project reorder (`ProjectRail.tsx:88,104`) updates optimistically, and sending a message shows a pending bubble (`lib/use-thread.ts:366`). Start, Accept, settings (`SettingRow.tsx:284-287` just invalidates) and feature-row actions (`feature-row-actions.tsx:33`) wait for the server, then a refetch.
- Accepting a routing card runs its pieces one at a time on the server (`packages/server/src/services/routing.ts:147-262`), roughly 1-3 s per piece.
- Markdown rendering (react-markdown, remark) sits in the startup bundle and could load lazily; startup is about 400 KB gzipped of JavaScript and otherwise fine.

## Open

- Which clicks matter most to the human. Start with opening a feature, Start, Accept and settings; ask in the feature's chat only if the list is unclear.

## Must not swallow

- Merge, Archive and closing an epic: "Merge answers right away".
- Which queries refetch on a live event: "Updates fetch only what changed".
- Chat opening and rendering: "Chats open fast".
- Any visual redesign.

## Ordering

Waits on "Updates fetch only what changed", because both change how the app refreshes its data. Starts by itself when that merges.

Involve me in: Result only

## Decisions

### 1. What the human gets
**Decision:** Clicks and navigation in the runcastle web app respond at once, for the human using it over an SSH tunnel. Behaviour and looks stay the same, only faster. If the server refuses an action, the screen goes back and says so.
**Why:** The human's words, agreed with the orchestrator on 2026-11-30.

### 2. Which clicks this covers
**Decision:** Opening a feature, Start on a draft, Accept on a routing card, saving a setting, and the feature-row menu's Unarchive and Delete. Merge, Archive and closing an epic stay with "Merge answers right away"; chat opening with "Chats open fast".
**Why:** The four the brief names first, plus the two row actions that share the same "wait, then refetch" shape. Chosen over a sweep of all ~99 mutations, most of which are rare or already instant enough.
**Decided without you.**

### 3. Opening a feature
**Decision:** The app starts loading a feature when the pointer rests on its row (or the row gets keyboard focus), so the page is usually ready by the click. When it is not, the loading page already shows the feature's real title from the list instead of a grey bar.
**Why:** Shows the true page sooner without ever drawing buttons from half-loaded data. Chosen over drawing the whole page from the list row, which could show a wrong next-step button for a moment.
**Decided without you.**

### 4. Start
**Decision:** Start flips the page to its started state at once and lands on the chat while the server cuts the branch and launches the lead. If the server refuses, the page goes back to the draft and shows the refusal.
**Why:** Today the button spins through two server calls and two refetches. Chosen over keeping the spinner and only trimming the refetches.
**Decided without you.**

### 5. Accept on a routing card
**Decision:** The server answers Accept once each piece has its home (feature created, epic messaged). It no longer waits for each new feature's lead to launch first; a lead that fails to launch is still logged, as today. The spinner stays on the button until that answer.
**Why:** The pieces' results (new features, new epics) only exist once the server makes them, so the card cannot honestly claim them early; the lead launch is the slow part and nothing on the card waits on it. Chosen over showing the card as accepted before the server answers.
**Decided without you.**

### 6. Settings and row actions
**Decision:** A saved setting shows its new value at once, and the field stays usable; a refusal puts the old value back with the message beside the field, as today. Unarchive and Delete move or remove the row at once; a refusal brings it back with a toast.
**Why:** The common "change shows, undo on refusal" pattern, which the project reorder already uses.
**Decided without you.**

### 7. Markdown loading left out
**Decision:** The markdown renderer stays in the startup bundle.
**Why:** It is not a click, and loading it late would make chats flash plain text first, which is "Chats open fast"'s ground. Chosen over loading it lazily here.
**Decided without you.**

## Build notes

One small shared helper in the web app does the "change the cache now, put it back and say so on refusal, then settle with the server" pattern, built from the project reorder's hand-rolled version; Start, settings, Unarchive and Delete use it. Refusals reach the human the way each spot does today (toast, or the inline line for settings and Start).

Opening a feature: hover and focus prefetch on every feature row that opens a feature (sidebar, epic lists, all-features list, home), throttled so sweeping the list does not flood the tunnel. The loading skeleton takes an optional title read from the cached list row.

Accept: on the server, the routing step stops awaiting each quick feature's lead launch; launches run after the reply, errors logged as now.

Tests: pure tests for the helper (apply, roll back, settle), happy-dom tests for settings rollback and Start's revert, and a server test that Accept answers before a slow lead launch finishes. The drive check is clicking each covered action on the "Project home" and "Feature never run" scenarios.

## Review summary

- Shipped: 2026-12-01
- 13 commits · 30 files

### Review · drive review

- Outcome: dropped

- **While Start is still out, the started page reads "Idle" with an empty "New chat", so nothing says the lead is starting** (defect, medium) — fixed: f1a4e19e: while the page's Start is out, the chat shows its waiting screen with Start busy and disabled and the composer locked, instead of an empty "New chat". Test in feature-chat-start.test.tsx.
- **For a feature in an epic, the loading page's crumb leaves out the epic, so the title jumps right when the page lands** (defect, low) — fixed: f1a4e19e: the loading page puts the epic's crumb before the title, read from the cached list row and thread list, as the page does. Test in feature-skeleton.test.ts.
- **No scenario reaches a routing card with a quick feature, so Accept's changed path was not driven** (observation, low) — open
