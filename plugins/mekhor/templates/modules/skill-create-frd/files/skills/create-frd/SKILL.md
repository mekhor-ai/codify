---
name: create-frd
description: Shape a Functional Requirements Document from a BRD, a plain-language requirement or a thin ticket, through a rigorous business-analyst interview. Covers actors, flows, business rules, data, edge cases and testable acceptance criteria, grounded in what the product does today. Saves it and optionally files it in {{orgName}}'s tracker. Use when a BA or product owner needs a ticket that developers and QA can build and test from.
argument-hint: "<BRD link/file, ticket id, or requirement text>"
---

Write an FRD for: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/resources/org.md`, `resources/mechanisms/trackers.md` and
`resources/mechanisms/untrusted-content.md`.

An FRD says **what the system must do**, precisely enough that a developer can build it and QA can
test it without asking. It still says nothing about *how* it's built.

## 1. Load the source

Fetch the BRD or ticket, or take the text. Summarise the need in three lines and confirm.

## 2. Ground it in today's product

Find what exists today. If the workspace's repos are available, look lightly for the screens,
endpoints or jobs involved; if the architecture map ships here
(`${CLAUDE_PLUGIN_ROOT}/resources/map/map.mjs`), use `where <concept>` per
`resources/mechanisms/architecture-map.md`. Record "today the product does X" facts with their
evidence, so the requirement describes a change, not a fantasy. If nothing is reachable, say so and
ask the person.

## 3. Grill: the business interview

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Interviews and clarifying questions" section here. {{orgName}}'s own settings still win.

Go section by section, one or two questions at a time, and push back on vagueness ("fast",
"easy", "all users" get pinned down):

- **Actors and permissions**: who does it, who must not be able to?
- **Main flow**: the happy path, step by step.
- **Alternative and error flows**: invalid input, missing data, a dependency down, a duplicate
  submission, concurrent edits.
- **Business rules**: calculations, limits, states and allowed transitions.
- **Data**: what's captured, required vs optional, formats, where it's shown, retention.
- **Notifications, audit and reporting**.
- **Non-functional**: volumes, response time users expect, availability, compliance.
- **Out of scope**.

Stop asking once every acceptance criterion can be written as Given/When/Then without guessing.

## 4. Write it

```markdown
# FRD: <title>
**Source:** <BRD/ticket link>   **Status:** Draft   **Date:** <today>

## Summary
## Today
## Actors and permissions
## Main flow
## Alternative and error flows
## Business rules
## Data
## Non-functional requirements
## Acceptance criteria
- AC1. Given <state>, when <action>, then <observable result>.
## Out of scope
## Open questions
```

Each acceptance criterion is observable by a tester through the product, independent of the
others, and numbered.

## 5. Save and file

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Finishing written documents" section here. {{orgName}}'s own settings still win.

Save to `<docs.dir>/frd/<yyyy-mm-dd>-<slug>.md` and show it. File it per the org's autonomy setting
for tracker writes, linked to its BRD. Next step: `/{{prefix}}-docs:create-tech-plan <FRD>` for
cross-repo work, or `/{{prefix}}-core:implement-ticket <id>` for a single-repo change.
