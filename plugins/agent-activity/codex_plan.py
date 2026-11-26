"""Publish Codex exploration and plans in Herdr."""

from contextlib import closing
import json
import os
from pathlib import Path
import re
import sqlite3
import sys


STATES = {"pending", "in_progress", "completed"}
TURN_PHASES = {"UserPromptSubmit": "Starting", "PreModelRequest": "Working"}
PROPOSAL = re.compile(r"(?ms)^<proposed_plan>[ \t]*\r?\n(.*?)^</proposed_plan>[ \t]*\r?$")
TASK = re.compile(r"(?m)^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[([ xX-])\][ \t]+([^\r\n]+)")
TASK_STATES = {" ": "pending", "-": "in_progress", "x": "completed"}
FENCED_CODE = re.compile(r"(?ms)^ {0,3}(`{3,}|~{3,})[^\n]*\n.*?(?:^ {0,3}\1[ `~\t]*$|\Z)")
LIST_ITEM = re.compile(r"(?m)^(?: {0,3})(?:[-*+]|\d+[.)])[ \t]+(.+)$")
SHELL_CHECKS = (
    (r"(?:rg|grep|find)\b", "Searching project files", "Searched project files"),
    (r"(?:cat|sed|head|tail|nl)\b", "Inspecting files", "Inspected files"),
    (r"git(?:[ \t]+-C[ \t]+\S+)?[ \t]+(?:status|diff|show|log|ls-files|rev-parse)\b",
     "Checking Git context", "Checked Git context"),
    (r"dotnet[ \t]+--(?:info|list-sdks|list-runtimes|version)\b", "Checking .NET tooling", "Checked .NET tooling"),
)


def codex_home():
    return Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).expanduser().resolve()


def cache_path():
    return codex_home() / "herdr-agent-activity-plans.sqlite3"


def read_checklist(session, turn):
    path = cache_path()
    if not path.is_file():
        return []
    try:
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.1)) as db:
            row = db.execute(
                "SELECT steps FROM checklists WHERE session_id = ? AND turn_id = ?",
                (session, turn),
            ).fetchone()
        return json.loads(row[0]) if row else []
    except (sqlite3.Error, ValueError):
        return []


def proposed_plan(payload, session, turn):
    message = payload.get("last_assistant_message")
    match = PROPOSAL.search(message) if isinstance(message, str) else None
    if match:
        return match.group(1)

    # The client can split a published plan into a separate transcript item.
    transcript = payload.get("transcript_path")
    if not isinstance(transcript, str) or not Path(transcript).name.endswith(f"-{session}.jsonl"):
        return
    try:
        with open(transcript, "rb") as stream:
            end = stream.seek(0, os.SEEK_END)
            stream.seek(max(0, end - 1024 * 1024))
            lines = stream.read().splitlines()
    except OSError:
        return
    for line in reversed(lines):
        if b'"item_completed"' not in line or b'"Plan"' not in line:
            continue
        try:
            record = json.loads(line)
        except ValueError:
            continue
        event = record.get("payload", {})
        item = event.get("item", {})
        if (record.get("type") == "event_msg" and event.get("type") == "item_completed"
                and event.get("turn_id") == turn and item.get("type") == "Plan"):
            text = item.get("text")
            if isinstance(text, str):
                return text


def execution_plan(payload):
    tool_input = payload.get("tool_input")
    plan = tool_input.get("plan") if isinstance(tool_input, dict) else None
    if not isinstance(plan, list):
        return
    steps = []
    for item in plan:
        if not isinstance(item, dict):
            return
        text, status = item.get("step"), item.get("status")
        if not isinstance(text, str) or not isinstance(status, str) or status not in STATES:
            return
        steps.append((text, status))
    return steps


def exploration_action(payload):
    event = payload.get("hook_event_name")
    if event not in {"PreToolUse", "PostToolUse"}:
        return
    started = event == "PreToolUse"
    tool = payload.get("tool_name", "")
    if tool == "Bash":
        arguments = payload.get("tool_input")
        command = arguments.get("command") if isinstance(arguments, dict) else None
        if isinstance(command, str):
            for pattern, running, completed in SHELL_CHECKS:
                if re.match(pattern, command.lstrip()):
                    return running if started else completed
    if isinstance(tool, str) and tool.startswith("mcp__"):
        name = tool.rsplit("__", 1)[-1]
        if re.match(r"(?:search|lookup|read|list)(?:_|$)", name):
            return "Looking up information" if started else "Looked up information"


def visible_observations(session, turn, history_home=None):
    from activity import preview

    path = (Path(history_home) if history_home else codex_home()) / "thread_history_1.sqlite"
    if not path.is_file():
        return {}
    try:
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.1)) as db:
            web, = db.execute(
                "SELECT count(*) FROM thread_items "
                "WHERE thread_id = ? AND turn_id = ? AND item_type = 'webSearch'",
                (session, turn),
            ).fetchone()
            rows = db.execute(
                "SELECT item_type, CASE item_type WHEN 'agentMessage' THEN "
                "substr(json_extract(item_json, '$.text'), 1, 200) "
                "ELSE json_extract(item_json, '$.summary') END FROM thread_items "
                "WHERE thread_id = ? AND turn_id = ? AND "
                "((item_type = 'agentMessage' AND json_extract(item_json, '$.phase') = 'commentary') "
                "OR (item_type = 'reasoning' AND json_array_length(item_json, '$.summary') > 0)) "
                "ORDER BY rollout_ordinal DESC LIMIT 5",
                (session, turn),
            ).fetchall()
            commentary_steps = []
            messages = db.execute(
                "SELECT json_extract(item_json, '$.text') FROM thread_items "
                "WHERE thread_id = ? AND turn_id = ? AND item_type = 'agentMessage' "
                "AND json_extract(item_json, '$.phase') = 'commentary' "
                "AND (instr(item_json, '[ ]') OR instr(lower(item_json), '[x]') OR instr(item_json, '[-]')) "
                "ORDER BY rollout_ordinal DESC",
                (session, turn),
            )
            for text, in messages:
                if isinstance(text, str):
                    commentary_steps = [
                        (step.strip(), TASK_STATES[marker.lower()])
                        for marker, step in TASK.findall(FENCED_CODE.sub("", text)) if step.strip()
                    ]
                    if commentary_steps:
                        break
        notes = []
        for kind, value in reversed(rows):
            parts = [TASK.sub("", value)] if kind == "agentMessage" else json.loads(value)
            notes.extend(text for part in parts if (text := preview(part)))
        return {"web": web, "notes": list(dict.fromkeys(notes))[-4:], "commentary_steps": commentary_steps}
    except (sqlite3.Error, ValueError):
        return {}


def capture(payload):
    if payload.get("hook_event_name") != "PostToolUse" or payload.get("tool_name") != "update_plan":
        return
    steps = execution_plan(payload)
    if steps is None:
        return

    path = cache_path()
    os.close(os.open(path, os.O_CREAT | os.O_WRONLY, 0o600))
    with closing(sqlite3.connect(path, timeout=0.2)) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS checklists (session_id TEXT, turn_id TEXT, steps TEXT, "
            "PRIMARY KEY (session_id, turn_id))"
        )
        db.execute(
            "INSERT INTO checklists VALUES (?, ?, ?) ON CONFLICT (session_id, turn_id) "
            "DO UPDATE SET steps = excluded.steps",
            (payload["session_id"], payload["turn_id"], json.dumps(steps)),
        )
    return steps


def handle(event):
    if not isinstance(event, dict):
        return
    session, turn = event.get("session_id"), event.get("turn_id")
    if not all(isinstance(value, str) and value for value in (session, turn)):
        return
    kind = event.get("hook_event_name")
    phase = TURN_PHASES.get(kind)
    steps = capture(event)
    proposal = None
    answer = None
    if kind == "Stop":
        proposal = proposed_plan(event, session, turn)
        if proposal:
            items = [item for _, item in TASK.findall(proposal)] or LIST_ITEM.findall(proposal)
            steps = [(item.strip(), "pending") for item in items if item.strip()]
        message = event.get("last_assistant_message")
        answer = message if isinstance(message, str) else ""
        answer = PROPOSAL.sub(lambda match: match.group(1).rstrip(), answer).strip("\n") or proposal
    action = exploration_action(event)
    tool_id = event.get("tool_use_id")
    if not isinstance(tool_id, str) or not tool_id:
        tool_id = None
        if kind == "PreToolUse":
            return
    if not (phase or steps is not None or action or kind in {"PostModelRequest", "Stop"}):
        return

    from checklist import publish

    observations = {} if phase or kind == "PreToolUse" else visible_observations(session, turn)
    if kind == "PostModelRequest" and not any(observations.values()):
        return
    publish(
        event.get("cwd"), session, turn, steps,
        proposed=bool(proposal), action=action, answer=answer,
        observations=observations, finished=kind == "Stop",
        tool_id=tool_id, starting=kind == "PreToolUse", phase=phase,
    )


if __name__ == "__main__":
    event = None
    try:
        event = json.load(sys.stdin)
        if os.environ.get("HERDR_ENV") == "1":
            handle(event)
    except (OSError, sqlite3.Error, ValueError):
        pass
    finally:
        if isinstance(event, dict) and event.get("hook_event_name") in {"UserPromptSubmit", "Stop"}:
            print("{}")
