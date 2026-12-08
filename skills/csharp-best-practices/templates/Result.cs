// Result<T, TError> — model expected, recoverable failures in the return
// type instead of throwing. Exceptions stay for *unexpected* faults — see
// references/idioms.md §7/§8 and templates/AppException.cs.
//
// Why: the caller's signature documents every outcome, and Match/early
// returns force the error branch to be handled instead of bubbling as an
// unchecked exception.

namespace YourApp.Common;

public readonly struct Result<T, TError>
{
    private readonly T? _value;
    private readonly TError? _error;

    public bool IsOk { get; }

    private Result(bool isOk, T? value, TError? error)
    {
        IsOk = isOk;
        _value = value;
        _error = error;
    }

    public static Result<T, TError> Ok(T value) => new(true, value, default);
    public static Result<T, TError> Err(TError error) => new(false, default, error);

    /// <summary>Throws if this is an <c>Err</c>. Prefer <see cref="Match"/> or an
    /// early <c>if (!result.IsOk)</c> return; reserve this for the top level
    /// (entry points, tests) where an Err truly means "stop".</summary>
    public T Value => IsOk
        ? _value!
        : throw new InvalidOperationException($"Result is Err: {_error}");

    public TError Error => !IsOk
        ? _error!
        : throw new InvalidOperationException("Result is Ok; there is no Error");

    public TResult Match<TResult>(Func<T, TResult> onOk, Func<TError, TResult> onErr) =>
        IsOk ? onOk(_value!) : onErr(_error!);

    public Result<TNew, TError> Map<TNew>(Func<T, TNew> map) =>
        IsOk ? Result<TNew, TError>.Ok(map(_value!)) : Result<TNew, TError>.Err(_error!);

    public Result<T, TNewError> MapError<TNewError>(Func<TError, TNewError> map) =>
        IsOk ? Result<T, TNewError>.Ok(_value!) : Result<T, TNewError>.Err(map(_error!));

    /// Chain a further fallible step. Use this instead of nesting `Match`.
    public Result<TNew, TError> Bind<TNew>(Func<T, Result<TNew, TError>> bind) =>
        IsOk ? bind(_value!) : Result<TNew, TError>.Err(_error!);

    public T GetValueOrDefault(T fallback) => IsOk ? _value! : fallback;

    public override string ToString() => IsOk ? $"Ok({_value})" : $"Err({_error})";
}

public static class Result
{
    /// Escape hatch at an IO boundary: wrap a third-party API that only
    /// throws into a Result, so the rest of the call chain can use Match
    /// instead of try/catch.
    public static async Task<Result<T, Exception>> TryAsync<T>(Func<Task<T>> action)
    {
        try
        {
            return Result<T, Exception>.Ok(await action());
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return Result<T, Exception>.Err(ex);
        }
    }
}

// --- Usage -------------------------------------------------------------
//
//   public enum WithdrawError { InsufficientFunds, AccountFrozen }
//
//   public Result<Account, WithdrawError> Withdraw(Account account, Money amount) =>
//       account switch
//       {
//           { IsFrozen: true } => Result<Account, WithdrawError>.Err(WithdrawError.AccountFrozen),
//           _ when amount > account.Balance => Result<Account, WithdrawError>.Err(WithdrawError.InsufficientFunds),
//           _ => Result<Account, WithdrawError>.Ok(account.Debit(amount)),
//       };
//
//   var result = Withdraw(account, amount);
//   if (!result.IsOk) return Problem(MapToStatusCode(result.Error)); // compiler-visible branch
//   Persist(result.Value);
//
//   // or, via Match:
//   return Withdraw(account, amount).Match(
//       onOk: updated => Results.Ok(updated.ToDto()),
//       onErr: error => Results.Problem(MapToStatusCode(error)));
