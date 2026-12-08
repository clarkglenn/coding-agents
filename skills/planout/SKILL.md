---
name: planout
description: Slice SPEC into stories and an ordered task DAG. Owns STORIES.md + PLAN.md.
argument-hint: "[scope to plan, optional]"
model: opus
---

# planout

Use the host’s invocation syntax in handoffs: `$skill-name` in Codex and `/skill-name` in Claude Code.

> 🎯 **Design for change.** Slice tasks so each one touches one seam.
> A task that edits five unrelated files is a coupling smell — re-slice
> before you ship it to `/build-loop`.

Turn the design into something the build process can execute. This command
**transforms** SPEC.md — it does not re-elicit requirements.

## Scope

- IN: derive user stories from SPEC, order tasks into a dependency-aware
  checklist, mark what can run concurrently, **then generate executable tests
  from the finalized stories via the `tdd-specs` skill — always, no asking**.
- OUT: gathering requirements (`/explore`/`/design`), building (`/build-loop`).
  This authors a plan and its specs; it does not consume them.

## Preflight

From the consuming project root, resolve its private catalog:

```sh
python3 "<installed toolkit-init skill directory>/scripts/catalog.py"
```

Use the printed directory for the planning files below. An existing project
`docs/` file can seed a missing private copy. Preserve the original and any
existing private edits.

1. Read `SPEC.md` and `PROJECT.md`. If SPEC.md is a stub or full of
   `TODO`, **stop** — there's nothing to plan. Send the user back to `/design`.
2. Read existing `STORIES.md` / `PLAN.md`. Re-entrant: reconcile and
   extend; never silently drop or renumber completed (`- [x]`) tasks.

## Stories

Delegate to the **`user-stories`** skill to produce/refine `STORIES.md`
(it already formats stories so `tdd-specs` can consume them). Don't hand-roll
the format.

## Specs (always, no asking)

Once `STORIES.md` is finalized and `PLAN.md` is written, **always**
delegate to the **`tdd-specs`** skill to generate failing tests from the
stories. Do not ask the user whether to run it — it is part of `/planout`'s
contract. The generated checks should fail or remain explicitly pending until
`/build-loop` turns them green.

## Interview

Light — this is confirmation, not elicitation. ~3–5 questions, batched:

1. Here's how I sliced SPEC into stories — anything mis-cut or missing?
2. Priority/sequence right? What's the first shippable slice?
3. Any task I marked parallel that actually shares state?
4. Hard external dependencies that gate ordering?

## Produce

- **STORIES.md** (owned, via `user-stories` skill).
- **PLAN.md** (owned): a checklist `build-loop` can execute —
  - every task is `- [ ]`, top-to-bottom in dependency order;
  - each task line carries: a short id, the story it implements
    (`story:`), explicit `depends-on:` ids, a `parallel-group:` tag for tasks
    with no ordering between them, and an `owns:` field listing the files or
    modules that task alone may edit;
  - one task = one reviewable, committable unit of work;
  - tasks in the same `parallel-group:` must have disjoint `owns:` sets;
  - no task references a file or decision not in ARCHITECTURE.md/SPEC.md.
- **Wire tasks are first-class.** For every feature that touches a deployed
  entry point (exported handler, route file, `default.fetch`, Next route),
  include an explicit `wire: <feature> into <entry>` task whose acceptance is
  a real request through the production binary producing the spec's side
  effect. A task whose only acceptance criterion is "unit tests pass" is not
  allowed for code on a production path — that's how stubs ship.
- **Executable tests** (via `tdd-specs`): generated automatically from
  finalized STORIES.md + PLAN.md. Not optional.
- **MEMORY.md**: append dated entries for sequencing decisions that
  weren't obvious (why X blocks Y, why a slice was deferred).

## Hand off

Summarize: N stories, M tasks, S spec files generated, the first parallel
group, then:
`Suggested next: /build-loop — specs are in place and red.`
