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

### 8. The approved look
**Decision:** Soft strength and slow speed, more dots than before (15px apart instead of 20), patches of medium size, and many clusters, so the drift covers most of the field instead of leaving wide empty stretches.
**Why:** The human picked these on the live design and approved it (2026-11-28): "By "more dots", I meant more clusters. Because right now I feel like there's too much empty space where I would like to have dots."

## Build notes

The drift lives entirely inside the existing dot field: a 3D Perlin noise (two layers) sampled at each dot's grid spot and over time, sliding slowly up and to the right while it changes shape. Most of the field reads zero; soft, broad patches ease up to full. The value adds to a dot's size and brightness before the existing edge fade, so the cursor glow and click ring sit on top unchanged. The phone's old sideways wobble is gone (decision 6).

Cost: the loop now runs while the home is open, so with only the drift moving it draws about 28 times a second, and it still stops when the tab is hidden. One redraw measured about 1.3ms in headless Chrome. Reduced motion draws one still frame with no drift.

Standard screens (pixel ratio under 1.5) draw resting dots at radius 0.7 instead of 0.55 and 1.5x brighter (decision 7).

The design page is the home's own (`preview/home.html`), with a "Standard screen (1x)" state. The human's picks from its Tweaks menu (decision 8) are now constants in the dot field; the menu and the live tuning hook are gone. Nothing else is left to build: the design is the real component. Checks are the web typecheck and test suite; the review drives the home.

Left out: the home's layout, the message box, quick access.

## Review summary

- Shipped: 2026-11-28
- 9 commits · 3 files

### Review · drive review

- Outcome: dropped

- **The human approved the 1x look on an enlarged preview; worth one glance on a real 1x monitor** (observation, low) — open
- **No scenario reaches the project home (New screen); reached by hand** (observation, low) — open
