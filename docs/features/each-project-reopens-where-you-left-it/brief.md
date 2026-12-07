## Purpose

A small fix from the human's notes. Someone working across several projects loses their place every time they switch: coming back to a project lands on its empty New screen.

## Must not swallow

- A redesign of the project rail or of the New screen.
- Changing what a link to a chat or feature opens: an address that names a chat still opens that chat (see the shipped feature `a-chat-link-always-opens-that-chat`).
- Anything stored on the server. Other remembered navigation is in the browser; keep this there unless you find a reason.

## Decided with the human

- **What, in their words:** "Moving between projects in the mini sidebar shouldn't go to the "What are we building" page everytime. It should go back to the last opened feature. So if I'm on a feature, I go to another project, then come back, I should be on that feature".
- **Where:** the project rail (the "mini sidebar" of project letters) in `apps/web`, and the Alt+1 to 9 shortcuts that do the same thing.
- **Who sees it:** anyone with more than one project open.
- The human agreed this is a quick fix cut from main, at Result only.

## Understood

The epic's reading on 2026-12-07; check it on your branch.

- The rail and its shortcuts are in `apps/web/src/lib/project-rail.ts`; project navigation is in `apps/web/src/lib/use-project-nav.ts` and `lib/projects.ts` (`restoredView`). Some navigation state is already kept in `localStorage`.
- "Last opened feature" should be read as wherever they were in that project: a feature's chat, a worker's chat, an epic's chat. Decide the edge cases yourself and list them under "Decided without you": the remembered feature has since merged or been archived; the project is opened for the first time; the same project is open in two browser tabs or on the phone.
- The Portfolio Home cards and the Ctrl+K palette also switch projects. Make them behave the same way unless they name a specific feature to open.

## Open

- Nothing for the human.

## Ordering

Starts now, cut from main. Nothing waits on it. "One queue for every waiting question" is in progress on another branch and touches the sidebar and shortcuts, not project switching.

Involve me in: Result only

## Decisions

### 1. Switching back reopens where you were
**Decision:** The project rail, Alt+1 to 9, the Portfolio Home's project cards and the Ctrl+K palette's project rows all reopen a project where you left it: the feature you had open (on the view you left it on), the epic or orchestrator chat you had open, the All features page, or the project's home if that is where you were. A door that names a feature (a Home card's feature row, the "who is working" list) still opens that feature.
**Why:** The human's words, with the epic's reading that "where you were" covers chats too.

### 2. A worker's chat comes back to the front
**Decision:** If a worker's chat was in front on a feature page, coming back opens that feature with the same worker in front.
**Why:** The epic's reading lists a worker's chat as a place you can be. **Decided without you.**

### 3. A project you never opened, or whose place is gone, opens its home
**Decision:** A project with nothing remembered opens on its home, as today. A remembered feature that has since merged or been archived still opens (it is where you were, now shown as shipped or archived). One deleted outright falls back to the rule a dead feature link already uses: the feature that most needs you.
**Why:** Reopening a merged feature is truer to "where I left it" than guessing a new place. **Decided without you.**

### 4. Remembered per browser, not per tab or on the server
**Decision:** The place is kept in this browser's storage. Two tabs on one browser share it, and the last place either tab visited wins; the phone keeps its own.
**Why:** The brief keeps remembered navigation in the browser. **Decided without you.**

### 5. Opening the app is unchanged
**Decision:** Loading runcastle fresh, or reloading on a project's bare address, still lands where it does today (the project's home). Only switching between projects reopens the remembered place.
**Why:** The human asked about switching; the launch rule is an earlier decision of theirs (a home screen worth opening, decision 6). **Decided without you.**

## Build notes

Every address the app writes inside a project (a feature, a chat with its thread, the All features page) is noted per project in the browser's storage, from the one module that touches browser history, so Back, Forward and pings are covered too. Bare project addresses are never noted: they are passing states before the shell picks a page. The feature page also notes which worker's chat is in front, cleared when the lead comes back to the front or you move to another page.

Entering a project with no feature named pushes the remembered address instead of the bare one, and hands the remembered worker to the existing "bring this worker forward once landed" carry-over. The project shell already opens whatever an address names, so it needs no change.

Tests: unit tests for the remember/recall module, and the project-nav test seam for "enter a project with a remembered place". Built by the lead alone; one drive review at the end.

## Review summary

- Shipped: 2026-12-07
- 3 commits · 6 files

### Review · drive review

- Outcome: dropped

- **Deleted-feature fallback checked by pointing the remembered place at a missing feature, not by a real delete** (observation, low) — open
