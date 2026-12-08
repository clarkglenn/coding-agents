---
name: build-loop
description: Drive a PLAN.md to completion by ready task batch — independent task lanes run in parallel, commit only on pass.
argument-hint: "[path-to-PLAN.md]"
model: sonnet
---

# build-loop

Use the host’s invocation syntax in handoffs: `$skill-name` in Codex and `/skill-name` in Claude Code.

> 🎯 **Design for change.** Each task's diff should be small, local, and
> behind a stable seam. The reviewer fails work that couples modules or
> bloats blast radius — builder should pre-empt that.

Execute the private catalog’s build plan (default `PLAN.md`) by **ready
task batch**. Every ready task runs in its own worktree, even when the
ready batch has only one task. Tasks whose dependencies are satisfied and whose
ownership does not overlap run in parallel by default. You are the
orchestrator (the lead thread). You do **not** write feature code or review it
yourself — you provision lane worktrees, dispatch agents, and gate them.

## Scope

- IN: build each unchecked task, get it through review, commit it.
- OUT: planning, writing PLAN.md, authoring specs, refactor/refinement passes.
  This command **consumes** a plan; it does not author one.

## Preflight

From the consuming project root, resolve its private catalog:

```sh
python3 "<installed toolkit-init skill directory>/scripts/catalog.py"
```

Use the printed directory for the planning files below. An existing project
`docs/` file can seed a missing private copy. Preserve the original and any
existing private edits.

1. With no argument, use the catalog’s `PLAN.md`. A named plan in the catalog
   can be selected explicitly. Treat a plan supplied from outside the catalog
   as a read-only input: copy it into the catalog before updating progress.
   If a private plan of that name already exists, reconcile with it and keep
   its completed tasks. If no plan exists, ask for the plan or run `planout`.
2. Read it. It must be a checklist of tasks (`- [ ]` / `- [x]`). If it has no
   checkboxes, stop and report — it is not a build plan.
3. Start task worktrees from the agreed Git revision with the red tests.
   Untracked legacy copies of the six catalog files can stay local. Keep
   the existing clean-tree preflight for project changes and report any
   dirty tracked files without asking the user to commit planning notes.
4. Record the starting revision and run the whole-solution build and configured
   tests. Keep the commands, exit status, and failing diagnostics as baseline
   evidence. Refresh this evidence when a later batch starts at a new revision.
5. Check the host's dispatch mechanism. In Claude Code use Agent Teams with
   the registered `builder` and `reviewer` types. In Codex use its native
   subagent tool with those agent types. For a build-loop request, delegate
   each task to a builder and dispatch a separate reviewer. Use the host’s
   wait/resume tools to collect their results.
6. Confirm `git worktree` is available and that you can create one clean
   worktree per task lane. If worktrees are unavailable or you cannot provision
   a clean per-task lane worktree, stop and report. `/build-loop` does not
   fall back to branch-only or shared-worktree execution.

## The loop

Repeat until every task is checked:

1. **Select the next ready batch.** Gather every unchecked task whose
   `depends-on:` tasks are already checked. Partition that ready set by
   `parallel-group:`. Pick the next group in plan order; tasks with no
   `parallel-group:` are single-task batches, but they still run as their own
   lane. If two tasks in the batch own the same file/module, stop
   and report — PLAN.md was sliced incorrectly for parallel execution.

2. **Provision worktrees and dispatch builders.** For every task in
   the batch, create a dedicated git worktree with a deterministic lane name so
   the task has its **own clean diff boundary**. Never reuse the shared lead
   checkout for lane work. Dispatch the named `builder` with its absolute
   worktree path. Give it the exact
   task text, the relevant PLAN.md section, the files/modules it owns, the lane
   name, worktree path, starting revision and baseline results. Include relevant
   private acceptance criteria and design excerpts in the dispatch brief. Ask it to invoke
   the task-relevant skills, build the **whole solution**
   (`dotnet build` on the solution file — `.sln` or `.slnx` — every project,
   not just the one it touched), and run the existing specs (`dotnet test` /
   project test command) before reporting back. The builder **does not commit**
   unless told after a passing review + smoke for that lane.

3. **Review each lane in the same worktree.** When the builder stops editing,
   rerun the build and tests in the lane and compare them to the starting
   revision. If a baseline failure masks a task check, run the focused check
   independently where possible. Give the read-only reviewer the starting
   revision, owned paths, complete staged and unstaged diff against that
   revision, new file paths and contents, and both sets of results. For a Codex reviewer, include the actual source excerpts
   for the entry-point trace and any relevant skill guidance in the brief, so
   review can proceed from supplied evidence alone. Keep the
   reviewed files stable through the gate. If they change, refresh the evidence
   and review the new diff before committing.

4. **Handle the verdict.** Send actionable regressions to the builder for that
   lane. Resolve ownership with the lead before changing other files. If the
   reviewer needs more evidence, supply it and repeat review. Report a blocked
   lane when a baseline failure prevents verification of a required outcome.
   Continue independent lanes and commit only after a pass and successful smoke.

5. **Smoke the lane's entry point.** Before commit, build/start the production
   artifact for that lane and drive **one real request through the deployed
   entry point** (one `curl`/`HttpClient` call against `dotnet run`, one Azure
   Functions Core Tools invoke, one minimal-API endpoint hit — whatever applies
   to the deploy target). Fake adapters (DB, email, storage) are fine, but the
   request must travel through the controller/endpoint, not an internal
   method. Assert the spec's side effect actually occurred. If the smoke fails,
   recurse that lane to step 4 with a finding — unit-test green is not enough
   to ship.

6. **Commit lane by lane.** On `PASS` + smoke green, have the builder commit
   *only that task lane's worktree changes* with a message naming the task. One
   commit per task.

7. **Integrate and check the box.** Bring the reviewed lane commit onto the
   working branch in dependency order. Keep the worktree until the commit is
   reachable there. If integration changes reviewed behavior, rerun the affected
   checks. The lead alone marks the task `- [x]` in the private plan after
   verification. This checkbox update is local bookkeeping outside Git.

8. **Wait for the batch to clear, clean up, then move on.** When every task in
   the ready batch is checked, the lead cleans up the completed lane worktrees,
   then picks the next ready batch and repeats.

## Finish

When every box is checked: build the whole solution and run the full test
suite once more, then report a summary (tasks completed, batches run,
commits, anything still red). Architect / final design check is a separate
step — not part of this loop.

## Rules

- Dependency-ordered across batches; every ready-batch task uses the host’s named agents, including single-task batches. Do not fall back to serial solo work
   in the lead thread.
- Builder owns code; reviewer owns the gate; you own batch selection, lane
   isolation, worktree provisioning, commits, checkbox state, and team cleanup.
   Never collapse these roles.
- Every parallel task must own a disjoint file/module set. If the plan does not
   make ownership explicit enough to prove that, stop and send the user back to
   `/planout`.
- Every task lane must run in its own git worktree. If a task cannot be given a
   clean worktree, stop instead of sharing a checkout or improvising another
   isolation mechanism.
- If a gate can't pass after repeated attempts and a lane is stuck, stop and
   report the task + findings rather than committing degraded code.
- Never review or commit from the shared lead worktree. Reviews and commits
   must come from the lane's dedicated worktree.
