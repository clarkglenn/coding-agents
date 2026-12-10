---
name: gof-patterns
description: Use when choosing between named design patterns, implementing one in C#, or reviewing whether an existing pattern earns its indirection. Covers all 23 GoF patterns with simpler C# alternatives.
---

# Gang of Four Patterns in C#

Identify what varies independently and the caller that needs that flexibility. Apply pstack's `principle-laziness-protocol` when considering another layer. For interchangeable behavior, try a delegate first. Use the decision guide to select a pattern, then open its reference for the C# example and trade-offs.

## Reference files

- `references/creational.md` — object creation: Factory Method, Abstract
  Factory, Builder, Prototype, Singleton.
- `references/structural.md` — object composition: Adapter, Bridge, Composite,
  Decorator, Facade, Flyweight, Proxy.
- `references/behavioral.md` — object interaction & responsibility: Chain of
  Responsibility, Command, Interpreter, Iterator, Mediator, Memento, Observer,
  State, Strategy, Template Method, Visitor.

## Decision guide — symptom → pattern

| You are trying to… | Consider | Category |
|---|---|---|
| Create objects without naming the concrete class | Factory Method, Abstract Factory | Creational |
| Build a complex object step by step | Builder | Creational |
| Copy an existing object | Prototype | Creational |
| Guarantee exactly one instance | Singleton (often a DI singleton lifetime instead) | Creational |
| Make an incompatible interface usable | Adapter | Structural |
| Vary abstraction and implementation independently | Bridge | Structural |
| Treat individual objects and groups uniformly | Composite | Structural |
| Add behavior to objects without subclassing | Decorator | Structural |
| Hide a complex subsystem behind one interface | Facade | Structural |
| Share many fine-grained objects cheaply | Flyweight | Structural |
| Control access to an object (lazy, remote, guarded) | Proxy | Structural |
| Pass a request along a series of handlers | Chain of Responsibility | Behavioral |
| Encapsulate a request as an object (undo, queue) | Command | Behavioral |
| Evaluate sentences in a small language | Interpreter | Behavioral |
| Traverse a collection without exposing its structure | Iterator | Behavioral |
| Reduce many-to-many object coupling | Mediator | Behavioral |
| Capture and restore object state | Memento | Behavioral |
| Notify dependents of state changes | Observer | Behavioral |
| Change behavior when internal state changes | State | Behavioral |
| Swap one of several algorithms at runtime | Strategy | Behavioral |
| Fix an algorithm skeleton, vary steps | Template Method | Behavioral |
| Add operations to a class hierarchy without editing it | Visitor | Behavioral |

## C#-specific guidance

- **Singleton**: outside DI, a `static` class or a `Lazy<T>`-backed instance
  gives thread-safe lazy init for free. Inside an app with a DI container
  (ASP.NET Core, generic host), register the dependency with a singleton
  lifetime instead of hand-rolling the pattern.
- **Strategy / Command / State**: a `Func<>`/`Action<>` or a `switch`
  expression over a closed `enum`/record hierarchy is often lighter than a
  class hierarchy. Use classes when a strategy carries its own state or
  dependencies.
- **Prototype**: a `record`'s `with` expression covers shallow copies for
  free. Implement `Clone()`/a custom prototype interface only for mutable
  classes or where a true deep copy is required.
- **Observer**: the `event` keyword + `EventHandler<T>` covers simple
  in-process notification. Reach for `IObservable<T>`/Rx.NET when you need
  composition, filtering, or backpressure.
- **Decorator**: the BCL's `Stream` family (`GZipStream`, `BufferedStream`,
  `CryptoStream` each wrapping another `Stream`) is the canonical real-world
  example — model new wrap-and-forward layers the same way.
- **Iterator**: `IEnumerable<T>` + `yield return` *is* the built-in
  implementation of this pattern — hand-roll `IEnumerator` only when `yield`
  doesn't give you enough control.
- Favor `record`/`record struct` for immutable snapshot types (Memento,
  Flyweight context, Prototype results) and pattern matching (`switch`
  expressions, `is` type patterns) for closed-hierarchy dispatch (Visitor
  alternative, State transitions).
- Snippets below assume a modern SDK-style project (`<ImplicitUsings>enable</ImplicitUsings>`,
  .NET 6+), so `System`, `System.Linq`, and `System.Collections.Generic` are
  available without explicit `using` directives.
