## Purpose

The human is about to market runcastle in public. Developers will land on the GitHub page from X, Hacker News, Reddit and YouTube, and the README is the first thing they read. Its banner already says "Stop babysitting your coding agents", but the text under it still tells a retired story: "four stages: Planning, Build, Review, Shipped", "a plan and a set of tickets", "Once you say yes to the plan, rounds of workers build those tickets", and more further down. The source of truth for how runcastle works today is `CONTEXT.md` (the locked decisions) and ADR-0023 and ADR-0025.

This feature replaces the parked draft "The README describes today's runcastle"; do everything that draft asked.

## Must not swallow

- The website (`site/index.html`, `site/docs/**`, `site/compare/**`, `site/sitemap.xml`). Another feature of this epic, "The site names its author and compares against Cursor", is editing the compare pages now. It reuses the pictures in `site/assets/posts/` and captures none: you own every picture. Keep the existing file names in `site/assets/posts/` and `site/assets/screens/` working (replace in place or add; do not rename or delete one a page uses).
- `CONTEXT.md`, the docs, the launch film or any video.
- `.runcastle/design.json` must stay as on main: switching it to the site's server breaks every other feature's Design view.
- The lines that say what `runcastle` does when started ("Then run `runcastle` and open the address it prints", the comment beside `runcastle` under "Install by hand", step 1 of the first-run list). "Runcastle opens the browser on start" is changing those three places now; leave them as you find them so the two merges do not fight.
- Discord: no link, no mention. None exists yet.

## Decided with the human

- **Who sees it:** first-time developers arriving on `https://github.com/MuathZahir/runcastle`.
- **Where it lives:** `README.md`, `apps/web/preview/readme-shots*` (the page that runs the whole app on faked data, its data, and `readme-shots-capture.mjs`), `site/assets/screens/`, `site/assets/posts/`, `site/assets/readme-banner.png`.
- **The pitch**, asked as "an opinionated, local-first workspace for Claude Code and Codex that ends agent babysitting, followed by five selling points" and answered: "Yes, short: one sentence and one picture per point". The human has rejected text-heavy pages before; paragraphs get cut.
- **The five selling points**, from the brief the human brought (an agent wrote it; the human agreed to the list, not to its exact wording):
  1. Answering questions while the agent keeps working: questions arrive in a sheet in place of the message box, and the agent does not pause for them.
  2. The "Involve me in" level (Everything, Designs and result, Result only, Nothing), with the "Decided without you" list and the hard stops that hold at every level.
  3. Design mode: iterating on a screen in the project's real frontend dev server with fake data, without starting the backend.
  4. The review package with a recording of the agent using what it built, and scenarios: one click puts the test drive in a named state such as "0 credits left".
  5. Ctrl+J notes that the orchestrator sorts into features, epics, and the phone over Tailscale.
- **The proof line**, near the top: "300+ features of runcastle were built with runcastle", linking to `docs/features/`. Write "300+", not an exact count; it goes stale.
- **The license note**: two plain lines with the accurate wording, not "free forever for local use". FSL-1.1-ALv2 allows any use except building a competing product, and each version becomes Apache 2.0 two years after its release. Read `LICENSE` and say only what it says. Also true and worth a line: no runcastle account, no hosted backend, and it uses the Claude Code or Codex login the user already has.
- **A link to the author**: Muath Zahir on X, `https://x.com/ZaherMuath`.
- **New pictures** of today's real UI for: the question sheet, the "Involve me in" level, the review package with scenarios, design mode, and a Ctrl+J note with triage. At "Designs and result" the human approves the pictures.

## Understood

- Every existing picture was recaptured on 2026-11-29 by "The site's and README's pictures show today's app" (read its brief in `docs/features/the-site-s-and-readme-s-pictures-show-today-s-app/`: it says how the capture works, at 1440x900 with Playwright under node, not bun). So the review, drive, note and orchestrator pictures are recent; check each against today's app and recapture only what is missing or no longer matches. The question sheet shipped after that date ("Questions arrive while the agent works"), so it has no picture yet.
- Check every claim against the app on your branch before writing it. An agent wrote the selling points from memory. For example, confirm what the review package really holds, what a scenario click really does, and how the phone is paired, and describe what is there.
- The retired words must be gone from the text: tickets, rounds, laps, gates, "say yes to the plan", containers, Docker, sandboxes. End with a grep and explain any hit that stays.
- Keep what is still true and useful: install, first run, troubleshooting, contributing, another machine or the phone.

## Open

- Whether the banner image needs redoing or only its alt text; decide after looking at it beside the new text.
- The order of the five points, and which picture best shows each. That is the design moment: show the human the pictures.

## Ordering

Waits on nothing. Nothing waits on it.

Involve me in: Designs and result
