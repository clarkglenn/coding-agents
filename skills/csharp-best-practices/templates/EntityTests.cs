// TUnit conventions for this codebase:
//  - One test class per type under test, named `<Type>Tests`, in a file
//    `<Type>Tests.cs` mirroring the source layout (no [TestClass]/[TestFixture]
//    attribute needed — any class containing [Test] methods is discovered).
//  - `[Test]` marks a test method; return `Task` and `await` every
//    assertion — TUnit assertions are awaitable, and awaiting is what
//    actually runs the check.
//  - `[Arguments(...)]` (repeat the attribute per case) for data-driven
//    tests instead of a loop with multiple asserts inside one test.
//  - `Assert.That(actual).IsEqualTo(expected)` / `.Throws<TException>()` —
//    fluent and composable; prefer one focused assertion per test over a
//    long chain of unrelated checks.
//  - Test names read as sentences: `Method_does_thing_when_condition`.
//
// This file exercises templates/ValueObject.cs, Entity.cs, Result.cs, and
// DiscriminatedUnion.cs — copy the patterns, not necessarily the cases.

using TUnit.Assertions;
using TUnit.Assertions.Extensions;
using TUnit.Core;
using YourApp.Common;
using YourApp.Domain;

namespace YourApp.Tests.Domain;

public class MoneyTests
{
    [Test]
    public async Task Of_rounds_to_two_decimal_places()
    {
        var money = Money.Of(19.999m, "USD");

        await Assert.That(money.Amount).IsEqualTo(20m);
    }

    [Test]
    [Arguments("usd")]
    [Arguments("US")]
    [Arguments("DOLLARS")]
    public async Task Of_rejects_invalid_currency_codes(string currency)
    {
        await Assert.That(() => Money.Of(10m, currency)).Throws<ArgumentException>();
    }

    [Test]
    public async Task Zero_validates_the_currency()
    {
        await Assert.That(() => Money.Zero("x")).Throws<ArgumentException>();
    }

    [Test]
    public async Task Same_amount_and_currency_are_equal()
    {
        await Assert.That(Money.Of(10m, "USD")).IsEqualTo(Money.Of(10m, "USD"));
    }

    [Test]
    public async Task Add_with_mismatched_currencies_throws()
    {
        var usd = Money.Of(10m, "USD");
        var eur = Money.Of(10m, "EUR");

        await Assert.That(() => usd.Add(eur)).Throws<InvalidOperationException>();
    }
}

public class OrderTests
{
    private static Order CreateOrder() =>
        Order.Create(OrderId.New(), Money.Of(42m, "USD"), "a@b.com");

    [Test]
    public async Task Create_rejects_an_invalid_email()
    {
        await Assert.That(() => Order.Create(OrderId.New(), Money.Of(1m, "USD"), "not-an-email"))
            .Throws<ValidationException>();
    }

    [Test]
    public async Task Place_moves_a_draft_order_to_placed()
    {
        var order = CreateOrder();

        order.Place();

        await Assert.That(order.Status).IsEqualTo(OrderStatus.Placed);
    }

    [Test]
    public async Task Ship_before_place_throws()
    {
        var order = CreateOrder();

        await Assert.That(() => order.Ship()).Throws<InvalidOperationException>();
    }

    [Test]
    public async Task ToDto_redacts_the_customer_email()
    {
        var order = CreateOrder();

        var json = System.Text.Json.JsonSerializer.Serialize(order.ToDto());

        await Assert.That(json).DoesNotContain("a@b.com");
    }

    [Test]
    public async Task Order_ids_share_a_wire_format_and_read_legacy_DTOs()
    {
        var order = CreateOrder();
        var dto = order.ToDto();
        var options = new System.Text.Json.JsonSerializerOptions();
        options.Converters.Add(new OrderIdJsonConverter());
        var json = System.Text.Json.JsonSerializer.Serialize(order.Id, options);

        await Assert.That(System.Text.Json.JsonSerializer.Deserialize<string>(json)).IsEqualTo(dto.Id);
        await Assert.That(System.Text.Json.JsonSerializer.Deserialize<OrderId>(json, options)).IsEqualTo(order.Id);
        await Assert.That(Order.FromDto(dto with { Id = order.Id.ToString() }, "a@b.com").Id).IsEqualTo(order.Id);
    }

    [Test]
    public async Task Orders_are_equal_by_id_even_after_a_state_change()
    {
        var order = CreateOrder();
        var reloaded = Order.FromDto(order.ToDto(), "a@b.com");

        reloaded.Place();

        await Assert.That(reloaded).IsEqualTo(order); // same Id, different Status — still equal
    }
}

public class ResultTests
{
    [Test]
    public async Task TryAsync_preserves_cancellation()
    {
        var task = Result.TryAsync(() => Task.FromCanceled<int>(new CancellationToken(true)));
        await Assert.That(async () => await task).Throws<TaskCanceledException>();
        await Assert.That(task.IsCanceled).IsTrue();
    }

    [Test]
    public async Task Map_transforms_only_the_ok_branch()
    {
        var ok = Result<int, string>.Ok(2);
        var err = Result<int, string>.Err("boom");

        await Assert.That(ok.Map(x => x * 2).Value).IsEqualTo(4);
        await Assert.That(err.Map(x => x * 2).Error).IsEqualTo("boom");
    }

    [Test]
    public async Task Match_dispatches_to_the_matching_branch()
    {
        var ok = Result<int, string>.Ok(2);

        var described = ok.Match(
            onOk: value => $"ok:{value}",
            onErr: error => $"err:{error}");

        await Assert.That(described).IsEqualTo("ok:2");
    }
}

public class FetchStateTests
{
    [Test]
    public async Task Describe_handles_every_state()
    {
        await Assert.That(new FetchState<User>.Idle().Describe()).IsEqualTo("Not started");
        await Assert.That(new FetchState<User>.Loading().Describe()).IsEqualTo("Loading…");

        await Assert.That(new FetchState<User>.Failed(new InvalidOperationException("offline")).Describe()).IsEqualTo("Failed: offline");

        var loaded = new FetchState<User>.Success(new User("u1", "Ada"));
        await Assert.That(loaded.Describe()).IsEqualTo("Loaded User { Id = u1, Name = Ada }");
    }
}
