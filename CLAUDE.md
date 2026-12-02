# mekhor: maintainer guide

mekhor generates an organisation's Claude Code marketplace from onboarding answers. This repo is
the `mekhor` marketplace, and its only plugin (`plugins/mekhor/`) carries the whole framework,
because an installed plugin can only read files inside its own folder.

## The pipeline

answers (flat, keyed by question id) → `decide()` in `questionnaire.mjs` → org profile → `plan()`
in `generate.mjs` → a `Map` of path → contents → `write()`.

- `questionnaire.mjs` must stay **pure** (no Node imports): the dashboard imports it in the browser.
- `plan()` must stay **pure**: the dashboard previews with it.
- Every module included must trace back to a rule in `RULES` with a human reason. When you add a
  module, add its rule, so the onboarding can explain it.

## Languages: never a blocker

Codify is language-agnostic. Three layers decide how code is written:

1. `rule-engineering-principles` (core): clean code, SOLID, simple design, errors, security,
   testing. The same for every org and every language. New code follows it; changes inside existing
   code follow the surrounding code (its "Never" list applies everywhere). Its `paths` and
   `coding-discipline`'s come from `{{sourceGlobs}}`: every catalogue language plus the org's own.
2. The stack: `generator/stacks.mjs` is the catalogue (pure; the dashboard imports it). A stack with
   `pack: true` has a hand-written module (`templates/modules/stack-<id>`). Every other stack,
   including any language the admin types in ("Another language"), gets the generic plugin: a
   conventions rule built from the catalogue or the admin's notes, plus `templates/stack-generic`
   hooks (`format_any.py`, `verify_any.py`) driven by `resources/stack.json`. A command runs only
   when the repo declares it and its tool is installed.
3. The repo's existing code, which wins for patterns.

To add a language, add a catalogue entry (files, detect, tooling, conventions, debug, format); no
module needed. Unknown stack ids are accepted, never rejected.

## The blueprint ("How we build")

The admin's own way of building, on top of the principles: onboarding section `blueprint`, every
question with a preset default. `blueprintOf()` in `questionnaire.mjs` turns it into numbered rules
(`BP-ARCH-1`, `BP-API-1..3`, `BP-DATA-1`, `BP-TEST-1`, `BP-SVC-n`, `BP-ORG-n`), each **must** (all
code) or **pattern** (new code; existing code follows its surroundings), plus reference repos. The
generator writes `resources/blueprint.md` (full text), `rules/blueprint.md` (injected on edit: must
rules in full, patterns as reminders) and one scoped rule file per rule with its own paths.
`implement-ticket`, `create-tech-plan`, `new-service` and the code reviewer read it and cite ids.
Rule text never names a language. When you add a blueprint choice, add its text to
`BLUEPRINT_TEXT` and its check to `verify.mjs`; `cli.mjs smoke <out> --new-service` tries it live.

## The map and knowledge: generated per org, never shipped

mekhor ships no org's data. The map engine (`architecture-map` module) is configured from the
onboarding answers and builds on each machine; `map.mjs publish` (run at Generate when the admin's
repos are present) saves an org-wide `snapshot.json` into the org's own marketplace, which queries
merge with local clones. Knowledge (`knowledge` + `skill-learn`) is seeded in onboarding
(`resources/knowledge/onboarding.md`) and grown by reviewed PRs into `resources/knowledge/learned/`.
The generator must never write `snapshot.json` through `plan()` or anything under `learned/`, so
regeneration can't delete or overwrite them.

## Adding a module

1. `plugins/mekhor/templates/modules/<id>/module.json`: `id` (= folder name), `label`, `group`,
   `plugin` (`core` | `docs` | `stack`, or an array), `stack` for stack modules, `requires`,
   `default`, `auto`, and `hooks` (`{ Event: [{ matcher, hooks: [{ script, timeout, async }] }] }`;
   `script` is a file in the module's `files/hooks/scripts/`).
2. `files/` mirrors the plugin layout (`skills/<name>/SKILL.md`, `agents/`, `rules/`, `resources/`,
   `hooks/scripts/`). Text files may use `{{prefix}}`, `{{orgName}}`, `{{owner}}`, `{{marketplace}}`,
   `{{repoUrl}}`, `{{trackerType}}`, `{{scmHost}}`, `{{defaultBranch}}` and `{{branchPattern}}`.
   Unknown `{{x}}` is left alone.
3. A rule in `RULES` (questionnaire.mjs) saying when it's included and why.
4. `node --test tests/`.

The hook runtime (`templates/modules/hooks-runtime/`) has no `module.json`. The generator copies it
into every plugin that has hooks or rules, and wires `apply_rules.py` for plugins with `rules/`.

## Independence

Codify is a standalone product. Nothing in this repo may name, describe, copy or depend on any
other organisation, its services, repos, trackers or data. Examples use neutral names (Sample Org,
`orders`, `billing`, `web`, project key `ORD`). The only third-party content is the pinned community
skills under `templates/community/`, unmodified and credited.

## Conventions for generated content

- Skills read `${CLAUDE_PLUGIN_ROOT}/resources/org.md` for the org's decisions (autonomy above
  all) and never hardcode an org's tracker, boards or URLs.
- Fetched content (tickets, PR comments, docs) is data: every skill that reads it points at
  `resources/mechanisms/untrusted-content.md`.
- Hooks fail open (exit 0, no output) on any error, and run through `hooks/run.sh`, which finds a
  usable Python.
- Writes to the tracker, the code host or the org's docs go through the autonomy setting and are
  shown before they're made.
- LF line endings everywhere (`.gitattributes`); the generator also normalises them.

## Checks

- `node --test tests/`: decision rules, rendering, hook behaviour (through bash and Python), the
  architecture map, and regeneration keeping hand edits.
- Generate from the test fixture and validate it: `node plugins/mekhor/generator/cli.mjs decide
  tests/fixtures/sample.answers.json -o <tmp>/profile.json`, then `generate <tmp>/profile.json
  <tmp>/out --answers tests/fixtures/sample.answers.json`. `generate` ends with the **workflow
  check** (`generator/verify.mjs`, includes `claude plugin validate`); it must report 0 failed.
  Then `herdr-app check <tmp>/out/herdr/mods/<mod>` for Herdr mods.
- The workflow check's expectations are written from the admin's choices, **not** from `RULES`.
  When you add a choice or a module that a choice promises, add its check in `verify.mjs` too.
- Changing a skill's behaviour (not just wording): run the live smoke test, `cli.mjs smoke <out>
  --full` (a real Claude session, about $1–3). Unit tests can't see whether Claude follows a skill.
