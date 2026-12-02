"""PreToolUse (Edit|Write): inject the plugin's matching rules/*.md as context.

Each rule file starts with frontmatter naming the paths it covers:

    ---
    paths:
      - "**/*.py"
      - "tests/**"
    ---

When the edited file matches, the rule body is added to the model's context, once per rule per
session-and-agent (a marker file records what was already injected; cleanup_markers.py clears
them on compaction and session end, so rules come back after a compact).

Globs: `**` spans directories, `*` and `?` stay within one segment, everything else is literal.
"""
from __future__ import annotations

import hashlib
import os
import re
import tempfile
from pathlib import Path

from _hooklib import add_context, project_dir, read_input, tool_file_path

CONTEXT_CAP = 9000


def glob_to_regex(glob: str) -> re.Pattern[str]:
    out: list[str] = []
    i = 0
    while i < len(glob):
        if glob.startswith("**", i):
            i += 2
            if i < len(glob) and glob[i] == "/":
                i += 1
                out.append("(?:.*/)?")
            else:
                out.append(".*")
        elif glob[i] == "*":
            out.append("[^/]*")
            i += 1
        elif glob[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(glob[i]))
            i += 1
    return re.compile("^" + "".join(out) + "$")


def parse_rule(path: Path) -> tuple[list[re.Pattern[str]], str] | None:
    text = path.read_text(encoding="utf-8", errors="replace")
    if not text.startswith("---"):
        return None
    end = text.find("\n---", 3)
    if end == -1:
        return None
    front, body = text[3:end], text[end + 4:].lstrip("\n")
    globs: list[str] = []
    in_paths = False
    for line in front.splitlines():
        key = re.match(r"^paths\s*:\s*(.*)$", line)
        if key:
            inline = key.group(1).strip()
            if inline.startswith("["):
                globs += [g.strip().strip("\"'") for g in inline[1:-1].split(",") if g.strip()]
            elif inline:
                globs.append(inline.strip("\"'"))
            else:
                in_paths = True
            continue
        item = re.match(r"^\s*-\s*[\"']?([^\"']+?)[\"']?\s*$", line)
        if in_paths and item:
            globs.append(item.group(1))
        elif line.strip() and not line.startswith((" ", "\t")):
            in_paths = False
    if not globs or not body.strip():
        return None
    return [glob_to_regex(g) for g in globs], body


def relative(file_path: str, root: Path) -> str:
    p = Path(file_path)
    try:
        return p.resolve().relative_to(root.resolve()).as_posix()
    except Exception:
        return p.as_posix().lstrip("/")


def marker_dir(session: str, agent: str, plugin: str) -> Path:
    key = hashlib.sha1(f"{session}|{agent}|{plugin}".encode()).hexdigest()[:16]
    d = Path(tempfile.gettempdir()) / "mekhor-rules" / session[:40] / key
    d.mkdir(parents=True, exist_ok=True)
    return d


def main() -> None:
    payload = read_input()
    file_path = tool_file_path(payload)
    plugin_root = os.environ.get("CLAUDE_PLUGIN_ROOT")
    if not file_path or not plugin_root:
        return
    rules_dir = Path(plugin_root) / "rules"
    if not rules_dir.is_dir():
        return
    rel = relative(file_path, project_dir(payload))
    plugin = Path(plugin_root).name
    markers = marker_dir(payload.get("session_id", "nosession"), payload.get("agent_id") or "main", plugin)

    chunks: list[str] = []
    for rule in sorted(rules_dir.glob("*.md")):
        parsed = parse_rule(rule)
        if not parsed:
            continue
        patterns, body = parsed
        if not any(p.match(rel) for p in patterns):
            continue
        mark = markers / rule.name
        if mark.exists():
            continue
        mark.touch()
        chunks.append(f"## {plugin} rule: {rule.stem}\n\n{body.strip()}")

    if not chunks:
        return
    text = f"Conventions that apply to {rel} (follow them in this and later edits):\n\n" + "\n\n".join(chunks)
    if len(text) > CONTEXT_CAP:
        text = text[:CONTEXT_CAP] + "\n\n[truncated: read the full rules in " + str(rules_dir) + "]"
    add_context("PreToolUse", text)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
