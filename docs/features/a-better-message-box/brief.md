## Purpose

The message box (composer) is the thing the human touches most, and it looks basic. Separately, they cannot tell whether a subagent is working without scrolling up the chat.

## The human's words (notes, 2026-11-28)

- "Subagents should somehow show next to the input box or somewhere below (since right now, I have to scroll up to see if there's any subagent working or not)"
- "I also want to improve the input box throughout the application. I want to try things like liquid glass for example."

## Decided with the human (2026-11-28)

- One feature for both, because both change the same component.
- A thin line by the message box shows the subagents running in this chat, so no scrolling is needed. Where exactly (above or below) is a design question.
- The look is chosen by the human from designs: show three versions side by side on real screens (the home, a feature chat, a phone), liquid glass being one of them. The epic's caution, not a decision: glass needs something behind it to blur; the home's dot field gives it that, a chat's flat dark background gives little, and blur costs scrolling smoothness. Let the human judge by eye.
- Also here: "Needs you" can land the human in a worker's chat whose bar still shows the long reason inline, while the feature's bar was shortened by "A simpler feature top bar". Give the worker's chat bar the same short status.

## Must not swallow

- The sidebar ("A calmer sidebar, again").
- The home screen's dot field ("The home dots move on their own"). The message box sits on that field on the home; keep it readable there.
- What the composer sends or how messages are delivered. This is looks and the strip only.

## Understood

- "Throughout the application" means every place a message box appears: the home, an epic's chat, a feature's chat, a worker's chat, the drive's chats, the phone.
- Read `apps/web/STYLE.md` before styling.
- An agent's in-reply subagents are not workers (CONTEXT.md decision 16); the strip shows subagents, and workers already have their own rows.

Involve me in: Everything
