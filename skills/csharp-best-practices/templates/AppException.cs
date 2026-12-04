// Typed exception hierarchy for UNEXPECTED faults — programmer errors,
// broken invariants, infrastructure failures. Expected/recoverable failures
// (validation, not-found, ...) should be a Result<T, TError> return value
// instead (templates/Result.cs) — see references/idioms.md §7/§8.
//
// - One base class so `catch (AppException ex)` narrows everything from
//   this app in a single clause.
// - A stable string `Code` for programmatic handling (don't switch on
//   `Message` — that's human text and will change).
// - `Data` carries structured context for logging (e.g. Serilog destructures
//   it) — never secrets/PII.
// - `ToString()` per the project rule: a short, greppable one-liner.

namespace YourApp.Common;

public abstract class AppException(string code, string message, Exception? innerException = null)
    : Exception(message, innerException)
{
    public string Code { get; } = code;

    /// <summary>Short, single-line, greppable. Full structured context lives in
    /// <see cref="Exception.Data"/>, surfaced separately by the logger.</summary>
    public override string ToString() => $"{GetType().Name}[{Code}]: {Message}";
}

// --- Concrete subclasses (map cleanly to e.g. HTTP status at the edge) ----

public sealed class ValidationException : AppException
{
    public ValidationException(string message, IReadOnlyDictionary<string, object?>? context = null)
        : base("VALIDATION", message)
    {
        if (context is null) return;
        foreach (var (key, value) in context) Data[key] = value;
    }
}

public sealed class NotFoundException : AppException
{
    public NotFoundException(string resourceName, string id)
        : base("NOT_FOUND", $"{resourceName} '{id}' not found")
    {
        Data["resource"] = resourceName;
        Data["id"] = id;
    }
}

public sealed class ConflictException(string message, Exception? innerException = null)
    : AppException("CONFLICT", message, innerException);

// --- Usage ----------------------------------------------------------------
//
//   try
//   {
//       await repository.SaveAsync(order, cancellationToken);
//   }
//   catch (DbUpdateConcurrencyException ex)
//   {
//       throw new ConflictException("order was modified concurrently", ex);
//   }
//
//   // at the edge (e.g. an ASP.NET Core exception-handling middleware):
//   catch (AppException ex)
//   {
//       logger.LogWarning(ex, "request failed: {Code}", ex.Code);
//       return Results.Problem(statusCode: StatusCodeFor(ex.Code), title: ex.Message, extensions: ex.Data...);
//   }
//   catch (Exception ex)
//   {
//       logger.LogError(ex, "unhandled exception");
//       throw; // unrecognized fault — don't swallow it
//   }
