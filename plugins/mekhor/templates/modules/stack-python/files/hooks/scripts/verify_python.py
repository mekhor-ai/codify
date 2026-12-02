"""Stop: before Claude finishes, lint and type-check the Python files this tree changed, and look
for leftover debugger calls. Blocks once with the findings; never runs the test suite (some
suites hit live environments).

Tools run only when the repo declares them, so a repo without ruff or mypy is never checked with
them.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from _hooklib import block_stop, changed_files, project_dir, read_input

from format_python import declared, runner

DEBUG = re.compile(r"^\s*(breakpoint\(\)|import i?pdb|i?pdb\.set_trace\(\))", re.MULTILINE)


def run(cmd: list[str], cwd: Path) -> tuple[int, str]:
    out = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=90)
    return out.returncode, (out.stdout + out.stderr).strip()


def main() -> None:
    payload = read_input()
    if payload.get("stop_hook_active"):
        return
    root = project_dir(payload)
    files = changed_files(root, (".py",))
    if not files:
        return
    issues: list[str] = []

    if declared(root, "ruff") and (ruff := runner(root, "ruff")):
        code, out = run([*ruff, "check", "--quiet", *files], root)
        if code != 0:
            issues.append("ruff:\n" + "\n".join(out.splitlines()[:20]))

    for checker in ("mypy", "pyright"):
        if declared(root, checker) and (tool := runner(root, checker)):
            code, out = run([*tool, *files], root)
            if code != 0:
                issues.append(f"{checker}:\n" + "\n".join(out.splitlines()[:20]))
            break

    debug = [f for f in files if DEBUG.search(Path(f).read_text(encoding="utf-8", errors="ignore"))]
    if debug:
        issues.append("debugger calls left in: " + ", ".join(debug))

    if issues:
        block_stop("Checks on the changed Python files found problems. Fix them before finishing:\n\n" + "\n\n".join(issues))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
