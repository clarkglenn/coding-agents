# Azure Functions — HTTP triggers, bindings, AuthorizationLevel

Azure Functions' triggers and bindings are convenient enough that it's easy
to forget each one is an input vector (or, for `AuthorizationLevel`, an
*access control* easy to mistake for a stronger one than it is).

## `AuthorizationLevel` is a key check, not authentication or authorization

```csharp
[Function("GetInvoice")]
public async Task<HttpResponseData> Run(
    [HttpTrigger(AuthorizationLevel.Function, "get", Route = "invoices/{id}")]
    HttpRequestData req, int id)
```

- **`AuthorizationLevel.Anonymous`** — no key required at all. This is the
  one that's most often *wrong by default*: a function scaffolded as
  `Anonymous` "to get it working locally" and never revisited is a fully
  public endpoint. Treat `Anonymous` the same as "no `[Authorize]`" in
  ASP.NET Core (SKILL.md rule 8) — it needs its own authn/authz inside the
  function body if it does anything sensitive.
- **`AuthorizationLevel.Function`/`Admin`** — requires a function key
  (`?code=...` or `x-functions-key` header). This is a *shared secret for
  the route*, not per-user authentication: anyone with the key has full
  access, there's no user identity, and there's no per-object authorization
  (§authz-idor in `backend.md` still applies — `id` in the route above needs
  an ownership check *in addition to* the key).
- **Function keys leak the same way any secret does** — committed to source,
  logged in client-side JS calling the function directly (a SPA that calls
  an `AuthorizationLevel.Function` endpoint must embed the key in the
  client, which makes it `AuthorizationLevel.Anonymous` in practice from a
  security standpoint). If a function needs real per-user authorization,
  put it behind an authenticated façade (APIM, or an ASP.NET Core API that
  the Function backs) rather than relying on the key as user auth.
- **For real authn/authz**, use Easy Auth (App Service authentication) or
  validate a bearer token inside the function (same JWT validation as
  `references/backend.md` §auth-sessions) — `AuthorizationLevel` alone does
  not give you a `ClaimsPrincipal`.

## Bindings are input, not infrastructure

Every binding parameter is data that crossed a trust boundary, even though
it doesn't look like "the request":

- **Blob trigger filename/path** — `[BlobTrigger("uploads/{name}")] string
  name` is attacker-influenced if the uploader is (or can be made to be) an
  external party. Using `name` to build a filesystem path on the Function's
  local disk, or as a key into another store, is the same path-traversal
  concern as `references/backend.md` §files.
- **Queue/Service Bus trigger message body** — deserializing the message
  with `BinaryFormatter`/`TypeNameHandling.All` is the same
  `references/backend.md` §deserialization finding, with the queue as the
  delivery mechanism instead of HTTP. If anything upstream of the queue
  accepts external input that ends up in the message, the message body is
  untrusted.
- **Cosmos DB / Table trigger** — a document written by an external-facing
  API and then processed by a trigger carries forward whatever that API
  failed to validate; the trigger is not a second chance to validate, it's
  too late (the write already happened) — validate at the original write
  path.
- **Output bindings** (e.g. writing to another queue/blob/table from values
  derived from the input) can propagate an injection-shaped value
  downstream — e.g. a Cosmos SQL query built from a queue message field is
  still §injection even though neither end is "a web request."

## Durable Functions: orchestrator input and replay

An orchestrator function's input comes from the client via the starter
(HTTP-triggered) function, and the orchestrator code *replays* on every
checkpoint — meaning:

- Orchestrator input is request-derived data flowing into code that will
  execute multiple times (on replay) and call activity functions — validate
  it at the starter, same as any other HTTP input, before passing it into
  `StartNewAsync`.
- Don't perform authorization checks *inside* an orchestrator based on data
  that could differ between the original call and a replay (e.g. calling
  out to check "is this still the current admin" — do that in the starter
  or in an activity function with fresh state, not by branching the
  orchestrator's own control flow on it, which can also violate determinism
  requirements unrelated to security).

## Local secrets: `local.settings.json`

`local.settings.json` is the Functions-project analogue of
`appsettings.Development.json`/User Secrets — it's `.gitignore`'d by the
default template, but real connection strings/keys end up committed when
that's removed or when the file is renamed. Same rule as
`references/aspnetcore.md` §Configuration: no real secrets in anything that
ships in source control; local dev secrets via `local.settings.json` (kept
out of git), production via App Settings/Key Vault references.

## CORS and the isolated worker pipeline

- **Function App CORS** (configured at the Function App / `host.json` level,
  or via the portal) is separate from any `AddCors`/`UseCors` an
  ASP.NET Core-hosted function app might also configure — `*` here has the
  same implications as `references/backend.md` §cors. For HTTP-triggered
  functions called directly from a browser (not via an API gateway), verify
  this layer, not just app-level middleware.
- **Isolated worker model** has its own middleware pipeline
  (`IFunctionsWorkerApplicationBuilder`/`UseMiddleware<T>`) — auth/validation
  middleware registered there applies to *all* trigger types (HTTP, queue,
  timer, ...), which is usually wrong for non-HTTP triggers expecting
  different validation. Confirm middleware that assumes an HTTP context
  (`HttpRequestData`) guards itself for non-HTTP invocations, or is scoped
  to HTTP-triggered functions only.

## Quick triage table

| You see | Check |
|---|---|
| `AuthorizationLevel.Anonymous` on an endpoint that returns/mutates data | Does it need its own authn/authz in the body? |
| `AuthorizationLevel.Function`/`Admin` called from a browser/SPA | Key is embedded client-side — effectively `Anonymous` |
| `[HttpTrigger]` with an `id`/path param used to fetch a record | §authz-idor still applies — key ≠ per-object check |
| `[BlobTrigger]`/`[QueueTrigger]` parameter used in a path or query | §files / §injection — same as HTTP-derived input |
| `BinaryFormatter`/`TypeNameHandling.All` on a queue/Service Bus message | §deserialization |
| Durable Functions orchestrator branching on freshly-fetched authz state | Move the check to the starter or an activity function |
| `local.settings.json` with real connection strings/keys | `.gitignore`'d? Anything committed historically needs rotation |
| Function App CORS / isolated-worker middleware applied to non-HTTP triggers | Scoped correctly, or accidentally global? |
