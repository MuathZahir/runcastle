Raised by the review of the private usage dashboard. Today day-1 and day-7 retention both count an install as "returned" if it pinged on any later day at all (the human's agreed definition, shared by the terminal report `bun run ping:stats` and the dashboard). So day-7 retention says little about whether people stay: an install that came back once on day 2 and never again counts. A sharper definition might be "pinged again on day 7 or later" (and "day 1 or later" for day-1), or a weekly cohort table. Changing the definition is the human's decision and changes both the terminal report and the dashboard together (the maths is shared in services/ping/src/stats.ts). Must not swallow: any change to what is collected or the pings table.

## Added by the orchestrator, 2026-12-10

## Decided with the human (in the Admin Dashboard epic's chat)

Asked whether to make the retention numbers stricter before the epic closes, the human answered "Build it now." The definition put to them, which that answer accepts:

- **Day-7 retention** counts only installs seen again **on day 7 or later** after their first day.
- **Day-1 retention** counts only installs seen again on day 1 or later.
- The change lands in the shared maths (`services/ping/src/stats.ts`), so the dashboard at `ping.runcastle.dev/admin` and the terminal report (`bun run ping:stats`) change together and keep showing the same numbers.
- The one-line definition printed under the figures, on both, is reworded to match.

**Must not swallow:** any change to what is collected or the `pings` table; a weekly cohort table or any new chart (offer it as backlog if it seems worth it); deploying anything.

**Understood:** the dashboard is merged into the epic's branch but not deployed, so nobody has started reading the old numbers yet. No migration or "old versus new" note is needed.

## Build notes

- `buildReport` in `services/ping/src/stats.ts` now counts day-N as "newest ping on or after first day + N". Day-1 gives the same numbers as before (one row per install per day); only day-7 gets stricter.
- Definition reworded on the dashboard, the terminal report and the ping README. New test: back on day 2 only, exactly day 7, and last seen day 6.
- `services/ping` typecheck shows 9 errors from the terminal script and tests, the same 9 as on the base; not this feature's.

## Review summary

- Shipped: 2026-12-10
- 2 commits · 6 files

### Review · gates review

- Outcome: dropped

- **Dashboard and terminal report change what users see, but the review was set to reading only** (defect, low) — fixed: Looked at both on b5d6494a with sample data (back on day 2 only, back on day 7): the terminal report prints day 1 100% (3 of 3), day 7 50% (1 of 2) with the new definition line, and the dashboard was rendered from the real page code and screenshotted with headless Chrome. It shows the same figures, with the reworded definition under the retention panels.
