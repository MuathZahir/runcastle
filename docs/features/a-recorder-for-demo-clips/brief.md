## Purpose

The human is about to market runcastle in public, and wants to post a short demo clip whenever a feature ships or a campaign runs, without recording and editing by hand each time. This feature builds the recorder, a skill that teaches any agent to use it, and one finished clip that proves both.

The human brought an agent-written brief and said plainly they had not read all of it, so its details are a starting point for your grill with them, not decisions. What they did decide is under "Decided with the human". They judge visual polish hard (earlier work was sent back as "AI slop", "basic UI", "clunky"), and the level is Everything: settle the look with them, on real frames, before building the rest.

## Must not swallow

- The other five clips. "Five more demo clips" is parked and starts when this merges. Build one clip here.
- Posting anything anywhere. Bundles are files on the human's machine; sending them out is theirs.
- Changes to the app (`apps/web/src`, `packages/**`) to make it film better. If a screen cannot be filmed as it is, say so.
- `apps/web/preview/readme-shots*`. "The README sells today's runcastle" is editing those files now. You may read them to learn how the whole app runs on faked data, but build your own pages or data for filming.
- Voice-over, music or sound. Silent clips.
- A paid service or account of any kind.

## Decided with the human

- **Who sees it:** the human, and any agent they ask to produce a ready-to-post clip.
- **The cut:** "One clip first, five after". This feature is the recorder, the skill and the first clip.
- **The first clip:** answering questions while the agent keeps working (the questions that arrive in a sheet in place of the message box; shipped as "Questions arrive while the agent works").
- **Where it lives:** "Tool in the repo, bundles untracked". The recorder goes under `scripts/social-studio/` and the skill is committed. The whole `marketing/` folder is kept out of git (add it to `.gitignore`): the repo is public, and drafted posts and large videos do not belong in it. Bundles exist only on the human's machine.

## From the brief the human brought (not yet decided; grill these)

- It drives the real runcastle UI on seeded, faked states (the pages under `apps/web/preview/`, or scenarios under `.runcastle/scenarios/`), so a recording costs no model tokens, takes seconds and comes out the same every time.
- It uses `playwright-core`, already a dependency, launched with node, not bun (see the note in `apps/web/preview/readme-shots-capture.mjs`), and the machine's `ffmpeg` and `ffprobe`.
- An overlay added to the page before recording: an animated cursor with smooth motion and click rings; a small pill that shows the key pressed (`Ctrl+J`, `Enter`); a smooth camera zoom and pan toward the element in use, so text stays readable on a phone; an optional caption bar.
- Two outputs per clip: a wide one for X, Reddit and GitHub (16:9, H.264), and a tall one for Reels and Shorts (9:16, 1080x1920, the clip framed on the site's dark background with a headline above and `runcastle.dev` below). Plus a cover image and a sheet of frames the agent looks at before calling a clip done.
- A bundle per clip in `marketing/posts/<slug>/`: the two videos, the cover, and post text for X (the main post without a link, the link in the first reply), Reddit and Instagram.
- Clips of 20 to 35 seconds with no dead air.

## Understood

- This repo has no `.claude/` or `.agents/` folder today, and runcastle's own skills live in `packages/skills`, which ships to every user. This skill is for marketing runcastle itself, so it must not ship in the published package. Where it lives so the human's agents can find it is open; ask.
- Look at frames yourself before showing the human anything: clipped edges, unreadable text and a cursor that jumps are yours to catch.
- The recorder must work on Linux (this machine), and should not assume it: the human also works on Windows.

## Open

- Everything visual: the cursor, the zoom pacing, the key pill, the tall layout and its headline. Show the human short test recordings early.
- Whether post text is drafted by the skill at all, and for which sites.
- Where the skill file lives.

## Ordering

Waits on nothing. "Five more demo clips" waits on it.

Involve me in: Everything
