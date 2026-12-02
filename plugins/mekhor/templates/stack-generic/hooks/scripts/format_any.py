"""PostToolUse (Edit|Write), async: format the edited file with the stack's formatter.

Language-agnostic: the formatters come from resources/stack.json. One runs only when the repo
declares it and the tool is installed; otherwise nothing happens. Never blocks.
"""
from __future__ import annotations

import subprocess

from _hooklib import project_dir, read_input, tool_file_path
from _stackconf import condition_met, expand, load, resolve


def main() -> None:
    payload = read_input()
    path = tool_file_path(payload)
    conf = load()
    if not path or not path.endswith(tuple(conf.get("extensions") or [])):
        return
    root = project_dir(payload)
    for fmt in conf.get("format") or []:
        if not condition_met(root, fmt.get("when") or []):
            continue
        cmd = resolve(root, expand(fmt.get("cmd") or [], file=path))
        if cmd:
            subprocess.run(cmd, cwd=root, capture_output=True, timeout=25)
            return


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
