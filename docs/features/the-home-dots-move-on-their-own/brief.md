## Purpose

The home screen ("A home screen worth opening", shipped 2026-11-27) has a dot field that reacts to the cursor. The human wants it to feel alive when nothing touches it.

A screenshot of the problem is at .runcastle-attachments/pnote_ZbhTpX-WX39I.png in your workspace — Read it before starting. It is a reference image for the pattern, not the target: the human wants far less.

## The human's words (note, 2026-11-28)

"Also, one small thing is that in the home page, I would like the dots animation to play on its own in some sort of noise pattern. Something like the attached but a lot more subtle. I feel like this will elevate the page (keep it professional and sleek though)"

## Decided with the human (2026-11-28)

- A slow drifting noise pattern changes the dots' size and brightness by itself, much quieter than the reference. Professional and sleek comes first.
- It stops for people whose system asks for reduced motion.
- The human sees the motion before it is finished. A still picture cannot show it: give them a page they can open.
- Also here, from that feature's review: at rest the dot field is close to invisible on a standard (1x) screen. Make it visible there.

## Must not swallow

- The message box's look ("A better message box"); it sits on this field, so keep the field quiet behind it.
- The home's layout and quick access.

## Understood

- The field listens on the window for the cursor and a click (fix 29917505); the drift must live with that reaction, not replace it.
- It runs all the time the home is open: keep it cheap (pause when the tab is hidden).

Involve me in: Designs and result

## Decisions

Check first: 5, 6

### 1. A slow noise pattern drifts through the dots
**Decision:** A slow drifting noise pattern changes the dots' size and brightness by itself, much quieter than the reference picture. Professional and sleek comes first.
**Why:** The human's note (2026-11-28): "play on its own in some sort of noise pattern … a lot more subtle … keep it professional and sleek".

### 2. Still for reduced motion
**Decision:** The drift stops for people whose system asks for reduced motion; they see one still frame, as today.
**Why:** Agreed with the human (2026-11-28).

### 3. The human sees it moving first
**Decision:** The motion is shown on a live design page the human can open, before it is finished.
**Why:** Agreed with the human (2026-11-28): a still picture cannot show motion.

### 4. Visible at rest on a standard screen
**Decision:** At rest the dot field is visible on a standard (1x) screen, not only on a sharp (2x) one.
**Why:** From the review of "A home screen worth opening", carried here by the human (2026-11-28).

### 5. The dots stay in their places
**Decision:** On a computer the drift only swells and brightens dots where the pattern passes; no dot wanders from its spot. The cursor's glow and the click's ring work as today, on top of the drift.
**Why:** A grid that holds still and only breathes reads as calm and exact; dots sliding around read as busy, which the human ruled out ("professional and sleek").
**Decided without you.** Alternative: let the dots also wander a few pixels with the pattern.

### 6. The phone gets the same drift, fainter
**Decision:** On a phone the same noise pattern replaces today's gentle wobble, at a lower strength, and a touch still sends a ring.
**Why:** One pattern on both screens is simpler and matches what the human asked for; the phone was already meant to be the fainter of the two.
**Decided without you.** Alternative: keep the phone's current wobble and add the noise only on a computer.

### 7. Standard screens get a slightly stronger dot
**Decision:** On a standard (1x) screen the resting dots are drawn a little larger and brighter, so they look as they do on a sharp screen; sharp screens keep today's look.
**Why:** A dot this small covers barely one pixel on a 1x screen and nearly disappears; raising it everywhere would make the sharp screens louder than the approved home.
**Decided without you.** Alternative: raise the resting dots on every screen.
