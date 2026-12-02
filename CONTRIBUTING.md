# Contributing to mekhor Codify

Thanks for helping. Codify generates a Claude Code workflow for any organisation, in any language,
so most contributions fall into one of these:

- **A language**: add an entry to `plugins/mekhor/generator/stacks.mjs` (files, detection, tooling
  choices, idioms, leftover-debugging patterns, formatter). No new module needed.
- **A map pattern**: teach the architecture map another framework's routes, events or tables
  (`templates/modules/architecture-map/files/resources/map/map.mjs`, the `PACKS` table).
- **A skill or rule**: a module under `plugins/mekhor/templates/modules/<id>/`.
- **An onboarding question or blueprint choice**: `generator/questionnaire.mjs`.
- **Fixes and docs**: always welcome.

For anything larger than a fix, open an issue or a discussion first so we can agree on the shape.

## Setup

You need Node 18+ and Python 3.8+ (the generated hooks are Python). There are no npm
dependencies.

```bash
git clone https://github.com/mekhor-ai/codify
cd codify
node --test tests/                                   # everything, in about 30 seconds
node plugins/mekhor/generator/cli.mjs dashboard      # the onboarding dashboard
```

## Before you open a pull request

1. **Tests pass**: `node --test tests/`. Add a test for any behaviour you change: decision rules and
   rendering in `tests/generator.test.mjs`, anything that runs (hooks, the map) in
   `tests/runtime.test.mjs`.
2. **The workflow check passes** on the sample org:

   ```bash
   node plugins/mekhor/generator/cli.mjs decide tests/fixtures/sample.answers.json -o /tmp/p.json
   node plugins/mekhor/generator/cli.mjs generate /tmp/p.json /tmp/out --answers tests/fixtures/sample.answers.json
   ```

   It must end with `0 failed`. If you add an onboarding choice, add its check to
   `generator/verify.mjs` too.
3. **Changed how a skill behaves?** Unit tests can't see whether Claude follows a skill. If you have
   Claude Code, run the live smoke test on the generated org and mention the result in the PR:
   `node plugins/mekhor/generator/cli.mjs smoke /tmp/out --full` (uses your Claude account,
   about $1–3).

## Conventions

The full maintainer guide is [CLAUDE.md](CLAUDE.md). The short version:

- `questionnaire.mjs`, `stacks.mjs`, `community.mjs` and `plan()` stay **pure** (no Node imports):
  the dashboard runs them in the browser.
- Every module traces back to a rule in `RULES` with a reason a person would recognise.
- Generated hooks **fail open**: any error means exit 0 and no output.
- Generated skills never hardcode an organisation's tracker, URLs or names; they read
  `resources/org.md`.
- **Independence**: examples use neutral names (Sample Org, `orders`, `billing`, `web`). Never add
  a real organisation's names, services or data.
- LF line endings everywhere.

## Pull requests

- Keep them focused: one change, with its tests.
- Describe what changed and why, and how you checked it (the template asks).
- CI runs the tests on Linux, Windows and macOS; a maintainer reviews and merges.

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).
