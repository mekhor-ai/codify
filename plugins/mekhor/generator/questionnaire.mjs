// mekhor onboarding: the questions an org answers, and the rules that turn the answers into an
// org profile (which plugins, skills, hooks, autonomy, links and workspace UI it gets).
//
// Pure module: no Node imports, so the dashboard (in the browser) and the generator and the
// onboarding skill (in Node) share exactly the same questions and decisions.
//
import { byId as COMMUNITY_BY_ID } from "./community.mjs";
import { STACKS, customStack, stackInfo } from "./stacks.mjs";

export { STACKS };

// Answers are a flat object keyed by question id, e.g. { "org.name": "...", "roles": [...] }.

export const CONNECTORS = {
  atlassian: { label: "Atlassian (Jira, Confluence)", type: "http", url: "https://mcp.atlassian.com/v2/mcp" },
  linear: { label: "Linear", type: "http", url: "https://mcp.linear.app/mcp" },
  github: { label: "GitHub", type: "http", url: "https://api.githubcopilot.com/mcp/" },
  sentry: { label: "Sentry", type: "http", url: "https://mcp.sentry.dev/mcp" },
  notion: { label: "Notion", type: "http", url: "https://mcp.notion.com/mcp" },
};

export const SECTIONS = [
  { id: "org", title: "Your organisation", intro: "Who the plugins are for and what they'll be called." },
  { id: "people", title: "People and process", intro: "Who will use the workflow, and how work flows from an idea to production today." },
  { id: "autonomy", title: "How much AI takes over", intro: "For each stage, how far Claude goes on its own. Every level keeps a human approval where it matters." },
  { id: "tracking", title: "Work tracking", intro: "Where tickets live." },
  { id: "code", title: "Code and pull requests", intro: "Where code lives and how changes get merged." },
  { id: "stack", title: "Tech stack and conventions", intro: "Languages, tooling, and how strictly conventions are enforced." },
  { id: "community", title: "Suggested community skills", optional: true, intro: "Optional. Open-source skills from respected developers that work well alongside Codify. Skip this step if you don't want any." },
  { id: "architecture", title: "Codebase and architecture", intro: "Your repos and how they talk to each other. This becomes the architecture map that planning and debugging use." },
  { id: "blueprint", title: "How we build", intro: "Your organisation's way of building software, the same for everyone. Start from these defaults and change what's different for you. Must rules apply everywhere; pattern rules apply to new code, while changes to existing code follow the code around them." },
  { id: "tools", title: "Tools, links and access", intro: "The systems people jump to, and the connectors Claude needs." },
  { id: "workspace", title: "Workspace app (Herdr)", intro: "An optional branded workspace: your colours, a top bar with your links, and a launcher that opens any repo with Claude Code." },
];

// What every new service must have (blueprint). Labels for onboarding; text for blueprint.md.
export const MUST_HAVE = {
  health: { label: "A health endpoint", text: "A liveness and a readiness endpoint (readiness checks its own dependencies)." },
  logging: { label: "Structured logging", text: "Structured (JSON) logs with a correlation id on every line of a request." },
  tracing: { label: "Tracing (OpenTelemetry)", text: "OpenTelemetry tracing, propagating context on every inbound and outbound call." },
  metrics: { label: "Metrics", text: "Request rate, errors and latency metrics, plus the service's own business counters." },
  config: { label: "Config from the environment", text: "All configuration from the environment through one settings object; secrets from the secret store, never in the repo." },
  dockerfile: { label: "A Dockerfile", text: "A Dockerfile that builds a small, non-root runtime image." },
  ci: { label: "A CI pipeline", text: "A CI pipeline that runs lint, type checks, build and tests on every pull request." },
  readme: { label: "A README with an owner", text: "A README saying what the service does, who owns it, how to run it locally and how to test it." },
  flags: { label: "Feature flags", text: "New behaviour behind a feature flag until it's released." },
};

// "buildTool" → "Build tool"; acronyms stay acronyms.
const toolLabel = (t) => ({ orm: "ORM", apiStyle: "API style" })[t] || (t.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const yes = (a, id) => a[id] === true || a[id] === "yes";
const has = (a, id, v) => [].concat(a[id] || []).includes(v);
const dev = (a) => has(a, "roles", "developers");
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);

export const QUESTIONS = [
  // ---------------------------------------------------------------- org
  { id: "org.name", section: "org", type: "text", label: "Organisation name", required: true },
  { id: "org.prefix", section: "org", type: "text", label: "Short name for the plugins", help: "Becomes the plugin names (<short name>-core, <short name>-docs) and the slash commands (/<short name>-core:implement-ticket). Lowercase, hyphens allowed.", default: (a) => slug(a["org.name"]) },
  { id: "org.owner", section: "org", type: "text", label: "Team that maintains the plugins", placeholder: "Platform team" },
  { id: "org.repoUrl", section: "org", type: "text", label: "Where the generated marketplace repo will live", help: "A git URL your people can clone. You can create it after generating." },
  { id: "org.help", section: "org", type: "text", label: "Where people ask for help", placeholder: "#dev-tools on Slack" },

  // ---------------------------------------------------------------- people & process
  { id: "roles", section: "people", type: "multi", label: "Who will use it?", required: true, options: [
    { value: "developers", label: "Developers", help: "Build features and fix bugs" },
    { value: "business", label: "Business stakeholders", help: "Managers, sales, support raising requests" },
    { value: "ba_po", label: "Business analysts / product owners", help: "Turn requests into requirements" },
    { value: "architects", label: "Architects / tech leads", help: "Design work that spans services" },
    { value: "qa", label: "QA engineers" },
    { value: "ops", label: "DevOps / SRE / support engineers", help: "Investigate production issues" },
  ], default: ["developers"] },
  { id: "artifacts", section: "people", type: "multi", label: "What does your process write down today, or should it?", options: [
    { value: "brd", label: "Business requirements (BRD)", help: "The why: problem, value, scope" },
    { value: "frd", label: "Functional requirements (FRD)", help: "The what: flows, rules, acceptance criteria" },
    { value: "tech_plan", label: "Technical plans", help: "Cross-service design and work packages" },
    { value: "tech_docs", label: "Technical documentation" },
    { value: "release_notes", label: "Release notes" },
  ], default: [] },
  { id: "repoShape", section: "people", type: "choice", label: "How is your code organised?", required: true, options: [
    { value: "single", label: "One main repo (monolith or monorepo)" },
    { value: "few", label: "A few repos (2–5)" },
    { value: "many", label: "Many services (6+)" },
  ], default: "few" },

  // ---------------------------------------------------------------- autonomy
  { id: "autonomy.requirements", section: "autonomy", type: "choice", label: "Requirements and docs", when: (a) => [].concat(a.artifacts || []).length > 0, options: [
    { value: "draft", label: "Claude interviews and drafts; people file them" },
    { value: "file", label: "Claude drafts and, after approval, files them in the tracker" },
  ], default: "draft" },
  { id: "autonomy.build", section: "autonomy", type: "choice", label: "Building features and fixes", when: (a) => has(a, "roles", "developers"), options: [
    { value: "explain", label: "Explain only", help: "Claude explains tickets and investigates bugs; developers write all code" },
    { value: "plan", label: "Plan", help: "Claude also writes the implementation plan; developers code it" },
    { value: "gated", label: "Build after approval", help: "Claude plans, waits for approval, then builds test-first and verifies" },
  ], default: "gated" },
  { id: "autonomy.review", section: "autonomy", type: "choice", label: "Before handing work over", when: (a) => has(a, "roles", "developers") && a["autonomy.build"] === "gated", options: [
    { value: "verify", label: "Just verify", help: "Claude runs the checks; developers run the review themselves" },
    { value: "report", label: "Review and report", help: "A separate reviewer checks the change once; Claude reports the findings without fixing them" },
    { value: "repair", label: "Review and repair", help: "A separate reviewer checks the change; Claude fixes must-fix findings and re-reviews, up to 3 rounds" },
  ], default: "repair" },
  { id: "autonomy.pr", section: "autonomy", type: "choice", label: "Pull requests", when: (a) => has(a, "roles", "developers"), options: [
    { value: "none", label: "Developers open PRs themselves" },
    { value: "draft", label: "Claude reviews, then opens a draft PR" },
    { value: "ready", label: "Claude reviews, then opens a ready PR and handles review comments" },
  ], default: "ready" },
  { id: "autonomy.trackerWrites", section: "autonomy", type: "choice", label: "Writing to the tracker (comments, status, new tickets)", options: [
    { value: "never", label: "Never: Claude only reads tickets" },
    { value: "ask", label: "Ask each time, showing exactly what it will write" },
    { value: "auto", label: "Automatically, for routine moves (e.g. to In Review when a PR opens)" },
  ], default: "ask" },

  // ---------------------------------------------------------------- tracking
  { id: "tracker.type", section: "tracking", type: "choice", label: "Issue tracker", required: true, options: [
    { value: "jira", label: "Jira" }, { value: "github", label: "GitHub Issues" }, { value: "linear", label: "Linear" }, { value: "none", label: "None / other" },
  ], default: "jira" },
  { id: "tracker.site", section: "tracking", type: "text", label: "Jira site", when: (a) => a["tracker.type"] === "jira" },
  { id: "tracker.repo", section: "tracking", type: "text", label: "Repo for issues (owner/name), if not each repo's own", when: (a) => a["tracker.type"] === "github" },
  { id: "tracker.projects", section: "tracking", type: "list", label: "Projects / boards", help: "With more than one, skills ask which board a ticket belongs to.", when: (a) => ["jira", "linear"].includes(a["tracker.type"]), fields: [
    { id: "key", label: "Key", placeholder: "PAY" }, { id: "name", label: "Name", placeholder: "Payments" }, { id: "scope", label: "What goes there", placeholder: "Billing and invoicing" },
  ], default: [] },

  // ---------------------------------------------------------------- code
  { id: "scm.host", section: "code", type: "choice", label: "Code host", required: true, options: [
    { value: "github", label: "GitHub" }, { value: "gitlab", label: "GitLab" }, { value: "azure-devops", label: "Azure DevOps" }, { value: "other", label: "Other" },
  ], default: "github" },
  { id: "scm.org", section: "code", type: "text", label: "Org / group / project on the code host" },
  { id: "scm.defaultBranch", section: "code", type: "text", label: "Usual default branch", default: "main" },
  { id: "scm.branchPattern", section: "code", type: "text", label: "Branch naming", help: "{id} = ticket id, {slug} = short title", default: "feature/{id}-{slug}" },
  { id: "scm.mergePolicy", section: "code", type: "choice", label: "How PRs are merged", options: [
    { value: "squash", label: "Squash" }, { value: "merge", label: "Merge commit" }, { value: "rebase", label: "Rebase" },
  ], default: "squash" },
  { id: "scm.prTemplate", section: "code", type: "textarea", label: "PR description template (optional)", placeholder: "## Why\n## What changed\n## How it was tested" },

  // ---------------------------------------------------------------- stack
  { id: "stacks", section: "stack", type: "multi", label: "Languages you build in", help: "Pick any that apply. Missing one? Add it below: every language works.", options: Object.entries(STACKS).map(([value, s]) => ({ value, label: s.label })), default: [] },
  { id: "stacks.custom", section: "stack", type: "list", label: "Another language (optional)", help: "Any language not listed above. Only the name is needed; Claude follows that language's idioms and your existing code. Add commands if you want formatting after each edit and a check before Claude finishes.", fields: [
    { id: "name", label: "Language", placeholder: "Elixir" },
    { id: "files", label: "Files (globs, comma-separated)", placeholder: "**/*.ex, **/*.exs" },
    { id: "format", label: "Format command ({file} = the edited file, optional)", placeholder: "mix format {file}" },
    { id: "check", label: "Check before finishing (optional)", placeholder: "mix credo --strict" },
    { id: "notes", label: "Conventions (optional)", placeholder: "Phoenix contexts own their data; no Repo calls from controllers", multiline: true },
  ], default: [] },
  ...Object.entries(STACKS).flatMap(([stack, s]) => Object.entries(s.tooling).map(([tool, values]) => ({
    id: `stackOptions.${stack}.${tool}`, section: "stack", type: "choice", label: `${s.label}: ${toolLabel(tool)}`, compact: true,
    when: (a) => has(a, "stacks", stack), options: values.map((v) => ({ value: v, label: v })), default: values[0],
  }))),
  { id: "enforcement", section: "stack", type: "choice", label: "How strictly should conventions be enforced?", options: [
    { value: "strict", label: "Strict", help: "Rules inject on every edit, and checks block Claude from finishing with lint errors or leftovers" },
    { value: "advise", label: "Advise", help: "Rules inject on every edit; nothing blocks" },
  ], default: "strict" },
  { id: "conventions.rules", section: "stack", type: "list", label: "Your own rules (optional)", help: "Each is shown to Claude whenever it edits a matching file.", fields: [
    { id: "name", label: "Name (kebab-case)", placeholder: "api-errors" },
    { id: "paths", label: "Files (globs, comma-separated)", placeholder: "**/api/**/*.py" },
    { id: "body", label: "The rule", placeholder: "Errors are returned as RFC 9457 problem details…", multiline: true },
  ], default: [] },

  // ---------------------------------------------------------------- community (optional)
  { id: "communitySkills", section: "community", type: "community", label: "Suggested skills", default: [] },

  // ---------------------------------------------------------------- architecture
  { id: "workspace.root", section: "architecture", type: "text", label: "Folder where your repos are cloned (for scanning)", help: "The dashboard can scan it to list repos and detect stacks.", placeholder: "C:\\code or ~/code" },
  { id: "workspace.repos", section: "architecture", type: "repos", label: "Repos", help: "Name, what it does and who owns it. Scan the folder above to fill this in.", default: [] },
  { id: "knowledge.routing", section: "architecture", type: "list", label: "Where work usually lands (optional)", help: "Hints the code can't show: a tracker component, label, product area, error text or business term, and the repo it usually means. Skills use them to route tickets and bugs; people add more later as they learn.", fields: [
    { id: "signal", label: "When a ticket mentions", placeholder: "Component: Checkout" },
    { id: "repo", label: "It's usually", placeholder: "orders-api", suggest: "workspace.repos" },
    { id: "note", label: "Note (optional)", placeholder: "Except refunds, which are billing-api" },
  ], default: [] },
  { id: "workspace.publish", section: "architecture", type: "bool", label: "Share a snapshot of the map with everyone", help: "When you generate, mekhor builds the map from the folder above and saves a snapshot into your marketplace repo, so people see the whole system without cloning every repo. It lists services, endpoints, events, tables and file paths: keep the marketplace repo as private as your code.", when: (a) => a.repoShape !== "single" || has(a, "roles", "architects"), default: true },
  { id: "comm", section: "architecture", type: "multi", label: "How do your services talk to each other?", when: (a) => a.repoShape !== "single", options: [
    { value: "http", label: "HTTP / REST APIs" },
    { value: "grpc", label: "gRPC" },
    { value: "kafka", label: "Kafka" },
    { value: "masstransit", label: "MassTransit (.NET)" },
    { value: "other-bus", label: "Another message bus (add a custom pattern)" },
    { value: "db", label: "Shared databases" },
  ], default: ["http"] },
  { id: "architecture.overview", section: "architecture", type: "textarea", label: "Architecture overview (optional)", help: "Paste a description or link to your architecture docs. It's given to Claude as context.", placeholder: "The web app calls the API gateway, which routes to…" },
  { id: "workspace.patterns", section: "architecture", type: "patterns", label: "Custom patterns (advanced)", help: "Regexes that find your in-house conventions, e.g. your bus's publish call.", default: [] },
  { id: "workspace.edges", section: "architecture", type: "list", label: "Links code can't show (optional)", fields: [
    { id: "from", label: "From repo" }, { id: "to", label: "To repo" }, { id: "kind", label: "Kind", placeholder: "db / http / file" }, { id: "name", label: "What", placeholder: "reads invoices table" },
  ], default: [] },

  // ---------------------------------------------------------------- blueprint (how we build)
  // Every question has a preset default, so an admin edits a sensible starting point rather than
  // facing a blank page. Shown when developers use the workflow.
  { id: "blueprint.architecture", section: "blueprint", type: "choice", label: "Architecture inside a service", when: dev, options: [
    { value: "layered", label: "Simple layers", help: "API → services → data access. Easy to follow; fits most services" },
    { value: "clean", label: "Clean / hexagonal", help: "Domain at the centre with no framework code; adapters for HTTP, database and messaging" },
    { value: "vertical-slices", label: "Vertical slices", help: "One folder per feature holding its endpoint, logic and data access" },
    { value: "repo", label: "Each repo decides", help: "No org-wide style; new code follows the repo it lands in" },
  ], default: "layered" },
  { id: "blueprint.apiErrors", section: "blueprint", type: "choice", label: "API error format", when: dev, options: [
    { value: "rfc9457", label: "Problem details (RFC 9457)", help: "type, title, status, detail; the standard JSON error shape" },
    { value: "envelope", label: "Our own error envelope", help: "Describe it in a rule below" },
    { value: "framework", label: "The framework's default" },
  ], default: "rfc9457" },
  { id: "blueprint.apiVersioning", section: "blueprint", type: "choice", label: "API versioning", when: dev, options: [
    { value: "url", label: "In the URL (/v1/…)" }, { value: "header", label: "In a header" }, { value: "none", label: "No versioning; only backwards-compatible changes" },
  ], default: "url" },
  { id: "blueprint.apiNaming", section: "blueprint", type: "choice", label: "Resource naming", when: dev, options: [
    { value: "plural-kebab", label: "Plural nouns, kebab-case (/purchase-orders)" }, { value: "plural-camel", label: "Plural nouns, camelCase (/purchaseOrders)" }, { value: "framework", label: "Whatever the framework does" },
  ], default: "plural-kebab" },
  { id: "blueprint.dataOwnership", section: "blueprint", type: "choice", label: "Who owns data", when: dev, options: [
    { value: "own-store", label: "Each service owns its data", help: "Other services ask through its API or events, never its tables" },
    { value: "shared", label: "Services may share a database", help: "Common in older systems; schema changes need every owner's agreement" },
  ], default: "own-store" },
  { id: "blueprint.testing", section: "blueprint", type: "choice", label: "Testing approach", when: dev, options: [
    { value: "pyramid", label: "Mostly unit tests, some integration tests", help: "Fast unit tests for logic; integration tests for each adapter and endpoint" },
    { value: "integration", label: "Integration tests first", help: "Real database and HTTP in tests; unit tests for tricky logic" },
    { value: "repo", label: "Each repo decides" },
  ], default: "pyramid" },
  { id: "blueprint.mustHave", section: "blueprint", type: "multi", label: "Every new service has", when: dev, options: Object.entries(MUST_HAVE).map(([value, m]) => ({ value, label: m.label })), default: ["health", "logging", "tracing", "config", "dockerfile", "ci", "readme"] },
  { id: "blueprint.references", section: "blueprint", type: "list", label: "Reference repos (optional, recommended)", when: dev, help: "A repo that shows how you want things built. New code copies its structure, so services come out consistent. It needs to be cloned on the developer's machine.", fields: [
    { id: "repo", label: "Repo", placeholder: "payments-api", suggest: "workspace.repos" },
    { id: "for", label: "Reference for", options: [{ value: "service", label: "New services" }, { value: "frontend", label: "New frontends" }, { value: "worker", label: "New workers / jobs" }, { value: "library", label: "New libraries" }] },
    { id: "note", label: "What to copy (optional)", placeholder: "Project layout, health checks, logging, CI pipeline" },
  ], default: [] },
  { id: "blueprint.rules", section: "blueprint", type: "list", label: "Your own rules (optional)", when: dev, help: "Anything else everyone should do the same way. Must: applies to all code. Pattern: applies to new code.", fields: [
    { id: "title", label: "Rule", placeholder: "Money is integer cents" },
    { id: "level", label: "Applies to", options: [{ value: "pattern", label: "New code (pattern)" }, { value: "must", label: "All code (must)" }] },
    { id: "paths", label: "Files (optional globs)", placeholder: "**/billing/**" },
    { id: "body", label: "Details", placeholder: "Never use float or double for money. Store and compute in integer cents; format only at the edge.", multiline: true },
  ], default: [] },

  // ---------------------------------------------------------------- tools
  { id: "links", section: "tools", type: "list", label: "Links people use daily", help: "Board, dashboards, CI, docs. They appear in the org context and in the Herdr top bar.", fields: [
    { id: "label", label: "Label", placeholder: "Grafana" }, { id: "url", label: "URL" },
  ], default: [] },
  { id: "environments", section: "tools", type: "list", label: "Environments", fields: [
    { id: "name", label: "Name", placeholder: "staging" }, { id: "url", label: "URL" }, { id: "notes", label: "Notes", placeholder: "safe to test against" },
  ], default: [] },
  { id: "connectors", section: "tools", type: "multi", label: "Connectors to ship with the plugins", help: "Each person signs in on first use. Skip any your people already have connected in Claude.", options: Object.entries(CONNECTORS).map(([value, c]) => ({ value, label: c.label })), default: (a) => (a["tracker.type"] === "jira" ? ["atlassian"] : a["tracker.type"] === "linear" ? ["linear"] : []) },
  { id: "docs.dir", section: "tools", type: "text", label: "Folder for generated docs", default: "docs", when: (a) => [].concat(a.artifacts || []).length > 0 },

  // ---------------------------------------------------------------- workspace app
  { id: "herdr.enabled", section: "workspace", type: "bool", label: "Generate a branded Herdr workspace?", default: false },
  { id: "herdr.accent", section: "workspace", type: "color", label: "Brand colour", default: "#3355ff", when: (a) => yes(a, "herdr.enabled") },
  { id: "herdr.background", section: "workspace", type: "color", label: "Background colour", default: "#0b1020", when: (a) => yes(a, "herdr.enabled") },
  { id: "herdr.roots", section: "workspace", type: "text", label: "Code folders for the launcher (comma-separated)", placeholder: "~/code, D:/src", when: (a) => yes(a, "herdr.enabled") },
];

// Fill defaults for unanswered questions; hidden questions keep no value.
export function withDefaults(answers) {
  const a = { ...answers };
  for (const q of QUESTIONS) {
    if (q.when && !q.when(a)) { delete a[q.id]; continue; }
    if (a[q.id] === undefined && q.default !== undefined) a[q.id] = typeof q.default === "function" ? q.default(a) : structuredClone(q.default);
  }
  return a;
}

export function missing(answers) {
  const a = withDefaults(answers);
  return QUESTIONS.filter((q) => q.required && (!q.when || q.when(a)) && (a[q.id] === undefined || a[q.id] === "" || (Array.isArray(a[q.id]) && !a[q.id].length)));
}

// ------------------------------------------------------------------ decisions
const REVIEW_WHY = {
  repair: ", then a separate reviewer checks it and Claude fixes must-fix findings (up to 3 rounds)",
  report: ", then a separate reviewer checks it and Claude reports the findings",
};

// Each rule says whether a module is included and why, in words the org will recognise.
const RULES = [
  { module: "guard-commands", why: () => "Always on: blocks commands that destroy uncommitted work or data." },
  { module: "guard-files", why: () => "Always on: protects .env files, keys and lockfiles." },
  { module: "session-context", why: () => "Always on: Claude starts each session knowing the branch and repo setup." },
  { module: "skill-feedback", why: (a) => `Always on: people report a misbehaving skill to ${a["org.owner"] || "the maintainers"}.` },
  { module: "rule-coding-discipline", why: (a) => has(a, "roles", "developers") && "Developers use it: small, test-proven changes." },
  { module: "rule-engineering-principles", why: (a) => has(a, "roles", "developers") && "Always on for code, in every language: clean code, SOLID, simple design, safe error handling, security and testing. New code follows them; existing code keeps its own patterns." },
  { module: "skill-explain-ticket", why: (a) => (has(a, "roles", "developers") || has(a, "roles", "qa") || has(a, "roles", "ba_po")) && "Developers, QA or BAs pick up tickets and need them explained." },
  { module: "skill-investigate-bug", why: (a) => (has(a, "roles", "developers") || has(a, "roles", "ops")) && "Developers or support engineers investigate bugs." },
  { module: "skill-implement-ticket", why: (a) => has(a, "roles", "developers") && ["plan", "gated"].includes(a["autonomy.build"]) && (a["autonomy.build"] === "plan" ? "You chose Plan: Claude plans tickets, developers code them (runs in plan-only mode)." : `You chose Build after approval: plan, one approval gate, then a test-first build${REVIEW_WHY[a["autonomy.review"]] || ""}.`) },
  { module: "skill-pr-open", why: (a) => has(a, "roles", "developers") && a["autonomy.pr"] !== "none" && `You chose ${a["autonomy.pr"] === "draft" ? "draft" : "ready"} PRs opened by Claude after a review.` },
  { module: "skill-pr-address", why: (a) => has(a, "roles", "developers") && a["autonomy.pr"] === "ready" && "You chose ready PRs: Claude also works through review comments." },
  { module: "agent-code-reviewer", why: (a) => has(a, "roles", "developers") && "Every change gets a review before a PR, with a ledger so re-reviews are quick." },
  { module: "agent-debugger", why: (a) => (has(a, "roles", "developers") || has(a, "roles", "ops")) && "Root-cause analysis for bug investigations." },
  { module: "skill-create-brd", why: (a) => (has(a, "artifacts", "brd") || (has(a, "roles", "business") && has(a, "roles", "ba_po"))) && "Business requests are captured as BRDs." },
  { module: "skill-create-frd", why: (a) => (has(a, "artifacts", "frd") || has(a, "roles", "ba_po")) && "BAs/POs turn needs into FRDs with testable acceptance criteria." },
  { module: "skill-create-tech-plan", why: (a) => (has(a, "artifacts", "tech_plan") || has(a, "roles", "architects")) && a.repoShape !== "single" && "Architects plan work across services and hand each team a work package." },
  { module: "skill-write-tech-doc", why: (a) => has(a, "artifacts", "tech_docs") && "You keep technical documentation." },
  { module: "skill-release-note", why: (a) => has(a, "artifacts", "release_notes") && "You publish release notes." },
  { module: "architecture-map", why: (a) => (a.repoShape !== "single" || has(a, "roles", "architects")) && `Your code spans ${a.repoShape === "many" ? "many services" : "several repos"}: planning and debugging need a map of who calls whom.` },
  { module: "skill-map-workspace", why: (a) => (a.repoShape !== "single" || has(a, "roles", "architects")) && "Developers build and refresh the architecture map locally." },
  { module: "knowledge", why: (a) => (dev(a) || has(a, "roles", "qa") || has(a, "roles", "ops") || has(a, "roles", "ba_po")) && `What code can't show, shared by everyone: ${[].concat(a["workspace.repos"] || []).length} repos with owners${[].concat(a["knowledge.routing"] || []).filter((r) => r?.signal).length ? ` and ${[].concat(a["knowledge.routing"]).filter((r) => r?.signal).length} routing hints` : ""} to start, then whatever people learn in real work, added through reviewed pull requests.` },
  { module: "skill-learn", why: (a) => (dev(a) || has(a, "roles", "qa") || has(a, "roles", "ops")) && "People share what they learn (a routing rule, a gotcha, who owns what) as a pull request your maintainers review." },
  { module: "skill-new-service", why: (a) => dev(a) && ["plan", "gated"].includes(a["autonomy.build"]) && `New services start from your blueprint${[].concat(a["blueprint.references"] || []).some((r) => r?.repo) ? " and copy your reference repo's structure" : ""}, with one approval gate${a["autonomy.build"] === "plan" ? " (plan only: developers build it)" : ""}.` },
];

const COMM_PACKS = { http: ["http-routes", "url-env"], grpc: ["grpc"], kafka: ["kafka"], masstransit: ["masstransit"], db: ["sql-tables"] };

// The blueprint as numbered rules. Each has an id the reviewer cites (BP-API-1) and a level:
// "must" applies to all code, "pattern" to new code (existing code follows its surroundings).
const BLUEPRINT_TEXT = {
  architecture: {
    layered: "Inside a service: API layer (HTTP/messages in, mapping out) → service layer (the logic) → data access layer. Each layer only calls the one below; no business logic in handlers or repositories.",
    clean: "Inside a service: clean/hexagonal architecture. The domain (entities, rules, use cases) has no framework, database or HTTP code; it defines ports (interfaces). Adapters for HTTP, the database and messaging implement them, and dependencies point inward.",
    "vertical-slices": "Inside a service: vertical slices. One folder per feature (e.g. `features/create-order/`) holding its endpoint, request/response types, logic and data access. Slices don't call each other directly; shared code goes in a small `shared/` area only after a second real use.",
  },
  apiErrors: {
    rfc9457: "API errors use Problem Details (RFC 9457): `application/problem+json` with `type`, `title`, `status`, `detail` and `instance`, mapped in one place. Never return a bare string or an HTML error page from an API.",
    envelope: "API errors use our own error envelope (see the org rules below); mapped in one place, never ad hoc per handler.",
  },
  apiVersioning: {
    url: "APIs are versioned in the URL (`/v1/...`). A breaking change ships as a new version; the old one keeps working until every consumer has moved.",
    header: "APIs are versioned with a version header. A breaking change ships as a new version; the old one keeps working until every consumer has moved.",
    none: "APIs aren't versioned: every change must be backwards compatible (add fields, never remove or rename them).",
  },
  apiNaming: {
    "plural-kebab": "REST resources are plural nouns in kebab-case (`/purchase-orders/{id}`); actions are HTTP methods, not verbs in the path.",
    "plural-camel": "REST resources are plural nouns in camelCase (`/purchaseOrders/{id}`); actions are HTTP methods, not verbs in the path.",
  },
  dataOwnership: {
    "own-store": "Each service owns its data. No service reads or writes another service's tables; it asks through that service's API or reacts to its events.",
    shared: "Services may share a database, but each table has one owning service. A schema change needs the agreement of every service that uses the table.",
  },
  testing: {
    pyramid: "Tests: mostly fast unit tests for logic, plus integration tests for each adapter (database, HTTP clients, messaging) and each endpoint. No real network calls in unit tests.",
    integration: "Tests: integration tests first (real database and HTTP, e.g. via containers), unit tests for tricky logic. Each test sets up and cleans up its own data.",
  },
};

function blueprintOf(a) {
  const rules = [];
  const add = (id, level, title, body, paths) => rules.push({ id, level, title, body, ...(paths?.length ? { paths } : {}) });
  const pick = (key, q) => BLUEPRINT_TEXT[key][a[q]];
  if (pick("architecture", "blueprint.architecture")) add("BP-ARCH-1", "pattern", "Architecture inside a service", pick("architecture", "blueprint.architecture"));
  if (pick("dataOwnership", "blueprint.dataOwnership")) add("BP-DATA-1", "must", "Data ownership", pick("dataOwnership", "blueprint.dataOwnership"));
  if (pick("apiErrors", "blueprint.apiErrors")) add("BP-API-1", "pattern", "API errors", pick("apiErrors", "blueprint.apiErrors"));
  if (pick("apiVersioning", "blueprint.apiVersioning")) add("BP-API-2", "must", "API versioning", pick("apiVersioning", "blueprint.apiVersioning"));
  if (pick("apiNaming", "blueprint.apiNaming")) add("BP-API-3", "pattern", "Resource naming", pick("apiNaming", "blueprint.apiNaming"));
  if (pick("testing", "blueprint.testing")) add("BP-TEST-1", "pattern", "Testing approach", pick("testing", "blueprint.testing"));
  [].concat(a["blueprint.mustHave"] || []).filter((m) => MUST_HAVE[m]).forEach((m, i) => add(`BP-SVC-${i + 1}`, "pattern", `Every new service: ${MUST_HAVE[m].label.toLowerCase()}`, MUST_HAVE[m].text));
  [].concat(a["blueprint.rules"] || []).filter((r) => String(r?.title || "").trim()).forEach((r, i) => add(`BP-ORG-${i + 1}`, r.level === "must" ? "must" : "pattern", String(r.title).trim(), String(r.body || r.title).trim(),
    String(r.paths || "").split(",").map((s) => s.trim()).filter(Boolean)));
  const references = [].concat(a["blueprint.references"] || []).filter((r) => String(r?.repo || "").trim())
    .map((r) => ({ repo: String(r.repo).trim(), for: r.for || "service", ...(r.note ? { note: r.note } : {}) }));
  return { architecture: a["blueprint.architecture"] || "layered", mustHave: [].concat(a["blueprint.mustHave"] || []), rules, references };
}

export function decide(rawAnswers) {
  const a = withDefaults(rawAnswers);
  const rationale = [];
  const modules = [];
  for (const r of RULES) {
    const why = r.why(a);
    if (why) { modules.push(r.module); rationale.push({ module: r.module, why }); }
  }
  // Any language: listed ones from the catalogue, the rest as custom stacks. Nothing is rejected.
  const customStacks = [].concat(a["stacks.custom"] || []).filter((c) => String(c?.name || "").trim())
    .map((c) => ({ name: String(c.name).trim(), ...(c.files ? { files: c.files } : {}), ...(c.format ? { format: c.format } : {}), ...(c.check ? { check: c.check } : {}), ...(c.notes ? { notes: c.notes } : {}) }));
  const stacks = [...new Set([...[].concat(a.stacks || []), ...customStacks.map((c) => customStack(c).id)])];
  for (const s of stacks) {
    const info = stackInfo(s, customStacks);
    const how = info.pack ? "its rules inject on edit" : info.custom ? "Claude follows its idioms, your notes and your existing code, with the engineering principles" : "starter conventions for it inject on edit";
    rationale.push({ module: `stack-${s}`, why: `You build in ${info.label}: ${how}${a.enforcement === "strict" ? ", and checks run before Claude finishes" : ""}.` });
  }

  const stackOptions = {};
  for (const [k, v] of Object.entries(a)) {
    const m = k.match(/^stackOptions\.(\w+)\.(\w+)$/);
    if (m) (stackOptions[m[1]] ||= {})[m[2]] = v;
  }
  const packs = [...new Set([].concat(a.comm || ["http"]).flatMap((c) => COMM_PACKS[c] || []))];
  if (!packs.includes("sql-tables")) packs.push("sql-tables");

  const profile = {
    org: { name: a["org.name"], prefix: a["org.prefix"], owner: a["org.owner"] || undefined, repoUrl: a["org.repoUrl"] || undefined, help: a["org.help"] || undefined, version: "0.1.0" },
    roles: [].concat(a.roles || []),
    tracker: {
      type: a["tracker.type"],
      ...(a["tracker.site"] ? { site: a["tracker.site"] } : {}),
      ...(a["tracker.repo"] ? { repo: a["tracker.repo"] } : {}),
      ...(a["tracker.projects"]?.length ? { projects: a["tracker.projects"] } : {}),
    },
    scm: { host: a["scm.host"], org: a["scm.org"] || undefined, defaultBranch: a["scm.defaultBranch"], branchPattern: a["scm.branchPattern"], mergePolicy: a["scm.mergePolicy"], prTemplate: a["scm.prTemplate"] || undefined },
    autonomy: {
      requirements: a["autonomy.requirements"] || "draft",
      build: a["autonomy.build"] || "explain",
      review: a["autonomy.build"] === "gated" ? a["autonomy.review"] || "repair" : undefined,
      pr: a["autonomy.pr"] || "none",
      trackerWrites: a["autonomy.trackerWrites"] || "ask",
    },
    enforcement: a.enforcement || "strict",
    stacks,
    ...(customStacks.length ? { customStacks } : {}),
    stackOptions,
    modules,
    conventions: { rules: (a["conventions.rules"] || []).map((r) => ({ ...r, paths: Array.isArray(r.paths) ? r.paths : String(r.paths || "").split(",").map((s) => s.trim()).filter(Boolean) })) },
    architecture: { overview: a["architecture.overview"] || undefined },
    workspace: {
      root: a["workspace.root"] || undefined,
      publish: yes(a, "workspace.publish"),
      repos: a["workspace.repos"] || [],
      packs,
      patterns: a["workspace.patterns"] || [],
      edges: a["workspace.edges"] || [],
    },
    ...(dev(a) ? { blueprint: blueprintOf(a) } : {}),
    knowledge: { routing: [].concat(a["knowledge.routing"] || []).filter((r) => String(r?.signal || "").trim() && String(r?.repo || "").trim())
      .map((r) => ({ signal: String(r.signal).trim(), repo: String(r.repo).trim(), ...(r.note ? { note: String(r.note).trim() } : {}) })) },
    links: a.links || [],
    environments: a.environments || [],
    connectors: [].concat(a.connectors || []),
    community: [].concat(a.communitySkills || []).filter((id) => COMMUNITY_BY_ID[id]),
    docs: { dir: a["docs.dir"] || "docs", publish: a["autonomy.requirements"] === "file" ? "tracker" : "file" },
    herdr: yes(a, "herdr.enabled") ? { enabled: true, accent: a["herdr.accent"], background: a["herdr.background"], roots: String(a["herdr.roots"] || "").split(",").map((s) => s.trim()).filter(Boolean) } : { enabled: false },
  };
  for (const id of profile.community) {
    const c = COMMUNITY_BY_ID[id];
    if (c) rationale.push({ module: `community-${id}`, why: `You chose this suggested skill by ${c.author}. It's included in your plugins (an unmodified, reviewed copy) and the workflow uses it at the right steps.` });
  }
  if (profile.blueprint) rationale.push({ module: "blueprint", why: `Your way of building, written down once for everyone: ${profile.blueprint.rules.filter((r) => r.level === "must").length} must rules and ${profile.blueprint.rules.filter((r) => r.level === "pattern").length} pattern rules${profile.blueprint.references.length ? `, plus ${profile.blueprint.references.length} reference repo${profile.blueprint.references.length > 1 ? "s" : ""}` : ""}. Planning follows it and the reviewer checks against it.` });
  if (profile.herdr.enabled) rationale.push({ module: "herdr", why: "You asked for a branded Herdr workspace with your links and a repo launcher." });
  for (const c of profile.connectors) rationale.push({ module: `connector-${c}`, why: `Ships the ${CONNECTORS[c]?.label || c} connector so skills can reach it.` });
  return { profile: JSON.parse(JSON.stringify(profile)), rationale, answers: a };
}
