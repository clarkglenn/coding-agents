# Design Principles — C# Reference

Each section: intent → smell → bad example → refactor → C# notes →
when applying it is over-engineering. Principles covered by `solid-principles`
or `gof-patterns` are referenced, not repeated.

---

## Coupling — keep it loose; measure it with connascence

**Intent:** Minimize what one module must know about another so a change stays
local. "Coupling" is vague on its own; **connascence** makes it actionable —
two pieces of code are connascent if changing one forces a change in the other.
Weak/visible forms are tolerable; strong/distant forms are debt.

Strength ladder (weak → strong): **Name** → **Type** → **Meaning** →
**Position** → **Algorithm** → **Timing/Execution-order**. Rule of thumb:
weaken the form, or shrink its distance to a single module.

**Smell:** Editing one method forces ripple edits elsewhere; callers must
pass arguments in a magic order; two modules must agree on an undocumented
convention (`-1 means "not found"`).

### Bad

```csharp
// Connascence of Position (arg order) + Meaning (magic numbers)
void CreateUser(string name, int age, int role, int active)
{
    // role: 0 admin, 1 member | active: 0 no, 1 yes (callers must "just know")
}
CreateUser("Ada", 36, 0, 1);
```

### Refactor

```csharp
// Connascence of Name only — strongest coupling reduced to a shared shape
enum Role { Admin, Member }

record CreateUserRequest(string Name, int Age, Role Role, bool Active);

void CreateUser(CreateUserRequest request) { }

CreateUser(new CreateUserRequest("Ada", 36, Role.Admin, Active: true));
```

**C# notes:** A parameter-object `record` converts connascence of position →
name, and named arguments (`Active: true`) do the same for one-off calls
without a new type. An `enum` converts connascence of meaning → type for
everyday call sites — `CreateUser(..., Role.Admin)` reads as intent, and a
bare `2` no longer type-checks where `Role` is expected. (Enums are still
backed by integers, so an explicit `(Role)2` cast can smuggle through an
undefined value — if that risk matters, validate with `Enum.IsDefined` at the
boundary, or model the closed set as a `sealed` record hierarchy instead.)
Keep connascence of algorithm (e.g. a hash both sides must compute
identically) inside one class exposing a method — never duplicated across a
boundary.

**Over-engineering when:** two modules genuinely *are* one concept; forcing an
interface between them just to "decouple" adds an indirection with one
implementation (that is also a YAGNI violation). Some coupling is the design.

---

## Cohesion — group what changes and is used together

**Intent:** A module's elements should belong together. Highest value is
*functional* cohesion (everything serves one well-defined job). Avoid
*coincidental* ("misc utils") and *temporal* ("things we happen to do at
startup") cohesion.

**Smell:** A static `Helpers`/`Utils` class imported by half the codebase for
unrelated reasons; a class where no method uses the same fields as any other.

### Bad

```csharp
// Coincidental cohesion: unrelated statics sharing a class by accident
static class Utils
{
    public static string FormatCurrency(decimal amount) { /* ... */ }
    public static Task<T> Retry<T>(Func<Task<T>> action) { /* ... */ }
    public static bool IsValidEmail(string s) { /* ... */ }
}
```

### Refactor

```csharp
// Money.cs
static class Money
{
    public static string FormatCurrency(decimal amount) { /* ... */ }
}
// AsyncRetry.cs
static class AsyncRetry
{
    public static Task<T> Retry<T>(Func<Task<T>> action) { /* ... */ }
}
// Email.cs
static class Email
{
    public static bool IsValid(string s) { /* ... */ }
}
```

A telling test: if you can describe the module without "and", it is cohesive.

**C# notes:** Cohesion shows up in `using` directives — a static class
referenced for one of its five methods by every caller signals it should be
split. Co-locate DTOs/records with the class that owns them rather than a
catch-all `Models`/`Dtos` namespace that everything references.

**Over-engineering when:** splitting yields one-method classes with more
`using`/namespace ceremony than logic, or a "class per method" structure.
Cohesion is about *related change*, not minimal file size. (Module-level SRP
overlaps here — see `solid-principles`; this entry adds the cohesion
*taxonomy*.)

---

## DRY — one authoritative source for each piece of knowledge

**Intent:** Each business rule, formula, or fact has exactly one
representation. Duplication of *knowledge* means a change must be made in N
places and one will be missed.

**Smell:** The same tax rule, validation regex, or status-transition table
copied into several files; a bug fixed in one copy but not the others.

### Bad

```csharp
// Knowledge "free shipping over $50" duplicated and already drifting
bool CartSummary(Cart cart) => cart.TotalCents >= 50;     // dollars
bool Checkout(Cart cart) => cart.TotalCents >= 5000;       // cents — silently inconsistent
```

### Refactor

```csharp
public const int FreeShippingCents = 5_000;

public static bool QualifiesForFreeShipping(int totalCents) =>
    totalCents >= FreeShippingCents;
```

### The counter-rule (false DRY)

```csharp
// These look identical TODAY but encode unrelated decisions.
// Coupling them means a change to one breaks the other. Keep separate.
bool IsEligibleForTrial(User u) => u.Country == "US" && u.Age >= 18;
bool CanPurchaseAlcohol(User u) => u.Country == "US" && u.Age >= 18;
```

**C# notes:** DRY *types* by deriving shapes instead of hand-syncing them: a
`record`'s positional parameters double as a constructor, deconstruction, and
`with`-expression target, so a projection can be a second `record` built from
the first rather than a redeclared copy. For DTOs that mirror a database row
or external schema, generate the type from that schema (EF Core scaffolding,
OpenAPI/NSwag client generation) instead of maintaining it by hand.

**Over-engineering when:** you deduplicate incidental similarity. Apply the
**Rule of Three**: tolerate the second occurrence; extract on the third, once
the shared *concept* is proven. Premature abstraction is harder to undo than
duplication.

---

## YAGNI — You Aren't Gonna Need It

**Intent:** Don't add capability, configurability, or generality until a
concrete, present requirement demands it. Speculative flexibility is carrying
cost (more code, more tests, more coupling) for unproven benefit.

**Smell:** Config flags with one value; an interface with one implementation
and no test double; "we might support Postgres *and* Mongo" plumbing when only
Postgres ships; generic `<T>` parameters always instantiated as one type.

### Bad

```csharp
// One payment provider exists. This abstracts three that don't.
interface IPaymentGateway { Task<Receipt> ChargeAsync(Charge charge); }
class StripeGateway : IPaymentGateway { /* ... */ }
// + GatewayFactory, GatewayOptions, an IServiceCollection registry ... all for Stripe-only
```

### Refactor

```csharp
// Ship the concrete thing. Introduce the interface when the SECOND
// provider (or a real test-double need) actually arrives.
public static async Task<Receipt> ChargeAsync(Charge charge) { /* Stripe */ }
```

**C# notes:** YAGNI directly tensions with OCP/DIP from `solid-principles` —
resolve it by *deferring*. C#'s nominal typing means extracting an interface
later costs one line per implementer (`class StripeGateway : IPaymentGateway`)
plus updating the constructor parameter type at call sites — both mechanical,
IDE-assisted ("Extract Interface") edits. That small, certain cost is cheaper
than carrying an unused abstraction now.

**Over-engineering when:** the future need is essentially certain and the
reversal is expensive (public API shape, persisted data schema, wire formats).
YAGNI is about *speculative* needs, not known irreversibility — those warrant
upfront design.

---

## KISS — Keep It Simple

**Intent:** Among designs that meet the requirement, prefer the one with the
fewest moving parts and the lowest reader cognitive load. Complexity must buy
something measurable.

**Smell:** A reflection/generic-constraint maze where a plain method or
`switch` would do; a "framework" for a three-case problem.

### Bad

```csharp
using System.Reflection;

// A two-command dispatcher built with reflection — ceremony for two cases
object Dispatch(string cmd, params object[] args)
{
    var method = typeof(Commands).GetMethod(cmd, BindingFlags.Public | BindingFlags.Static)
        ?? throw new MissingMethodException(cmd);
    return method.Invoke(null, args)!;
}
```

### Refactor

```csharp
enum Command { Start, Stop }

object Handle(Command cmd) => cmd switch
{
    Command.Start => Start(),
    Command.Stop => Stop(),
};
```

**C# notes:** Reach for the simplest construct first: a `switch` expression
over an `enum` or `sealed` record hierarchy before a Strategy class hierarchy;
a local function or lambda (`Func<>`/`Action<>`) before a single-method
interface; LINQ before a hand-rolled loop with mutable accumulators. Escalate
only when the simple version demonstrably hurts.

**Over-engineering when:** "simple" becomes a 400-line `switch` or copy-paste
that a known pattern would tame. KISS is fewest *essential* parts, not fewest
abstractions at any cost — see `gof-patterns` for when indirection earns its
keep.

---

## Separation of Concerns

**Intent:** Different concerns (transport, business policy, persistence,
presentation) live in different modules/layers that can be reasoned about,
tested, and replaced independently.

**Smell:** An endpoint handler that parses the request, applies business
rules, builds SQL, and formats the response in one function — untestable
without a server and a database.

### Bad

```csharp
app.MapPost("/orders", async (HttpRequest req, Database db) =>
{
    var body = await req.ReadFromJsonAsync<OrderRequest>();
    if (body?.Items is null || body.Items.Count == 0)
        return Results.BadRequest();                                         // transport

    var total = body.Items.Sum(i => i.Price);                                // policy

    await db.ExecuteAsync("INSERT INTO orders (total) VALUES (@total)", new { total }); // persistence

    return Results.Content($"<b>Total ${total / 100m:F2}</b>", "text/html"); // presentation
});
```

### Refactor

```csharp
// policy (pure, unit-testable)
public static int OrderTotal(IEnumerable<Item> items) => items.Sum(i => i.Price);

// persistence
public static Task SaveOrderAsync(Database db, int total) =>
    db.ExecuteAsync("INSERT INTO orders (total) VALUES (@total)", new { total });

// transport — thin, just wiring
app.MapPost("/orders", async (OrderRequest body, Database db) =>
{
    var items = ParseItems(body);              // validation/transport
    var total = OrderTotal(items);             // policy
    await SaveOrderAsync(db, total);           // persistence
    return Results.Ok(new { total });          // presentation
});
```

**C# notes:** Keep the policy layer free of `HttpRequest`/`HttpResponse`/`Database`
types so it is pure and fast to unit test. This is SRP "in the large";
`solid-principles` covers the class-level case — the addition here is the
*layering* lens.

**Over-engineering when:** a CRUD endpoint with no business logic is split
into controller→service→repository→mapper for three lines of code. Layer
count should track domain complexity, not ceremony.

---

## Encapsulation / Information Hiding

**Intent:** Hide *how* an object represents its state; expose *what* it can do.
Callers depend on behavior, so the representation can change freely.

**Smell:** Public mutable fields; getters/setters that expose every field;
callers reaching into nested structures and maintaining invariants the object
should own.

### Bad

```csharp
class Wallet
{
    public int Balance = 0;          // anyone can set it negative
}
var w = new Wallet();
w.Balance -= 100;                    // invariant ("never negative") not enforced
```

### Refactor

```csharp
class Wallet
{
    private int _balanceCents;
    public int BalanceCents => _balanceCents;

    public void Deposit(int cents)
    {
        if (cents <= 0) throw new ArgumentOutOfRangeException(nameof(cents), "deposit must be positive");
        _balanceCents += cents;
    }

    public void Withdraw(int cents)
    {
        if (cents > _balanceCents) throw new InvalidOperationException("insufficient funds");
        _balanceCents -= cents;
    }
}
```

**C# notes:** `private` fields are enforced by the runtime — callers genuinely
cannot reach `_balanceCents`, unlike a convention-only marker. Return
`IReadOnlyList<T>`/`IReadOnlyCollection<T>` (or an `ImmutableArray<T>`/defensive
copy) from accessors so callers can't mutate internal collections through a
reference you handed out.

**Over-engineering when:** wrapping a pure DTO/config/JSON payload (e.g. a
`record` bound from `appsettings.json` or an API request body) in private
fields and accessor methods that add no invariant. Data with no rules can stay
a plain `record`/`record struct` with public properties.

---

## Tell, Don't Ask

**Intent:** Tell objects what to do; don't extract their state to make the
decision for them. Logic that uses an object's data belongs *with* that data.

**Smell:** `if (obj.X && obj.Y) { obj.Z = ... }` outside the object; the same
state-poking decision repeated at every call site.

### Bad

```csharp
if (account.Status == AccountStatus.Active && account.BalanceCents >= amount)
{
    account.BalanceCents -= amount;        // caller enforces the rule
}
else
{
    throw new InvalidOperationException("cannot debit");
}
```

### Refactor

```csharp
class Account
{
    public void Debit(int amount)              // object enforces its own rule
    {
        if (Status != AccountStatus.Active) throw new InvalidOperationException("inactive account");
        if (BalanceCents < amount) throw new InvalidOperationException("insufficient funds");
        BalanceCents -= amount;
    }
}
account.Debit(amount);
```

**C# notes:** This is the force behind GoF Strategy/State/Command (see
`gof-patterns`). Apply it to domain/service entities. Deliberately *do not*
apply it to view models or API DTOs (`record`s bound by `System.Text.Json`,
read models projected from entities) — those are legitimately "ask" objects
whose properties exist to be read.

**Over-engineering when:** it pushes unrelated rendering/formatting logic into
a domain entity just to avoid a getter, hurting cohesion. Querying state for
display is fine; *deciding domain behavior* from outside is not.

---

## Law of Demeter (Principle of Least Knowledge)

**Intent:** A method should talk only to: itself, its parameters, objects it
creates, and its direct fields. Don't navigate through one object to reach
another ("don't talk to strangers").

**Smell:** Train wrecks: `order.Customer.Address.Country`. The caller is now
coupled to the entire object graph's shape.

### Bad

```csharp
string ShippingZone(Order order) =>
    ZoneFor(order.Customer.Address.Country);   // 3 hops
```

### Refactor

```csharp
class Order
{
    public string ShippingCountry => Customer.Address.Country; // expose the answer, not the graph
}
string ShippingZone(Order order) => ZoneFor(order.ShippingCountry);
```

**C# notes:** The null-conditional operator (`order?.Customer?.Address?.Country`)
makes a train wreck *null-safe* but not *decoupled* — null-safety hides the
design smell, it does not fix it. Add an intention-revealing property or
method on the owning type instead.

**Over-engineering when:** applied to data structures and DTOs you *own* and
that are stable (e.g. `config.Server.Port`, an options tree bound via
`IOptions<T>`). Demeter targets *behavioral* objects whose internal structure
should stay private, not plain nested data.

---

## Composition over Inheritance

**Intent:** Build behavior by assembling small parts (delegation) rather than
extending a base class. Reserve inheritance for genuine "is-substitutable-for"
relationships (and then it must obey LSP — see `solid-principles`).

**Smell:** Deep class hierarchies; a subclass that overrides a parent method to
throw/no-op; needing behavior from two unrelated parents.

### Bad

```csharp
class Bird
{
    public virtual void Fly() { /* ... */ }
}
class Penguin : Bird
{
    public override void Fly() => throw new NotSupportedException("penguins can't fly"); // LSP violation
}
```

### Refactor

```csharp
interface IMover { void Move(); }
class Walks : IMover { public void Move() { /* waddle */ } }
class Flies : IMover { public void Move() { /* fly */ } }

class Bird(IMover locomotion)
{
    public void Move() => locomotion.Move();           // behavior injected
}
var penguin = new Bird(new Walks());
```

**C# notes:** Favor interface + delegation via primary-constructor injection
(as above), or for single-method behavior just a `Func<>`/`Action<>` field.
The patterns that operationalize this — Strategy, Decorator, Bridge — are in
`gof-patterns`; this entry is the *general principle* and the inheritance
smell test.

**Over-engineering when:** a shallow, stable hierarchy with true substitution
(e.g. `class NotFoundException : Exception`) is replaced by composition
machinery. Inheritance is a tool, not a sin; it is wrong only when it forces
non-substitutable subtypes.

---

## Program to an Interface, not an Implementation

**Intent:** Depend on the *role* a collaborator plays (a contract), not its
concrete class, so implementations can be swapped (real ↔ fake ↔ alternative)
without touching consumers.

**Smell:** Business logic that `new`s a concrete SDK/client; tests that need a
live database/network because the dependency's type is the concrete class.

### Bad

```csharp
using Amazon.S3;

class ReportService
{
    private readonly AmazonS3Client _s3 = new();   // welded to AWS
    public async Task PublishAsync(Report r) { /* uses _s3 */ }
}
```

### Refactor

```csharp
interface IBlobStore
{
    Task PutAsync(string key, byte[] body);
}

class ReportService(IBlobStore store)               // depends on the role
{
    public Task PublishAsync(Report r) => store.PutAsync(r.Key, r.Bytes);
}
// composition root injects an S3-backed IBlobStore; tests inject an in-memory one
```

**C# notes:** C#'s nominal typing means an implementer must declare
`: IBlobStore` — but for a single-member role, a delegate
(`Func<string, byte[], Task>`) skips that declaration entirely, same as the
DIP example in `solid-principles`. This principle is the practical sibling of
DIP/ISP — see `solid-principles` for the dependency-direction and segregation
arguments; the contribution here is "define the seam as the *narrowest role*"
— `IBlobStore` with one method, rather than depending on the full `IAmazonS3`.

**Over-engineering when:** there is exactly one implementation, no test-double
need, and the dependency is trivial/stable (`Math`, `System.Text.Json`, a pure
static helper). An interface with one impl and one caller is also a YAGNI
violation.

---

## Command–Query Separation (CQS)

**Intent:** Every method is either a **command** (changes state, returns
`void`/ack) or a **query** (returns data, no observable side effects) — never
both. Queries become safe to call freely, reorder, cache, and reason about.

**Smell:** A property getter that mutates (lazy init with side effects callers
don't expect); `Save()` that also mutates and returns the entity; `Pop()`-style
methods that both read and remove (a known, accepted CQS exception).

### Bad

```csharp
class Counter
{
    private int _n;
    public int Next() => ++_n;               // query-looking, but mutates
}
var c = new Counter();
Console.WriteLine($"{c.Next()}, {c.Next()}"); // result depends on evaluation order
```

### Refactor

```csharp
class Counter
{
    private int _n;
    public int Value => _n;                  // query: pure
    public void Increment() => _n += 1;      // command: no return
}
```

**C# notes:** Name commands as verbs (`Activate`, `Enqueue`) returning `void`
or `Task`; name queries as properties or `Get*`/`Is*`/`Has*` methods and keep
them side-effect free. Mark query-only parameters `in`/`readonly` (or pass
`IReadOnlyList<T>`) to back the promise with the type system.

**Over-engineering when:** idiomatic, well-understood combined operations
(`Queue<T>.Dequeue()`, `Dictionary<K,V>.Remove` returning a `bool`,
`IEnumerator<T>.MoveNext()`). CQS is a default to make side effects visible,
not a prohibition on every useful return value.

---

## Principle of Least Astonishment (POLA)

**Intent:** A component should behave the way its name, signature, and context
lead a reasonable caller to expect. Surprise is a defect even when "correct."

**Smell:** `GetUser()` that creates a user if missing; a `==`-style helper that
mutates an argument; a sort that isn't stable when the name implies it; a
boolean param that silently flips behavior at call sites.

### Bad

```csharp
Config GetConfig()
{
    cached ??= LoadFromDiskAndMutateGlobalEnv();  // surprising I/O
    return cached;
}
DateTime ParseDate(string s, bool strict = false) { /* default is lenient?! */ }
```

### Refactor

```csharp
Config LoadConfig() { /* name signals work/I/O happens */ }
Config? GetCachedConfig() { /* pure, honest */ }

DateTime ParseDate(string s, DateParseOptions options) { /* explicit */ }
```

**C# notes:** Encode expectations in the signature: replace boolean flags with
an options `record` or distinct methods; let names advertise cost
(`Load*`/`Fetch*` may be slow/async, `Get*`/`Is*` should be cheap & pure).
Follow the BCL's own convention for "might fail without an exception" —
`TryParse(string, out T)` returning `bool` — rather than a method that returns
a sentinel value or throws unpredictably.

**Over-engineering when:** chasing "zero surprise" with hyper-explicit APIs
nobody asked for, or breaking strong .NET/BCL conventions (`Try*`, `*Async`
suffixes, `IDisposable`) in the name of your own intuition. The baseline is
the *ecosystem's* expectations, not a personal one.

---

## Fail Fast

**Intent:** Detect invalid state/inputs at the earliest, outermost boundary and
stop loudly — close to the cause — instead of limping on with bad data that
corrupts state and surfaces as a confusing error far away.

**Smell:** Defensive `?.`/`??` chains smeared through deep layers to survive
inputs that should have been rejected at entry; a `null`/default value that
travels three layers before exploding.

### Bad

```csharp
decimal PriceWithTax(dynamic order)
{
    decimal subtotal = 0;
    if (order?.Items != null)
        foreach (var item in order.Items)
            subtotal += item?.Price ?? 0;

    return subtotal * (1 + (order?.TaxRate ?? 0m));  // silently returns 0, hiding the bug
}
```

### Refactor

```csharp
record OrderItem(decimal Price)
{
    public OrderItem Validate() =>
        Price >= 0 ? this : throw new ArgumentOutOfRangeException(nameof(Price));
}

record Order(IReadOnlyList<OrderItem> Items, decimal TaxRate)
{
    public Order Validate()
    {
        if (Items.Count == 0) throw new ArgumentException("order must have at least one item");
        if (TaxRate is < 0 or > 1) throw new ArgumentOutOfRangeException(nameof(TaxRate));
        foreach (var item in Items) item.Validate();
        return this;
    }
}

decimal PriceWithTax(Order raw)
{
    var order = raw.Validate();               // throws AT THE BOUNDARY, precisely
    var subtotal = order.Items.Sum(i => i.Price);
    return subtotal * (1 + order.TaxRate);    // core logic trusts its inputs
}
```

**C# notes:** Validate at every trust boundary (HTTP body, env vars, config,
message payloads) and convert it to a precise type once — `record`s
deserialized by `System.Text.Json`/model binding get the *shape* checked for
free; add a `Validate()` step (guard clauses, or Data Annotations +
`Validator.TryValidateObject`) for the *value* rules (ranges, non-empty
collections) the type system can't express. Make illegal states
unrepresentable with `sealed` record hierarchies and non-nullable reference
types (`<Nullable>enable</Nullable>`) so "fail fast" happens at *compile* time
wherever possible. Throw on broken invariants rather than returning a degraded
default.

**Over-engineering when:** re-validating already-validated, internally-typed
data at every method (paranoia tax), or crashing a long-running consumer on
*recoverable* per-item errors that should be isolated and logged. Fail fast at
*boundaries*; degrade gracefully for expected, recoverable runtime conditions.
