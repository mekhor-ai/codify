---
paths:
  - "**/*.py"
---

# Python style ({{orgName}})

{{orgName}}'s standard Python tooling is in the stack plugin's `resources/stack.md`; the repo's
`pyproject.toml` wins where it differs.

- Type-annotate every function signature. Avoid `Any` and `cast` except at a genuinely untyped
  boundary, with a comment saying why.
- Validate at the boundary (request models, settings, message payloads) with the repo's validation
  library; pass typed objects inward, never raw dicts.
- Settings come from the environment through one settings object. No `os.environ[...]` scattered
  through the code, no secrets in defaults.
- Errors: raise specific exceptions; never a bare `except:` or `except Exception: pass`. Translate
  to the API's error format at one place, not in every handler.
- Async code stays async end to end: no blocking I/O (`requests`, `time.sleep`, sync DB drivers)
  inside `async def`.
- Logging through the repo's logger with structured fields; no `print` in application code.
- Imports at the top, absolute, grouped (stdlib, third-party, local). No wildcard imports.
- Prefer `pathlib`, f-strings, dataclasses or the repo's model library; match what neighbouring
  modules use.
