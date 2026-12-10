---
name: csharp-best-practices
description: Use when reading, writing, or reviewing .cs files, or when choosing a C# type, signature, serialization contract, async API, or control flow. Includes strongly typed IDs, error modeling, compiler settings, and C# templates.
---

# C# best practices

Apply pstack's `principle-type-system-discipline` first. Use the C# rule that fits the file. Follow the repository's language version, compiler settings, wire contracts, and test framework.

Open the matching section of `references/idioms.md` for a worked example. For entities, use equality by ID, a short single-line `ToString()`, and explicit wire DTOs where the repository adopts those conventions. See `references/serialization-and-identity.md` for mapping and redaction.

## Decision guide

| Symptom / question | Rule | Where |
|---|---|---|
| Reaching for `object`/`dynamic` to dodge the type system | Use generics, or pattern-match a `sealed` type | idioms.md §1 |
| An `enum` member needs to carry extra data | Use a `sealed record` hierarchy instead | idioms.md §2 |
| Object can be in contradictory states (loading + error + data) | Model with a `sealed record` hierarchy (discriminated union) | idioms.md §3, templates/DiscriminatedUnion.cs |
| Two `Guid`/`string`/`int` IDs got swapped at a call site | Wrap in a strongly-typed `readonly record struct` ID | idioms.md §4, templates/StronglyTypedId.cs |
| `switch` expression silently misses a new case | Explicit case tests, or an abstract operation implemented by each subtype | idioms.md §5 |
| Magic literals/flags scattered through config | `static readonly`/`const` + `required`/`init` | idioms.md §6 |
| Throwing for an expected, recoverable failure | Return `Result<T, TError>` | idioms.md §7, templates/Result.cs |
| `catch (Exception e)` then inspect `e.Message` | Typed `catch` clauses + exception filters | idioms.md §8, templates/AppException.cs |
| Shared mutable object mutated far away | `record`, `init`, `IReadOnlyList<T>` / `ImmutableArray<T>` | idioms.md §9 |
| Scattered `null` checks, `NullReferenceException` in prod | Nullable reference types + `ArgumentNullException.ThrowIfNull` | idioms.md §10 |
| `async void`, `.Result`/`.Wait()`, mystery deadlocks | Async/await rules: propagate `Task`, `CancellationToken`, `ConfigureAwait` | idioms.md §11 |
| Hand-written projection drifts from its source type | `with` expressions / LINQ projection, not a hand-copied record | idioms.md §12 |
| Trusting `[FromBody]` / env vars / DB rows without checking | Validate at the boundary (guard clauses / model validation) | idioms.md §13 |
| `record` vs `class` vs `struct`/`record struct` vs `interface` indecision | Decision rule | idioms.md §14 |
| `foreach`/`for` builds up a filtered/sorted/projected list with a temp variable | Prefer a LINQ pipeline (`Where`/`Select`/`OrderBy`/...) | idioms.md §15 |
| `if/else`/`switch` statement assigns into a shared mutable local across branches | `switch` expression / pattern matching, one assignment per local | idioms.md §16 |
| New type, modeling a domain value | Value object template | templates/ValueObject.cs |
| New type with identity/lifecycle | Entity template | templates/Entity.cs |

## Reference files

- `references/idioms.md` — every rule above with motivation, a bad example,
  the idiomatic refactor, C#-specific notes, and when the rule is
  over-engineering.
- `references/serialization-and-identity.md` — the mandatory `ToString()` /
  DTO / equality-by-id convention in depth: contract, edge cases, redaction,
  testing.

## Templates (copy and adapt)

| File | Use case |
|---|---|
| `templates/Directory.Build.props` | Strict baseline compiler settings (nullable, warnings-as-errors, analyzers) |
| `templates/ValueObject.cs` | Immutable validated value (`Money`) — `readonly record struct`, smart factory, `ToString` |
| `templates/Entity.cs` | Domain entity (`Order`) with identity, lifecycle, equality-by-id, `ToString`, DTO + mapping |
| `templates/StronglyTypedId.cs` | Strongly-typed ID wrapping `Guid`, with validation and `ToString` |
| `templates/Result.cs` | `Result<T, TError>` + `Ok`/`Err`/`Map`/`Match`/`Bind` helpers |
| `templates/AppException.cs` | Typed exception hierarchy for unexpected faults, with `Data` context |
| `templates/DiscriminatedUnion.cs` | State modeled as a `sealed record` hierarchy with explicit case handling |
| `templates/EntityTests.cs` | TUnit conventions: `[Test]`, `[Arguments]`, `Assert.That`, async tests |

## Defaults for new projects

When establishing conventions for a new C# project, start with these defaults.

1. `<Nullable>enable</Nullable>` and `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>`
   in `Directory.Build.props`.
2. No `object`/`dynamic` in committed code — generics or `sealed` hierarchies
   instead.
3. No `async void` (event handlers excepted), no `.Result`/`.Wait()` on a
   `Task` — always `await`, propagate `CancellationToken`.
4. Every entity overrides `ToString()` and equality-by-id; every wire shape is
   an explicit DTO, never the entity itself.
5. Public APIs expose narrow, explicit types — no `Dictionary<string, object>`
   or `JsonElement` leaking across a module boundary.
6. External/untrusted data is validated at the boundary, never cast with `(T)`
   or an unchecked `as`.
