---
name: tdd-specs
description: >-
  Test-driven development: write failing tests before implementation using
  the project's existing test framework and conventions. Reads /docs/PLAN.md
  for the build plan and /docs/STORIES.md for user stories, and stops to ask
  for either if it is missing. Generates red tests in the repository's
  current style (xUnit, NUnit, MSTest, TUnit, Vitest, Jest, etc.) rather
  than introducing a separate test/spec framework. Use when asked to "write
  the tests first", do TDD, turn a plan or stories into failing tests, or
  when the team wants executable specs expressed as ordinary tests.
---

# Test-Driven Development — Tests First

Write the tests before the implementation, in the style the repository
already uses. This skill does not introduce a new test runner or DSL.

## Non-negotiable workflow

### 1. Require the plan

Look for `/docs/PLAN.md` first.

- If it is missing: stop and ask for it, or offer to scaffold/draft it.
- If it exists: read it fully and derive the target slices from it.

### 2. Require the user stories

Look for `/docs/STORIES.md` next.

- If it is missing: stop and ask for it, or offer to scaffold/draft it.
- If it exists: read it fully. Each story should map to one or more red tests.

### 3. Detect the existing test style

Inspect the repository before generating tests.

- Reuse the existing framework, folder structure, naming, fixtures, helpers,
  and assertion style.
- Match the nearest existing test file over generic defaults.
- If the repo has no tests yet, state that clearly and propose the smallest
  default that fits the stack instead of inventing an elaborate harness.

### 4. Generate red tests

For each uncovered story or acceptance criterion, write failing tests that:

- express behavior clearly in ordinary test code;
- arrange all required state explicitly inside the test or shared test helper;
- assert one observable outcome per assertion block;
- fail for the right reason before implementation exists.

Stop after the tests exist. Do not write implementation code under this skill.

## Hard rules

1. Follow the project's existing framework and idioms. No new spec library,
   no extra DSL, no special runner.
2. Prefer readable test names that encode behavior and outcome.
3. Cover happy paths first, then edge cases and sad paths.
4. Drive at least one test through the real entry point for behavior that
   matters on a production path.
5. If a story is underspecified, stop and send the user back to refine it.
6. Newly generated tests must be red or pending in a way the existing test
   framework already understands. Never let placeholder tests pass silently.

## Output

- New failing tests for uncovered stories, written in the repository's
  existing test style.
- No rewrites of existing tests unless the user explicitly asks.
- A short report of which stories were covered, skipped, or blocked.

## Templates

- `templates/PLAN.md` — build-plan scaffold when `/docs/PLAN.md` is missing.
- `templates/STORIES.md` — story scaffold when `/docs/STORIES.md` is missing.