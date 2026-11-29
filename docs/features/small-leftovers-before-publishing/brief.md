## Purpose

The epic "Pre-Launch Polish" shipped its features; their reviews left a few low findings open. The human said (2026-11-29): "Alright, create the fixes and complete them." These are the ones small enough to fix together.

## What to fix

1. **An epic's count reads wrong in the sidebar.** From the review of "A calmer sidebar, again" (merge commit on main, 2026-11-29): the epic foot's bare count sits beside the highest mark only, so "⚠ 2" reads as two broken, when it means two features, one of which has trouble. Make the row say what is true at a glance. Keep it as quiet as that feature made the sidebar; read its decisions first.
2. **An old empty "New chat" opened from the epics list** shows the home's new heading without the dot field or quick access (review of "A home screen worth opening", merge commit 8a0ed355). It should look like the home, or not carry the home's heading.
3. **One rule for "is this epic open for new work".** The review of "New work finds its own home" (merge commit 6cf3cfb1) found the routing card's picker offering an unnamed epic that holds features, which the server then refuses. "Close and delete epics" and "An epic has its own branch" changed the states since (completed, archived). Check whether the picker and the server now share one definition; if not, give them one.

For each, say in the review package whether it was already fixed by a later feature, fixed here, or left and why.

## Must not swallow

- Any restyle. "One consistent look for every component" is a separate, parked feature.
- The message box's glass strength and corners: the human's open choice.

Involve me in: Nothing

## Decisions

Check first: 1, 2

### 1. Each mark in an epic's foot carries its own count
**Decision:** The foot's work-in-motion token shows one mark per state, each with its own bare count, in the old priority order: failed, stuck, working, held by the usage limit, then the hollow ring for idle and up next. Empty states are left out. Two features with one failed read "⚠ 1 ◌ 1", never "⚠ 2". It stays one button that opens the same drawer, with marks and bare counts and no words (a-calmer-sidebar-again decision 6). Its hover words gain "failed" and "stuck", so they match the marks.
**Why:** It says what is true at a glance and keeps the sidebar as quiet as that feature made it. Chosen over splitting it into one token per state, which would put several buttons on one drawer.
**Decided without you.** Alternative: keep one mark, and count only the features that mark means.

### 2. An old empty New chat drops the home's heading
**Decision:** "What are we building?" shows only with the home's dot field and quick access: on the New screen and in the chat just born from it. An older empty New chat opened from the epics list shows the plain empty chat ("New chat") with the composer.
**Why:** The home's address is the chat page with no chat named, and an address naming a chat is that chat, not a second home (a-home-screen-worth-opening's tests say so). Showing a second full home inside another chat would make the two hard to tell apart.
**Decided without you.** Alternative: give that chat the full home look, with dots and quick access.

### 3. The epic picker and the server already share one rule
**Decision:** No change. The routing card's picker and the server that accepts a home both call one rule in core (`epicIsOpen`): a project chat that is not hidden, completed or archived, and is named or holds a feature. "Close and delete epics" made it shared and tests it on the server side.
**Why:** The review finding is already fixed by that later feature.
**Decided without you.** Alternative: none worth taking.

## Build notes

The foot fix lives in the sidebar's epic card. One function sorts each feature in motion into exactly one state, highest first, and both the marks and the hover words read from it. The older fold row already shows its counts in words, so it is left alone. Tested in the sidebar's component tests: a failed and an idle feature give two marks with "1" each, and the hover names both.

The heading fix is in the project chat. It passes the home's heading as the empty state only when the home is passed with it, so any other empty project chat falls back to the thread's plain empty state. Tested in the home landing tests: an empty unnamed chat opened by its address shows no heading and no quick access.

I build both myself; they are small. The review is a subagent review of the diff, its defects recorded as findings.

How each leftover ended, for the review package:

- The epic's count: fixed here. Each state in motion has its own mark and bare count, and the hover words name failed and can't-start too. In a rare, very full epic (three states in motion, parked, not on main and 10+ shipped, at the narrowest sidebar), the foot may run out of room. That was estimated, never seen, and left alone, because wrapping or shrinking the foot would be a layout change.
- The old empty New chat: fixed here. The home's question shows on the New screen and with the home around it, never in another empty chat. A first chat that "Start the project" makes now shows the plain empty chat for the moment before its orchestrator speaks.
- One rule for open epics: already fixed by "Close and delete epics". The picker and the server both use core's one rule, so nothing changed here.

## Review summary

- Shipped: 2026-11-29
- 8 commits · 6 files

### The lead's own review

- **The home-landing test's first case can time out under a loaded full suite** (observation, low) — open
- **Two project-chat tests still expected the home's question with no home around it** (defect, high) — fixed: ceee8c72: the heading also shows on the unstarted New screen (startsAs); the empty-started-chat test now expects the plain empty chat. project-live, home-landing and sidebar-inbox pass.
- **The epic foot may clip its far-end token in a rare, very full case** (defect, low) — accepted, not fixed: An estimate for a rare, very full epic (three states in motion plus parked, not on main and 10+ shipped at the narrowest width). ceee8c72 narrowed the gap between marks to keep it tighter. Wrapping or shrinking the foot would be a layout change this cleanup should not make; noted in the build notes.
