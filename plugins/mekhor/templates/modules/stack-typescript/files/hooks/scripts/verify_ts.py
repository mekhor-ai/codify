"""Stop: before Claude finishes, lint the JS/TS/Vue files this tree changed with the repo's own
eslint or biome, and look for leftovers: `debugger`, focused tests (`.only`), and console.log in
non-test source. Blocks once. Never runs the test suite or a full type check (too slow here).
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

from _hooklib import block_stop, changed_files, git, project_dir, read_input

from format_ts import deps, local_bin, package_root

EXTS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte")
DEBUGGER = re.compile(r"^\s*debugger;?\s*$", re.MULTILINE)
ONLY = re.compile(r"\b(it|test|describe)\.only\(")
CONSOLE = re.compile(r"\bconsole\.log\(")
TEST_FILE = re.compile(r"(\.(test|spec)\.|/__tests__/|/tests?/|/e2e/)")


def main() -> None:
    payload = read_input()
    if payload.get("stop_hook_active"):
        return
    cwd = project_dir(payload)
    root = Path(git(["rev-parse", "--show-toplevel"], cwd) or cwd)
    files = changed_files(root, EXTS)
    if not files:
        return
    issues: list[str] = []

    by_pkg: dict[Path, list[str]] = {}
    for f in files:
        pkg = package_root(Path(f), root)
        if pkg:
            by_pkg.setdefault(pkg, []).append(f)
    for pkg, group in by_pkg.items():
        d = deps(pkg)
        if "eslint" in d and (eslint := local_bin(pkg, "eslint")):
            out = subprocess.run([*eslint, "--quiet", *group], cwd=pkg, capture_output=True, text=True, timeout=120)
            if out.returncode == 1:
                issues.append("eslint:\n" + "\n".join(out.stdout.strip().splitlines()[:25]))
        elif "@biomejs/biome" in d and (biome := local_bin(pkg, "biome")):
            out = subprocess.run([*biome, "lint", *group], cwd=pkg, capture_output=True, text=True, timeout=120)
            if out.returncode != 0:
                issues.append("biome lint:\n" + "\n".join((out.stdout + out.stderr).strip().splitlines()[:25]))

    for f in files:
        text = Path(f).read_text(encoding="utf-8", errors="ignore")
        posix = f.replace("\\", "/")
        if DEBUGGER.search(text):
            issues.append(f"`debugger` statement left in {f}")
        if ONLY.search(text):
            issues.append(f"Focused test (.only) in {f}: the rest of the suite would be skipped")
        if CONSOLE.search(text) and not TEST_FILE.search(posix):
            issues.append(f"console.log in {f}: remove it or use the app's logger")

    if issues:
        block_stop("Checks on the changed JS/TS files found problems. Fix them before finishing:\n\n" + "\n\n".join(issues))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
