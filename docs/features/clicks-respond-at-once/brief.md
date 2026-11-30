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
