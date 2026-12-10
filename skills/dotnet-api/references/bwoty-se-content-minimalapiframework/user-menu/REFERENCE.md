---
name: user-menu
description: "Add the signed-in user menu to a web app on Bwoty.Content.Framework.MinimalApi: a round initials button in the lower left corner that opens a popup with name, email, roles, Details (/serviceInfo/auth/info), Logout (/.auth/logout) and version/build/commit/release info from version.json, plus an admin-only Edit roles / Edit roles/actions dialog that lets an admin preview the UI with other roles and actions (amber dot and Reset roles while previewing). Covers the backend current-user endpoint, the framework routes it relies on, dev proxy setup, behaviour, accessibility and an exact visual spec (sizes, colours, spacing) independent of CSS framework, with MUI hints (menu at the bottom of the navigation drawer, which components to use). USE WHEN: user menu, edit roles, select roles and actions, preview as role, reset roles, preview dot, role-based UI, isAllowedToPerformAction, user avatar, initials circle, show logged-in user, show roles, logout button, version info in the UI, who am I, current user endpoint."
---

# User menu: initials button and popup

A small, fixed control in the lower left corner of the app. It shows the signed-in user's initials; clicking it
opens a popup with who they are, which roles they have, links to auth details and logout, and exactly which
version of the app is running.

```
┌────────────────────────────────────────────┐
│ Jane Doe                                   │  name, 20px semibold
│ jane.doe@example.com                       │  email, 14px muted
│                                            │
│ (admin) (trigger)                          │  role chips
│                                            │
│ [ DETAILS ][ LOGOUT ]                      │  segmented buttons
├────────────────────────────────────────────┤
│                    TEST                    │  footer in the theme's primary colour
│ 2026.10.6.3                                │
│ build: 20261006.3         2026-10-06 09:41 │
│ commit: a4001ff (main)    2026-10-06 09:39 │
└────────────────────────────────────────────┘
( JD )   48px circle, 16px from the bottom and left edges
```

Why it's useful: users without roles see straight away that they're signed in but have no roles, and anyone can
tell which build is deployed without asking.

## What the backend needs

### 1. Framework features (already there)

All of these come with `AddBwotyContentMinimalApi(...)` / `UseBwotyContentMinimalApi()`.

| Path | What it is | Notes |
|---|---|---|
| `GET {ServiceInfoUrlPrefix}/auth/info` (default `/serviceInfo/auth/info`) | JSON with the current user (id, name, username, email, id token claims) and, for roles allowed by `AddServiceInfo(allowedToSeeRecentUsersRoles)`, the recent users | Target of the **Details** button. Shown as raw JSON in the browser. |
| `GET {ServiceInfoUrlPrefix}/version` | The app's `IVersionInfo` | Same data the popup footer shows |
| `GET /.auth/logout?post_logout_redirect_uri=/` | Ends the cookie session and the Entra session, then redirects back | Mapped by `EntraSignIn` when `EntraSignIn:Enabled` is true. On App Service with EasyAuth the platform serves the same path. |
| `IVersionInfoProvider` | Version info loaded from `version.json` over the `Version` config section | See the **version-json** skill |

**Version info needs `version.json`.** Without it, the footer only shows the `Version` defaults from appsettings.
If the app's pipeline doesn't write `version.json` yet, use the **version-json** skill in this repo to add it:
it covers the pipeline step, where to put the file, and local defaults.

### 2. A current-user endpoint (add to the app)

`/serviceInfo/auth/info` has no roles and isn't shaped for a UI, so the app adds one small endpoint. It must
require only a signed-in user, **not** a role or action: a user without roles must still get the menu, so they can
see why everything else answers 403.

```csharp
using System.Security.Claims;
using Bwoty.Content.Framework.MinimalApi.Auth;      // GetAllRoleClaims
using Bwoty.Content.Framework.MinimalApi.Version;   // IVersionInfoProvider
using Microsoft.Identity.Web;                       // GetDisplayName

router.MapGet("current-user",
		(ClaimsPrincipal user, IHostEnvironment hostEnvironment, IVersionInfoProvider versionInfoProvider) =>
		{
			var versionInfo = versionInfoProvider.GetVersionInfo();
			return new CurrentUserResponse(
				user.GetDisplayName() ?? user.Identity?.Name ?? "",
				user.FindFirstValue(ClaimTypes.Email) ?? user.FindFirstValue("preferred_username") ?? "",
				[.. user.GetAllRoleClaims().Select(c => c.Value).Distinct()],
				hostEnvironment.EnvironmentName,
				versionInfo.Version ?? System.Reflection.Assembly.GetEntryAssembly()?.GetName().Version?.ToString() ?? "",
				versionInfo);
		})
	.RequireAuthorization();

public record CurrentUserResponse(string Name, string Email, IReadOnlyCollection<string> Roles,
	string Environment, string Version, IVersionInfo VersionInfo);
```

- Put it in the group the UI already calls (for example `/api/ui/current-user`), and add `IExamplesFor` examples like
  the app's other responses (see the **openapi-examples-bwoty-content** skill).
- `Environment` is the host environment (`Development`, `Test`, `Prod`). `version.json` usually has no `EnvName`,
  because one build is deployed to several environments.
- `IVersionInfo` serializes through its interface, so `versionInfo` arrives as nested `build`, `git` and `release`
  objects (camelCase).

Response shape (camelCase JSON):

```json
{
  "name": "Jane Doe",
  "email": "jane.doe@example.com",
  "roles": ["admin"],
  "environment": "Test",
  "version": "2026.10.6.3",
  "versionInfo": {
    "version": "2026.10.6.3",
    "envName": null,
    "build":   { "number": "20261006.3", "url": "https://…", "date": "2026-10-06T07:41:12Z" },
    "git":     { "commit": "a4001ff3…", "commitUrl": "https://…", "url": "https://…", "branch": "main", "tree": null, "date": "2026-10-06T09:39:58+02:00" },
    "release": { "number": "Release-42", "url": "https://…", "date": "2026-10-06T08:02:00Z" }
  }
}
```

If the app wraps responses (for example `ResultResponse<T>` → `{ "data": …, "errors": … }`), unwrap it in the client.

### 3. Dev server proxy

When the SPA runs on its own dev server, forward these to the backend so the links work locally:

- the API prefix the endpoint lives under (for example `/api`)
- `/serviceInfo` (Details)
- `/.auth`, **keeping the original Host header** (no `changeOrigin`), so Entra redirects back to the dev server's
  origin, which is the one registered in the app registration

## Behaviour

- **Load** `current-user` once when the app starts. If it fails or returns no data, render nothing: no broken
  circle. Don't block the rest of the page on it.
- **Initials:** first letter of the first word plus first letter of the last word of `name`, upper-cased
  (`Jane van Doe` → `JD`, `jane.doe@example.com` → `J`, empty → `?`).
- **Toggle:** clicking the circle opens or closes the popup.
- **Close** on a mouse-down outside the menu (circle plus popup) and on Escape.
- **Details** and **Logout** are plain links that navigate in the same tab. Logout passes
  `post_logout_redirect_uri=/`.
- **Roles:** one chip per role. No roles → the muted text `No roles` instead of chips.
- **Footer rows** are shown only when they have a value, in this order:
  1. environment (always)
  2. version (always)
  3. `release: <number>` + release date, if `release.number`
  4. `build: <number>` + build date, if `build.number`
  5. `commit: <first 7 of sha> (<branch>)` + commit date, if `git.commit`; branch part only if set
- **Links in the footer:** release, build and commit values link to their `url` / `commitUrl` in a new tab
  (`target="_blank" rel="noreferrer"`); with no URL, show plain text.
- **Dates:** `yyyy-MM-dd HH:mm` in the viewer's local time. Show unparsable values as-is; hide empty ones.

```js
function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function formatDate(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
```

## Editing roles and actions (admins)

Skip this section when roles don't change anything in the UI (the server just answers 403). Then the popup only
shows role chips.

When the UI **does** depend on roles (things hidden or disabled for some roles), admins need a way to see the app
as another role would. The popup then gets an edit button next to the role chips, and the UI reads roles and
actions from a client-side *effective* selection instead of from the token.

### Pick the mode

| The app… | Mode | Button text | Dialog |
|---|---|---|---|
| checks roles in the UI (`hasRole('editor')`, `roles.includes(…)`), with no actions | roles | `Edit roles` | Roles column only |
| maps roles to actions, and the UI checks actions | roles/actions | `Edit roles/actions` | Roles column plus action groups |

Signs of roles/actions mode: the backend has a role→action mapping (a `RolesAndActionsBase` subclass passed to
`AddBwotyContentMinimalApi<TRolesAndActions>`, endpoints using `.RequireAction(...)`), **and** the frontend checks
actions, for example `isAllowedToPerformAction("EditName")` or `can('EditName')`. A mapping that only the backend
uses doesn't count: if the UI never checks actions, use roles mode.

### Rules

- **Who sees the button:** users whose **real** roles (from the token) include `admin`. The button stays visible
  even after the admin unticks `admin` in the dialog; otherwise they could lock themselves out of the preview.
- **This is a UI preview, not authorization.** The selection only changes what the UI shows. The backend keeps
  using the token's real roles, so a hidden button's API call still works for an admin, and ticking a role grants
  nothing on the server. Never send the effective selection to the backend as a claim.
- **One source of truth in the frontend:** all role and action checks go through the effective selection, e.g.
  `hasRole(role)` and `isAllowedToPerformAction(action)`. Nothing reads the token's roles directly, or the preview
  will miss those places.
- **Start state:** the user's real roles, and in roles/actions mode the actions those roles grant.
- **Applying:** OK replaces the effective selection and the UI re-renders at once (hidden things appear or vanish,
  disabled things change state). Cancel, the close button and Escape discard changes. The user popup stays open
  behind the dialog, so the admin sees the new chips straight away; Escape closes only the dialog, and clicks in the
  dialog don't count as clicks outside the popup.
- **Persistence:** keep the selection in `sessionStorage`, keyed by user id, so a reload keeps the preview but a new
  tab or session starts from the real roles. Clear it on logout. Read/write it inside `try/catch`; storage can be
  unavailable.
- **Popup chips** show the effective roles. When they differ from the real ones, add a muted `(preview)` after the
  chips, so it's obvious the UI isn't showing the user's own access.
- **Preview dot:** while previewing, the initials circle gets a small amber dot in its top right corner, so the
  preview is visible with the popup closed too. Add `, previewing other roles` to the circle's `aria-label`.
- **Reset roles:** while previewing, show a `Reset roles` text button on its own line directly above the edit button. It drops the selection (and
  its stored copy) and goes back to the real roles and actions in one click, without opening the dialog. Applying a
  selection that equals the real one counts as a reset, so the dot and `(preview)` disappear.

### Backend: extend current-user

Inject `IRolesAndActionsProvider` (registered by `AddBwotyContentMinimalApi<TRolesAndActions>`) and add:

| Field | Value | Who gets it |
|---|---|---|
| `actions` | `provider.GetAllActions(user)`: actions granted by the user's real roles | everyone (roles/actions mode) |
| `rolesAndActions` | `provider.GetRolesAndActions()` as `[{ role, actions[] }]`: every application role with its actions | admins only |
| `actionGroups` | optional `[{ name, actions[] }]` for the dialog's columns | admins only |

```csharp
var isAdmin = user.IsInRole("admin");
// ...
	Actions: rolesAndActionsProvider.GetAllActions(user),
	RolesAndActions: isAdmin ? rolesAndActionsProvider.GetRolesAndActions() : null,
	ActionGroups: isAdmin ? ActionGroups.All : null,
```

`rolesAndActions` and `actionGroups` reveal the app's whole permission model, so send them to admins only.

**Action groups** are optional; use them when there are more than about 15 actions. A natural source is the
per-feature action classes many apps already have (`HotelActions.GetAllActions()`, `PoiActions.GetAllActions()`):
one group per class, named after the feature (`Hotel actions`). Actions that are in no group go in a final
`Other actions` group. Without groups, show one `Actions` column.

### Dialog behaviour

- **Roles column:** one checkbox per application role, in the order of `rolesAndActions`.
- **Action columns** (roles/actions mode): one checkbox per action, under its group heading.
- **Ticking a role** ticks every action that role grants. **Unticking a role** unticks every action it grants,
  even if another ticked role also grants it. Admins re-tick by hand if needed; the rule stays predictable.
- **Actions can be ticked and unticked by hand** at any time. A role's checkbox doesn't change when its actions are
  edited by hand.
- **Hovering a role** (or focusing its checkbox) highlights every action that role grants, so admins can see
  what a role means before ticking it. Hovering an action needs no effect.
- Roles mode is the same dialog with the Roles column only.

### Dialog visual spec

A modal over a dimmed page (`--um-backdrop`). Colours are theme roles, see [Colours](#colours).

| Part | Spec |
|---|---|
| Size | up to `min(1200px, 100vw − 32px)` wide; height fits content up to `100vh − 32px`, body scrolls; 4px corner radius |
| Header bar | 56px high, background `--um-header`, text `--um-on-header`, shadow `0 2px 4px rgb(0 0 0 / .2)` |
| Header content | left: a 24px `×` close icon button, 16px from the edge; then the title, 20px weight 500, 24px after the icon (`Select Roles and Actions` or `Select Roles`); right: text buttons `CANCEL` and `OK`, 14px weight 500, upper case, `letter-spacing: .05em`, 16px horizontal padding each, 16px from the right edge |
| Body | background `--um-surface`, padding 32px 36px |
| Columns | Roles is the first column; action groups flow into further columns (CSS `columns: 220px` or a grid with `repeat(auto-fill, minmax(220px, 1fr))` and `break-inside: avoid` per group), 32px column gap |
| Group heading | 20px, weight 500, `--um-on-surface`, 24px above the first item, 16px top margin when a group starts mid-column |
| Item row | 28px high: an 18px checkbox, 12px gap, 16px label `--um-on-surface`; the whole row is the label (clicking the text toggles) |
| Checkbox | ticked: filled `--um-primary` with a tick in `--um-on-primary`; unticked: 2px `--um-muted` outline, 2px radius (`accent-color: var(--um-primary)` on a native checkbox is enough). Prefer the theme's own checkbox component if it has one. |
| Hover highlight | rows of the actions granted by the hovered role get background `--um-highlight`, full column width, no transition delay |
| Popup button | in the user popup, on its own line 8px below the role chips: a text button `EDIT ROLES` / `EDIT ROLES/ACTIONS`, 14px weight 500, upper case, `letter-spacing: .025em`, `--um-primary` text, no border or background, 8px padding, hand cursor; shifted 8px left so its text lines up with the chips |
| Reset roles | only while previewing; styled exactly like the edit button (`RESET ROLES`), on its own line directly above it |
| Preview dot | only while previewing; a 14px circle `--um-preview` at the circle's top right (`top: -2px; right: -2px`), with a 2px ring in `--um-surface` so it stands out against the circle and the page; `aria-hidden` |

Accessibility: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` the title; focus moves into the dialog on
open and back to the edit button on close; each group is a `<fieldset>` with its heading as `<legend>`;
Tab order: close, Cancel, OK, then the checkboxes column by column.

## Accessibility

- The circle is a `<button type="button">` with `aria-expanded` and `aria-label="Signed in as <name>"` (plus
  `, previewing other roles` during a role preview), and `title=<name>` for a hover tooltip.
- The popup has `role="dialog"` and `aria-label="Signed-in user"`.
- Keyboard: the button is focusable and shows a focus ring only for keyboard focus (`:focus-visible`); Escape closes.
- Text on coloured areas uses the theme's matching "on" colour (`--um-on-primary`, `--um-on-accent`), which themes
  pick for contrast. With the fallback colours, footer text is white on `#2563eb` (contrast ≈ 5.2:1). Check contrast
  when a theme's primary is light.

## Visual spec

Sizes assume a 16px root font. Line heights: 14px text → 20px, 18px → 28px, 20px → 28px.

### Colours

**Colours follow the app's theme.** The spec below uses colour roles, never fixed colours. Map each role to the
app's existing theme values (CSS variables, the component library's palette, Tailwind theme colours), so the menu
changes with the theme, including dark mode. The fallback is only for apps without a theme; then it's also what
`prefers-color-scheme: dark` switches to.

| Role | Used for | Typical theme value | Fallback light / dark |
|---|---|---|---|
| `--um-primary` | Details button, Logout border and text, popup footer, checkboxes, Edit roles button | primary / brand colour (MUI `palette.primary.main`) | `#2563eb` / `#60a5fa` |
| `--um-primary-hover` | Details hover | primary dark / hover shade | `#1d4ed8` / `#3b82f6` |
| `--um-on-primary` | text on primary: Details label, footer text and links | primary contrast text | `#ffffff` / `#0b1220` |
| `--um-surface` | popup card and dialog body background | paper / card background | `#ffffff` / `#111827` |
| `--um-on-surface` | name, dialog headings and labels | main text colour | `#111827` / `#f3f4f6` |
| `--um-muted` | email, `No roles`, `(preview)`, unticked checkbox outline | secondary text colour | `#4b5563` / `#9ca3af` |
| `--um-chip` / `--um-on-chip` | role chips | chip / neutral background and its text | `#e5e7eb` / `#374151`, text `#1f2937` / `#e5e7eb` |
| `--um-hover` | Logout hover background | hover / action background | `#eff6ff` / `#1f2937` |
| `--um-border` | 1px ring around the popup | divider / outline colour | `rgb(0 0 0 / .05)` / `rgb(255 255 255 / .1)` |
| `--um-accent` / `--um-on-accent` | initials circle and its text | secondary / accent colour and its contrast text | `#d946ef` / same, text `#ffffff` |
| `--um-accent-hover` | circle hover | accent hover shade | `#c026d3` / same |
| `--um-focus` | keyboard focus ring on the circle | the theme's focus ring colour | `#f0abfc` / same |
| `--um-header` / `--um-on-header` | dialog header bar and its text | app bar / header colour | `#456b8c` / `#1e3a5f`, text `#ffffff` |
| `--um-highlight` | actions highlighted while hovering a role | selected / highlight background (a pale tint of primary or secondary) | `#e0f2f1` / `rgb(20 184 166 / .15)` |
| `--um-backdrop` | dimmed page behind the dialog | the theme's modal backdrop | `rgb(0 0 0 / .5)` / same |
| `--um-preview` | preview dot on the initials circle | warning colour (MUI `palette.warning.main`) | `#fbbf24` / same |

Rules: always pair a background role with its "on" role; don't hard-code white text on the primary colour. If the
theme already has components for buttons, chips or checkboxes, use them with these roles instead of restyling.

### Container

- `position: fixed; bottom: 16px; left: 16px; z-index: 40` (above page content, below modal dialogs).
- The popup is positioned against this container: `position: absolute; left: 0; bottom: 56px`
  (48px circle + 8px gap), so it opens upwards, aligned with the circle's left edge.
- MUI app with a navigation drawer: don't use this container, put the menu in the drawer instead
  (see [MUI apps](#mui-apps)).

### Initials circle

| Property | Value |
|---|---|
| Size | 48 × 48px, `border-radius: 50%` |
| Background | `--um-accent`; hover `--um-accent-hover` |
| Text | `--um-on-accent`, 18px, weight 500, centred both ways |
| Shadow | `0 4px 6px -1px rgb(0 0 0 / .1), 0 2px 4px -2px rgb(0 0 0 / .1)` (or the theme's small elevation) |
| Cursor | `pointer` |
| Focus | no outline; on `:focus-visible` a 2px ring `--um-focus` |

### Popup card

| Property | Value |
|---|---|
| Width | 320px |
| Corners | 12px radius (or the theme's large radius), `overflow: hidden` so the footer follows the rounding |
| Background | `--um-surface` |
| Shadow | `0 25px 50px -12px rgb(0 0 0 / .25)` (or the theme's highest elevation) |
| Border | 1px ring `--um-border` (use `box-shadow: 0 0 0 1px …` so it doesn't change the size) |

**Upper section**, padding 20px:

| Element | Spec |
|---|---|
| Name | 20px, weight 600, `--um-on-surface` |
| Email | 4px below the name, 14px, `--um-muted`; hidden if empty |
| Role chips | 16px below the email; wrap with 8px gaps; each chip pill-shaped (`border-radius: 9999px`), padding 4px 12px, 14px text `--um-on-chip` on `--um-chip` |
| No roles | 14px, `--um-muted` |
| Buttons | 20px below the chips; two links side by side, no gap, forming one segmented control |
| Details | filled: `--um-primary` background (hover `--um-primary-hover`), `--um-on-primary` text; radius 6px on the left corners only |
| Logout | outline: 1px `--um-primary` border, `--um-primary` text, transparent background (hover `--um-hover`); radius 6px on the right corners only |
| Both buttons | padding 8px 16px, 14px text, weight 500, upper case, `letter-spacing: .025em`, no underline |

**Footer**, background `--um-primary`, text `--um-on-primary`, padding 16px 20px:

| Element | Spec |
|---|---|
| Environment | centred, 14px, upper case, `letter-spacing: .1em` |
| Version | 8px below; 14px **monospace**; left aligned |
| Release / build / commit rows | 14px; a flex row with the label + value on the left and the date on the right (`justify-content: space-between; align-items: baseline; gap: 12px`); the date never wraps (`white-space: nowrap`) |
| Footer links | `--um-on-primary`, underlined at 50% opacity (`text-decoration-color: color-mix(in srgb, currentColor 50%, transparent)`), full opacity on hover |
| Branch | after the short SHA, in brackets, at 80% opacity |

Keep everything at 14px except the name (20px) and initials (18px). A bigger version number pushes the dates onto
a second line in a 320px card.

### Plain CSS reference

Use this as is, or translate it to the app's CSS framework. Point the `--um-*` variables at the app's theme
(first block); the values after the comma are only the fallbacks from the table above.

```css
/* Map to the app's theme. Replace the --app-* names with the theme's real variables. */
.user-menu, .user-menu-dialog {
  --um-primary: var(--app-primary, #2563eb);
  --um-primary-hover: var(--app-primary-hover, #1d4ed8);
  --um-on-primary: var(--app-on-primary, #fff);
  --um-surface: var(--app-surface, #fff);
  --um-on-surface: var(--app-on-surface, #111827);
  --um-muted: var(--app-muted, #4b5563);
  --um-chip: var(--app-chip, #e5e7eb);
  --um-on-chip: var(--app-on-chip, #1f2937);
  --um-hover: var(--app-hover, #eff6ff);
  --um-border: var(--app-border, rgb(0 0 0 / .05));
  --um-accent: var(--app-accent, #d946ef);
  --um-accent-hover: var(--app-accent-hover, #c026d3);
  --um-on-accent: var(--app-on-accent, #fff);
  --um-focus: var(--app-focus, #f0abfc);
  --um-header: var(--app-header, #456b8c);
  --um-on-header: var(--app-on-header, #fff);
  --um-highlight: var(--app-highlight, #e0f2f1);
  --um-backdrop: var(--app-backdrop, rgb(0 0 0 / .5));
  --um-preview: var(--app-warning, #fbbf24);
}
/* Fallback dark values; only needed when the theme doesn't provide the --app-* variables. */
@media (prefers-color-scheme: dark) {
  .user-menu, .user-menu-dialog {
    --um-primary: var(--app-primary, #60a5fa);
    --um-primary-hover: var(--app-primary-hover, #3b82f6);
    --um-on-primary: var(--app-on-primary, #0b1220);
    --um-surface: var(--app-surface, #111827);
    --um-on-surface: var(--app-on-surface, #f3f4f6);
    --um-muted: var(--app-muted, #9ca3af);
    --um-chip: var(--app-chip, #374151);
    --um-on-chip: var(--app-on-chip, #e5e7eb);
    --um-hover: var(--app-hover, #1f2937);
    --um-border: var(--app-border, rgb(255 255 255 / .1));
    --um-header: var(--app-header, #1e3a5f);
    --um-highlight: var(--app-highlight, rgb(20 184 166 / .15));
  }
}

.user-menu { position: fixed; bottom: 16px; left: 16px; z-index: 40; }

.user-menu__circle {
  position: relative; display: flex; align-items: center; justify-content: center;
  width: 48px; height: 48px; border: 0; border-radius: 50%;
  background: var(--um-accent); color: var(--um-on-accent);
  font-size: 18px; line-height: 28px; font-weight: 500;
  box-shadow: 0 4px 6px -1px rgb(0 0 0 / .1), 0 2px 4px -2px rgb(0 0 0 / .1);
  cursor: pointer;
}
.user-menu__circle:hover { background: var(--um-accent-hover); }
.user-menu__circle:focus { outline: none; }
.user-menu__circle:focus-visible { box-shadow: 0 0 0 2px var(--um-focus); }
.user-menu__preview-dot {
  position: absolute; top: -2px; right: -2px; width: 14px; height: 14px; border-radius: 50%;
  background: var(--um-preview); box-shadow: 0 0 0 2px var(--um-surface);
}

.user-menu__popup {
  position: absolute; left: 0; bottom: 56px; width: 320px; overflow: hidden;
  border-radius: 12px; background: var(--um-surface);
  box-shadow: 0 0 0 1px var(--um-border), 0 25px 50px -12px rgb(0 0 0 / .25);
}
.user-menu__body { padding: 20px; }
.user-menu__name { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; color: var(--um-on-surface); }
.user-menu__email { margin: 4px 0 0; font-size: 14px; line-height: 20px; color: var(--um-muted); }

.user-menu__roles { margin-top: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.user-menu__role {
  border-radius: 9999px; padding: 4px 12px; background: var(--um-chip); color: var(--um-on-chip);
  font-size: 14px; line-height: 20px;
}
.user-menu__no-roles { font-size: 14px; line-height: 20px; color: var(--um-muted); }
.user-menu__role-buttons { margin: 8px 0 0 -8px; display: flex; flex-direction: column; align-items: flex-start; }
.user-menu__edit-roles, .user-menu__reset-roles {
  border: 0; background: none; padding: 8px; color: var(--um-primary); cursor: pointer;
  font-size: 14px; line-height: 20px; font-weight: 500; text-transform: uppercase; letter-spacing: .025em;
}

.user-menu__actions { margin-top: 20px; display: flex; }
.user-menu__action {
  padding: 8px 16px; font-size: 14px; line-height: 20px; font-weight: 500;
  text-transform: uppercase; letter-spacing: .025em; text-decoration: none;
}
.user-menu__action--primary {
  background: var(--um-primary); color: var(--um-on-primary); border-radius: 6px 0 0 6px;
}
.user-menu__action--primary:hover { background: var(--um-primary-hover); }
.user-menu__action--secondary {
  border: 1px solid var(--um-primary); color: var(--um-primary); border-radius: 0 6px 6px 0;
}
.user-menu__action--secondary:hover { background: var(--um-hover); }

.user-menu__footer {
  background: var(--um-primary); color: var(--um-on-primary);
  padding: 16px 20px; font-size: 14px; line-height: 20px;
}
.user-menu__env { margin: 0; text-align: center; text-transform: uppercase; letter-spacing: .1em; }
.user-menu__version { margin: 8px 0 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.user-menu__row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.user-menu__row p { margin: 0; }
.user-menu__date { white-space: nowrap; }
.user-menu__footer a {
  color: inherit; text-decoration: underline;
  text-decoration-color: color-mix(in srgb, currentColor 50%, transparent);
}
.user-menu__footer a:hover { text-decoration-color: currentColor; }
.user-menu__branch { opacity: .8; }
```

### Markup

```html
<div class="user-menu">
  <!-- only while open -->
  <div class="user-menu__popup" role="dialog" aria-label="Signed-in user">
    <div class="user-menu__body">
      <p class="user-menu__name">Jane Doe</p>
      <p class="user-menu__email">jane.doe@example.com</p>
      <div class="user-menu__roles"><span class="user-menu__role">admin</span></div>
      <div class="user-menu__actions">
        <a class="user-menu__action user-menu__action--primary" href="/serviceInfo/auth/info">Details</a>
        <a class="user-menu__action user-menu__action--secondary" href="/.auth/logout?post_logout_redirect_uri=/">Logout</a>
      </div>
    </div>
    <div class="user-menu__footer">
      <p class="user-menu__env">Test</p>
      <p class="user-menu__version">2026.10.6.3</p>
      <div class="user-menu__row">
        <p>build: <a href="…" target="_blank" rel="noreferrer">20261006.3</a></p>
        <p class="user-menu__date">2026-10-06 09:41</p>
      </div>
      <div class="user-menu__row">
        <p>commit: <a href="…" target="_blank" rel="noreferrer">a4001ff</a><span class="user-menu__branch"> (main)</span></p>
        <p class="user-menu__date">2026-10-06 09:39</p>
      </div>
    </div>
  </div>

  <button type="button" class="user-menu__circle" aria-expanded="true"
          aria-label="Signed in as Jane Doe" title="Jane Doe">JD</button>
</div>
```

## MUI apps

When the app uses MUI (`@mui/material`), build the menu from MUI components and the theme instead of the plain
CSS above. The behaviour, accessibility and content rules still apply; sizes and colours come from the theme, so
dark mode works without extra CSS.

### Placement: the bottom of the navigation drawer

MUI apps usually have a navigation `Drawer` on the left, often a permanent "mini variant" that collapses to an icon
rail (56–72px wide). A fixed circle in the lower left corner would sit on top of it, so put the menu at the bottom
of the drawer's content instead:

- Make it the last child of the drawer content and push it down with `sx={{ mt: 'auto' }}` (the drawer paper is
  already a flex column). Padding `1`, `pb: 2`, so it lines up with the nav icons.
- Use a 40px `Avatar` (MUI's default size) instead of 48px, so it fits the collapsed rail.
- If the same drawer content is rendered twice (a permanent drawer for desktop and a `temporary` one for mobile),
  the menu is in both; that's fine, each has its own open state.
- Only a `temporary` drawer (hidden until the hamburger is clicked)? Then the menu would be hidden too: use the
  fixed corner container from the spec, or the right end of the `AppBar`.
- No drawer at all: use the fixed corner container.

### Components

| Part | MUI component | Notes |
|---|---|---|
| Circle | `IconButton` wrapping an `Avatar` | Avatar `sx={{ bgcolor: 'secondary.main', color: 'secondary.contrastText' }}`. The `IconButton` gets `aria-label`, `aria-expanded`, `aria-haspopup="dialog"`; wrap it in a `Tooltip` with the name instead of `title`. |
| Popup | `Popover` anchored to the button | `anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}`, `transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}`: opens to the right of the drawer, bottom-aligned with the avatar. Popover already closes on Escape and click-away and returns focus to the button. Paper via `slotProps.paper` (`PaperProps` is gone in MUI 7+). |
| Name / email | `Typography` `variant="h6"` / `variant="body2" color="text.secondary"` | |
| Role chips | `Stack direction="row" flexWrap="wrap" gap={1}` of `Chip`s | Use the chip size the app uses elsewhere; don't restyle it. |
| Details / Logout | `ButtonGroup size="small"` with `Button variant="contained" href=…` and `Button variant="outlined" href=…` | `href` makes MUI render an `<a>`. A child's `variant` overrides the group's. |
| Edit roles | `Button variant="text" size="small"` | |
| Reset roles | `Button variant="text" size="small"`, same as Edit roles | Only while previewing. |
| Preview dot | `Badge variant="dot" color="warning" overlap="circular"` around the `Avatar` | `invisible={!previewing}`. |
| Footer | `Box sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', px: 2.5, py: 2 }}` | Environment `Typography variant="overline"`; version `fontFamily: 'monospace'`; links `Link color="inherit" underline="always"`. Reuse the app's date formatting helper if it has one. |
| Edit dialog | `Dialog fullWidth maxWidth="lg"` (lg = 1200px) | Header: `AppBar position="relative"` + `Toolbar` with a close `IconButton edge="start"`, the title `Typography variant="h6" sx={{ flex: 1 }} id=…` (point `aria-labelledby` at it), and `Button color="inherit"` for Cancel and OK. Body: `DialogContent`. Dialog traps focus and returns it to the Edit button. If the app already has its own dialog component with this header, use that. |
| Dialog columns | `Box sx={{ columnWidth: 220, columnGap: 4 }}` | One `FormControl component="fieldset"` per group with `sx={{ display: 'flex', breakInside: 'avoid', mb: 2 }}`, heading `FormLabel component="legend"` styled as `h6`, items in a `FormGroup`. |
| Checkbox rows | `FormControlLabel control={<Checkbox size="small" />}` | Role rows: `onMouseEnter`/`onMouseLeave` and `onFocus`/`onBlur` set the hovered role. Highlighted action rows: `sx={{ bgcolor: 'action.selected', m: 0, width: '100%' }}`. |

### Theme mapping

| Role | MUI theme value |
|---|---|
| `--um-primary` / `-hover` / `--um-on-primary` | `palette.primary.main` / `.dark` / `.contrastText` (comes with `Button color="primary"`) |
| `--um-surface`, `--um-on-surface`, `--um-muted` | `background.paper`, `text.primary`, `text.secondary` |
| `--um-chip`, `--um-hover`, `--um-border` | the `Chip` default, `action.hover`, `divider` |
| `--um-accent` / `-hover` / `--um-on-accent` | `palette.secondary.main` / `.dark` / `.contrastText` (or `.light` if the app uses that for avatars) |
| `--um-focus` | MUI's own focus-visible ripple on `IconButton` |
| `--um-header` / `--um-on-header` | the `AppBar`'s colour (inherits the app's AppBar theme) |
| `--um-highlight` | `action.selected` |
| `--um-backdrop` | the `Dialog`'s default backdrop |
| `--um-preview` | `palette.warning.main` |

```tsx
const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
const open = Boolean(anchorEl)

<Box sx={{ mt: 'auto', p: 1, pb: 2 }}>
  <Tooltip title={user.name} placement="right">
    <IconButton aria-label={`Signed in as ${user.name}`} aria-haspopup="dialog" aria-expanded={open}
                onClick={(e) => setAnchorEl(open ? null : e.currentTarget)}>
      <Avatar sx={{ bgcolor: 'secondary.main', color: 'secondary.contrastText' }}>{initials(user.name)}</Avatar>
    </IconButton>
  </Tooltip>
  <Popover open={open} anchorEl={anchorEl} onClose={() => setAnchorEl(null)}
           anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
           transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
           slotProps={{ paper: { role: 'dialog', 'aria-label': 'Signed-in user', sx: { width: 320 } } }}>
    {/* body: name, email, chips, ButtonGroup; then the footer Box */}
  </Popover>
</Box>
```

## Checklist

- [ ] `current-user` endpoint requires a signed-in user only, returns roles and `IVersionInfo`.
- [ ] A user without roles sees the circle and `No roles`.
- [ ] Details opens `/serviceInfo/auth/info`; Logout signs out and lands back on `/`.
- [ ] The dev server proxies the API prefix, `/serviceInfo` and `/.auth` (keeping the Host header for `/.auth`).
- [ ] The pipeline writes `version.json` (**version-json** skill); after a deploy the footer shows build and commit,
      not the appsettings defaults.
- [ ] Locally, the footer hides rows with empty values.
- [ ] Hand cursor on the circle; Escape and clicking outside close the popup.
- [ ] MUI app with a navigation drawer: the menu sits at the bottom of the drawer and fits the collapsed rail.
- [ ] If roles affect the UI: admins (by real role) see `Edit roles` or `Edit roles/actions` on its own line under
      the chips, and keep seeing it after unticking `admin`.
- [ ] All UI role/action checks go through the effective selection; OK re-renders the UI, Cancel/Escape discard.
- [ ] Ticking/unticking a role ticks/unticks its actions; hovering a role highlights its actions.
- [ ] `rolesAndActions` / `actionGroups` are only sent to admins; the backend still authorizes on real roles.
- [ ] While previewing: amber dot on the circle, `(preview)` after the chips, and `Reset roles` (above the edit
      button, same style) goes back to the real roles in one click. OK keeps the user popup open.
