# CORS — correct allowlist pattern

The only safe credentialed CORS is an **exact-match allowlist**. `*` with
credentials is browser-rejected, and ASP.NET Core *throws* at startup if a
policy combines `AllowAnyOrigin()` with `AllowCredentials()` — but
`SetIsOriginAllowed(_ => true)` plus `AllowCredentials()` reintroduces the
exact same hole without throwing. Substring/`EndsWith`/regex matches are how
`evil-example.com` and `example.com.attacker.io` get in — use an exact
`HashSet<string>` comparison.

```csharp
private static readonly HashSet<string> AllowedOrigins = new(StringComparer.Ordinal)
{
    "https://app.example.com",
    "https://admin.example.com",
};

builder.Services.AddCors(options =>
{
    options.AddPolicy("default", policy => policy
        .SetIsOriginAllowed(origin => AllowedOrigins.Contains(origin)) // exact match only
        .AllowCredentials()
        .WithMethods("GET", "POST", "PUT", "DELETE")
        .WithHeaders("Content-Type", "Authorization"));
});

// app.UseCors("default"); — after UseRouting, before UseAuthorization/endpoints
```

If the allowlist is a fixed literal set, `WithOrigins("https://app.example.com",
"https://admin.example.com").AllowCredentials()` is equivalent and simpler
— reach for `SetIsOriginAllowed` only when the allowlist is loaded from
configuration at runtime, and keep the comparison exact (`Contains` on a
`HashSet`, never `StartsWith`/`EndsWith`/regex).

ASP.NET Core's CORS middleware adds `Vary: Origin` and echoes the matched
origin back in `Access-Control-Allow-Origin` automatically once the policy
isn't a static `*` — no manual header manipulation needed for either.

## Rules

- Public, credential-free, read-only API → `.AllowAnyOrigin()` is
  acceptable, and then **never** `.AllowCredentials()` on the same policy —
  ASP.NET Core throws if you try, which is a safety net, not a substitute
  for getting this right by design.
- Credentialed API → exact-match allowlist only (`WithOrigins(...)` or
  `SetIsOriginAllowed` against a closed `HashSet`), plus
  `.AllowCredentials()`.
- `null` origin (sandboxed iframe, `file://`, some redirects) is **not**
  trusted — a `SetIsOriginAllowed` predicate must return `false` for a
  `null`/empty origin, never `true`.
- Preflight (`OPTIONS`) is handled by the same policy automatically when
  `UseCors(...)` is positioned correctly (after `UseRouting`, before
  `UseAuthorization` and endpoint execution) — don't add a separate, more
  permissive handler for `OPTIONS`.
- CORS controls who can *read cross-origin responses in a browser*. It is
  **not** authn/authz and not CSRF defense — those are still required
  (SKILL.md rules 1 and 7).
