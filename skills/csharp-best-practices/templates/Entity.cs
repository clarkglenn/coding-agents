// Entity template — an object with stable identity and a lifecycle. Two
// entities are equal iff their IDs are equal, even if other fields differ
// (unlike a Value Object). Examples: Order, Customer, Account.
//
// Conventions baked in:
//  - strongly-typed id (see templates/StronglyTypedId.cs)
//  - identity is `readonly`-effectively (never reassigned); mutable state
//    changed only via methods that enforce invariants
//  - equality by Id via IEquatable<T> — NOT generated record equality
//  - ToString() / explicit DTO + mapping per the project rule
//    (references/serialization-and-identity.md), with PII redacted

using YourApp.Common;

namespace YourApp.Domain;

public enum OrderStatus { Draft, Placed, Shipped, Cancelled }

public sealed record OrderDto
{
    public required string Id { get; init; }
    public required string Status { get; init; }
    public required MoneyDto Total { get; init; }
    // CustomerEmail intentionally omitted — PII not in the default wire shape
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
    private readonly string _customerEmail; // private; never serialized by default

    private Order(OrderId id, OrderStatus status, Money total, string customerEmail)
    {
        Id = id;
        Status = status;
        Total = total;
        _customerEmail = customerEmail;
    }

    public static Order Create(OrderId id, Money total, string customerEmail)
    {
        if (!customerEmail.Contains('@'))
        {
            throw new ValidationException(
                "customerEmail must be a valid email",
                new Dictionary<string, object?> { ["customerEmail"] = customerEmail });
        }

        return new Order(id, OrderStatus.Draft, total, customerEmail);
    }

    public static Order FromDto(OrderDto dto, string customerEmail) => new(
        OrderId.Parse(dto.Id),
        Enum.Parse<OrderStatus>(dto.Status),
        Money.Of(dto.Total.Amount, dto.Total.Currency),
        customerEmail);

    // --- state transitions enforce the invariant — not free field assignment ---

    public void Place()
    {
        if (Status != OrderStatus.Draft)
        {
            throw new InvalidOperationException($"Cannot place order in status {Status}");
        }

        Status = OrderStatus.Placed;
    }

    public void Ship()
    {
        if (Status != OrderStatus.Placed)
        {
            throw new InvalidOperationException($"Cannot ship order in status {Status}");
        }

        Status = OrderStatus.Shipped;
    }

    // --- mandatory serialization / identity contract ---

    public OrderDto ToDto() => new()
    {
        Id = Id.Value.ToString("D"),
        Status = Status.ToString(),
        Total = new MoneyDto { Amount = Total.Amount, Currency = Total.Currency },
    };

    public override string ToString() => $"Order(Id={Id}, Status={Status}, Total={Total})";

    /// Entity equality is by identity, never by field contents.
    public bool Equals(Order? other) => other is not null && Id == other.Id;
    public override bool Equals(object? obj) => Equals(obj as Order);
    public override int GetHashCode() => Id.GetHashCode();
}

// --- Usage -----------------------------------------------------------------
//
//   var order = Order.Create(OrderId.New(), Money.Of(42m, "USD"), "a@b.com");
//   order.Place();
//   $"{order}"                  // "Order(Id=order_..., Status=Placed, Total=42.00 USD)"
//   JsonSerializer.Serialize(order.ToDto()) // no customerEmail in output (redacted)
//
//   var reloaded = Order.FromDto(order.ToDto(), "a@b.com");
//   reloaded.Ship();
//   reloaded.Equals(order)           // true — same Id, even though Status now differs
