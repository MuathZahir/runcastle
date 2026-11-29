Found while driving the scenarios of scenarios-for-the-screens-no-review-could-reach (shipped 2026-11-29): after Accept on a routing card, nothing shows for about 3 seconds before the "N routed" pop-up. A new user will think the click did nothing and click again. Two earlier features could not take it ("Small leftovers before publishing" was past its review; "One consistent look across the app" did not include it).

Give the Accept button the app's standard busy state for that wait: disabled against a second click, in the look "One consistent look across the app" (shipped 2026-11-29) settled. Read apps/web/STYLE.md first and reuse the existing button primitive's busy state if it has one. Check a second click cannot route twice.

Reproduce and prove it with the "New work finds its own home" scenario.

Must not swallow: any other change to the routing card, or making the routing itself faster.

Involve me in: Nothing

## Decisions

### 1. The card stays up, busy, until you land
**Decision:** After Accept, the routing card stays where it is and its Accept button shows the app's standard busy state (the `Button` primitive's spinner, disabled). That lasts the whole wait, until the app opens where the work went and the "N routed" pop-up shows. Nothing else on the card changes.
**Why:** The button already had a busy state, but the card vanished as soon as the server recorded the routing, while the server was still stopping the New chat's agent and the lists were still refreshing. That left the blank ~3 seconds. Keeping the card is the smallest change that shows the wait where the click happened. The alternative was a separate "Routing…" line in the card's place.
**Decided without you.**

### 2. A second Accept never routes twice
**Decision:** Accept, a second click and Ctrl/⌘+Enter are all ignored while an accept is in flight, on the screen and on the server.
**Why:** The disabled button alone can lose to a fast double click or key repeat, since the busy state draws a moment after the click. The alternative was trusting the disabled button and the server's existing "card no longer open" check, which two near-simultaneous requests could both pass.
**Decided without you.**

## Build notes

The routing card's dock keeps the card it accepted while the accept is in flight, so the server's "routing done" update can no longer pull the card away. It lets go once landing has finished (or on an error, when a fresh card may replace it). The landing step's wait (refreshing the lists, then opening where the work went) counts as part of the accept. A ref guard in the dock ignores repeat accepts that arrive before the busy state draws. The server also refuses a second route of a card whose accept is still running.

Tested at the dock level with the existing component-test tier, and on the server with a test for the in-flight refusal. Proved by driving the "New work finds its own home" scenario. Routing speed and every other part of the card are left out, as the brief says.

## Review summary

- Shipped: 2026-11-29
- 4 commits · 6 files

### Review · drive review

- Outcome: dropped

- **The ~3 s wait didn't happen on this drive, so I proved the long wait with a reply slowed in the browser** (observation, low) — open
