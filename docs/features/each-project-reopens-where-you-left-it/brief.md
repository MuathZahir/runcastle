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
