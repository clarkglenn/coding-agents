#!/usr/bin/env python3
"""Resolve the calling Herdr pane, then show a diagram using the installed plugin."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys


def api(*args):
    proc = subprocess.run(["herdr", *args], capture_output=True, text=True, timeout=10)
    if proc.returncode:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    return json.loads(proc.stdout)["result"]


def ancestors():
    proc = subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True,
                          text=True, check=True, timeout=5)
    parents = dict(tuple(map(int, row.split())) for row in proc.stdout.splitlines())
    result = set()
    pid = os.getpid()
    while pid > 1 and pid not in result:
        result.add(pid)
        pid = parents.get(pid, 0)
    return result


def resolve_pane(explicit):
    thread = os.environ.get("CODEX_THREAD_ID") or os.environ.get("CODEX_SESSION_ID")
    cache = (Path.home() / ".local/state/diagram-fast" / (thread + ".json")) if thread and all(c.isalnum() or c == "-" for c in thread) else None

    def remember(pane):
        if cache:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps({"terminal_id": pane["terminal_id"],
                                         "socket": os.environ.get("HERDR_SOCKET_PATH")}))
        return pane["pane_id"]

    if explicit:
        return remember(api("pane", "get", explicit)["pane"])
    panes = api("pane", "list")["panes"]
    if cache and cache.exists():
        saved = json.loads(cache.read_text())
        if saved.get("socket") == os.environ.get("HERDR_SOCKET_PATH"):
            for pane in panes:
                if pane.get("terminal_id") == saved.get("terminal_id"):
                    return pane["pane_id"]
    lineage = ancestors()

    def owns_process(pane):
        info = api("pane", "process-info", "--pane", pane)["process_info"]
        pids = {info.get("shell_pid"), info.get("foreground_process_group_id")}
        pids.update(p.get("pid") for p in info.get("foreground_processes", []))
        return bool(lineage.intersection(pids))

    inherited = os.environ.get("HERDR_PANE_ID")
    if inherited:
        try:
            if owns_process(inherited):
                return remember(api("pane", "get", inherited)["pane"])
        except RuntimeError:
            pass
    # Check likely candidates first; never infer identity from focus or cwd alone.
    cwd = str(Path.cwd())
    panes.sort(key=lambda p: p.get("foreground_cwd", p.get("cwd")) != cwd)
    for pane in panes:
        pane_id = pane["pane_id"]
        if pane_id == inherited:
            continue
        try:
            if owns_process(pane_id):
                return remember(pane)
        except RuntimeError:
            continue
    raise RuntimeError("Cannot identify the calling pane. Supply --pane with its live ID.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", default="-", help="diagram file or stdin")
    parser.add_argument("--title", required=True)
    parser.add_argument("--pane", help="explicit live source pane; normally detected")
    parser.add_argument("--format", choices=["mermaid", "plantuml", "structurizr", "d2", "graphviz", "image"])
    args = parser.parse_args()
    if os.environ.get("HERDR_ENV") != "1":
        parser.error("Run this command inside Herdr.")
    try:
        pane = resolve_pane(args.pane)
        command = ["herdr-diagram", "show", "--pane", pane, "--title", args.title]
        if args.format:
            command.extend(["--format", args.format])
        command.append(args.file)
        # Keep inherited context consistent for the CLI and any viewer it starts.
        env = dict(os.environ, HERDR_PANE_ID=pane, HERDR_WORKSPACE_ID=pane.split(":")[0])
        current = api("pane", "get", pane)["pane"]
        if current.get("tab_id"):
            env["HERDR_TAB_ID"] = current["tab_id"]
        proc = subprocess.run(command, env=env, text=True, stdout=subprocess.PIPE)
        print(proc.stdout, end="")
        if proc.returncode:
            return proc.returncode
        if "queued;" in proc.stdout:
            print("Diagram queued; viewer opening is not confirmed.", file=sys.stderr)
            return 1
        return 0
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"diagram-fast: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
