Parked by "The Design tab shows it is loading", which covered only the desktop Design tab: its brief named the Design tab of the web app. The phone's Design screen goes through the same pass-through, so it already gets the gzip and the frame script's messages, but it still shows a white frame while the server starts, the page loads, or the page reloads itself. The waiting look to reuse is `DesignWaiting` / `DesignFrameLoading` (apps/web/src/components/design/DesignWaiting.tsx). Must not swallow a redesign of the phone's Design screen. The "Slow design server" scenario reaches every waiting state.

## Decisions

### 1. The phone's Design frame gets the desktop's loading cover, unchanged
**Decision:** While the page in the phone's Design screen loads, or reloads itself after a change, it is covered by the same look and words as the desktop Design tab: "Loading the design…" or "Reloading the design…" with the files counted, and after 8 seconds the note that a first open can take a minute, with "Open it in a new tab". Nothing else on the phone's Design screen changes. It is for anyone who opens a design on their phone.
**Why:** The human agreed ("Alright", 2026-12-01). The starting and opening states already shared the desktop look; only the page's own load was white. Chosen over phone-specific words, so the two never drift apart.

## Build notes

The desktop panel's page-load tracking (listening for the frame script's "loading" and "leaving" messages, and the frame's own `load`) moved out of the drive panel into one shared hook. The desktop Design tab and the phone's Design screen both use it, so their covers cannot drift apart. The phone puts the same cover over its frame. Its screen stays mounted while the frame comes and goes (server stopped, connection check), so the wait starts again each time the frame returns.

Tested in the phone's Design screen tests (cover until load, files counted, reload heard by origin, the slow note's link) beside the existing desktop ones, which pass unchanged. The "Slow design server" scenario reaches every state on the phone too.

## Review summary

- Shipped: 2026-12-02
- 3 commits · 6 files

### Review · drive review

- Outcome: dropped

- **The 8-second "first open can take a minute" note is seen only in text; both pictures of it caught the page already loaded** (observation, low) — open
- **Approve is offered while the loading cover still hides the design, on phone and desktop alike** (observation, low) — open
