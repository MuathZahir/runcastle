# Merge from the phone

## What the human asked

"I cant merge features on the mobile app.."

## What they get

On the phone, a feature that can be merged shows a Merge button, and tapping it opens the same Merge & ship confirmation the computer uses (including the merge-conflict path). Where: the feature's page on the phone layout. Who: the human, on their own phone.

## Why it is missing today

This was a deliberate call in `runcastle-on-your-phone` (its decisions.md, decision 4: "The phone has no Merge button, and drives stay off it", because the orchestrator could merge when asked). The bar that holds Merge (`NextStepBar`) returns nothing on a phone (`apps/web/src/components/workspace/NextStepBar.tsx`, the `if (phone) return null` line). The human now wants Merge on the phone, which reverses that decision for Merge only.

## Boundary

- Merge only. Test drive, Start and the other desktop-only controls stay off the phone as before.
- Check the epic's "Merge to main" too: if it is also hidden on a phone, say so in the chat and ask the human whether it should come along, rather than adding it silently.
- It must fit a 390px-wide screen and work by touch.

## Decisions

1. **Merge sits in the phone's "⋯" menu**, not as a button in the top bar ("Theres not much space for a button"). The row shows only when the feature can be merged and opens the same Merge & ship confirmation as the computer.
2. **The epic's "Merge to main" comes to the phone too** ("Yes put it on the phone"). The epic's phone bar gets a "⋯" menu, shown while the epic is open, with a "Merge to main" row that behaves as on the computer.

## Build notes

- The phone bar (`PhoneChatBar`) takes `actions`: lines listed first in its "…" sheet, and any one gives the bar a "…". The sheet's label is now "More", since it holds more than views.
- Feature page: Merge is that line while the header's Merge is offered and not refused; it runs the same `merge` action, so the same Merge & ship dialog and conflict path open.
- Epic: `useEpicMerge` holds the Merge to main wiring for both layouts; `EpicPhoneBar` puts it in an open epic's "…" and shows a refusal (`EpicRefusalCard`) full width under the bar.
- The draft's next-step bar stays hidden on the phone: drafts still start nothing there.
- Review fixes: a dialog's footer buttons now wrap instead of running off a narrow screen. On a phone with a live chat, the Merge dialog offers no Resolve and says to resolve on the computer, matching the conflict card (a live chat's terminal ends only from the computer). **Decided without you.**

## Review summary

- Shipped: 2026-12-01
- 6 commits · 12 files

### Review · drive review

- Outcome: dropped

- **On the phone, the conflict state of Merge & ship pushes "Resolve the merge conflict" off the 390px screen** (defect, medium) — fixed: ea416dc2: DialogFooter's button group wraps (flex-wrap, min-w-0), so the conflict footer's third button drops to its own line at 390px.
- **Phone gives mixed signals on a conflict: the chat card says "resolve it on your computer" while the Merge dialog offers Resolve** (defect, low) — fixed: ea416dc2: on a phone with a live chat the Merge dialog gets no onResolve (same rule as the conflict card, liveSessionLine) and says "Resolve the conflict on your computer"; test in merge-dialog.test.ts.
- **No scenario reaches an open epic whose branch is ahead of main** (observation, low) — open
