---
paths:
{{sourceGlobs}}
---

# Engineering principles ({{orgName}})

Good practice that holds in every language. The stack plugin adds the idioms of the language you're
in; `resources/org.md` adds {{orgName}}'s own decisions.

## Where these apply: new code vs existing code

- **New code** (a new service, module, class or file with nothing around it to follow): follow these
  principles, {{orgName}}'s decisions in `org.md`, and the stack's conventions.
- **Changes inside existing code**: the surrounding code's patterns win for structure and style.
  Match how its neighbours are built, even where these principles would shape it differently. Don't
  refactor existing code toward these principles unless the task asks for it; mention the gap instead.
- **Always, everywhere**: the "Never" list at the end. Those aren't style; they're safety.

When sources disagree: the ticket or contract, then {{orgName}}'s must-rules, then the surrounding
code, then {{orgName}}'s patterns, then the stack's conventions, then these principles, then your own
judgement.

## Clean code

- Names say what something is or does in the domain's words (`overdueInvoices`, not `list2`). A name
  that needs a comment is the wrong name.
- A function does one thing at one level of abstraction. If you describe it with "and", split it.
- Keep functions short enough to read without scrolling; prefer early returns over deep nesting.
- Few parameters; group related ones into a type. No boolean flags that switch behaviour: write two
  functions.
- No magic numbers or strings; name them once.
- Code reads top-down: the public entry first, the details it calls below.

## Design (SOLID, used with judgement)

- **Single responsibility**: a module has one reason to change. Keep I/O (HTTP, database, files,
  queues) at the edges and the decisions in plain, testable code.
- **Open/closed**: add behaviour by adding code (a new handler, a new strategy), not by growing a
  `switch` that every feature edits, once there are real variants. Not before.
- **Liskov**: a subtype must honour its parent's contract. If it needs to throw "not supported",
  the abstraction is wrong.
- **Interface segregation**: depend on the small interface you use, not on a large one.
- **Dependency inversion**: business logic depends on abstractions it owns; frameworks, databases
  and clients plug in from outside, injected rather than created inside.
- Composition over inheritance. Inheritance only for a true "is-a" with shared behaviour.

## Simple design

- **YAGNI**: build what the task needs now. No speculative options, layers or generic frameworks.
- **KISS**: the simplest thing that is correct and readable wins over the clever one.
- **DRY, with care**: remove duplication of *knowledge* (a rule, a formula). Similar-looking code
  that changes for different reasons stays separate. Extract at the third repetition, not the second.
- Prefer immutable data and pure functions; keep side effects few, visible and at the edges.

## Errors

- Fail fast and loudly on programming errors; handle expected failures (not found, invalid input,
  a timeout) explicitly and return them in the API's standard error shape.
- Never swallow an error. Catch only what you can handle, add context, and let the rest propagate.
- Validate every input at the boundary (requests, messages, files, environment); trust it inside.

## Data, APIs and contracts

- A public contract (an API, event, schema, table) changes in a backwards-compatible way, or with a
  versioned migration path that every consumer can follow.
- Every remote call has a timeout, and retries only when the operation is idempotent.
- Database changes are migrations, reviewed like code; never rewrite one that may have run.

## Concurrency and performance

- Shared mutable state needs one clear owner; prefer message passing or immutable data.
- No N+1 queries or calls in loops; batch them. Measure before optimising anything else.
- Never block inside async code.

## Tests

- Every behaviour change has a test that fails without it. Test behaviour through public interfaces,
  not private details.
- Tests are fast, deterministic and independent: no sleeps, no shared state, no real network unless
  it's an explicit integration test.
- A bug fix starts with a test that reproduces the bug.

## Observability

- Log decisions and outcomes someone would need during an incident, with structured fields and a
  correlation id. Not control flow; not inside per-item loops.
- Errors are logged once, where they're handled, with context.

## Never (in any code, new or existing)

- Secrets, tokens or keys in code, config committed to git, or logs.
- Personal data in logs or error messages.
- SQL, shell commands or templates built by string concatenation with input.
- Disabling security checks (TLS verification, authorisation, CSRF) to make something work.
- Skipping, weakening or deleting a test to make a build pass.
