---
paths:
  - "**/*.cs"
---

# C# style ({{orgName}})

{{orgName}}'s .NET tooling is in the stack plugin's `resources/stack.md`; the repo's
`.editorconfig` and `Directory.Build.props` win where they differ.

- File-scoped namespaces, nullable reference types on, and no `!` null-forgiving except with a
  comment saying why it can't be null.
- `async` all the way: return `Task`/`ValueTask`, pass `CancellationToken` through, never
  `.Result`, `.Wait()` or `async void` (event handlers excepted).
- Dependencies come through constructor injection with the lifetime the neighbours use. No service
  locator, no `new` of services.
- Options via `IOptions<T>` bound from configuration; no secrets in `appsettings.json`.
- Exceptions: throw specific types and map them to responses in one place (middleware or the
  endpoint filter the repo uses). No `catch (Exception)` that swallows.
- Logging with `ILogger<T>` and message templates (`"Invoice {InvoiceId} paid"`), never string
  interpolation in the template.
- Records for immutable data, `sealed` by default for classes nobody inherits from.
- Match the repo's architecture (layers/projects, endpoint style, mediator or not). New code goes
  where its neighbours of the same kind live.
