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
