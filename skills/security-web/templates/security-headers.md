# Secure response headers & cookie flags — target state

Recommend these defaults; a per-route relaxation must carry a comment
saying why. Tighten CSP to your actual sources — a CSP with
`unsafe-inline`/`unsafe-eval` (or `*`) is barely a CSP; flag it. Blazor
WebAssembly needs `wasm-unsafe-eval` in `script-src` for the Mono/WASM
runtime itself — that's a narrow, expected exception, not a sign of a weak
policy.

## The header set

| Header | Value (baseline) | Why |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'` (add nonces/hashes, not `unsafe-inline`; Blazor WASM additionally needs `wasm-unsafe-eval`) | XSS mitigation, anti-framing |
| `X-Content-Type-Options` | `nosniff` | stop MIME sniffing |
| `X-Frame-Options` | `DENY` | legacy clickjacking (CSP `frame-ancestors` is primary) |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` | HTTPS only (HTTPS sites only) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | limit referrer leakage |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` (deny unused) | reduce feature surface |
| `Cache-Control` (authed responses) | `no-store` | don't cache per-user data |

## Cookie flags (session/auth cookies)

```csharp
options.Cookie.HttpOnly = true;                            // JS can't read it (limits XSS token theft)
options.Cookie.SecurePolicy = CookieSecurePolicy.Always;   // HTTPS only
options.Cookie.SameSite = SameSiteMode.Lax;                // Lax minimum; None requires Secure + a written cross-site reason
options.Cookie.Name = "__Host-session";                    // __Host- prefix: no Domain, Path=/, Secure — for session cookies where possible
options.ExpireTimeSpan = TimeSpan.FromHours(8);            // sane Max-Age, set deliberately
```

Equivalent raw header:

```
Set-Cookie: __Host-session=…; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=28800
```

## ASP.NET Core middleware

No built-in middleware sets the full header set — add it explicitly, early
in the pipeline (before `UseStaticFiles`/endpoint mapping so it applies to
every response):

```csharp
app.Use(async (context, next) =>
{
    context.Response.Headers.Append("X-Content-Type-Options", "nosniff");
    context.Response.Headers.Append("X-Frame-Options", "DENY");
    context.Response.Headers.Append("Referrer-Policy", "strict-origin-when-cross-origin");
    context.Response.Headers.Append("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    context.Response.Headers.Append("Content-Security-Policy",
        "default-src 'self'; object-src 'none'; base-uri 'none'; " +
        "frame-ancestors 'none'; script-src 'self'");
    await next();
});

app.UseHsts(); // adds Strict-Transport-Security; UseHsts is HTTPS-only by design
```

A per-request CSP nonce (for `script-src 'self' 'nonce-...'` instead of a
broad `'self'`) is generated in the same middleware, stored in
`HttpContext.Items`, and read by layouts/components when emitting
`<script nonce="...">` tags.

## Blazor-specific CSP notes

- **Blazor WebAssembly** must allow `wasm-unsafe-eval` in `script-src` for
  the Mono/WASM runtime to JIT — `script-src 'self' wasm-unsafe-eval`. This
  is a known, narrow requirement, not a sign the policy is too loose; don't
  widen `script-src` further "to make Blazor work" once `wasm-unsafe-eval`
  alone resolves the violation.
- **Blazor Server**'s SignalR circuit connects over `wss:`/`ws:` —
  `connect-src` needs to include the app's own origin for the circuit to
  establish. Omitting `connect-src` (falling back to `default-src 'self'`)
  is fine; an explicit `connect-src` that doesn't include `'self'` will
  silently break the circuit — and is also worth flagging if it's *too*
  broad.
- **`@code` blocks and CSS isolation (`.razor.css`)** compile to regular
  C#/scoped stylesheet links, not inline `<script>`/`<style>` tags — they
  don't require `unsafe-inline`.

## What to flag

- `unsafe-inline`/`unsafe-eval` in `script-src` with no nonce/hash strategy.
- `wasm-unsafe-eval` present on a route that serves **no** Blazor WASM
  content — an unnecessary widening of the policy.
- Missing `frame-ancestors` on any page that performs a sensitive action via
  a simple click.
- Auth cookie missing any of `HttpOnly`/`Secure`/`SameSite`, or
  `SameSite=None` with no documented cross-site reason.
- `Cache-Control` absent, or `public`/`max-age=...`, on a response
  containing per-user data.
