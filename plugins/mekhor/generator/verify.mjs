// The workflow check: after a generation, read the org's marketplace back from disk and confirm it
// does what the admin chose. It runs at the end of every real generation (CLI, dashboard, chat
// onboarding) and on demand: node generator/cli.mjs verify <out-dir>.
//
// The expectations here are written from the admin's choices on purpose, NOT from RULES in
// questionnaire.mjs: if a rule or a template drifts away from what a choice promises, this catches it.
// Three kinds of check:
//   choices    each onboarding choice is reflected in the files (skills present or absent, org.md)
//   structure  manifests agree, hooks point at real scripts, nothing left unrendered
//   live       the guard hooks really block (through bash + Python), and `claude plugin validate`
// Status per check: pass | fail | warn (works, but the admin should know) | skip (can't check here).

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileHash as sha } from "./generate.mjs";
import { stackInfo } from "./stacks.mjs";

const PLACEHOLDER = /\{\{(prefix|orgName|owner|marketplace|repoUrl|trackerType|scmHost|defaultBranch|branchPattern)\}\}/;
const TEXT = /\.(md|json|py|sh|mjs|js|txt|yml|yaml|toml)$/;

export function verifyGenerated(outDir, { answers = null, live = true } = {}) {
  const out = resolve(outDir);
  const checks = [];
  const add = (group, name, ok, detail = "", level = "fail") =>
    checks.push({ group, name, status: ok === null ? "skip" : ok ? "pass" : level, detail });

  const readJson = (rel) => { try { return JSON.parse(readFileSync(join(out, rel), "utf8")); } catch { return null; } };
  const readText = (rel) => { try { return readFileSync(join(out, rel), "utf8"); } catch { return null; } };
  const exists = (rel) => existsSync(join(out, rel));

  const profile = readJson("mekhor.org.json");
  if (!profile) {
    add("structure", "The org profile (mekhor.org.json) is in the generated folder", false, `not found in ${out}`);
    return summarise(checks);
  }
  const p = profile.org.prefix;
  const core = `plugins/${p}-core`;
  const au = { requirements: "draft", build: "gated", review: "repair", pr: "ready", trackerWrites: "ask", ...(profile.autonomy || {}) };
  if (au.build !== "gated") delete au.review;
  const roles = new Set(profile.roles || []);
  const dev = roles.has("developers");
  const org = readText(`${core}/resources/org.md`) || "";
  const orgJson = readJson(`${core}/resources/org.json`) || {};
  const skill = (plugin, name) => exists(`plugins/${p}-${plugin}/skills/${name}/SKILL.md`);
  const says = (re) => re.test(org);

  // ------------------------------------------------------------ choices
  const C = "choices";
  add(C, "Core plugin and org context exist", exists(`${core}/.claude-plugin/plugin.json`) && Boolean(org), `${core}/resources/org.md`);
  for (const [k, v] of Object.entries(au)) {
    add(C, `org.md states "${k}: ${v}"`, says(new RegExp(`\\*\\*${k}: ${v}\\*\\*`)));
  }
  if (!("review" in au)) add(C, "org.md has no review setting (only applies when Claude builds)", !says(/\*\*review: /));

  if (dev) {
    const buildSkill = au.build !== "explain";
    add(C, `Build = ${au.build}: implement-ticket ${buildSkill ? "included" : "left out"}`, skill("core", "implement-ticket") === buildSkill);
    if (au.build === "plan") add(C, "Build = plan: org.md tells implement-ticket to stop at the plan", says(/--plan-only/));
    if (au.build === "gated") {
      const it = readText(`${core}/skills/implement-ticket/SKILL.md`) || "";
      add(C, "Build after approval: implement-ticket waits at an approval gate", /## 8\. Gate/.test(it) && /No implementation before approval/.test(it));
      add(C, `Review = ${au.review}: implement-ticket has the review step`, /## 11\. Review and repair/.test(it) && /Maximum 3 rounds/.test(it));
      add(C, `Review = ${au.review}: the code-reviewer agent and its ledger ship`, exists(`${core}/agents/code-reviewer.md`) && exists(`${core}/resources/review-ledger.md`));
    }
    add(C, `PRs = ${au.pr}: pr-open ${au.pr === "none" ? "left out" : "included"}`, skill("core", "pr-open") === (au.pr !== "none"));
    add(C, `PRs = ${au.pr}: pr-address ${au.pr === "ready" ? "included" : "left out"}`, skill("core", "pr-address") === (au.pr === "ready"));
    add(C, "Developers: the code reviewer agent ships", exists(`${core}/agents/code-reviewer.md`));
    add(C, "Developers: the coding-discipline rule ships", exists(`${core}/rules/coding-discipline.md`));
  } else {
    add(C, "No developers: no build or PR skills", !skill("core", "implement-ticket") && !skill("core", "pr-open") && !skill("core", "pr-address"));
  }

  if (answers) {
    const arts = new Set([].concat(answers.artifacts || []));
    const want = { brd: ["business requirements (BRD)", "create-brd"], frd: ["functional requirements (FRD)", "create-frd"], release_notes: ["release notes", "release-note"], tech_docs: ["technical docs", "write-tech-doc"] };
    for (const [a, [label, name]] of Object.entries(want)) if (arts.has(a)) add(C, `You write ${label}: ${name} included`, skill("docs", name));
    const mapWanted = answers.repoShape !== "single" || roles.has("architects");
    add(C, `Code layout "${answers.repoShape}": architecture map ${mapWanted ? "included" : "left out"}`, exists(`${core}/resources/map/map.mjs`) === mapWanted);
  }

  const t = profile.tracker || {};
  add(C, `Tracker = ${t.type}: org.json agrees`, orgJson.tracker?.type === t.type);
  for (const proj of t.projects || []) add(C, `Tracker project ${proj.key} is listed in org.md`, says(new RegExp(`\\| ${proj.key} \\|`)));
  const scm = profile.scm || {};
  add(C, "Default branch and branch pattern match your answers", (orgJson.scm?.defaultBranch || "main") === (scm.defaultBranch || "main") && (orgJson.scm?.branchPattern || "") === (scm.branchPattern || "feature/{id}-{slug}"));

  const principles = readText(`${core}/rules/engineering-principles.md`) || "";
  if (dev) add(C, "Engineering principles ship (every language)", Boolean(principles));
  for (const s of profile.stacks || []) {
    const sp = `plugins/${p}-${s}`;
    const info = stackInfo(s, profile.customStacks);
    add(C, `${info.label}: its plugin and rules ship`, exists(`${sp}/.claude-plugin/plugin.json`) && exists(`${sp}/rules`));
    if (dev) {
      const uncovered = info.files.filter((g) => !principles.includes(`"${g}"`));
      add(C, `${info.label}: the engineering principles cover its files`, uncovered.length === 0, uncovered.length ? `not covered: ${uncovered.join(", ")}` : info.files.join(", "));
    }
    if (info.notes) {
      const rules = existsSync(join(out, sp, "rules")) ? readdirSync(join(out, sp, "rules")).map((f) => readText(`${sp}/rules/${f}`) || "").join("\n") : "";
      add(C, `${info.label}: your conventions notes reach Claude`, rules.includes(info.notes.trim().slice(0, 60)));
    }
    const hooks = readJson(`${sp}/hooks/hooks.json`)?.hooks || {};
    const strict = (profile.enforcement || "strict") === "strict";
    add(C, `Enforcement = ${profile.enforcement || "strict"}: ${info.label} checks ${strict ? "block" : "don't block"} finishing`, Boolean(hooks.Stop) === strict, hooks.Stop ? "a Stop hook is wired" : "no Stop hook");
  }
  for (const r of profile.conventions?.rules || []) {
    const rules = readdirSync(join(out, core, "rules")).filter((f) => f.startsWith("org-"));
    add(C, `Your rule "${r.name || r.title || r.id || "custom"}" ships as a path-scoped rule`, rules.some((f) => (readText(`${core}/rules/${f}`) || "").includes(String(r.text || r.body || "").slice(0, 40))));
  }
  const mcp = readJson(`${core}/.mcp.json`)?.mcpServers || {};
  for (const c of profile.connectors || []) add(C, `Connector ${c} is configured`, Object.keys(mcp).some((k) => k.toLowerCase().includes(c.toLowerCase())));
  const market = readJson(".claude-plugin/marketplace.json") || { plugins: [] };
  const coreDeps = (readJson(`${core}/.claude-plugin/plugin.json`)?.dependencies || []).map((d) => d.name || d);
  for (const id of profile.community || []) {
    const listed = market.plugins.filter((m) => !m.name.startsWith(`${p}-`)).map((m) => m.name);
    add(C, `Community skill "${id}" is bundled and installed with core`, listed.length > 0 && listed.every((n) => coreDeps.includes(n)) && listed.every((n) => exists(`plugins/${n}`)), `bundled: ${listed.join(", ") || "none"}`);
  }
  add(C, `Herdr workspace ${profile.herdr?.enabled ? "included" : "left out"}`, exists("herdr") === Boolean(profile.herdr?.enabled));

  // ------------------------------------------------------------ knowledge (what code can't show)
  if (profile.modules?.includes("knowledge")) {
    const seeded = readText(`${core}/resources/knowledge/onboarding.md`) || "";
    add(C, "Org knowledge is seeded from your answers", Boolean(seeded) && exists(`${core}/resources/mechanisms/knowledge.md`));
    for (const r of profile.workspace?.repos || []) {
      const name = r.name || r.path;
      add(C, `Knowledge knows ${name}${r.owner ? ` (owner ${r.owner})` : ""}`, seeded.includes(`| ${name} |`) && (!r.owner || seeded.includes(r.owner)));
    }
    for (const h of profile.knowledge?.routing || []) add(C, `Routing hint "${h.signal}" → ${h.repo}`, seeded.includes(h.signal) && seeded.includes(`| ${h.repo} |`));
    const declared = new Set((profile.workspace?.repos || []).flatMap((r) => [r.name, r.path]).filter(Boolean));
    for (const h of profile.knowledge?.routing || []) if (declared.size && !declared.has(h.repo)) add(C, `Routing hint target ${h.repo} is one of your repos`, false, "not in your repo list: fix the name, or add the repo", "warn");
    const readers = ["investigate-bug", "explain-ticket", "implement-ticket"].filter((s) => skill("core", s));
    const unread = readers.filter((s) => !(readText(`${core}/skills/${s}/SKILL.md`) || "").includes("mechanisms/knowledge.md"));
    add(C, "Skills read and propose knowledge", unread.length === 0, unread.length ? `not wired: ${unread.join(", ")}` : readers.join(", "));
    if (profile.modules.includes("skill-learn")) add(C, "learn shares knowledge through reviewed pull requests", skill("core", "learn"));
  }

  // ------------------------------------------------------------ architecture map snapshot
  if (exists(`${core}/resources/map/map.mjs`)) {
    const ws = profile.workspace || {};
    const home = process.env.HOME || process.env.USERPROFILE || "";
    const root = ws.root ? resolve(String(ws.root).replace(/^~(?=$|[\\/])/, home)) : null;
    const snap = readJson(`${core}/resources/map/snapshot.json`);
    if (!ws.publish) add(C, "Map snapshot not shared (your choice)", !snap || null, snap ? "a snapshot from earlier is still in the repo" : "", "warn");
    else if (!root || !existsSync(root)) add(C, "Map snapshot shared with everyone", snap ? true : null, snap ? `${snap.repos?.length} repos, published ${String(snap.snapshot?.publishedAt || "").slice(0, 10)}` : "the workspace folder isn't on this machine; publish from a machine that has the repos");
    else add(C, "Map snapshot shared with everyone", Boolean(snap?.repos?.length), snap ? `${snap.repos.length} repos, ${snap.facts?.length || 0} facts` : "not published: see the generate output");
  }

  // ------------------------------------------------------------ blueprint (how we build)
  const bp = profile.blueprint;
  if (bp) {
    const B = "blueprint";
    const doc = readText(`${core}/resources/blueprint.md`) || "";
    const injected = readText(`${core}/rules/blueprint.md`) || "";
    add(B, "Your blueprint ships with core", Boolean(doc) && Boolean(injected));
    for (const r of bp.rules) {
      add(B, `${r.id} "${r.title}" is in the blueprint as ${r.level === "must" ? "a must rule (all code)" : "a pattern (new code)"}`,
        doc.includes(`### ${r.id}: `) && doc.indexOf(`### ${r.id}: `) > doc.indexOf(r.level === "must" ? "## Must" : "## Patterns") && doc.includes(r.body.slice(0, 50)));
      const where = r.paths ? readText(`${core}/rules/blueprint-${r.id.toLowerCase()}.md`) || "" : injected;
      if (r.level === "must") add(B, `${r.id} is shown to Claude on every matching edit`, where.includes(`**${r.id}**`) && where.includes(r.body.slice(0, 40)), r.paths ? `files: ${r.paths.join(", ")}` : "all source files");
    }
    const declared = new Set([].concat(answers?.["workspace.repos"] || profile.workspace?.repos || []).flatMap((x) => [x.name, x.path]).filter(Boolean));
    for (const ref of bp.references) {
      add(B, `Reference repo ${ref.repo} is in the blueprint`, doc.includes(`**${ref.repo}**`));
      if (declared.size) add(B, `Reference repo ${ref.repo} is one of your repos`, declared.has(ref.repo), declared.has(ref.repo) ? "" : "not in Codebase and architecture: the workflow can only copy a repo it can find, so add it there or fix the name", "warn");
    }
    const uses = (rel) => (readText(rel) || "").includes("resources/blueprint.md");
    add(B, "implement-ticket plans with the blueprint", skill("core", "implement-ticket") ? uses(`${core}/skills/implement-ticket/SKILL.md`) : null, skill("core", "implement-ticket") ? "" : "no implement-ticket (your build setting)");
    add(B, "The code reviewer checks against the blueprint", uses(`${core}/agents/code-reviewer.md`));
    const buildsCode = ["plan", "gated"].includes(au.build);
    add(B, `new-service ${buildsCode ? "starts services from the blueprint" : "left out (Explain only)"}`, buildsCode ? skill("core", "new-service") && uses(`${core}/skills/new-service/SKILL.md`) : !skill("core", "new-service"));
  }

  // ------------------------------------------------------------ structure
  const S = "structure";
  const pluginDirs = exists("plugins") ? readdirSync(join(out, "plugins")).filter((d) => statSync(join(out, "plugins", d)).isDirectory()) : [];
  const listed = market.plugins.map((m) => m.name);
  add(S, "The marketplace lists exactly the generated plugins", sameSet(listed, pluginDirs), `listed: ${listed.join(", ")}`);
  for (const d of pluginDirs) {
    const man = readJson(`plugins/${d}/.claude-plugin/plugin.json`);
    const deps = (man?.dependencies || []).map((x) => x.name || x);
    add(S, `${d}: manifest name matches, dependencies are in the marketplace`, man?.name === d && deps.every((n) => listed.includes(n)), deps.length ? `depends on ${deps.join(", ")}` : "");
    const hooks = readJson(`plugins/${d}/hooks/hooks.json`)?.hooks;
    if (hooks) {
      const scripts = Object.values(hooks).flat().flatMap((g) => g.hooks || []).map((h) => /run\.sh" (\S+)/.exec(h.command || "")?.[1]).filter(Boolean);
      const missing = scripts.filter((s) => !exists(`plugins/${d}/hooks/scripts/${s}`));
      add(S, `${d}: every hook points at a script that exists`, missing.length === 0 && exists(`plugins/${d}/hooks/run.sh`), missing.join(", "));
    }
  }
  const files = walk(join(out, "plugins")).map((f) => f.slice(out.length + 1).replace(/\\/g, "/"));
  const ownFiles = files.filter((f) => pluginDirs.some((d) => d.startsWith(`${p}-`) && f.startsWith(`plugins/${d}/`)));
  const unrendered = ownFiles.filter((f) => TEXT.test(f) && PLACEHOLDER.test(readText(f) || ""));
  add(S, "No template placeholders left unfilled", unrendered.length === 0, unrendered.slice(0, 5).join(", "));
  const badSkills = ownFiles.filter((f) => /\/(SKILL\.md|agents\/[^/]+\.md)$/.test(f)).filter((f) => !/^---\n[\s\S]*?\bname: \S[\s\S]*?\bdescription: \S[\s\S]*?\n---\n/.test(readText(f) || ""));
  add(S, "Every skill and agent has a name and description", badSkills.length === 0, badSkills.join(", "));
  const crlf = ownFiles.filter((f) => /\.(sh|py)$/.test(f) && (readText(f) || "").includes("\r\n"));
  add(S, "Hook scripts use LF line endings (CRLF breaks them in bash)", crlf.length === 0, crlf.join(", "));
  const marker = readJson(".mekhor-generated.json");
  const edited = Object.entries(marker?.files || {}).filter(([rel, h]) => exists(rel) && sha(readFileSync(join(out, rel))) !== h).map(([rel]) => rel);
  add(S, "Generated files match what mekhor wrote", marker ? edited.length === 0 : null, edited.length ? `edited by hand: ${edited.join(", ")}` : "", "warn");

  // ------------------------------------------------------------ live
  if (live) {
    const L = "live";
    const bash = spawnSync("bash", ["-c", "for py in python3 python py; do if command -v \"$py\" >/dev/null 2>&1 && \"$py\" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' >/dev/null 2>&1; then echo \"$py\"; exit 0; fi; done; exit 1"], { encoding: "utf8" });
    if (bash.error) add(L, "bash is available to run the hooks", false, "no bash on PATH: on Windows, Claude Code needs Git Bash, and the hooks won't run without it", "warn");
    else if (bash.status !== 0) add(L, "Python 3.8+ is available for the hooks", false, "no usable Python on this machine: the hooks fail open, so the guardrails do nothing here. Install Python 3.8+.", "warn");
    else {
      add(L, "Python 3.8+ is available for the hooks", true, bash.stdout.trim());
      const root = join(out, core);
      const hook = (script, input) => {
        const r = spawnSync("bash", [join(root, "hooks", "run.sh"), script], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_ROOT: root }, timeout: 15000 });
        try { return r.stdout ? JSON.parse(r.stdout) : null; } catch { return null; }
      };
      const denied = (r) => r?.hookSpecificOutput?.permissionDecision === "deny";
      if (exists(`${core}/hooks/scripts/guard_bash.py`)) {
        add(L, "The command guard blocks `git reset --hard`", denied(hook("guard_bash.py", { tool_input: { command: "git reset --hard" } })));
        add(L, "The command guard allows `git status`", !denied(hook("guard_bash.py", { tool_input: { command: "git status" } })));
      }
      if (exists(`${core}/hooks/scripts/guard_files.py`)) {
        add(L, "The file guard blocks edits to `.env`", denied(hook("guard_files.py", { tool_input: { file_path: "/repo/.env" } })));
        add(L, "The file guard allows normal source files", !denied(hook("guard_files.py", { tool_input: { file_path: "/repo/src/app.py" } })));
      }
    }
    // claude is an .exe on native installs; npm installs on Windows put a claude.cmd shim on PATH instead.
    let v = spawnSync("claude", ["plugin", "validate", out], { encoding: "utf8", timeout: 120000 });
    if (v.error && process.platform === "win32") v = spawnSync("cmd.exe", ["/d", "/c", "claude.cmd", "plugin", "validate", out], { encoding: "utf8", timeout: 120000 });
    if (v.error || v.status === null || /not recognized|command not found/i.test(v.stderr || "")) add(L, "`claude plugin validate` passes", null, "the claude CLI isn't on PATH here");
    else add(L, "`claude plugin validate` passes", v.status === 0, v.status === 0 ? "" : (v.stdout + v.stderr).trim().split("\n").slice(-4).join(" "));
  }
  return summarise(checks);
}

function summarise(checks) {
  const count = (s) => checks.filter((c) => c.status === s).length;
  return { ok: count("fail") === 0, passed: count("pass"), failed: count("fail"), warned: count("warn"), skipped: count("skip"), checks };
}

export function verifyText(v) {
  const mark = { pass: "✓", fail: "✗", warn: "!", skip: "-" };
  const lines = [`Workflow check: ${v.passed} passed, ${v.failed} failed, ${v.warned} warnings, ${v.skipped} skipped`];
  for (const c of v.checks.filter((c) => c.status !== "pass")) lines.push(`  ${mark[c.status]} [${c.group}] ${c.name}${c.detail ? `: ${c.detail}` : ""}`);
  if (v.ok) lines.push(v.warned ? "  Your workflow is set up as you chose; see the warnings above." : "  Your workflow is set up exactly as you chose.");
  else lines.push("  Something doesn't match your choices. Don't roll this out until the failures above are fixed.");
  return lines.join("\n");
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}
