import fcntl
import hashlib
import json
import os
import re
import shlex
import socket
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime
from pathlib import Path

TEST_COMMAND = re.compile(
    r"^\s*(dotnet[ \t]+test"
    r"|(?:npm|pnpm|yarn|bun)[ \t]+(?:run[ \t]+)?test(?::[\w-]+)*"
    r"|(?:npx[ \t]+|pnpm[ \t]+exec[ \t]+|bunx[ \t]+)?(?:vitest|jest)"
    r"|pytest)(?=\s|[;&|]|$)"
)
ANSI_ESCAPE = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")
CLOSE_DELAY = 5


def herdr(*args):
    return subprocess.run(
        ["herdr", "pane", *args], capture_output=True, text=True, timeout=2
    )


def open_pane(parent, log, offset):
    if herdr("get", parent).returncode:
        return None
    result = herdr("split", parent, "--direction", "right", "--no-focus")
    result.check_returncode()
    pane = json.loads(result.stdout)["result"]["pane"]["pane_id"]
    viewer = shlex.join(["python3", str(Path(__file__).resolve()), "--watch", pane, str(log), str(offset)])
    follow = herdr("run", pane, viewer)
    if follow.returncode:
        herdr("close", pane)
        follow.check_returncode()
    herdr("rename", pane, "Tests")
    return pane


def pane_is_focused(pane):
    result = herdr("get", pane)
    result.check_returncode()
    return json.loads(result.stdout)["result"]["pane"]["focused"]


def watch_focus(pane, keep_open):
    try:
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(2)
            client.connect(os.environ["HERDR_SOCKET_PATH"])
            request = {
                "id": "test-pane-focus",
                "method": "events.subscribe",
                "params": {"subscriptions": [{"type": "pane.focused"}]},
            }
            client.sendall((json.dumps(request) + "\n").encode())
            with client.makefile("rb") as events:
                response = json.loads(events.readline())
                if response.get("result", {}).get("type") != "subscription_started":
                    keep_open.set()
                    return
                if pane_is_focused(pane):
                    keep_open.set()
                    return
                client.settimeout(None)
                for line in events:
                    event = json.loads(line)
                    if event.get("data", {}).get("pane_id") == pane:
                        keep_open.set()
                        return
    except (KeyError, OSError, ValueError, subprocess.SubprocessError):
        pass
    keep_open.set()


def watch_pane(pane, log, offset):
    keep_open = threading.Event()
    threading.Thread(target=watch_focus, args=(pane, keep_open), daemon=True).start()
    running = set()
    deadline = float("inf")
    with open(log, encoding="utf-8") as stream:
        stream.seek(int(offset))
        while True:
            fcntl.flock(stream, fcntl.LOCK_EX)
            for line in stream:
                entry = json.loads(line)
                print(entry["message"], flush=True)
                if entry["starting"]:
                    running.add(entry["id"])
                    deadline = float("inf")
                else:
                    running.discard(entry["id"])
                    if not running:
                        deadline = time.monotonic() + CLOSE_DELAY
            if time.monotonic() >= deadline and not keep_open.is_set():
                if not pane_is_focused(pane) and not keep_open.is_set():
                    herdr("close", pane)
                    return
                keep_open.set()
            fcntl.flock(stream, fcntl.LOCK_UN)
            time.sleep(0.1)


def output_text(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "\n".join(filter(None, map(output_text, value)))
    if isinstance(value, dict):
        fields = ("stdout", "stderr", "output", "text", "content")
        return "\n".join(filter(None, (output_text(value.get(key)) for key in fields)))
    return ""


def show_test_event(event, parent):
    command = TEST_COMMAND.match(event.get("tool_input", {}).get("command", ""))
    session = event.get("session_id")
    if command is None or not session:
        return

    event_name = event.get("hook_event_name")
    if event_name not in ("PreToolUse", "PostToolUse", "PostToolUseFailure"):
        return

    key = hashlib.sha256(f"{parent}:{session}".encode()).hexdigest()[:24]
    directory = Path(tempfile.gettempdir()) / f"herdr-tests-{os.getuid()}"
    directory.mkdir(mode=0o700, exist_ok=True)
    log = directory / f"{key}.jsonl"
    pane_file = directory / f"{key}.viewer"
    runner = " ".join(command.group(1).split())
    timestamp = datetime.now().strftime("%H:%M:%S")

    with log.open("a", encoding="utf-8") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        offset = stream.seek(0, os.SEEK_END)
        starting = event_name == "PreToolUse"
        if starting:
            status = "Starting"
        elif event_name == "PostToolUseFailure":
            status = "Interrupted" if event.get("is_interrupt") else "Failed"
        else:
            status = "Finished"
        message = f"[{timestamp}] {status} {runner}"
        response = output_text(event.get("tool_response") or event.get("error"))
        response = ANSI_ESCAPE.sub("", response)
        response = "".join(c for c in response if c.isprintable() or c in "\n\t")
        if response.strip():
            message += "\n" + response.rstrip()[-4000:]
        entry = {"id": event.get("tool_use_id") or runner, "starting": starting, "message": message}
        stream.write(json.dumps(entry) + "\n")
        stream.flush()
        if starting:
            pane = pane_file.read_text().strip() if pane_file.exists() else ""
            if not pane or herdr("get", pane).returncode:
                pane = open_pane(parent, log, offset)
                if pane:
                    pane_file.write_text(pane, encoding="utf-8")


def main():
    pane = os.environ.get("HERDR_PANE_ID")
    if os.environ.get("HERDR_ENV") != "1" or not pane:
        return
    try:
        if sys.argv[1:2] == ["--watch"]:
            watch_pane(*sys.argv[2:])
        else:
            show_test_event(json.load(sys.stdin), pane)
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
        print(f"Herdr test pane: {error}", file=sys.stderr)


if __name__ == "__main__":
    main()
