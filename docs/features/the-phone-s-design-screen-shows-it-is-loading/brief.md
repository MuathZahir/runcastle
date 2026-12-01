Parked by "The Design tab shows it is loading", which covered only the desktop Design tab: its brief named the Design tab of the web app. The phone's Design screen goes through the same pass-through, so it already gets the gzip and the frame script's messages, but it still shows a white frame while the server starts, the page loads, or the page reloads itself. The waiting look to reuse is `DesignWaiting` / `DesignFrameLoading` (apps/web/src/components/design/DesignWaiting.tsx). Must not swallow a redesign of the phone's Design screen. The "Slow design server" scenario reaches every waiting state.

## Decisions

### 1. The phone's Design frame gets the desktop's loading cover, unchanged
**Decision:** While the page in the phone's Design screen loads, or reloads itself after a change, it is covered by the same look and words as the desktop Design tab: "Loading the design…" or "Reloading the design…" with the files counted, and after 8 seconds the note that a first open can take a minute, with "Open it in a new tab". Nothing else on the phone's Design screen changes. It is for anyone who opens a design on their phone.
**Why:** The human agreed ("Alright", 2026-12-01). The starting and opening states already shared the desktop look; only the page's own load was white. Chosen over phone-specific words, so the two never drift apart.
