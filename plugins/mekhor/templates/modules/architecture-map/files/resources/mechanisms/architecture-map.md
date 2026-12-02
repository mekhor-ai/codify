# Architecture map: cross-repo facts with file:line evidence

{{orgName}}'s architecture map answers cross-repo questions from code, not memory: who serves an
HTTP route, who publishes or consumes an event or topic, who implements and calls an RPC service,
which repo owns a table, which URL settings point where, and what {{orgName}} declared by hand.
Every fact cites the file and line that proves it (or `mekhor.workspace.json` for a declared one).

The map is built **on the person's machine** from the repos they have cloned, using the patterns
{{orgName}} configured in the mekhor dashboard (`resources/map/workspace.json`). When a maintainer
has published a snapshot (`resources/map/snapshot.json`), every repo that isn't cloned here comes
from it, labelled `[snapshot DATE]`: true as of that date. When a snapshot fact drives a decision
(a consumer list, a contract shape), say it's from the snapshot, and check the repo itself if it's
cloned anywhere the person can reach.

## Run it

```bash
node "${CLAUDE_PLUGIN_ROOT}/resources/map/map.mjs" <command> [args]
```

Run it from the folder that holds the cloned repos, or any folder inside one. Quote the path.

| Question | Command |
|---|---|
| Which repos exist, what they do, who owns them | `repos` |
| What does repo X provide, consume, call, and who calls it | `service <name>` |
| Who provides and who consumes this route/event/topic/rpc/table | `contract <kind> <name>` (`*` for any kind) |
| How does A reach B | `path <A> <B>` |
| Where does a concept live | `where <text>` |
| What depends on X (coarse) | `impact <name>` |
| What looks unmapped | `gaps` |
| Build or rebuild the graph | `build` |

Names match loosely and through aliases. Turn "the billing service" from a ticket into a repo with
`service billing`.

## Rules for every answer

1. **Cite the evidence path printed beside each fact**, and say the fact comes from the
   architecture map. The first stderr line gives the graph's build date; mention it when the graph
   is more than a week old.
2. **Exit 3 (no config or no graph):** say "architecture map not available" with the stderr line,
   offer `/{{prefix}}-core:map-workspace`, and carry on from the code you can read. Label those
   findings "from code, not the map". Never invent cross-repo facts.
3. **Exit 1 is a miss, not proof of absence.** Try `where <shorter text>` before concluding that
   something doesn't exist. Patterns only find what they were written for.
4. **Don't size a change with `impact`.** For a contract change, list consumers with `contract`.
5. Edges marked `[heuristic]` come from a URL setting whose name contains a repo name. Treat them
   as leads to confirm in code, not facts.
6. The map holds no prose beyond each repo's one-line description. For what a repo is *for*, read
   its README.
