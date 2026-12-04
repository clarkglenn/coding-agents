// Value Object template — an immutable, validated value with no identity.
// Two value objects are equal when their contents are equal (not by
// reference). Examples: Money, Email, DateRange, Quantity.
//
// Conventions baked in:
//  - `readonly record struct` — structural Equals/GetHashCode for free
//    (do NOT override these; that's reserved for entities — see
//    references/serialization-and-identity.md)
//  - static factory does validation; the constructor stays private so an
//    invalid Money cannot exist
//  - `decimal` for money, never `double`/`float` (idioms.md §13)
//  - `ToString()` per the project rule — short and human-readable

namespace YourApp.Common;

public readonly record struct Money
{
    public decimal Amount { get; }
    public string Currency { get; }

    private Money(decimal amount, string currency)
    {
        Amount = amount;
        Currency = currency;
    }

    /// The only way in. Validate here so an invalid Money cannot exist.
    public static Money Of(decimal amount, string currency)
    {
        if (currency.Length != 3 || !currency.All(char.IsUpper))
        {
            throw new ArgumentException($"Invalid currency code: '{currency}'", nameof(currency));
        }

        return new Money(decimal.Round(amount, 2, MidpointRounding.ToEven), currency);
    }

    public static Money Zero(string currency) => new(0m, currency);

    // --- behavior (returns a NEW instance; never mutates) ---

    public Money Add(Money other)
    {
        AssertSameCurrency(other);
        return new Money(Amount + other.Amount, Currency);
    }

    public static Money operator +(Money left, Money right) => left.Add(right);

    public static bool operator >(Money left, Money right)
    {
        left.AssertSameCurrency(right);
        return left.Amount > right.Amount;
    }

    public static bool operator <(Money left, Money right)
    {
        left.AssertSameCurrency(right);
        return left.Amount < right.Amount;
    }

    private void AssertSameCurrency(Money other)
    {
        if (Currency != other.Currency)
        {
            throw new InvalidOperationException($"Currency mismatch: {Currency} vs {other.Currency}");
        }
    }

    // --- mandatory `ToString()` (records already give structural equality) ---

    public override string ToString() => $"{Amount:F2} {Currency}";
}

// --- Usage -----------------------------------------------------------------
//
//   var price = Money.Of(19.99m, "USD");
//   var total = price + Money.Of(5m, "USD");
//   $"{total}"                        // "24.99 USD"        (ToString)
//   total == Money.Of(24.99m, "USD")  // true               (record struct structural equality)
//   total > price                     // true               (operator, currency-checked)
