## Purpose

The human is about to market runcastle in public and wants a set of short demo clips ready for launch. "A recorder for demo clips" builds the recorder, its skill and the first clip (answering questions while the agent keeps working). This feature records the rest with that recorder, after the human has settled its look.

## Must not swallow

- Changes to the recorder's look (cursor, zoom, tall layout). That was settled with the human in the recorder feature. If a clip needs something the recorder cannot do, say so and ask.
- Changes to the app to make it film better.
- Posting anything anywhere. Bundles are files on the human's machine.
- Voice-over, music or sound.

## Decided with the human

- **The cut:** "One clip first, five after". These are the five after.
- **Where it lives:** bundles go in `marketing/posts/<slug>/`, which is kept out of git ("Tool in the repo, bundles untracked"). Anything the clips need that is code (seeded pages, storyboards) is committed beside the recorder.
- **Who sees it:** the human, who posts the clips.

## From the brief the human brought (not yet decided)

The five clips an agent proposed; the human has not gone through them one by one:
- `02-test-drive-scenarios`: watching the review package, then clicking a scenario such as "0 credits left" to test-drive that exact state.
- `03-involve-me-in`: changing the "Involve me in" level (Everything, Result only, Nothing) and the "Decided without you" list.
- `04-design-mode`: iterating on a screen in the real frontend dev server without starting the backend.
- `05-ctrl-j-triage`: pressing Ctrl+J to jot a bug with a screenshot, then the orchestrator sorting notes into features and epics.
- `06-phone-tailscale`: pairing a phone with the QR code and approving a design or answering a question from it.

## Understood

- Read the recorder feature's brief and its skill first (`docs/features/a-recorder-for-demo-clips/`): they hold the look the human approved and how a clip is made.
- The phone clip is the riskiest: it needs the phone screens filmed at a phone's size, and the pairing shown without a real device. Say early if the recorder cannot do it.
- Check what each screen really does on your branch before storyboarding it. The list above was written from memory.

## Open

- Whether all five are wanted, and in what order. Ask the human before recording.

## Ordering

Starts by itself when "A recorder for demo clips" merges.

Involve me in: Designs and result

## Decisions

Check first: 4

### 1. The cut
**Decision:** "One clip first, five after". These are the five after.
**Why:** Decided with the human in the recorder feature.

### 2. Where it lives
**Decision:** Bundles go in `marketing/posts/<slug>/`, kept out of git ("Tool in the repo, bundles untracked"). What the clips need that is code (filming pages, clip files) is committed beside the recorder.
**Why:** Decided with the human.

### 3. Who sees it
**Decision:** The human, who posts the clips.
**Why:** Decided with the human.

### 4. The phone clip shows the link, not a real scan
**Decision:** The phone clip films the desktop's "On your phone" settings (Turn on, the QR code, the four steps) with a made-up address in the code, then cuts to the app's real phone layout. No real phone, tailnet or notification is filmed, and the desktop never shows "phone connected" because the app has no such state.
**Why:** The app cannot be changed to film better, and a real device can't be recorded the same way every time. Chosen over filming a real phone with a screen recorder.
**Decided without you.**

### 5. Which clips, and in what order
**Decision:** All five, in this order: test drive in a named state, notes (Ctrl+J, then Triage), Involve me in, designs, phone.
**Why:** The human took the recommended order ("Everything else is fine"), with clip 3 reshaped as below. Chosen over dropping the phone clip for "one idea becomes several features".

### 6. What the Involve me in clip shows
**Decision:** Not a feature being switched to another level. The human's words: "the fact that it's automatically decided by the agent creating the features and you can edit those so you're not stopped by trivial things, you're only stopped for features that need that. And the fact that you can just turn all levels in an epic to "Nothing" so the feature works while you're sleeping (which I think could look good in a video)."
**Why:** "I don't think switching a feature to a different level shows its power."

### 7. The test drive clip's story and words
**Decision:** About 45 to 50 seconds on a made-up app where users spend credits. Opening card "Tired of clicking for 20 minutes to test one change?". The old way, drawn: another agent says "Done! Users with 0 credits now see a Buy credits screen." (*"Your agent says it's done."*); you sign up and confirm your email (*"To check it, you need an account with 0 credits."*); you press Generate while the counter falls 50, 49, 48… (*"So you spend them. One by one."*); a "20 minutes later" card, the counter hits 0 and the Buy credits screen is broken (*"And it's broken."*). Text-only scene "Now the same check in runcastle.". Then the real app: the feature turns "Ready to test" and its review package arrives with the agent's own recording and pictures (*"The agent tests its own work first."*); the scenario list "0 credits left", "Card declined", "First purchase" (*"Then hands you ready-made test states."*); "Drive this" on "0 credits left" opens the app signed in at 0 credits on the Buy credits screen (*"One click, and you're there."*, then *"No setup. No 20 minutes."*). End card "Stop babysitting your coding agents.". The tall cut acts the same story on the phone layout.
**Why:** The human took the recommendation ("Yes, build it as written").
**Reopened:** after seeing both cuts: "This is fine but I don't like the example, some might say "Or just tell the agent to update the database" or something. I want a better example." The cuts, the drawn old way and the words stay as the shape; the made-up app and its state change once the human picks the new example. The human picked **a failed monthly renewal** ("Failed monthly renewal"): a state that lives in the payment provider, so a database edit can't make it. Chosen over "Removed from a shared project". The new story, taken as written ("Yes, build it as written"): a made-up writing app, pagekiln, with a $12/month Pro plan. Opening card unchanged. The old way, drawn: another agent says "Done! A failed renewal now shows an Update your card screen." (*"Your agent says it's done."*); you sign up and subscribe to Pro with a test card (*"To check it, you need a subscription a month old."*); in a made-up payment provider's test dashboard you switch to a card that fails, move the test clock from Mar 3 to Apr 3 and wait for it to notify the app (*"So you fake a card, then fast-forward a month."*); "20 minutes later", the Update your card screen is broken (*"And it's broken."*). "Now the same check in runcastle." Then the feature "Update the card when a renewal fails" turns Ready to test with its review package (*"The agent tests its own work first."*); scenarios "Renewal declined", "Card expires next week", "Cancelled, active till month end" (*"Then hands you ready-made test states."*); "Drive this" on "Renewal declined" opens pagekiln a month into Pro on "Your payment didn't go through" with Update card (*"One click, and you're there."*, *"No setup. No 20 minutes."*). End card unchanged. The payment dashboard is generic: no real provider's name, look or test card numbers.
**Kept:** both cuts and the post text, refilmed sharp ("Keep it").

### 8. The test drive clip's tall cut
**Decision:** Filmed on its own on the real desktop layout in a narrow, tall window (about 860 by 1180), with the sidebar folded so the chat and the drive fit, and the camera moving in so text stays readable. Not the phone layout, because the phone never opens the drive view.
**Why:** The human took the recommendation ("Narrow desktop window"), over the wide recording in a tall frame and over the phone layout stopping at the review package. The phone-layout rule still holds for clips the phone can show.

### 9. The notes clip's story and words
**Decision:** About 30 seconds, continuing pixelpond. Opening card "Spot a bug mid-test? Don't stop to explain it." While test-driving pixelpond's Buy credits screen, Ctrl+J opens "Jot a note" (*"Press Ctrl+J on any screen."*); you type "The $20 price wraps onto two lines", paste a screenshot and press Enter, and it reads "Noted in pixelpond · 3 open" (*"Jot it, paste a screenshot, keep testing."*). The project home's Notes panel holds 3 notes, one with a thumbnail; you click "Triage 3" (*"Later, one click sorts them all."*). The orchestrator's card "Where each of your 3 notes goes" sends two into the Credits epic and makes one a quick feature (*"The agent works out where each one goes."*); you click "Route all 3" (*"Each one becomes a feature, ready to build."*). End card "Stop babysitting your coding agents.". No drawn old way. The tall cut is a narrow desktop window, as in the test drive clip, because the phone has no Ctrl+J and no Triage button.
**Why:** The human took the recommendation ("Yes, build it as written"), over adding a drawn old way first.
**Kept:** both cuts and the post text, refilmed sharp ("Keep it"), with the note saying "two lines" while the price wraps onto three.

### 10. The Involve me in clip's story and words
**Decision:** About 35 seconds on pagekiln, with no drawn old way. Opening card "Does your agent stop you for every little thing?". In the project chat you ask "Plan team plans: seats, invites, a bill per seat, and rename Workspace to Team."; the agent creates four features, each row showing the level it picked: "Rename Workspace to Team" Nothing, "Invite people by email" Result only, "Seats page" Designs and result, "Charge the team per seat" Everything (*"The agent picks how much each feature needs you."*). You change "Invite people by email" to Nothing (*"Change any pick. Small things never stop you."*). In the epic's "⋯" menu you pick "Set all 4 features to…", then Nothing (*"Going to bed? Set the whole epic to Nothing."*). Overnight, sped up, the sidebar rows go from working to reviewing to merged (*"It keeps working while you sleep."*). Morning: three are merged, and "Charge the team per seat" waits on "Add the live payment key to go on." (*"It still stops for money and accounts."*). End card "Stop babysitting your coding agents.". The tall cut is a narrow desktop window, because the phone has no "Set all" menu.
**Why:** The human took the recommendation ("Yes, build it as written").
**Kept:** both cuts (44 seconds) and the post text ("Keep it"). The real app shaped three beats: the night shows "Review" rows and then merges, the morning line shows in the home's "Waiting on you" list, and the post text keeps to the README's claims.

### 11. The designs clip's story and words
**Decision:** About 35 seconds on pagekiln, following the "Seats page" feature from the Involve me in clip, with no drawn old way. Opening card "Only see a new screen once it's fully built?". In the feature chat the agent writes "Before I build, here is the Seats page. The switcher walks its four states." beside a design card "Seats page · Waiting for you" (*"Before it builds, the agent shows you the screen."*). Clicking the card opens the Design tab on pagekiln's live Seats page (*"In your own app, on fake data. No backend running."*). The state switcher in its corner walks Seats, Inviting, Seat limit reached, No one yet (*"Walk every state in one click."*). You type "Make the limit warning red and add a Buy seats button."; the agent answers and the page refreshes with the change (*"Ask for a change. It updates in place."*). Approve turns the card Approved (*"Approve it, and then it builds."*). End card "Stop babysitting your coding agents.". The tall cut is a narrow desktop window; approving on the phone belongs to the phone clip.
**Why:** The human took the recommendation ("Yes, build it as written").
**Kept:** both cuts (42 and 46 seconds) and the post text ("Keep it").

### 12. The phone clip's story and words
**Decision:** About 30 seconds, continuing pagekiln's "Seats page" design, with the link screen shown on a made-up address (decision 4). Opening card "Your agents need you. You're not at your desk.". On the desktop, Settings → On your phone, you press Turn on and the QR code and four steps appear (*"Turn on the private link once. Scan the code."*). Cut to runcastle's real phone layout, where "Seats page" says it is waiting for you (*"Every feature, in your pocket."*). Tap it and the chat opens; tap the design and it opens full screen, live (*"See the new screen wherever you are."*). Tap Approve (*"Approve it, and the agent builds on."*). Last phone shot (*"Only your own devices can reach it."*). End card "Stop babysitting your coding agents.". The settings screen keeps its real mention of Tailscale. Tall cut: the settings in a narrow desktop window, then the phone layout filling the frame. Wide cut: the settings fill the frame, then the real phone layout sits in a plain phone-shaped rounded frame in the middle, with no device or brand drawn; that frame is the clip's one new visual element.
**Why:** The human took the recommendation ("Yes, build it as written").
**Kept:** both cuts (29 seconds) and the post text ("Keep it"), with the phone shots unzoomed and the wide cut's phone text small.

## Build notes

Every clip is made with the recorder exactly as the recorder feature left it: the look (dark slate, one blue, grid and dots), the owner's rulings in the demo-clip skill, a wide cut and a tall cut where the tall one is the app's real phone layout filmed on its own, and post text for X and Instagram only. Length follows the story at a slow pace; the old 20 to 35 second limit no longer holds (the first clip runs about 49 seconds).

One clip at a time. For each: write its story and every on-screen word (cards, captions, end line), get the human's yes on them, then build the filming page and film. Show both cuts, take their words, then write the post text and get a yes on it. Nothing is filmed for the next clip before the current one is settled.

What the screens really do today (checked on this branch; the proposal was written from memory):
- Test drive: when the lead declares a feature ready, its chat shows a "Review package" card with pictures and a list of scenarios, each with a "Drive this" button; the status reads "Ready to test" and the main button "Test drive · <scenario>". "0 credits left" is a name the clip's made-up sample gives a scenario.
- Involve me in: four levels (Everything, Designs and result, Result only, Nothing). The orchestrator picks each new feature's level when it creates it, and the created-feature rows in its chat let the human change it; an epic's "⋯" menu has "Set all N features to…". "Decided without you" is a section of the opened review package, not a list of its own.
- Designs: the lead shows a design, it opens in the Design view, the human approves it with "Approve & next". Iterating happens through the chat; nothing is edited in the app. The design frame loads from a second local port, so the clip's prepare step starts a small server for it.
- Notes: Ctrl+J opens "Jot a note"; the screenshot is pasted, not taken by the app; sorting starts when the human presses "Triage N" in the Notes panel and the orchestrator answers with created features.
- Phone: Settings → "On your phone" → Turn on shows a QR code and four steps; on the phone, a design has Approve in its own bar. Answering questions on the phone is already the first clip's tall cut.

Each filming page mounts the whole app on made-up data like the first clip's, and answers every write it uses (the fake API refuses any it does not answer). `apps/web/preview/readme-shots.tsx` already has fakes for the review package, involvement, designs, notes and drives to borrow from; it is read, never edited.

Frames are captured at the device scale (the recorder passes a clip with `scale` to Chrome's screenshot call); without it this Chrome returns one pixel per CSS pixel and zoomed shots look blocky. Every clip was refilmed after the fix.

The wide cut's caption block is as wide as the app window (1536 instead of 1100 pixels), so a long caption stays on one line instead of wrapping up to the top edge. It counts as a layout fix, not a look change: the human was told when asked about the designs clip and kept it. Captions that already fit on one line render as before.

The phone clip added two things to the recorder, both unused by the other clips. First, a step that marks a cut to another shot (`stage.shot()`). Second, a per-shot setting in the composition that puts the phone layout in a plain rounded frame in the wide cut. Clips that never mark a cut render as before: the designs clip, re-rendered, matched frame for frame.

The recorder measures an element inside an iframe from the iframe's own corner, so its pointer and zoom miss such elements. The designs and phone clips add the iframe's offset themselves, and the demo-clip skill says how. The recorder itself is unchanged.

Where to test: each filming page's typecheck, the recorder's own type check, and the frame sheets the recorder writes beside each video. Left out: posting, sound, changes to the app or to the recorder's look.

## Review summary

- Shipped: 2026-12-08
- 25 commits · 35 files

### Review · gates review

- Outcome: dropped

- **Wide captions widened from 1100 to 1536 px for every clip, a recorder look change with no recorded yes** (defect, medium) — accepted, not fixed: A layout fix, not a look change: long wide captions wrapped up to the top edge. The human was told in the designs verdict question and kept it. Now recorded in the brief's build notes (9b457398). One-line captions render as before.
- **The demo-clip skill doesn't describe the new cut-to-another-shot step or the iframe offset workaround** (defect, low) — fixed: 9b457398: the demo-clip skill now covers stage.shot, the iframe offset helpers and the shared design-frame server.
- **The design-frame server and its port are copied into two clips and a third file** (defect, low) — fixed: 9b457398: one server in scripts/social-studio/design-frame.mjs, used by the designs and phone clips. The browser side keeps its own PASS_PORT in clip-designs-data.ts.
- **clip-test-drive-data.ts is now only the notes clip's data but is still named and described as the test drive clip's** (defect, low) — fixed: 9b457398: renamed to clip-pixelpond-data.ts and clip-pixelpond-app.html, with comments naming the notes clip; type checks pass and both pages serve.
- **The notes clip still continues pixelpond, an app no other kept clip shows** (observation, low) — open
