---
name: team
description: Shared context for the team running this toolkit — background, tech stack, conventions, and voice. Auto-surfaced so commands and agents make decisions that match how this team works. EDIT THIS BEFORE YOUR TEAM'S FIRST RUN.
---

# About This Team

This skill is the **team's shared context file**. Other skills are
horizontal knowledge (SOLID, Postgres, security). This one is *us* — the
team the AI is working for. Fill in the three files below and the whole
toolkit starts making decisions that fit how this team works, instead of
generic best-practice mush.

## Files

- `background.md` — who the team is, what it's built, where it works, who
  the audience is. Used when the AI needs to frame explanations, write copy
  in the team's voice, or judge what "good" means for *this team* vs the
  average dev.
- `tech.md` — the team's stack rules. Languages it standardizes on,
  databases it insists on, frameworks it refuses, what it'll trade for
  shipping speed, what it won't. This is **directive**, not suggestion. The
  /design and /planout commands lean on it hard.
- `writing.md` — the team's voice. Sentence rhythm, words it avoids, tone.
  Used whenever the AI drafts a README, PR description, commit body, or any
  long-form prose under the team's name.

## How to fill them in

Open each file. Replace the bracketed placeholders with the real thing. Be
opinionated and specific — "we prefer Postgres" is weaker than "Postgres in
prod, always; no Mongo, no Dynamo, ever." The AI follows strong rules better
than soft preferences.

If a section doesn't apply to this team, **delete it** rather than leaving a
vague placeholder. Empty is better than confusing.

## When to update

- After a project where the AI made a call the team disagreed with — write
  the rule it should have followed.
- When the team's stack genuinely changes (new language, new deployment
  target).
- When the team's audience changes (writing for juniors vs seniors changes
  voice).
