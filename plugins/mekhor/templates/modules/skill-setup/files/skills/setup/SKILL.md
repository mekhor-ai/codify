---
name: setup
description: Set up {{orgName}}'s workflow in this repo. Detects the stack and the lint, type-check, build and test commands, confirms them with the developer, and writes .claude/{{prefix}}.json. Use the first time {{prefix}} is used in a repo, or when its tooling changed.
---

Set up this repo for the {{prefix}} plugins. Arguments: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/resources/mechanisms/config.md` for the file's shape, and
`${CLAUDE_PLUGIN_ROOT}/resources/org.md` for {{orgName}}'s defaults (tracker, branch pattern,
standard tooling per stack).

## 1. Check the basics (read-only)

```bash
git rev-parse --show-toplevel
git remote get-url origin
git symbolic-ref refs/remotes/origin/HEAD
```

Not a git repo → stop and say so. Note the default branch from `origin/HEAD`.

Check the code host CLI for {{scmHost}} is installed and signed in (see
`resources/mechanisms/code-hosts.md`). If it isn't, give the one command that fixes it, and carry on.

## 2. Detect the stack and the commands

Look at the root (and one level down for monorepos) for the build and manifest files of **any**
language, for example `pyproject.toml`, `requirements*.txt`, `*.sln`, `*.csproj`, `package.json`
(its `scripts`), `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle(.kts)`, `Gemfile`,
`composer.json`, `mix.exs`, `Package.swift`, `pubspec.yaml`, `CMakeLists.txt`, plus task runners
(`Makefile`, `justfile`, `Taskfile.yml`), `.pre-commit-config.yaml`, and the CI config
(`.github/workflows`, `.gitlab-ci.yml`, `azure-pipelines.yml`, `Jenkinsfile`). **CI is the best
evidence**: the commands it runs are the ones that must pass. A language mekhor has no pack for is
not a problem: its CI and build files still say how it's checked.

Build a proposal of `verify.lint`, `verify.types`, `verify.build`, `verify.test`. Prefer, in order:
what CI runs; the repo's own scripts (`npm run lint`, `make test`); {{orgName}}'s standard tooling
from `org.md`. Never invent a tool the repo doesn't declare.

If the architecture map ships with this plugin (`${CLAUDE_PLUGIN_ROOT}/resources/map/workspace.json`
exists), find this repo in it by folder name or remote and record its name as `repo`.

## 3. Confirm, then write

Show the proposed file in one block, with one line per command saying where it came from (for
example "CI: .github/workflows/ci.yml:31"). Ask only about what's uncertain: several tracker
projects with none obvious, tests that need live services, a default branch that differs from the
org's.

Offer to run the verify commands once to prove they work. Tests that hit live environments are
opt-in.

Then write `.claude/{{prefix}}.json` and create `plans/.gitignore` containing `*` (the local plan
folder that `implement-ticket` uses). Don't touch the repo's tracked `.gitignore`.

## 4. Report

```text
{{prefix}} is set up in <repo>
  Stack:    <stacks>
  Verify:   lint <cmd> · types <cmd> · build <cmd> · test <cmd>
  Tracker:  {{trackerType}} <project>
  Next:     /{{prefix}}-core:implement-ticket <id>
```

Mention the stack plugin to install if it's missing: `{{prefix}}-<language>` for each language
{{orgName}} builds in (the list is in `org.md` under "Tech stacks"). If this repo's language has no
{{prefix}} plugin, say so in one line and carry on: the core workflow and the engineering
principles still apply, and the maintainers can add the language by re-running mekhor's onboarding.
