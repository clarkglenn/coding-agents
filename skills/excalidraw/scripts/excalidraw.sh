#!/bin/sh
# Runs the Excalidraw CLI: the repo's own @excalidraw/cli if it has one (pinned
# version), otherwise the version pinned below via npx.
root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
bin="$root/node_modules/.bin/excalidraw"
[ -x "$bin" ] && exec "$bin" "$@"
if grep -qs '"@excalidraw/cli"' "$root/package.json"; then
  # Yarn Plug'n'Play has no node_modules; its install leaves .pnp.cjs instead.
  [ -f "$root/.pnp.cjs" ] && exec yarn run excalidraw "$@"
  echo "excalidraw.sh: $root/package.json lists @excalidraw/cli but it isn't installed;" \
    "run the repo's install (e.g. yarn install, npm install) and retry" >&2
  exit 1
fi
exec npx -y @excalidraw/cli@1.2.0 "$@"
