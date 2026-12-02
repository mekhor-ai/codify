---
name: release-note
description: Write the release note for delivered work, either one feature (from its ticket and linked PRs) or a release (all PRs merged between two tags or dates). Separates what users will notice from internal changes, in plain language. Saves it and optionally files or posts it. Use when someone asks for release notes, a changelog, or "what shipped".
argument-hint: "<ticket id | tag..tag | since <date>>"
---

Write release notes for: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/resources/org.md`, `resources/mechanisms/trackers.md` and
`resources/mechanisms/code-hosts.md`.

## 1. Collect what shipped

- **Ticket id** → the ticket, its sub-tasks, and the PRs linked to it.
- **Range** (`v1.4.0..v1.5.0`, or `since 2026-11-01`) → merged PRs in that range
  (`git log --merges --first-parent <range>` plus the code-host PR list), and the tickets they
  reference.

For each item: what changed for users, who it affects, any action they must take (config, data
migration, a deprecation), and the ticket/PR links.

## 2. Write

```markdown
# Release notes: <name or version> (<date>)

## Highlights
- <user-visible change, in the user's words: what they can do now>

## Improvements
## Fixes
## Action required
- <migrations, config changes, deprecations, with dates>

## Internal
- <refactors, dependencies, infrastructure: one line each>
```

Plain language, user benefit first. No ticket jargon in Highlights. Never claim something shipped
that has no merged PR.

## 3. Save and share

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Finishing written documents" section here. {{orgName}}'s own settings still win.

Save to `<docs.dir>/releases/<version-or-date>.md` and show it. Filing a Release Note ticket or
posting it follows the org's autonomy setting for tracker writes.
