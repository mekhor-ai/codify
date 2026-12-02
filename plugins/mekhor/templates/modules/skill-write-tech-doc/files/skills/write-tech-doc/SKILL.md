---
name: write-tech-doc
description: Write a short technical brief about how something in the codebase works (a flow, a component, an integration, a decision), grounded in the code with file:line references, at most about 400 words of prose. Saved as markdown and published only after the developer approves. Use when someone asks to document, explain in writing, or write up how a part of the system works.
argument-hint: "<topic>"
---

Write a tech doc about: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/resources/org.md` (docs folder, publishing target).

## 1. Pick the shape

Ask which one fits, or infer it from the topic:

| Shape | Sections |
|---|---|
| Flow | Trigger · Steps (numbered, each with file:line) · Failure handling · Where to look when it breaks |
| Component | Responsibility · Interface · Dependencies · Data it owns · Gotchas |
| Integration | Counterparty · Contract · Auth · Retries and failure · Monitoring |
| Decision (ADR) | Context · Decision · Alternatives · Consequences |

## 2. Ground it

Read the code. Use the architecture map for cross-repo parts if it ships here
(`resources/mechanisms/architecture-map.md`). Every claim gets a `path:line` reference or a map
evidence line. If you can't verify something, leave it out or list it under "Unverified".

## 3. Draft, short

At most ~400 words of prose; code and tables don't count. Written for a developer new to the
area. No history and no marketing.

## 4. Approve, then publish

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Finishing written documents" section here. {{orgName}}'s own settings still win.

Show the draft and iterate. On approval save to `<docs.dir>/tech/<slug>.md`, or publish where
`org.md` says {{orgName}} keeps docs, through the connector the person has (Confluence, Notion and
the like). Don't publish without approval.
