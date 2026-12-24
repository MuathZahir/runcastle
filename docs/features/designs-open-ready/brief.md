The human wants "test drives and design mode [to] load at least 10x faster". This feature is the design mode part: when you open a feature whose agent has a design waiting for you, the design should be ready by the time you open the Design tab.

## Must not swallow

- Starting a design server for a feature with no design waiting for the human.
- Test drives: the Parallel Test Drives epic has those.
- Changing the design server's 2-hour idle stop.

## Decided with the human

On 2026-12-23 I asked whether runcastle may start the design server and load the design in the background when they open a feature that has a design waiting for them. They took my pick: "Yes, only when a design is waiting for me". The question told them it costs a few hundred MB per such feature until the 2-hour idle stop, and that slow opens are now rare.

They accepted the cut at "Result only", with this one starting by itself after "Chats open in an instant" merges.

## Understood (2026-12-23, from a helper's reading of the event log since 30 November and the code)

- From click to page running: 21.2 s median and 32 s at the slow end when the server is stopped (13 opens); 4.8 s and 14.7 s when it is running (94 opens). Slow opens were 3 of the last 70, probably undercounted.
- A stopped server prints its address after 3.7 s median. The other 17 s or so is inferred to be the project's dev server preparing files on the first request. Nobody measured that directly.
- That inference disagrees with `the-design-tab-shows-it-is-loading`, whose build notes say a cold Vite start added only about 1.7 s locally, and left out a warm-up request for that reason. **Measure where the 17 s goes before building anything that relies on it.**
- If the inference holds, fetching only the page's HTML would not be enough: the files it imports have to be requested too.
- The desktop shows only the current view, so leaving the Design tab and coming back loads the frame again (about 5 s). Keeping the frame alive was not put to the human. One risk noted there: all features share one proxy cookie (`design-pass.ts:196`).
- One page load was 131 requests, 108 of them checks of unchanged files. Skipping those checks risks showing an old design, so I advise against it.

## Open

- How to load the page ahead of time for any project, whatever its dev server. Runcastle's own code must not depend on one tool or language.
- What counts as "a design waiting for me", and whether opening the feature on the phone counts too.

## Ordering

Starts by itself once `chats-open-in-an-instant` merges, because both change what happens when a feature is opened.

Involve me in: Result only

## Decisions

### 1. Only a design waiting for you

**Decision:** Opening a feature starts its design server and loads the design in the background only when a design is waiting for you ("Yes, only when a design is waiting for me").

**Why:** Your answer on 2026-12-23. Nothing starts for a feature with no design waiting.

### 2. What counts as waiting, and the phone counts too

**Decision:** A design counts until you approve it or the agent drops it, even if you already opened it once. The feature must be active, not a draft, merged or archived. Opening the feature on your phone counts too, and so does a design the agent shows while you have the feature open.

**Why:** You come back to a design you have not approved, and that open is just as slow. Every "waiting" design in today's database belongs to a merged or archived feature, so without the active rule nearly every start would be wasted.

**Decided without you.**

### 3. The whole page loads out of sight in your browser

**Decision:** Runcastle starts the server, then loads the real page out of sight in your own browser. On a computer it does this for up to three waiting designs, one after another, newest first. On the phone it loads the one the Design button opens. Opening the design then shows that same page.

**Why:** Most of the wait is the project's dev server preparing the page's scripts when they are first asked for. For an Expo app on an empty cache the address took 4 seconds and the script 40; the second time the script took 0.2. Only a browser knows which files a page needs, so this works with any dev server.

**Decided without you.**

**Worth knowing:** An Expo design server used about 0.8 GB once settled and briefly 2.4 GB on its first load, more than the "few hundred MB" you were told; runcastle's own used about 0.3 GB.

### 4. Never an old design

**Decision:** When you open the design, runcastle first checks whether any file in the feature's folder changed, or its server restarted, since the page was loaded. If so it loads the page again under the usual loading screen.

**Why:** You said of chats "Only show it at once if nothing changed". The same rule fits here.

**Decided without you.**

### 5. Each open starts fresh

**Decision:** When you leave the design, its page is closed as today, and a new copy is made ready in the background while the design still waits. It does not come back scrolled or clicked to where you left it.

**Why:** Keeping your place was never put to you, so this keeps today's behaviour and only removes the wait.

**Decided without you.**

**Worth knowing:** An animation that plays when a design first appears will have played before you open it; Reload plays it again.

### 6. A failure in the background stays quiet

**Decision:** If the server cannot start in the background, nothing pops up. Opening the Design tab tries again and shows the error there, as today. A server stopped after 2 idle hours is not started again until you open the feature or the design.

**Why:** You did not ask for anything yet, so an error would interrupt you about something you may not open.

**Decided without you.**

Check first: 3, 4.

## Build notes

- Measured on 2026-12-23. Expo with an empty cache: address 3.9 s, HTML 0.07 s, script 40 s, then 0.2 s. With a warm disk cache: script 11.9 s. Runcastle's own Vite with an empty cache: address 2.8 s, HTML 1.0 s, entry script 5.7 s, then 0.4 s. So the inference holds, and fetching only the HTML does nothing.
- The server is asked to start once per opening, also when it already runs: that hands a server a headless run started over to the human, so the run's end does not stop it. The background sends no heartbeat, so the 2-hour stop is as before.
- A server that crashed or failed to start is tried again the next time the feature is opened, not only from the Design tab. It is not retried while the feature stays open.
- The check for changed files and the start go out as requests of their own: in a shared request the check waited for the slowest neighbour, and a ready design could show its loading screen for half a second.
- Two starts at once used to spawn two servers and lose track of one. Starts and restarts of one feature now take turns.
- The hidden frame has the design's real width and is moved to the screen with the browser's state-keeping move. A browser without that move loads the page as before, from a warm server.
- A hidden page's own script can take the keyboard from whatever you are typing in; `inert`, `visibility: hidden` and the frame's `allow` do not stop it (Chrome 156). So the frame has a name the pass-through's script knows: focus calls do nothing until the window around it posts that the page is shown. If a page gets the focus all the same, the web gives it back.
- "Changed" is a stamp over every file git does not ignore (path, size, time) plus the server's start. A change only in ignored files is not seen.
- What a hidden page reports about its state is kept and sent when the human opens it, never before. Loading in the background never marks a design as seen.
- One cookie routes all designs, so a background load could misroute a design open in another tab. The script the pass-through adds to each page now sets the cookie back when that page gets the focus or its tab is shown.
- Test seams: the design service against a real pty, the pass-through as a function, the frame store and the loading hook with a stubbed tRPC, and the "Slow design server" scenario in a real browser.
- Checked in a real browser with the "Slow design server" scenario (server 10 s, page about 9 s): opening the ready design took 0.26 s from the click, against about 10 s for the same page with its server already up. After a file change it loaded again under the loading screen and showed the new page. The phone view moves the same page too.
- Left out: test drives, keeping your place in a design, any change to the idle stop, skipping the browser's checks of unchanged files.

## Review summary

- Shipped: 2026-12-23
- 8 commits · 23 files

### Review · drive review

- Outcome: dropped

- **A ready design sometimes shows "Loading the design" for 0.3–0.6 s on its first open** (observation, low) — open
- **No scenario reaches a design shown while the feature is open, or a real dev server** (observation, low) — open
- **After a design server crashes, reopening the feature does not get the design ready again** (observation, low) — open
