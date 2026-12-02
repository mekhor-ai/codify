---
paths:
  - "**/*.ts"
  - "**/*.tsx"
  - "**/*.vue"
  - "**/*.mts"
---

# TypeScript style ({{orgName}})

{{orgName}}'s frontend and Node tooling is in the stack plugin's `resources/stack.md`; the repo's
`tsconfig.json`, lint and formatter config win where they differ.

- No `any`. Use `unknown` at untyped boundaries and narrow it; no `as` casts to silence the
  compiler, and no `@ts-ignore` (use `@ts-expect-error` with a reason, rarely).
- Validate external data (API responses, URL params, storage, env) at the boundary with the
  repo's schema library, then pass typed values inward.
- Prefer `type`/`interface` as the repo does; export types alongside the code that owns them.
- Async: always `await` or return promises; no floating promises. Handle errors where you can act
  on them, and surface them to the user in UI code.
- Imports: use the repo's path aliases; no deep imports into another feature's internals.
- No environment secrets in client bundles. Only explicitly public env vars reach the browser.
