---
name: csharp-best-practices
description: >-
  Idiomatic C# (.NET 8/9, C# 12/13) conventions and best practices: nullable
  reference types and `Directory.Build.props` strictness, type-level modeling
  with `record`/`record struct`/sealed hierarchies, strongly-typed IDs,
  exhaustive `switch` expressions, `Result<T, TError>` for expected failures
  with exceptions reserved for faults, async/await and `CancellationToken`
  rules, preferring LINQ pipelines over imperative `foreach`/`for` loops and
  `switch`/expression-bodied members over statement-based branching with
  reassigned locals, and the project rule that every entity overrides
  `ToString()` and serializes via an explicit DTO. Use when writing new C#,
  doing code review,
  setting up a `Directory.Build.props`, modeling a domain type, or answering
  "what is the idiomatic C# way to do this" questions. Ships ready-to-copy
  templates for value objects, entities, strongly-typed IDs, `Result`,
  exceptions, discriminated unions, and TUnit tests.
---

# C# Best Practices & Idioms

How to write C# that the compiler can actually protect: model illegal states
out of existence, prefer `sealed`/`record` hierarchies over `object`/`dynamic`,
make invariants explicit, and keep runtime behavior (string formatting,
equality, serialization, errors) predictable.

## 🎯 Why: Design for Change

The goal of writing software is to be able to **change it safely**. Nullable
reference types, sealed record hierarchies, strongly-typed IDs, and
`Result<T, TError>` turn the compiler into a change-detector: when a shape
moves, every caller lights up. `object`, `dynamic`, and stringly-typed code are
change-hiders — they make the next edit *look* safe while it isn't. Idiomatic
C# exists to keep the next refactor mechanical instead of archaeological.

This skill is about *idioms and conventions*. For OO design pressure use
`solid-principles` and `design-principles`; for named patterns use
`gof-patterns`. This skill does not re-explain those.

## How to use this skill

1. Match the symptom in the decision guide to a rule.
2. Open `references/idioms.md` for that rule's full rationale, a bad example,
   the idiomatic refactor, and when *not* to apply it.
3. Copy the closest file from `templates/` and adapt it. The templates
   already encode the conventions below (`Directory.Build.props` strictness,
   `ToString`, equality-by-id, explicit DTOs) so you start compliant instead
   of retrofitting.
4. Apply the smallest change that removes real pain. Strictness is earned by
   demonstrated bugs, not applied as ceremony — but the *defaults* here
   (nullable reference types, warnings-as-errors, no `async void`) are
   non-negotiable because their failure mode is silent.

## Project rule: every entity overrides `ToString()`; wire shapes are explicit DTOs

This is a hard convention in this codebase, not a suggestion.

- **`ToString()`** — every type with identity or non-trivial state overrides
  `ToString()` to return a short, single-line, human-readable identifier for
  logs, exception messages, and string interpolation (`$"order {order}"`).
  A `record`'s auto-generated `ToString()` dumps *every* property — fine for a
  two-field value object, but for an entity with many fields, collections, or
  sensitive data it leaks internals into every log line. Override it.
- **DTOs** — never pass a domain entity or aggregate straight to
  `JsonSerializer.Serialize`. Define an explicit `XxxDto`/`XxxResponse` record
  that *is* the wire contract, and map to it deliberately. This is the C#
  analog of a mandatory `toJSON()`.
- **Equality** — value objects get structural equality for free from `record`
  / `record struct`: two `Money` instances with the same amount and currency
  are equal. Entities are different: two snapshots of the *same* order, one
  before and one after shipping, must still compare equal. Override
  `Equals`/`GetHashCode` (or implement `IEquatable<T>`) to compare by Id —
  do not let a plain `record`'s per-property equality leak into entity code.

Why it is mandatory: without an explicit `ToString()`, a class interpolated
into a log line is `MyNamespace.Order`, which destroys log readability.
Without an explicit DTO, serialization is accidental — it reflects whatever
fields happen to be public today and breaks (or leaks) the moment a private
field changes. Without equality-by-id, an entity silently inherits
per-property equality from `record` and "the same order after an update" stops
being equal to itself. See `references/serialization-and-identity.md` for the
full rationale and copy-ready pattern. Every template in `templates/`
demonstrates it.

## Decision guide

| Symptom / question | Rule | Where |
|---|---|---|
| Reaching for `object`/`dynamic` to dodge the type system | Use generics, or pattern-match a `sealed` type | idioms.md §1 |
| An `enum` member needs to carry extra data | Use a `sealed record` hierarchy instead | idioms.md §2 |
| Object can be in contradictory states (loading + error + data) | Model with a `sealed record` hierarchy (discriminated union) | idioms.md §3, templates/DiscriminatedUnion.cs |
| Two `Guid`/`string`/`int` IDs got swapped at a call site | Wrap in a strongly-typed `readonly record struct` ID | idioms.md §4, templates/StronglyTypedId.cs |
| `switch` expression silently misses a new case | Exhaustive `switch` over a `sealed` hierarchy, no `_` arm, CS8509 as error | idioms.md §5 |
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
| `templates/DiscriminatedUnion.cs` | State modeled as a `sealed record` hierarchy with exhaustive `switch` |
| `templates/EntityTests.cs` | TUnit conventions: `[Test]`, `[Arguments]`, `Assert.That`, async tests |

## Non-negotiable defaults

These are silent-failure rules; apply them everywhere from day one:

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
