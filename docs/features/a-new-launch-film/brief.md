## Purpose

runcastle.dev has no video, and the human says "there needs to be a video". The launch film from October shows a product that no longer exists: tickets, a "Burn 6 tickets" button, and Planning, Build, Review and Shipped steps. Offered that film, or a December demo clip as a stand-in, the human chose "Wait for a new film". This feature makes that film.

It is a visitor's first look at the whole product, so its job is to show how runcastle fits together. The seven sections below it on the page, and the six demo clips, already sell single features.

## Must not swallow

- The landing page. "The film on the landing page" is its own feature and starts by itself when this merges.
- Deploying the site, or posting the film anywhere. Both need the human's own yes.
- Changes to the app (`apps/web/src`, `packages/**`) to make it film better.
- Redoing the six December demo clips, or changing how they look.

## Decided with the human

- **What:** a new film. "Wait for a new film", over using the test drive clip now or the October film as it is.
- **What it shows:** "One idea, start to finish", over a tour of the features or a short teaser. The option they took read: "A single story through the whole product, about 60 to 75 seconds."
- **Sound:** "Voice and sound effects". The option they took read: "Same voice as October, with captions."
- **Where it will be seen:** the landing page of runcastle.dev, in a "Band under the top, click to play". So it plays only when a visitor presses play, and sound is expected.
- **Who sees it:** visitors to the landing page.
- **The cut:** the film first, the page part after it. "Yes, start the film now".

The outline shown with the story question, as a starting point and not a settled script: you tell runcastle what you want, it cuts the work into features, it asks its questions while it keeps working, you see the screen before it is built, the agent tests its own work, you test drive it in one click and merge. It opens on the old, painful way, as the test drive clip does. The human was told that the exact scenes and words get settled with them in this chat, before anything is filmed.

## Understood

**Read first:** `.claude/skills/demo-clip/SKILL.md`, and the briefs of `a-recorder-for-demo-clips` and `five-more-demo-clips` in `docs/features/`. They hold the recorder, the approved look and the human's rulings on earlier takes. In short:
- Explain things plainly; most viewers do not know the product. Go slowly enough to follow.
- Put a text-only scene between the old way and runcastle, so it is clear when runcastle starts.
- No purple gradients. The approved look is dark slate, one blue, a grid and dots.
- The end card sells the whole project, not one feature. The clips end on "Stop babysitting your coding agents."
- They judge polish hard and have sent back scripts, camera moves and colours. Agree the story and words before filming, and look at frames yourself before showing any.

**The recorder** (`scripts/social-studio/`) films the real app on made-up data and composes the result with Remotion. The filming pages are in `apps/web/preview/`. It was built for silent clips, so sound is new work.

**The voice.** October's mix was called "perfect" after a first one was rejected outright.
- What failed: the voice read each on-screen line as a separate clip ("like he's reading a list of bullet points").
- What worked: one connected narration that talks alongside the picture, generated in a single request to ElevenLabs `eleven_v4` with direction tags, then cut at sentence pauses. Voice ID `alFofuDn3cOwyoz1i44T`. Sound effects came from `eleven_text_to_sound_v2`. The master was about -14 LUFS.
- October's audio scripts were in a Windows temp folder. I did not find them on this Linux machine.

**The ElevenLabs key.** `ELEVENLABS_API_KEY` is not set in the orchestrator's shell on this machine, and a quick look in the usual shell files and two `.env` files did not find it. The human was told they may need to add it here once. Never ask them to paste it in the chat, and never print it or commit it. They agreed to a voice knowing it uses credits on their existing account; anything beyond that account is a new yes.

**The old film** is `site/assets/video/runcastle-demo-1080.mp4` (60 seconds, 1920x1080, 11.6 MB), with a poster and an English captions file beside it. No page links to it.

**What the page part needs from this feature:** the finished film as a web-ready mp4, a still picture for before it plays, and a captions file, all committed. `marketing/` is kept out of git, so they cannot live only there. Cloudflare Pages, which hosts the site, refuses files over 25 MiB.

## Open

- The one idea the film follows and its made-up app. The clips use pagekiln, a writing app, and pixelpond.
- Every scene, spoken line and on-screen word.
- Whether there is music. The human was asked only about voice and sound effects.
- Whether the new files replace the old film under `site/assets/video/` or sit beside it.
- Whether a tall version for social posts is wanted. Nobody asked for one.

## Ordering

Waits on nothing. "The film on the landing page" waits on this.

Involve me in: Everything

## Decisions

### 1. A new film
**Decision:** Make a new film. "Wait for a new film".
**Why:** Chosen over using the test drive clip now or the October film as it is.

### 2. One idea, start to finish
**Decision:** "A single story through the whole product, about 60 to 75 seconds."
**Why:** Chosen over a tour of the features or a short teaser.

### 3. Voice and sound effects
**Decision:** "Same voice as October, with captions."
**Why:** Decided with the human.

### 4. Where it is seen, and by whom
**Decision:** Visitors to runcastle.dev see it in a "Band under the top, click to play". It plays only when pressed, so sound is expected.
**Why:** Decided with the human. The page part is its own feature.

### 5. The idea the film follows
**Decision:** Team plans in pagekiln, the made-up writing app from the December clips: "Add team plans: invite people, and pay per seat." It becomes three features (invites, a Seats page, billing per seat). One detail runs through every step: what happens when every seat is taken. The answer, "Let them buy more", shows up in the design, in the agent's own test and in the test drive.
**Why:** Each step visibly follows from the last, and it reuses screens already filmed. Chosen over paying in installments in Ledgerline, the app drawn on the landing page.

### 6. Words on screen
**Decision:** Short step names. Two or three words per step, in the place the clips use for their sentences. The voice tells the story in its own words, and captions are a separate file the visitor can switch on.
**Why:** Full sentences would compete with the voice. Chosen over the clips' full sentences and over no words at all.

### 7. What the opening must do
**Decision:** The human's words: "I don't think this is enough. I feel like this is the most important part. It's the part we get the user interested by being relatable and giving them the feeling that what they're doing is inefficient. For example, showing multiple claude threads open on different projects, trying to find which one was doing what, the done issue, etc.. I want you to really focus on this part (don't make it too long, just ensure it's perfect)."
**Why:** Replaces the proposal to show only the "Done!" loop. The exact shots are still open; the storyboard is `prototypes/opening.png`.

### 8. Music
**Decision:** Quiet tone, no music. A low, steady tone sits under the voice and sound effects, as in the October mix.
**Why:** It fills the silences without turning the film into an ad, and needs no licence. Chosen over a music track and over voice and effects alone.

### 9. The voice key
**Decision:** "Yes, use that key": the ElevenLabs key saved for the First It Breaks video studio, in `~/.first-it-breaks.env`. Load it only while generating audio; never print, copy or commit it.
**Why:** It shares credits with the First It Breaks videos. Chosen over a separate key for runcastle.

### 10. The opening, shot by shot
**Decision:** "Yes, build this opening first and show me it moving." The approved shots are `prototypes/opening.png`: one working day in about 20 seconds. One agent, then six windows all called "agent"; a ping and the wrong window; the right one, waiting 3h 12m for a yes; a "Done!" that is broken; "You're right! Fixed now." twice; every window wanting you at once. Then everything cuts out for the card "You're not building. You're babysitting."
**Why:** It is the part that wins or loses the visitor, so it is approved moving before the rest is scripted or filmed. If it feels long, the wrong-window moment goes first.
**Voice:** "You start one agent, then another, then four more. One of them needs you, but which one? It's been waiting since lunch. Another says it's done, so you look, and it isn't. You tell it, it says you're right, and it still isn't. You've been busy all day, and nothing shipped."

### 11. The right to use the voice
**Decision:** "I upgraded": the ElevenLabs account went onto a paid plan on 2026-12-24.
**Why:** ElevenLabs gives commercial rights only to audio made during a paid subscription. The first draft of the opening's voice was made before the upgrade, so it must not ship: generate the final voice again.

### 12. The opening's story
**Decision:** "Yes pretty good. WE can polish the actual UI. But the story is good." The opening's story, shots and length stand. The look of the windows in it still needs a polish pass.
**Why:** Seen moving with a draft voice, 24 seconds.

### 13. The rest of the film
**Decision:** "Yes, film it." The scenes, spoken words and step names in `prototypes/rest.png`, 0:24 to 1:15, with the opening's clock running on through the runcastle part: the old way ends at 6:47 PM with nothing shipped, runcastle ends at 11:52 AM with everything merged.
**Why:** The clock shows the difference without claiming it. Chosen over the same scenes without times. The times are made up, like the rest of the story.

### 14. What the film must make clear
**Decision:** After watching the finished 74 second film: "Yes. But I feel like it still looks like any other agentic development platform (t3code, etc..). I would like it to stress a little more the things that make runcastle unique. People are kind of desensitized to agentic development tools from the amount there are. I want to stress the things that make runcastle different (async grilling, scenarios, involvement level, design, etc..). In the video, it was a little too quick over them. It just clicked on one answer (not async grilling, it should show that the user is answering questions while the agent is working), the design was just shown but I feel like there has to be more iteration with tweaks maybe to show the power of it. The scenarios weren't shown well, it was just a button and some might not understand the significance that they can test different states of the app. The involvement level wasn't shown well either. I feel like the video will be dismissed as "another" agentic development platform. I want it to be VERY clear that we're optimizing the workflow as much as possible. We're thinking of every single issue a developer might have, etc.. I want that to be clear."
**Why:** Everything after the opening (0:24 on) is redone, so decision 13's scenes and words no longer stand, and the length in decision 2 is open again. The opening stands.

### 15. The new middle, scene by scene
**Decision:** The storyboard in `prototypes/rest-2.png`, 0:24 to about 1:56, with these changes: "Yes this is good. For the involvement level, the user doesn't HAVE to set it. The agent sets them in a way that makes sense (depending on the difficulty of the task), so make the levels different for each task and the user changes only one to nothing. For the async grilling, you can make the voiceover say something like "No more doomscrolling between every question". You also said "To see a full team, you'd normally..". I think it would be good to add at the end "Or seed the database" because many people would say "No one actually signs up 4 accounts to test this, we would just seed the database". Remove the "And it isn't even lunch" end it with a less cringey line."
**Why:** Each scene opens on an everyday annoyance that is struck out by what runcastle does, and the four things that make runcastle different get about twice the time. The longer film is fine because it plays only when clicked. The last line of the merge now answers the opening's "and nothing shipped". Where this differs from the picture, this wins.

### 16. The finished film
**Decision:** "Yes, this is the film." The 2 minute 7 second film with the new middle is the one for runcastle.dev.
**Why:** Seen whole, with its voice. It replaces the 60 to 75 seconds first asked for: the extra time goes to what makes runcastle different.

## Build notes
- The opening is drawn (`scripts/social-studio/remotion/Opening.tsx`), and so are the chores and the wall of small annoyances (`remotion/Drawn.tsx`). The eight scenes between and after them are the real app, filmed on made-up data from `apps/web/preview/clip-launch.html`. `remotion/Launch.tsx` joins them.
- The camera moves of a filmed scene are in its `track.json`, so a closer look can be tried without filming again. Put the same numbers in `launch/film.mjs`.
- All times live in `scripts/social-studio/launch/opening.json` and `film.json`. `launch/timeline.mjs` turns them into one clock that the picture, the sound and the captions all read.
- To make it again, run these from the repo's root, with node, not bun. `<audio>` and `<scenes>` are folders outside git.
  1. `cd scripts/social-studio && bun install`, once: the recorder has its own packages.
  2. The voice: send the whole of `voice.txt` (beside this file) in one request to ElevenLabs text to speech, model `eleven_v4`, voice `alFofuDn3cOwyoz1i44T`. Then find the pauses in the new take and set the `from` and `to` times in `opening.json` and `film.json`.
  3. The sound effects: `node scripts/social-studio/launch/effects.mjs <audio>`. Both this and the voice need `ELEVENLABS_API_KEY` and spend credits.
  4. The scenes: `cd apps/web && bunx vite --port 4613 --strictPort` in one terminal, then `node scripts/social-studio/launch/film.mjs <scenes>`.
  5. The film: `node scripts/social-studio/launch/render.mjs <scenes> <silent.mp4>`, then `node scripts/social-studio/launch/mix.mjs <voice.mp3> <audio> <scenes> <silent.mp4> <out.mp4>`, which also writes the captions.
  6. The still: `ffmpeg -ss 20.35 -i <out.mp4> -frames:v 1 -c:v libwebp -quality 86 site/assets/video/runcastle-demo-poster.webp`, the moment when all six windows need you.
- The voice and effects files are not in git.
- The finished film, its still and its captions are in `site/assets/video/`, in place of October's.

## Review summary

- Shipped: 2026-12-24
- 21 commits · 31 files

### Review · gates review

- Outcome: handed-back

- **The film's close camera cuts words off in the design and review scenes** (observation, medium) — open
- **The notes for making the film again leave out steps** (defect, low) — fixed: cd365c12: the build notes now list every step (bun install, voice, effects, scenes, film, still), and the voice's tagged text is committed as voice.txt. The still's command was run and gives the committed picture; every spoken line in opening.json and film.json is in voice.txt.
- **"Nothing shipped" stays unstruck while the screen already shows all three features merged** (observation, low) — open
- **The design scene clicks one state, not the run of states in the storyboard** (observation, low) — open
- **A filmed scene that is missing renders as an empty window, with no error** (observation, low) — open
- **Shared recorder code changed; the six December clips were not re-rendered to confirm they look the same** (observation, low) — open
