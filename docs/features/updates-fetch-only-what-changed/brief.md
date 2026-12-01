## Purpose

The human finds the whole app slow and "not as snappy as it needs to be", over an SSH tunnel from another PC. The audit found that every small server event makes the browser re-download nearly everything it shows. This feature makes a live update cost only what it changed.

## Decided with the human (2026-11-30)

- What: the app stops refetching everything on every event. Their words: "I feel like the whole thing is not as snappy as it needs to be. So don't stop at these issues. Audit the whole thing." After the audit they agreed the cut this feature is part of ("Go for it").
- Where: the web app's live-update handling and the server queries it keeps live, the feature list above all.
- Who: the human, over an SSH tunnel.
- Agreed direction: an event refetches only the queries it affects; the feature list is fast to build and small.
- Behaviour and looks stay the same, only faster. Nothing on screen may go stale: the UI must still update at once when something changes.

## Understood (audit by the orchestrator's subagents, measured on the live server 2026-11-30 — verify before relying on a line number)

- The SSE signal carries `projectId` and `featureId`, but `onLive` (`apps/web/src/lib/live.ts:~236`) calls `resyncAll` for every `event` signal, marking about 28 query families stale (`live.ts:340-445`; server side `packages/server/src/routes/stream.ts:28,54`). Even cheap events (`session.tokens_counted`, `design.reported`) trigger it. The server flushes at most one signal per 120 ms.
- The shell keeps `feature.list` live for every project (`apps/web/src/lib/use-notifications.ts:167`, used from `components/Shell.tsx:~31`): one event refetches all 10 projects, about 570 KB raw / 108 KB gzip. The runcastle project alone is 371 KB raw / 73 KB gzip and 170-230 ms; the batch answers when its slowest member does, holding back small reads batched with it (`apps/web/src/trpc.ts:21-34` lists the unbatched paths; `feature.list` is not one).
- `feature.list` (`packages/server/src/services/features.ts:504`) for 313 features: `latestTsByFeature` (`services/events.ts:218`) groups 98k event rows per call, about 87 ms; two full scans of `sessions` per feature (`liveSessionOf`, `featureSessions`) cost about 22 ms. `sessions` has no index on `feature_id`, `project_id` or `kind`.
- `feature.get` runs a lazy token refresh on the read path (`services/features.ts:480`) that can re-read whole transcripts.
- `a-faster-web-app` noted the wide invalidation but did not narrow it.

## Open

- How to tell the shell what needs the human in other projects without their full feature lists (a slim per-project count is the audit's suggestion).
- Whether shipped features need to be in the live list at all, or can load on demand.

## Must not swallow

- How a chat's log is downloaded, folded or rendered: that is "Chats open fast", running alongside. Change `live.ts` for query invalidation only.
- Instant feedback on clicks (optimistic updates, prefetch on hover, seeding a feature from its list row): that is "Clicks respond at once", which waits on this feature.
- Token counting itself and other server freezes: "The server never freezes". Moving the lazy token refresh off `feature.get`'s read path is yours; how tokens are counted is not.

## Ordering

Starts now, alongside "Chats open fast", "Merge answers right away" and "The Design tab shows it is loading". "Clicks respond at once" waits on this one.

Involve me in: Result only

## Decisions

Check first: 3, 4

### 1. What this feature does
**Decision:** The app stops refetching everything on every event: an event refetches only the queries it affects, and the feature list is fast to build and small. Behaviour and looks stay the same, only faster; nothing on screen may go stale, and the UI still updates at once when something changes. For the human, over an SSH tunnel.
**Why:** The human's words and the agreed direction, copied from the brief.

### 2. A live update refreshes only its own feature and project
**Decision:** A change to one feature refetches that feature's data and its own project's lists, never another feature's or another project's. A change in another project refreshes only that project's small summary (decision 3). A project-wide change (settings, a project chat, a rename) still refreshes that whole project, and a reconnect after a dropped stream still refreshes everything.
**Why:** Today every event, even a token count in another project, refetches about 28 kinds of data for every project. Chosen over keeping the wide refresh and only making each read cheaper, which would still resend everything over the tunnel.
**Decided without you.**

### 3. The tab title, project rail and Projects home read a small per-project summary
**Decision:** The shell stops loading every open project's full feature list. Each project gets a small summary instead: how many features it has, how many shipped, and the rows of its features in flight (what waits on you and what is working). The tab title's count, the rail's dots and the Projects home cards read it and look the same. The project you are in still loads its full list for its sidebar.
**Why:** The full lists of all 10 projects are about 570 KB per event; the summaries are a few KB. This answers the brief's first open question the way the audit suggested. Alternative: keep the full lists and only narrow when they refetch.
**Decided without you.**

### 4. Shipped features stay in the list; one feature's change resends only its own row
**Decision:** Shipped features stay in the sidebar's list, so All features, dependencies and duplicate-title warnings keep working as now. Instead, when one feature changes, the browser fetches only that feature's row and swaps it into the list. The whole list is fetched only when its shape can change: a feature is created, deleted, changes status, or its dependencies or up-next mark change, and on reconnect. The list also stops sending fields no screen reads from it (the one-liner and five others), roughly halving it.
**Why:** Answers the brief's second open question. Loading shipped features on demand would change what several screens show and need its own design. Alternative: load shipped features only when All features opens.
**Decided without you.**

## Build notes

**The signal carries its scope and type.** The server's live signal for an event gains the event's type; a turn signal gains its session's project and feature. The stream still flushes every 120 ms but coalesces per project and feature instead of keeping only the last signal of the window, merging the types it saw. A signal without types (an old server, or a window that saw more than 24 kinds of change) is treated as touching everything in its scope. The scoping rules live in `apps/web/src/lib/live-scope.ts`.

**The browser invalidates by scope, in one pass over the cache.** A pure function decides, from a query's key and the signal's scope and types, whether that query is affected: feature-keyed reads only for that feature, project-keyed reads only for that project (minus the few that move only on project-wide or specific types: prep, the project chat, project notes, the landing branch, settings), and a short global set. A project-wide signal covers every query of its project and the features the cache knows belong to it. Each scope is serialised the way the full resync is today, so a busy feature cannot cancel its own refetches. Reconnect and a malformed frame still resync everything.

**The feature list is patched by row.** A new read returns the rows of chosen features; a feature-scoped signal whose types cannot change other rows (anything but `feature.*`) fetches just those rows and swaps them into the cached list, falling back to the full list when a row is missing. The list drops fields nobody reads from it, and its newest-activity stamp comes from an indexed per-feature lookup instead of grouping every event of the project; `sessions` gains indexes on feature and project.

**The shell reads per-project overviews**: total, shipped, and the rows of active features. `feature.get` no longer recounts tokens on its read path: the recount runs after the answer, at most once per feature per 30 s (turn ends already count tokens).

**Tests** sit at the existing seams: the stream test (coalescing per scope), the live tests (which queries a signal touches, row patching), the feature-list tests (rows, overview, slim fields) and the portfolio and title tests.

**Left out:** chat log download and rendering ("Chats open fast"), optimistic updates and prefetch ("Clicks respond at once"), how tokens are counted ("The server never freezes").

## Review summary

- Shipped: 2026-11-30
- 8 commits · 44 files

### Review · drive review

- Outcome: dropped

- **Live signal's type list is capped at 24 and silently drops later types; the browser never treats a full list as "anything changed"** (defect, low) — fixed: fb89820d: past 24 types the server now sends the signal with no types at all, which the browser already reads as "any type changed" (whole project refetched). Test in live-stream.test.ts covers the cap and the drop.
