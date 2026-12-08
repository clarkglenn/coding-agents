---
name: tdd-specs
description: >-
  Write failing tests first for a specified behavior, regression, or planned
  story using the project's existing test framework. In the toolkit's /spec
  workflow, map the plan and story acceptance criteria to executable tests.
---

# Test-Driven Development — Tests First

Write the tests before the implementation, in the style the repository
already uses. This skill does not introduce a new test runner or DSL.

## Workflow

### 1. Identify the behavior

For a standalone regression or feature, use the requested behavior, the
affected public entry point and the nearest existing tests. Ask about an
expected outcome only when the request and surrounding code leave it unclear.

For planned stories, use the private catalog supplied by the calling skill.
When invoked independently for planned stories, run the installed `toolkit-init`
skill’s `scripts/catalog.py` with Python 3 from the project root. Read
`PLAN.md` and `STORIES.md` there. A legacy project copy can seed a missing
private file. Write executable tests in the project's existing test tree.

### 2. Detect the existing test style

Inspect the repository before generating tests.

- Reuse the existing framework, folder structure, naming, fixtures, helpers,
  and assertion style.
- Match the nearest existing test file over generic defaults.
- If the repo has no tests yet, state that clearly and propose the smallest
  default that fits the stack instead of inventing an elaborate harness.

### 3. Generate red tests

For each requested behavior or uncovered acceptance criterion, write failing tests that:

- express behavior clearly in ordinary test code;
- arrange all required state explicitly inside the test or shared test helper;
- assert one observable outcome per assertion block;
- fail for the right reason before implementation exists.

Run the focused tests and confirm that the failure demonstrates the missing behavior.
For a tests-only request, report the red result. For a full TDD request, continue
with implementation and rerun the tests.

## Hard rules

1. Follow the project's existing framework and idioms. No new spec library,
   no extra DSL, no special runner.
2. Prefer readable test names that encode behavior and outcome.
3. Cover happy paths first, then edge cases and sad paths.
4. Drive at least one test through the real entry point for behavior that
   matters on a production path.
5. Clarify any missing acceptance criterion that would change the expected result.
6. Newly generated tests must be red or pending in a way the existing test
   framework already understands. Never let placeholder tests pass silently.

## Output

- New failing tests for uncovered stories, written in the repository's
  existing test style.
- No rewrites of existing tests unless the user explicitly asks.
- A short report of which stories were covered, skipped, or blocked.

## Templates

- `templates/PLAN.md` — build-plan scaffold when `PLAN.md` is missing.
- `templates/STORIES.md` — story scaffold when `STORIES.md` is missing.