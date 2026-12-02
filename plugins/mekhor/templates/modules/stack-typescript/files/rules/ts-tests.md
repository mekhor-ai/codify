---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.spec.ts"
  - "**/*.spec.tsx"
  - "**/__tests__/**"
  - "**/e2e/**"
---

# JS/TS tests ({{orgName}})

- Test behaviour the user or caller sees: render and interact the way a user would (by role and
  label), assert on what's shown or returned, not on internal state.
- One behaviour per test, named for it. `it.each` / `test.each` for variations.
- Mock the network at the edge (the repo's request mocking tool), not the component's own modules.
- No arbitrary waits: await the element or state you expect. Fake timers for time.
- Never commit `.only` or `.skip` to get a run green.
- End-to-end tests use stable selectors (roles, labels, test ids), never CSS chains.
