# Review ledger

The `code-reviewer` agent keeps a small ledger per branch so the **second review costs a fraction
of the first**: it records what was found, what got fixed, and what the developer deliberately
declined, so a re-review verifies the delta instead of starting over and re-raising settled points.

## Where

`.mekhor/reviews/{branch-slug}.json` in the repo under review. `{branch-slug}` is the branch with `/`
replaced by `-`. When creating the folder, also write `.mekhor/reviews/.gitignore` containing the
single line `*`. That keeps every ledger, and the `.gitignore` itself, out of git without touching
the repo's tracked `.gitignore`. It lives outside `.claude/` on purpose: Claude Code asks before
every write there, which would interrupt each review round.

## Shape

```jsonc
{
  "branch": "feature/123-fix-rounding",
  "passes": [
    { "pass": 1, "reviewedSha": "a1b2c3d", "reviewedTree": "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", "scope": "full", "dirtyTree": true, "at": "2026-11-30T10:00:00Z" }
  ],
  "findings": [
    {
      "id": "F1",                    // stable for the branch's life; never renumber
      "severity": "must",            // "must" | "should" | "consider"
      "file": "src/billing/invoice.py",
      "line": 42,
      "summary": "Rounds each line before summing; totals drift by a cent on long invoices.",
      "state": "open",               // "open" | "fixed" | "declined" | "regressed"
      "firstSeenPass": 1,
      "lastSeenPass": 1,
      "declinedReason": null         // required when state is "declined"
    }
  ],
  "rounds": [                        // only when implement-ticket ran its review-and-repair loop
    { "round": 1, "pass": 1, "reviewedSha": "a1b2c3d", "found": ["F1", "F2"], "fixed": [], "declined": [], "verify": "green", "verdict": "ready after must-fixes" },
    { "round": 2, "pass": 2, "reviewedSha": "e4f5a6b", "found": [], "fixed": ["F1", "F2"], "declined": [], "verify": "green", "verdict": "ready" }
  ]
}
```

- `declined` + a reason is never re-analysed; it is carried into the report as one line.
- `regressed` (a fixed finding came back) is reported as must-fix whatever its old severity.
- `rounds` is a log of `implement-ticket`'s review-and-repair loop, one entry per round:
  `found` lists the findings new or still open in that round's pass, and `fixed` the ones that
  pass confirmed fixed. It's history only: the reviewer never reads it to decide anything.

## Who writes it

The reviewer is read-only on purpose. It ends every report with the **whole merged ledger** in a
fenced block:

````text
```review-ledger
{ ...the full ledger... }
```
````

The caller (a skill, or the main session) writes that block verbatim to the ledger path. The
reviewer copies `rounds` forward unchanged. After writing, a caller may only add a `rounds` entry
or mark a finding `declined` with its reason; `fixed` and `regressed` are the reviewer's to set.

## Is the last review current?

A commit sha can't answer this: `implement-ticket` leaves its work uncommitted, and the developer
commits it later. So each pass also records `reviewedTree`, a fingerprint of the exact files on
disk, taken with a throwaway index so the real one is never touched:

```bash
idx="$(git rev-parse --git-path mekhor-review.index)"; cp "$(git rev-parse --git-path index)" "$idx" && GIT_INDEX_FILE="$idx" git add -A && GIT_INDEX_FILE="$idx" git write-tree
```

Leave the throwaway index where it is: it lives inside `.git`, git ignores it, and the next run
overwrites it. Don't `rm` it: Claude Code's safety check blocks deleting a path held in a
variable. It honours `.gitignore`, and it's the same before and after the developer commits that code
(after a commit it equals `git rev-parse HEAD^{tree}` on a clean tree). The last review **covers
the current code** when the current fingerprint equals the last pass's `reviewedTree`. Any
difference means the code changed since, and it needs at least a delta re-review.

## Reading it

- No file or no passes → pass 1, full review.
- A file with passes → re-review from the last `reviewedSha`: verify open findings, review only
  what changed since, carry declined ones forward untouched.
- Malformed, or `branch` doesn't match → say so in one line, do a full pass, overwrite.
