// Discriminated (tagged) union — make illegal states unrepresentable.
// idioms.md §3 (the union) + §5 (exhaustiveness).
//
// Instead of one type with optional IsLoading/Data/Error fields (where
// IsLoading: true, Data: set, Error: set is "valid" by the type system),
// each state is its own sealed record. A `switch` expression with NO `_`
// arm gives a compile ERROR (CS8509) — promoted to a build error by
// TreatWarningsAsErrors in Directory.Build.props — if a new case is added
// and a handler isn't updated.

namespace YourApp.Common;

public sealed record User(string Id, string Name);

public abstract record FetchState<T>
{
    public sealed record Idle : FetchState<T>;
    public sealed record Loading : FetchState<T>;
    public sealed record Success(T Data) : FetchState<T>;
    public sealed record Failed(Exception Error) : FetchState<T>;

    // Private constructor: only the nested records above can derive from
    // FetchState<T>, so the hierarchy is closed for exhaustiveness purposes.
    private FetchState() { }
}

public static class FetchState
{
    /// `switch` returning a value: every arm must produce `string`, and
    /// adding a new FetchState<T> case without a handler is a COMPILE error
    /// (CS8509) at this expression.
    public static string Describe<T>(this FetchState<T> state) => state switch
    {
        FetchState<T>.Idle => "Not started",
        FetchState<T>.Loading => "Loading…",
        FetchState<T>.Success s => $"Loaded {s.Data}",          // .Data exists only here
        FetchState<T>.Failed f => $"Failed: {f.Error.Message}", // .Error exists only here
    };

    /// Transform the success payload while leaving every other state as-is —
    /// the exhaustive `switch` means a new case must be handled here too.
    public static FetchState<TOut> Map<TIn, TOut>(this FetchState<TIn> state, Func<TIn, TOut> map) => state switch
    {
        FetchState<TIn>.Idle => new FetchState<TOut>.Idle(),
        FetchState<TIn>.Loading => new FetchState<TOut>.Loading(),
        FetchState<TIn>.Success s => new FetchState<TOut>.Success(map(s.Data)),
        FetchState<TIn>.Failed f => new FetchState<TOut>.Failed(f.Error),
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
