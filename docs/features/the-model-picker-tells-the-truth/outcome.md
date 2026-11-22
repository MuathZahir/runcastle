# Outcome — The model picker tells the truth

Every chat's model picker always shows the model that is actually answering, and says so when a pick didn't take.

- Shipped: 2026-11-22

## What shipped

9 commits · 11 files

## Review record

### Review · drive review

- Outcome: handed-back

- **A pick made while the chat is stopped draws "Now on Haiku 5.5" twice (pre-existing on main)** (observation, low) — open
- **A pick made while a reply is streaming flips the picker back, then shows a false "You picked Sonnet 5.5, but the agent is still answering on Sonnet 5.5"** (defect, high) — fixed: 44a90354: a reply begun before a pick no longer counts as an observation, and the first reply after a pick is compared with the pick itself. Verify review confirmed it in the app.
- **A pick made on a stopped chat that the agent doesn't take at launch likely gets no "didn't take" line (read in code, not driven)** (observation, medium) — open

### Review: verify · drive review, verify

- Outcome: handed-back
- Verified fix commits: 44a90354 fix(threads): judge a pick by its own model, not by a reply begun before it

- **An older model's reply draws a false "Now on Haiku 4.5 (claude-haiku-4-5-20251001)" and the picker shows that raw id** (defect, low) — fixed: 6dda1780: the same-model check strips the date and 1M suffix, so the dated id counts as the picked model. Verify review sess_Lv172w0DFgsK confirmed in the app: one divider, no dated id, nothing observed logged.

### Review: verify · drive review, verify

- Outcome: dropped
- Verified fix commits: 6dda1780 fix(threads): a reply from a model's dated id is the same model

- **Picker still reads "Haiku 4.5 (claude-haiku-4-5)" after picking Haiku 4.5** (observation, low) — open

## Notes record

- No human notes

## Workers

- Review (review) — handed-back · 5428796 tokens
- Review: verify (review) — handed-back · 3966951 tokens
- Review: verify (review) — dropped · 1490977 tokens
