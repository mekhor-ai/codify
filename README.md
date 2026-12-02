<p align="center">
  <img src="docs/assets/logo.png" alt="mekhor AI" width="360">
</p>

<h1 align="center">mekhor Codify</h1>

<p align="center">
  <strong>Generate your organisation's own agentic engineering workflow for Claude Code, from a 20-minute onboarding.</strong>
</p>

<p align="center">
  <a href="https://github.com/mekhor-ai/codify/actions/workflows/ci.yml"><img src="https://github.com/mekhor-ai/codify/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-9b6dff" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A518-9b6dff" alt="Node 18+">
  <img src="https://img.shields.io/badge/dependencies-0-9b6dff" alt="No dependencies">
  <img src="https://img.shields.io/badge/Claude%20Code-plugin-9b6dff" alt="Claude Code plugin">
</p>

---

Teams that get real leverage from AI coding agents don't just install a model. They encode **how
they work**: how a ticket becomes a plan, when a human approves, what the agent may never touch,
how code is built here, and how their services fit together.

Codify interviews someone who knows your organisation, then **generates a Claude Code marketplace
that belongs to you**: plugins, skills, agents, hooks, rules and an architecture map, each one tied
to an answer you gave. It works for any team, in any language, and ships none of anyone else's data.

**[▶ Watch the demo](docs/demo/index.html)**: one ticket goes from requirements to a reviewed pull
request, while the workflow it follows lights up. (Open the file in a browser.)

## How it works

```mermaid
flowchart LR
  A["Onboarding<br/>chat or dashboard"] --> B["Your answers"]
  B --> C["decide()<br/>every module gets a reason"]
  C --> D["Your marketplace repo<br/>plugins, skills, hooks,<br/>blueprint, map config"]
  D --> E["Workflow check<br/>does it match your choices?"]
  D --> F["Your developers<br/>claude plugin install"]
  G["Your repos"] -. "map snapshot" .-> D
  F -. "lessons learned (PRs)" .-> D
```

1. **Onboard.** In the local dashboard or as a conversation with Claude: who uses it, **how far AI
   goes on its own** at each stage, your tracker and code host, your languages, **how you build**,
   and your architecture.
2. **See what you'll get, and why.** Every plugin, skill and hook is tied to an answer ("You chose
   *Build after approval*: plan, one approval gate, then a test-first build").
3. **Generate.** Your marketplace repo is written, then **checked against your choices**: the right
   skills are in or out, every setting reached the skills, and the guards really block. Push it, and
   everyone installs it with two commands.

## What your organisation gets

| | |
|---|---|
| **Ticket to pull request** | `implement-ticket`: reads the ticket, branches, asks only what changes the approach, plans, waits at **one approval gate**, builds test-first, verifies, then a separate reviewer checks the change and Claude **repairs what it finds** (up to 3 rounds). `pr-open`, `pr-address`, `investigate-bug`, `explain-ticket`. |
| **New services** | `new-service`: scaffolds a service from your blueprint and **copies your reference repo's structure**, with every must-have (health, logging, tracing, Dockerfile, CI, README). |
| **Your blueprint** | "How we build": architecture style, API conventions, data ownership, testing, your own rules. **Must** rules apply to all code; **pattern** rules to new code, while existing code keeps following its surroundings. The reviewer cites rule ids. |
| **Any language** | 12 built-in (Python, .NET, TypeScript, Java/Spring, Kotlin, Go, Rust, Ruby, PHP, Swift, C/C++, Dart) plus any language you name. Language-agnostic engineering principles for every file. |
| **Architecture map** | Built from your repos: HTTP routes, gRPC, Kafka, MassTransit, tables, URL settings and your own patterns. **Every fact cites `file:line`.** A published snapshot means nobody needs every repo cloned. |
| **Org knowledge** | What code can't show (where work usually lands, who owns what, gotchas), seeded in onboarding and grown through `learn`, which turns lessons from real work into reviewed pull requests. |
| **Docs** | `create-brd`, `create-frd` (testable acceptance criteria), `create-tech-plan` (one work package per repo), `write-tech-doc`, `release-note`. |
| **Guardrails** | Blocks destructive commands (`rm -rf`, `git reset --hard`, force pushes, `DROP TABLE`) and edits to secrets and lockfiles. Conventions inject the moment Claude edits a matching file. |
| **Herdr workspace** | Optional: your colours, a top bar with your links, and a launcher that opens any repo with Claude Code. |

## Design principles

- **The organisation decides how far AI goes.** Autonomy is a setting per stage, and every skill reads it.
- **Evidence, not vibes.** The map cites `file:line`; the reviewer cites the rule; plans cite the blueprint.
- **Plug and play.** Nothing about any organisation ships with Codify. The map, knowledge and
  blueprint are built from *your* answers and *your* code.
- **Never a blocker.** Any language works; hooks fail open; a missing tool is skipped, not an error.
- **Tested for real.** Unit and runtime tests, a workflow check after every generation, and an
  optional live smoke test that runs the workflow in a real Claude session.

## Get started

In Claude Code:

```bash
claude plugin marketplace add https://github.com/mekhor-ai/codify
claude plugin install mekhor@mekhor
```

Then run `/mekhor:onboard`, or `/mekhor:onboard --dashboard` for the browser version.

Without Claude Code, from a clone:

```bash
node plugins/mekhor/generator/cli.mjs dashboard
# or scripted:
node plugins/mekhor/generator/cli.mjs decide answers.json -o profile.json
node plugins/mekhor/generator/cli.mjs generate profile.json ../my-org-marketplace --answers answers.json
node plugins/mekhor/generator/cli.mjs smoke ../my-org-marketplace --full   # optional, uses your Claude account
```

**Requirements:** Node 18+ (generator, dashboard, map) and Python 3.8+ (generated hooks). No npm
dependencies and no symlinks, so Windows, macOS and Linux all work out of the box.

## Updating an organisation's setup

Run `/mekhor:onboard <marketplace>/mekhor.answers.json` (or open the dashboard from that folder),
change any answer, and generate into the same folder. Codify raises the version (minor when plugins
or skills change, patch otherwise), writes a `CHANGELOG.md` entry, keeps files you edited by hand,
and never touches the map snapshot or learned knowledge. Teammates run
`claude plugin marketplace update <name>`.

## Repository layout

```
plugins/mekhor/                 the plugin you install
  skills/onboard/               /mekhor:onboard
  generator/
    questionnaire.mjs           questions and the answers-to-modules rules (pure: browser + Node)
    stacks.mjs                  the language catalogue (pure)
    generate.mjs                profile → marketplace files (pure plan(), then write())
    verify.mjs                  the workflow check
    smoke.mjs                   the live smoke test
    cli.mjs                     questions | decide | scan | generate | verify | smoke | dashboard
    dashboard/                  the local onboarding web app
  templates/modules/<id>/       one folder per module: module.json + the files it contributes
  templates/stack-generic/      hooks for any language without a hand-written pack
  templates/community/          optional open-source skills, pinned and unmodified
tests/                          node --test tests/
docs/                           demo, assets, research notes
```

## Contributing

Contributions are welcome: a language, a map pattern for your framework, a skill, a fix. Start with
[CONTRIBUTING.md](CONTRIBUTING.md); the maintainer guide is [CLAUDE.md](CLAUDE.md). Please follow the
[code of conduct](CODE_OF_CONDUCT.md), and report security issues privately ([SECURITY.md](SECURITY.md)).

## Author

Created and maintained by **Arman Hussain** · [LinkedIn](https://www.linkedin.com/in/arman-hussain-a2a91b118)

## Licence and credits

[MIT](LICENSE) © 2026 Arman Hussain and contributors. The optional community skills keep their authors' licences, listed in each
generated marketplace's `THIRD-PARTY-NOTICES.md`: skills by Matt Pocock, Emil Kowalski, Anthropic,
Siqi Chen (Humanizer) and Trail of Bits. Thank you to their authors.
