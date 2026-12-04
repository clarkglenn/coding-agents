---
name: solid-principles
description: >-
  SOLID object-oriented design principles for C# projects. Use when
  designing or refactoring classes and modules, reviewing code for design
  smells (rigid, fragile, tightly coupled code), deciding how to split
  responsibilities or introduce abstractions, or answering "is this good OO
  design / which SOLID principle applies here" questions. Covers all five
  principles with idiomatic C# before/after examples and guidance on
  when applying them helps and when it is over-engineering.
---

# SOLID Principles in C#

Five principles of object-oriented design (Robert C. Martin) that keep code
flexible, testable, and resistant to rot — adapted to idiomatic C# (.NET),
where interfaces, records, pattern matching, and delegates (`Func<>`/`Action<>`)
are the primary tools for satisfying each principle.

## How to use this skill

1. Match the symptom in the decision guide below to a principle.
2. Open `references/principles.md` for the full before/after C#
   example and the "when this is over-engineering" note for that principle.
3. Apply the smallest change that removes the actual pain. SOLID is a
   response to *demonstrated* change pressure, not a checklist to apply
   preemptively. A 30-line app does not need an interface per class.

## Reference file

- `references/principles.md` — all five principles (SRP, OCP, LSP, ISP, DIP)
  with motivation, a bad example, a refactor, C#-specific notes, and
  when *not* to apply each.

## The five principles

| Letter | Principle | One-line intent |
|---|---|---|
| **S** | Single Responsibility | A class/module should have one reason to change. |
| **O** | Open/Closed | Open for extension, closed for modification. |
| **L** | Liskov Substitution | Subtypes must be usable wherever their base type is expected. |
| **I** | Interface Segregation | Many small client-specific interfaces beat one fat one. |
| **D** | Dependency Inversion | Depend on abstractions, not concretions. |

## Decision guide — symptom → principle

| You notice… | Apply | Letter |
|---|---|---|
| A class changes for unrelated reasons (DB + formatting + business rules) | Single Responsibility | S |
| Adding a new "type" means editing a growing `switch`/`if-else` | Open/Closed | O |
| A subclass throws on, no-ops, or weakens a method it inherited | Liskov Substitution | L |
| Implementers are forced to stub methods they don't use | Interface Segregation | I |
| Business logic `new`s a concrete DB/HTTP/SDK client directly | Dependency Inversion | D |
| Unit tests need a real database, network, or clock | Dependency Inversion | D |
| One change ripples across many unrelated files | Single Responsibility | S |
| Type-checking chains (`is`/pattern matching on concrete types) decide behavior | Open/Closed (often Strategy/polymorphism) | O |

## C#-specific guidance

- **Interfaces are nominal, not structural.** A class must explicitly declare
  `: IFoo` to satisfy it — unlike duck-typed languages, "shape matches" isn't
  enough. This makes small, explicit interfaces the main lever for ISP and
  DIP.
- **A single-method dependency can be a delegate instead of an interface.** A
  collaborator that is "something that can `SaveAsync(user)`" can be a
  `Func<User, Task>` parameter rather than an `IRepository` with one member —
  that's ISP and DIP in one move. Prefer a named interface once it has more
  than one member or needs DI-container registration.
- **`switch` expressions over a `sealed` record hierarchy are a valid OCP
  alternative.** When the set of variants is closed and known, a `switch`
  expression with no `_` discard arm gives a compiler warning (CS8509) if a
  new variant is added and a case is missed — a similar safety net to TS's
  exhaustiveness checks.
- **Constructor injection (often via primary constructors) is the default DIP
  mechanism.** Pass collaborators in; let a composition root (or the built-in
  `IServiceCollection` DI container) wire concretions. Avoid `new`-ing
  dependencies inside business logic.
- **Don't abstract on speculation.** Introduce an interface when you have a
  second implementation or a real testing need — not "just in case."
