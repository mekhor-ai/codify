"""PreToolUse (Edit|Write): refuse edits to secret files and package-manager lockfiles.

.env files hold secrets and per-environment config (.env.example and .env.sample are templates
and stay editable). Lockfiles must change through their package manager, never by hand.
"""
from __future__ import annotations

from pathlib import PurePath

from _hooklib import deny, read_input, tool_file_path

LOCKFILES = {
    "package-lock.json": "npm install",
    "yarn.lock": "yarn",
    "pnpm-lock.yaml": "pnpm install",
    "bun.lockb": "bun install",
    "uv.lock": "uv add / uv sync",
    "poetry.lock": "poetry add / poetry lock",
    "Pipfile.lock": "pipenv install",
    "packages.lock.json": "dotnet restore",
    "Cargo.lock": "cargo",
    "go.sum": "go mod tidy",
    "composer.lock": "composer",
    "Gemfile.lock": "bundle",
}
SECRET_NAMES = {"id_rsa", "id_ed25519", "credentials.json", "secrets.json", ".npmrc", ".pypirc"}
TEMPLATE_SUFFIXES = (".example", ".sample", ".template", ".dist")


def check(path: str) -> str | None:
    name = PurePath(path.replace("\\", "/")).name
    if name.startswith(".env") and not name.endswith(TEMPLATE_SUFFIXES):
        return f"Editing {name} is blocked: .env files hold secrets."
    if name in SECRET_NAMES or name.endswith((".pem", ".key", ".pfx", ".p12")):
        return f"Editing {name} is blocked: it looks like a credential file."
    if name in LOCKFILES:
        return f"Editing {name} by hand is blocked: change it with {LOCKFILES[name]}."
    return None


def main() -> None:
    path = tool_file_path(read_input())
    if path:
        reason = check(path)
        if reason:
            deny(reason)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
