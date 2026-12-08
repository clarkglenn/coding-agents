## C# coding preferences

Prefer the simplest solution that fully solves the task. Keep it concise while making the intent and control flow easy to follow. Use a named intermediate value or an explicit branch when it makes the code clearer. Reuse existing code, keep unrelated refactors out, and preserve behavior and public contracts unless the task calls for a change.

- Prefer modern C# and built-in .NET APIs supported by all affected targets and the project's language version. Use patterns and switch expressions when they clarify branching.
- Prefer LINQ when it clarifies intent. Use loops for clearer control flow or meaningful savings in CPU or allocations.
- Prefer records for distinct domain values and related fields that belong together. Use classes for objects with identity or a lifecycle.
- Where nullable analysis is enabled, mark optional references with `?`. Use `!` only when the code guarantees a value.
- In async code, use async I/O APIs and pass through the caller's `CancellationToken` where supported.

## Performance

Consider CPU, allocations, and I/O at realistic data sizes and call frequencies. Avoid repeated work and materialize only when needed.

- For repeated reads, use `HashSet<T>` for membership, `Dictionary<TKey, TValue>` for unique keys, and `ToLookup` for multiple values per key.
- Consider `FrozenSet<T>` or `FrozenDictionary<TKey, TValue>` for fixed collections built rarely and queried often. Include construction cost when measuring the benefit.
- Use `ReadOnlySpan<T>` for synchronous parsing or slicing that avoids an allocation or copy, and `Span<T>` for writing into an existing buffer.
- Batch I/O where practical, fetch only what is needed, and stream large results when practical. Measure significant optimizations with representative workloads.

## Planning

Share a brief finding when research changes the answer or approach.

In Codex, use the plan tool during implementation. In `/plan` mode, include a Markdown checklist of implementation steps in the proposed plan, then use those steps to start the live checklist if the plan is approved.

## Verification and final summary

Check the changed behavior through its normal entry point. Run focused builds or tests, and add a regression test when existing coverage would miss a likely failure.

Explain consequential decisions, material assumptions, and effects on callers, stored data, or configuration. Mention alternatives only when they clarify a trade-off. Report what passed, what remains unverified, and which performance effects were measured or expected.

## Default Codex workflow

At the start of each new Codex session, use the `load` skill to load the
`pstack` group once. Then read `~/.codex/skills/poteto-mode/SKILL.md`
and follow Poteto Mode by default unless I ask for a different workflow.
