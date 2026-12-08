"""Print the private catalog for a project. Run from the project or pass its path."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", nargs="?", type=Path, default=Path.cwd())
    args = parser.parse_args()
    root = args.project.resolve(strict=True)
    # Git lists the main worktree first, even from a linked worktree or a subdirectory.
    listing = subprocess.run(
        ["git", "-C", str(root), "worktree", "list", "--porcelain", "-z"],
        capture_output=True,
        env={**os.environ, "LC_ALL": "C"},
    )
    if listing.returncode == 0:
        first = listing.stdout.split(b"\0", 1)[0]
        if not first.startswith(b"worktree "):
            sys.exit("Git returned no main worktree")
        root = Path(os.fsdecode(first[len(b"worktree "):])).resolve()
    elif b"not a git repository" not in listing.stderr:
        sys.exit(os.fsdecode(listing.stderr).strip())

    digest = hashlib.sha256(os.fsencode(root)).hexdigest()[:16]
    base = Path.home() / ".local/share/clarkglenn-agent/catalogs"
    catalog = base / f"{root.name[:48]}-{digest}"
    os.umask(0o077)
    catalog.mkdir(parents=True, exist_ok=True)
    print(catalog)


if __name__ == "__main__":
    main()
