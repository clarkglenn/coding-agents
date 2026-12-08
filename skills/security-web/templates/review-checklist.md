# Web security review checklist

Run before sign-off. For each item: pass / finding (→ `templates/finding.md`)
/ N/A-with-reason. Skipping an item silently is not allowed.

## Attack surface mapped
- [ ] Every Minimal API route, Controller action, Razor Page handler,
      Blazor circuit/`[JSInvokable]` method, SignalR hub, Azure Function
      trigger, file upload, outbound `HttpClient` call, and any config
      reaching a Blazor WASM bundle enumerated.

## AuthN / AuthZ (rule 1)
- [ ] Every state-changing / data-returning handler has `[Authorize]` or
      `RequireAuthorization()`.
- [ ] Every id/slug/path from the request is authorized at the **object**
      level (ownership/tenant in the query or `IAuthorizationService` with
      the loaded resource).
- [ ] Role/permission checks are server-side, not just a Blazor
      `[Authorize]`/`AuthorizeView` on a component.
- [ ] No authz that lives *only* in middleware ordering / route metadata /
      client-side guard.
- [ ] Sessions: regenerated on login; cookies `HttpOnly`+`Secure`+
      `SameSite`; JWT `ValidAlgorithms` pinned, signing key server-side &
      non-empty.

## Input & output (rules 2, 4)
- [ ] External input bound to a validated DTO at the boundary (no raw
      `IFormCollection`/`JsonElement` reads, no entity used as a request
      type).
- [ ] No mass assignment/overposting (`[FromBody]` entity + `.Update()`,
      `TryUpdateModelAsync` with no property list).
- [ ] Output contextually encoded; no `Html.Raw`/`MarkupString`/
      `[AllowHtml]`/`innerHTML`/`eval` on request-derived data without a
      traced sanitizer.
- [ ] SQL/command/dynamic-LINQ: parameterized/structured
      (`FromSqlInterpolated`, Dapper params, `ProcessStartInfo.ArgumentList`),
      no concatenation, no shell string, dynamic field names allowlisted.

## Network & data egress (rules 3, 5)
- [ ] No secret in a Blazor WASM bundle / `appsettings*.json` /
      `PersistentComponentState` / repo.
- [ ] Server data projected to DTOs (no EF entities serialized directly to
      the client).
- [ ] Outbound user-influenced URLs (`HttpClient`): scheme+host allowlist,
      connection to an approved IP, redirects handled (SSRF).
- [ ] CORS exact-match allowlist (no `AllowAnyOrigin`+credentials, no
      `SetIsOriginAllowed(_ => true)`).

## Hardening (rules 6, 7, 9)
- [ ] Security headers + CSP set (`templates/security-headers.md`); Blazor
      WASM CSP scoped to routes that actually serve it.
- [ ] CSRF/antiforgery on cookie-auth state changes —
      `[ValidateAntiForgeryToken]` for Controllers/Razor Pages,
      `IAntiforgery.ValidateRequestAsync` wired for Minimal APIs.
- [ ] Body size limits, `AddRateLimiter` policies on auth/OTP/expensive
      routes.
- [ ] File upload: generated names, path-confined, type-by-content, size
      cap, served safely.
- [ ] Errors fail closed via `UseExceptionHandler`/`ProblemDetails`;
      `UseDeveloperExceptionPage` only behind `IsDevelopment()`.
- [ ] NuGet dependencies: `packages.lock.json` committed, `dotnet list
      package --vulnerable` clean; new deps sane.

## Framework pass
- [ ] Ran the matching
      `references/{aspnetcore,blazor,efcore,azure-functions}.md` triage
      table against the diff.

## Output
- [ ] Findings reported in `templates/finding.md` format with severity +
      concrete exploit + minimal fix. Observations labeled as such.
