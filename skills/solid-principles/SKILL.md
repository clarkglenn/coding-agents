---
name: solid-principles
description: Use when a C# class changes for unrelated reasons, independent providers need an extension point, a subtype breaks a caller, or an interface forces unused dependencies. Includes before-and-after examples for each SOLID principle.
---

# SOLID Principles in C#

Identify the caller whose contract breaks or the change that requires edits in unrelated classes. When considering a new interface, apply pstack's `principle-laziness-protocol` first. For a growing switch, ask who owns the variants. Keep explicit cases for a closed set. Consider an extension point when independent providers need to add behavior. Use `references/principles.md` for the matching example.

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
| Adding an independent provider requires editing the dispatcher | Open/Closed | O |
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
- Use a type switch for central dispatch over known record variants. C# 12/13
  needs a fallback for other subtypes. Test the known cases, or use an abstract
  operation when the compiler must require each subtype to implement it.
- **Constructor injection (often via primary constructors) is the default DIP
  mechanism.** Pass collaborators in; let a composition root (or the built-in
  `IServiceCollection` DI container) wire concretions. Avoid `new`-ing
  dependencies inside business logic.
- **Don't abstract on speculation.** Introduce an interface when you have a
  second implementation or a real testing need — not "just in case."
