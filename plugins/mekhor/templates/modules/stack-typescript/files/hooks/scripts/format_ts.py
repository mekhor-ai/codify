"""PostToolUse (Edit|Write), async: format the edited JS/TS/Vue file with the formatter the repo
declares in package.json (prettier or biome), using its locally installed copy only. Never
downloads a tool.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from _hooklib import project_dir, read_input, tool_file_path

EXTS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", ".css", ".scss", ".json")


def package_root(file: Path, stop: Path) -> Path | None:
    for parent in file.parents:
        if (parent / "package.json").exists():
            return parent
        if parent == stop or parent == parent.parent:
            break
    return None


def deps(pkg_root: Path) -> set[str]:
    try:
        data = json.loads((pkg_root / "package.json").read_text(encoding="utf-8"))
    except Exception:
        return set()
    return set(data.get("dependencies", {})) | set(data.get("devDependencies", {}))


def local_bin(pkg_root: Path, name: str) -> list[str] | None:
    for base in (pkg_root, *pkg_root.parents):
        for candidate in (base / "node_modules" / ".bin" / name, base / "node_modules" / ".bin" / f"{name}.cmd"):
            if candidate.exists():
                return [str(candidate)]
        if (base / ".git").exists():
            break
    return None


def main() -> None:
    payload = read_input()
    path = tool_file_path(payload)
    if not path.endswith(EXTS) or not shutil.which("node"):
        return
    root = project_dir(payload)
    pkg = package_root(Path(path), root)
    if not pkg:
        return
    d = deps(pkg)
    if "@biomejs/biome" in d and (biome := local_bin(pkg, "biome")):
        subprocess.run([*biome, "format", "--write", path], cwd=pkg, capture_output=True, timeout=25)
    elif "prettier" in d and (prettier := local_bin(pkg, "prettier")):
        subprocess.run([*prettier, "--write", "--log-level", "warn", path], cwd=pkg, capture_output=True, timeout=25)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
