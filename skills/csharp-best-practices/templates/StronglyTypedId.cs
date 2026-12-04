// Strongly-typed (nominal) IDs — idioms.md §4. Zero runtime cost.
//
// `Guid`/`string` IDs are structurally identical regardless of what they
// identify, so two of them get swapped at a call site without a compile
// error. A `readonly record struct` wrapper makes the compiler reject the
// swap, while still being a cheap, stack-allocated value with free
// Equals/GetHashCode/deconstruction from `record`.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace YourApp.Common;

// --- Guid-backed id ---------------------------------------------------------

public readonly record struct OrderId(Guid Value)
{
    public static OrderId New() => new(Guid.CreateVersion7());
    public static OrderId Parse(string value) => new(Guid.Parse(value));

    public override string ToString() => $"order_{Value}";
}

// --- string-backed id with validation (e.g. an external vendor id) --------

public readonly record struct StripeCustomerId
{
    public string Value { get; }

    private StripeCustomerId(string value) => Value = value;

    /// The only way in — an invalid StripeCustomerId cannot exist.
    public static StripeCustomerId Parse(string value)
    {
        if (!value.StartsWith("cus_", StringComparison.Ordinal))
        {
            throw new ArgumentException($"Invalid Stripe customer id: '{value}'", nameof(value));
        }

        return new StripeCustomerId(value);
    }

    public override string ToString() => Value;
}

// --- System.Text.Json converter, written once at the infrastructure edge --

public sealed class OrderIdJsonConverter : JsonConverter<OrderId>
{
    public override OrderId Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        OrderId.Parse(reader.GetString()!);

    public override void Write(Utf8JsonWriter writer, OrderId value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.Value.ToString());
}

// --- Usage -------------------------------------------------------------
//
//   public Task<Order> GetOrderAsync(OrderId orderId, UserId userId, CancellationToken ct) { ... }
//
//   await GetOrderAsync(userId, orderId, ct); // ❌ compile error: UserId is not OrderId
//
//   var id = OrderId.New();
//   $"{id}"                         // "order_018f4d2e-..."
//
// EF Core: register once per id type in OnModelCreating:
//   modelBuilder.Entity<Order>()
//       .Property(o => o.Id)
//       .HasConversion(id => id.Value, value => new OrderId(value));
//
// Reserve this pattern for entity IDs and other primitives whose accidental
// mix-up is a real, costly bug class — not every int/string in the codebase.
