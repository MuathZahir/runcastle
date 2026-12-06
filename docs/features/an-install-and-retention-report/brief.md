## Purpose

The human is about to market runcastle in public (X, Reddit, Hacker News) and wants to see whether posts bring users who stay, or people who start it once and leave. Every runcastle server already posts one anonymous row per install per day to the Cloudflare D1 table `pings` (`install_id`, `day`, `version`, `platform`; see `services/ping/schema.sql`). Today the only way to read it is one hand-typed query for weekly actives in `services/ping/README.md`.

## Must not swallow

- Any change to what is collected, the Worker (`services/ping/src`), the table, or the client that sends the ping. This feature only reads.
- A dashboard, a web page, or anything stored. It is a terminal report.
- Deploying anything.

## Decided with the human

- **What they get:** a script at `scripts/ping-stats.ts`, run as `bun run ping:stats` (a new entry in the root `package.json`), that prints a compact terminal report:
  - total unique installs, and actives today, over 7 days and over 30 days;
  - new installs per day for the last 14 days, where an install's first day is its `MIN(day)`;
  - day-1 and day-7 retention: of the installs whose first day was at least 1 (or at least 7) days ago, the share that started again on a later day;
  - the split by platform (`darwin`, `win32`, `linux`) and the top versions.
- **Where it lives:** `scripts/ping-stats.ts`, the root `package.json`, and a short section in `services/ping/README.md` saying how to run it.
- **Who sees it:** the human, in their own terminal.
- It must run wrangler correctly on Windows, macOS and Linux. On Windows `bunx` splits quoted arguments that contain spaces, so call wrangler's entry point directly (`node_modules/wrangler/bin/wrangler.js`), as `services/ping/README.md` already describes.
- "Yes, build it at Nothing": no questions to the human.

## Understood

- This machine has no Cloudflare login, so you cannot run the report against the real database. Keep the maths (the queries, or the functions that turn rows into the report) testable against fake rows, and test it that way. Say in the chat's last message that the human needs to run it once against the real data, and what a missing login looks like when they do: the script should say plainly that wrangler is not logged in rather than print a stack trace.
- Retention as worded above counts any later day, not exactly day 1 or day 7. Keep that definition and print it under the numbers in one short line, so the figure is not misread.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Nothing

## Build notes

- `scripts/ping-stats.ts` pulls every `pings` row with one `SELECT` through wrangler's entry point (`bun <wrangler.js> d1 execute ... --remote --json`), then `buildReport` / `formatReport` do the maths on plain rows. Tested in `services/ping/test/stats.test.ts` with fake rows.
- "Active over N days" counts installs whose newest ping is in the last N days (today plus N-1 before). Platform and version split covers installs active in the last 30 days, by newest ping.
- Not run against the real database: this machine has no Cloudflare login.

## Review summary

- Shipped: 2026-12-06
- 2 commits · 5 files

- No review ran
