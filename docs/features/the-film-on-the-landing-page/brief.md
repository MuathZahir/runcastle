## Purpose

The human wants a video on the landing page of runcastle.dev: "there needs to be a video". "A new launch film" makes it; this feature puts it on the page.

## Must not swallow

- The film itself: its story, picture, sound and captions are settled in "A new launch film".
- A redesign of the top of the page or of the sections below. The headline, install command and animated block scene stay as they are.
- Deploying the site. That needs the human's own yes, at the end.

## Decided with the human

- **What:** the new film, with voice, sound effects and captions.
- **Where:** "Band under the top, click to play". Its own wide band right under the top part of the landing page, showing a still picture and a play button. They chose it over playing by itself, over replacing the block scene, and over a button that opens a pop-up.
- **Loading:** the option they took read "Always visible, loads only when played."
- **Who sees it:** every visitor to the landing page.
- **Order:** this waits for the film; no stand-in video.

## Understood

- The page is `site/index.html`, with `landing.css` and `landing.js`. It was first generated from a design canvas by `scripts/port-landing.mjs`; later commits also changed the page. Read `site/README.md` before editing, and check whether a new port would overwrite the band.
- Until the November 5 redesign, the page opened the old film in a pop-up from a button at the top (`git show a84dbab1:site/index.html`). `8a61cb4b` left it out, and the file stayed unlinked in `site/assets/video/`.
- `site/README.md` says to test the film on `runcastle.dev`, not `*.pages.dev`, which cannot seek in it. It also says no page links to the film, which this feature makes untrue.
- CSS and JS links on the site carry version stamps, so a deploy never pairs a new page with old files (`a-deploy-never-shows-old-styles-on-the-new-page`). Keep them correct.
- The human wants the landing page minimal and visual: at most a short line of text with the picture.

## Open

- How the band looks, on desktop and on a phone, and whether it carries any words. Show the human a design first.
- What happens to the old film's files, if "A new launch film" left them.

## Ordering

Starts by itself when "A new launch film" merges.

Involve me in: Designs and result

## Decisions

Check first: 8

### 1. The words on the band
**Decision:** The still carries one light button in its middle: "Watch the film", with "2 min" beside it. No headline and no line of text.
**Why:** The human wants the page minimal, and a visitor should know it is a two minute film before pressing. Chosen over a bare play circle and over a headline above the picture; both can be tried on the design's Tweaks menu.
**Decided without you.**

### 2. The band's size
**Decision:** The picture is as wide as the rest of the page's content (about 1,140 pixels on a desktop), and runs edge to edge on a phone.
**Why:** It lines up with the sections around it, and a phone needs every pixel to read the film. Chosen over edge to edge everywhere, which fills a whole desktop screen; that can also be tried on the Tweaks menu.
**Decided without you.**

### 3. Playing it
**Decision:** A click anywhere on the picture plays the film in place, with sound and the browser's own controls. Captions start off and are switched on from those controls. When the film ends, the still and its button come back.
**Why:** It needs no player of our own, and works the same on a phone. Chosen over opening full screen; the controls have a full screen button.
**Decided without you.**

### 4. No flat band
**Decision:** "I prefer if it's not a band like this. I feel like it ruins the isometric aesthetic.. What do you think? Maybe a button with a popup. Or if you have something more creative we can see that"
**Why:** A flat, front-on picture fights a page drawn on one tilted grid. This replaces "band under the top, click to play" in the brief.
Supersedes: 1, 2, 3

### 5. The film as a block on the grid
**Decision:** Under the top of the page, the film's still lies on the grid as a block, with a raised play key on it and "Watch the film, 2 min" printed on its front edge. A click lifts the block, turns it to face the visitor and plays the film in a pop-up with sound. Captions start off. Closing the pop-up, or the film ending, lays the block back down.
**Why:** It keeps the film easy to see and speaks the page's own language. The alternative, on the design's Tweaks menu, is a plain "Watch the film" button beside "Read the docs" that opens the same pop-up. Which one ships is settled by the design's approval.
**Decided without you.**

### 6. A small block under the install command
**Decision:** The film has no section of its own. A small tilted block with the film's still and a raised play key sits under the install command, with "Watch the film, 2 min" beside it and "Read the docs" next to that. A click lifts the block, turns it to face the visitor and plays the film in a pop-up with sound. Captions start off. Closing it, or the film ending, lays the block back down.
**Why:** On the full-size block the human said: "It's better but I feel like it interrupts the flow. What do you think can we do?" A whole screen between the headline and the first step delays the page's story; this keeps the block and the lift and costs no section. The alternative, on the Tweaks menu, is the link in words only.
**Decided without you.**
Supersedes: 5

### 7. Its own section again
**Decision:** "Bring it back is its own section. This looks awkward"
**Why:** Said of the small block under the install command. The film is again the full-size block on the grid with its own section, as described in "The film as a block on the grid". The top of the page goes back to exactly what it was.
Supersedes: 6

### 8. Where the section sits
**Decision:** Straight under the top of the page, where it was. The other place, on the design's Tweaks menu, is after the last feature section, just before the install section.
**Why:** Under the top nearly every visitor meets it. Before install, nothing stands between the headline and the first step, which answers the earlier "it interrupts the flow", but fewer visitors scroll that far.
**Decided without you.**

## Build notes

- The design is the real page: one film section with its pop-up player in `site/index.html`, with its own hand-written `site/film.css` and `site/film.js`. After approval, the picked place goes into the page and the Tweaks menu goes away.
- `scripts/port-landing.mjs` rewrites the page's body, so it must learn to keep the block between the two "film band" comments and put it back in its place. The two file links sit in the hand-written head, which it already keeps.
- The film, still and captions are live today with October's content under the same names, cached for 4 hours. `scripts/stamp-site.mjs` learns to version links into `assets/video/` as well (by raw bytes, `poster` included), and its existing test covers them.
- `.runcastle/design.json` must go back to the app's own command before anything is committed.
- `site/README.md`: list the two new files, say which page links to the film, and correct "loads only `landing.css`".
- Checks: the stamp test, a port run on a small made-up canvas proving the block survives, and the film driven in a browser. No scenario: the state is on the page's first view, served by any static server.
- Left out: deploying, and testing seeking on `runcastle.dev`, which is only possible after a deploy.

## Review summary

- Shipped: 2026-12-24
- 10 commits · 10 files

### Review · drive review

- Outcome: dropped

- **The page scrolls behind the open film player, so closing it can drop you elsewhere on the page** (defect, low) — fixed: Fixed in 2d2e5aff: the page does not scroll while the player is open. Checked in Chrome: wheel over the open player leaves the position at 682, and scrolling works again after closing.
- **No scenario reaches the landing page; it was driven from a separate static server** (observation, low) — open
