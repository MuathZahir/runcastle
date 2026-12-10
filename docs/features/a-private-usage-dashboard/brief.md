## Purpose

The human asked: "I want to create the admin dashboard for runcastle so I can monitor the number of people using it, etc.." They are marketing runcastle in public and want to see, from any device, how many people use it and whether they stay.

Every runcastle server already posts one anonymous row per install per day to the Cloudflare D1 table `pings` (`install_id`, `day`, `version`, `platform`; `services/ping/schema.sql`), through the Worker at `ping.runcastle.dev` (`services/ping/src/index.ts`). A terminal report (`scripts/ping-stats.ts`, `bun run ping:stats`, feature `an-install-and-retention-report`) already turns those rows into the numbers below. This feature puts the same numbers on a page.

## Must not swallow

- Any change to what is collected, the `pings` table, or the client that sends the ping. The README promises the ping "carries exactly three things"; that stays true.
- The terminal report: it keeps working as it does.
- Deploying anything, setting the real password, or any other action on the human's Cloudflare account. Those are the human's.
- A screen inside the runcastle app (`apps/web`). Users must never be shipped the admin page.
- Cloudflare Access or any other new Cloudflare product, account or paid service.

## Decided with the human

- **What it shows:** "Only what is collected today." Total installs; actives today, over 7 days and over 30 days; new installs per day as a chart over time; day-1 and day-7 retention; the split by platform and by version. Nothing new is measured.
- **Where it lives:** "Private page on ping.runcastle.dev." Served by the existing Cloudflare Worker, for example at `ping.runcastle.dev/admin`, reading the D1 database directly. It should work on a phone.
- **Who sees it:** only the human. Locked with "A password": one they choose, stored as a secret in the Worker and never in the repo. They type it once per device and the browser remembers them. The check includes a limit on wrong guesses.
- **Start it now**, at "Designs and result": the human sees the page's design before it is built, and the result.

## Understood

- The dashboard and the terminal report should show the same numbers by the same definitions. The report's maths (`buildReport` in `scripts/ping-stats.ts`, tested in `services/ping/test/stats.test.ts`) is the reference: "active over N days" counts installs whose newest ping is in the last N days; retention counts any later day, not exactly day 1 or day 7, and the report prints that definition under the figure. Share the maths rather than write it twice, if the Worker can use it.
- This machine has no Cloudflare login, so the page cannot be run against the real database here. Test the numbers and the lock against fake rows.
- The feature ends by telling the human, in its chat, the exact commands to set the password secret and deploy, and what the page looks like before the password is set (it should refuse everyone, not open to everyone).
- On Windows `bunx` splits quoted arguments with spaces; call wrangler's entry point directly, as `services/ping/README.md` describes.
- The data is anonymous counts, so the lock guards against casual snooping, not a determined attacker. It still must not be sloppy: compare the password in constant time, keep the session cookie `HttpOnly`, `Secure` and `SameSite`, and never log the password.

## Open

- The page's look and layout, for the design step with the human. The design mode of runcastle renders screens from `apps/web`; this page lives in the Worker, so settle with the human how they will see the design (a static page with fake numbers is enough).
- How far back the new-installs chart goes, and whether actives get a chart over time too.
- How the wrong-guess limit is kept (the Worker has D1 and no other store today).
- A short section in `services/ping/README.md` on the dashboard: the address, the password secret, the deploy.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Designs and result

## Decisions

Check first: 8

### 1. What it shows
**Decision:** "Only what is collected today." Total installs; actives today, over 7 days and over 30 days; new installs per day as a chart over time; day-1 and day-7 retention; the split by platform and by version. Nothing new is measured.
**Why:** The human's choice in the brief.

### 2. Where it lives
**Decision:** "Private page on ping.runcastle.dev", at `ping.runcastle.dev/admin`, served by the existing Worker and reading D1 directly. It works on a phone.
**Why:** The human's choice in the brief.

### 3. Who sees it
**Decision:** Only the human, locked with "A password" they choose, kept as a Worker secret and never in the repo. Typed once per device; the browser remembers them. Wrong guesses are limited.
**Why:** The human's choice in the brief.

### 4. Involvement
**Decision:** Started now at "Designs and result": the human sees the page's design before it is built, and the result.
**Why:** The human's choice in the brief.

### 5. The new-installs chart covers 30 days
**Decision:** One bar per day for the last 30 days, oldest on the left, today on the right. The terminal report keeps its 14 days.
**Why:** 30 days shows a launch or a post and what came after it, and still fits a phone. Chosen over 14 days (the terminal's) and 90 days (bars too thin on a phone). The design's Tweaks menu switches 14 / 30 / 90 so you can see each.
Confirmed: the human approved the design with chart range = 30 days, actives chart = on.

### 6. A second chart: actives per day
**Decision:** Under the new-installs chart, a chart of how many installs pinged on each day, over the same days. It is worked out from the same rows; nothing new is collected.
**Why:** "Whether they stay" is easier to see as a line over time than as three numbers. Chosen over showing actives only as the today / 7-day / 30-day figures. It is a new figure the terminal report does not print, which is why it is first to check. The design's Tweaks menu turns it off.
Confirmed: the human approved the design with chart range = 30 days, actives chart = on.

### 7. How you see the design
**Decision:** The design is the real page template the Worker will serve, shown beside the chat with sample numbers by a small local server. No Cloudflare login needed.
**Why:** The brief left open how you would see a page that lives outside the app. Chosen over a hand-drawn mock, which would be redrawn when built.
**Decided without you.**

### 8. Wrong guesses: 5 per 15 minutes, kept in a small new D1 table
**Decision:** After 5 wrong passwords in 15 minutes from one network, that network is refused for 15 minutes, and the page says how long to wait. The count lives in a new table, `admin_attempts`, in the same D1 database, holding a hash of the network address (never the address itself) and a time. The `pings` table is untouched. Deploying adds one command, run once, to create the table.
**Why:** The Worker has no other lasting store, and its memory resets too often to hold a count. Chosen over counting in the Worker's memory (free of setup, but easy to get around).
**Decided without you.**

### 9. Staying signed in
**Decision:** A correct password sets a signed cookie that lasts a year and is renewed on each visit. Changing the password signs every device out. The page has a small "Sign out" link.
**Why:** "Type it once per device." Chosen over a 30-day session, which would ask again every month.
**Decided without you.**

### 10. Before the password is set
**Decision:** With no password secret set, the page refuses everyone and says only that it is not set up yet, with no hint of how.
**Why:** The brief says it must refuse everyone rather than open. Chosen over a page that names the secret to set.
**Decided without you.**

### 11. Look
**Decision:** runcastle's dark colours, one column on a phone that becomes a grid on a wide screen. The numbers are read fresh on each page load; nothing refreshes by itself. No fonts or scripts are loaded: the page is one self-contained HTML response with the system font.
**Why:** It matches runcastle's site and stays fast on a phone. Chosen over following the device's light or dark setting.
**Decided without you.**

## Build notes

**Shape.** The Worker keeps `POST /ping` exactly as it is and gains `GET /admin`, `POST /admin/login` and `POST /admin/logout`. The pages are the designed template (`services/ping/src/admin-page.ts`): plain HTML strings, no scripts, no fonts, so the Worker stays one small file set with no new dependencies. Every admin response is `no-store`, `noindex`, and refuses framing.

**Shared maths.** The pure part of `scripts/ping-stats.ts` (`buildReport`, `shiftDay`, the row and report types) moves into a Worker-safe module under `services/ping/src/`, and the terminal script imports it from there, so both read the same definitions. `buildReport` gains an optional chart length (the terminal keeps 14 days, the page asks for 30) and the actives-per-day series. The terminal's output stays byte-for-byte the same; the existing stats tests prove it.

**The lock.** The password is the Worker secret `ADMIN_PASSWORD`. No secret means every request gets the "Not set up yet" page. The password check hashes both sides and compares them in constant time. A correct password sets a cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, so a link opened from a chat app still finds it, path `/admin`, one year, renewed on each visit) holding an expiry signed with a key derived from the password, so changing the password signs every device out. Wrong guesses go to the new `admin_attempts` table (`services/ping/admin-schema.sql`), keyed by a SHA-256 of the caller's address; old rows are deleted as new ones are written. The password is never logged or echoed.

**Reading D1.** The page reads every row of `pings` on each load, as the terminal report does. At today's scale that is a few thousand rows a load, well inside D1's free reads; a note in the code says where to aggregate in SQL if it ever grows.

**Tests.** The existing vitest seam: call `worker.fetch` with the hand-written D1 stub, extended to the attempts table. Cover: no secret refuses; wrong password counts down and locks; the lock lifts after 15 minutes; right password sets the cookie with its flags; a forged or expired cookie is refused; a changed password voids old cookies; the dashboard shows the same numbers `buildReport` gives for the same fake rows; `POST /ping` is unchanged. Plus snapshot-free checks on the template's states.

**Docs.** A dashboard section in `services/ping/README.md` (the address, setting the secret, creating the attempts table, deploying, the Windows wrangler note), replacing its "There is no dashboard" line. The closing message gives the human the exact commands.

**Who builds it.** The lead alone: one Worker, a few hundred lines. The review reads the diff (`gates`): `wrangler dev` started on this machine but never answered a request, even on `/ping`, so a drive of the Worker could not run here. The page itself is the approved template, and the tests render it through the Worker's real handler.

**Left out.** Deploying, setting the real password, and anything on the Cloudflare account (the human's). The `services/ping` package is not in the root typecheck today; parked as its own backlog feature rather than fixed here.

## Review summary

- Shipped: 2026-12-10
- 7 commits · 10 files

### Review · gates review

- Outcome: dropped

- **No test proves the dashboard escapes version and platform names, which anyone can write through /ping** (defect, low) — fixed: 12ef70b8 adds a test rendering script and img tags as platform and version names and checks they come out escaped.
- **Parallel sign-in attempts can get past the five-guess limit; the README states the limit as absolute** (observation, low) — open
- **Day-7 retention counts any return at all, so it barely differs from day-1 (as briefed, but weak for "whether they stay")** (observation, low) — open
- **Without the attempts table, the whole sign-in page returns 503, not just the sign-in; the README says only sign-in fails** (observation, low) — open
