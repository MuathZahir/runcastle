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
