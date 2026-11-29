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
