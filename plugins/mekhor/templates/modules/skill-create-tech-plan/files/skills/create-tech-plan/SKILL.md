---
name: create-tech-plan
description: Create the technical plan for a feature that spans repos. An architect's helicopter view of the impacted repos, the contracts between them, the decisions that constrain each team, the rollout order, and one work package per impacted repo that implement-ticket builds from. Grounded in the architecture map with file:line evidence. Use when an architect or tech lead plans a feature, an FRD is ready for engineering, or a ticket touches more than one service.
argument-hint: "<FRD/ticket id or file>"
---

Plan: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/resources/org.md`, `resources/mechanisms/architecture-map.md`,
`resources/mechanisms/trackers.md` and `resources/mechanisms/untrusted-content.md`. When
`resources/blueprint.md` exists, the design follows it: contracts use its API rules (errors,
versioning, naming), data stays with its owning service, and a work package that creates a new
service says so and points at `/{{prefix}}-core:new-service`. Cite rule ids (`BP-…`) in the plan.
Read `resources/mechanisms/knowledge.md` and search the knowledge for the feature's terms: owners
and gotchas it records belong in the plan's risks.

`MAP` = `node "${CLAUDE_PLUGIN_ROOT}/resources/map/map.mjs"`, run from the folder holding the repos.

## 1. Requirements

Load the FRD or ticket and list its acceptance criteria. Thin requirements (no ACs, vague
behaviour) → stop and suggest `/{{prefix}}-docs:create-frd` first.

## 2. Map the current system

- For each concept in the requirement: `MAP where <concept>`.
- For each candidate repo: `MAP service <repo>`.
- For each contract that may change: `MAP contract <kind> <name>` lists every consumer.
- For each pair that must talk: `MAP path <a> <b>`.

Then read the code at the evidence lines that matter. Everything in the plan's *Current state* cites
evidence. If the map isn't available, say so, offer `/{{prefix}}-core:map-workspace`, and work from
the repos you can read, labelled "from code, not the map".

## 3. Design, with the person

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Interviews and clarifying questions" and "Designing a solution" sections here. {{orgName}}'s own settings still win.

Propose one design, plus a credible alternative where one exists, as a short comparison, and ask
the architect to choose. Settle explicitly:

- **Contracts**: every new or changed API/event/RPC/table: exact fields, types, nullability,
  error semantics, versioning. Breaking changes need a migration path.
- **Ownership**: which repo owns which data and logic.
- **Rollout order**: what deploys first so that nothing breaks in between. Feature flags.
- **Non-functional**: load, idempotency, retries, observability (what to log, metric, alert).

## 4. Write the plan

```markdown
# Tech plan: <title>
**Source:** <FRD link>   **Author:** <architect>   **Date:** <today>

## Summary
## Current state (with evidence)
## Design
## Contracts
## Decisions and alternatives considered
## Rollout order
## Risks
## Work packages
### <repo>: <one-line goal>
**Parent:** <FRD/epic>   **Depends on:** <other work packages>
#### Contract obligations
<exact shapes this repo must provide or consume>
#### Decisions that constrain this repo
#### Acceptance criteria (observable at the repo's boundary)
#### Notes for the implementer
```

Save to `<docs.dir>/tech-plans/<yyyy-mm-dd>-<slug>.md` and show it.

## 5. File the work packages

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Finishing written documents" section here. {{orgName}}'s own settings still win.

Per the org's autonomy setting for tracker writes: one ticket per work package under the parent,
description = that work package section verbatim (it opens with `**Parent:**` and carries
`## Contract obligations`, which `implement-ticket` recognises), linked in rollout order. Report
the links. Each team then runs `/{{prefix}}-core:implement-ticket <key>` in its repo.
