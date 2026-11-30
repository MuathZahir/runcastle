## Purpose

The human said: "the design server sometimes takes forever to start. I would click on the design card in the chat. The design tab opens showing a fully white screen. I have to wait sometimes a full minute for the designs to load... This also happens when tweaks are changed, the whole tab turns white for some time then the page loads." This feature makes the Design tab say what it is doing and load much faster, on any project.

## Decided with the human (2026-11-30)

- What: no more white Design tab. It shows it is loading, and the design arrives faster, both on opening a design card and after a tweak changes. After the audit they agreed the cut this feature is part of ("Go for it").
- Where: the Design tab of the web app, the server's design-server service and the proxy that passes the page to the browser.
- Who: the human, over an SSH tunnel. It must work for every runcastle user's project, not only runcastle's own frontend: no fix may depend on a project's own Vite config.

## Understood (audit by the orchestrator's subagents, 2026-11-30 — verify before relying on a line number)

- Path: `DesignTab.tsx` renders `DesignView` (`DesignView.tsx`); `useDesignServer` polls `design.status` and calls `design.start` once if the server is down. `startDesignServer` / `spawnDesignServer` (`packages/server/src/services/design.ts:~190-420`) run the recorded command and mark it ready when it prints a localhost URL, bounded at 60 s. The iframe (`DrivePanel.tsx:~408`) points at the proxy port, 4512 plus 2 (`design-address.ts:~38`, `routes/design-pass.ts`).
- No loading state: the iframe is white until the page paints. The only notice is a "Can't embed?" hint after 6 s (`EMBED_TIMEOUT_MS`, `DrivePanel.tsx:33`), which is misleading here.
- "Ready" means the dev server is listening, not that it can serve the page: a Vite dev server pre-bundles dependencies on the first request, so the first page waits with nothing shown.
- The server stops after 30 idle minutes (`design.ts:~58-64, 500-520`; the tab heartbeats every 60 s while visible). Of 155 recorded stops, 115 were idle timeouts, so most clicks start it cold.
- One measured page: 131 requests, 16.2 MB, unminified and uncompressed. The proxy strips `accept-encoding`, so nothing is compressed over the tunnel; 108 of the 131 requests revalidate one by one on every reload. On localhost: 128-163 ms direct, 220-536 ms through the proxy. Over a tunnel 16 MB is roughly 6-26 s.
- Tweaks: runcastle's web code does not reload the iframe on a tweak (`frameKey` changes only on Back or Reload; tweaks travel by `postMessage`, see `design.md` §4 and `use-design-report.ts`). The white flash therefore comes from inside the page or from the dev server doing a full reload. Not reproduced.
- The lead's design guidance (`design.md` §3 in the skill pack) says nothing about warming the server or keeping pages light.

## Open

- The cause of the white flash on a tweak: reproduce it first (a design server for `the-new-slide-plays-only-on-a-click` was running on 2026-11-30), then fix what it shows. If the cause is how leads write design pages, the fix is a sharper line in the design guidance.
- How long the design server should stay up when idle. It costs memory while it waits; pick a value, say it in "Decided without you".
- Cold-start time and real tunnel timing were not measured. Measure before and after.

## Must not swallow

- A redesign of the Design tab or of tweaks: a loading state and speed only.
- The test drive's own dev server and its readiness timeouts.
- How long agent processes stay up when idle: that is "Agents stay ready longer".

## Ordering

Starts now, alongside "Chats open fast", "Updates fetch only what changed" and "Merge answers right away". Nothing waits on it.

Involve me in: Result only
