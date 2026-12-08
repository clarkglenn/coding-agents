// Model each state and its payload as a separate record. C# 12/13 type
// switches require a fallback even when all known cases are listed.

namespace YourApp.Common;

public sealed record User(string Id, string Name);

public abstract record FetchState<T>
{
    public sealed record Idle : FetchState<T>;
    public sealed record Loading : FetchState<T>;
    public sealed record Success(T Data) : FetchState<T>;
    public sealed record Failed(Exception Error) : FetchState<T>;

    private FetchState() { }
}

public static class FetchState
{
    public static string Describe<T>(this FetchState<T> state) => state switch
    {
        FetchState<T>.Idle => "Not started",
        FetchState<T>.Loading => "Loading…",
        FetchState<T>.Success s => $"Loaded {s.Data}",          // .Data exists only here
        FetchState<T>.Failed f => $"Failed: {f.Error.Message}", // .Error exists only here
        _ => throw new ArgumentOutOfRangeException(nameof(state)),
    };

    public static FetchState<TOut> Map<TIn, TOut>(this FetchState<TIn> state, Func<TIn, TOut> map) => state switch
    {
        FetchState<TIn>.Idle => new FetchState<TOut>.Idle(),
        FetchState<TIn>.Loading => new FetchState<TOut>.Loading(),
        FetchState<TIn>.Success s => new FetchState<TOut>.Success(map(s.Data)),
        FetchState<TIn>.Failed f => new FetchState<TOut>.Failed(f.Error),
        _ => throw new ArgumentOutOfRangeException(nameof(state)),
    };
}

// --- Usage -----------------------------------------------------------------
//
//   FetchState<User> state = new FetchState<User>.Idle();
//   state = new FetchState<User>.Loading();
//   state = new FetchState<User>.Success(new User("u1", "Ada"));
//   state.Describe();  // "Loaded User { Id = u1, Name = Ada }"
//
//   FetchState<string> names = state.Map(u => u.Name);
//
//   // var bad = new FetchState<User>.Success();        // ❌ compile error: missing Data
//   // class Other<T> : FetchState<T> { }               // ❌ compile error: base ctor is private
