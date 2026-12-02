"""PreToolUse (Bash): refuse commands that destroy uncommitted work or data.

Blocked: recursive force-delete outside cache/build folders; git commands that discard the working
tree or rewrite shared history (reset --hard, clean, stash, checkout -- <path>, restore,
switch --force, branch -D, push --force); find -delete / -exec rm; truncate; DROP TABLE/DATABASE.
The person can always approve a blocked command by hand.

Each simple command in a pipeline or `&&` chain is checked on its own, and an `rm` allowance is
judged per path argument, so `rm -rf node_modules` passes and `rm -rf src # node_modules` does not.
"""
from __future__ import annotations

import os
import re
import shlex

from _hooklib import deny, read_input

SAFE_DIR = re.compile(
    r"(^|/)(node_modules|dist|build|out|target|bin|obj|coverage|htmlcov|\.next|\.nuxt|\.turbo"
    r"|\.cache|__pycache__|\.pytest_cache|\.ruff_cache|\.mypy_cache|\.venv|venv|\.tox)(/\*?)?$"
)
WRAPPERS = {"sudo", "command", "env", "nohup", "time", "exec", "xargs"}


def split_commands(command: str) -> list[list[str]]:
    try:
        lex = shlex.shlex(command, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        tokens = command.split()
    out: list[list[str]] = [[]]
    for tok in tokens:
        if tok and all(ch in ";|&()" for ch in tok):
            out.append([])
        else:
            out[-1].append(tok)
    cleaned = []
    for sub in out:
        while sub and (sub[0] in WRAPPERS or ("=" in sub[0] and not sub[0].startswith("-"))):
            sub = sub[1:]
        if sub:
            cleaned.append(sub)
    return cleaned


def short_flag(flags: list[str], letter: str) -> bool:
    return any(f.startswith("-") and not f.startswith("--") and letter in f[1:] for f in flags)


def check(command: str) -> str | None:
    for sub in split_commands(command):
        prog = os.path.basename(sub[0])
        flags = [t for t in sub[1:] if t.startswith("-")]
        args = [t for t in sub[1:] if not t.startswith("-")]

        if prog == "rm":
            recursive = short_flag(flags, "r") or short_flag(flags, "R") or "--recursive" in flags
            force = short_flag(flags, "f") or "--force" in flags
            if recursive and force and (
                not args or not all(SAFE_DIR.search(a.replace("\\", "/").rstrip("/")) for a in args)
            ):
                return "Recursive force-delete is blocked outside cache and build folders."

        elif prog == "git":
            words = args
            verb = words[0] if words else ""
            if verb == "reset" and "--hard" in flags:
                return "git reset --hard is blocked: it discards uncommitted work."
            if verb == "push" and ({"--force", "-f", "--force-with-lease"} & set(flags) or any(w.startswith("+") for w in words[1:])):
                return "Force push is blocked."
            if verb == "stash" and (len(words) < 2 or words[1] not in ("list", "show")):
                return "git stash is blocked: a forgotten or failed stash loses work. Save a patch with git diff instead."
            if verb == "clean" and not ("--dry-run" in flags or short_flag(flags, "n")):
                return "git clean is blocked: it deletes untracked files with no way back."
            if verb == "checkout" and ("--" in sub or (len(words) >= 2 and words[1] == ".")):
                return "git checkout -- <path> is blocked: it discards uncommitted changes."
            if verb == "restore":
                staged_only = ("--staged" in flags or short_flag(flags, "S")) and not (
                    "--worktree" in flags or short_flag(flags, "W"))
                if not staged_only:
                    return "git restore is blocked: it discards uncommitted changes (git restore --staged is fine)."
            if verb == "switch" and {"-f", "--force", "--discard-changes"} & set(flags):
                return "git switch --force is blocked: it discards uncommitted changes."
            if verb == "branch" and (short_flag(flags, "D") or ("--delete" in flags and "--force" in flags)):
                return "git branch -D is blocked: it deletes a branch whether or not it is merged."

        elif prog == "find" and ("-delete" in sub or ("-exec" in sub and any(os.path.basename(t) == "rm" for t in sub))):
            return "find -delete / -exec rm is blocked: it removes files nobody has listed."

        elif prog == "truncate":
            return "truncate is blocked: it empties files in place."

        elif prog in ("Remove-Item", "rd", "rmdir") and any(f.lower() in ("-recurse", "/s") for f in flags + args):
            return "Recursive delete is blocked."

    if re.search(r"\bDROP\s+(TABLE|DATABASE|SCHEMA)\b", command, re.IGNORECASE):
        return "DROP TABLE/DATABASE/SCHEMA is blocked."
    return None


def main() -> None:
    command = (read_input().get("tool_input") or {}).get("command", "")
    if command:
        reason = check(command)
        if reason:
            deny(reason)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
