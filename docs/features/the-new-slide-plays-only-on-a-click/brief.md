## Purpose

The message box on the New screen (and possibly other chat pages) slides in from the left far too often: opening a project, opening the chat page, and even after sending a message. The human wants that motion to mean one thing only: you clicked "What are we building?" in the sidebar.

## Decided with the human

In their words: "It was supposed to be that the button goes to the left and the text box comes from the left only when I click the button. Not everytime I open the chat page."

- **Plays:** only on a click of the sidebar's "What are we building?" box. Then the box moves left and the message box comes in from the left, as one paired motion.
- **Never plays:** when you switch to or open a project, when you open the chat page any other way, or when you send a message.
- **The button's half is missing today:** "the animation stopped playing on that thing. So it only happens on the text box." Bring it back.

## Decisions

1. **No slide at all (2026-11-30).** Asked whether to restore the paired slide, the human said: "Or do we just remove this animation. I feel like it's not very professional." Agreed: New opens with no motion, from any door. This replaces the "Plays only on a click" and "bring the button's half back" lines above.
2. **The sidebar's "What are we building?" box gets a better look (2026-11-30).** In their words: "I want to improve the 'What are we building' button in the sidebar. It looks ugly and basic." Designed on a design page; the human approves it before it ships.

## Build notes

- The composer's slide was a mount animation in the chat column (`animate-composer-in` in `ThreadColumn.tsx`), so it replayed on every New mount. Removed with the unused door, slot, caret and land-in keyframes in `theme.css`. The focus-on-open stays.

## Understood

- The sidebar box lives in `apps/web/src/components/SidebarAskNew.tsx`. Its own comment says the feature *A calmer sidebar, again* removed the slide on purpose ("no slide when New opens or closes"). The human now wants the button's slide back, but only on a click. That reverses part of that earlier decision; that's the human's call and it stands.
- Where the message box's slide comes from is not found yet. It may be a mount animation that replays whenever the composer remounts (project switch, route change, send).

## Must not swallow

Other motion in the app (dialogs, toasts, list rise-ins) stays as it is. No broader motion rework.

## Open

- The box's new look (decision 2): on its design page, waiting for the human.

## Ordering

Nothing waits on it, and it waits on nothing.
