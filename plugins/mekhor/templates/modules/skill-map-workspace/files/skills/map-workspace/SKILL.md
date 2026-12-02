---
name: map-workspace
description: Build or refresh {{orgName}}'s architecture map on this machine, check what it misses, and draft new patterns or edges for the org profile. Use when someone asks to map the codebase, rebuild the service graph, find who calls what, or when another skill reports "architecture map not available".
argument-hint: "[build | gaps | try <repo> <glob> <regex>]"
---

Build and improve the architecture map. Arguments: `$ARGUMENTS`

The map engine and {{orgName}}'s configuration ship in this plugin:

- engine: `${CLAUDE_PLUGIN_ROOT}/resources/map/map.mjs`
- config: `${CLAUDE_PLUGIN_ROOT}/resources/map/workspace.json` (repos, pattern packs, custom
  patterns, manual edges, set in the mekhor dashboard)
- usage rules: `${CLAUDE_PLUGIN_ROOT}/resources/mechanisms/architecture-map.md`

`MAP` below means `node "${CLAUDE_PLUGIN_ROOT}/resources/map/map.mjs"`.

## 1. Find the workspace

The map scans the repos cloned under one folder. Run `MAP repos` from the current folder:

- It works → that is the workspace. Note the folder from the stderr line.
- Exit 3 → none of {{orgName}}'s repos are under this folder and no snapshot has been published.
  Ask where they are cloned (a parent folder such as `~/code`), and run every later command from
  there.

Partial clones are fine. When a maintainer has published a snapshot
(`${CLAUDE_PLUGIN_ROOT}/resources/map/snapshot.json`), queries merge it in: repos cloned here are
scanned live and win; every other repo comes from the snapshot and is labelled `[snapshot DATE]`.
Treat snapshot facts as true as of that date, and say so when one matters.

## 2. Build

`MAP build`. Report repos, facts and edges per kind in a short table. A repo with 0 facts usually
means it isn't cloned, or no pattern fits its stack.

## 3. Check the gaps

`MAP gaps` lists consumed contracts nobody provides, repos with no edges, and repos where nothing
matched. For each, decide with the person:

| Gap | Likely fix |
|---|---|
| Consumed, no provider | the provider isn't cloned; or it's external (fine); or the provider uses a convention no pattern covers → **custom pattern** |
| Repo with no edges | it talks over something unmapped (a client SDK, a config key) → **custom pattern**, or it really is standalone → **manual edge** if it isn't |
| Nothing matched | stack not covered by the enabled packs → enable a pack, or write a pattern |

## 4. Draft a pattern, test it, hand it over

To cover an in-house convention:

1. Read two or three real call sites in the repo, enough to see the exact shape.
2. Write a regex with a named group `name` for the contract name (and `method` for HTTP verbs).
3. Test it: `MAP try <repo|*> "<files-glob>" "<regex>"`. Iterate until the matches are right and
   there are no false positives in the sample.
4. Give the person the JSON to add under `workspace.patterns` in the org profile:

```json
{ "id": "bus-publish", "kind": "event", "role": "provides", "files": "**/*.cs", "regex": "Bus\\.Emit\\(\"(?<name>[^\"]+)\"" }
```

For links no pattern can see (a cron job calling an API, a shared database), draft a manual edge:

```json
{ "from": "reports", "to": "billing", "kind": "db", "name": "reads invoices table", "evidence": "reports/jobs/nightly.py:40" }
```

The org profile (`mekhor.org.json` in the {{prefix}} marketplace repo) is the source of truth.
Changes reach everyone when it is regenerated. For a local experiment before that,
`MAP init <workspace>` writes a `mekhor.workspace.json` beside the repos, which takes precedence
over the bundled config.

## 5. Share it (maintainers)

When the person maintains {{orgName}}'s marketplace repo and has every repo cloned, offer to refresh
the org-wide snapshot: `MAP publish <marketplace-repo>` writes it into the plugins there. Show the
counts, and remind them it lists file paths and contract names (the marketplace repo should be as
private as the code). They review and commit it; never commit or push for them.

## Never

- Never edit the plugin's bundled `workspace.json` or `snapshot.json` by hand: publishing writes the
  snapshot, and the next install overwrites both.
- Never present a heuristic edge as fact.
