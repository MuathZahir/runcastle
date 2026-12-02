Found by the review of "The phone's Design screen shows it is loading". Approve is meant to be offered only on a design the human can see (designs-and-the-plan decision 8), but on both the phone and the desktop Design screens it shows as soon as the server is up and reachable, while the loading cover still hides the page. The shared page-load hook (`useFrameWait`) now knows when the page has loaded, so Approve could wait for that. Not fixed there because the phone feature's scope was only the cover. Must not swallow a redesign of the Approve flow or of either Design screen.

## Decisions

### 1. Approve hides again while the design reloads itself
**Decision:** When the design's page reloads after a change and the loading cover comes back, Approve hides until the page has loaded again.
**Why:** The cover hides the page then, and the human's rule is that nothing is approved unseen. Chosen over keeping Approve up through a reload, which would offer it over a cover.
**Decided without you.**

## Build notes

Both Design screens now gate Approve on the page-load hook's "loaded" as well as on the server and pass-through being up. On the phone that is one more condition on the button. On the desktop the frame lives inside the shared drive panel, so the panel gained an optional "told when my own frame has loaded" callback, which the design view folds into what it tells the Design tab; drives (kept frames) never use it. The desktop view forgets "loaded" whenever its frame goes away, so a server that drops and comes back starts the wait over.

Tested at the existing component tests for the desktop Design tab and the phone Design screen: no Approve while the cover is up, Approve once the frame loads, none again during a reload.

## Review summary

- Shipped: 2026-12-02
- 2 commits · 7 files

### Review · drive review

- Outcome: dropped

- No findings
