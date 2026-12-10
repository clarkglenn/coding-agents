---
name: agent-commit
description: Write or revise Git commit messages grounded in task context, explaining why, what changed, and how it was verified. Use when preparing a commit, amending its message, or drafting commit text.
---

# Agent Commit

Write for a future maintainer reading Git history without the conversation.
Explain why the change matters first, then what changed and how it was achieved,
and finally how the results were verified.

## Ground the message

Before drafting, collect the task context: the user's original goal, the observed
problem, accepted decisions and constraints, and the verification performed.
Read the relevant conversation, including corrections and changes of scope.
Consult linked issues, PR descriptions, repository documentation, or recent
history when they contain context needed to explain the change.

Inspect the actual changes being committed to confirm the final implementation;
changed files and diff hunks alone do not explain why the work was needed. For
an amend, inspect the existing commit as well. Omit abandoned approaches unless
they explain a remaining tradeoff. Ground the motivation in collected evidence;
if it is missing, recover it from available context rather than inventing it.

## Write fluent, concise prose

- Start with a short, specific, imperative subject describing the outcome.
- Begin the body with the concrete problem or motivation. Use the exact error,
  setting, field, or domain term someone would search for in Git history. When
  a name changes, include both names if they help people find the change.
- Next describe what changed and how the implementation achieves that purpose.
  For a non-obvious choice, name the behavior a future edit must preserve and
  what would break if it changed. For a contract change, state the old and new
  behavior and any required migration, replay, or configuration change.
- Link a relevant issue, pull request, or prior commit when readers can access
  it. Summarize the reason in the message itself. Keep private planning notes
  and their local paths out of shared history.
- Finish with how the results were verified and any material verification limits.
- Keep this order even in a short message. Use natural paragraphs rather than
  mechanical `Why:`, `What:`, and `Verification:` labels; paragraph count is flexible.
- Scale detail to the change. Use bullets when several distinct changes need
  them, and honor explicit user requests and established repository conventions.
- For a squash commit, write one message for the combined change so its
  rationale and verification reach the target branch.
- Hard-wrap body prose at 72 columns using actual newlines. Preserve blank
  lines between paragraphs and keep long URLs or other unbreakable tokens intact.
  Check line widths in the exact message passed to Git, and use `git commit -F`
  with a message file to preserve the wrapping when creating or amending a commit.
- Aim for a body of about 500 characters, excluding the title and its separating
  blank line. Use more space when needed to preserve the rationale, a compatibility
  constraint, or a verification limit. Trim repetition and honor explicit length
  requests.

## Describe verification honestly

Say which relevant checks ran and what they established. For a subtle regression,
name the focused test or a short command readers can rerun, including any
required build configuration or environment. Report coverage visible in the
diff as coverage, and report a pass only when there is a recorded result.

Distinguish tests using mocks or service doubles from live integration checks.
Mention material failures, checks that could not be run, and important behavior
that remains unverified. Do not claim that everything works merely because a
build or a narrow test passed. Reuse still-applicable verification from the
session; do not invent results or run unnecessary checks just to fill the message.

## Example

```text
Prevent duplicate orders when an export retries

The partner can accept an order before the response times out. A retry
with a new Idempotency-Key creates a duplicate order.

Persist the Idempotency-Key before the first send and reuse it on every
retry, including after a worker restarts.

OrderExportRetryTests passed with a simulated lost response and restart.
The live partner endpoint was not tested.
```

Apply these preferences to the requested Git operation. For a message-only
amend, preserve the commit's file contents even if other changes are staged.
