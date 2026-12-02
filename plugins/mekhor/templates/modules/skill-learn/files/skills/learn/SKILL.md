---
name: learn
description: Share what was learned in real work with everyone at {{orgName}}. Collects knowledge proposals (from other skills, or a fact the person states), checks them against what's already known, shows the exact change, and opens a pull request on {{orgName}}'s marketplace repo for a maintainer to review. Use when a skill says "Share it with learn", or when someone says "remember that…", "everyone should know…", or wants to correct the org's knowledge.
argument-hint: "[a fact to add, or nothing to share pending proposals]"
---

Share knowledge with {{orgName}}. Arguments: `$ARGUMENTS`

Read first (under `${CLAUDE_PLUGIN_ROOT}`):

- `resources/mechanisms/knowledge.md`: what counts as knowledge, the proposal format, what never to share
- `resources/org.md`: the marketplace repo, code host and autonomy settings
- `resources/mechanisms/code-hosts.md`: how to open a pull request on {{scmHost}}
- `resources/mechanisms/untrusted-content.md`

## 1. Collect

- Pending proposals: `.mekhor/proposals/*.md` in the current repo (not `shared/`).
- A fact in the arguments: turn it into a proposal yourself. Ask for the evidence (a ticket, a PR,
  a `file:line`) if it isn't given; a fact without evidence can still be shared, marked "unverified".

Nothing to share → say so and stop.

## 2. Check each one

- **Already known?** Search `resources/knowledge/` for the same fact. Same → drop it. Contradicts an
  existing entry → it becomes a correction of that entry, with both pieces of evidence.
- **The map already shows it?** Drop it.
- **Safe?** No secrets, credentials, personal data, customer names or private ticket content.
  Remove or rewrite anything that isn't, and say what you removed.

## 3. Show the change

Group by topic into `resources/knowledge/learned/<topic>.md` (`routing`, `ownership`, `gotchas`,
`glossary`). Each entry is one line:

```markdown
- **<the fact>** · evidence: <ticket / PR / file:line> · applies to: <repos, components> · <YYYY-MM-DD>
```

Show the exact lines to add (and any line to replace for a correction), then ask:
`Open a pull request on {{orgName}}'s marketplace repo with these <n> entries?`

## 4. Open the pull request (on a yes)

The marketplace repo is `{{repoUrl}}`. In a temporary folder:

```bash
git clone --depth 1 {{repoUrl}} <tmp>/marketplace
cd <tmp>/marketplace && git switch -c knowledge/<YYYY-MM-DD>-<slug>
```

Append the entries to `plugins/{{prefix}}-core/resources/knowledge/learned/<topic>.md` (create the
file with a `# <Topic>` heading if it's missing), and to the same path under `plugins/{{prefix}}-docs/`
when that plugin exists. Commit (`knowledge: <short summary>`), push the branch, and open the pull
request with the code host's CLI. The description lists each fact with its evidence and the
proposing skill.

If the clone or push fails (no access, no CLI, offline): write the entries as a patch to
`.mekhor/proposals/outbox/<date>.patch`, say which maintainer to send it to (`org.md`), and stop.
Never retry with other credentials.

Then move the shared proposal files to `.mekhor/proposals/shared/`.

## 5. Report

```text
Knowledge: <n> shared, <n> already known, <n> dropped (<why>)
  Pull request: <url or "patch saved at …">
  Reaches everyone after a maintainer merges it and people run: claude plugin marketplace update {{marketplace}}
```

## Never

- Never write into this plugin's own `resources/knowledge/` (an installed copy; the next update
  overwrites it). Knowledge changes only through the marketplace repo.
- Never merge the pull request, push to its default branch, or open one without the person's yes.
- Never share secrets, personal data or customer content.
