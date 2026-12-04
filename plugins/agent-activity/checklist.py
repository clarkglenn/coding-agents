"""Open a Herdr checklist pane from Codex plan updates."""

import fcntl
import hashlib
import json
import os
from contextlib import contextmanager
from pathlib import Path
import subprocess
import sys

from activity import PLUGIN, clean, herdr
from codex_plan import codex_home, visible_observations
from dashboard import Agent, Board, run


def plan_target(panes, session, cwd):
    agents = [pane for pane in panes if pane.get("agent") == "codex"]
    calling_pane = os.environ.get("HERDR_PANE_ID")

    def reported_session(pane):
        binding = pane.get("agent_session") or {}
        return binding.get("value") if binding.get("kind") == "id" else None

    matches = [pane for pane in agents if reported_session(pane) == session]
    if not matches and cwd:
        matches = [
            pane for pane in agents if not reported_session(pane)
            and cwd in (pane.get("foreground_cwd"), pane.get("cwd"))
        ]
    return next(
        (pane for pane in matches if pane["pane_id"] == calling_pane),
        matches[0] if len(matches) == 1 else None,
    )


def state_path(tab):
    binary = os.environ.get("HERDR_BIN_PATH", "herdr")
    config_dir = subprocess.check_output(
        [binary, "plugin", "config-dir", PLUGIN], text=True, timeout=2
    ).strip()
    socket = Path(os.environ["HERDR_SOCKET_PATH"])
    key = hashlib.sha256(f"{socket}:{socket.stat().st_mtime_ns}:{tab}".encode()).hexdigest()[:24]
    directory = Path(config_dir) / "checklists"
    directory.mkdir(mode=0o700, exist_ok=True)
    return directory / f"{key}.json"


def read_state(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


@contextmanager
def locked_state(target):
    path = state_path(target["tab_id"])
    with path.with_suffix(".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield path, read_state(path)


def save_state(path, state):
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps(state), encoding="utf-8")
    pending.replace(path)


def open_checklist(target, path):
    layout = herdr("pane", "layout", "--pane", target["pane_id"])["layout"]
    rect = next(pane["rect"] for pane in layout["panes"] if pane["pane_id"] == target["pane_id"])
    direction = "right" if rect["width"] >= 100 or rect["height"] < 30 else "down"
    result = herdr(
        "plugin", "pane", "open", "--plugin", PLUGIN, "--entrypoint", "checklist",
        "--target-pane", target["pane_id"], "--direction", direction, "--no-focus",
        "--env", f"AGENT_CHECKLIST_PATH={path}",
    )
    return result["plugin_pane"]["pane"]["pane_id"]


def existing_pane(panes, state):
    return next((pane for pane in panes if pane["pane_id"] == state.get("pane")), None)


def publish(
    cwd, session, turn, steps=None, *,
    proposed=False, action=None, observations=None, finished=False, tool_id=None, starting=False,
    phase=None, answer=None,
):
    observations = observations or {}
    has_plan = len(steps or ()) >= (1 if proposed else 2)
    try:
        panes = herdr("pane", "list")["panes"]
        target = plan_target(panes, session, cwd)
        if not target:
            return
        with locked_state(target) as (path, state):
            same_turn = state.get("session") == session and state.get("turn") == turn
            if not (same_turn or phase or has_plan or action or answer
                    or any(observations.values())):
                return
            visible = existing_pane(herdr("pane", "list")["panes"], state)
            if not same_turn:
                state.clear()
                state.update(
                    session=session, turn=turn, history_home=str(codex_home()),
                    pane=visible["pane_id"] if visible else None,
                )
            if steps is not None:
                state.update(steps=steps, proposed=proposed)
            if phase:
                state["phase"] = phase
            if action and starting:
                state.setdefault("active_checks", {})[tool_id] = action
            elif action:
                state.get("active_checks", {}).pop(tool_id, None)
                checks = state.setdefault("checks", {})
                checks[action] = checks.get(action, 0) + 1
            if finished:
                state.pop("active_checks", None)
                if answer:
                    state["answer"] = answer
            state.update(observations)
            state["finished"] = finished
            if visible or (same_turn and state.get("pane")):
                save_state(path, state)
            else:
                state["pane"] = None
                save_state(path, state)
                state["pane"] = open_checklist(target, path)
                save_state(path, state)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError):
        return


def toggle():
    context = json.loads(os.environ.get("HERDR_PLUGIN_CONTEXT_JSON", "{}"))
    panes = herdr("pane", "list")["panes"]
    target = next((pane for pane in panes if pane["pane_id"] == context.get("focused_pane_id")), None)
    if not target:
        return
    with locked_state(target) as (path, state):
        if not any(state.get(key) for key in (
            "phase", "steps", "commentary_steps", "checks", "active_checks", "web", "notes", "answer",
        )):
            return
        pane = existing_pane(panes, state)
        if pane:
            herdr("plugin", "pane", "close", pane["pane_id"])
        else:
            state["pane"] = open_checklist(target, path)
            save_state(path, state)


def view():
    path = Path(os.environ["AGENT_CHECKLIST_PATH"])

    def load():
        state = read_state(path)
        live = {}
        if not state.get("finished") and state.get("session") and state.get("turn"):
            live = visible_observations(state["session"], state["turn"], state.get("history_home"))
        commentary_steps = live.get("commentary_steps") or state.get("commentary_steps", [])
        steps = [(clean(step), status) for step, status in state.get("steps", commentary_steps)]
        counts = dict(state.get("checks", {}))
        web = max(state.get("web", 0), live.get("web", 0))
        if web:
            counts["Searched online sources"] = web
        checks = [f"{label} ×{count}" if count > 1 else label for label, count in counts.items()]
        active_checks = list(state.get("active_checks", {}).values())
        notes = live.get("notes") or state.get("notes", [])
        answer = state.get("answer", "")
        if not (state.get("phase") or steps or checks or active_checks or notes or answer):
            return Board(message="Waiting for task activity.", title="Agent Checklist")
        if state.get("proposed"):
            status = "Proposed"
        elif state.get("finished") and answer:
            status = "Done"
        elif steps:
            status = "Done" if all(status == "completed" for _, status in steps) else "Working"
        elif checks or active_checks or notes:
            status = "Explored" if state.get("finished") else "Exploring"
        else:
            status = "Done" if state.get("finished") else state["phase"]
        agent = Agent(
            "Codex", status, checklist=steps, checks=checks, active_checks=active_checks, notes=notes, answer=answer,
        )
        return Board([agent], title="Agent Checklist")

    run(load, lambda _: ())


if __name__ == "__main__" and os.environ.get("HERDR_ENV") == "1":
    if sys.argv[1] == "view":
        view()
    else:
        toggle()
