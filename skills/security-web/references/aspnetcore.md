# ASP.NET Core — Minimal APIs, Controllers, Razor Pages

Every Minimal API route, Controller action, and Razor Page handler method is
a directly internet-reachable endpoint the moment it's mapped — there is no
implicit "internal" tier. The framework's conveniences (automatic model
binding, `[ApiController]` validation, antiforgery on Razor forms) cover a
lot, but each has an edge where it stops applying silently.

## Minimal APIs and Controllers are the same trust boundary

```csharp
// Both of these are equally public, equally need authn/authz/validation:
app.MapPost("/api/orders", CreateOrder).RequireAuthorization();

[ApiController]
[Route("api/orders")]
public class OrdersController : ControllerBase
{
    [HttpPost, Authorize]
    public async Task<IActionResult> Create(CreateOrderRequest req) { ... }
}
```

The difference is purely ergonomic (filters/attributes vs. lambdas +
extension methods). A review finding that applies to one applies to the
other — don't assume Minimal APIs are "less exposed" because there's less
ceremony, or that Controllers are "safer by default" because of
`[ApiController]`.

## Model binding & validation

- **`[ApiController]`** automatically returns `400` on model-validation
  failure (DataAnnotations) *before* the action body runs — this is real
  protection, but only for the attributes you put on the DTO
  (`[Required]`, `[MaxLength]`, `[Range]`, custom `IValidatableObject`).
  An action parameter with no validation attributes accepts anything that
  binds.
- **Minimal APIs do not get automatic `[ApiController]`-style validation.**
  `app.MapPost("/orders", (CreateOrderRequest req) => ...)` binds the JSON
  body but does not run DataAnnotations validation unless you add it
  (an endpoint filter calling `Validator.TryValidateObject`, or
  FluentValidation's `AddValidatorsFromAssembly` + a filter). Treat a Minimal
  API DTO with `[Required]`/`[Range]` attributes and no validation filter as
  decorative.
- **`[FromQuery]`/`[FromRoute]` numeric/id parameters** — binding failure for
  a non-numeric value into `int id` produces a `400` automatically; this is
  not a place attackers usually get traction, but a `string id` used
  directly in a query (§injection in `backend.md`) is.
- See `templates/input-validation.cs` for the DTO + validation pattern, and
  `references/backend.md` §mass-assignment for why the DTO must be a
  deliberate allowlist, not the EF entity.

## Antiforgery

- **Controllers/Razor Pages**: `[ValidateAntiForgeryToken]` (or
  `[AutoValidateAntiforgeryToken]` applied globally) checks the
  `__RequestVerificationToken` for cookie-authenticated POST/PUT/
  DELETE/PATCH. Razor Pages' `<form method="post">` with `asp-page-handler`
  emits the token automatically via the tag helpers — removing the tag
  helpers (`@addTagHelper` not imported, or a hand-written `<form>` without
  them) silently drops the token too.
- **Minimal APIs**: there is **no automatic antiforgery validation**. If a
  Minimal API endpoint is reachable via a cookie-authenticated browser
  session and performs a state change, register `AddAntiforgery()` and
  validate explicitly:

  ```csharp
  builder.Services.AddAntiforgery();

  app.MapPost("/api/orders", async (HttpContext ctx, IAntiforgery antiforgery, CreateOrderRequest req) =>
  {
      await antiforgery.ValidateRequestAsync(ctx); // throws on missing/invalid token
      // ...
  }).RequireAuthorization();
  ```

  An endpoint filter applied to a route group is the usual way to avoid
  repeating this per-route.
- **Bearer-token APIs** (no cookie ever sent for auth — `Authorization:
  Bearer <jwt>` only) are exempt from CSRF/antiforgery by construction: a
  cross-site form post can't attach an `Authorization` header. Confirm the
  endpoint truly never accepts the credential via cookie before treating a
  missing antiforgery check as fine.

## Configuration & secrets

- **User Secrets** (`dotnet user-secrets set "ConnectionStrings:AppDb"
  "..."`) for local development — stored outside the repo, under the user
  profile. `appsettings.Development.json` checked into source control with
  a real connection string/API key is a finding even for "just dev"
  credentials (dev databases get reused, dev keys get promoted).
- **`appsettings.json`** committed to the repo should contain no secrets at
  all — placeholders/structure only. Real values come from environment
  variables, User Secrets, or a managed store (`AddAzureKeyVault`,
  AWS Secrets Manager via a provider) layered on top via the standard
  `IConfiguration` provider chain.
- **Configuration precedence** — later providers override earlier ones
  (`appsettings.json` → `appsettings.{Environment}.json` → User Secrets →
  environment variables → command line by default). A secret meant to
  override a placeholder must be in a provider that runs *after* the file
  containing the placeholder.
- **Blazor WASM / `.Client` projects** — see `references/frontend.md`
  §secrets and `references/blazor.md`: none of the above applies the same
  way, because the WASM project's configuration ships to the browser.

## Middleware ordering

Order matters and a wrong order can silently disable a control:

```csharp
app.UseHttpsRedirection();
app.UseStaticFiles();

app.UseRouting();

app.UseCors("default");          // before auth: CORS preflight doesn't carry credentials
app.UseAuthentication();         // establishes User
app.UseAuthorization();          // enforces [Authorize] — must be after authentication
app.UseAntiforgery();            // after auth, before endpoints that need it

app.MapControllers();
app.MapRazorPages();
```

- **`UseAuthorization()` before `MapControllers()`/endpoint mapping** —
  placing authorization middleware after endpoint mapping (or omitting it
  entirely and relying solely on `[Authorize]` attributes without the
  middleware registered) means `[Authorize]` has no effect; the request
  reaches the handler regardless.
- **Custom middleware that short-circuits (`return`) before
  `UseAuthentication`/`UseAuthorization`** — a logging/diagnostics
  middleware placed first that handles certain paths and returns can
  accidentally bypass auth for those paths if it doesn't call
  `await next()`.

## Caching authenticated responses

`[OutputCache]`/`ResponseCache`/`Cache-Control` headers on an endpoint that
returns per-user data, without varying the cache key by user/auth state, can
serve user A's response to user B. If output caching is enabled for an
`[Authorize]`d endpoint, verify `VaryByHeader`/a custom `VaryByValue`
includes something that differs per principal (e.g. a claim-derived key), or
exclude authenticated routes from the cache policy entirely. Default
`Cache-Control: no-store` for authenticated responses (SKILL.md rule 6) is
the safer baseline.

## Reverse proxy / YARP rewrites as SSRF

If the app uses YARP or `IHttpProxy` to forward requests to a backend whose
target is influenced by request data (a path segment, header, or query value
selecting the destination), that's the same SSRF shape as
`references/backend.md` §ssrf — the proxy target needs the same
allowlist/private-range checks, not just "the route matched."

## Quick triage table

| You see | Check |
|---|---|
| Minimal API route with a record/DTO parameter | Is there a validation filter, or are `[Required]`/`[Range]` decorative? |
| `[ApiController]` action with no DataAnnotations on the DTO | Validation is effectively absent |
| Cookie-authenticated POST/PUT/DELETE Minimal API | `IAntiforgery.ValidateRequestAsync` wired? |
| Razor Page `<form>` not using tag helpers | Antiforgery token present? |
| Secret-looking value in `appsettings*.json` | User Secrets/Key Vault/env instead? |
| Custom middleware registered before `UseAuthentication`/`UseAuthorization` | Does it ever short-circuit without `next()`? |
| `[OutputCache]`/`ResponseCache` on an `[Authorize]`d endpoint | Cache key varies per principal, or excluded? |
| YARP/reverse-proxy target derived from request data | §ssrf allowlist applied to the proxy target |
