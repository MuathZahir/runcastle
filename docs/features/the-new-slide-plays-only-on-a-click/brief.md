## Purpose

The message box on the New screen (and possibly other chat pages) slides in from the left far too often: opening a project, opening the chat page, and even after sending a message. The human wants that motion to mean one thing only: you clicked "What are we building?" in the sidebar.

## Decided with the human

In their words: "It was supposed to be that the button goes to the left and the text box comes from the left only when I click the button. Not everytime I open the chat page."

- **Plays:** only on a click of the sidebar's "What are we building?" box. Then the box moves left and the message box comes in from the left, as one paired motion.
- **Never plays:** when you switch to or open a project, when you open the chat page any other way, or when you send a message.
- **The button's half is missing today:** "the animation stopped playing on that thing. So it only happens on the text box." Bring it back.

## Understood

- The sidebar box lives in `apps/web/src/components/SidebarAskNew.tsx`. Its own comment says the feature *A calmer sidebar, again* removed the slide on purpose ("no slide when New opens or closes"). The human now wants the button's slide back, but only on a click. That reverses part of that earlier decision; that's the human's call and it stands.
- Where the message box's slide comes from is not found yet. It may be a mount animation that replays whenever the composer remounts (project switch, route change, send).

## Must not swallow

Other motion in the app (dialogs, toasts, list rise-ins) stays as it is. No broader motion rework.

## Open

- Exactly how the paired motion should look and feel, if the old version is not a good guide. Show the human before merging.

## Ordering

Nothing waits on it, and it waits on nothing.
