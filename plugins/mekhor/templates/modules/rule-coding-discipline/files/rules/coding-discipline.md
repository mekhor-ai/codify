---
paths:
{{sourceGlobs}}
---

# Coding discipline

Caution over speed. For a trivial edit (a typo, an import) use judgment.

## Understand before changing
- If the task can be read two ways, say so and ask. Don't pick silently.
- Something that looks like a bug (an odd asymmetry, a "missing" check) is often deliberate. Check
  `git log -p` on the lines and the tests before "fixing" it.

## Smallest change that solves it
- No features, options or abstractions nobody asked for. Generalize at the second real consumer,
  not the first.
- No error handling for cases that can't happen. Validate at system boundaries (user input,
  external APIs, message payloads) and let internal misuse fail loudly.
- No silent stubs. Unfinished paths raise an explicit "not implemented" error.

## Surgical edits
- Touch only what the task needs. Match the file's existing style even when you'd write it
  differently: the repo's config and neighbouring files are the authority, not your taste.
- Notice unrelated dead code? Mention it; don't delete it. Do remove anything *your* change orphaned.
- Every changed line should trace back to the task.

## Prove it works
- Turn the task into something checkable: a failing test that reproduces the bug or describes the
  feature, then make it pass.
- Run the lint, type check, build and tests that cover the change. "Looks done" is not done.
- Fix root causes. Never skip, weaken or delete a test, widen an assertion, or add
  `--no-verify` / blanket ignores to turn red into green.

## Comments
- Default to none. Explain *why*, never *what*. One or two lines.
- No ticket ids, changelog notes, author stamps, banners or commented-out code. Git history holds
  those.

## Logging
- Log outcomes and decisions someone would query during an incident, not control flow.
- Never log inside a per-item loop; aggregate. Never log secrets, tokens, payloads or personal data.
