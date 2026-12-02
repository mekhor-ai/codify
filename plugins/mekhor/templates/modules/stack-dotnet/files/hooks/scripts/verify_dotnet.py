"""Stop: before Claude finishes, check the C# files this tree changed: formatting against the repo's
.editorconfig (dotnet format --verify-no-changes, limited to those files) and leftover debugging
(Debugger.Break, Debugger.Launch, Console.WriteLine in non-console code). Blocks once.

The build and tests are not run here: on large solutions they're too slow for a Stop hook.
implement-ticket and pr-open run them.
"""
from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

from _hooklib import block_stop, changed_files, git, project_dir, read_input

DEBUG = re.compile(r"Debugger\.(Break|Launch)\(\)")
CONSOLE = re.compile(r"Console\.Write(Line)?\(")


def nearest_project(root: Path, file: Path) -> Path | None:
    for parent in file.parents:
        found = sorted(parent.glob("*.sln")) + sorted(parent.glob("*.slnx")) + sorted(parent.glob("*.csproj"))
        if found:
            return found[0]
        if parent == root:
            break
    return None


def main() -> None:
    payload = read_input()
    if payload.get("stop_hook_active"):
        return
    cwd = project_dir(payload)
    root = Path(git(["rev-parse", "--show-toplevel"], cwd) or cwd)
    files = changed_files(root, (".cs",))
    if not files:
        return
    issues: list[str] = []

    if shutil.which("dotnet"):
        target = nearest_project(root, Path(files[0]))
        if target:
            rel = [str(Path(f).relative_to(root)) for f in files]
            out = subprocess.run(
                ["dotnet", "format", str(target), "--verify-no-changes", "--include", *rel],
                cwd=root, capture_output=True, text=True, timeout=150,
            )
            if out.returncode not in (0, None) and "error" in (out.stdout + out.stderr).lower():
                lines = [l for l in (out.stdout + out.stderr).splitlines() if "error" in l.lower()][:15]
                issues.append("dotnet format (run `dotnet format` on these files):\n" + "\n".join(lines))

    for f in files:
        text = Path(f).read_text(encoding="utf-8", errors="ignore")
        if DEBUG.search(text):
            issues.append(f"Debugger call left in {f}")
        if CONSOLE.search(text) and not re.search(r"(Program|Cli|Console)\w*\.cs$", f):
            issues.append(f"Console.Write in {f}: use the logger")

    if issues:
        block_stop("Checks on the changed C# files found problems. Fix them before finishing:\n\n" + "\n\n".join(issues))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
