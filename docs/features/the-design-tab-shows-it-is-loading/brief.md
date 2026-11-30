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

## Decisions

Check first: 3, 4, 1

### 1. The Design tab says what it is waiting for, at every step
**Decision:** From the click to the finished page, the tab shows one waiting look (a spinner, a line and a detail) in place of white: "Starting the design server…" with the seconds counted, "Opening the design…", then over the frame "Loading the design…" with how many of the page's files have arrived, and "Reloading the design…" when the page reloads itself after a change. After 8 seconds it adds that a design server's first open can take a minute, with "Open it in a new tab". That replaces the "Can't embed?" note on the Design tab; the test drive keeps its note unchanged.
**Why:** The human asked that the tab never be white and say what it waits for. Chosen over a bare spinner, which says nothing about progress.
**Decided without you.**

### 2. The pass-through compresses what it passes on
**Decision:** Runcastle's pass-through (the proxy between the browser and a feature's design server) gzips text, scripts, styles and JSON for any browser that accepts it. On a 12 Mbit/s link with 50 ms latency, opening runcastle's own designs page took 9.6 s for 13 MB before this change.
**Why:** The pages are unminified and the proxy sent them raw, which is most of the wait over an SSH tunnel. It works for every project, with no change to the project's own dev-server config. Chosen over asking each project to compress, which most dev servers do not do.
**Decided without you.**

### 3. Runcastle adds one small script to design pages as they pass through
**Decision:** When the pass-through sends a design page's HTML, it adds one script tag, served by runcastle itself. The script tells the Design tab when the page starts reloading and how many files have loaded, which is what lets the tab cover a reload instead of going white. It does nothing outside a frame, and it is never added to the project's files.
**Why:** The page runs on another port, so the tab cannot see it reload. Only the page can say so. Chosen over leaving reloads white, the other half of what the human described.
**Decided without you.**

### 4. An unwatched design server now stays up 2 hours, not 30 minutes
**Decision:** A design server stops after 2 hours with no Design tab open on it, up from 30 minutes. The stopped notice says so.
**Why:** 115 of the last 155 stops were idle stops, so most clicks started a cold server. A Vite dev server holds a few hundred MB while it waits; 2 hours covers a working session. Alternatives: 1 hour (less memory, more cold starts), or no idle stop.
**Decided without you.**

### 5. The white flash after a tweak: covered and faster, and the design guide warns about it
**Decision:** I could not reproduce a reload from a tweak itself: runcastle never reloads the frame for one. The white flash comes from the page reloading in full. That happens when Vite cannot swap an edited file in place, or when a design page switches state by setting the address (`location.search = …`, as some of runcastle's own pages do). Decisions 1 to 3 now cover a reload and make it faster. The design guide for leads gains one line: switch states and tweaks in place, never by reloading the page.
**Why:** It fixes what the human sees whatever caused the reload. Chosen over rewriting each existing design page, which this feature must not swallow.
**Decided without you.**

## Build notes

The pass-through (`routes/design-pass.ts`) gzips compressible responses with a streaming `CompressionStream`. It weakens a strong ETag when it compresses, so revalidation still answers 304. It injects `<script src="/__runcastle/frame.js">` into HTML that a browser opens as a page or a frame, and serves that script itself, so a page's Content-Security-Policy `'self'` allows it. The script posts `{ type: 'runcastle-frame', phase: 'loading' | 'leaving', files? }` to its parent. The message type lives in core beside the design report.

The Design tab's frame (`DrivePanel`, own-frame branch only; a drive's kept frame is untouched) listens for those messages from its own frame. "Leaving" marks it not loaded again; the frame's `load` event marks it loaded. Chrome delivers "leaving", sent as the page unloads, with no source window, so that one message is accepted by the frame's origin instead (found by the review, proven in Chrome). `DesignView` passes a `loading` cover that renders the waiting look. The starting, looking and opening states use the same look.

Tested at the seams that exist: `design-pass.test.ts` (compression, injection, the script, 304s), `design-view.test.tsx` and `drive-panel` tests (the cover, the reload message, the drive keeping its note), `design-server.test.ts` for the idle value. Measured before and after with Chrome's own throttling at 12 Mbit/s and 50 ms. The scenario "Slow design server" (`.runcastle/scenarios/designs/slow-design-server.ts`) holds every waiting look on screen: a server that starts in 10 s, a slow page, and buttons that reload it.

Left out: the phone's Design screen keeps its current frame (same proxy, so it gets the compression, but no cover). There is no warm-up request: a cold Vite start added only about 1.7 s locally.

## Review summary

- Shipped: 2026-11-30
- 5 commits · 14 files

### Review · drive review

- Outcome: dropped

- **"Reloading the design…" never shows on a real reload: Chrome delivers the page's "leaving" message with no source, and the Design tab drops it** (defect, high) — fixed: 5e6be020: the Design tab now hears a `leaving` message with no source when its origin is the frame's own origin. The test sends what Chrome sends (source null). Proven in real Chrome on the new Slow design server scenario: "Reloading the design…" covered the frame 2.5 s after clicking a self-reloading button and cleared when the page was back.
- **No scenario reaches a slow design server or a design page that reloads itself** (observation, low) — open
