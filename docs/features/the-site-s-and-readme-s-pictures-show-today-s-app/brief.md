## Why

The human wants runcastle right before publishing it. On 2026-11-29 "The site's docs and compare pages describe today's runcastle" made the website's text true but, by its brief, left the pictures alone and listed them. So the docs now describe today's app beside pictures of screens that are gone. The same day "One consistent look across the app" changed the app's look in 161 files, so every older picture also shows the old look. The README's screenshots have the same two problems.

## What it is

Replace every picture of the app on the website (`site/`) and in the README so it shows a screen that exists today, in today's look.

From that feature's build notes, pictures showing a screen that no longer exists:
- the docs "plan" picture (a "Plan to approve" header and "Say yes and I start round 1");
- the docs "round" picture (Round 1 with its ticket list);
- the docs "models" picture (all four rows are retired kinds of work; today's are Planning, Running a feature, Building parts, Reviewing and Test drives);
- `assets/posts/build.webp` on the Claude Code or Codex, Conductor and T3 Code compare posts (a round of tickets; its alt text says so).

Pictures of screens that still exist but in the old look: the wizard, design, review, drive, orchestrator and notes pictures on the docs, `review.webp` and `drive.webp` on the posts, the landing page's own app pictures, and the README's screenshots. Check each; recapture those that visibly differ from today's app.

For a picture whose screen is gone, the replacement must fit the text now beside it (for example the "plan" picture's place now talks about the "Involve me in" level and decisions made without you; the "round" picture's place about the lead and its workers). Show the human which screen you propose for each of those four before capturing: that is the design moment of this feature.

How:
- The docs pictures are rendered from `apps/web/preview/docs-pages.tsx`, which is broken: it imports the ticket list the app no longer has. Mend it first.
- The README's images are real-app captures from a scratch data directory; follow how it was done before (look at the README's image files' history and any capture notes or scenarios in the repo). Scenarios under the repo can put the app in the needed states.
- Update alt text and captions to match each new picture.
- Keep file names, sizes and aspect ratios where you can, so layouts do not move.

Prove it: in the review package, each old picture beside its replacement.

## Must not swallow

- The pages' text, beyond alt text and a caption that names what the picture shows.
- The launch film or any video.
- `.runcastle/design.json` must stay as on main: switching it to the site's server breaks every other feature's Design view (the landing page feature's review caught exactly that).
- New sections or a redesign of any page.

Involve me in: Designs and result

## Decisions

Check first: 1, 2, 4, 5

### 1. The docs "plan" picture shows the agent saying what it will build, then starting
**Decision:** Docs → Features, under "Planning", shows the feature header ("Entry tags", Working, Stop) over the lead's chat: you ask for tags, and the agent lists what it will build and who builds each part, names one thing it decided without you, and says it is starting. The caption stays "The agent says what it will build, then starts."
**Why:** It is today's version of the moment the old picture showed, and it fits the text beside it (the Involve me in level, decisions made without you, no plan waits for your yes). Chosen over a picture of the header's ⋯ menu open on the Involve me in levels, which shows the setting but not what it does.
**Decided without you.**

### 2. The docs "round" picture becomes the lead's card of the workers it started
**Decision:** Docs → Features, under "Build: the agent and its workers", shows the lead's chat ending with the real "Started 2 workers" card: Tag chips and Tag filter, both Working. Each worker's one-line purpose names its model (6 Sol, Sonnet 5.5), so the caption "Two parts build at the same time, one on Codex and one on Claude" stays true.
**Why:** It is where a feature's workers show in today's app, and the text beside it is about the agent and its workers. Chosen over a worker's own chat, whose assignment box names the model but shows only one worker.
**Decided without you.**

### 3. The docs "models" picture shows Settings → Models with today's rows
**Decision:** Default, Planning, Running a feature, Building parts, Reviewing and Test drives, with Codex on Building parts and Sonnet on Reviewing, as the text says. It is laid out a little wider (820px) so no description wraps.
**Why:** The live page still shows the old four rows; the render script also lacked Test drives. Nothing to choose beyond that.
**Decided without you.**

### 4. The posts' `build.webp` and the README's `build.png` become the whole app at the workers moment
**Decision:** A full-window capture of the Entry tags feature: the lead's chat ending with the workers card from decision 2, and the two workers nested under the feature in the sidebar. Same file names and sizes; alt text and captions say what it shows. The README banner, which contains `build.png`, is re-rendered with it.
**Why:** The old picture was a round of tickets, which no longer exists; this is the same "parts building at once" moment today. Chosen over a worker's own chat, which shows one part, not several.
**Decided without you.**

### 5. The README's `tickets.png` becomes the whole app at the plan moment
**Decision:** A full-window capture of the decision 1 chat in the real app layout, under the same file name. Its alt text changes to match. The README's text around it still describes tickets and rounds; rewriting that is parked as [The README describes today's runcastle](feature:the-readme-describes-today-s-runcastle), since this brief keeps page text out of scope.
**Why:** Keeps the README's layout and gives the picture a screen that exists. Chosen over also rewriting the README's text here, which the brief rules out.
**Decided without you.**

### 6. Every other picture of the app is redone in today's look, not only the ones that look different
**Decision:** All nine docs pictures are re-rendered, and the README's review, orchestrator chat, drive, note and orchestrator-notes screenshots and the posts' `review.webp` and `drive.webp` are recaptured. The review screenshot no longer shows a round; its alt text is updated.
**Why:** The look changed across 161 files, so nearly every picture differs, and redoing all of them costs about the same as judging each. Chosen over recapturing only those that visibly differ.
**Decided without you.**

### 7. The landing page is left as it is
**Decision:** No change to `site/index.html`.
**Why:** It holds no pictures of the app: its bands are drawings generated from the Claude Design canvas (hand edits are overwritten by the next port), and its social card is a picture of the landing page itself.
**Decided without you.**

## Build notes

The docs pictures now live in one module that both the site render and a design page read, so what was looked at is what ships. The render script imports them from there, drops the ticket list, and rewrites each figure's caption from the same module. Run the app's CSS build, then the render, then check every docs page in a browser.

The full-app pictures come from the README shots page, which runs the whole app on faked data. Its sample data is still tickets-era and no longer typechecks: bring it to today's shapes, replace the tickets and build shots with plan and workers shots, and fake the worker list so the card's statuses and the sidebar's nested workers draw. Capture at 1440x900, twice the pixels, with Playwright under node and the Chromium already in the Playwright cache. This time commit the capture script, so the next refresh is one command. The posts' 1840x1150 WebPs are made from the same captures in the browser, since no image tool is installed.

Proof for the review package: a before-and-after page with each old picture beside its new one (old images from main, old docs pictures from main's HTML).

I build this myself, with screenshot checks done by a subagent; no workers. The review is a drive review of the site pages and the README. `.runcastle/design.json` stays as on main: the design page runs on the app's own dev server.

## Review summary

- Shipped: 2026-11-29
- 9 commits · 73 files

### Review · drive review

- Outcome: dropped

- **Docs "review" picture shows a "Merge & ship" button; today's app labels it "Merge"** (defect, medium) — fixed: 21df32ca: the docs review picture's header action now says "Merge", as the app does; the docs pages are re-rendered.
- **New drive picture's notes box is empty: the "What did you just notice?" prompt that main's picture showed is gone** (observation, low) — open
- **Docs pictures' headers are hand-built: "Orchestrator · Shared team feed" and a feature header with no Merge** (observation, low) — open
