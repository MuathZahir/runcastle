# `@runcastle/ping`

The usage-signal endpoint: a Cloudflare Worker at `https://ping.runcastle.dev/ping`.

Every runcastle server posts `{ installId, version, platform }` once at boot. The
Worker writes one row per install per day into a D1 table and answers
`{ latest: "x.y.z" }` — npm's `latest` dist-tag, which is the update check the
client wanted anyway. Nothing else is stored: the install ID is a random UUID
from `~/.runcastle/install-id`, and `DO_NOT_TRACK=1` skips the ping entirely
(the client then asks npm directly and still gets its update banner).

This workspace lives outside `packages/*` on purpose, so it never enters the
published npm artifact's build graph.

## Deploying

Deploys are manual and human-only — there is no CI for this Worker, and burner
sandboxes have no Cloudflare credentials.

### One-time setup

Run these in order, from `services/ping/`:

1. Create the database:

   ```
   bunx wrangler d1 create runcastle-ping
   ```

   Paste the `database_id` it prints into `wrangler.jsonc`, replacing the
   `REPLACE_WITH_ID_FROM_WRANGLER_D1_CREATE` placeholder.

2. Apply the schema to the remote database:

   ```
   bunx wrangler d1 execute runcastle-ping --remote --file=schema.sql
   ```

3. Attach the `ping.runcastle.dev` custom domain. The `routes` entry in
   `wrangler.jsonc` does this on the first deploy; otherwise add it under
   Workers → `runcastle-ping` → Settings → Domains & Routes in the dashboard.

### Every deploy

From the repo root:

```
bun run deploy:worker
```

## Reading weekly actives

The private dashboard below shows it; from a terminal, weekly actives is one exact query — distinct install IDs
seen in the last 7 days:

```
bunx wrangler d1 execute runcastle-ping --remote --command "SELECT COUNT(DISTINCT install_id) AS wau FROM pings WHERE day >= date('now', '-7 day')"
```

On Windows, `bunx` mangles quoted arguments containing spaces (wrangler sees the
SQL as many separate args), so run wrangler's entry point directly with `bun`
from `services/ping/`:

```
bun ../../node_modules/wrangler/bin/wrangler.js d1 execute runcastle-ping --remote --command "SELECT COUNT(DISTINCT install_id) AS wau FROM pings WHERE day >= date('now', '-7 day')"
```

## Install and retention report

One command prints installs, active installs (today, 7 and 30 days), new
installs per day, day-1 and day-7 retention, and the platform and version split:

```
bun run ping:stats
```

It only reads: one `SELECT` against the remote database through wrangler, so it
needs a Cloudflare login (`bun node_modules/wrangler/bin/wrangler.js login`).
Without one it says wrangler is not logged in. Day-N retention counts installs
seen again on day N or later after their first day, so a single return on day 2
counts for day 1 but not day 7.

## Usage dashboard

`https://ping.runcastle.dev/admin` shows the same numbers as `bun run ping:stats`
(the maths is shared, in `src/stats.ts`), plus 30-day charts of new and active
installs. It is locked with one password, kept as the Worker secret
`ADMIN_PASSWORD`, never in the repo. A browser that signs in stays signed in for
a year, renewed on each visit; changing the password signs every device out.
About five wrong guesses in 15 minutes from one network make that network wait
(guesses sent at the same instant can slip a few past the count; the lock guards
against casual snooping, not a determined attacker).

Until the secret is set, the page refuses everyone with "Not set up yet".

One-time setup, from `services/ping/` (on Windows use
`bun ../../node_modules/wrangler/bin/wrangler.js` in place of `bunx wrangler`):

1. Create the table that counts wrong guesses (it never touches `pings`):

   ```
   bunx wrangler d1 execute runcastle-ping --remote --file=admin-schema.sql
   ```

2. Set the password. Wrangler asks for it, so it never lands in your shell
   history:

   ```
   bunx wrangler secret put ADMIN_PASSWORD
   ```

3. Deploy from the repo root: `bun run deploy:worker`.

To change the password, run step 2 again; it takes effect at once, without a
deploy. Without the table from step 1, `/admin` answers "temporarily unavailable" to
anyone not signed in (the sign-in form included) rather than opening.

## Tests

The Worker's `fetch` handler is tested offline, with a stubbed D1 binding and a
stubbed npm fetch — no account or wrangler login needed. The dashboard's lock
and numbers are tested the same way (`test/admin.test.ts`):

```
bunx vitest run services/ping
```
