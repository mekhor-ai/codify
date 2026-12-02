---
name: pr-open
description: Open a pull request for the current branch the {{orgName}} way. Reviews the diff with the code-reviewer agent, runs the repo's verify commands as a blocking gate, writes the title and description in {{orgName}}'s template, links the ticket, and opens it on {{scmHost}}. Use when the developer is ready to open a PR.
argument-hint: "[ticket-id] [--draft]"
---

Open a PR for the current branch. Arguments: `$ARGUMENTS`

Read `resources/mechanisms/config.md`, `resources/org.md` (PR template, merge policy, autonomy),
`resources/mechanisms/code-hosts.md` and `resources/mechanisms/trackers.md`, all under
`${CLAUDE_PLUGIN_ROOT}`.

## 1. Gather

```bash
git branch --show-current
git status --porcelain
git log --oneline origin/<target>..HEAD
git diff --stat origin/<target>...HEAD
```

- On the default branch → stop: PRs come from a feature branch.
- Uncommitted changes → list them and ask whether to commit them first. Write the commit
  message from the diff, show it, and commit only on a yes.
- **Ask for the target branch** (offer the default branch first). Don't assume.
- Ticket id: from the arguments, else from the branch name via the tracker's id pattern, else ask
  (or "none").

## 2. Review before anything leaves the machine

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Reviewing a change" section here. {{orgName}}'s own settings still win.

First check the ledger, `.mekhor/reviews/<branch-slug>.json`, per
`${CLAUDE_PLUGIN_ROOT}/resources/review-ledger.md` ("Is the last review current?"):

- **It covers the code being pushed** (the tree is clean, so everything is committed, and the
  fingerprints match) and has no `open` or `regressed` must-fix → don't review again. Say `Already reviewed at this exact code (pass <n>, verdict
  <verdict>).` and go on. This is the usual case after `implement-ticket`'s review and repair.
- **Otherwise** run the `code-reviewer` agent on `origin/<target>...HEAD` plus any uncommitted
  work. With a ledger this is a re-review of the delta. Persist the ledger block the agent emits.

- **Must-fix** → resolve before going on (fix them, or the developer explicitly declines with a
  reason, recorded as `declined`).
- **Should-fix / consider** → show them; the developer decides.

## 3. Verify gate (blocking)

Run every verify command from `.claude/{{prefix}}.json` in order. Any failure → stop, show the
output and the command, and don't open the PR. Tests that hit live services are opt-in; ask
first. No config → ask which commands prove this change.

## 4. Write the PR

> **Community skills:** if `${CLAUDE_PLUGIN_ROOT}/resources/community.md` exists, also follow its "Finishing written documents" section here. {{orgName}}'s own settings still win.

- **Title**: `<type>(<area>): <summary>` with the ticket id where {{orgName}} puts it (see
  `org.md`; default: `[<id>] <summary>`). Type from the diff: feat, fix, refactor, test, docs,
  chore.
- **Description**: {{orgName}}'s PR template from `org.md` if there is one; otherwise:
  - **Why**: the ticket's goal in one or two sentences, and a link to it
  - **What changed**: grouped by area, each line naming the files
  - **How it was verified**: the commands that passed, and any manual checks
  - **Risks / follow-ups**: contract changes and their consumers (cite the architecture map
    when it was used), migrations, flags
  - The tracker's closing keyword when it has one (`Closes #123` on GitHub)

Write it to a temp file. **Show the title and description, and ask before pushing.**

## 5. Open it

Push with `git push -u origin <branch>` and open the PR with the code-host command, as a draft
when `--draft` was passed or `org.md` sets autonomy `pr: draft`. Add reviewers when the developer
names them or the org lists default reviewers.

The tracker is only written to when `org.md` sets autonomy `trackerWrites: auto`: then move
the ticket to its review state. With `ask`, offer it. With `never`, don't.

## 6. Report

```text
PR #<n>: <title>
  <url>
  Target: <branch>   Draft: <yes/no>   Reviewers: <names>
  Review: <must> must-fix resolved · <should> should-fix (<declined> declined)
  Verify: <commands> passed
```

## Never

- Never force-push, push to the default branch, or merge.
- Never open a PR with a failing verify command or an unresolved must-fix.
- Never skip the review on a ledger whose fingerprint doesn't match the code being pushed.
