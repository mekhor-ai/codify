"""SessionStart: give the model the repo's state, and point at setup when it hasn't run."""
from __future__ import annotations

from _hooklib import add_context, git, load_config, project_dir, read_input


def main() -> None:
    cwd = project_dir(read_input())
    if not git(["rev-parse", "--is-inside-work-tree"], cwd):
        return
    branch = git(["branch", "--show-current"], cwd) or "(detached)"
    last = git(["log", "-1", "--format=%h %s"], cwd) or "(no commits)"
    dirty = len([line for line in git(["status", "--porcelain"], cwd).splitlines() if line.strip()])

    lines = [f"Repo state: branch {branch}; last commit {last}."]
    if dirty:
        lines.append(f"{dirty} file(s) have uncommitted changes.")
    config = load_config(cwd)
    if config:
        verify = ", ".join(c for cmds in (config.get("verify") or {}).values() for c in cmds) or "none recorded"
        lines.append(f"{{prefix}} is set up here (.claude/{{prefix}}.json). Verify commands: {verify}.")
    else:
        lines.append(
            "{{prefix}} has not been set up in this repo (.claude/{{prefix}}.json is missing). "
            "If the person asks for a {{prefix}} workflow, suggest /{{prefix}}-core:setup first."
        )
    add_context("SessionStart", " ".join(lines))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
