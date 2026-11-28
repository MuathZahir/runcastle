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
