"""Shared by the generic stack hooks: this plugin's stack definition and how to run its commands.

resources/stack.json (written by mekhor) says which files belong to the stack, which formatters run
and when, the leftover-debugging patterns, and an optional check command. Works for any language.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

PLUGIN_ROOT = Path(__file__).resolve().parents[2]


def load() -> dict[str, Any]:
    try:
        return json.loads((PLUGIN_ROOT / "resources" / "stack.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def condition_met(root: Path, when: list[dict[str, str]]) -> bool:
    """A formatter runs when the repo declares it: any listed file exists (and contains the text, if
    given). No conditions means the org configured it explicitly, so it always applies."""
    if not when:
        return True
    for c in when:
        f = root / c.get("file", "")
        if not c.get("file") or not f.is_file():
            continue
        if "contains" not in c or c["contains"] in f.read_text(encoding="utf-8", errors="ignore"):
            return True
    return False


def resolve(root: Path, cmd: list[str]) -> list[str] | None:
    """The command with its tool resolved, or None when the tool isn't installed (then nothing runs)."""
    if not cmd:
        return None
    tool = cmd[0]
    if "/" in tool or "\\" in tool:
        path = root / tool
        return [str(path), *cmd[1:]] if path.is_file() else None
    found = shutil.which(tool)
    return [found, *cmd[1:]] if found else None


def expand(cmd: list[str], file: str | None = None, files: list[str] | None = None) -> list[str]:
    out: list[str] = []
    for part in cmd:
        if part == "{files}":
            out.extend(files or [])
        else:
            out.append(part.replace("{file}", file or ""))
    return out
