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

## Decisions

Check first: 1, 2, 3, 5

### 1. The five points, in this order
**Decision:** (1) Questions arrive while the agent keeps working. (2) You pick how involved you are: "Involve me in". (3) Every feature comes back with a review package: a recording of the agent using what it built, and scenarios that open the test drive in a named state. (4) Design mode: screens are shaped in your own frontend on fake data. (5) Ctrl+J notes anywhere, sorted into features by the orchestrator, and the phone over Tailscale.
**Why:** The pitch is "ends agent babysitting", so the two points that cut babysitting the most go first (you are never blocked by a question, and you choose how often you are asked), then the proof you get back, then the two tools. Chosen over leading with the review package, the most visual point.
**Decided without you.**

### 2. The banner is redone, not only its alt text
**Decision:** The banner keeps "Stop babysitting your coding agents." Its four stage blocks (Planning, Build, Review, Shipped) go, since phases are retired. The line under the headline becomes the pitch: "An opinionated, local-first workspace for Claude Code and Codex." The picture under it becomes the question-sheet screenshot, the first point. Same file, `site/assets/readme-banner.png`.
**Why:** The stage row tells the retired four-stage story the brief wants gone, so new alt text alone would leave it in the picture. Chosen over a banner with only text, which would drop the real app from the top of the page.
**Decided without you.**

### 3. The README is the pitch and the five points first, everything else after
**Decision:** Top: banner, badges, the pitch sentence, the proof line ("300+ features of runcastle were built with runcastle", linking to `docs/features/`), the two license lines, the author link. Then the five points, each a heading, one sentence and one picture. Then the parts that are still true and useful, trimmed: Install (with prerequisites and first run), Claude Code or Codex, On another machine, On your phone, Usage signal, Feedback, Contributing (with the package table), Troubleshooting, License. The old "The loop", "Build", "Review", "Beyond one feature" and "How it works" sections go: they describe tickets, rounds and stages, and what is still true in them is covered by the points.
**Why:** The human asked for one sentence and one picture per point and has rejected text-heavy pages. Chosen over keeping a short "How it works" section, which would repeat the points in prose.
**Decided without you.**

### 4. Which picture shows each point
**Decision:** (1) A feature's chat with the agent working and the question sheet open in the message box's place, on the second of three questions. (2) The feature header's "Involve me in" menu open, its four levels each with its one line. (3) The review package in the chat: verdict, recording, decisions made without you, and the scenarios with Start test drive. (4) A feature's Design view showing a screen of the sample app with its states switcher. (5) The Ctrl+J note open over the app. New files beside the old ones; `review.png` is recaptured in place.
**Why:** Each is the one screen where the point is visible at a glance. Chosen over the Notes panel with its Triage button for point 5, which shows the sorting but not the "anywhere" part; the sentence names triage instead.
**Decided without you.**

### 5. The pictures wait for your yes before anything is committed
**Decision:** I capture the new pictures and draft the README beside them, and show both to you. The pictures, the banner and the README stay uncommitted until you say yes; then the review runs and the feature is ready.
**Why:** The brief says you approve the pictures at this level, and seeing the text beside them is how you judge them (and the banner).
**Decided without you.**

### 6. Old pictures stay on disk
**Decision:** `tickets.png`, `build.png`, `project-chat.png`, `project.png` and `drive.png` leave the README but stay in `site/assets/screens/`, and the posts' WebPs keep their names. Only `review.png` and `review.webp` change, from the new review capture.
**Why:** The brief says keep every existing name working; the compare pages use the WebPs. Chosen over deleting unused PNGs, which saves nothing that matters.
**Decided without you.**

## Build notes

The README is rewritten in place: a new top (pitch, proof line, account and license lines, author) and five short point sections, then the still-true sections trimmed of retired words. The three lines about what `runcastle` does when started are left exactly as found. Facts checked against the code: the four level names and their one-liners, the hard stops, the question sheet's behaviour, the review package's walkthrough and scenarios ("Drive this"), the design server (the project's own dev server, no backend; designs reach another machine through the pass-through on port 4514, so that README line stays), triage, and the Tailscale phone link. Two stale bits found on the way and dropped: the `dev:tool feature phase` command no longer exists, and "Per ticket" model choice is gone.

The pictures come from the README shots page (the whole app on faked data) and its capture script, with new states for the question sheet, the "Involve me in" menu, the review package with scenarios, and the Design tab; the banner page drops the stage row and shows the question sheet. A subagent builds and captures them and checks each picture; I look over the result. No workers: this is one person's worth of work.

The review is a drive review of the README as rendered on GitHub and the new pictures, once you approve the pictures.

## Review summary

- Shipped: 2026-12-06
- 3 commits · 1 files

- No review ran
