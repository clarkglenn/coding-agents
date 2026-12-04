# C# Idioms — full reference

Each section: **intent**, a **bad** example, the **idiomatic** version,
**notes**, and **when it is over-engineering**.

---

## §1 Prefer generics or sealed hierarchies over `object`/`dynamic`

**Intent:** `object` and `dynamic` disable the type system everywhere they
touch. `object` forces casts at every use site; `dynamic` defers all checking
to runtime and throws `RuntimeBinderException` on a typo'd member.

```csharp
// ❌ bad — `object` and `dynamic` infect every downstream use
object Parse(string json) => JsonSerializer.Deserialize<object>(json)!;
var total = ((dynamic)Parse(input)).Order.Total * 1.1m; // no compile-time check, blows up at runtime
```

```csharp
// ✅ idiomatic — deserialize to a concrete, validated type at the boundary
public sealed record OrderPayload(decimal Total, string Currency);

OrderPayload Parse(string json) =>
    JsonSerializer.Deserialize<OrderPayload>(json)
    ?? throw new ValidationException("empty payload");

var total = Parse(input).Total * 1.1m; // safe, typed
```

**Notes:** for genuinely generic pass-through code, use generics (`<T>`), not
`object`. `object` is unavoidable at a handful of BCL boundary APIs
(`ConditionalWeakTable<TKey, TValue>`, some reflection) — don't fight those,
but don't let `object` cross *your* module boundaries.

**Over-engineering:** none for app/domain code. `dynamic` is occasionally
justified for COM interop or a scripting host with a truly dynamic shape —
even then, wrap it behind a typed adapter immediately.

---

## §2 `enum` for closed sets of labels; `sealed record` when a variant carries data

**Intent:** C#'s `enum` is a real, efficient value type — unlike some
languages, it's fine to keep using it for closed sets of *labels*
(`OrderStatus.Shipped`, `LogLevel.Warning`). But the moment one case needs to
carry its own data (a `Cancelled` status with a `Reason`, a `Shipped` status
with a `TrackingNumber`), an `enum` plus nullable side-channel fields
reintroduces "every combination of fields is technically valid".

```csharp
// ❌ bad — CancellationReason/TrackingNumber are only meaningful for one status each
enum OrderStatus { Draft, Placed, Shipped, Cancelled }

class Order
{
    public OrderStatus Status { get; set; }
    public string? CancellationReason { get; set; }
    public string? TrackingNumber { get; set; }
}
```

```csharp
// ✅ idiomatic — each case carries exactly the data it needs
public abstract record OrderState
{
    public sealed record Draft : OrderState;
    public sealed record Placed : OrderState;
    public sealed record Shipped(string TrackingNumber) : OrderState;
    public sealed record Cancelled(string Reason) : OrderState;
}
```

**Notes:** plain `enum` is still correct for `LogLevel`, `HttpMethod`,
`DayOfWeek`-style closed label sets with no attached data — it has better
tooling (compact serialization, `[Flags]`, switch over integral values). Reach
for the record hierarchy only when a variant needs its own fields. See §3 for
the full discriminated-union treatment.

**Over-engineering:** converting every two-value `enum` to a record hierarchy
"for consistency". If no variant will ever carry data, `enum` is simpler.

---

## §3 Sealed record hierarchies to make illegal states unrepresentable

**Intent:** Optional fields that are "only set sometimes" let contradictory
states compile. A `sealed` hierarchy of `record` types ties each shape to its
own case, so the compiler — and a `switch` — only ever sees the fields that
are valid for that case. This is C#'s discriminated union.

```csharp
// ❌ bad — IsLoading: true, Data: set, Error: set are all "valid" by the type system
public sealed class FetchState<T>
{
    public bool IsLoading { get; set; }
    public T? Data { get; set; }
    public Exception? Error { get; set; }
}
```

```csharp
// ✅ idiomatic
public abstract record FetchState<T>
{
    public sealed record Idle : FetchState<T>;
    public sealed record Loading : FetchState<T>;
    public sealed record Success(T Data) : FetchState<T>;
    public sealed record Failed(Exception Error) : FetchState<T>;
}

string Describe<T>(FetchState<T> state) => state switch
{
    FetchState<T>.Idle => "—",
    FetchState<T>.Loading => "loading…",
    FetchState<T>.Success s => $"loaded {s.Data}",   // .Data exists only here
    FetchState<T>.Failed f => $"failed: {f.Error.Message}", // .Error exists only here
};
```

See `templates/DiscriminatedUnion.cs`. Pair with §5 for exhaustiveness.

**Over-engineering:** a record with independent optional fields that
genuinely *are* independent (e.g. an `Address` with optional `Line2`) — that
is not a state machine; leave it.

---

## §4 Strongly-typed (nominal) IDs for un-swappable primitives

**Intent:** `Guid`/`string`/`int` IDs are structurally identical regardless of
what they identify, so a method taking two of them compiles even when the
arguments are swapped. A thin `readonly record struct` wrapper makes the
compiler reject the swap, at zero runtime cost.

```csharp
// ❌ bad
public Task<Order> GetOrderAsync(Guid orderId, Guid userId) { /* ... */ }

await GetOrderAsync(userId, orderId); // compiles — both are `Guid`
```

```csharp
// ✅ idiomatic
public readonly record struct OrderId(Guid Value)
{
    public static OrderId New() => new(Guid.CreateVersion7());
    public override string ToString() => $"order_{Value}";
}

public readonly record struct UserId(Guid Value)
{
    public static UserId New() => new(Guid.CreateVersion7());
    public override string ToString() => $"user_{Value}";
}

public Task<Order> GetOrderAsync(OrderId orderId, UserId userId) { /* ... */ }

await GetOrderAsync(userId, orderId); // ❌ compile error: UserId is not OrderId
```

Full pattern, including string-backed IDs with validation, in
`templates/StronglyTypedId.cs`.

**Notes:** `record struct` gives you `Equals`, `GetHashCode`, and
deconstruction for free, and being a `struct` avoids a heap allocation per ID.
Add an EF Core value converter (or `System.Text.Json` `JsonConverter`) once,
at the infrastructure edge, so the wrapper doesn't force changes through every
query/DTO.

**Over-engineering:** wrapping every `int`/`string` in the codebase. Reserve
it for entity IDs and other primitives whose accidental mix-up is a real,
costly bug class.

---

## §5 Exhaustiveness checking with sealed hierarchies + warnings-as-errors

**Intent:** Make the compiler fail when a new case is added to a closed
hierarchy but a `switch` wasn't updated to handle it.

```csharp
public abstract record Shape
{
    public sealed record Circle(double Radius) : Shape;
    public sealed record Square(double Side) : Shape;
}

double Area(Shape shape) => shape switch
{
    Shape.Circle c => Math.PI * c.Radius * c.Radius,
    Shape.Square s => s.Side * s.Side,
    // no `_` arm: adding `Shape.Triangle` makes this CS8509 ("the switch
    // expression does not handle all possible values"), which is an ERROR
    // because TreatWarningsAsErrors is set — see Directory.Build.props
};
```

**Notes:** this only works when (a) `Shape` and every member are `sealed` and
the hierarchy lives in one place, (b) there is no `_`/default arm, and (c)
warnings are errors (`templates/Directory.Build.props`). For hierarchies that
*can* grow from other assemblies/teams, don't rely on this — use polymorphism
(a virtual method on the base) instead, per `gof-patterns`'/`solid-principles`'
OCP guidance.

**Over-engineering:** never, for a genuinely closed hierarchy — this is cheap
insurance. Do **not** add a `_ => throw new UnreachableException()` "just in
case" arm; that arm is exactly what defeats CS8509's protection.

---

## §6 `const` / `static readonly` / `required` / `init` for config and literals

**Intent:** TS leans on `as const`/`satisfies` to keep literal types precise
while validating shape. C# has no single equivalent, but `const`
(compile-time literal), `static readonly` (runtime-computed constant), and
`required`/`init` (validated-once construction) cover the same ground:
nothing here is silently mutable or silently defaulted.

```csharp
// ❌ bad — mutable after construction, Delay silently defaults to TimeSpan.Zero
public class RetryOptions
{
    public int MaxAttempts { get; set; } = 3;
    public TimeSpan Delay { get; set; }
}
```

```csharp
// ✅ idiomatic
public sealed record RetryOptions
{
    public const int DefaultMaxAttempts = 3; // true compile-time constant

    public int MaxAttempts { get; init; } = DefaultMaxAttempts;
    public required TimeSpan Delay { get; init; } // compiler enforces it's set
}

var options = new RetryOptions { Delay = TimeSpan.FromSeconds(1) }; // MaxAttempts defaults; Delay is required
```

**Notes:** `const` only works for compile-time constants of primitive/`string`
types. `static readonly` covers runtime-computed constants
(`TimeSpan.FromSeconds(30)`, a frozen lookup via
`FrozenSet<T>`/`FrozenDictionary<TK,TV>`, or a collection-expression literal
like `static readonly ImmutableArray<string> Currencies = ["USD", "EUR"];`).
`required` is the nearest thing C# has to TS's "no implicit `undefined`" on a
property.

**Over-engineering:** marking every property `required` reflexively. Reserve
it for invariants whose absence is a real bug, not for fields with a sensible
default.

---

## §7 Return `Result<T, TError>` for expected failures

**Intent:** Exceptions are for *unexpected* faults — bugs, infrastructure
failures, broken invariants. "Validation failed", "not found", "insufficient
funds" are expected control flow: model them in the return type so the
signature documents every outcome and the caller is nudged to handle it.

```csharp
public enum WithdrawError { InsufficientFunds, AccountFrozen }

public Result<Account, WithdrawError> Withdraw(Account account, Money amount) =>
    account switch
    {
        { IsFrozen: true } => Result<Account, WithdrawError>.Err(WithdrawError.AccountFrozen),
        _ when amount > account.Balance => Result<Account, WithdrawError>.Err(WithdrawError.InsufficientFunds),
        _ => Result<Account, WithdrawError>.Ok(account.Debit(amount)),
    };

var result = Withdraw(account, amount);
if (!result.IsOk) return Problem(MapToStatusCode(result.Error)); // compiler-visible branch
Persist(result.Value);
```

Full type + `Ok`/`Err`/`Map`/`MapError`/`Bind`/`Match` helpers in
`templates/Result.cs`.

**Notes:** `Result<T, TError>` composes with `switch` expressions and LINQ
(`Select` over the success case via `Map`). C# has no `?`-operator early
return for it like Rust — use `Match`, or an early
`if (!result.IsOk) return ...`, rather than threading a `Result` through ten
layers that all just propagate it.

**Over-engineering:** truly unrecoverable invariants ("this should never
happen", a broken constructor argument) — `throw` an `AppException` there;
don't wrap every function in `Result` for consistency. A constructor that
validates its own arguments should `throw`, not return a `Result` — see §14
and `templates/ValueObject.cs`.

---

## §8 Typed `catch` clauses + exception filters; don't catch `Exception` and inspect `.Message`

**Intent:** C#'s `catch` is typed natively — use that. `catch (Exception e)`
followed by branching on `e.Message` or `e.GetType().Name` is the C#
equivalent of TS's `catch (e: any)` plus string-sniffing.

```csharp
try
{
    await repository.SaveAsync(order, cancellationToken);
}
catch (DbUpdateConcurrencyException ex)
{
    throw new ConflictException("order was modified concurrently", ex);
}
catch (DbException ex) when (ex.IsTransient())
{
    logger.LogWarning(ex, "transient DB error saving {Order}", order);
    throw; // rethrow what we can't handle here, preserving the stack trace
}
```

See `templates/AppException.cs` for a typed exception hierarchy with
structured `Data` context.

**Notes:** exception *filters* (`when (...)`) narrow by type *and* predicate
without a nested `if`/rethrow. Order `catch` blocks most-specific first.
Never `catch (Exception)` purely to log and rethrow unchanged — a `finally`
(or a `using` for disposal) does that without altering the stack trace or
risking `throw ex;` (which *does* reset it — always use bare `throw;`).

**Over-engineering:** none. Swallowing exceptions (`catch { }`) or catching
`Exception` "to be safe" is the anti-pattern.

---

## §9 Immutability by default: `record`, `init`, `IReadOnlyList<T>`/`ImmutableArray<T>`

**Intent:** Shared mutable objects cause action-at-a-distance bugs. Make the
type say "you may not mutate this".

```csharp
public sealed record LineItem(string Sku, int Quantity, Money UnitPrice);

public Money Totalize(IReadOnlyList<LineItem> items) // caller can't Add/Remove
    => items.Aggregate(Money.Zero, (acc, i) => acc + i.UnitPrice * i.Quantity);

public sealed record Customer
{
    public required CustomerId Id { get; init; }   // identity, never reassigned
    public required Email Email { get; init; }
}

// frozen at the source via a collection expression:
public static readonly ImmutableArray<string> SupportedCurrencies = ["USD", "EUR", "GBP"];
```

**Notes:** `record`/`record struct` give you `init`-only properties and
value-based `Equals`/`GetHashCode`/`with`/deconstruction for free.
`IReadOnlyList<T>`/`IReadOnlyDictionary<TK,TV>` at a boundary doesn't
*guarantee* the underlying collection isn't mutated through another
reference — for a real guarantee use `ImmutableArray<T>`/
`FrozenDictionary<TK,TV>`. Prefer returning new instances
(`order with { Status = newStatus }`) over in-place mutation in domain code.

**Over-engineering:** making every method-local variable an
`ImmutableArray<T>` — a `List<T>` that never escapes its method is fine.
Apply immutability at module/domain boundaries and on anything shared across
threads.

---

## §10 Nullable reference types; `ArgumentNullException.ThrowIfNull`; `??`/`?.`

**Intent:** With `<Nullable>enable</Nullable>`, every reference type is
non-nullable by default — `string` means "always has a value", `string?`
means "may be absent". "Missing" becomes part of the type, the same job TS's
`strictNullChecks` does.

```csharp
public sealed class UserService(IUserRepository repository)
{
    public async Task<User?> FindAsync(UserId id, CancellationToken ct)
        => await repository.FindAsync(id, ct); // absence is `User?`, explicit in the signature

    public async Task<User> GetAsync(UserId id, CancellationToken ct)
        => await FindAsync(id, ct)
           ?? throw new NotFoundException(nameof(User), id.ToString());
}

var displayName = user.Profile?.DisplayName ?? "Anonymous";
ArgumentNullException.ThrowIfNull(repository); // fail fast on a null ctor arg
```

**Notes:** avoid the null-forgiving operator `!` outside of cases you can
*prove* (e.g. immediately after a pattern that guarantees non-null, like a
non-null check the analyzer can't see through). A `!` that turns out to be
wrong is a silent `NullReferenceException` at runtime — exactly the bug
nullable reference types exist to prevent.
`ArgumentNullException.ThrowIfNull(...)` is the idiomatic one-line guard
clause for constructor/method parameters and is recognized by the nullable
analysis as narrowing.

**Over-engineering:** none; this is a baseline convention. Don't disable
nullable warnings file-by-file (`#nullable disable`) to "get it compiling" —
fix the boundary instead.

---

## §11 Async/await rules: no `async void`, propagate `CancellationToken`, no `.Result`/`.Wait()`

**Intent:** Async code that ignores cancellation, blocks synchronously on a
`Task`, or returns `void` from an `async` method either deadlocks, leaks
resources, or silently swallows exceptions.

```csharp
// ❌ bad
public async void SaveAsync(Order order) // exceptions vanish; caller can't await or observe completion
{
    await repository.SaveAsync(order);
}

var result = SomeAsyncCall().Result; // ❌ can deadlock when a sync context is present
```

```csharp
// ✅ idiomatic
public async Task SaveAsync(Order order, CancellationToken cancellationToken)
{
    await repository.SaveAsync(order, cancellationToken);
}

// concurrent, not sequential:
var orderTask = GetOrderAsync(orderId, ct);
var customerTask = GetCustomerAsync(customerId, ct);
await Task.WhenAll(orderTask, customerTask);
var (order, customer) = (orderTask.Result, customerTask.Result); // safe: both already completed
```

**Notes:** accept and pass through a `CancellationToken` on every async
method that does I/O — don't swallow the caller's cancellation by substituting
`CancellationToken.None`. `async void` is acceptable only for event handlers,
where the signature is fixed by the framework. `ConfigureAwait(false)` matters
in library code with no synchronization context to resume on; it's a no-op in
most modern ASP.NET Core request handling but is still a useful signal in
shared libraries that may be called from UI code.

**Over-engineering:** sprinkling `ConfigureAwait(false)` through application
(non-library) code where there's no sync context to avoid — harmless but
noise. The non-negotiable parts are "no `async void`" and "never block on a
`Task` with `.Result`/`.Wait()`/`.GetAwaiter().GetResult()`".

---

## §12 Derive projections; don't hand-copy

**Intent:** Hand-copied `{ Id = x.Id, Name = x.Name }` shapes drift from their
source the moment a field is added or renamed. Derive them with `with`
expressions, LINQ projections, or an explicit projection type.

```csharp
public sealed record User(UserId Id, Email Email, string PasswordHash);

// explicit subset — this *is* the DTO, not a structural `Omit<User, "PasswordHash">`
public sealed record PublicUser(UserId Id, Email Email);

public static PublicUser ToPublic(this User user) => new(user.Id, user.Email);

// projection over a sequence:
IEnumerable<PublicUser> publicUsers = users.Select(u => u.ToPublic());

// `with` for a shallow copy with one field changed:
User renamed = user with { Email = newEmail };
```

**Notes:** C# has no `Pick`/`Omit` type operators — an explicit projection
record (`PublicUser`) *is* the idiomatic equivalent, and it doubles as the DTO
from the "Project rule" in `SKILL.md`. For read models, EF Core `Select`
projections avoid loading whole entities just to shed fields.

**Over-engineering:** a projection record with the exact same shape as its
source and no other purpose. If nothing is omitted, renamed, or redacted, you
may just need the source type, or a short-lived anonymous type for a private,
method-local projection.

---

## §13 Validate at the boundary; never cast external data

**Intent:** `[FromBody]` payloads, query strings, environment variables, and
database rows are untrusted *values* even when their declared type already
says `CreateOrderRequest`. An unchecked deserialization or a blind cast is a
claim the runtime is willing to be wrong about until it throws somewhere far
from the actual problem.

```csharp
public sealed record CreateOrderRequest
{
    [Required, MinLength(1)]
    public required string CustomerEmail { get; init; }

    [Range(1, int.MaxValue)]
    public required int Quantity { get; init; }
}

// Minimal API / controller: model validation runs before the handler executes.
app.MapPost("/orders", (CreateOrderRequest request) => /* request is already validated */ Results.Created());

// Hand-written guard for boundaries without model binding (e.g. message-queue consumers):
public static void Validate(this CreateOrderRequest request)
{
    if (!request.CustomerEmail.Contains('@'))
        throw new ValidationException("CustomerEmail must be a valid email");
}
```

**Notes:** for non-trivial schemas, `DataAnnotations` (or FluentValidation)
keep the type and the validator from drifting — the validated type *is* the
DTO from §12. For configuration, bind through `IOptions<T>` with
`.ValidateOnStart()` so a bad config fails at process startup, not on first
use deep in a request.

**Over-engineering:** validating data you fully control that never crosses a
process/IO boundary — e.g. a record built entirely from other already-validated
records in the same assembly.

---

## §14 `record` vs `class` vs `struct`/`record struct` vs `interface`

- **`record` (class)** — default for immutable data with value-based
  equality: DTOs, value objects, events, messages. Free `Equals`,
  `GetHashCode`, `ToString`, `with`, deconstruction.
- **`record struct`** — same, but for small, cheap-to-copy values where
  avoiding a heap allocation matters (strongly-typed IDs, coordinates, money).
  Use `readonly record struct` for immutability.
- **`class`** — when you need identity, mutable state guarded by invariants,
  inherited *behavior*, or reference semantics that records would get wrong
  (an entity tracked by EF Core, a long-lived stateful service). Entities in
  this codebase **must** override `ToString()` and implement equality-by-id —
  see `references/serialization-and-identity.md`.
- **`struct`** (non-record) — rare; only when you need a mutable value type
  and have a specific reason to hand-write `Equals`/`GetHashCode`. Default to
  `record struct` instead.
- **`interface`** — a contract with more than one implementation, or a real
  test seam (per `solid-principles`' DIP guidance). A single-method dependency
  can be a delegate (`Func<>`/`Action<>`) instead of a one-member interface.

```csharp
public sealed record Money(decimal Amount, string Currency);       // value object → record
public readonly record struct OrderId(Guid Value);                  // small value, no allocation → record struct
public sealed class Order { /* identity + lifecycle */ }            // entity → class
public interface IOrderRepository                                   // contract → interface
{
    Task SaveAsync(Order order, CancellationToken cancellationToken);
}
```

**Rule of thumb:** reach for `record`/`record struct` first; switch to
`class` only when identity, mutability-with-invariants, or framework tracking
(EF Core change tracking, DI lifetime) earns its keep. Don't model a mutable
domain entity as a `record` — `with` on an entity produces a *new*, "equal by
properties" instance, which is exactly the trap that equality-by-id (see
`references/serialization-and-identity.md`) exists to avoid.

**On `sealed`:** for `class` types, `sealed` is the safe default for the same
reason [CA1852](https://learn.microsoft.com/dotnet/fundamentals/code-analysis/quality-rules/ca1852)
flags unsealed internal types — most application classes (entities, services,
exception types) aren't designed as extension points, and an unsealed class
with no `virtual` members just invites a derived class that silently doesn't
override anything. This is a *separate* justification from `sealed record`
hierarchies in §3/§5, where sealing is required for the compiler's
exhaustiveness check, not just a hygiene default — the C# docs themselves
([Inheritance](https://learn.microsoft.com/dotnet/csharp/fundamentals/object-oriented/inheritance#preventing-further-derivation))
present `sealed` as a tool for "preventing further derivation," not a blanket
mandate, so don't seal a type you're deliberately designing as a base class.

**Exception — EF Core lazy-loading/change-tracking proxies:** if the project
enables `UseLazyLoadingProxies()` (or change-tracking proxies), EF Core
generates a runtime proxy subclass of each entity, so the entity class **must
not be `sealed`** and its navigation properties **must be `public virtual`**.
That's a framework requirement, not a design choice — if the project uses
proxies, drop `sealed` from entity classes and mark navigation properties
`virtual`. Explicit loading / `Include()` / projection (the default and
generally preferred approach in this codebase) has no such requirement, and
`sealed` entities are fine.

**Over-engineering:** an `interface` with exactly one implementation that will
never be faked or swapped — restating `solid-principles`' DIP
over-engineering note.

---

## §15 Prefer LINQ over imperative loops for collection transformations

**Intent:** LINQ expresses *what* result you want — filtered, sorted,
projected, aggregated — rather than *how* to build it. A `foreach` that
accumulates into a temporary list, mixed with `if` guards and a trailing
`.Sort()`, buries the actual transformation in bookkeeping.

```csharp
// ❌ bad — bookkeeping (temp list, guard, sort) obscures the transformation
var adultNames = new List<string>();
foreach (var person in people)
{
    if (person.Age >= 18)
        adultNames.Add(person.FirstName);
}
adultNames.Sort();
```

```csharp
// ✅ idiomatic — declarative pipeline, same result
var adultNames = people
    .Where(p => p.Age >= 18)
    .OrderBy(p => p.LastName)
    .Select(p => p.FirstName)
    .ToList();
```

**Notes:** over `IEnumerable<T>`, LINQ is deferred — nothing runs until
enumerated (`foreach`, `ToList()`, `ToArray()`, `.Any()`, ...), so a pipeline
composes cheaply and can short-circuit (`.FirstOrDefault()`, `.Any()`) before
materializing anything. Over `IQueryable<T>` (EF Core), the same syntax
translates to SQL — a hand-rolled loop that pulls every row into memory first
defeats that translation entirely. This is also why §7's `Result.Map`/`Bind`
and §12's projections read naturally as LINQ-style chains: the same
declarative habit applies across return types.

**When a loop is clearer:**
- The body has multiple, unrelated side effects per iteration (writing to
  several collections, logging, mutating external state) — an explicit
  `foreach` body is more readable than a `.Select()` abused for its side
  effects, or `List<T>.ForEach`.
- Tight, allocation-sensitive hot paths (per-request, per-frame) where LINQ's
  iterator/delegate overhead is measurable — profile first, don't assume.
- The algorithm is inherently stateful in a way that doesn't map cleanly to
  `Aggregate` (a state machine, an early-exit search with several differently
  reported exit conditions).

**Over-engineering:** contorting a multi-step `foreach` with several
independent side effects into one LINQ chain "for consistency" — that trades
a readable loop for a pipeline nobody can step through in a debugger.
`List<T>.ForEach` for side effects has the same problem as the contorted
chain: it hides mutation inside a lambda where a `foreach` would show it.

---

## §16 Prefer expressions over statements: `switch` expressions, expression-bodied members, single-assignment locals

**Intent:** "Everything is an expression" is one of F#'s most pervasive
habits — compute a value and return it, rather than declare a mutable local,
branch with statements that assign into it from multiple places, and return
it at the end. C# has had the building blocks for this since C# 8 (`switch`
expressions, property/relational patterns, expression-bodied members); using
them turns "set up state, then branch on it" into "compute and return".

```csharp
// ❌ bad — mutable local assigned from multiple branches
public string Describe(Order order)
{
    string result;
    if (order.Status == OrderStatus.Cancelled)
    {
        result = $"Order {order.Id} cancelled";
    }
    else if (order.Total > 1000)
    {
        result = $"Order {order.Id}: large order (${order.Total})";
    }
    else
    {
        result = $"Order {order.Id}: ${order.Total}";
    }
    return result;
}
```

```csharp
// ✅ idiomatic — one expression, no intermediate mutable state
public string Describe(Order order) => order switch
{
    { Status: OrderStatus.Cancelled } => $"Order {order.Id} cancelled",
    { Total: > 1000 } => $"Order {order.Id}: large order (${order.Total})",
    _ => $"Order {order.Id}: ${order.Total}",
};
```

**Notes:** this applies at several scales:
- **Methods/properties:** expression-bodied members (`=>`) for anything that
  is "compute and return one thing" — getters, simple methods, operators.
- **Branching:** `switch` expressions with property/relational/positional
  patterns (`{ Status: OrderStatus.Cancelled }`, `{ Total: > 1000 }`,
  `(0, 0)`) instead of `switch` statements or `if/else` chains that assign
  into a shared variable.
- **Null/conditionals:** `??`, `?.`, and ternary `?:` for short conditionals
  — but don't nest ternaries more than one level; a nested ternary is *less*
  readable than a `switch` expression, and that's the line.
- **Locals:** one assignment per local (`var x = ...`), the same discipline
  as F#'s `let` bindings. A local that's reassigned across branches is a sign
  the value should be the *result* of an expression, not the *target* of one.

This is the same habit as §5's exhaustive `switch` and §15's LINQ pipelines —
all three replace "statements that mutate toward an answer" with "an
expression that *is* the answer".

**Over-engineering:** don't contort a genuinely sequential, multi-step
procedure (validate, then log, then call three services, then map the
result) into one giant expression — that isn't what this rule targets.
`switch` *statements* are still correct when each arm's job is to *do*
something (call a different method, raise different events) rather than
*produce* a value. And named locals that exist purely to make an intermediate
result readable (`var subtotal = ...; var tax = ...; var total = subtotal +
tax;`) are good practice, not a violation — the rule targets *reassignment*
across branches, not *introducing* named values.
