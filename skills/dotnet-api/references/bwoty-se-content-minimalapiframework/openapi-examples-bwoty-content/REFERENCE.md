---
name: openapi-examples-bwoty-content
description: "Generate OpenAPI example values for C# types, parameters, and responses. Use when: create example, add example, generate example, OpenAPI example, example for class, example for record, example for parameter, example for response, IExamplesFor, IExampleValueFor, ExampleAttribute."
argument-hint: "e.g. 'Create 3 examples for the Hotel record' or 'Add an inline example for this parameter'"
---

# OpenAPI Examples Generator

Generate OpenAPI examples for types, parameters, and responses using the project's example framework in `Bwoty.Content.Framework.MinimalApi.OpenApi`.

## When to Use

- User asks to create/add/generate example(s) for a class, record, struct, or type
- User asks to add example(s) for a route parameter or response
- User asks to add inline `[Example(...)]` attributes on parameters or methods

## Key Interfaces & Types

| Interface / Type | Purpose |
|---|---|
| `IExampleValueFor<T>` | Single example for type `T`. Use when exactly **1** example is needed and no metadata (Name/Summary/Description) is required. |
| `IExamplesFor<T>` | Multiple examples for type `T`, each with optional metadata. Use when **>1** examples, or metadata is needed. |
| `IExampleProvider` | Low-level provider returning `OpenApiExampleWithName`. Rarely needed directly. |
| `TypedExample<T>` | `record TypedExample<T>(T Value, string? Name = null, string? Summary = null, string? Description = null)` — wraps a value with optional metadata. |
| `[Example(value)]` | Attribute for inline primitive/string examples on parameters or methods (responses). |
| `[Example<T, TProvider>]` | Attribute referencing a provider class for complex parameter/response examples. |
| `[Example<T>]` | Shorthand for `[Example<T, T>]` when the type itself implements `IExamplesFor<T>`. |
| `[DefaultExample]` | Marks a class so `AutoAddDefaultExamples()` picks it up automatically. |
| `[ExampleExternal(url)]` | Points to an external resource URL for the example value. |

## Namespace

All types live in:
```csharp
using Bwoty.Content.Framework.MinimalApi.OpenApi;
```

## Decision Procedure

Follow this flowchart for every request:

### Step 1 — Determine the target

| Target | Action |
|---|---|
| A **built-in type** (`int`, `string`, `bool`, etc.) on a **parameter** | Use `[Example(value)]` attribute(s) directly on the parameter |
| A **built-in type** on a **response** (method return) | Use `[Example(value)]` attribute(s) on the route handler method |
| A **complex type** (class/record/struct) | Go to **Step 2** |

### Step 2 — How many examples?

| Count | Interface to use |
|---|---|
| Exactly **1**, no metadata needed | `IExampleValueFor<T>` |
| **More than 1**, or metadata (Name/Summary/Description) desired | `IExamplesFor<T>` |

> **Upgrade rule**: If the type already implements `IExampleValueFor<T>` and the user wants to add more examples or metadata, **replace** the `IExampleValueFor<T>` implementation with `IExamplesFor<T>`.

### Step 3 — Where to place the implementation?

**Ask the user** (unless they already indicated a preference):

> "Should the example(s) be added **inline** (the type itself implements the interface) or in a **separate class** (e.g. `{TypeName}Examples`)?"

| Placement | Pattern |
|---|---|
| **Inline** | The target type implements the interface directly, e.g. `public record Todo(...) : IExamplesFor<Todo>` |
| **Separate class** | A new class below (or near) the type, e.g. `public class TodoExamples : IExamplesFor<Todo>` |

### Step 4 — Mark as default

By default, always add `[DefaultExample]` to the example-providing class so it is automatically discovered by `AutoAddDefaultExamples()`. Only omit it if the user explicitly says the examples should not be registered as defaults.

## Code Templates

### Template: `IExampleValueFor<T>` — inline (1 example, no metadata)

```csharp
[DefaultExample]
public record Todo(int Id, string Text) : IExampleValueFor<Todo>
{
    public static Todo GenerateExample() => new(42, "Buy milk");
}
```

### Template: `IExampleValueFor<T>` — separate class (1 example, no metadata)

```csharp
[DefaultExample]
public class TodoExample : IExampleValueFor<Todo>
{
    public static Todo GenerateExample() => new(42, "Buy milk");
}
```

### Template: `IExamplesFor<T>` — inline (multiple examples with metadata)

```csharp
[DefaultExample]
public record Todo(int Id, string Text) : IExamplesFor<Todo>
{
    public static IReadOnlyCollection<TypedExample<Todo>> GenerateExamples() =>
    [
        new(new(42, "Find out meaning of life"), Summary: "Meaning of life"),
        new(new(99, "Buy tomatoes"), Summary: "Grocery task", Description: "A simple grocery todo item", Name: "tomatoExample"),
    ];
}
```

### Template: `IExamplesFor<T>` — separate class (multiple examples with metadata)

```csharp
[DefaultExample]
public class TodoExamples : IExamplesFor<Todo>
{
    public static IReadOnlyCollection<TypedExample<Todo>> GenerateExamples() =>
    [
        new(new(42, "Find out meaning of life"), Summary: "Meaning of life"),
        new(new(99, "Buy tomatoes"), Summary: "Grocery task"),
    ];
}
```

### Template: `[Example]` attribute on parameter (primitive/string)

```csharp
api.MapGet("todo", async (
    [Example(42, Summary = "Existing todo", Name = "existingTodo")]
    [Example(-1, Summary = "Non-existing todo")]
    int todoId) => TypedResults.Ok(GetTodo(todoId)));
```

### Template: `[Example]` attribute on response (primitive/string)

```csharp
router.MapGet("FindTodo",
    [Example(43)]
    async Task<Results<Ok<int>, NotFound>> (string text) =>
        await FindTodo(text) is Todo todo ? TypedResults.Ok(todo.Id) : TypedResults.NotFound());
```

### Template: `[Example<T, TProvider>]` attribute on parameter (complex type)

```csharp
api.MapPost("todo", async (
    [Example<Todo, TodoExamples>]
    Todo todo) => TypedResults.Ok(CreateTodo(todo)));
```

## Important Rules

1. **`TypedResults` is required** — always use `TypedResults.Ok(...)`, `TypedResults.NotFound()`, etc. instead of `Results.Ok(...)` so OpenApi knows the return type. If the current code uses `Results.*`, change it to `TypedResults.*` and add proper return type annotation (e.g. `Task<Results<Ok<Todo>, NotFound>>`).

2. **Example values must be realistic** — generate plausible, varied data that makes sense for the domain. Avoid placeholder text like "string", "example", or sequential numbers with no meaning.

3. **Each `TypedExample` can have metadata** — `Name` (identifier in the OpenAPI `examples` object), `Summary` (short label), `Description` (longer explanation). Include at least `Summary` for each example when generating multiple.

4. **Naming the separate class** — use `{TypeName}Examples` (plural) for `IExamplesFor<T>`, and `{TypeName}Example` (singular) for `IExampleValueFor<T>`.

5. **Existing interface upgrade** — if the type already has `IExampleValueFor<T>` and the user wants multiple examples, replace `IExampleValueFor<T>` with `IExamplesFor<T>`, remove `GenerateExample()`, and add `GenerateExamples()`.

6. **Place separate example classes in the same file**, directly below the type they provide examples for.

7. **`[Example<T>]` shorthand** — when a type implements `IExamplesFor<T>` inline, you can reference it on a parameter with just `[Example<T>]` instead of `[Example<T, T>]`.

8. **Combining defaults with specific examples** — to include both default and specific examples on a parameter, stack multiple `[Example<T, TProvider>]` attributes:
   ```csharp
   router.MapPost("AddTodo", (
       [Example<Todo, DefaultTodoExamples>]
       [Example<Todo, SpecificTodoExamples>]
       Todo todo) => TypedResults.Ok(todo));
   ```

9. **Always include the namespace** `using Bwoty.Content.Framework.MinimalApi.OpenApi;` if not already present.

10. **Always include `Summary`** for each `TypedExample` when generating multiple examples — it makes the OpenAPI docs readable.

## Example Priorities (for user reference)

1. `[Example]` / `[Example<T, TProvider>]` on parameter or method — highest priority
2. Type implementing `IExamplesFor<T>` or `IExampleValueFor<T>` directly
3. Default examples registered via `AutoAddDefaultExamples()` or `options.AddDefaultExample<>()`
