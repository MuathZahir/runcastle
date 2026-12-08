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

## Decisions

- **The first clip's story** (agreed 2026-12-06): about 25 seconds on the faked "notes export to PDF" sample. The whole app in view with the agent working; a question arrives in the message box's place and the camera moves in; Enter takes the recommendation; the work keeps scrolling; a question of a few choices answered with 2 and Enter; a third answered in typed words; the camera pulls back as the agent finishes. The human's words: "Alright this is fine, but make sure that the resolution of the thing makes sense and the text is visible. Also, you can make it humorous too (about the doomscrolling on X thing)."
- **What the doomscrolling point is** (2026-12-06, the human's words, after seeing the first takes): "I don't like this. The doomscrolling point was that usually when grilling, people would answer one question, go doomscroll until the agent asks the next question, etc.. Now with our async grilling, the user keeps getting questions one after the other without annoying pauses and he moves faster". So the clip's message is: no waiting between questions, the human moves faster. The doomscrolling is the old way's problem, never the reward.
- **How the clip shows the old way:** "Text card first". About 2 seconds of words on the dark background for the old way (answer one question, doomscroll, repeat), then a cut to runcastle, where the three questions pile up and are answered back to back.
- **The look of the first takes** (the human's words): "The movements are not very smooth (especially camera). The caret blinks very quickly in a weird way, the frame, phone layout, etc.. is fine. But make sure that the video actually shows the point (that the user doesn't wait between questions, the questions get queued as he answers)." So the frame and the phone layout stay; the camera and cursor motion and the caret get fixed.
- **Made with Remotion** (2026-12-06, after the second takes; the human's words): "Use remotion and make it look better. This just looks ugly". So the app is still filmed frame by frame on faked data, but the finished clip (background, window, camera, cursor, text cards, type) is composed and rendered with Remotion. The second takes' look is turned down as a whole.
- **The Remotion takes' words** (2026-12-06, the human's words): "This is like the worst script I've ever seen. Give me a handoff I can give to a script agent. That agent will give you a better script with good wording." So every on-screen word (cards, captions, end line) and the post text come from the human's script agent; the lead writes the handoff and builds what comes back. The handoff is `marketing/posts/questions/script-handoff.md` (untracked). They said nothing against the Remotion look.
- **The script agent's words, and the story that replaces them** (2026-12-07, the human's words, after seeing both of the script agent's directions on takes): "The copywriting is still bad... I don't like this. Most people wouldn't get this. We need to actually explain things. "Are you tired of doomscrolling between every question?" (should show this actually happen in a non-runcastle interface. The agent asks, the user answers, the agent loads, the user switches to scrolling on an X-like interface, a "1 hour later" text shows, the user goes back, finds another question waiting for him, he answers, goes back to doomscrolling). Then it shows runcastle's queue, when the user answers all questions, the agent says "Alright, I'll start building this". Then ends with something like "Stop wasting hours doomscrolling" (or something similar so we tell the user what value this feature brings)". So the old way is acted out, not written on a card: a plain chat with some other agent and a made-up feed, both drawn (neither is a runcastle screen). This replaces "Text card first" and both of the script agent's directions.
- **What "queue" has to mean on screen** (2026-12-07, the human's words, after seeing the acted-out take): "This is better. Just one thing. I want it to be obvious that by queueing, I don't mean just "the agent can ask multiple questions at once" since this is obviously already there in most systems. The point here is that it's a queue, as you answer questions, new questions that depend on them come in, so you're constantly working until you finish everything." So in the runcastle part, answering a question brings in a new one that follows from that answer, and the count grows while the human answers. The acted-out story itself got a yes ("This is better").
- **The growing-queue take** (2026-12-07, the human's words): "There's a weird cut in the 13-14 second mark. Also, we're moving way too quickly, slow down so the user gets it, keep the scrolling on X screen longer. Also, after the non-runcastle phase, we just immediately move to the runcastle UI without any introductions which is weird. There should be a text only scene between them to make sure the user knows that this is runcastle now. And at the end, don't say the "Dont waste hours doomscrolling" thing as a caption (so it seems the whole project is just for this small purpose." So: a slower pace, longer on the feed, a text-only scene before the runcastle part, and an end card that does not sell the whole project on doomscrolling.
- **The slower take, and its colours** (2026-12-07, the human's words): "This is perfect. One thing though, the colors, gradients, etc.. feel like AI slop (everyone is used to this purple gradient thing). I don't think this is the color palette of runcastle now anyway. Just make it a little more professional and add nice touches to elevate the whole thing (maybe some grids in the back or dots, etc..)." So the story, pace, text scene and end line are settled; the backdrop drops the purple and teal glows for runcastle's own dark slate and one blue, with a grid and dots behind.
- **The new backdrop** (2026-12-07): shown on both sizes; the human took the recommendation, "Yes, this look is right. Build the rest." The look is settled.
- **The post text and covers** (2026-12-07): shown; the human took the recommendation, "Yes, the text and covers are fine."
- **Where the skill lives:** "In the repo's .claude/skills/". Committed; only `.claude/skills/` is let through `.gitignore`.
- **Post text:** "X and Instagram only". No Reddit drafts.
- **The tall clip:** "Phone layout, filmed on its own". The app's real phone layout fills the tall frame, with taps in place of keys; it is a second take of the same story, not the desktop recording in a frame.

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

## Build notes

The recorder works in two steps. It films the real app on a made-up sample with the page's clock stopped, one frame at a time, and writes down what the script did (cursor, keys, camera targets, caption moments). Then Remotion composes the finished clip from those frames: backdrop, window, camera, cursor, captions, the cards and drawn scenes before the app, and the end card. Because the look is composed afterwards, words and colours change without filming again.

A clip is three things: a filming page under `apps/web/preview/` that mounts the whole app on faked data and plays a timeline, a clip file under `scripts/social-studio/clips/` with the words and the acted story, and the shared look under `scripts/social-studio/remotion/`. Remotion is installed in `scripts/social-studio/` only, so it never ships with runcastle. The skill (`.claude/skills/demo-clip/`) tells an agent how to run it and holds the human's rulings on what a good clip is.

Where to test it: run the recorder for both sizes and look at the frame sheet and cover it writes beside each video; the filming page's own typecheck is `bunx tsc --noEmit -p preview/tsconfig.clip-questions.json` in `apps/web`. There are no unit tests: the output is a picture, and the frame sheet is the check.

Left out: the other five clips (the parked feature "Five more demo clips"), posting, sound, and any change to the app. Two things film as the real app shows them and were left alone: the sidebar re-sorts when a question arrives, and long summary lines are cut short on the phone layout.

## Ordering

Waits on nothing. "Five more demo clips" waits on it.

Involve me in: Everything

## Review summary

- Shipped: 2026-12-07
- 22 commits · 17 files

### Review · gates review

- Outcome: handed-back

- **.gitignore change stops ignoring Claude Code state in nested .claude/ folders, reopening a leak the repo had closed** (defect, medium) — fixed: 731d1835: the rule is now `**/.claude/*` with the exception anchored to the root (`!/.claude/skills/`). check-ignore confirms nested .claude folders (and their skills) are ignored, and only the root skills folder is tracked.
- **Leftovers from rejected takes: the --script option and the headline caption serve no clip now** (observation, low) — open
- **The skill leaves out the clip file's prepare step and Remotion's one-time browser download** (observation, low) — open
- **Recorder nits: tweens stop one frame short of their end; paused animations are stepped again on every frame** (observation, low) — open
- **Comments that no longer match the code: filming size, how a clip answers, and what --render-only reuses** (observation, low) — open
- **The post text is written but still waits for the human's yes; the clip runs ~49s against the draft's 20–35s** (observation, low) — open
