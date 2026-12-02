#!/usr/bin/env node
// mekhor architecture map: a configurable, evidence-backed map of an org's repos.
//
// The org describes its workspace in mekhor.workspace.json (repos, pattern packs, custom
// patterns, manual edges). `build` scans every repo with those patterns and writes a graph whose
// every fact cites file:line. Queries answer "who provides / consumes X", "what does service A
// touch", "how does A reach B" from that graph. No dependencies beyond Node 18.
//
//   node map.mjs init [dir]                   discover git repos under dir, draft the config
//   node map.mjs packs                        list the built-in pattern packs
//   node map.mjs try <repo|*> <files-glob> <regex>   test a pattern before adding it
//   node map.mjs build                        scan repos, write the graph
//   node map.mjs repos                        list repos with kind, stack, owner
//   node map.mjs service <name>               what a repo provides, consumes, and who it talks to
//   node map.mjs contract <kind> <name>       who provides and who consumes one contract
//   node map.mjs path <from> <to>             how one repo reaches another
//   node map.mjs impact <name>                repos that depend on it, directly or in two hops
//   node map.mjs where <text>                 search contract names, repo names and descriptions
//   node map.mjs gaps                         consumed contracts nobody provides, and orphans
//   node map.mjs publish <marketplace-repo>   build, then save a snapshot into the org's plugins
//
// Config is found from $MEKHOR_WORKSPACE (file or dir), else by walking up from the current
// directory. Queries merge the local graph (repos cloned here, scanned fresh) with the published
// snapshot beside this script (every other repo), so nobody needs every repo cloned.
// Exit codes: 0 answer · 1 no match · 2 usage · 3 no config or no graph.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CONFIG_NAME = "mekhor.workspace.json";
const MAX_FILE_BYTES = 1_000_000;
const DEFAULT_IGNORE = [
  "**/.git/**", "**/node_modules/**", "**/bin/**", "**/obj/**", "**/dist/**", "**/build/**",
  "**/.venv/**", "**/venv/**", "**/__pycache__/**", "**/.next/**", "**/coverage/**", "**/vendor/**",
  "**/*.min.js", "**/*.lock", "**/package-lock.json", "**/*.map",
];

// ---------------------------------------------------------------- built-in pattern packs
// role: "provides" (this repo serves/publishes/owns it) or "consumes" (calls/subscribes/reads it).
// The contract name is the named group `name`, else the first group that matched.
const PACKS = {
  "http-routes": {
    about: "HTTP endpoints a repo serves: FastAPI/Flask, Express/Fastify/Nest, ASP.NET, Spring, Go, Rust (axum/actix), Rails/Sinatra, Laravel/Symfony, Phoenix",
    patterns: [
      { kind: "http", role: "provides", files: "**/*.py", regex: String.raw`@\w+\.(?<method>get|post|put|patch|delete|route)\(\s*["'](?<name>/[^"']*)` },
      { kind: "http", role: "provides", files: "**/*.{js,ts,mjs,cjs}", regex: String.raw`\b(?:app|router|server|fastify)\.(?<method>get|post|put|patch|delete)\(\s*["'\x60](?<name>/[^"'\x60]*)` },
      { kind: "http", role: "provides", files: "**/*.ts", regex: String.raw`@(?<method>Get|Post|Put|Patch|Delete)\(\s*["'](?<name>[^"']*)` },
      { kind: "http", role: "provides", files: "**/*.cs", regex: String.raw`\[Http(?<method>Get|Post|Put|Patch|Delete)\(\s*"(?<name>[^"]*)"` },
      { kind: "http", role: "provides", files: "**/*.cs", regex: String.raw`\.Map(?<method>Get|Post|Put|Patch|Delete)\(\s*"(?<name>[^"]+)"` },
      { kind: "http", role: "provides", files: "**/*.{java,kt}", regex: String.raw`@(?<method>Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*|path\s*=\s*)?"(?<name>[^"]*)"` },
      { kind: "http", role: "provides", files: "**/*.go", regex: String.raw`\.(?<method>GET|POST|PUT|PATCH|DELETE|HandleFunc|Handle)\(\s*"(?<name>/[^"]*)"` },
      { kind: "http", role: "provides", files: "**/*.rs", regex: String.raw`\.route\(\s*"(?<name>/[^"]*)"` },
      { kind: "http", role: "provides", files: "**/*.rs", regex: String.raw`#\[(?<method>get|post|put|patch|delete)\(\s*"(?<name>/[^"]*)"` },
      { kind: "http", role: "provides", files: "**/*.rb", regex: String.raw`^\s*(?<method>get|post|put|patch|delete)\s+['"](?<name>/[^'"]*)` },
      { kind: "http", role: "provides", files: "**/*.php", regex: String.raw`Route::(?<method>get|post|put|patch|delete|any)\(\s*['"](?<name>[^'"]+)` },
      { kind: "http", role: "provides", files: "**/*.php", regex: String.raw`#\[Route\(\s*(?:path:\s*)?['"](?<name>/[^'"]*)` },
      { kind: "http", role: "provides", files: "**/*.{ex,exs}", regex: String.raw`^\s*(?<method>get|post|put|patch|delete)\s+"(?<name>/[^"]*)"` },
    ],
  },
  "url-env": {
    about: "Base-URL settings a repo reads (BILLING_API_URL, Services:Billing:BaseUrl). Joined to repos through repo `provides.url-env` or name heuristics",
    patterns: [
      { kind: "url-env", role: "consumes", files: "**/{.env.example,.env.sample,*.env.example,docker-compose*.yml,docker-compose*.yaml,*.tf}", regex: String.raw`\b(?<name>[A-Z][A-Z0-9_]*_(?:URL|URI|HOST|ENDPOINT|BASE_URL))\b` },
      { kind: "url-env", role: "consumes", files: "**/{appsettings*.json,values*.yaml,values*.yml,config*.yaml,config*.yml,settings*.py,config*.ts}", regex: String.raw`["']?(?<name>[A-Za-z][A-Za-z0-9_:.]*(?:Url|URL|Uri|Endpoint|BaseUrl|_URL|_HOST))["']?\s*[:=]` },
    ],
  },
  grpc: {
    about: "gRPC services defined in .proto files and the clients that call them",
    patterns: [
      { kind: "rpc", role: "provides", files: "**/*.proto", regex: String.raw`^\s*service\s+(?<name>\w+)\s*\{` },
      { kind: "rpc", role: "consumes", files: "**/*.cs", regex: String.raw`\b(?<name>\w+)\.\k<name>Client\b` },
      { kind: "rpc", role: "consumes", files: "**/*.py", regex: String.raw`_pb2_grpc\.(?<name>\w+)Stub\(` },
      { kind: "rpc", role: "consumes", files: "**/*.go", regex: String.raw`\bNew(?<name>\w+)Client\(` },
      { kind: "rpc", role: "consumes", files: "**/*.{ts,js}", regex: String.raw`new\s+(?<name>\w+)Client\(` },
      { kind: "rpc", role: "consumes", files: "**/*.{java,kt}", regex: String.raw`\b(?<name>\w+)Grpc\.new(?:Blocking|Future)?Stub\(` },
      { kind: "rpc", role: "consumes", files: "**/*.rs", regex: String.raw`\b(?<name>\w+)Client::connect\(` },
    ],
  },
  kafka: {
    about: "Kafka topics produced and consumed (kafkajs, confluent-kafka, Spring Kafka, Confluent .NET)",
    patterns: [
      { kind: "topic", role: "provides", files: "**/*.{js,ts}", regex: String.raw`\.send\(\s*\{\s*topic\s*:\s*["'\x60](?<name>[^"'\x60]+)` },
      { kind: "topic", role: "provides", files: "**/*.py", regex: String.raw`\.produce\(\s*(?:topic\s*=\s*)?["'](?<name>[^"']+)` },
      { kind: "topic", role: "provides", files: "**/*.{java,kt}", regex: String.raw`\.send\(\s*"(?<name>[^"]+)"` },
      { kind: "topic", role: "provides", files: "**/*.cs", regex: String.raw`\.Produce(?:Async)?\(\s*"(?<name>[^"]+)"` },
      { kind: "topic", role: "consumes", files: "**/*.{js,ts}", regex: String.raw`subscribe\(\s*\{\s*topics?\s*:\s*\[?\s*["'\x60](?<name>[^"'\x60]+)` },
      { kind: "topic", role: "consumes", files: "**/*.py", regex: String.raw`\.subscribe\(\s*\[\s*["'](?<name>[^"']+)` },
      { kind: "topic", role: "consumes", files: "**/*.{java,kt}", regex: String.raw`@KafkaListener\([^)]*topics\s*=\s*\{?\s*"(?<name>[^"]+)"` },
      { kind: "topic", role: "consumes", files: "**/*.cs", regex: String.raw`\.Subscribe\(\s*"(?<name>[^"]+)"` },
    ],
  },
  masstransit: {
    about: "MassTransit (.NET) messages published/sent and consumed, joined by message type name",
    patterns: [
      { kind: "event", role: "provides", files: "**/*.cs", regex: String.raw`\.(?:Publish|Send)(?:<(?<name>\w+)>|\(\s*new\s+(?<name2>\w+))` },
      { kind: "event", role: "consumes", files: "**/*.cs", regex: String.raw`IConsumer<(?<name>\w+)>` },
    ],
  },
  "sql-tables": {
    about: "Tables a repo owns: SQLAlchemy/Django models, EF Core DbSets, JPA entities, Rails and Laravel migrations, Diesel schemas, SQL migrations",
    patterns: [
      { kind: "table", role: "provides", files: "**/*.py", regex: String.raw`__tablename__\s*=\s*["'](?<name>\w+)` },
      { kind: "table", role: "provides", files: "**/*.py", regex: String.raw`db_table\s*=\s*["'](?<name>\w+)` },
      { kind: "table", role: "provides", files: "**/*.cs", regex: String.raw`DbSet<(?<name>\w+)>` },
      { kind: "table", role: "provides", files: "**/*.{java,kt}", regex: String.raw`@Table\(\s*name\s*=\s*"(?<name>\w+)"` },
      { kind: "table", role: "provides", files: "**/*.rb", regex: String.raw`create_table\s+[:"'](?<name>\w+)` },
      { kind: "table", role: "provides", files: "**/*.php", regex: String.raw`Schema::create\(\s*['"](?<name>\w+)` },
      { kind: "table", role: "provides", files: "**/*.rs", regex: String.raw`\btable!\s*\{\s*(?:[\w:]+\.)?(?<name>\w+)\s*[({]` },
      { kind: "table", role: "provides", files: "**/*.sql", regex: String.raw`CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[\x60"\[]?(?:\w+[\x60"\]]?\.[\x60"\[]?)?(?<name>\w+)` },
    ],
  },
};

// ---------------------------------------------------------------- small utilities
const die = (msg, code = 2) => { console.error(msg); process.exit(code); };
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

function expandBraces(glob) {
  const m = glob.match(/\{([^{}]*)\}/);
  if (!m) return [glob];
  return m[1].split(",").flatMap((alt) => expandBraces(glob.replace(m[0], alt)));
}

function globToRegex(glob) {
  const parts = expandBraces(glob).map((g) => {
    let out = "";
    for (let i = 0; i < g.length; i++) {
      if (g.startsWith("**", i)) {
        i += 1;
        if (g[i + 1] === "/") { i += 1; out += "(?:.*/)?"; } else out += ".*";
      } else if (g[i] === "*") out += "[^/]*";
      else if (g[i] === "?") out += "[^/]";
      else out += g[i].replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
    return out;
  });
  return new RegExp("^(?:" + parts.join("|") + ")$");
}

// The org's architecture, as configured in the mekhor dashboard, ships beside this script.
const BUNDLED = join(dirname(fileURLToPath(import.meta.url)), "workspace.json");
// The org-wide snapshot, published by a maintainer (or CI, or mekhor's generator) into the plugin.
const SNAPSHOT = join(dirname(fileURLToPath(import.meta.url)), "snapshot.json");

// Where the config is, and which folder its repo paths are relative to:
//   1. $MEKHOR_WORKSPACE (a file, or a folder holding mekhor.workspace.json)
//   2. mekhor.workspace.json in the current folder or any parent (a local override)
//   3. the bundled workspace.json, rooted at the nearest folder (current or a parent) where at
//      least one of its repo paths exists, i.e. the folder the person cloned the repos into
function findConfig() {
  const env = process.env.MEKHOR_WORKSPACE;
  if (env) {
    const p = existsSync(env) && statSync(env).isDirectory() ? join(env, CONFIG_NAME) : env;
    return existsSync(p) ? { path: resolve(p), root: dirname(resolve(p)) } : null;
  }
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    const p = join(dir, CONFIG_NAME);
    if (existsSync(p)) return { path: p, root: dir };
    if (dirname(dir) === dir) break;
  }
  if (existsSync(BUNDLED)) {
    const repos = (JSON.parse(readFileSync(BUNDLED, "utf8")).repos || []).filter((r) => r.path);
    for (let dir = process.cwd(); ; dir = dirname(dir)) {
      if (repos.some((r) => existsSync(join(dir, r.path)))) return { path: BUNDLED, root: dir };
      if (dirname(dir) === dir) break;
    }
  }
  return null;
}

function loadConfig({ required = true } = {}) {
  const found = findConfig();
  if (!found) {
    if (!required) return null;
    die(`NO WORKSPACE CONFIG: no ${CONFIG_NAME} here or in a parent folder, and none of the org's repos\n` +
        `are cloned under the current folder. Run this from the folder that holds your repos, or create a\n` +
        `local config with: node map.mjs init <workspace-dir>`, 3);
  }
  let cfg;
  try { cfg = JSON.parse(readFileSync(found.path, "utf8")); } catch (e) { die(`${found.path} is not valid JSON: ${e.message}`, 3); }
  cfg.__path = found.path;
  cfg.__root = found.root;
  return cfg;
}

function git(args, cwd) {
  try { return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}

function walk(root, ignore, onFile) {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = join(dir, e.name);
      const rel = relative(root, full).split("\\").join("/");
      if (e.isDirectory()) {
        if (!ignore.some((re) => re.test(rel + "/x"))) stack.push(full);
      } else if (e.isFile() && !ignore.some((re) => re.test(rel))) {
        onFile(full, rel);
      }
    }
  }
}

// Repos in the config: explicit {path} entries and {glob} entries that expand to every git repo
// directly matching the glob. Each gets id/name/aliases/kind/stack/owner/description/provides.
function resolveRepos(cfg) {
  const out = [];
  const seen = new Set();
  const add = (abs, spec) => {
    if (seen.has(abs) || !existsSync(abs)) return;
    seen.add(abs);
    const rel = relative(cfg.__root, abs).split("\\").join("/") || ".";
    out.push({
      id: spec.name || basename(abs),
      name: spec.name || basename(abs),
      path: rel,
      abs,
      aliases: spec.aliases || [],
      kind: spec.kind || "service",
      stack: spec.stack || detectStack(abs),
      owner: spec.owner || null,
      description: spec.description || null,
      provides: spec.provides || {},
      consumes: spec.consumes || {},
    });
  };
  for (const spec of cfg.repos || []) {
    if (spec.path) add(resolve(cfg.__root, spec.path), spec);
    else if (spec.glob) {
      const re = globToRegex(spec.glob);
      for (const d of listRepoDirs(cfg.__root, 3)) {
        const rel = relative(cfg.__root, d).split("\\").join("/");
        if (re.test(rel)) add(d, { ...spec, name: undefined });
      }
    }
  }
  return out;
}

function listRepoDirs(root, depth) {
  const found = [];
  const visit = (dir, d) => {
    if (existsSync(join(dir, ".git"))) { found.push(dir); return; }
    if (d === 0) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") visit(join(dir, e.name), d - 1);
    }
  };
  visit(root, depth);
  return found;
}

function detectStack(dir) {
  const has = (f) => existsSync(join(dir, f));
  const any = (re) => { try { return readdirSync(dir).some((f) => re.test(f)); } catch { return false; } };
  const stacks = [];
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py")) stacks.push("python");
  if (any(/\.(sln|slnx|csproj)$/) || has("Directory.Build.props")) stacks.push("dotnet");
  if (has("package.json")) stacks.push(has("tsconfig.json") ? "typescript" : "javascript");
  if (has("go.mod")) stacks.push("go");
  if (has("pom.xml") || has("build.gradle") || has("build.gradle.kts")) stacks.push(has("src/main/kotlin") ? "kotlin" : "java");
  if (has("Cargo.toml")) stacks.push("rust");
  if (has("Gemfile")) stacks.push("ruby");
  if (has("composer.json")) stacks.push("php");
  if (has("mix.exs")) stacks.push("elixir");
  if (has("Package.swift")) stacks.push("swift");
  if (has("pubspec.yaml")) stacks.push("dart");
  if (has("CMakeLists.txt") || has("meson.build")) stacks.push("cpp");
  return stacks.length ? stacks : ["other"];
}

function compilePatterns(cfg) {
  const list = [];
  for (const pack of cfg.packs || []) {
    if (!PACKS[pack]) die(`Unknown pack "${pack}" in ${cfg.__path}. Run: node map.mjs packs`);
    PACKS[pack].patterns.forEach((p, i) => list.push({ ...p, id: `${pack}#${i + 1}` }));
  }
  (cfg.patterns || []).forEach((p, i) => {
    if (!p.kind || !p.role || !p.files || !p.regex) die(`patterns[${i}] needs kind, role, files and regex.`);
    if (!["provides", "consumes"].includes(p.role)) die(`patterns[${i}].role must be "provides" or "consumes".`);
    list.push({ ...p, id: p.id || `custom#${i + 1}` });
  });
  return list.map((p) => {
    let re;
    try { re = new RegExp(p.regex, "gm" + (p.ignoreCase ? "i" : "")); }
    catch (e) { die(`Pattern ${p.id} has an invalid regex: ${e.message}`); }
    return { ...p, re, fileRe: globToRegex(p.files) };
  });
}

function nameFrom(m) {
  if (m.groups) {
    for (const [k, v] of Object.entries(m.groups)) if (k.startsWith("name") && v) return v;
  }
  for (let i = 1; i < m.length; i++) if (m[i]) return m[i];
  return m[0];
}

function scanRepo(repo, patterns, ignore) {
  const facts = [];
  walk(repo.abs, ignore, (full, rel) => {
    const applicable = patterns.filter((p) => p.fileRe.test(rel));
    if (!applicable.length) return;
    let text;
    try {
      if (statSync(full).size > MAX_FILE_BYTES) return;
      text = readFileSync(full, "utf8");
    } catch { return; }
    if (text.includes("\u0000")) return;
    let lineStarts = null;
    const lineOf = (idx) => {
      if (!lineStarts) { lineStarts = [0]; for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStarts.push(i + 1); }
      let lo = 0, hi = lineStarts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= idx) lo = mid; else hi = mid - 1; }
      return lo + 1;
    };
    for (const p of applicable) {
      p.re.lastIndex = 0;
      for (const m of text.matchAll(p.re)) {
        const method = m.groups?.method ? m.groups.method.toUpperCase() : null;
        let name = nameFrom(m);
        if (p.kind === "http" && method && !["ROUTE", "REQUEST", "HANDLEFUNC", "HANDLE"].includes(method)) name = `${method} ${name}`;
        facts.push({ repo: repo.id, kind: p.kind, role: p.role, name, file: `${repo.path}/${rel}`, line: lineOf(m.index), pattern: p.id });
      }
    }
  });
  return facts;
}

// ---------------------------------------------------------------- build
function build() {
  const cfg = loadConfig();
  const graph = buildGraph(cfg);
  const out = resolve(cfg.__root, cfg.graph || ".mekhor/graph.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(graph, null, 1));
  const gi = join(dirname(out), ".gitignore");
  if (!existsSync(gi) && basename(dirname(out)) === ".mekhor") writeFileSync(gi, "*\n");
  console.log(`Built ${out}\n  ${graph.stats.repos} repos, ${graph.stats.facts} facts, ${graph.stats.edges} edges`);
  for (const [k, n] of Object.entries(graph.stats.byKind)) console.log(`  ${k}: ${n}`);
  return { cfg, graph };
}

// Build, then save the graph as the org-wide snapshot into every plugin in the marketplace repo that
// carries the map. Branch names stay behind (they're this machine's state); commits stay, as evidence.
function publish(target) {
  const root = resolve(target);
  const { cfg, graph } = build();
  const snapshot = {
    ...graph,
    snapshot: { publishedAt: new Date().toISOString(), workspace: graph.workspace },
    repos: graph.repos.map(({ branch, ...r }) => r),
    declaredEdges: cfg.edges || [],
  };
  const pluginsDir = join(root, "plugins");
  const dirs = existsSync(pluginsDir) ? readdirSync(pluginsDir).map((d) => join(pluginsDir, d, "resources", "map")).filter((d) => existsSync(join(d, "map.mjs"))) : [];
  if (!dirs.length) die(`No plugin with the architecture map under ${pluginsDir}. Pass the folder of the org's marketplace repo.`, 2);
  for (const d of dirs) writeFileSync(join(d, "snapshot.json"), JSON.stringify(snapshot, null, 1) + "\n");
  console.log(`Published the snapshot (${graph.stats.repos} repos, ${graph.stats.facts} facts) to:\n${dirs.map((d) => `  ${relative(root, join(d, "snapshot.json")).split("\\").join("/")}`).join("\n")}`);
  console.log("Commit it to the marketplace repo; everyone gets it with their next plugin update.");
}

function buildGraph(cfg) {
  const repos = resolveRepos(cfg);
  if (!repos.length) die(`No repos resolved from ${cfg.__path}. Check the "repos" paths.`, 3);
  const patterns = compilePatterns(cfg);
  const ignore = [...DEFAULT_IGNORE, ...(cfg.ignore || [])].map(globToRegex);

  const facts = [];
  for (const repo of repos) {
    repo.commit = git(["rev-parse", "--short", "HEAD"], repo.abs) || null;
    repo.branch = git(["branch", "--show-current"], repo.abs) || null;
    // Declared contracts in the config count as facts too, with the config as evidence.
    for (const role of ["provides", "consumes"]) {
      for (const [kind, names] of Object.entries(repo[role] || {})) {
        for (const name of [].concat(names)) facts.push({ repo: repo.id, kind, role, name, file: CONFIG_NAME, line: null, pattern: "declared" });
      }
    }
    const found = scanRepo(repo, patterns, ignore);
    facts.push(...found);
    console.error(`  ${repo.id}: ${found.length} facts`);
  }

  const edges = deriveEdges(repos, facts, cfg);
  const graph = {
    version: 1,
    builtAt: new Date().toISOString(),
    workspace: cfg.name || basename(cfg.__root),
    config: CONFIG_NAME,
    repos: repos.map(({ abs, provides, consumes, ...r }) => r),
    facts,
    edges,
    stats: {
      repos: repos.length,
      facts: facts.length,
      edges: edges.length,
      byKind: facts.reduce((acc, f) => ((acc[f.kind] = (acc[f.kind] || 0) + 1), acc), {}),
    },
  };
  return graph;
}

// An edge A -> B exists when A consumes a contract B provides (same kind, same normalized name),
// when A reads a URL setting that names B (heuristic), or when the config declares it.
function deriveEdges(repos, facts, cfg) {
  const providers = new Map();
  for (const f of facts) if (f.role === "provides") {
    const key = `${f.kind}|${norm(f.name)}`;
    if (!providers.has(key)) providers.set(key, []);
    providers.get(key).push(f);
  }
  const edges = new Map();
  const addEdge = (from, to, kind, name, via, evidence) => {
    if (from === to) return;
    const key = `${from}|${to}|${kind}|${norm(name)}`;
    if (!edges.has(key)) edges.set(key, { from, to, kind, name, via, evidence: [] });
    const e = edges.get(key);
    if (evidence && e.evidence.length < 5) e.evidence.push(evidence);
  };
  const ev = (f) => (f.line ? `${f.file}:${f.line}` : f.file);

  for (const f of facts) {
    if (f.role !== "consumes") continue;
    for (const p of providers.get(`${f.kind}|${norm(f.name)}`) || []) addEdge(f.repo, p.repo, f.kind, f.name, "match", ev(f));
    if (f.kind === "url-env" && !providers.has(`url-env|${norm(f.name)}`)) {
      const n = norm(f.name);
      for (const r of repos) {
        const names = [r.name, ...r.aliases].map(norm).filter((x) => x.length >= 4);
        if (names.some((x) => n.includes(x))) addEdge(f.repo, r.id, "url-env", f.name, "heuristic", ev(f));
      }
    }
  }
  for (const e of cfg.edges || []) {
    const from = findRepo(repos, e.from), to = findRepo(repos, e.to);
    if (!from || !to) { console.error(`  skipped manual edge ${e.from} -> ${e.to}: unknown repo`); continue; }
    addEdge(from.id, to.id, e.kind || "depends", e.name || e.note || "", "declared", e.evidence || CONFIG_NAME);
  }
  return [...edges.values()];
}

// ---------------------------------------------------------------- queries
// The graph a query answers from: the local graph (repos cloned here, scanned on this machine) merged
// with the published snapshot (every other repo). Local always wins for a repo it has; edges are
// re-derived across both, so a local service still links to services only the snapshot knows.
function loadGraph() {
  const cfg = loadConfig({ required: false });
  const read = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };
  const localPath = cfg ? resolve(cfg.__root, cfg.graph || ".mekhor/graph.json") : null;
  const local = localPath && existsSync(localPath) ? read(localPath) : null;
  const snap = existsSync(SNAPSHOT) ? read(SNAPSHOT) : null;
  const age = (iso) => Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  const when = (iso) => `${iso.slice(0, 10)}${age(iso) > 7 ? ` (${age(iso)} days old)` : ""}`;

  if (!local && !snap) {
    if (cfg) die(`NO GRAPH: ${localPath} has not been built, and no snapshot has been published. Run: node map.mjs build`, 3);
    die(`NO WORKSPACE AND NO SNAPSHOT: none of the org's repos are cloned under this folder, and nobody has\n` +
        `published a map snapshot yet. Run this from the folder that holds your repos, or ask a maintainer to\n` +
        `run: node map.mjs publish <marketplace-repo>`, 3);
  }
  if (!snap) {
    console.error(`[map] ${localPath} built ${when(local.builtAt)}`);
    return { ...local, repos: local.repos.map((r) => ({ ...r, source: "local" })) };
  }
  const snapRepos = snap.repos.map((r) => ({ ...r, source: "snapshot", snapshotAt: snap.snapshot?.publishedAt || snap.builtAt }));
  if (!local) {
    console.error(`[map] published snapshot from ${when(snap.snapshot?.publishedAt || snap.builtAt)} (no repos cloned here; facts are as of that snapshot)`);
    return { ...snap, repos: snapRepos };
  }
  const mine = new Set(local.repos.map((r) => r.id));
  const repos = [...local.repos.map((r) => ({ ...r, source: "local" })), ...snapRepos.filter((r) => !mine.has(r.id))];
  const facts = [...local.facts, ...snap.facts.filter((f) => !mine.has(f.repo))];
  const edges = deriveEdges(repos.map((r) => ({ ...r, aliases: r.aliases || [] })), facts, { edges: cfg?.edges?.length ? cfg.edges : snap.declaredEdges || [] });
  console.error(`[map] ${local.repos.length} local repos (built ${when(local.builtAt)}) + ${repos.length - local.repos.length} from the snapshot (${when(snap.snapshot?.publishedAt || snap.builtAt)})`);
  return { ...local, repos, facts, edges, stats: { repos: repos.length, facts: facts.length, edges: edges.length } };
}

// " [snapshot 2026-12-01 @abc1234]" for a repo the query only knows from the snapshot.
const origin = (r) => (r.source === "snapshot" ? `  [snapshot ${String(r.snapshotAt || "").slice(0, 10)}${r.commit ? ` @${r.commit}` : ""}]` : "");

function findRepo(repos, q) {
  const n = norm(q);
  return repos.find((r) => norm(r.id) === n || norm(r.name) === n || (r.aliases || []).some((a) => norm(a) === n))
      || repos.find((r) => norm(r.id).includes(n) || (r.aliases || []).some((a) => norm(a).includes(n)));
}

const CAP = 20;
function printList(title, items, fmt) {
  if (!items.length) return;
  console.log(`\n${title}`);
  items.slice(0, CAP).forEach((x) => console.log("  " + fmt(x)));
  if (items.length > CAP) console.log(`  ... ${items.length - CAP} more (narrow with \`contract\` or \`where\`)`);
}
const evStr = (f) => (f.line ? `${f.file}:${f.line}` : f.file);

function qRepos(g) {
  for (const r of g.repos) {
    console.log(`${r.id}  [${r.kind}; ${[].concat(r.stack).join(", ")}]${r.owner ? `  owner: ${r.owner}` : ""}${r.aliases?.length ? `  aka ${r.aliases.join(", ")}` : ""}${origin(r)}`);
    if (r.description) console.log(`    ${r.description}`);
  }
}

function qService(g, q) {
  const r = findRepo(g.repos, q);
  if (!r) die(`No repo matches "${q}". Try: node map.mjs repos`, 1);
  console.log(`${r.id}  (${r.path}; ${[].concat(r.stack).join(", ")}; ${r.kind}${r.commit && r.source !== "snapshot" ? `; ${r.branch}@${r.commit}` : ""})${origin(r)}`);
  if (r.owner) console.log(`owner: ${r.owner}`);
  if (r.description) console.log(r.description);
  const mine = g.facts.filter((f) => f.repo === r.id);
  const byKind = (role) => {
    const groups = {};
    for (const f of mine.filter((x) => x.role === role)) (groups[f.kind] ||= []).push(f);
    return groups;
  };
  for (const [kind, fs] of Object.entries(byKind("provides"))) printList(`Provides ${kind} (${fs.length})`, fs, (f) => `${f.name}  ${evStr(f)}`);
  for (const [kind, fs] of Object.entries(byKind("consumes"))) printList(`Consumes ${kind} (${fs.length})`, fs, (f) => `${f.name}  ${evStr(f)}`);
  printList("Calls / depends on", g.edges.filter((e) => e.from === r.id), (e) => `-> ${e.to}  ${e.kind} ${e.name} [${e.via}] ${e.evidence[0] || ""}`);
  printList("Called by / depended on by", g.edges.filter((e) => e.to === r.id), (e) => `<- ${e.from}  ${e.kind} ${e.name} [${e.via}] ${e.evidence[0] || ""}`);
}

function qContract(g, kind, name) {
  const n = norm(name);
  const hits = g.facts.filter((f) => (kind === "*" || f.kind === kind) && norm(f.name) === n);
  const loose = hits.length ? hits : g.facts.filter((f) => (kind === "*" || f.kind === kind) && norm(f.name).includes(n));
  if (!loose.length) die(`No ${kind} contract matches "${name}". Try: node map.mjs where ${name}`, 1);
  printList("Provided by", loose.filter((f) => f.role === "provides"), (f) => `${f.repo}  ${f.kind} ${f.name}  ${evStr(f)}`);
  printList("Consumed by", loose.filter((f) => f.role === "consumes"), (f) => `${f.repo}  ${f.kind} ${f.name}  ${evStr(f)}`);
  if (!loose.some((f) => f.role === "provides")) console.log("\nNo provider found in the scanned repos (external, or a pattern is missing).");
}

function qPath(g, a, b) {
  const from = findRepo(g.repos, a), to = findRepo(g.repos, b);
  if (!from || !to) die(`Unknown repo: ${!from ? a : b}`, 1);
  const prev = new Map([[from.id, null]]);
  const queue = [from.id];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === to.id) break;
    for (const e of g.edges.filter((x) => x.from === cur)) if (!prev.has(e.to)) { prev.set(e.to, e); queue.push(e.to); }
  }
  if (!prev.has(to.id)) die(`No path from ${from.id} to ${to.id} in the graph.`, 1);
  const hops = [];
  for (let e = prev.get(to.id); e; e = prev.get(e.from)) hops.unshift(e);
  for (const e of hops) console.log(`${e.from} -> ${e.to}  via ${e.kind} ${e.name} [${e.via}]  ${e.evidence[0] || ""}`);
}

function qImpact(g, q) {
  const r = findRepo(g.repos, q);
  if (!r) die(`No repo matches "${q}".`, 1);
  const direct = [...new Set(g.edges.filter((e) => e.to === r.id).map((e) => e.from))];
  const second = [...new Set(g.edges.filter((e) => direct.includes(e.to)).map((e) => e.from))].filter((x) => x !== r.id && !direct.includes(x));
  printList(`Depend on ${r.id} directly`, direct, (x) => x);
  printList("Through one of those", second, (x) => x);
  if (!direct.length) console.log(`Nothing in the graph depends on ${r.id}.`);
  console.log("\nFor a contract change, list its consumers with `contract` instead: impact over-counts.");
}

function qWhere(g, text) {
  const n = norm(text);
  const repos = g.repos.filter((r) => norm(r.id).includes(n) || norm(r.description || "").includes(n) || (r.aliases || []).some((a) => norm(a).includes(n)));
  const facts = g.facts.filter((f) => norm(f.name).includes(n));
  if (!repos.length && !facts.length) die(`Nothing matches "${text}".`, 1);
  printList("Repos", repos, (r) => `${r.id}${r.description ? ` — ${r.description}` : ""}`);
  printList("Contracts", facts, (f) => `${f.repo}  ${f.role} ${f.kind} ${f.name}  ${evStr(f)}`);
}

function qGaps(g) {
  const provided = new Set(g.facts.filter((f) => f.role === "provides").map((f) => `${f.kind}|${norm(f.name)}`));
  const orphanConsumes = g.facts.filter((f) => f.role === "consumes" && f.kind !== "url-env" && !provided.has(`${f.kind}|${norm(f.name)}`));
  printList("Consumed but not provided by any scanned repo", orphanConsumes, (f) => `${f.repo}  ${f.kind} ${f.name}  ${evStr(f)}`);
  const connected = new Set(g.edges.flatMap((e) => [e.from, e.to]));
  printList("Repos with no edges (add patterns or manual edges?)", g.repos.filter((r) => !connected.has(r.id)), (r) => r.id);
  const empty = g.repos.filter((r) => !g.facts.some((f) => f.repo === r.id));
  printList("Repos where no pattern matched", empty, (r) => `${r.id} [${[].concat(r.stack).join(", ")}]`);
  if (!orphanConsumes.length && connected.size === g.repos.length && !empty.length) console.log("No gaps: every repo is connected and every consumed contract has a provider.");
}

// ---------------------------------------------------------------- authoring helpers
function init(dirArg) {
  const root = resolve(dirArg || ".");
  const target = join(root, CONFIG_NAME);
  if (existsSync(target)) die(`${target} already exists. Edit it, or delete it to start over.`);
  const repos = listRepoDirs(root, 2).map((d) => ({
    path: relative(root, d).split("\\").join("/") || ".",
    kind: "service",
    stack: detectStack(d),
    description: "",
  }));
  const stacks = new Set(repos.flatMap((r) => r.stack));
  const packs = ["http-routes", "url-env", "sql-tables"];
  if (stacks.has("dotnet")) packs.push("masstransit");
  const cfg = {
    version: 1,
    name: basename(root),
    graph: ".mekhor/graph.json",
    repos,
    packs,
    patterns: [],
    edges: [],
    ignore: [],
  };
  writeFileSync(target, JSON.stringify(cfg, null, 2) + "\n");
  console.log(`Wrote ${target} with ${repos.length} repos and packs: ${packs.join(", ")}.`);
  console.log("Next: give repos a name/description/owner, add grpc or kafka packs if you use them, then `build`.");
}

function listPacks() {
  for (const [id, p] of Object.entries(PACKS)) {
    console.log(`${id}\n  ${p.about}`);
    const kinds = [...new Set(p.patterns.map((x) => `${x.kind}:${x.role}`))];
    console.log(`  facts: ${kinds.join(", ")}`);
  }
}

function tryPattern(repoQ, files, regex) {
  const cfg = loadConfig();
  const repos = resolveRepos(cfg);
  const targets = repoQ === "*" ? repos : [findRepo(repos, repoQ)].filter(Boolean);
  if (!targets.length) die(`No repo matches "${repoQ}".`, 1);
  const pattern = { id: "try", kind: "try", role: "provides", files, regex };
  let re;
  try { re = new RegExp(regex, "gm"); } catch (e) { die(`Invalid regex: ${e.message}`); }
  const p = { ...pattern, re, fileRe: globToRegex(files) };
  const ignore = [...DEFAULT_IGNORE, ...(cfg.ignore || [])].map(globToRegex);
  let total = 0;
  for (const repo of targets) {
    const facts = scanRepo(repo, [p], ignore);
    total += facts.length;
    if (facts.length) {
      console.log(`${repo.id}: ${facts.length} match(es)`);
      facts.slice(0, 8).forEach((f) => console.log(`  ${f.name}  ${evStr(f)}`));
    }
  }
  console.log(`\n${total} match(es) in ${targets.length} repo(s).` + (total ? "" : " Check the files glob and regex, or that the repos are cloned."));
}

// ---------------------------------------------------------------- main
const [cmd, ...args] = process.argv.slice(2);
const need = (n, usage) => { if (args.length < n) die(`Usage: node map.mjs ${usage}`); };
switch (cmd) {
  case "init": init(args[0]); break;
  case "packs": listPacks(); break;
  case "try": need(3, "try <repo|*> <files-glob> <regex>"); tryPattern(args[0], args[1], args[2]); break;
  case "build": build(); break;
  case "publish": need(1, "publish <marketplace-repo>"); publish(args[0]); break;
  case "repos": qRepos(loadGraph()); break;
  case "service": need(1, "service <name>"); qService(loadGraph(), args.join(" ")); break;
  case "contract": need(2, "contract <kind|*> <name>"); qContract(loadGraph(), args[0], args.slice(1).join(" ")); break;
  case "path": need(2, "path <from> <to>"); qPath(loadGraph(), args[0], args[1]); break;
  case "impact": need(1, "impact <name>"); qImpact(loadGraph(), args.join(" ")); break;
  case "where": need(1, "where <text>"); qWhere(loadGraph(), args.join(" ")); break;
  case "gaps": qGaps(loadGraph()); break;
  default:
    die(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 27).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
}
