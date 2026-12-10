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
