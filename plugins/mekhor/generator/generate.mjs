#!/usr/bin/env node
// mekhor generator: turns an org profile (mekhor.org.json) into that org's own Claude Code
// marketplace: <prefix>-core, <prefix>-docs and one plugin per stack, assembled from the module
// library in templates/modules/.
//
//   node generator/generate.mjs <org.json> <out-dir> [--dry-run] [--force]
//
// plan() is pure (no writes) so the dashboard can preview it; write() writes the plan and records
// a hash per file in .mekhor-generated.json. On a later run, a generated file someone edited by
// hand is left alone and reported, unless --force.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guideMarkdown } from "./guide.mjs";
import { herdrFiles } from "./herdr.mjs";
import { bundles as communityBundles, byId as COMMUNITY_BY_ID, communityDoc } from "./community.mjs";
import { CONNECTORS } from "./questionnaire.mjs";
import { STACKS, sourceGlobs, stackInfo, stackSlug } from "./stacks.mjs";

export const FRAMEWORK_VERSION = "0.1.0";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MODULES_DIR = join(ROOT, "templates", "modules");
const GENERIC_DIR = join(ROOT, "templates", "stack-generic"); // hooks for any language without a hand-written pack
const MARKER = ".mekhor-generated.json";
const TEXT = /\.(md|json|py|sh|mjs|js|ts|txt|yml|yaml|toml)$/;

// ------------------------------------------------------------------ catalog
export function loadCatalog() {
  const mods = {};
  for (const id of readdirSync(MODULES_DIR)) {
    const metaPath = join(MODULES_DIR, id, "module.json");
    if (!existsSync(metaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, "utf8"));
    if (meta.id !== id) throw new Error(`${metaPath}: id "${meta.id}" must equal its folder name "${id}"`);
    mods[id] = { requires: [], default: false, auto: false, ...meta };
  }
  return mods;
}

export { STACKS };

// ------------------------------------------------------------------ validation
export function validate(cfg) {
  const errors = [];
  const prefix = cfg?.org?.prefix;
  if (!cfg?.org?.name) errors.push("org.name is required");
  if (!prefix || !/^[a-z][a-z0-9-]{1,30}$/.test(prefix)) errors.push("org.prefix must be lowercase letters, digits or hyphens (2-31 chars), starting with a letter");
  if (!["github", "jira", "linear", "none"].includes(cfg?.tracker?.type)) errors.push("tracker.type must be github, jira, linear or none");
  if (cfg?.tracker?.type === "jira" && !(cfg.tracker.projects || []).length) errors.push("tracker.projects needs at least one Jira project key");
  if (!["github", "gitlab", "azure-devops", "other"].includes(cfg?.scm?.host)) errors.push("scm.host must be github, gitlab, azure-devops or other");
  // Any language is accepted (unlisted ones get the generic plugin); the id only has to work as a plugin name.
  for (const s of cfg?.stacks || []) if (stackSlug(s) !== s || !s || ["core", "docs"].includes(s)) errors.push(`stack "${s}" must be a lowercase name (letters, digits, hyphens), not core or docs`);
  const au = cfg?.autonomy || {};
  if (au.build && !["explain", "plan", "gated"].includes(au.build)) errors.push("autonomy.build must be explain, plan or gated");
  if (au.review && !["verify", "report", "repair"].includes(au.review)) errors.push("autonomy.review must be verify, report or repair");
  if (au.pr && !["none", "draft", "ready"].includes(au.pr)) errors.push("autonomy.pr must be none, draft or ready");
  if (au.trackerWrites && !["never", "ask", "auto"].includes(au.trackerWrites)) errors.push("autonomy.trackerWrites must be never, ask or auto");
  for (const c of cfg?.community || []) if (!COMMUNITY_BY_ID[c]) errors.push(`unknown community skill "${c}"`);
  for (const c of cfg?.connectors || []) if (!CONNECTORS[c]) errors.push(`unknown connector "${c}" (known: ${Object.keys(CONNECTORS).join(", ")})`);
  if (cfg?.herdr?.enabled && cfg.herdr.accent && !/^#[0-9a-fA-F]{6}$/.test(cfg.herdr.accent)) errors.push("herdr.accent must be a #rrggbb colour");
  const catalog = loadCatalog();
  for (const m of cfg?.modules || []) if (!catalog[m]) errors.push(`unknown module "${m}"`);
  for (const [i, r] of (cfg?.conventions?.rules || []).entries()) {
    if (!/^[a-z0-9-]+$/.test(r.name || "")) errors.push(`conventions.rules[${i}].name must be kebab-case`);
    if (!(r.paths || []).length) errors.push(`conventions.rules[${i}].paths needs at least one glob`);
    if (!(r.body || "").trim()) errors.push(`conventions.rules[${i}].body is empty`);
  }
  return errors;
}

// ------------------------------------------------------------------ module resolution
export function resolveModules(cfg, catalog = loadCatalog()) {
  const stacks = new Set(cfg.stacks || []);
  const chosen = new Set(cfg.modules || []);
  for (const m of Object.values(catalog)) {
    if (m.auto) chosen.add(m.id);
    if (m.plugin === "stack" && stacks.has(m.stack) && m.default) chosen.add(m.id);
  }
  // Pull in requirements transitively; drop stack modules for stacks the org doesn't use.
  const queue = [...chosen];
  while (queue.length) {
    const id = queue.shift();
    for (const req of catalog[id]?.requires || []) if (!chosen.has(req)) { chosen.add(req); queue.push(req); }
  }
  return [...chosen].filter((id) => catalog[id] && !(catalog[id].plugin === "stack" && !stacks.has(catalog[id].stack))).sort();
}

// ------------------------------------------------------------------ plan
export function plan(cfg) {
  const errors = validate(cfg);
  if (errors.length) return { errors };
  const catalog = loadCatalog();
  const moduleIds = resolveModules(cfg, catalog);
  const vars = templateVars(cfg);
  const files = new Map();
  const plugins = new Map(); // short name -> { name, description, keywords, hooks:{}, hasRules }

  const pluginFor = (target, mod) => {
    const short = target === "stack" ? mod.stack : target;
    if (!plugins.has(short)) plugins.set(short, { short, name: `${vars.prefix}-${short}`, hooks: {}, hasRules: false, hasHooks: false, modules: [] });
    return plugins.get(short);
  };

  for (const id of moduleIds) {
    const mod = catalog[id];
    const targets = [].concat(mod.plugin);
    for (const target of targets) {
      // A docs plugin exists only when at least one docs workflow (a skill) was chosen. Shared modules
      // like the architecture map also target docs, but don't justify a plugin with no skills.
      if (target === "docs" && !moduleIds.some((m) => m.startsWith("skill-") && [].concat(catalog[m].plugin).includes("docs"))) continue;
      const p = pluginFor(target, mod);
      p.modules.push(id);
      const filesDir = join(MODULES_DIR, id, "files");
      if (existsSync(filesDir)) {
        for (const rel of listFiles(filesDir)) {
          const dest = `plugins/${p.name}/${rel}`;
          files.set(dest, render(readFileSync(join(filesDir, rel)), rel, vars));
          if (rel.startsWith("rules/")) p.hasRules = true;
          if (rel.startsWith("hooks/")) p.hasHooks = true;
        }
      }
      for (const [event, groups] of Object.entries(mod.hooks || {})) {
        if (event === "Stop" && cfg.enforcement === "advise") continue;
        p.hasHooks = true;
        for (const g of groups) addHook(p.hooks, event, g);
      }
    }
  }

  // Every other language the org builds in gets the generic stack plugin: a conventions rule from the
  // catalogue (or the admin's notes), and format/check hooks driven by resources/stack.json.
  const packed = new Set(Object.values(catalog).filter((m) => m.plugin === "stack").map((m) => m.stack));
  for (const id of cfg.stacks || []) {
    if (packed.has(id)) continue;
    const info = stackInfo(id, cfg.customStacks);
    const p = pluginFor("stack", { stack: id });
    p.modules.push(`stack-${id}`);
    files.set(`plugins/${p.name}/rules/${id}-conventions.md`, genericStackRule(info, cfg, vars));
    p.hasRules = true;
    files.set(`plugins/${p.name}/resources/stack.json`, JSON.stringify({
      id, label: info.label,
      extensions: [...new Set(info.files.map((g) => (g.match(/\*(\.[\w.+-]+)$/) || [])[1]).filter(Boolean))],
      debug: info.debug || [], format: info.format || [], check: info.check || null,
    }, null, 2) + "\n");
    for (const rel of listFiles(GENERIC_DIR)) files.set(`plugins/${p.name}/${rel}`, render(readFileSync(join(GENERIC_DIR, rel)), rel, vars));
    p.hasHooks = true;
    addHook(p.hooks, "PostToolUse", { matcher: "Edit|Write|MultiEdit", hooks: [{ script: "format_any.py", timeout: 30, async: true }] });
    if (cfg.enforcement !== "advise") addHook(p.hooks, "Stop", { hooks: [{ script: "verify_any.py", timeout: 120 }] });
  }

  // Org-specific files.
  const core = plugins.get("core");
  // Knowledge seeded from onboarding. learned/ is never written here: people grow it through PRs.
  for (const p of plugins.values()) if (p.modules.includes("knowledge")) files.set(`plugins/${p.name}/resources/knowledge/onboarding.md`, renderKnowledge(cfg, vars));
  if (cfg.blueprint) {
    const bp = cfg.blueprint;
    for (const p of plugins.values()) if (p.short === "core" || p.short === "docs") files.set(`plugins/${p.name}/resources/blueprint.md`, renderBlueprint(cfg, vars));
    files.set(`plugins/${core.name}/rules/blueprint.md`, blueprintRule(bp.rules.filter((r) => !r.paths), vars, vars.sourceGlobs));
    for (const r of bp.rules.filter((x) => x.paths)) files.set(`plugins/${core.name}/rules/blueprint-${r.id.toLowerCase()}.md`, blueprintRule([r], vars, r.paths.map((g) => `  - "${g}"`).join("\n")));
    core.hasRules = true;
  }
  for (const rule of cfg.conventions?.rules || []) {
    files.set(`plugins/${core.name}/rules/org-${rule.name}.md`, ruleFile(rule));
    core.hasRules = true;
  }
  const orgDoc = renderOrgDoc(cfg, vars);
  const orgJson = JSON.stringify(orgRuntimeConfig(cfg), null, 2) + "\n";
  for (const p of plugins.values()) {
    if (p.short === "core" || p.short === "docs") {
      files.set(`plugins/${p.name}/resources/org.md`, orgDoc);
      files.set(`plugins/${p.name}/resources/org.json`, orgJson);
    }
    if ((cfg.stacks || []).includes(p.short)) files.set(`plugins/${p.name}/resources/stack.md`, renderStackDoc(cfg, p.short));
  }
  for (const p of plugins.values()) {
    if (p.modules.includes("architecture-map")) {
      files.set(`plugins/${p.name}/resources/map/workspace.json`, JSON.stringify(workspaceConfig(cfg), null, 2) + "\n");
    }
  }

  // Hook runtime and the rule injector go into every plugin that has hooks or rules.
  const runtimeDir = join(MODULES_DIR, "hooks-runtime", "files");
  // Suggested community skills the org chose: one bundled plugin per source, named as upstream names it
  // (so the skills' own cross-references keep working), holding an unmodified copy of the pinned files
  // and the author's licence. <org>-core depends on these plugins, so installing it brings them along.
  const community = [];
  for (const b of communityBundles(cfg.community || [])) {
    const srcDir = join(ROOT, "templates", "community", b.source);
    const pin = JSON.parse(readFileSync(join(srcDir, "SOURCE.json"), "utf8"));
    for (const rel of listFiles(srcDir)) {
      const skill = rel.match(/^skills\/([^/]+)\//);
      if (rel === "SOURCE.json" || (skill && !b.skills.includes(skill[1]))) continue;
      files.set(`plugins/${b.source}/${rel}`, readFileSync(join(srcDir, rel)));
    }
    const { files: _hashes, ...pinInfo } = pin;
    files.set(`plugins/${b.source}/SOURCE.json`, JSON.stringify({ ...pinInfo, includedSkills: b.skills, reviewedBy: "mekhor" }, null, 2) + "\n");
    const description = `${b.author}'s ${b.entries.map((e) => e.name).join(", ")}: an unmodified copy of ${b.repo} at ${pin.commit.slice(0, 7)}, reviewed by mekhor. Licence: ${b.licence}.`;
    files.set(`plugins/${b.source}/.claude-plugin/plugin.json`, JSON.stringify({
      name: b.source, description, version: cfg.org.version || "0.1.0",
      author: { name: b.author }, homepage: b.repo, repository: b.repo, license: pin.licence, keywords: ["community", "mekhor-reviewed"],
    }, null, 2) + "\n");
    if (!existsSync(join(srcDir, "README.md"))) {
      files.set(`plugins/${b.source}/README.md`, [`# ${b.source}`, "",
        `Open-source skills by ${b.author}, included in ${vars.orgName}'s Claude Code plugins at their request and reviewed by mekhor.`, "",
        `- Source: ${b.repo} (commit ${pin.commit})`,
        `- Licence: ${b.licence} (full text in this folder or in each skill folder)`,
        `- Included skills: ${b.skills.join(", ")}`,
        "- Changes: none; the skill files are an unmodified copy of the author's work.", "",
        `Installed automatically with \`${vars.prefix}-core\`. ${vars.orgName}'s workflow uses these skills at the steps described in its resources/community.md.`, ""].join("\n"));
    }
    community.push({ ...b, commit: pin.commit, description });
  }
  if (community.length) {
    const doc = communityDoc(cfg.community, vars.orgName);
    for (const p of plugins.values()) if (p.short === "core" || p.short === "docs") files.set(`plugins/${p.name}/resources/community.md`, doc);
    files.set("THIRD-PARTY-NOTICES.md", thirdPartyNotices(community, vars));
  }

  for (const p of plugins.values()) {
    if (p.hasRules) {
      addHook(p.hooks, "PreToolUse", { matcher: "Edit|Write|MultiEdit", hooks: [{ script: "apply_rules.py", timeout: 10 }] });
      addHook(p.hooks, "PostCompact", { hooks: [{ script: "cleanup_markers.py" }] });
      addHook(p.hooks, "SessionEnd", { hooks: [{ script: "cleanup_markers.py" }] });
    }
    if (Object.keys(p.hooks).length) {
      for (const rel of listFiles(runtimeDir)) files.set(`plugins/${p.name}/${rel}`, render(readFileSync(join(runtimeDir, rel)), rel, vars));
      files.set(`plugins/${p.name}/hooks/hooks.json`, JSON.stringify({ hooks: expandHooks(p.hooks) }, null, 2) + "\n");
    }
    files.set(`plugins/${p.name}/.claude-plugin/plugin.json`, JSON.stringify(pluginManifest(cfg, p, vars, p.short === "core" ? community.map((c) => c.source) : []), null, 2) + "\n");
  }

  if ((cfg.connectors || []).length) {
    const servers = Object.fromEntries(cfg.connectors.map((c) => [c, { type: CONNECTORS[c].type, url: CONNECTORS[c].url }]));
    files.set(`plugins/${core.name}/.mcp.json`, JSON.stringify({ mcpServers: servers }, null, 2) + "\n");
  }
  if (cfg.herdr?.enabled) for (const [rel, data] of herdrFiles(cfg, vars)) files.set(rel, data);

  const pluginList = [...plugins.values()].sort((a, b) => order(a.short) - order(b.short));
  files.set(".claude-plugin/marketplace.json", JSON.stringify(marketplaceManifest(cfg, pluginList, vars, community), null, 2) + "\n");
  files.set("README.md", renderReadme(cfg, pluginList, vars, catalog, community));
  files.set("CLAUDE.md", renderMaintainerDoc(cfg, vars));
  files.set("GETTING-STARTED.md", guideMarkdown({ ...cfg, modules: moduleIds, roles: cfg.roles || ["developers"] }));
  files.set("mekhor.org.json", JSON.stringify(cfg, null, 2) + "\n");
  files.set(".gitattributes", "* text=auto eol=lf\n*.png binary\n");

  return { errors: [], version: cfg.org.version || "0.1.0", files, modules: moduleIds, plugins: [...pluginList.map((p) => ({ name: p.name, modules: p.modules })), ...community.map((c) => ({ name: c.source, modules: [], community: true }))] };
}

const order = (s) => (s === "core" ? 0 : s === "docs" ? 1 : 2);

function listFiles(dir) {
  const out = [];
  const visit = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "__pycache__") visit(full); }
      else out.push(relative(dir, full).split("\\").join("/"));
    }
  };
  visit(dir);
  return out.sort();
}

function templateVars(cfg) {
  const prefix = cfg.org.prefix;
  return {
    prefix,
    PREFIX: prefix.toUpperCase().replace(/-/g, "_"),
    orgName: cfg.org.name,
    owner: cfg.org.owner || cfg.org.name,
    marketplace: cfg.org.marketplace || prefix,
    repoUrl: cfg.org.repoUrl || `https://github.com/YOUR-ORG/${prefix}-marketplace`,
    trackerType: cfg.tracker.type,
    scmHost: cfg.scm.host,
    defaultBranch: cfg.scm.defaultBranch || "main",
    branchPattern: cfg.scm.branchPattern || "feature/{id}-{slug}",
    // YAML list for rule frontmatter: every language's source files, so the general rules cover them all.
    sourceGlobs: sourceGlobs(cfg.stacks, cfg.customStacks).map((g) => `  - "${g}"`).join("\n"),
  };
}

// Only {{knownKey}} is replaced, so code that happens to contain "{{" is left intact. Line endings
// become LF: a Windows checkout with core.autocrlf hands us CRLF, and bash can't run a CRLF run.sh.
function render(buf, rel, vars) {
  if (!TEXT.test(rel)) return buf;
  return buf.toString("utf8").replace(/\r\n/g, "\n").replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function addHook(hooks, event, group) {
  (hooks[event] ||= []);
  const existing = hooks[event].find((g) => (g.matcher || "") === (group.matcher || ""));
  if (existing) {
    for (const h of group.hooks) if (!existing.hooks.some((x) => x.script === h.script && JSON.stringify(x.args) === JSON.stringify(h.args))) existing.hooks.push(h);
  } else hooks[event].push({ matcher: group.matcher, hooks: [...group.hooks] });
}

function expandHooks(hooks) {
  const out = {};
  for (const [event, groups] of Object.entries(hooks)) {
    out[event] = groups.map((g) => ({
      ...(g.matcher ? { matcher: g.matcher } : {}),
      hooks: g.hooks.map((h) => ({
        type: "command",
        command: `bash "\${CLAUDE_PLUGIN_ROOT}/hooks/run.sh" ${h.script}${(h.args || []).map((a) => ` ${a}`).join("")}`,
        ...(h.timeout ? { timeout: h.timeout } : {}),
        ...(h.async ? { async: true } : {}),
      })),
    }));
  }
  return out;
}

// ------------------------------------------------------------------ knowledge (what code can't show)
function renderKnowledge(cfg, vars) {
  const repos = cfg.workspace?.repos || [];
  const routing = cfg.knowledge?.routing || [];
  return `# What ${vars.orgName} knows: from onboarding

Seeded by ${vars.owner} in mekhor's onboarding, regenerated with it. What people learn later is in
\`learned/\` beside this file (added through \`/${vars.prefix}-core:learn\`). Use both per
\`resources/mechanisms/knowledge.md\`: a strong first hypothesis, confirmed against the code.

## Repos and who owns them

${table(["Repo", "Kind", "Language", "Owner", "What it does"], repos.map((r) => [r.name || r.path, r.kind || "service", [].concat(r.stack || []).join(", "), r.owner, r.description]))}
## Where work usually lands

${routing.length ? table(["When a ticket mentions", "It's usually", "Note"], routing.map((r) => [r.signal, r.repo, r.note || ""])) : "_No hints yet. Skills propose them as they learn; maintainers review them._\n"}`;
}

// ------------------------------------------------------------------ blueprint (how we build)
const REFERENCE_FOR = { service: "new services", frontend: "new frontends", worker: "new workers and jobs", library: "new libraries" };

function renderBlueprint(cfg, vars) {
  const bp = cfg.blueprint;
  const section = (level) => bp.rules.filter((r) => r.level === level)
    .map((r) => `### ${r.id}: ${r.title}${r.paths ? ` (files: ${r.paths.map((g) => `\`${g}\``).join(", ")})` : ""}\n\n${r.body}\n`).join("\n") || "_None._\n";
  return `# How ${vars.orgName} builds software

${vars.orgName}'s blueprint, set by ${vars.owner} in mekhor's onboarding. Every skill and the code
reviewer follow it. Cite a rule by its id (\`BP-API-1\`) when it shapes a decision or a finding.

## How to apply it

- **Must** rules apply to all code, new or existing. Breaking one is a must-fix.
- **Pattern** rules apply to **new code**: a new service, module, feature folder or file with nothing
  around it to follow. For a **change inside existing code**, the surrounding code's pattern wins,
  even where it differs from this blueprint; don't restructure existing code toward it unless the
  ticket asks. Mention the gap once, in the plan or as a \`consider\` finding.
- Order when sources disagree: the ticket or contract, then **must** rules, then the surrounding
  code, then **pattern** rules, then the stack's conventions, then the engineering principles.
- Nothing here names a language: apply each rule in the idiom of the language you're writing.

## Must (all code)

${section("must")}
## Patterns (new code)

${section("pattern")}
## Reference repos

${bp.references.length ? `When you build one of these, copy the reference's structure (folder layout, entry point, config, health,
logging, tests, Dockerfile, CI) before writing anything new. Adapt names and remove what doesn't apply;
don't copy its business logic.

${bp.references.map((r) => `- **${r.repo}**: the reference for ${REFERENCE_FOR[r.for] || r.for}${r.note ? `. Copy: ${r.note}` : ""}`).join("\n")}

To find a reference repo on this machine: the architecture map (\`map.mjs repos\`) or the workspace
folder in \`org.md\`; else ask the developer for its path. If it isn't cloned, say so and build from the
rules above instead. Never guess its contents.
` : "_None set. New code follows the rules above and the stack's conventions._\n"}`;
}

// The short version injected on every edit: must rules in full, patterns as one-line reminders.
function blueprintRule(rules, vars, globs) {
  const must = rules.filter((r) => r.level === "must");
  const pattern = rules.filter((r) => r.level === "pattern");
  return [`---`, `paths:`, globs, `---`, ``, `# ${vars.orgName} blueprint`, ``,
    `Full text and how to apply it: \`resources/blueprint.md\` in the ${vars.prefix}-core plugin.`, ``,
    ...(must.length ? [`## Must (all code)`, ``, ...must.map((r) => `- **${r.id}** ${r.title}: ${r.body}`), ``] : []),
    ...(pattern.length ? [`## Patterns (new code only; existing code follows its surroundings)`, ``, ...pattern.map((r) => `- **${r.id}** ${r.title}`), ``] : []),
  ].join("\n");
}

// The conventions rule for a stack without a hand-written pack: the catalogue's starter idioms, the
// tooling the org chose, and the admin's own notes. A language nobody described still gets a useful rule.
function genericStackRule(info, cfg, vars) {
  const tooling = Object.entries((cfg.stackOptions || {})[info.id] || {}).filter(([, v]) => v && v !== "none");
  const conventions = [...(info.conventions || [])];
  return [
    "---", "paths:", ...info.files.map((g) => `  - "${g}"`), "---", "",
    `# ${info.label} conventions (${vars.orgName})`, "",
    `Write idiomatic ${info.label}: follow the language's established style guide and the conventions of`,
    "the framework in use, and match the surrounding code in this repo first. The engineering principles",
    `(core plugin) apply on top; ${vars.orgName}'s decisions are in \`resources/org.md\`.`, "",
    ...(tooling.length ? [`## ${vars.orgName}'s standard tooling`, "", ...tooling.map(([k, v]) => `- ${k}: \`${v}\``), "",
      "Use these for new code. In an existing repo, its own build files and dependencies win.", ""] : []),
    ...(conventions.length ? ["## Idioms", "", ...conventions.map((c) => `- ${c}`), ""] : []),
    ...(info.notes ? [`## ${vars.orgName}'s notes`, "", info.notes.trim(), ""] : []),
  ].join("\n");
}

function ruleFile(rule) {
  return `---\npaths:\n${rule.paths.map((p) => `  - "${p}"`).join("\n")}\n---\n\n# ${rule.title || rule.name}\n\n${rule.body.trim()}\n`;
}

// ------------------------------------------------------------------ manifests
const PLUGIN_TEXT = {
  core: (o) => `${o.orgName}'s engineering workflow for every repo: ticket to plan to test-first build to review to PR, an architecture map of ${o.orgName}'s codebase, and safety hooks.`,
  docs: (o) => `${o.orgName}'s product and documentation workflows: BRDs, FRDs, technical plans, tech docs and release notes, filed where ${o.orgName} tracks work.`,
};

function pluginManifest(cfg, p, vars, extraDeps = []) {
  const description = PLUGIN_TEXT[p.short]?.(vars) || `${vars.orgName}'s ${stackInfo(p.short, cfg.customStacks).label} conventions: rules that inject on edit, plus format and verify hooks.`;
  return {
    name: p.name,
    description,
    version: cfg.org.version || "0.1.0",
    author: { name: vars.owner },
    repository: vars.repoUrl,
    keywords: [vars.prefix, p.short, "workflow", "mekhor"],
    ...(p.short !== "core" ? { dependencies: [{ name: `${vars.prefix}-core` }] } : extraDeps.length ? { dependencies: extraDeps.map((name) => ({ name })) } : {}),
  };
}

function marketplaceManifest(cfg, plugins, vars, community = []) {
  return {
    name: vars.marketplace,
    owner: { name: vars.owner },
    metadata: { description: `${vars.orgName}'s Claude Code plugins, generated with mekhor ${FRAMEWORK_VERSION}`, version: cfg.org.version || "0.1.0" },
    plugins: plugins.map((p) => ({
      name: p.name,
      source: `./plugins/${p.name}`,
      description: pluginManifest(cfg, p, vars).description,
      version: cfg.org.version || "0.1.0",
    })).concat(community.map((c) => ({ name: c.source, source: `./plugins/${c.source}`, description: c.description, version: cfg.org.version || "0.1.0" }))),
  };
}

// ------------------------------------------------------------------ org documents
function orgRuntimeConfig(cfg) {
  return {
    org: { name: cfg.org.name, prefix: cfg.org.prefix },
    tracker: cfg.tracker,
    scm: { host: cfg.scm.host, defaultBranch: cfg.scm.defaultBranch || "main", branchPattern: cfg.scm.branchPattern || "feature/{id}-{slug}", org: cfg.scm.org || null, prTemplate: cfg.scm.prTemplate || null },
    stacks: cfg.stacks || [],
    stackOptions: cfg.stackOptions || {},
    autonomy: autonomyOf(cfg),
    enforcement: cfg.enforcement || "strict",
    docs: cfg.docs || { dir: "docs", publish: "file" },
    environments: cfg.environments || [],
    links: cfg.links || [],
  };
}

export function autonomyOf(cfg) {
  const au = { requirements: "draft", build: "gated", review: "repair", pr: "ready", trackerWrites: "ask", ...(cfg.autonomy || {}) };
  if (au.build !== "gated") delete au.review; // only implement-ticket's build hands work over
  return au;
}

const AUTONOMY_TEXT = {
  requirements: { draft: "Claude interviews and drafts requirement documents; people file them.", file: "Claude drafts requirement documents and, after the person approves the draft, files them in the tracker." },
  build: { explain: "Claude explains tickets and investigates bugs. It does not write implementation code unless the person explicitly asks in the session.", plan: "Claude writes implementation plans; developers write the code. `implement-ticket` always runs as `--plan-only`.", gated: "Claude plans, waits at one approval gate, then builds test-first and verifies. It never commits or pushes on its own." },
  review: { verify: "After the build, Claude runs the verify commands and hands over. The developer runs the `code-reviewer` agent before opening a PR.", report: "After the build and a green verify, the `code-reviewer` agent reviews the change once and Claude reports its findings **without fixing them**. The developer decides what to fix.", repair: "After the build and a green verify, the `code-reviewer` agent reviews the change; Claude fixes **must-fix** findings, re-verifies and re-reviews, **up to 3 rounds**, then hands over. It stops early and asks when it goes in circles." },
  pr: { none: "Developers open pull requests themselves. Don't open one.", draft: "After review and a green verify, Claude may open pull requests as **drafts** (with the person's go-ahead).", ready: "After review and a green verify, Claude may open ready pull requests (with the person's go-ahead) and work through review comments." },
  trackerWrites: { never: "**Never** write to the tracker: no comments, status moves or new tickets. Print what you would write instead.", ask: "Show the exact text or transition and **ask before every tracker write**.", auto: "Routine writes (moving a ticket to In Progress or In Review, linking a PR) happen automatically. New tickets and comments still need approval." },
};

function workspaceConfig(cfg) {
  const ws = cfg.workspace || {};
  return {
    version: 1,
    name: cfg.org.name,
    graph: ".mekhor/graph.json",
    repos: ws.repos || [],
    packs: ws.packs || ["http-routes", "url-env", "sql-tables"],
    patterns: ws.patterns || [],
    edges: ws.edges || [],
    ignore: ws.ignore || [],
  };
}

function table(head, rows) {
  if (!rows.length) return "_None configured._\n";
  return `| ${head.join(" | ")} |\n|${head.map(() => "---").join("|")}|\n` + rows.map((r) => `| ${r.map((c) => String(c ?? "").replace(/\|/g, "\\|")).join(" | ")} |`).join("\n") + "\n";
}

function renderOrgDoc(cfg, vars) {
  const t = cfg.tracker;
  const trackerLine = {
    github: `GitHub Issues${t.repo ? ` in \`${t.repo}\`` : " in each repo"}`,
    jira: `Jira at \`${t.site || "<site>.atlassian.net"}\``,
    linear: `Linear${t.workspace ? ` workspace \`${t.workspace}\`` : ""}`,
    none: "no tracker (people paste ticket text)",
  }[t.type];
  const ws = cfg.workspace || {};
  const so = cfg.stackOptions || {};
  return `# ${vars.orgName}: org context

Generated by mekhor from \`mekhor.org.json\`. Skills read this file for ${vars.orgName}'s
conventions. To change it, edit the org profile and regenerate; don't edit this copy.

${cfg.org.help ? `Questions about these plugins: ${cfg.org.help}.

` : ""}## How far Claude goes on its own

These are ${vars.orgName}'s decisions. Every skill follows them, and they override a skill's
defaults. When the person in the session asks for more than this allows, say what the org setting
is and ask them to confirm.

${Object.entries(autonomyOf(cfg)).map(([k, v]) => `- **${k}: ${v}**. ${AUTONOMY_TEXT[k]?.[v] || ""}`).join("\n")}
- **enforcement: ${cfg.enforcement || "strict"}**. ${cfg.enforcement === "advise" ? "Conventions are advice; nothing blocks." : "Lint and leftover checks block finishing until fixed."}
${cfg.blueprint ? `
## How we build

${vars.orgName}'s blueprint is in \`resources/blueprint.md\`: ${cfg.blueprint.rules.length} rules (must rules apply to
all code; pattern rules to new code)${cfg.blueprint.references.length ? ` and reference repos (${cfg.blueprint.references.map((r) => r.repo).join(", ")})` : ""}. Read it
before planning or reviewing code.
` : ""}
## Work tracking

Tracker: ${trackerLine}.

${t.type === "jira" || t.type === "linear" ? table(["Key", "Name", "Scope"], (t.projects || []).map((p) => [p.key, p.name, p.scope])) : ""}
${(t.projects || []).length > 1 ? "**More than one project is listed: ask which one a ticket belongs to before creating or moving it.**\n" : ""}
## Code

- Host: ${vars.scmHost}${cfg.scm.org ? ` (org/group \`${cfg.scm.org}\`)` : ""}
- Default branch: \`${vars.defaultBranch}\` (re-detect per repo from \`origin/HEAD\`; some repos differ)
- Branch names: \`${vars.branchPattern}\`
- Merge policy: ${cfg.scm.mergePolicy || "not specified"}
${cfg.scm.prTemplate ? `- PR description template:\n\n\`\`\`markdown\n${cfg.scm.prTemplate.trim()}\n\`\`\`\n` : ""}
## Tech stacks

${table(["Stack", "Tooling"], (cfg.stacks || []).map((s) => [stackInfo(s, cfg.customStacks).label, Object.entries(so[s] || {}).map(([k, v]) => `${k}: ${v}`).join(", ")]))}
## Repos

${table(["Repo", "Kind", "Stack", "Owner", "What it does"], (ws.repos || []).map((r) => [r.name || r.path, r.kind || "service", [].concat(r.stack || []).join(", "), r.owner, r.description]))}
## Environments

${table(["Name", "URL", "Notes"], (cfg.environments || []).map((e) => [e.name, e.url, e.notes]))}
## Links

${(cfg.links || []).length ? cfg.links.map((l) => `- [${l.label}](${l.url})`).join("\n") + "\n" : "_None configured._\n"}
${cfg.architecture?.overview ? `## Architecture overview

${cfg.architecture.overview.trim()}

` : ""}${cfg.notes ? `## Notes from ${vars.orgName}\n\n${cfg.notes.trim()}\n` : ""}`;
}

function renderStackDoc(cfg, stack) {
  const info = stackInfo(stack, cfg.customStacks);
  const o = (cfg.stackOptions || {})[stack] || {};
  const lines = Object.entries(o).map(([k, v]) => `- ${k}: \`${v}\``).join("\n") || "- (no standard set: detect from the repo, and follow what it already uses)";
  return `# ${info.label} at ${cfg.org.name}\n\nThe tooling ${cfg.org.name} standardised on. Hooks and skills prefer these; a repo's own config\n(its build files, lockfiles, linter and formatter config, .editorconfig) wins where it says otherwise.\n\n${lines}\n${info.notes ? `\n## ${cfg.org.name}'s notes\n\n${info.notes.trim()}\n` : ""}`;
}

function thirdPartyNotices(community, vars) {
  const out = ["# Third-party notices", "",
    `${vars.orgName}'s plugins include the following open-source skills, chosen during setup and reviewed by mekhor. Each is an unmodified copy of the author's work at the commit shown, distributed under the author's licence. The full licence text is in each plugin folder.`, ""];
  for (const c of community) {
    out.push(`## ${c.source}`, "",
      `- Author: ${c.author}`, `- Source: ${c.repo}`, `- Version: commit ${c.commit}`, `- Licence: ${c.licence}`,
      `- Included: ${c.skills.join(", ")}`, `- Changes: none (unmodified copy)`, `- Location: plugins/${c.source}/`, "");
  }
  return out.join("\n");
}

function renderReadme(cfg, plugins, vars, catalog, community = []) {
  const rows = plugins.map((p) => {
    const skills = p.modules.filter((m) => m.startsWith("skill-")).map((m) => `\`/${p.name}:${m.slice(6)}\``);
    const stack = (cfg.stacks || []).includes(p.short) ? `${stackInfo(p.short, cfg.customStacks).label} conventions, format and check hooks` : null;
    return [`**${p.name}**`, skills.join(", ") || stack || "rules and hooks"];
  });
  return `# ${vars.orgName} Claude Code plugins

${vars.orgName}'s marketplace of Claude Code plugins, generated with [mekhor](https://github.com/mekhor-ai/codify).

${table(["Plugin", "What you get"], rows)}${community.length ? `\nAlso included, and installed automatically with \`${vars.prefix}-core\`: ${community.map((c) => `**${c.source}** (by ${c.author}, ${c.licence})`).join(", ")}. These are reviewed open-source skills ${vars.orgName} chose; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).\n` : ""}
## Install

\`\`\`bash
claude plugin marketplace add ${vars.repoUrl}
claude plugin install ${vars.prefix}-core@${vars.marketplace}
${plugins.filter((p) => p.short !== "core").map((p) => `claude plugin install ${p.name}@${vars.marketplace}`).join("\n")}
\`\`\`

Install the stack plugin for the code you work in; \`${vars.prefix}-core\` comes with it. In the
Claude desktop app: Settings → Plugins → Add marketplace, paste the URL, then install.

Then, in each repo: \`/${vars.prefix}-core:setup\`. **New here? Read [GETTING-STARTED.md](GETTING-STARTED.md):** what each
plugin does, what to install for your role, and the first commands to try. What changed in each
version is in [CHANGELOG.md](CHANGELOG.md).

### Requirements

- Claude Code, git, and the CLI for your code host (${{ github: "`gh`", gitlab: "`glab`", "azure-devops": "`az` with the devops extension", other: "none" }[cfg.scm.host]}).
- Python 3.8+ for the hooks (they skip themselves without it). Node 18+ for the architecture map.
${cfg.tracker.type === "jira" ? "- The Atlassian connector in Claude (or `acli`) for Jira.\n" : cfg.tracker.type === "linear" ? "- The Linear connector in Claude for Linear.\n" : ""}
No symlinks are used, so Windows needs no extra setup.
`;
}

function renderMaintainerDoc(cfg, vars) {
  return `# Maintaining ${vars.marketplace}

This marketplace is **generated** by mekhor from \`mekhor.answers.json\` (the onboarding answers)
and \`mekhor.org.json\` (the profile decided from them). To change it:

1. In Claude Code with the mekhor plugin: \`/mekhor:onboard mekhor.answers.json\`, or the dashboard
   (\`/mekhor:onboard --dashboard\`), and generate into this folder again.
2. mekhor raises the version itself (minor when plugins or skills are added or removed, patch for
   anything else) and adds an entry to \`CHANGELOG.md\`. Review the diff and push.
3. Teammates run \`claude plugin marketplace update ${vars.marketplace}\` and start a new session.

Regenerating keeps generated files that were edited by hand and lists them
(\`.mekhor-generated.json\` holds their hashes). Files that are no longer generated (a removed skill,
say) are deleted, unless they were edited by hand. Prefer org rules in the onboarding's "Your own
rules" over hand edits, so they survive regeneration.
${cfg.modules?.includes("architecture-map") ? `
## The architecture map snapshot

\`plugins/${vars.prefix}-core/resources/map/snapshot.json\` is the org-wide map: every repo's services,
endpoints, events, tables and who calls whom, as of when it was published. It lets people see the
whole system without cloning every repo; whatever they have cloned is scanned live on their machine
and overrides the snapshot for those repos. mekhor never deletes or rewrites it except by publishing.

Refresh it whenever the system changes shape (new services, new contracts), from a folder that holds
every repo:

\`\`\`bash
node plugins/${vars.prefix}-core/resources/map/map.mjs publish .     # run from this repo, with the repos cloned beside it
\`\`\`

or from the repos' folder: \`node <this repo>/plugins/${vars.prefix}-core/resources/map/map.mjs publish <this repo>\`.
In CI: a scheduled job that clones every repo into one folder, runs that command and opens a pull
request with the new snapshot. It lists file paths and contract names, so keep this repo as private
as the code.
` : ""}${cfg.blueprint ? `
## Knowledge and the blueprint

- The blueprint (how ${vars.orgName} builds) comes from the onboarding's "How we build" section;
  change it there and regenerate.
- \`plugins/${vars.prefix}-core/resources/knowledge/learned/\` holds what people learned in real work
  (proposed by the \`learn\` skill as pull requests). Review them like code; mekhor never touches them.
` : ""}`;
}

// ------------------------------------------------------------------ write
const sha = (data) => createHash("sha256").update(data).digest("hex").slice(0, 16);
export { sha as fileHash }; // verify.mjs compares the files on disk with these hashes

export function readPrevious(outDir) {
  const out = resolve(outDir);
  const read = (f) => { try { return JSON.parse(readFileSync(join(out, f), "utf8")); } catch { return null; } };
  return { marker: read(MARKER), profile: read("mekhor.org.json") };
}

// Writes the plan. A file whose content differs from what mekhor last wrote was edited by hand: it is
// kept (unless force). A file mekhor wrote before that the plan no longer contains is deleted, unless
// it was edited by hand.
export function write(result, outDir, { force = false, dryRun = false } = {}) {
  const out = resolve(outDir);
  const markerPath = join(out, MARKER);
  const previous = existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, "utf8")) : null;
  if (!previous && existsSync(out) && readdirSync(out).filter((f) => f !== ".git").length && !force) {
    throw new Error(`${out} is not empty and was not generated by mekhor. Choose an empty folder, or pass --force.`);
  }
  const report = { created: [], updated: [], unchanged: [], keptEdited: [], removed: [], keptRemoved: [] };
  const hashes = {};
  for (const [rel, data] of result.files) {
    const dest = join(out, rel);
    const want = sha(data);
    hashes[rel] = want;
    if (!existsSync(dest)) { report.created.push(rel); if (!dryRun) { mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, data); } continue; }
    const have = sha(readFileSync(dest));
    if (have === want) { report.unchanged.push(rel); continue; }
    const editedByHand = previous?.files?.[rel] && previous.files[rel] !== have;
    if (editedByHand && !force) { report.keptEdited.push(rel); hashes[rel] = previous.files[rel]; continue; }
    report.updated.push(rel);
    if (!dryRun) writeFileSync(dest, data);
  }
  for (const [rel, recorded] of Object.entries(previous?.files || {})) {
    if (result.files.has(rel)) continue;
    const dest = join(out, rel);
    if (!existsSync(dest)) continue;
    if (sha(readFileSync(dest)) === recorded || force) { report.removed.push(rel); if (!dryRun) unlinkSync(dest); }
    else report.keptRemoved.push(rel);
  }
  if (!dryRun) {
    writeFileSync(markerPath, JSON.stringify({ framework: FRAMEWORK_VERSION, version: result.version, generatedAt: new Date().toISOString(), modules: result.modules, files: hashes }, null, 2) + "\n");
    removeEmptyDirs(join(out, "plugins"));
  }
  return report;
}

function removeEmptyDirs(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) removeEmptyDirs(join(dir, e.name));
  if (!readdirSync(dir).length) rmdirSync(dir);
}

// ------------------------------------------------------------------ generate: versioning and what changed
export function bumpVersion(version, kind) {
  const [maj, min, pat] = String(version || "0.1.0").split(".").map((n) => parseInt(n, 10) || 0);
  return kind === "minor" ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`;
}

const SETTINGS = {
  "org.name": "Organisation name", "org.repoUrl": "Marketplace repo", roles: "Who uses it",
  "autonomy.requirements": "Requirements and docs", "autonomy.build": "Building features and fixes", "autonomy.review": "Before handing work over", "autonomy.pr": "Pull requests", "autonomy.trackerWrites": "Writing to the tracker",
  enforcement: "Convention enforcement", "tracker.type": "Tracker", "tracker.site": "Jira site", "tracker.projects": "Tracker projects",
  "scm.host": "Code host", "scm.defaultBranch": "Default branch", "scm.branchPattern": "Branch naming", "scm.mergePolicy": "Merge policy", "scm.prTemplate": "PR template",
  stacks: "Stacks", stackOptions: "Standard tooling", "conventions.rules": "Your own rules", "architecture.overview": "Architecture overview",
  "workspace.repos": "Repos", "workspace.packs": "Architecture patterns", "workspace.patterns": "Custom patterns", "workspace.edges": "Declared links",
  links: "Links", environments: "Environments", connectors: "Connectors", community: "Suggested community skills", "docs.dir": "Docs folder", herdr: "Herdr workspace", blueprint: "How we build (blueprint)",
};
const getPath = (o, path) => path.split(".").reduce((v, k) => (v == null ? v : v[k]), o);
const short = (v) => (v == null || v === "" ? "not set" : Array.isArray(v) ? v.join(", ") || "none" : String(v));

export function describeChanges(before, after, catalog = loadCatalog()) {
  if (!before) return { added: [], removed: [], settings: [] };
  const label = (id) => catalog[id]?.label || id;
  const visible = (m) => catalog[m] && !catalog[m].auto;
  const prevModules = new Set((before.modulesUsed || []).filter(visible));
  const nextModules = new Set((after.modulesUsed || []).filter(visible));
  const added = [...nextModules].filter((m) => !prevModules.has(m)).map(label);
  const removed = [...prevModules].filter((m) => !nextModules.has(m)).map(label);
  const settings = [];
  for (const [path, name] of Object.entries(SETTINGS)) {
    const a = getPath(before?.profile, path), b = getPath(after.profile, path);
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    const simple = (x) => (x == null || typeof x !== "object" || (Array.isArray(x) && x.every((y) => typeof y === "string"))) && short(x).length <= 60 && !/\n/.test(short(x));
    settings.push(simple(a) && simple(b) ? `${name}: ${short(a)} → ${short(b)}` : `${name} updated`);
  }
  return { added, removed, settings };
}

function changelogEntry(version, summary, first, plugins) {
  const date = new Date().toISOString().slice(0, 10);
  const lines = [`## ${version} (${date})`, ""];
  if (first) lines.push(`- First generated setup: ${plugins.join(", ")}.`);
  for (const a of summary.added) lines.push(`- Added: ${a}`);
  for (const r of summary.removed) lines.push(`- Removed: ${r}`);
  for (const s of summary.settings) lines.push(`- Changed: ${s}`);
  if (!first && !summary.added.length && !summary.removed.length && !summary.settings.length) lines.push("- Regenerated with an updated mekhor (no answer changes).");
  return lines.join("\n") + "\n";
}

// Plans, versions and writes an org's marketplace. On a regeneration that changes anything, the
// version goes up (minor when plugins or skills were added or removed, patch otherwise) and
// CHANGELOG.md gets an entry.
// verify: after writing, read the result back and check it against the admin's choices
// (verify.mjs). Every real generation (CLI, dashboard) passes it; tests leave it off for speed.
export async function generateAndVerify(profile, outDir, { answers = null, ...opts } = {}) {
  const g = generate(profile, outDir, opts);
  if (g.errors.length || opts.dryRun) return g;
  const snapshot = publishSnapshot(profile, outDir);
  const { verifyGenerated } = await import("./verify.mjs");
  return { ...g, snapshot, verify: verifyGenerated(outDir, { answers }) };
}

// The org-wide map snapshot, published at Generate when the admin chose to share it and the repos are
// on this machine: the generated plugin's own map.mjs builds from the workspace folder and writes
// snapshot.json into the marketplace. Never fails the generation; it reports why it was skipped.
export function publishSnapshot(profile, outDir) {
  const ws = profile.workspace || {};
  const mapJs = join(resolve(outDir), "plugins", `${profile.org.prefix}-core`, "resources", "map", "map.mjs");
  if (!existsSync(mapJs)) return null; // no architecture map in this setup
  if (!ws.publish) return { published: false, reason: "you chose not to share a map snapshot" };
  if (!ws.root) return { published: false, reason: "no workspace folder given in Codebase and architecture" };
  const home = process.env.HOME || process.env.USERPROFILE || "";
  const root = resolve(String(ws.root).replace(/^~(?=$|[\\/])/, home));
  if (!existsSync(root)) return { published: false, reason: `the workspace folder ${root} isn't on this machine` };
  const r = spawnSync(process.execPath, [mapJs, "publish", resolve(outDir)], { cwd: root, encoding: "utf8", timeout: 10 * 60 * 1000, env: { ...process.env, MEKHOR_WORKSPACE: "" } });
  if (r.status !== 0) return { published: false, reason: ((r.stderr || r.stdout || String(r.error || "")).trim().split("\n").pop() || "the map build failed").slice(0, 300) };
  const m = /Published the snapshot \((\d+) repos, (\d+) facts\)/.exec(r.stdout || "");
  return { published: true, repos: Number(m?.[1] || 0), facts: Number(m?.[2] || 0), root };
}

export function generate(profile, outDir, { force = false, dryRun = false } = {}) {
  const prev = readPrevious(outDir);
  const prevVersion = prev.marker?.version || prev.profile?.org?.version || null;
  const withVersion = (v) => ({ ...profile, org: { ...profile.org, version: v } });
  let version = prevVersion || profile.org.version || "0.1.0";
  let result = plan(withVersion(version));
  if (result.errors.length) return { errors: result.errors };

  let bump = null;
  if (prev.marker) {
    const probe = write(result, outDir, { force, dryRun: true });
    const changed = probe.created.length + probe.updated.length + probe.removed.length;
    if (changed) {
      const sameModules = JSON.stringify([...(prev.marker.modules || [])].sort()) === JSON.stringify([...result.modules].sort());
      bump = sameModules ? "patch" : "minor";
      version = bumpVersion(prevVersion, bump);
      result = plan(withVersion(version));
    }
  }
  const report = write(result, outDir, { force, dryRun });
  const summary = describeChanges(prev.marker ? { profile: prev.profile, modulesUsed: prev.marker.modules } : null, { profile: withVersion(version), modulesUsed: result.modules });
  const first = !prev.marker;
  if (!dryRun && (first || bump)) {
    const path = join(resolve(outDir), "CHANGELOG.md");
    const existing = existsSync(path) ? readFileSync(path, "utf8").replace(/^# Changelog\n+/, "") : "";
    writeFileSync(path, `# Changelog\n\n${changelogEntry(version, summary, first, result.plugins.map((p) => p.name))}\n${existing}`);
  }
  return { errors: [], result, report, version, previousVersion: prevVersion, bump, first, summary };
}

// ------------------------------------------------------------------ CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const pos = args.filter((a) => !a.startsWith("--"));
  if (pos.length < 2) {
    console.error("Usage: node generator/generate.mjs <org.json> <out-dir> [--dry-run] [--force]");
    process.exit(2);
  }
  try {
    const g = generate(JSON.parse(readFileSync(pos[0], "utf8")), pos[1], { force: args.includes("--force"), dryRun: args.includes("--dry-run") });
    if (g.errors.length) { console.error("The org profile has problems:\n  - " + g.errors.join("\n  - ")); process.exit(1); }
    console.log(`${args.includes("--dry-run") ? "[dry run] " : ""}${g.result.plugins.map((p) => p.name).join(", ")} at version ${g.version}`);
    for (const [k, v] of Object.entries(g.report)) if (v.length) console.log(`${k}: ${v.length}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
