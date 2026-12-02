// The stack catalogue: every language mekhor knows something about. Pure data (no Node imports):
// the dashboard imports it in the browser.
//
// A stack here is never a requirement. An org can build in anything: a language that isn't listed
// becomes a custom stack (name, file patterns, optional commands) and gets the same generic plugin.
// What a listed stack adds is a head start: file patterns, tooling choices, starter conventions,
// leftover-debugging patterns and a formatter that runs only when the repo declares it.
//
//   pack        a hand-written module in templates/modules/stack-<id> (its own rules and hooks).
//               Stacks without one get the generic plugin (templates/stack-generic) built from this data.
//   files       globs the stack's rules apply to (and the engineering principles cover)
//   detect      files whose presence marks a repo as this stack (repo scan)
//   tooling     choices the admin makes in onboarding; the first is the default
//   conventions starter idioms, shown to Claude when it edits the stack's files
//   debug       regexes for leftovers that must not ship (checked before Claude finishes)
//   format      formatters, run after each edit only when the repo declares them (`when`) and the
//               tool is installed. `{file}` is the edited file.

export const STACKS = {
  python: {
    label: "Python", pack: true,
    files: ["**/*.py", "**/*.pyi"], detect: ["pyproject.toml", "requirements.txt", "setup.py"],
    tooling: { packageManager: ["uv", "poetry", "pip"], framework: ["fastapi", "django", "flask", "none"], orm: ["sqlalchemy", "django-orm", "sqlmodel", "none"], linter: ["ruff", "flake8", "none"], formatter: ["ruff", "black", "none"], typeChecker: ["mypy", "pyright", "none"], testRunner: ["pytest", "unittest"] },
  },
  dotnet: {
    label: ".NET", pack: true,
    files: ["**/*.cs", "**/*.csproj"], detect: ["*.sln", "*.slnx", "*.csproj", "Directory.Build.props"],
    tooling: { framework: ["aspnet-core", "worker", "none"], apiStyle: ["controllers", "minimal-apis"], orm: ["ef-core", "dapper", "none"], testRunner: ["xunit", "nunit", "mstest"], formatter: ["dotnet-format", "csharpier", "none"] },
  },
  typescript: {
    label: "TypeScript / JavaScript", pack: true,
    files: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.vue", "**/*.svelte"], detect: ["package.json"],
    tooling: { packageManager: ["npm", "pnpm", "yarn", "bun"], framework: ["react", "vue", "angular", "svelte", "node", "nest", "express", "next", "none"], linter: ["eslint", "biome", "none"], formatter: ["prettier", "biome", "none"], testRunner: ["vitest", "jest", "playwright", "none"] },
  },
  java: {
    label: "Java", files: ["**/*.java"], detect: ["pom.xml", "build.gradle", "build.gradle.kts"],
    tooling: { framework: ["spring-boot", "quarkus", "micronaut", "jakarta-ee", "none"], buildTool: ["maven", "gradle"], dataAccess: ["spring-data-jpa", "hibernate", "jooq", "mybatis", "jdbc", "none"], testRunner: ["junit5", "testng"] },
    conventions: [
      "Constructor injection only; no field injection (`@Autowired` on fields) and no service locators.",
      "Keep layers apart: controllers/resources map HTTP to calls, services hold the logic, repositories hold persistence. Entities never leave the service layer as API responses; map to DTOs (records).",
      "Prefer immutable types: `final` fields, records for value objects and DTOs, unmodifiable collections.",
      "Never return or accept `null` across a public API when `Optional` (for return values) or validation (for inputs) says it better. Don't use `Optional` for fields or parameters.",
      "Exceptions: specific, unchecked for programming errors, translated to the API error format in one place (`@ControllerAdvice` or equivalent). Never swallow; never catch `Exception` without rethrowing.",
      "Transactions at the service layer, as narrow as possible; no remote calls inside a transaction.",
      "Close resources with try-with-resources. Use the framework's logger (SLF4J) with placeholders, never string concatenation or `System.out`.",
    ],
    debug: ["System\\.out\\.print", "\\.printStackTrace\\(\\)"],
    format: [{ when: [{ file: ".google-java-format" }, { file: "pom.xml", contains: "google-java-format" }, { file: "build.gradle", contains: "google-java-format" }, { file: "build.gradle.kts", contains: "google-java-format" }], cmd: ["google-java-format", "--replace", "{file}"] }],
  },
  kotlin: {
    label: "Kotlin", files: ["**/*.kt", "**/*.kts"], detect: ["src/main/kotlin", "src/commonMain/kotlin"],
    tooling: { framework: ["spring-boot", "ktor", "android", "none"], buildTool: ["gradle", "maven"], dataAccess: ["exposed", "spring-data-jpa", "jooq", "none"], testRunner: ["junit5", "kotest"] },
    conventions: [
      "`val` over `var`; immutable data classes for values and DTOs; read-only collection types in signatures.",
      "Null safety is the design: no `!!` outside tests; model absence with nullable types and handle it at the boundary.",
      "Coroutines: structured concurrency only (no `GlobalScope`), suspend functions all the way down, no blocking calls on dispatchers that aren't `IO`.",
      "Use `sealed` types for closed sets of outcomes instead of exceptions for expected failures.",
      "Extension functions for readability, not to hide where behaviour lives.",
    ],
    debug: ["\\.printStackTrace\\(\\)"],
    format: [{ when: [{ file: ".editorconfig", contains: "ktlint" }, { file: "build.gradle.kts", contains: "ktlint" }], cmd: ["ktlint", "-F", "{file}"] }],
  },
  go: {
    label: "Go", files: ["**/*.go"], detect: ["go.mod"],
    tooling: { framework: ["net/http", "chi", "gin", "echo", "fiber", "grpc", "none"], dataAccess: ["database/sql", "sqlx", "sqlc", "gorm", "ent", "none"], linter: ["golangci-lint", "go vet"] },
    conventions: [
      "Handle every error where it occurs; wrap with context (`fmt.Errorf(\"loading invoice %s: %w\", id, err)`). Never discard an error with `_` unless a comment says why.",
      "Accept interfaces, return concrete types. Define small interfaces where they are used, not next to the implementation.",
      "Pass `context.Context` as the first parameter of anything that does I/O, and honour cancellation.",
      "No goroutine without a clear owner and a way to stop it; avoid package-level mutable state.",
      "Package names are short, lower-case, and say what the package provides (no `util`, `common`, `helpers`).",
      "Table-driven tests with `t.Run`; use the standard library before adding a dependency.",
    ],
    debug: ["runtime\\.Breakpoint\\(\\)"],
    format: [{ when: [{ file: "go.mod" }], cmd: ["gofmt", "-w", "{file}"] }],
  },
  rust: {
    label: "Rust", files: ["**/*.rs"], detect: ["Cargo.toml"],
    tooling: { framework: ["axum", "actix-web", "rocket", "tokio", "none"], dataAccess: ["sqlx", "diesel", "sea-orm", "none"] },
    conventions: [
      "No `unwrap()`/`expect()` in non-test code except where a panic is truly impossible, with a comment saying why. Propagate with `?` and typed errors (`thiserror` for libraries, `anyhow` at the application edge).",
      "Borrow by default; clone only when ownership is really needed, and never to silence the borrow checker without thinking.",
      "Make invalid states unrepresentable: enums and newtypes over flags and raw primitives.",
      "`unsafe` only with a `// SAFETY:` comment proving the invariants.",
      "Async: never block inside async code; use the runtime's async I/O and `spawn_blocking` for CPU-heavy work.",
    ],
    debug: ["\\bdbg!\\(", "\\btodo!\\(", "\\bunimplemented!\\("],
    format: [{ when: [{ file: "Cargo.toml" }], cmd: ["rustfmt", "--edition", "2021", "{file}"] }],
  },
  ruby: {
    label: "Ruby", files: ["**/*.rb", "**/*.rake"], detect: ["Gemfile"],
    tooling: { framework: ["rails", "sinatra", "hanami", "none"], testRunner: ["rspec", "minitest"] },
    conventions: [
      "Thin controllers and models; put business logic in plain objects (service or command objects) with one public method.",
      "No N+1 queries: `includes`/`preload` for associations you iterate.",
      "Strong parameters for every write; never pass `params` straight to a model.",
      "Callbacks only for persistence concerns, never for business side effects (emails, payments, external calls).",
      "Freeze constants; prefer keyword arguments for anything with more than two parameters.",
    ],
    debug: ["binding\\.pry", "\\bbyebug\\b", "^\\s*debugger\\b"],
    format: [{ when: [{ file: ".rubocop.yml" }, { file: "Gemfile", contains: "rubocop" }], cmd: ["rubocop", "-a", "--format", "quiet", "{file}"] }],
  },
  php: {
    label: "PHP", files: ["**/*.php"], detect: ["composer.json"],
    tooling: { framework: ["laravel", "symfony", "slim", "none"], testRunner: ["phpunit", "pest"] },
    conventions: [
      "`declare(strict_types=1);` and typed properties, parameters and return types everywhere.",
      "Dependency injection through constructors; no service location or facades in domain code.",
      "Validate input with the framework's validators at the edge; use the query builder or ORM with bound parameters, never string-built SQL.",
      "Keep controllers thin; business logic in services or actions that are testable without HTTP.",
    ],
    debug: ["\\bdd\\(", "\\bvar_dump\\(", "\\bdump\\(\\$"],
    format: [{ when: [{ file: "composer.json", contains: "laravel/pint" }], cmd: ["vendor/bin/pint", "{file}"] }, { when: [{ file: ".php-cs-fixer.php" }, { file: ".php-cs-fixer.dist.php" }], cmd: ["vendor/bin/php-cs-fixer", "fix", "--quiet", "{file}"] }],
  },
  swift: {
    label: "Swift", files: ["**/*.swift"], detect: ["Package.swift", "*.xcodeproj"],
    tooling: { framework: ["swiftui", "uikit", "vapor", "none"] },
    conventions: [
      "Value types (`struct`, `enum`) by default; classes only for identity or shared mutable state.",
      "No force unwraps (`!`) or `try!` outside tests; handle optionals with `guard let` early exits.",
      "Swift concurrency: `async`/`await` and actors over callbacks and manual locks; UI work on the main actor.",
      "Protocols describe capabilities the caller needs; keep them small.",
    ],
    debug: [],
    format: [{ when: [{ file: ".swift-format" }], cmd: ["swift-format", "-i", "{file}"] }, { when: [{ file: ".swiftformat" }], cmd: ["swiftformat", "{file}"] }],
  },
  cpp: {
    label: "C / C++", files: ["**/*.c", "**/*.cc", "**/*.cpp", "**/*.cxx", "**/*.h", "**/*.hh", "**/*.hpp"], detect: ["CMakeLists.txt", "meson.build", "conanfile.txt", "vcpkg.json"],
    tooling: { standard: ["c++20", "c++17", "c++23", "c17"], buildTool: ["cmake", "meson", "make", "bazel"], testRunner: ["googletest", "catch2", "doctest", "none"] },
    conventions: [
      "RAII for every resource; no naked `new`/`delete` or `malloc`/`free` in C++. Use smart pointers and standard containers.",
      "`const` by default; pass large objects by const reference, small ones by value.",
      "No undefined behaviour: initialise everything, check bounds, no signed overflow, no dangling references.",
      "Prefer the standard library and algorithms over hand-written loops and containers.",
    ],
    debug: [],
    format: [{ when: [{ file: ".clang-format" }], cmd: ["clang-format", "-i", "{file}"] }],
  },
  dart: {
    label: "Dart / Flutter", files: ["**/*.dart"], detect: ["pubspec.yaml"],
    tooling: { framework: ["flutter", "dart-frog", "none"], stateManagement: ["riverpod", "bloc", "provider", "none"] },
    conventions: [
      "Sound null safety: no `!` without a reason; model absence explicitly.",
      "Immutable widgets and state objects; `const` constructors wherever possible.",
      "Keep business logic out of widgets; widgets render state and forward events.",
    ],
    debug: ["\\bdebugger\\(\\)"],
    format: [{ when: [{ file: "pubspec.yaml" }], cmd: ["dart", "format", "{file}"] }],
  },
};

// Stack ids are plugin names (<prefix>-<id>), so they're lower-case slugs.
export const stackSlug = (s) => String(s || "").toLowerCase().replace(/\+/g, "p").replace(/#/g, "sharp").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);

// Turn an admin-typed language into a stack definition. Nothing is required but the name.
export function customStack(c) {
  const id = stackSlug(c.id || c.name);
  const files = [].concat(c.files || []).flatMap((f) => String(f).split(",")).map((f) => f.trim()).filter(Boolean);
  const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
  return {
    id, label: c.name || c.label || id, custom: true,
    files: files.length ? files : [`**/*.${id}`],
    detect: [], tooling: {}, conventions: [].concat(c.conventions || []), debug: [],
    format: c.format ? [{ when: [], cmd: words(c.format).includes("{file}") ? words(c.format) : [...words(c.format), "{file}"] }] : [],
    check: c.check ? words(c.check) : null,
    notes: c.notes || "",
  };
}

// The definition of any stack an org uses: the catalogue entry, its custom definition, or (for an id
// nobody described) a minimal one, so generation never fails on an unfamiliar language.
export function stackInfo(id, customStacks = []) {
  const c = customStacks.find((x) => stackSlug(x.id || x.name) === id);
  if (c) return customStack(c);
  if (STACKS[id]) return { id, ...STACKS[id] };
  return customStack({ name: id });
}

// Every file pattern any stack covers: the engineering principles apply to all of them.
export function sourceGlobs(stacks = [], customStacks = []) {
  const all = new Set(Object.values(STACKS).flatMap((s) => s.files));
  for (const id of stacks) for (const f of stackInfo(id, customStacks).files) all.add(f);
  for (const c of customStacks) for (const f of customStack(c).files) all.add(f);
  return [...all];
}
