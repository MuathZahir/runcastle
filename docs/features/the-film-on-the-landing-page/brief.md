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
