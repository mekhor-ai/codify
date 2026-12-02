"""Stop: before Claude finishes, check the files this tree changed in this stack's language.

Language-agnostic: looks for leftover debugging in the changed files (patterns from
resources/stack.json) and runs the org's check command when one is configured and its tool is
installed (on the changed files, where the command uses {files}). Blocks once with the findings.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from _hooklib import block_stop, changed_files, project_dir, read_input
from _stackconf import expand, load, resolve


def main() -> None:
    payload = read_input()
    if payload.get("stop_hook_active"):
        return
    conf = load()
    exts = tuple(conf.get("extensions") or [])
    root = project_dir(payload)
    files = changed_files(root, exts) if exts else []
    if not files:
        return
    issues: list[str] = []

    patterns = [re.compile(p, re.MULTILINE) for p in conf.get("debug") or []]
    if patterns:
        left = [f for f in files if any(p.search(Path(f).read_text(encoding="utf-8", errors="ignore")) for p in patterns)]
        if left:
            issues.append("leftover debugging in: " + ", ".join(left))

    check = conf.get("check")
    if check:
        cmd = resolve(root, expand(check, files=files))
        if cmd:
            out = subprocess.run(cmd, cwd=root, capture_output=True, text=True, timeout=100)
            if out.returncode != 0:
                text = (out.stdout + out.stderr).strip().splitlines()[:20]
                issues.append(f"{' '.join(check)}:\n" + "\n".join(text))

    if issues:
        label = conf.get("label") or "changed"
        block_stop(f"Checks on the changed {label} files found problems. Fix them before finishing:\n\n" + "\n\n".join(issues))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
