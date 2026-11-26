from __future__ import annotations

import fcntl
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time
import unicodedata
from contextlib import closing, contextmanager

from codex_plan import codex_home, read_checklist
from dashboard import Agent, Board, run

PLUGIN = "local.agent-activity"
ACTIVE = {"working", "blocked"}
STATUSES = {"working": "Working", "blocked": "Needs input", "done": "Done", "idle": "Idle"}
ACTIVITIES = {
    "commandExecution": "Shell command",
    "fileChange": "File edit",
    "webSearch": "Web search",
    "mcpToolCall": "MCP tool",
    "dynamicToolCall": "Tool call",
    "collabAgentToolCall": "Coordinating work",
    "sleep": "Waiting",
    "plan": "Plan update",
}
TURN_STATUS = {"inProgress": "Working", "completed": "Done", "interrupted": "Stopped", "failed": "Failed"}


def herdr(*args):
    response = subprocess.run(
        [os.environ.get("HERDR_BIN_PATH", "herdr"), *args],
        capture_output=True, text=True, check=True, timeout=5,
    )
    return json.loads(response.stdout)["result"]


def manage(mode):
    if os.environ.get("HERDR_ENV") != "1":
        return
    automatic = mode == "auto"
    event = json.loads(os.environ.get("HERDR_PLUGIN_EVENT_JSON", "{}")).get("data", {})
    if automatic and event.get("agent_status") not in ACTIVE | {None}:
        return

    socket = Path(os.environ["HERDR_SOCKET_PATH"])
    directory = Path(os.environ["HERDR_PLUGIN_STATE_DIR"])
    key = hashlib.sha256(os.fsencode(socket)).hexdigest()[:16]
    state_path = directory / f"{key}.json"
    with (directory / f"{key}.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        revision = socket.stat().st_mtime_ns
        state = json.loads(state_path.read_text()) if state_path.exists() else {}
        tabs = state.get("tabs", {}) if state.get("server") == revision else {}
        panes = herdr("pane", "list")["panes"]
        context = json.loads(os.environ.get("HERDR_PLUGIN_CONTEXT_JSON", "{}"))
        pane_id = context.get("focused_pane_id")
        if automatic or not pane_id:
            pane_id = next((p["pane_id"] for p in panes if p["focused"]), None)
        target = next((p for p in panes if p["pane_id"] == pane_id), None)
        if target is None:
            return

        tab = target["tab_id"]
        tab_panes = [p for p in panes if p["tab_id"] == tab]
        if automatic and event.get("pane_id") and not any(
            p["pane_id"] == event["pane_id"] for p in tab_panes
        ):
            return

        board = next((p for p in tab_panes if p["terminal_id"] in tabs.values()), None)
        if automatic:
            if board or tab in tabs:
                return
            agents = [p for p in tab_panes if p.get("agent") and p["agent_status"] in ACTIVE]
            if not agents:
                return
            target = next((p for p in agents if p["focused"]), agents[0])

        if board:
            herdr("plugin", "pane", "close", board["pane_id"])
            tabs[tab] = None
        else:
            layout = herdr("pane", "layout", "--pane", target["pane_id"])["layout"]
            if automatic and layout["zoomed"]:
                return
            rect = next(p["rect"] for p in layout["panes"] if p["pane_id"] == target["pane_id"])
            direction = "right" if rect["width"] >= 100 or rect["height"] < 30 else "down"
            result = herdr(
                "plugin", "pane", "open", "--plugin", PLUGIN, "--entrypoint", "activity",
                "--target-pane", target["pane_id"], "--direction", direction, "--no-focus",
            )
            tabs[tab] = result["plugin_pane"]["pane"]["terminal_id"]
        # Only the pane IDs and toggle state are saved. Activity is read on demand.
        tabs = {key: value for key, value in tabs.items() if any(p["tab_id"] == key for p in panes)}
        pending = state_path.with_suffix(".tmp")
        pending.write_text(json.dumps({"server": revision, "tabs": tabs}))
        pending.replace(state_path)


def open_db(path):
    return sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.2)


@contextmanager
def codex_databases():
    codex = codex_home()
    with closing(open_db(codex / "state_5.sqlite")) as state, closing(
        open_db(codex / "thread_history_1.sqlite")
    ) as history:
        yield state, history


def latest_tool(history, thread, turn):
    tool_types = ", ".join("?" for _ in ACTIVITIES)
    item = history.execute(
        f"""
        SELECT item_type, started_at_ms, completed_at_ms,
               json_extract(item_json, '$.commandActions[0].type'),
               json_extract(item_json, '$.commandActions[0].name'),
               json_extract(item_json, '$.commandActions[0].path'),
               json_extract(item_json, '$.changes[0].path'),
               json_extract(item_json, '$.tool')
        FROM thread_items
        WHERE thread_id = ? AND turn_id = ? AND started_at_ms IS NOT NULL
              AND item_type IN ({tool_types})
        ORDER BY (completed_at_ms IS NULL) DESC, rollout_ordinal DESC LIMIT 1
        """,
        (thread, turn, *ACTIVITIES),
    ).fetchone()
    if item is None:
        return None
    kind, started, completed, action, name, path, changed_file, tool = item
    label = ACTIVITIES[kind]
    operation = {"read": "Read", "listFiles": "List files", "search": "Search files"}.get(action)
    if kind == "commandExecution" and operation:
        target = name or (Path(path).name if path else "")
        label = f"{operation} {target}".rstrip()
    if kind == "fileChange" and changed_file:
        label = f"Edit {Path(changed_file).name}"
    if kind == "mcpToolCall" and tool:
        label = f"MCP tool {tool}"
    return clean(label)[:140], started / 1000, completed / 1000 if completed else None


def preview(value, limit=160):
    text = clean(value) if isinstance(value, str) else ""
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def turn_activity(history, thread, agent, paired):
    turn = history.execute(
        "SELECT turn_id, status, started_at, completed_at, first_user_item_id, final_agent_item_id "
        "FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1",
        (thread,),
    ).fetchone()
    if not turn:
        return
    turn_id, status, agent.started, agent.completed, request_id, result_id = turn
    if not paired or status in {"interrupted", "failed"} and agent.status not in {"Working", "Needs input"}:
        agent.status = TURN_STATUS.get(status, "Unknown")

    request = history.execute(
        "SELECT item_json FROM thread_items WHERE thread_id = ? AND turn_id = ? "
        "AND item_type = 'userMessage' ORDER BY (item_id = ?) DESC, rollout_ordinal LIMIT 1",
        (thread, turn_id, request_id),
    ).fetchone()
    if request:
        _, message = transcript_message("userMessage", json.loads(request[0]))
        agent.request = preview(message)
    agent.checklist = [(clean(step), state) for step, state in read_checklist(thread, turn_id)]
    agent.activity = latest_tool(history, thread, turn_id)

    if status == "completed":
        result = history.execute(
            "SELECT substr(json_extract(item_json, '$.text'), 1, 320) FROM thread_items "
            "WHERE thread_id = ? AND turn_id = ? AND item_type = 'agentMessage' "
            "AND (item_id = ? OR json_extract(item_json, '$.phase') IN ('final', 'final_answer')) "
            "ORDER BY (item_id IS ?) DESC, rollout_ordinal DESC LIMIT 1",
            (thread, turn_id, result_id, result_id),
        ).fetchone()
        if result:
            agent.result = preview(result[0])
    elif status == "inProgress" and not agent.checklist:
        progress = history.execute(
            "SELECT substr(json_extract(item_json, '$.text'), 1, 320), "
            "COALESCE(completed_at_ms, started_at_ms, created_at_ms) FROM thread_items "
            "WHERE thread_id = ? AND turn_id = ? AND item_type = 'agentMessage' "
            "AND json_extract(item_json, '$.phase') = 'commentary' "
            "AND trim(json_extract(item_json, '$.text')) <> '' ORDER BY rollout_ordinal DESC LIMIT 1",
            (thread, turn_id),
        ).fetchone()
        if progress:
            text, timestamp = progress
            agent.progress = preview(text), timestamp / 1000 if timestamp else None


def pane_title(pane):
    return clean(pane.get("terminal_title_stripped") or "").partition(" | ")[0].casefold()


def recent_codex_sessions(state, history, panes, reported):
    directories = {}
    for pane in panes:
        directory = pane.get("foreground_cwd") or pane.get("cwd")
        if directory:
            directories.setdefault(directory, set()).add(pane_title(pane))
    cutoff_ms = int((time.time() - 3600) * 1000)
    for directory, titles in sorted(directories.items()):
        candidates = state.execute(
            "SELECT id, name, title, updated_at_ms FROM threads WHERE archived = 0 AND cwd = ? "
            "AND agent_path IS NULL AND attached_thread_parent_id IS NULL "
            "AND NOT EXISTS (SELECT 1 FROM thread_spawn_edges WHERE child_thread_id = threads.id) "
            "ORDER BY updated_at_ms DESC LIMIT 20",
            (directory,),
        )
        for thread, name, title, updated_at in candidates:
            if thread in reported:
                continue
            label = clean(name or title or "Untitled session")
            matched = label.casefold() in titles
            if matched:
                titles.remove(label.casefold())
            agent = Agent(f"Codex · {label}", "Unknown", thread=thread)
            turn_activity(history, thread, agent, paired=False)
            if matched or (agent.status == "Working" and updated_at >= cutoff_ms):
                yield directory, agent


def read_transcript(thread):
    try:
        with codex_databases() as (_, history):
            rows = history.execute(
                "SELECT item_type, item_json FROM thread_items WHERE thread_id = ? "
                "AND item_type IN ('userMessage', 'agentMessage', 'plan') "
                "ORDER BY rollout_ordinal",
                (thread,),
            )
            return tuple(transcript_message(kind, json.loads(payload)) for kind, payload in rows)
    except (sqlite3.Error, ValueError):
        return (("Transcript", "Recorded conversation is unavailable."),)


def transcript_message(kind, item):
    if kind == "userMessage":
        attachments = {"image": "Image", "localImage": "Image", "skill": "Skill"}
        content = [
            (part.get("text") or "") if part.get("type") == "text"
            else f"[{attachments.get(part.get('type'), 'Attachment')}]"
            for part in item.get("content", [])
        ]
        return "You", "\n".join(content)
    if kind == "plan":
        return "Plan", item.get("text", "")
    label = "Progress" if item.get("phase") == "commentary" else "Codex"
    return label, item.get("text", "")


def clean(value):
    # Transcript text is untrusted terminal input. Remove terminal and bidi controls.
    return " ".join("".join(
        " " if char.isspace() else char
        for char in value if char.isspace() or not unicodedata.category(char).startswith("C")
    ).split())


def board_for(panes):
    board = Board()
    reported = {}
    unpaired = []
    for pane in panes:
        status = STATUSES.get(pane["agent_status"], "Unknown")
        heading = clean(pane.get("display_agent") or pane["agent"])
        title = pane.get("label") or pane.get("terminal_title_stripped")
        if title and clean(title) != heading:
            heading += f" · {clean(title)}"
        session = pane.get("agent_session") or {}
        thread = session.get("value") if session.get("kind") == "id" else None
        agent = Agent(heading, status, thread=thread if pane["agent"] == "codex" else None)
        if pane["agent"] != "codex":
            board.agents.append(agent)
        elif thread:
            previous = reported.get(thread)
            if previous is None or (
                status in {"Working", "Needs input"} and previous.status not in {"Working", "Needs input"}
            ):
                reported[thread] = agent
        else:
            unpaired.append((pane, agent))

    board.agents.extend(reported.values())
    matches = set()
    if reported or unpaired:
        try:
            with codex_databases() as (state, history):
                for thread, agent in reported.items():
                    turn_activity(history, thread, agent, paired=True)
                for directory, agent in recent_codex_sessions(
                    state, history, [pane for pane, _ in unpaired], reported
                ):
                    board.agents.append(agent)
                    session_title = agent.name.partition(" · ")[2].casefold()
                    for index, (pane, pending) in enumerate(unpaired):
                        cwd = pane.get("foreground_cwd") or pane.get("cwd")
                        if index not in matches and cwd == directory and pane_title(pane) == session_title:
                            if pending.status == "Needs input":
                                agent.status = pending.status
                            matches.add(index)
        except (sqlite3.Error, ValueError):
            board.message = "Codex history is unavailable."
    board.agents.extend(agent for index, (_, agent) in enumerate(unpaired) if index not in matches)
    if not panes:
        board.message = "Waiting for an agent in this tab."
    return board


def view():
    own_id = os.environ["HERDR_PANE_ID"]

    def load():
        try:
            panes = herdr("pane", "list")["panes"]
        except (subprocess.SubprocessError, ValueError):
            return Board(message="Reconnecting to Herdr…", loading=True)
        own = next((p for p in panes if p["pane_id"] == own_id), None)
        tab = own["tab_id"] if own else os.environ["HERDR_TAB_ID"]
        agents = [p for p in panes if p["tab_id"] == tab and p.get("agent")]
        return board_for(agents)

    run(load, read_transcript)


if __name__ == "__main__":
    try:
        if sys.argv[1] == "view":
            view()
        else:
            manage(sys.argv[1])
    except KeyboardInterrupt:
        pass
    except subprocess.CalledProcessError as error:
        sys.exit(error.stderr.strip() or str(error))
