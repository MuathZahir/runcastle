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
