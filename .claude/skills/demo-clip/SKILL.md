---
name: demo-clip
description: Record a ready-to-post demo clip of runcastle's real screens (a wide video for X, a tall one for Reels, covers, a frame sheet and post text) with the recorder in scripts/social-studio. Use when asked to make, redo, retime or restyle a demo clip or marketing video of a runcastle feature.
---

# Demo clips

A clip is the real app, filmed on made-up data, then composed into a finished video. It costs no
model tokens and comes out the same every time. The recorder is `scripts/social-studio/record.mjs`;
its header comment is the reference for every option.

What you hand over is a bundle in `marketing/posts/<clip>/` (the folder is not in git, on purpose):
`wide.mp4` (1920x1080, X), `tall.mp4` (1080x1920, Reels), a cover and a frame sheet for each, and
`post.md`. Clips are silent. You never post anything: sending it out is the human's.

## Before the first run

- `bun install` in `scripts/social-studio/` (Remotion lives there only, never in the shipped app).
- Start the web app's dev server from `apps/web`: `bunx vite --port 4613`. Another port works with
  `BASE=http://localhost:<port>`. Never 4512 to 4514: a running runcastle uses them.
- Chrome comes from `playwright-core`'s cache; `CHROME=<path>` names another. `ffmpeg` on the PATH
  (or `FFMPEG=<path>`) makes the frame sheet; without it the sheet is skipped.
- The first compose downloads Remotion's own headless browser once, so it needs the network and
  takes a minute longer.

## Recording

Run it with **node, not bun** (bun hangs on Chrome's pipe), one size after the other:

```
node scripts/social-studio/record.mjs <clip> wide --keep
node scripts/social-studio/record.mjs <clip> tall --keep
```

Each takes about four minutes for a 50 second clip. `CONCURRENCY=2` in front keeps a small or busy
machine from running out of memory while composing.

- `--keep` leaves the filmed frames in the temp folder. Then `--render-only` composes again without
  filming: use it for every change to words, cards, colours or camera.
- `--cover-only` redraws just the cover, in seconds.
- After changing the look (`remotion/`), check its types: `bunx tsc --noEmit -p scripts/social-studio`.
- `--script=<name>` names the file after a set of words, to compare wordings. It only does something
  when the clip file gives `intro`, `captions` or `outro` as a function of `{ format, script }`.

What was filmed changes only when the clip's `run` or the filming page changes; then film again.

## The parts of a clip

- **The filming page**, under `apps/web/preview/` (`clip-questions.*` is the model). It mounts the
  whole real app on made-up data and plays a timeline when `window.__clip.start()` is called. Build
  a new page for a new clip. Never change `apps/web/src` or `packages/**` to make a screen film
  better, and leave `apps/web/preview/readme-shots*` alone: say so if a screen cannot be filmed.
- **The clip file**, `scripts/social-studio/clips/<clip>.mjs`: the page's path, `intro` (text cards
  and drawn scenes before the app), `captions` (a table of lines by key), `outro`, `cover`,
  an optional `prepare({ app, format })` that runs before filming (wait there until the page is
  ready), and `run`, which acts the story through `stage`: `wait`, `until`, `caption('<key>')`, `zoom`,
  `moveTo`, `click`, `press`, `type`, `hideCursor`, `shot`. Times are milliseconds of film. `format` is
  `wide` or `tall`; the tall one is the app's phone layout with taps in place of keys. A screen the
  phone never shows may film its tall cut in a window of its own: `viewport(format)` returns
  `{ w, h, dsf, touch }` over the format's defaults (the test drive clip films the desktop layout
  at 860x1180 with the mouse).
- **A cut to another screen** inside one clip is `stage.shot({ touch, phone })`: from that frame on it
  films with taps or the mouse, starts without a zoom move, and dissolves across the cut. In the wide
  cut, `phone` (a locator) shows only that box, in the composition's plain phone-shaped frame. The
  phone clip (`clips/phone.mjs`) cuts from the desktop's settings to the phone layout this way.
- **Elements inside a frame** (an `<iframe>`) are measured from the frame's own corner, so the
  pointer and zoom miss them. Hand `stage` an object whose `evaluate()` adds the frame's place on the
  page, as `inFrame` in `clips/designs.mjs` and `onPhone` in `clips/phone.mjs` do.
- **A design page** for a clip is served on the design pass-through's port by
  `scripts/social-studio/design-frame.mjs`; call its `serveDesign()` in `prepare`.
- **The look**, `scripts/social-studio/remotion/`: backdrop, window, camera, cursor, key caps,
  captions, cards, end card. One look for every clip; change it only when asked.

## What a good clip is (the owner's rulings)

- It **shows** the point; it does not state it. If the old way is the problem, act the old way out
  first, then the app. Explain in plain words: a caption a stranger would not get is wrong.
- Slow enough to follow. Hold each caption about two seconds or more, and never cut from one scene
  to the app without a text card that says this is runcastle now.
- The app window never appears without a caption, and the camera never moves the moment something
  appears: let it land first.
- Colours are the app's own (`apps/web/src/theme.css`): dark slate, one blue. No purple, no
  rainbow gradients, no glow for its own sake.
- The end card carries the project's line ("Stop babysitting your coding agents."), never a line
  that sells the whole project on one small feature.
- Made-up names only. No real product's name, logo or look in a drawn scene.

## Before you call it done

1. Open `wide-sheet.png` and `tall-sheet.png` (a frame every two seconds) and look at each frame:
   clipped edges, text too small to read on a phone, a caption that wraps badly, a cursor that jumps.
2. Open both covers. Set the moment with `cover: { caption: '<key>', after: <seconds> }`.
3. Watch for any spot where nothing changes for more than about two seconds.
4. Write `post.md`: for X, a main post with no link and the link in the first reply; an Instagram
   caption. Plain words, no hype, only claims the README makes.
5. Show the human both videos and the post text, and take their words as the verdict.
