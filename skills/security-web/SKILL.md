---
name: security-web
description: >-
  Web application security review for ASP.NET Core / C# stacks, frontend and
  backend: XSS and output encoding, CSRF/antiforgery, clickjacking, secrets
  leaking into client bundles, authn/authz and IDOR, injection (SQL via EF
  Core/Dapper/ADO.NET, command, LDAP), SSRF, mass assignment/overposting,
  insecure deserialization (`BinaryFormatter`), file upload, path traversal,
  security headers and cookie flags, and NuGet dependency/supply-chain risk.
  Includes targeted rules for ASP.NET Core (Minimal APIs, Controllers, Razor
  Pages, model binding, antiforgery, configuration/secrets), Blazor (Server
  circuit/SignalR vs WebAssembly's fully client-visible bundle, `MarkupString`,
  `IJSRuntime`), EF Core (`FromSqlRaw`/`FromSqlInterpolated`/`ExecuteSqlRaw`/
  `ExecuteSqlInterpolated`, `[Bind]`/DTO overposting), and Azure Functions
  (`AuthorizationLevel`, HTTP triggers, bindings as input). Use when reviewing
  or writing web code for vulnerabilities, triaging a security finding, or
  answering "is this exploitable / how do I fix it" questions. Ships
  secure-default config templates and a finding report format.
---

# Web Application Security Review

Treat every byte that crossed a network boundary as hostile until proven
otherwise, and prove it on the server. The client is an untrusted rendering
surface you do not control. Frameworks add convenience (Minimal APIs, Razor
Pages handlers, Blazor circuits, Azure Functions bindings) that *hides* the
trust boundary — this skill's job is to make the reviewer see the boundary
the framework obscured.

## 🎯 Why: Design for Change

The goal of writing software is to be able to **change it safely**.
Secure-by-default config (CSP, cookie flags, parameterized queries,
authz-at-the-edge) means the next feature ships without re-litigating
the threat model. Every insecure default you accept becomes a foothold
the next change has to step around.

This skill is for *security review and secure implementation*. For general
C# correctness use `csharp-best-practices`; for schema-level integrity use
`sqlserver-dba`. This skill never assumes another layer will catch it.

## How to use this skill (review workflow)

1. **Map the attack surface first.** Identify every trust boundary: Minimal
   API routes, Controller actions, Razor Page handlers, Blazor circuits and
   `[JSInvokable]`/`IJSRuntime` calls, SignalR hubs, file uploads, outbound
   `HttpClient` calls, Azure Function triggers, and any configuration value
   that reaches a Blazor WASM bundle. A vuln you didn't enumerate is a vuln
   you didn't find.
2. **Triage each input against the decision guide** below; open the matching
   `references/*.md` for the exploit, the vulnerable pattern, the fix, and
   the false-positive caveat.
3. **Apply the framework reference** (`references/aspnetcore.md`,
   `blazor.md`, `efcore.md`, `azure-functions.md`) — the generic finding
   almost always has a framework-specific trap or a framework-specific fix.
4. **Report findings in the standard format** (`templates/finding.md`):
   severity, location (`file:line`), a concrete exploit walkthrough, and the
   minimal fix. No exploit path stated → it is an observation, not a
   finding; say which.
5. **Recommend the secure default**, not a bespoke patch. The
   `templates/` configs (CSP, security headers, cookies, CORS) are the
   target state; a one-off escape is a stopgap.

## Severity (how to rank a finding)

| Severity | Bar |
|---|---|
| **Critical** | Unauthenticated RCE, auth bypass, secret/PII mass disclosure, SQLi on a reachable path |
| **High** | Stored XSS, IDOR on sensitive data, SSRF to internal network, privilege escalation, CSRF on a state-changing action |
| **Medium** | Reflected XSS needing interaction, missing security headers with a real impact, weak session handling, verbose error leakage |
| **Low** | Defense-in-depth gaps with no direct exploit, missing hardening, informational |

Rank by *exploitability and blast radius on this codebase*, not by the
generic CVSS of the bug class. State the assumption that makes it that
severity.

## The hard rules (non-negotiable defaults)

1. **All trust decisions happen server-side, per request, per object.**
   Authentication establishes *who*; authorization re-checks *may this
   principal touch this specific resource* on every access, via
   `[Authorize]`/policies and `IAuthorizationService.AuthorizeAsync` with the
   actual resource — not just its presence. A Blazor `[Authorize]` attribute
   on a component, a hidden menu item, or a disabled button is UX, never a
   control. Object-level checks are mandatory — assume every id/slug in a
   request was tampered (IDOR). See `references/backend.md`.

2. **Untrusted data is validated at the boundary and encoded at the sink.**
   Bind external input to a typed DTO with DataAnnotations/FluentValidation;
   never read raw form/query values past the boundary. Razor's `@` encodes
   HTML by default — `Html.Raw`, `MarkupString`, `[AllowHtml]`, and
   `IJSRuntime` interop with request-derived strings are sinks that bypass
   it, and are findings until a vetted sanitizer is proven in the path. See
   `references/frontend.md`, `references/backend.md`.

3. **Secrets never cross to the client.** No connection string, API key, or
   signing key in `wwwroot/`, a Blazor WASM `appsettings.*.json`, the WASM
   host builder's configuration, a prerendered Blazor Server page, or the
   repo. A Blazor WASM app is a fully client-visible SPA — everything in its
   bundle is downloadable and decompilable. Server-side secrets live in User
   Secrets (dev) or a managed store (Key Vault, environment) and are never
   referenced from `.Client`/WASM projects. Treat any secret that ever
   shipped as compromised: the fix is rotation, not deletion. See
   `references/frontend.md`, `references/blazor.md`.

4. **Injection is closed by structure, not by filtering.** EF Core:
   `FromSqlInterpolated`/parameterized `FromSqlRaw` (with `SqlParameter`),
   never string-concatenated SQL; LINQ is safe, dynamic LINQ built from raw
   input is not. Dapper/ADO.NET: parameters via `DynamicParameters`/
   `SqlParameter`, never concatenation. Processes: `ProcessStartInfo` with
   `ArgumentList`, never a shell string. No user-controlled type names into
   reflection/`Activator.CreateInstance`. Denylists and escaping-by-hand are
   findings. See `references/backend.md`, `references/efcore.md`.

5. **Outbound requests to user-influenced URLs are denied by default.**
   SSRF: allowlist host + scheme for any `HttpClient` call built from user
   input, resolve and reject private/link-local/metadata IPs (including
   `169.254.169.254`, the Azure/AWS metadata endpoint), and disable or
   re-validate redirects. "We fetch the URL the user gave us" (webhooks,
   image proxies, link previews) is High until proven constrained. See
   `references/backend.md`.

6. **Cookies and headers carry their security flags or it's a finding.**
   Auth/session cookies (`CookieOptions`, ASP.NET Core Identity, Blazor
   Server's circuit cookie): `HttpOnly`, `Secure`, `SameSite` (Lax min;
   `None` requires a stated cross-site reason), host-scoped, sane expiry.
   Responses: CSP (no `unsafe-inline`/`unsafe-eval`/`wasm-unsafe-eval`
   without justification), `X-Content-Type-Options: nosniff`,
   `frame-ancestors`/`X-Frame-Options`, `UseHsts` on HTTPS. See
   `templates/security-headers.md`.

7. **State-changing requests are CSRF-protected.** Cookie-authenticated
   POST/PUT/DELETE in Controllers and Razor Pages get `[ValidateAntiForgeryToken]`
   / `[AutoValidateAntiforgeryToken]`. Minimal APIs do **not** validate
   antiforgery tokens automatically — any cookie-authenticated mutating
   endpoint must call `IAntiforgery.ValidateRequestAsync` (middleware or
   endpoint filter) explicitly. Blazor `EditForm`/enhanced forms get
   antiforgery via the framework when `AddAntiforgery` is registered — verify
   it is, and that it isn't disabled. Bearer-token APIs that never accept the
   credential from a cookie are exempt.

8. **Framework "magic" endpoints are public endpoints.** A Minimal API
   route, a Razor Page `OnPost...` handler, a Blazor `[JSInvokable]` method
   or SignalR hub method reachable from `IJSRuntime`, an Azure Function HTTP
   trigger — each is an internet-facing handler: it gets explicit authn,
   authz, input validation, and rate limiting regardless of how the
   framework lets you call it from your own UI. The caller is the attacker,
   not your form.

9. **Fail closed and quiet.** On auth/validation failure: deny, log
   server-side with context, return a generic error via
   `UseExceptionHandler`/`ProblemDetails`. `UseDeveloperExceptionPage` is
   gated behind `app.Environment.IsDevelopment()` only. No stack traces, no
   SQL, no internal hostnames, no "user not found vs wrong password" oracles
   in responses.

## Decision guide

| Symptom / what you're reviewing | Where |
|---|---|
| Request data rendered into a Razor view/component | `references/frontend.md` §XSS |
| `Html.Raw`, `MarkupString`, `[AllowHtml]`, `@((MarkupString)...)` | `references/frontend.md` §XSS, framework refs |
| Dynamic LINQ / `Activator.CreateInstance` / reflection from input | `references/backend.md` §injection, `efcore.md` |
| `IJSRuntime.InvokeAsync`/`[JSInvokable]` with request-derived data | `references/frontend.md` §js-interop, `blazor.md` |
| Page can be framed; clickjacking on a sensitive action | `references/frontend.md` §clickjacking |
| Secret/connection string in Blazor WASM bundle, `wwwroot`, `appsettings` | `references/frontend.md` §secrets, `blazor.md` |
| `target="_blank"` without `rel`, open redirect, `Redirect(url)` from input | `references/frontend.md` §navigation |
| Login/session/cookie/ASP.NET Core Identity/JWT handling | `references/backend.md` §auth-sessions |
| An id/slug from the request used to fetch or mutate an entity | `references/backend.md` §authz-idor |
| `FromSqlRaw`/`FromSqlInterpolated`/`ExecuteSqlRaw`/Dapper built from input | `references/backend.md` §injection, `efcore.md` |
| `Process.Start`/`ProcessStartInfo` with a shell or input-built args | `references/backend.md` §injection |
| `HttpClient` fetching a URL/host the user supplied (webhook, image proxy) | `references/backend.md` §ssrf |
| `[Bind]`, `TryUpdateModelAsync`, or a request DTO mapped straight onto an entity | `references/backend.md` §mass-assignment, `efcore.md` |
| File upload (`IFormFile`), download, path/filename from input | `references/backend.md` §files |
| `BinaryFormatter`, `NetDataContractSerializer`, `TypeNameHandling.All/Auto` | `references/backend.md` §deserialization |
| Rate limiting / brute force / enumeration / resource exhaustion | `references/backend.md` §abuse |
| CORS policy, `AllowAnyOrigin` with `AllowCredentials` | `references/backend.md` §cors |
| NuGet dependency risk, lockfile, vulnerable/typosquat package | `references/backend.md` §supply-chain |
| Minimal API / Controller / Razor Page handler, antiforgery, model binding | `references/aspnetcore.md` |
| Blazor Server circuit, Blazor WASM bundle, `MarkupString`, `IJSRuntime`, prerendering | `references/blazor.md` |
| EF Core raw SQL, `[Bind]`/DTO overposting, global query filters as authz | `references/efcore.md` |
| Azure Function HTTP trigger, `AuthorizationLevel`, bindings | `references/azure-functions.md` |

## Reference files

- `references/frontend.md` — browser-side: Razor/Blazor XSS sinks
  (`Html.Raw`, `MarkupString`, `@((MarkupString)...)`), CSP as mitigation,
  DOM clobbering, the `IJSRuntime` interop boundary, clickjacking, tabnabbing,
  open redirect, secrets in the Blazor WASM bundle, client storage,
  third-party scripts.
- `references/backend.md` — server-side: ASP.NET Core Identity/session/JWT,
  authz/IDOR (`[Authorize]`, `IAuthorizationService`, resource-based authz),
  injection (SQL via EF Core/Dapper/ADO.NET, command), SSRF (`HttpClient`),
  mass assignment/overposting, deserialization (`BinaryFormatter`), file
  handling/path traversal (`IFormFile`), CORS, rate limiting
  (`AddRateLimiter`), error handling (`UseExceptionHandler`/`ProblemDetails`),
  NuGet supply chain.
- `references/aspnetcore.md` — Minimal APIs and Controllers as the trust
  boundary, model binding/validation (DataAnnotations/FluentValidation),
  antiforgery (`[ValidateAntiForgeryToken]`/`IAntiforgery`), configuration
  and secrets (User Secrets/Key Vault/environment), middleware ordering,
  Razor Page handler methods.
- `references/blazor.md` — Blazor Server (SignalR circuit, per-component
  `[Authorize]`, `AuthenticationStateProvider`, server-held state) vs Blazor
  WASM (fully client-visible bundle, no secrets, client-side authz is UX
  only), `MarkupString` XSS, `IJSRuntime` interop, prerendering leaks.
- `references/efcore.md` — EF Core injection specifics (`FromSqlRaw`/
  `FromSqlInterpolated`/`ExecuteSqlRaw`/`ExecuteSqlInterpolated`), binding
  request bodies onto tracked entities (mass assignment/overposting), global
  query filters as a (non-)authorization mechanism.
- `references/azure-functions.md` — HTTP-triggered Azure Functions:
  `AuthorizationLevel` (anonymous/function/admin) is not authn/authz,
  bindings as untrusted input, Durable Functions orchestration input,
  `local.settings.json`/Function app secrets.

## Templates (recommend these as the target state)

| File | Use |
|---|---|
| `templates/finding.md` | The report format every finding must follow |
| `templates/security-headers.md` | CSP + headers + cookie flags for ASP.NET Core/Blazor |
| `templates/cors.md` | Correct origin-allowlist `AddCors`/`UseCors` policy (not `*`) |
| `templates/input-validation.cs` | Boundary DTO/validation pattern (DataAnnotations/FluentValidation) |
| `templates/review-checklist.md` | The pass to run before sign-off |

## What this skill will not do

- Bless input *sanitization by denylist/regex* as an injection or XSS fix.
  Structure (parameterized SQL, Razor's default encoding, a vetted HTML
  sanitizer) only.
- Bless client-side-only authorization, validation, or "security by
  obscurity" — a Blazor `[Authorize]` on a component, a hidden route, or a
  disabled button with no server-side `IAuthorizationService` check.
- Bless `Html.Raw`/`MarkupString`/`[AllowHtml]` on request-derived data
  without a named, vetted HTML sanitizer in the proven path.
- Bless `AllowAnyOrigin()` together with `AllowCredentials()`, or reflecting
  `Origin` without an allowlist.
- Bless `BinaryFormatter`, `NetDataContractSerializer`, `ObjectStateFormatter`,
  or `TypeNameHandling.All`/`Auto` on untrusted data — all are
  obsolete/dangerous deserialization.
- Bless a custom crypto/JWT/hash/CSRF implementation where ASP.NET Core
  Identity, `Microsoft.AspNetCore.Antiforgery`, or
  `Microsoft.AspNetCore.Authentication.JwtBearer` already exist.
- Downgrade a finding to "won't fix" inside this skill — it reports
  severity and the fix; the human owns acceptance.
