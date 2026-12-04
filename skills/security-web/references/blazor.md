# Blazor — Server, WebAssembly, and render modes

Blazor's two (now three, with .NET 8 render modes) hosting models have
*opposite* trust assumptions and the most common review error is applying
the wrong one. Blazor **Server** keeps your code and data server-side and
streams UI diffs over a SignalR circuit — closer to a traditional server
app. Blazor **WebAssembly** ships your entire app, compiled, to the browser
— closer to a SPA with no server-side anything. .NET 8's per-component
render modes (`@rendermode`) mean a single app can mix both, *per
component* — review which mode a component actually runs in, not which
project it's defined in.

## Blazor Server: the SignalR circuit is the session

- **State lives server-side, scoped to the circuit.** Scoped DI services
  (including `DbContext`, if registered scoped) are alive for the whole
  circuit, not just one request. A service that captures
  per-request-looking state (the current user, a tenant id) on first use and
  never re-reads it can serve stale authorization context for the circuit's
  entire lifetime — including across SPA-style navigations within the app
  that don't recreate the circuit.
- **Re-check authorization at the moment of a sensitive action**, not only
  at component initialization. `[Authorize]` on a routable component is
  checked on navigation to that component; a long-lived circuit whose user's
  role changes (revoked mid-session) keeps the component rendered until the
  next navigation. For destructive actions, call
  `IAuthorizationService.AuthorizeAsync` in the event handler itself.
- **Prerendering double-render leakage.** With `InteractiveServer` render
  mode and prerendering enabled (the default), a component's
  `OnInitializedAsync` runs once during prerendering (no live circuit, no
  `IJSRuntime`) and again once the circuit connects. If prerendering fetches
  user-specific data *before* `AuthenticationStateProvider` resolves the real
  identity (it may briefly report an unauthenticated/default state during
  prerender), data meant for "whoever this turns out to be" can be baked
  into HTML sent to an unauthenticated request. Gate data fetches on
  `AuthenticationStateProvider`'s resolved state, not just "are we past
  `OnInitialized`."
- **Cross-site WebSocket hijacking (the circuit's transport).** The
  `/_blazor` SignalR endpoint authenticates via the same cookie as the rest
  of the app. SignalR's default same-origin policy blocks cross-origin
  negotiation, but if CORS is configured to allow the SignalR hub's origin
  more broadly (`options.AllowedOrigins` for the hub, or a permissive global
  CORS policy applied to `/_blazor`), a malicious page could open a circuit
  as the victim. Don't widen CORS for `/_blazor` beyond the app's own
  origin(s).

## Blazor WebAssembly: it's a SPA, not a thin client

- **No secrets, ever** — see `references/frontend.md` §secrets. Everything
  in the `.Client`/WASM project — `appsettings.json`, embedded resources,
  string constants, the compiled assemblies themselves — is downloadable and
  decompilable. "The WASM app checks the role before showing the button" is
  UX; the actual data access happens via an API call that must independently
  authorize.
- **`AuthenticationStateProvider` in WASM typically decodes a JWT
  client-side without verifying its signature** (signature verification
  requires the key, which can't live in WASM). This is correct and fine —
  the *decoded claims drive UI only*. The API the WASM app calls must
  validate the token's signature itself (`AddJwtBearer` server-side,
  `references/backend.md` §auth-sessions). A WASM-only check of `role ==
  "Admin"` from an unverified token decode is not an authorization boundary.
- **Token storage** — a JWT/access token held in `localStorage`/
  `sessionStorage` is readable by any JS running on the page, so an XSS
  anywhere in the WASM app (§XSS in `frontend.md`) becomes full account
  takeover via token theft. Prefer a `HttpOnly` cookie for the token where
  the architecture allows it (requires same-site API + app, or a
  same-origin BFF pattern); if `localStorage` is unavoidable, the CSP/XSS
  bar (`references/frontend.md`) becomes the primary defense for session
  integrity.
- **`PersistentComponentState`** (used to flow prerendered state from server
  to WASM without a re-fetch) serializes into the page's HTML — anything put
  into it is visible in page source before WASM even starts. Same rule as
  any other server-to-client payload: no secrets, no other users' data.

## `MarkupString` and `IJSRuntime`

Both are covered in `references/frontend.md` (§XSS, §js-interop) — they
apply identically in Server and WASM hosting models. The one Blazor-specific
addition: in Blazor Server, `IJSRuntime` calls round-trip over the SignalR
circuit, so a JS interop call that returns attacker-influenced data (e.g.
reading `document.cookie` or a DOM value set by an XSS elsewhere) can feed
that data back into server-side C# — treat the *return value* of an interop
call as untrusted input too, not just its arguments.

## Render-mode mixing (.NET 8+)

A single `.razor` file's `@rendermode` (`InteractiveServer`,
`InteractiveWebAssembly`, `InteractiveAuto`, or static SSR with no
directive) determines where it actually executes — independent of which
project (`Server`/`Client`/shared `RazorClassLibrary`) it's defined in.
When reviewing:

- A component in a shared library with `@rendermode InteractiveServer` runs
  server-side with access to server-only DI services (e.g. a
  `DbContext`/repository), **even if** the same library is referenced by the
  WASM client project for its other (WASM-mode) components. Confirm which
  services a given component can actually resolve at its render mode —
  don't assume "it's in the shared project" means "it runs in WASM and
  therefore can't touch the database."
- `InteractiveAuto` starts on the server and switches to WASM after the WASM
  runtime downloads — a component using this mode must be safe under *both*
  trust models, including the WASM one (no secrets reachable from it).

## Quick triage table

| You see | Check |
|---|---|
| Scoped service capturing user/tenant context on first use | Blazor Server — does it stay correct for the circuit's whole lifetime? |
| `OnInitializedAsync` fetching data before checking `AuthenticationStateProvider` | Prerendering leakage — gate on resolved auth state |
| CORS/`AllowedOrigins` config touching `/_blazor` | Cross-site WebSocket hijacking — same-origin only? |
| Secret/connection string anywhere in a `.Client`/WASM project | `references/frontend.md` §secrets |
| JWT decoded client-side to drive `AuthenticationStateProvider` | Does the API independently verify the signature? |
| Access/refresh token in `localStorage`/`sessionStorage` | XSS bar is now the session-integrity bar |
| `@rendermode InteractiveServer` component in a shared/RCL project | Confirm it can't be reached in a WASM-only context expecting server DI |
| `MarkupString`, `IJSRuntime` | `references/frontend.md` §XSS, §js-interop |
