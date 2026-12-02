# Community skills research (for the "Suggested community skills" screen)

Researched 2026-12-01. Facts came from the repos' own README and LICENSE pages on that date.
**Re-check before shipping:** authors change their repos.

## Decisions so far

- The screen is **optional suggestions**, all toggles off by default, with a clear disclaimer.
  Codify works fully without these skills.
- **Updated 2026-12-01: chosen skills are bundled.** The owner wants one install to give the whole
  workflow. Each source becomes its own plugin in the client's marketplace: an unmodified copy at
  the reviewed commit, with the author's licence. `<org>-core` depends on these plugins, and
  Codify's skills use them at the right steps (resources/community.md). Only the chosen skills,
  plus the companions they need, are included. This replaced the earlier "install from the
  author's source" approach.
- Bundled plugin names follow upstream (`mattpocock-skills`, `emil`, `humanizer`,
  `differential-review`). Anthropic's became `web-ui-skills`, because names starting with
  `anthropic-` are reserved for Anthropic.
- Companion skills that get bundled: grill-me needs grilling. grill-with-docs needs grilling and
  domain-modeling. improve-codebase-architecture needs codebase-design, domain-modeling and
  grilling. tdd needs codebase-design. Emil's skills link to choreograph and
  animation-performance. differential-review needs its `adversarial-modeler` agent.
- Some skills can only be started by a person (`disable-model-invocation`): grill-me,
  grill-with-docs, improve-codebase-architecture, review-animations. The workflow uses their
  model-invocable companions and tells users when to run the others.
- Reviewed file by file on 2026-12-01: no network calls, git writes or deletes in the
  instructions. The only bundled executable is webapp-testing's `scripts/with_server.py`, which
  starts local dev servers and polls localhost; checked in full and harmless.
  differential-review uses Bash for git history and writes its report to a file.
- Updates: `generator/community-sync.mjs` (`check` → `pull` → review the git diff → release).

## Verdicts

| Skill | Repo | Licence | Verdict | Notes |
|---|---|---|---|---|
| grill-me (+ `grilling` companion) | github.com/mattpocock/skills | MIT (2026 Matt Pocock) | **Suggest** | Claude interviews you about a plan until every decision is settled. Instructions only. Its most popular skill |
| grill-with-docs, improve-codebase-architecture, tdd | github.com/mattpocock/skills | MIT | **Suggest (selected only)** | Install individually: `npx skills@latest add mattpocock/skills --skill <name>` |
| implement, implement-spec, pr, code-review, to-spec, to-tickets, triage | github.com/mattpocock/skills | MIT | **Don't suggest** | Overlap with Codify's implement-ticket / pr-open / code-reviewer; they drive commits and PRs |
| git-guardrails-claude-code | mattpocock/skills (`skills/misc`) | MIT | **Don't suggest** | Duplicates Codify's guard_bash hook |
| emil-design-eng, apple-design, review-animations, break-ui, improve-animations | github.com/emilkowalski/skills | MIT (2026 Emil Kowalski) | **Suggest for frontend stacks** | Instructions only. `learn-taste` writes DESIGN.md; `ask-sonner` / `pick-ui-library` promote the author's libraries. Install: `/plugin marketplace add emilkowalski/skills`, `/plugin install emil@emilkowalski` |
| humanizer | github.com/blader/humanizer | MIT (2025 Siqi Chen) | **Suggest with the docs plugin** | Rewrites AI-sounding prose; leaves code alone; edits files in place. Install: `/plugin marketplace add blader/humanizer`, `/plugin install humanizer@humanizer` (Claude Code 2.1.142+) |
| lemo-opuscar | github.com/lemomo-ai/lemo-opuscar | Code MIT; **docs/skill markdown CC BY-NC 4.0**; films CC BY 4.0 | **Exclude** | Makes short films with code; not engineering. Non-commercial docs licence. Runs setup.sh, downloads to ~/lemo-opuscar, needs ffmpeg/Python |
| frontend-design, webapp-testing, skill-creator | github.com/anthropics/skills | No root LICENSE; skills say Apache 2.0 (only docx verified); "demonstration and educational purposes" | **Suggest, install from Anthropic's marketplace only** | `/plugin marketplace add anthropics/skills`. Check each skill's LICENSE.txt before listing |
| superpowers (TDD, systematic-debugging, writing-plans…) | github.com/obra/superpowers | MIT (2025 Jesse Vincent) | **Don't combine with Codify** | A complete alternative workflow: SessionStart hook every session, git merge/worktree operations, logo fetch from primeradiant.com (telemetry; `SUPERPOWERS_DISABLE_TELEMETRY`) |
| differential-review, insecure-defaults, supply-chain-risk-auditor, static-analysis, sharp-edges | github.com/trailofbits/skills | **CC BY-SA 4.0** | **Suggest for security-minded clients, marketplace install only** | Never copy (share-alike). Avoid github-triage (merges PRs), git-cleanup (deletes branches), gh-cli (intercepts fetches) |

## Draft disclaimer text for the screen

> **Suggested community skills (optional)**
>
> These are open-source skills from respected developers that we've reviewed and found work well
> alongside Codify. They're suggestions, not requirements: Codify works fully without them, so
> skip any or all of them.
>
> Each one stays with its author. It's installed from the author's own source, under the author's
> licence, and updates come from them, not from mekhor. We note what each skill can do (some only
> give Claude instructions, some run scripts) so you can decide with your security team.

## Sources

- https://github.com/mattpocock/skills
- https://github.com/emilkowalski/skills
- https://github.com/blader/humanizer
- https://github.com/lemomo-ai/lemo-opuscar
- https://github.com/anthropics/skills
- https://github.com/obra/superpowers
- https://github.com/trailofbits/skills
