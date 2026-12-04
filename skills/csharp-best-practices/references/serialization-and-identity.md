# The `ToString()` / DTO / equality-by-id convention

**Rule: every entity overrides `ToString()` and implements equality-by-id;
every wire shape is an explicit DTO record, never the entity itself.** This
page is the rationale, the contract, edge cases, and the copy-ready pattern.
Every entity-shaped file in `templates/` follows it.

## Why mandatory

| | `ToString()` | DTO mapping | Equality-by-id |
|---|---|---|---|
| Audience | humans (log lines, exception messages, `$"{x}"`) | machines (API responses, persistence, message payloads) | code that compares/dedupes entities |
| Default behavior | `class` → `Namespace.TypeName`; `record` → dumps every property | `JsonSerializer.Serialize(entity)` reflects whatever is public *today* | `record` → equal iff every property equal; `class` → reference equality |
| Failure if not handled | logs full of `MyApp.Domain.Order`, useless for grep | private fields leak onto the wire, or renaming a field silently changes the API | "the same order, reloaded" stops being `==` to itself |

The deeper reason is **information hiding**. An entity's internal fields are
an implementation detail. Letting `JsonSerializer` or a `record`'s default
`ToString()` reflect over those fields couples every consumer — API, logs,
message bus — to that internal shape, so an unrelated refactor silently
changes the wire format or leaks a field that was never meant to be public.
An explicit DTO and an explicit `ToString()` make the *external
representation* a reviewable contract, decoupled from storage. Equality-by-id
is the same idea applied to "what does it mean for two entities to be the
same" — a question a plain `record`'s per-property equality answers
incorrectly for anything with a lifecycle.

## The contract

**`ToString()`**
- Short, single line, human-readable, includes the identifier that makes the
  instance findable in logs (e.g. `Order(Id=order_...d3f1, Status=Shipped)`).
- Never dumps the whole object — that's the DTO's job, and for an entity with
  many fields or navigation properties, the default `record` `ToString()`
  *will* dump everything, including any loaded EF Core navigation
  collections. Override it.
- Conventionally `` $"TypeName(Id={Id}, ...)" `` so it's greppable in logs.
- Never throws; never includes secrets.

**DTO (`XxxDto` / `XxxResponse`)**
- A separate `record` (or `record struct`) that *is* the serialization
  contract — never `JsonSerializer.Serialize(entity)` directly on a domain
  type.
- Built by an explicit, named mapping (`ToDto()` / a mapper class) — not
  reflection, not `AutoMapper`-by-convention for anything security-sensitive.
- Redacts secrets: password hashes, tokens, internal-only fields never
  appear. Redaction lives in the mapping so it cannot be forgotten at a call
  site.
- Normalizes wire-unfriendly types: `DateTimeOffset` (not `DateTime` — avoids
  timezone ambiguity), `decimal` for money (never `double`), enums as their
  string names (`JsonStringEnumConverter`) so the wire format survives
  reordering members.
- Treat field renames/removals on a DTO as a breaking API change.

**Equality-by-id**
- Two entities are equal iff their **Id** is equal — regardless of any other
  field. A `Customer` before and after an address change is still the *same*
  `Customer`.
- Implement via `IEquatable<T>` (or override `Equals`/`GetHashCode`), **not**
  via `record`'s generated per-property equality. If the entity is a
  `record`, override `Equals(Order? other)` and `GetHashCode()` explicitly —
  the compiler lets you do this even on a `record`.
- Value objects are the opposite: two `Money` instances are equal iff their
  *contents* are equal, which is exactly what `record`/`record struct` gives
  you for free. Don't override equality on value objects.

## Copy-ready pattern

```csharp
public sealed record OrderDto
{
    public required string Id { get; init; }
    public required string Status { get; init; }
    public required MoneyDto Total { get; init; }
    // CustomerEmail intentionally omitted from the default wire shape
}

public sealed record MoneyDto
{
    public required decimal Amount { get; init; }
    public required string Currency { get; init; }
}

public sealed class Order : IEquatable<Order>
{
    public OrderId Id { get; }
    public OrderStatus Status { get; private set; }
    public Money Total { get; }
    private readonly string _customerEmail; // never serialized by default

    // ... constructor / behavior ...

    public OrderDto ToDto() => new()
    {
        Id = Id.ToString(),
        Status = Status.ToString(),
        Total = new MoneyDto { Amount = Total.Amount, Currency = Total.Currency },
    };

    public override string ToString() => $"Order(Id={Id}, Status={Status}, Total={Total})";

    // --- equality-by-id ---
    public bool Equals(Order? other) => other is not null && Id == other.Id;
    public override bool Equals(object? obj) => Equals(obj as Order);
    public override int GetHashCode() => Id.GetHashCode();
}
```

`JsonSerializer.Serialize(order.ToDto())` → the reviewed wire shape, no
`_customerEmail`. `` $"processing {order}" `` / `logger.LogInformation("processing {Order}", order)`
→ uses `ToString()`. `order1 == order2` → true iff same `Id`, even if `Status`
differs between the two snapshots.

## Edge cases

- **Records used as entities:** a `record class Order(...)` gets a generated
  `ToString()` (dumps all properties) and per-property `Equals`/`GetHashCode`.
  If `Order` has identity, override both explicitly — the compiler allows a
  hand-written `Equals(Order? other)`/`GetHashCode()`/`ToString()` on a
  `record` to replace the generated ones.
- **Nested entities / navigation properties (EF Core):** `ToDto()` maps
  nested entities to their own DTOs (or to an id reference, e.g.
  `CustomerId` instead of the whole `Customer`) — never let the default
  `ToString()`/serializer walk a lazy-loaded navigation property, which can
  trigger N+1 queries or infinite recursion on a cycle.
- **Circular references:** break the cycle in the DTO — emit an id reference
  (`CustomerId`), not the parent object. `System.Text.Json` throws on cycles
  by default (`ReferenceHandler.IgnoreCycles` masks the bug rather than fixing
  the model).
- **`DateTime` vs `DateTimeOffset`:** DTOs use `DateTimeOffset` (or a UTC
  `DateTime` with an explicit `Kind`) — an ambiguous-timezone `DateTime` on
  the wire is a recurring class of bug.
- **`decimal` for money, never `double`/`float`:** binary floating point
  cannot represent most decimal fractions exactly; `Money` (see
  `templates/ValueObject.cs`) stores `decimal`.
- **Secrets:** never in `ToString()` or any DTO. If a debug dump including
  sensitive fields is ever needed, that's a separate, explicitly-named method
  (`ToDebugString()`), never `ToString()`/`ToDto()`.
- **Round-tripping:** if a DTO must reconstruct a domain object, pair
  `ToDto()` with a `static Order FromDto(OrderDto dto, ...)` and keep their
  shapes in sync via the same `OrderDto` type.

## Testing the contract

```csharp
[Test]
public async Task Order_serialization_is_stable_and_redacted()
{
    var order = Order.Create(OrderId.New(), Money.Of(42m, "USD"), "a@b.com");

    var json = JsonSerializer.Serialize(order.ToDto());

    await Assert.That(json).Contains("\"amount\":42");
    await Assert.That(json).DoesNotContain("a@b.com"); // email redacted
    await Assert.That(order.ToString()).StartsWith("Order(Id=order_");
}

[Test]
public async Task Orders_are_equal_by_id_even_after_a_state_change()
{
    var order = Order.Create(OrderId.New(), Money.Of(42m, "USD"), "a@b.com");
    var reloaded = Order.FromDto(order.ToDto(), "a@b.com");
    reloaded.Place();

    await Assert.That(reloaded).IsEqualTo(order); // same Id, different Status — still equal
}
```

Snapshot-test `ToDto()` output so an accidental shape change fails loudly in
review — the serialized shape is a contract.

## Review checklist

- [ ] Entity overrides `ToString()` — short, single-line, contains the Id.
- [ ] Entity has a `ToDto()`/mapper producing a named `XxxDto`, never
      `JsonSerializer.Serialize(entity)` directly.
- [ ] DTO redacts secrets/PII; uses `decimal`/`DateTimeOffset` for
      money/timestamps.
- [ ] Entity equality is by `Id` (`IEquatable<T>` or overridden
      `Equals`/`GetHashCode`), not generated per-property equality.
- [ ] Value objects (`Money`, `Email`, ...) rely on `record`/`record struct`
      structural equality — not overridden.
- [ ] Neither `ToString()` nor `ToDto()` throws or recurses into a cycle.
- [ ] If reconstructable: `static FromDto` exists and shares the DTO type.
- [ ] `ToDto()` shape is snapshot-tested.
