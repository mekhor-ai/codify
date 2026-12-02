"""PostToolUse (Edit|Write), async: format the edited Python file with the repo's formatter.

Runs only when the repo declares the tool (pyproject.toml, ruff.toml, requirements, pre-commit),
through `uv run` when uv.lock exists. Unused-import removal is held back (F401) because a later
edit may use the import; the Stop hook catches what's still unused.
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from _hooklib import project_dir, read_input, tool_file_path


def declared(root: Path, tool: str) -> bool:
    if tool == "ruff" and ((root / "ruff.toml").exists() or (root / ".ruff.toml").exists()):
        return True
    for name in ("pyproject.toml", ".pre-commit-config.yaml", "requirements.txt", "requirements-dev.txt", "setup.cfg"):
        f = root / name
        if f.exists() and tool in f.read_text(encoding="utf-8", errors="ignore").lower():
            return True
    return False


def runner(root: Path, tool: str) -> list[str] | None:
    if (root / "uv.lock").exists() and shutil.which("uv"):
        return ["uv", "run", "--quiet", tool]
    return [tool] if shutil.which(tool) else None


def main() -> None:
    payload = read_input()
    path = tool_file_path(payload)
    if not path.endswith((".py", ".pyi")):
        return
    root = project_dir(payload)
    if declared(root, "ruff"):
        ruff = runner(root, "ruff")
        if ruff:
            subprocess.run([*ruff, "format", "--quiet", path], cwd=root, capture_output=True, timeout=20)
            subprocess.run([*ruff, "check", "--fix", "--unfixable", "F401", "--quiet", path], cwd=root, capture_output=True, timeout=20)
    elif declared(root, "black"):
        black = runner(root, "black")
        if black:
            subprocess.run([*black, "--quiet", path], cwd=root, capture_output=True, timeout=20)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
