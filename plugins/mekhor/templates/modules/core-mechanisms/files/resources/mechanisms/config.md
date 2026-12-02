# Configuration: org defaults, repo overrides

Every {{prefix}} skill resolves its settings in this order. Later sources win:

1. **Org defaults** (generated, read-only): `${CLAUDE_PLUGIN_ROOT}/resources/org.json` holds the
   tracker, projects, code host, branch pattern, stacks and tooling, environments and links.
   `${CLAUDE_PLUGIN_ROOT}/resources/org.md` is the same information as prose. Read it once per run
   for anything about how {{orgName}} works.
2. **Repo config**: `.claude/{{prefix}}.json` at the repo root, written by `/{{prefix}}-core:setup`.
   It holds what differs per repo and is safe to commit (no secrets):

```jsonc
{
  "version": 1,
  "repo": "billing-api",                    // name as it appears in the architecture map
  "stack": ["python"],                      // overrides detection
  "tracker": { "project": "PAY" },          // when the org has several projects
  "scm": { "defaultBranch": "develop" },    // when this repo differs from the org default
  "verify": {                               // commands that prove a change works, run in order
    "lint":  ["uv run ruff check ."],
    "types": ["uv run mypy src"],
    "build": [],
    "test":  ["uv run pytest -q"]
  }
}
```

3. **What the person says in this session.**

## When something is missing

- No repo config → say so in one line and offer `/{{prefix}}-core:setup`. If they decline,
  carry on with org defaults and detect the rest: default branch from
  `git symbolic-ref refs/remotes/origin/HEAD`, verify commands from the stack's usual tools. Ask
  before running a verify command you guessed.
- Several tracker projects and none chosen for this repo → ask which one. Never guess a key.
- Default branch: trust `origin/HEAD` over any config when they disagree, and mention it.

## Never

- Never write secrets, tokens or personal data into `.claude/{{prefix}}.json`.
- Never edit the repo's tracked `.gitignore`. {{prefix}}'s scratch folders (`plans/`,
  `.mekhor/reviews/`) ignore themselves with their own one-line `.gitignore` containing `*`.
