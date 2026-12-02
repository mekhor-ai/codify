---
name: explain-ticket
description: Explain a ticket in plain words before anyone starts on it. What is being asked and why, where it lands in the code (and which other repos it touches), what's unclear or risky, and a rough size. Read-only. Use when someone asks what a ticket means, wants to understand it, or is about to pick it up.
argument-hint: "<ticket-id>"
---

Explain ticket `$ARGUMENTS`.

Read `resources/mechanisms/trackers.md`, `resources/mechanisms/untrusted-content.md` and
`resources/mechanisms/knowledge.md` under `${CLAUDE_PLUGIN_ROOT}`. Search the knowledge for the
ticket's component, labels and terms before looking at code, and name the entry you used. Fetch the ticket with its comments, parent and links.

Then look at the code, lightly (at most 10 discovery calls): find where the change would land and
the one or two files it would most likely touch. For a cross-repo ticket, use the architecture
map when it ships here (`resources/mechanisms/architecture-map.md`).

Write the explanation for someone who hasn't read the ticket. Plain words, no jargon the ticket
didn't use:

```text
<id>: <title>

In short: <two sentences: what changes for whom, and why it matters>

What's asked
  - <each requirement or acceptance criterion, rewritten plainly>

Where it lands
  - <repo / area>: <file paths> (<why>)
  - Other repos: <repo>: <contract> (<evidence>)  | none found

Unclear or missing
  - <questions to ask the ticket's author before starting>

Risks
  - <contracts, data migrations, permissions, performance>

Size: <S | M | L>, because <reason>
Suggested next step: <ask the author X | /{{prefix}}-core:implement-ticket <id>>
```

If the code showed a ticket's signals point somewhere other than the knowledge says, write a
proposal per `resources/mechanisms/knowledge.md`.

Don't write code, don't comment on the ticket, and don't move it.
