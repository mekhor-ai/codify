---
paths:
  - "**/*Repository*.cs"
  - "**/*DbContext*.cs"
  - "**/Migrations/**/*.cs"
  - "**/Persistence/**/*.cs"
  - "**/Infrastructure/**/*.cs"
---

# Data access ({{orgName}})

- Queries that only read use `AsNoTracking()`. Project to the shape you need (`Select`) rather than
  loading whole graphs.
- No N+1: load related data with `Include`/projection, or one batched query. Never query inside a loop.
- Pass the `CancellationToken` to every `*Async` call.
- A migration is reviewed like code: no data loss without an explicit, reversible plan; large table
  changes avoid long locks (add nullable → backfill → constrain).
- Never edit a migration that may already have run anywhere; add a new one.
- Raw SQL only with parameters (`FromSql` with interpolation, or parameters). Never concatenate input.
