// Boundary input-validation pattern.
//
// Rule: external input is bound to a typed DTO at the boundary, never an
// EF entity, and never read raw past this point. The DTO's property set is
// an allowlist — this is also the mass-assignment fix (backend.md
// §mass-assignment). Read the bound DTO only; never the raw request again.

using System.ComponentModel.DataAnnotations;

namespace YourApp.Api.Profiles;

// 1. One DTO per input shape. List exactly the fields the server accepts.
//    Constrain types/lengths/ranges tightly. Privilege fields (Role,
//    OwnerId, Balance, IsAdmin) are deliberately ABSENT — they are set by
//    server logic, never bindable from input.
public sealed record UpdateProfileRequest
{
    [Required, StringLength(80, MinimumLength = 1)]
    public required string Name { get; init; }

    [StringLength(500)]
    public string? Bio { get; init; }
}

// 2. Validate at the boundary.
//
//    Controllers with [ApiController]: DataAnnotations validation runs
//    automatically — an invalid UpdateProfileRequest never reaches the
//    action body; ASP.NET Core returns 400 with a ValidationProblemDetails
//    body.
//
//    Minimal APIs do NOT validate DataAnnotations automatically — add an
//    endpoint filter:
public sealed class ValidationFilter<T> : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(
        EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var arg = context.Arguments.OfType<T>().Single()!;
        var results = new List<ValidationResult>();
        if (!Validator.TryValidateObject(arg, new ValidationContext(arg), results, validateAllProperties: true))
            return Results.ValidationProblem(results.ToDictionary(
                r => r.MemberNames.FirstOrDefault() ?? string.Empty,
                r => new[] { r.ErrorMessage ?? string.Empty }));

        return await next(context);
    }
}

// app.MapPut("/api/profile", UpdateProfile)
//    .AddEndpointFilter<ValidationFilter<UpdateProfileRequest>>()
//    .RequireAuthorization();

// 3. Use the bound DTO only; assign explicit fields onto an entity scoped
//    to the authenticated principal — never a request-supplied id.
//
//   var profile = await db.Profiles.FirstAsync(p => p.UserId == user.GetUserId());
//   profile.Name = req.Name;        // explicit field-by-field assignment,
//   profile.Bio = req.Bio;          // not Update(req) / TryUpdateModel with
//                                    // no property list (mass assignment)
//   await db.SaveChangesAsync();
//
// FluentValidation is the framework-native equivalent for complex/
// cross-field rules (same allowlist principle): register via
// AddValidatorsFromAssembly, with the MVC integration package for automatic
// [ApiController] validation, or an endpoint filter for Minimal APIs.
//
// Route/query ids bound as `int id` already constrain type — a non-numeric
// value is a 400 before the handler runs. For a `string` value used to
// select behavior (status, sort field), constrain it against an explicit
// allowlist (an enum, or a fixed Dictionary key set) so operator/type
// confusion can't reach a query (efcore.md, dynamic LINQ).
