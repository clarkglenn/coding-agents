// Strongly-typed (nominal) IDs — idioms.md §4.
//
// `Guid`/`string` IDs are structurally identical regardless of what they
// identify, so two of them get swapped at a call site without a compile
// error. A `readonly record struct` wrapper makes the compiler reject the
// swap, and supplies value-based
// equality and deconstruction.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace YourApp.Common;

// --- Guid-backed id ---------------------------------------------------------

public readonly record struct OrderId(Guid Value)
{
#if NET9_0_OR_GREATER
    public static OrderId New() => new(Guid.CreateVersion7());
#else
    public static OrderId New() => new(Guid.NewGuid());
#endif
    // Older DTOs used the display prefix. New DTOs and JSON use the bare GUID.
    public static OrderId Parse(string value) => new(Guid.Parse(
        value.StartsWith("order_", StringComparison.Ordinal) ? value.AsSpan(6) : value.AsSpan()));

    public override string ToString() => $"order_{Value}";
}

// --- string-backed id with validation (e.g. an external vendor id) --------

public readonly record struct StripeCustomerId
{
    public string Value { get; }

    private StripeCustomerId(string value) => Value = value;

    // Parse validates external input. default(StripeCustomerId) bypasses Parse and leaves Value null.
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
        writer.WriteStringValue(value.Value);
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
