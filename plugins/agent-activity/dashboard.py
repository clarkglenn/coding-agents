from __future__ import annotations

import curses
from dataclasses import dataclass, field
from functools import lru_cache
import time
import unicodedata


SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
STATUS_ICON = {"Needs input": "!", "Done": "✓", "Idle": "○", "Unknown": "?", "Failed": "×",
               "Stopped": "■", "Closed": "■", "Proposed": "○", "Explored": "•"}
STATUS_COLOR = {
    "Working": curses.COLOR_CYAN, "Needs input": curses.COLOR_YELLOW, "Done": curses.COLOR_GREEN,
    "Failed": curses.COLOR_RED, "Stopped": curses.COLOR_YELLOW, "Exploring": curses.COLOR_CYAN,
    "Starting": curses.COLOR_CYAN,
}
ACTIVE = {"Working", "Needs input"}
CHECKLIST_MARKERS = {
    "completed": ("☑", "Done"),
    "in_progress": ("☐", "Working"),
}


@dataclass
class Agent:
    name: str
    status: str
    activity: tuple[str, float, float | None] | None = None
    request: str = ""
    progress: tuple[str, float | None] | None = None
    result: str = ""
    checklist: list[tuple[str, str]] = field(default_factory=list)
    started: float | None = None
    completed: float | None = None
    thread: str | None = None
    checks: list[str] = field(default_factory=list)
    active_checks: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    answer: str = ""


@dataclass
class Board:
    agents: list[Agent] = field(default_factory=list)
    message: str = ""
    loading: bool = False
    title: str = "Agent Activity"


@dataclass(frozen=True)
class Row:
    parts: tuple[tuple[str, str], ...]
    selected: bool = False


def char_width(char):
    if unicodedata.combining(char) or unicodedata.category(char) in {"Mn", "Me", "Cf"}:
        return 0
    return 2 if unicodedata.east_asian_width(char) in {"W", "F"} else 1


def text_width(text):
    return sum(map(char_width, text))


def clip(text, width):
    columns = 0
    for end, char in enumerate(text):
        columns += char_width(char)
        if columns > width:
            return text[:end]
    return text


def abbreviate(text, width):
    return text if text_width(text) <= width else clip(text, width - 1).rstrip() + "…"


def duration(seconds):
    minutes, seconds = divmod(max(0, int(seconds)), 60)
    hours, minutes = divmod(minutes, 60)
    if hours:
        return f"{hours}h {minutes:02d}m"
    return f"{minutes}m {seconds:02d}s" if minutes else f"{seconds}s"


def agent_lines(agent, spin, width, now, selected=False):
    active = agent.status in ACTIVE
    icon = spin if agent.status in {"Starting", "Working", "Exploring"} else STATUS_ICON.get(agent.status, "?")
    elapsed = (agent.completed or now) - agent.started if agent.started else 0
    suffix = f" · {duration(elapsed)}" if agent.started and (agent.completed or active) else ""
    status = (f"{icon} {agent.status}{suffix}", agent.status)
    marker = ("› " if selected else "  ", "accent")
    name_width = width - text_width(status[0]) - 4
    if name_width >= 12:
        name = abbreviate(agent.name, name_width)
        gap = " " * (width - text_width(name) - text_width(status[0]) - 2)
        yield Row((marker, (name, "heading"), (gap, "body"), status), selected)
    else:
        yield Row((marker, (abbreviate(agent.name, max(1, width - 2)), "heading")), selected)
        short_status = status[0] if text_width(status[0]) <= width - 2 else f"{icon} {agent.status}"
        yield Row((("  ", "body"), (abbreviate(short_status, max(1, width - 2)), agent.status)))

    if width < 16:
        if agent.answer:
            yield from transcript_lines((("Answer", agent.answer),), width)
        return
    action_is_current = False
    if agent.activity:
        action, started, completed = agent.activity
        if active and not completed:
            yield from detail_lines("Now", f"{action} · {duration(now - started)}", width, "Working")
            action_is_current = True
    if agent.result:
        yield from detail_lines("Result", agent.result, width, "Done" if agent.status == "Done" else "accent")
    if agent.checklist:
        done = sum(state == "completed" for _, state in agent.checklist)
        count = f"  {done}/{len(agent.checklist)}"
        indent = "  │ " if width >= 13 + len(count) else "  "
        count_style = "Done" if done == len(agent.checklist) else "muted"
        yield Row(((indent, "muted"), ("Checklist", "heading"), (count, count_style)))
        for step, state in agent.checklist:
            symbol, style = CHECKLIST_MARKERS.get(state, ("☐", "muted"))
            yield from detail_lines(symbol, step, width, style)
    if agent.answer:
        yield from transcript_lines((("Answer", agent.answer),), width)
    if agent.checks or agent.active_checks:
        yield Row((("  │ ", "muted"), ("Exploration", "heading")))
        for item in agent.checks:
            yield from detail_lines("☑", item, width, "Done")
        for item in agent.active_checks:
            yield from detail_lines("☐", item, width, "Exploring")
    if agent.notes:
        yield Row((("  │ ", "muted"), ("Notes", "heading")))
        for item in agent.notes:
            yield from detail_lines("•", item, width)
    if active and agent.progress:
        update, timestamp = agent.progress
        age = f" · {duration(now - timestamp)} ago" if timestamp else ""
        yield from detail_lines("Progress", f"{update}{age}", width)
    if agent.request:
        yield from detail_lines("Request", agent.request, width)
    if agent.activity and not action_is_current and (active or not agent.result):
        age = f" · {duration(now - (completed or started))} ago" if active else ""
        yield from detail_lines("Last action", f"{action}{age}", width)


def detail_lines(label, detail, width, style="muted"):
    prefix = (("  │ ", "muted"), (label + "  ", style))
    continuation = (("  │   ", "muted"),)
    if text_width(label) + 6 > width - 4:
        yield Row((prefix[0], (abbreviate(label, width - 4), style)))
        prefix = continuation
    remaining = detail
    while remaining:
        available = max(2, width - sum(text_width(text) for text, _ in prefix))
        part = clip(remaining, available)
        if len(part) < len(remaining) and not remaining[len(part)].isspace():
            boundary = part.rfind(" ")
            if boundary > 0:
                part = part[:boundary]
        yield Row((*prefix, (part.rstrip(), "body")))
        remaining = remaining[len(part):].lstrip()
        prefix = continuation


def ordered_agents(board):
    return sorted(board.agents, key=lambda agent: {"Needs input": 0, "Working": 1}.get(agent.status, 2))


def display_lines(board, spin, width, now, selected=None):
    lines = []
    for agent in ordered_agents(board):
        if lines:
            lines.append(Row(()))
        lines.extend(agent_lines(agent, spin, width, now, selected is not None and agent.thread == selected))
    if board.message:
        if lines:
            lines.append(Row(()))
        message = f"{spin} {board.message}" if board.loading else board.message
        lines.append(Row(((message, "muted"),)))
    return lines


@lru_cache(maxsize=2)
def transcript_lines(messages, width):
    lines = []
    for label, text in messages:
        if not text:
            continue
        lines.append(Row(((label, "accent" if label == "You" else "heading"),)))
        safe_text = "".join(
            char for char in text if char in "\n\t" or not unicodedata.category(char).startswith("C")
        )
        for paragraph in safe_text.expandtabs(4).split("\n"):
            while len(part := clip(paragraph, width)) < len(paragraph):
                # Keep the original text accessible even at narrow terminal widths.
                if not part:
                    part = paragraph[:1]
                lines.append(Row(((part, "body"),)))
                paragraph = paragraph[len(part):]
            lines.append(Row(((paragraph, "body"),)))
        lines.append(Row(()))
    return lines or [Row((("No conversation messages recorded yet.", "muted"),))]


def paint(stdscr, row, column, width, parts, styles):
    for text, style in parts:
        if width <= 0:
            break
        visible = clip(text, width)
        if visible:
            stdscr.addstr(row, column, visible, styles.get(style, curses.A_NORMAL))
        if visible != text:
            break
        length = text_width(visible)
        column += length
        width -= length


def draw(stdscr, load, load_transcript):
    curses.curs_set(0)
    stdscr.keypad(True)
    stdscr.timeout(125)
    styles = {"heading": curses.A_BOLD, "accent": curses.A_BOLD, "muted": curses.A_DIM}
    styles.update({status: curses.A_BOLD for status in STATUS_ICON})
    if curses.has_colors():
        curses.start_color()
        curses.use_default_colors()
        for pair, (status, color) in enumerate(STATUS_COLOR.items(), start=1):
            curses.init_pair(pair, color, -1)
            styles[status] = curses.color_pair(pair) | curses.A_BOLD
        styles["accent"] = styles["Working"]

    board = Board(message="Connecting to Herdr…", loading=True)
    next_refresh = time.monotonic() + 0.15
    offset = 0
    selected = None
    reveal_selection = False
    opened = None
    messages = ()
    follow = True
    while True:
        now = time.monotonic()
        if now >= next_refresh:
            if opened:
                messages = load_transcript(opened.thread)
            else:
                board = load()
            next_refresh = now + 2
        spin = SPINNER[int(now * 8) % len(SPINNER)]
        height, columns = stdscr.getmaxyx()
        width = max(1, columns - 2)
        threads = [agent for agent in ordered_agents(board) if agent.thread]
        if opened:
            lines = transcript_lines(messages, width)
            title = opened.name
            summary = (("Transcript", "muted"),)
            footer = "Esc Back   ↑↓ Scroll   Home/End"
        else:
            if not any(agent.thread == selected for agent in threads):
                selected = threads[0].thread if threads else None
            lines = display_lines(board, spin, width, time.time(), selected)
            title = board.title
            summary = []
            for status, icon, label in (
                ("Needs input", "!", "waiting"),
                ("Working", spin, "working"),
                ("Done", "✓", "done"),
            ):
                count = sum(agent.status == status for agent in board.agents)
                if count:
                    if summary:
                        summary.append(("   ", "body"))
                    summary.append((f"{icon} {count} {label}", status))
            footer = "Tab Select   Enter Transcript" if threads else "↑↓ Scroll   PgUp/PgDn Page"

        body_top = 3 if summary and height >= 7 else 2
        body_height = max(1, height - body_top - 1)
        max_offset = max(0, len(lines) - body_height)
        if opened and follow:
            offset = max_offset
        if reveal_selection:
            for index, line in enumerate(lines):
                if line.selected:
                    offset = max(index - body_height + 1, min(offset, index))
                    break
            reveal_selection = False
        offset = min(offset, max_offset)
        stdscr.erase()
        if height > 1 and columns > 2:
            paint(stdscr, 0, 1, width, ((abbreviate(title, width), "accent"),), styles)
        if body_top == 3 and columns > 2:
            paint(stdscr, 1, 1, width, summary, styles)
        if height > 2 and columns > 2:
            paint(stdscr, body_top - 1, 1, width, (("─" * width, "muted"),), styles)
        for row, line in enumerate(lines[offset:offset + body_height], start=body_top):
            if row >= height - 1 or columns <= 2:
                break
            paint(stdscr, row, 1, width, line.parts, styles)
        if height > 3 and columns > 2:
            if max_offset:
                position = f"{offset + 1}–{min(offset + body_height, len(lines))}/{len(lines)}"
                available = width - text_width(position) - 2
                if available > 0:
                    footer = abbreviate(footer, available).ljust(available) + "  " + position
            paint(stdscr, height - 1, 1, width, ((footer, "muted"),), styles)
        stdscr.refresh()

        key = stdscr.getch()
        if not opened and threads and key in (9, curses.KEY_BTAB):
            current = next(index for index, agent in enumerate(threads) if agent.thread == selected)
            selected = threads[(current + (-1 if key == curses.KEY_BTAB else 1)) % len(threads)].thread
            reveal_selection = True
        elif not opened and threads and key in (10, 13, curses.KEY_ENTER):
            opened = next(agent for agent in threads if agent.thread == selected)
            messages = load_transcript(opened.thread)
            follow = True
        elif opened and key == 27:
            opened = None
            next_refresh = 0
            reveal_selection = True
        elif key in (curses.KEY_DOWN, curses.KEY_UP, curses.KEY_NPAGE, curses.KEY_PPAGE, curses.KEY_HOME, curses.KEY_END):
            offsets = {
                curses.KEY_DOWN: offset + 1, curses.KEY_UP: offset - 1,
                curses.KEY_NPAGE: offset + body_height, curses.KEY_PPAGE: offset - body_height,
                curses.KEY_HOME: 0, curses.KEY_END: max_offset,
            }
            offset = max(0, min(offsets[key], max_offset))
            follow = offset == max_offset


def run(load, load_transcript):
    curses.wrapper(draw, load, load_transcript)
