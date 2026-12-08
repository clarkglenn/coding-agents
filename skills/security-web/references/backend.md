# Backend / Server-Side — full reference

Each section: **threat**, a **vulnerable** pattern, the **fix**, **review
notes**, **false positives**. The server is the only place trust decisions
are real. Every handler is internet-facing regardless of which UI you
expected to call it — Minimal API routes, Controller actions, Razor Page
handlers, `[JSInvokable]` methods, and Azure Function triggers all qualify.

## §auth-sessions — authentication, sessions, JWTs

**Threat:** weak password storage, forgeable/unsigned tokens, session
fixation, cookies readable by JS or sent cross-site.

- **Password storage** — use ASP.NET Core Identity's `PasswordHasher<TUser>`
  (PBKDF2-HMAC-SHA256 by default, configurable iteration count) or
  `Microsoft.AspNetCore.Cryptography.KeyDerivation` directly. A hand-rolled
  `SHA256(password + salt)` is a finding regardless of how "strong" the hash
  function is — it has no work factor.
- **JWT validation** — pin the algorithm:

  ```csharp
  // VULNERABLE — accepts whatever alg the token claims, including "none"
  options.TokenValidationParameters = new TokenValidationParameters
  {
      ValidateIssuerSigningKey = true,
      IssuerSigningKey = key,
  };

  // FIXED — explicit allowlist of algorithms
  options.TokenValidationParameters = new TokenValidationParameters
  {
      ValidateIssuerSigningKey = true,
      IssuerSigningKey = key,
      ValidAlgorithms = new[] { SecurityAlgorithms.HmacSha256 },
      ValidateIssuer = true,
      ValidIssuer = expectedIssuer,
      ValidateAudience = true,
      ValidAudience = expectedAudience,
  };
  ```

  A symmetric (`Hmac*`) signing key must be server-side only and non-trivial
  (≥256 bits, from config/Key Vault, never a literal in source).
- **Session/cookie auth** — `CookieAuthenticationOptions`:
  `Cookie.HttpOnly = true` (default, verify not overridden),
  `Cookie.SecurePolicy = CookieSecurePolicy.Always`,
  `Cookie.SameSite = SameSiteMode.Lax` (or `Strict` for high-sensitivity
  apps), and `ExpireTimeSpan` set deliberately (not `TimeSpan.MaxValue`).
  Regenerate the session (sign out and re-issue, or call
  `RefreshSignInAsync`) on privilege change (login, password reset, role
  change) to prevent session fixation.
- **Blazor Server** — the SignalR circuit *is* the session for the duration
  of a connection. `AuthenticationStateProvider` is evaluated once per
  circuit unless you explicitly re-check; a long-lived circuit for a user
  whose roles changed mid-session can act on stale authorization data. For
  sensitive actions, re-validate via `IAuthorizationService` at the moment of
  the action, not just at component init.

**False positive:** a `Cookie.SameSite = SameSiteMode.None` with
`Cookie.SecurePolicy = CookieSecurePolicy.Always` and a code comment
explaining the legitimate cross-site use (e.g. an embedded widget) is not
automatically a finding — but it is a finding if there's no CSRF mitigation
to go with it (see §cors and SKILL.md rule 7).

## §authz-idor — authorization & insecure direct object references

**Threat:** authentication confirms *who*; it says nothing about *which
records* they may touch. An id/slug/path segment from the request used to
load or mutate a record, without checking ownership, is IDOR.

```csharp
// VULNERABLE — any authenticated user can read any invoice by guessing the id
[Authorize]
[HttpGet("invoices/{id}")]
public async Task<IActionResult> GetInvoice(int id)
{
    var invoice = await _db.Invoices.FindAsync(id);
    if (invoice is null) return NotFound();
    return Ok(invoice);
}
```

```csharp
// FIXED — scope the query to the authenticated principal
[Authorize]
[HttpGet("invoices/{id}")]
public async Task<IActionResult> GetInvoice(int id)
{
    var userId = User.GetUserId(); // your ClaimsPrincipal extension
    var invoice = await _db.Invoices
        .FirstOrDefaultAsync(i => i.Id == id && i.OwnerId == userId);
    if (invoice is null) return NotFound(); // same response as "not yours"
    return Ok(invoice);
}
```

- **Policy-based authorization** for anything beyond "is the owner":
  `services.AddAuthorization(o => o.AddPolicy("CanEditInvoice", p =>
  p.RequireAssertion(...)))`, evaluated via
  `await _authorizationService.AuthorizeAsync(User, invoice, "CanEditInvoice")`.
  This is **resource-based authorization** — the policy receives the loaded
  entity, not just the principal, so it can check `invoice.TenantId ==
  user.TenantId`.
- **`[Authorize(Roles = "Admin")]`** alone is role-based, not object-level —
  an admin endpoint that takes an `orgId` still needs to check the admin's
  own tenant if admins are tenant-scoped.
- **Don't leak existence via status codes** — return `404 NotFound` for both
  "doesn't exist" and "exists but isn't yours". A `403 Forbidden` on an
  owned-resource check confirms the resource exists to an attacker probing
  ids.
- **Blazor**: a component-level `[Authorize]` or `AuthorizeView` controls
  *rendering*, not data access. If `OnInitializedAsync` calls
  `_service.GetInvoiceAsync(Id)` directly against a repository, that
  repository call needs the same ownership check as an API controller would
  — the component attribute alone does nothing once you're past
  authentication.

**False positive:** an endpoint scoped entirely by the authenticated
principal's own id (`GetMyProfile()` reading `User.GetUserId()`, no id from
the request at all) has no IDOR surface — there's no attacker-controlled
identifier to check.

## §injection — SQL, command, dynamic LINQ

**Threat:** attacker-controlled data interpreted as code/query structure
instead of data.

**SQL via EF Core:**

```csharp
// VULNERABLE — string interpolation becomes raw SQL text
var users = await _db.Users
    .FromSqlRaw($"SELECT * FROM users WHERE last_name = '{lastName}'")
    .ToListAsync();

// FIXED — FromSqlInterpolated parameterizes the {lastName} hole
var users = await _db.Users
    .FromSqlInterpolated($"SELECT * FROM users WHERE last_name = {lastName}")
    .ToListAsync();

// FIXED — FromSqlRaw is safe IF you pass parameters explicitly, never if
// the SQL string itself is built with interpolation/concatenation
var users = await _db.Users
    .FromSqlRaw("SELECT * FROM users WHERE last_name = {0}", lastName)
    .ToListAsync();
```

The same applies to `ExecuteSqlRaw`/`ExecuteSqlInterpolated` for
writes/DDL. Plain LINQ (`_db.Users.Where(u => u.LastName == lastName)`) is
always parameterized by the provider — it is not an injection surface. See
`references/efcore.md` for more EF-specific cases (raw SQL in stored
procedure calls, `ExecuteUpdate`/`ExecuteDelete`).

**SQL via Dapper/ADO.NET:**

```csharp
// VULNERABLE
var sql = $"SELECT * FROM users WHERE email = '{email}'";
var users = await connection.QueryAsync<User>(sql);

// FIXED — parameters object
var users = await connection.QueryAsync<User>(
    "SELECT * FROM users WHERE email = @Email", new { Email = email });
```

**Command injection:**

```csharp
// VULNERABLE — shell interprets metacharacters in fileName
Process.Start("cmd.exe", $"/c convert {fileName} out.png");

// FIXED — argument list, no shell
var psi = new ProcessStartInfo("convert") { UseShellExecute = false };
psi.ArgumentList.Add(fileName);
psi.ArgumentList.Add("out.png");
Process.Start(psi);
```

`UseShellExecute = false` plus `ArgumentList` passes each argument directly
to the process — no shell metacharacter (`;`, `|`, `` ` ``, `$()`) is ever
interpreted. A filename is still a single argument even if it contains
spaces or `;`.

**Dynamic LINQ / reflection:** building an `Expression` tree, a
`System.Linq.Dynamic.Core` query string, or an `Activator.CreateInstance`
type name from request data lets an attacker reference arbitrary
properties/types. Allowlist the set of sortable/filterable fields explicitly
(an enum or `Dictionary<string, Expression<...>>`), never pass the raw field
name into a dynamic expression.

**False positive:** `FromSqlInterpolated`/parameterized `FromSqlRaw`/Dapper
with an anonymous-object parameter set are correct as-is — don't flag
interpolation syntax that EF/Dapper itself turns into parameters.

## §ssrf — server-side request forgery

**Threat:** the server makes an outbound `HttpClient` request to a
URL/host derived from user input (webhooks, link unfurling, image proxies,
"import from URL"). An attacker points it at internal services or cloud
metadata endpoints.

```csharp
// VULNERABLE — fetches whatever URL the user supplies
var resp = await _httpClient.GetAsync(request.ImageUrl);
```

**Fix for known upstream services.** Configure each approved HTTPS hostname
and its permitted destination IP addresses from trusted deployment settings.
Use a dedicated client. The callback below connects to a configured IP directly.
The request URI keeps the hostname for TLS certificate validation and SNI.

```csharp
// destinations is a startup-validated, case-insensitive hostname -> IPAddress[]
// mapping. Configure only approved service addresses. Refresh it when they change.
var handler = new SocketsHttpHandler
{
    AllowAutoRedirect = false,
    UseProxy = false,
    UseCookies = false,
    ConnectCallback = async (context, ct) =>
    {
        var endpoint = context.DnsEndPoint;
        if (endpoint.Port != 443 || !destinations.TryGetValue(endpoint.Host, out var addresses))
            throw new HttpRequestException("Unapproved destination");

        var socket = new Socket(SocketType.Stream, ProtocolType.Tcp);
        try
        {
            await socket.ConnectAsync(addresses, endpoint.Port, ct);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }
};
// Register once and reuse. HTTP/1.1 uses the callback for every new connection.
var client = new HttpClient(handler)
{
    DefaultRequestVersion = HttpVersion.Version11,
    DefaultVersionPolicy = HttpVersionPolicy.RequestVersionExact
};
```

At the request boundary, require an absolute HTTPS URI on port 443, reject
userinfo and check the hostname against the same mapping. Use this dedicated
client with `GetAsync(uri, cancellationToken)`. Treat redirects as terminal
responses. For services with dynamic IPs, resolve inside the connection
callback, apply the deployment's address policy, and connect only to those
approved IPs. Enforce the same destination policy at the egress proxy if
the deployment requires a proxy.

**False positive:** an outbound call to a fixed, hardcoded URL (your own
payment provider, a configured webhook receiver you control) has no SSRF
surface — there's no attacker-controlled destination.

## §mass-assignment — overposting

**Threat:** binding a request body directly onto a tracked entity lets the
client set fields it shouldn't — `IsAdmin`, `OwnerId`, `Balance`,
`Status` — by simply including extra JSON properties.

```csharp
// VULNERABLE — User has IsAdmin, OwnerId, etc.; client can set all of them
[HttpPut("users/{id}")]
public async Task<IActionResult> UpdateUser(int id, [FromBody] User user)
{
    _db.Users.Update(user); // every property on `user`, including IsAdmin
    await _db.SaveChangesAsync();
    return NoContent();
}
```

```csharp
// FIXED — DTO is an explicit allowlist; only listed fields can change
public record UpdateUserRequest(string DisplayName, string Bio);

[HttpPut("users/{id}")]
public async Task<IActionResult> UpdateUser(int id, [FromBody] UpdateUserRequest req)
{
    var user = await _db.Users.FindAsync(id);
    if (user is null || user.Id != User.GetUserId()) return NotFound();

    user.DisplayName = req.DisplayName;
    user.Bio = req.Bio;
    await _db.SaveChangesAsync();
    return NoContent();
}
```

- **`TryUpdateModelAsync<T>(entity, prefix, x => x.Name, x => x.Bio)`** is
  the explicit-allowlist form when you must update an existing tracked
  entity from form data — the trailing expressions are the allowlist.
  `TryUpdateModelAsync(entity, "", typeof(User))` with no property
  expressions reintroduces the vulnerable pattern.
- **`[Bind("Name,Bio")]`** on an action parameter is an allowlist but is
  easy to silently desync from the model when fields are added — a DTO
  (record) is harder to get wrong because the *type itself* has no
  privileged fields.
- See `references/efcore.md` for the EF-specific framing of this (entities
  vs. DTOs at the API boundary).

**False positive:** a DTO/record whose properties are already exactly the
allowed set, bound and then mapped field-by-field (or via a vetted mapper
configured with an explicit allowlist) onto the entity, is not mass
assignment even if the mapper is generic — the type itself is the allowlist.

## §deserialization

**Threat:** deserializing untrusted bytes into types that can execute code
as a side effect of construction (gadget chains).

- **`BinaryFormatter`** — obsolete, removed/throws by default in modern
  .NET for many scenarios, and trivially exploitable with public gadget
  chains (`ysoserial.net`). Any use on data that crosses a trust boundary
  (cache payloads, message queue bodies, cookies, uploaded files) is
  Critical. Fix: `System.Text.Json` or `MessagePack` with a known, closed
  set of DTO types.
- **`NetDataContractSerializer`, `ObjectStateFormatter`,
  `LosFormatter`** — same class of issue (type information embedded in the
  payload drives instantiation); same fix.
- **`Newtonsoft.Json` with `TypeNameHandling.All`/`.Auto`/`.Objects`** on
  attacker-controlled JSON lets the payload specify the .NET type to
  instantiate — a documented RCE vector. `System.Text.Json` has no
  equivalent by default; if polymorphic deserialization is needed, use
  `[JsonDerivedType]` with an explicit closed set of types, never
  `TypeNameHandling`.
- **`System.Text.Json.JsonSerializer.Deserialize<T>(untrustedJson)`** into a
  concrete DTO with no polymorphism is the safe default — not a finding.

**False positive:** `BinaryFormatter`/`TypeNameHandling.All` used only for
data the app itself wrote and that never crosses a trust boundary (e.g. an
in-memory cache within a single trusted process, with no IPC/network/disk
round trip through an attacker-reachable path) is lower severity — but it's
still worth flagging as "remove before this data could ever become
external," since that boundary tends to move.

## §files — uploads, downloads, path traversal

**Threat:** a filename or path segment from the request is used to build a
filesystem path, or an uploaded file's declared type/extension is trusted.

```csharp
// VULNERABLE — fileName from the client controls the path
var path = Path.Combine(_uploadRoot, fileName); // "../../web.config"
await using var stream = File.Create(path);
await formFile.CopyToAsync(stream);
```

```csharp
// FIXED — server generates the name; client name is metadata only
var safeName = $"{Guid.NewGuid()}{Path.GetExtension(formFile.FileName)}";
var path = Path.Combine(_uploadRoot, safeName);

// Defense in depth: confirm the resolved path is still under _uploadRoot
var fullPath = Path.GetFullPath(path);
if (!fullPath.StartsWith(Path.GetFullPath(_uploadRoot) + Path.DirectorySeparatorChar))
    throw new InvalidOperationException("Path traversal detected");

await using var stream = File.Create(fullPath);
await formFile.CopyToAsync(stream);
```

- **Validate content by sniffing**, not by trusting `IFormFile.ContentType`
  (client-supplied) or the extension — a magic-byte check (or a library like
  `MimeDetective`) for "is this actually an image" before treating it as one.
- **Size limits** — `[RequestSizeLimit]`/`IFormFile` defaults plus
  `IHttpMaxRequestBodySizeFeature` for large uploads; an unbounded upload is
  a resource-exhaustion vector.
- **Serve uploads from outside the web root**, or via a controller action
  that re-checks authorization per file — a file under `wwwroot/uploads/`
  is statically servable to anyone with the URL, bypassing app-level authz.

**False positive:** a fixed set of server-defined filenames (report
templates, static assets selected by an enum, not a raw string) has no
traversal surface.

## §cors — cross-origin resource sharing

**Threat:** a CORS policy that lets any origin read authenticated responses.

```csharp
// VULNERABLE at runtime: AddCors actually *throws* if you combine
// AllowAnyOrigin() with AllowCredentials() in the same policy — but
// SetIsOriginAllowed(_ => true) does NOT throw and has the same effect:
services.AddCors(o => o.AddPolicy("bad", p => p
    .SetIsOriginAllowed(_ => true) // reflects any Origin
    .AllowCredentials()));
```

```csharp
// FIXED — exact-match allowlist
services.AddCors(o => o.AddPolicy("default", p => p
    .WithOrigins("https://app.example.com", "https://admin.example.com")
    .AllowCredentials()
    .WithMethods("GET", "POST", "PUT", "DELETE")
    .WithHeaders("Content-Type", "Authorization")));
```

See `templates/cors.md` for the full policy and the rules around `null`
origins and preflight. ASP.NET Core's built-in guard against
`AllowAnyOrigin()` + `AllowCredentials()` is good, but `SetIsOriginAllowed`
with a predicate that always returns `true` is functionally identical and
**is not caught** by that guard — review any custom `SetIsOriginAllowed`
predicate as carefully as a hardcoded `*`.

## §abuse — rate limiting & resource exhaustion

**Threat:** no limit on request rate, body size, or concurrent work lets an
attacker brute-force credentials/OTPs, enumerate ids, or exhaust resources.

```csharp
builder.Services.AddRateLimiter(o =>
{
    o.AddPolicy("login", httpContext => RateLimitPartition.GetFixedWindowLimiter(
        partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 5,
            Window = TimeSpan.FromMinutes(1),
        }));
});

app.MapPost("/login", LoginHandler).RequireRateLimiting("login");
```

- Apply tighter limits to **auth, password reset, OTP, and any endpoint that
  is cheap to call but expensive to verify** (email send, external API
  call).
- Partition by authenticated user id where available, IP otherwise — IP-only
  partitioning is bypassable but still better than nothing for unauthenticated
  endpoints.
- `[RequestSizeLimit]`/`Kestrel`'s `MaxRequestBodySize` bound payload size
  independent of rate.

**False positive:** an internal/admin-only endpoint behind authentication
*and* network restrictions (VNet-only, IP allowlist) may reasonably skip
app-level rate limiting — note both controls explicitly.

## §error-handling — fail closed, fail quiet

**Threat:** verbose error responses leak stack traces, SQL text, internal
hostnames, or confirm/deny existence in a way that aids attackers.

```csharp
// Program.cs
if (app.Environment.IsDevelopment())
{
    app.UseDeveloperExceptionPage(); // stack traces — dev only, ever
}
else
{
    app.UseExceptionHandler(); // maps to ProblemDetails, no internals
    app.UseHsts();
}

builder.Services.AddProblemDetails(); // consistent shape, no stack traces
```

- A custom `IExceptionHandler` (.NET 8+) lets you log the full exception
  server-side (with correlation id) while returning a generic
  `ProblemDetails` body to the client — log detail, respond generically.
- **Auth oracles** — "email not found" vs "incorrect password" as distinct
  messages lets an attacker enumerate registered emails. Use one generic
  "invalid email or password" message for both.
- **Don't echo validation internals** that reveal schema/implementation
  (e.g. a raw EF Core `DbUpdateException` message containing a constraint
  name and table name) — map to a generic message, log the original.

## §supply-chain — NuGet dependencies

**Threat:** a vulnerable, malicious, or typosquatted package in the
dependency tree executes with the app's full privileges (install/build
scripts, or simply at runtime).

- **`dotnet list package --vulnerable`** (with `--include-transitive`) —
  run regularly / in CI; flag any `Critical`/`High` advisory on a package
  actually reachable from the app's code paths.
- **`packages.lock.json`** (`<RestorePackagesWithLockFile>true</...>`) —
  commit it; without it, a `dotnet restore` can silently pick up a newer
  (possibly compromised) transitive version between builds.
- **Package source allowlist** — `nuget.config` should pin to
  `nuget.org` (or an internal feed/proxy); a stray `<add key="..."
  value="http://..."/>` source is a supply-chain foothold.
- **New dependency added in a diff** — a one-line "add a tiny helper
  package" for something `string.Split`/`System.Text.Json` already does is
  worth questioning; every dependency is code you didn't write running with
  your app's privileges.

**False positive:** a vulnerable transitive package whose vulnerable code
path is provably unreachable (e.g. a vulnerable XML parser in a package only
used for an unrelated, never-called feature) is lower severity — but "we
don't think we call that" without tracing the call graph is not proof.

## Quick triage table

| You see | Section |
|---|---|
| Password hashing, JWT options, cookie auth config | §auth-sessions |
| An id/slug from the request used to load/mutate a record | §authz-idor |
| `FromSqlRaw`/`FromSqlInterpolated`/`ExecuteSqlRaw`, Dapper, `Process.Start` | §injection |
| `HttpClient` call to a user-supplied URL/host | §ssrf |
| `[FromBody]` bound straight onto a tracked entity, `TryUpdateModelAsync` with no property list | §mass-assignment |
| `BinaryFormatter`, `NetDataContractSerializer`, `TypeNameHandling.All/Auto` | §deserialization |
| `IFormFile`, `Path.Combine` with a request-derived segment | §files |
| `AddCors`/`UseCors`, `SetIsOriginAllowed`, `AllowCredentials` | §cors |
| Login/OTP/password-reset/expensive endpoints, no `AddRateLimiter` | §abuse |
| `UseDeveloperExceptionPage` outside `IsDevelopment()`, raw exception text in responses | §error-handling |
| `dotnet list package --vulnerable`, `packages.lock.json`, `nuget.config` sources | §supply-chain |
