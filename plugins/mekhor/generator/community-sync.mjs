#!/usr/bin/env node
// Maintainer tool for the reviewed community skills that Codify bundles (templates/community/).
// Clients never run this; mekhor's maintainers do, as part of re-reviewing the catalogue.
//
//   node community-sync.mjs status                  pinned commit and review date per source
//   node community-sync.mjs check                   which sources changed upstream, file by file
//   node community-sync.mjs pull <source|all> [--from <clone-dir>]
//                                                    copy the current upstream files into the
//                                                    templates and re-pin; review with `git diff`
//
// Workflow for an update: `check` → `pull <source>` → read the `git diff` of templates/community/
// line by line (it is third-party content that ships to clients) → set the review date in
// community.mjs (REVIEWED) → run the tests → release a new mekhor version. Clients get the update
// when they regenerate (their plugins' version goes up and CHANGELOG.md says what changed).

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "templates", "community");

// Each source becomes one plugin in the client's marketplace, named as upstream names it so the
// skills' own cross-references (e.g. "differential-review:adversarial-modeler") keep working.
export const SOURCES = {
  "mattpocock-skills": {
    repo: "https://github.com/mattpocock/skills", licence: "MIT", author: "Matt Pocock",
    files: [["LICENSE", "LICENSE"],
      ["skills/productivity/grill-me", "skills/grill-me"], ["skills/productivity/grilling", "skills/grilling"],
      ["skills/engineering/grill-with-docs", "skills/grill-with-docs"], ["skills/engineering/domain-modeling", "skills/domain-modeling"],
      ["skills/engineering/improve-codebase-architecture", "skills/improve-codebase-architecture"], ["skills/engineering/codebase-design", "skills/codebase-design"],
      ["skills/engineering/tdd", "skills/tdd"]],
  },
  emil: {
    repo: "https://github.com/emilkowalski/skills", licence: "MIT", author: "Emil Kowalski",
    files: [["LICENSE", "LICENSE"], ...["emil-design-eng", "apple-design", "review-animations", "improve-animations", "break-ui", "choreograph", "animation-performance"].map((s) => [`skills/${s}`, `skills/${s}`])],
  },
  "web-ui-skills": {
    repo: "https://github.com/anthropics/skills", licence: "Apache-2.0", author: "Anthropic",
    files: [["skills/frontend-design", "skills/frontend-design"], ["skills/webapp-testing", "skills/webapp-testing"]],
  },
  humanizer: {
    repo: "https://github.com/blader/humanizer", licence: "MIT", author: "Siqi Chen",
    files: [["LICENSE", "LICENSE"], ["SKILL.md", "skills/humanizer/SKILL.md"]],
  },
  "differential-review": {
    repo: "https://github.com/trailofbits/skills", licence: "CC-BY-SA-4.0", author: "Trail of Bits",
    files: [["LICENSE", "LICENSE"], ["plugins/differential-review/README.md", "README.md"],
      ["plugins/differential-review/skills/differential-review", "skills/differential-review"],
      ["plugins/differential-review/agents/adversarial-modeler.md", "agents/adversarial-modeler.md"],
      ["plugins/differential-review/commands/diff-review.md", "commands/diff-review.md"]],
  },
};

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MSYS_NO_PATHCONV: "1" } }).trim();
const pinOf = (name) => { try { return JSON.parse(readFileSync(join(ROOT, name, "SOURCE.json"), "utf8")); } catch { return null; } };
const hash = (p) => createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16);

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  if (statSync(dir).isFile()) return [""];
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : out.push(relative(dir, join(d, e.name)).split("\\").join("/")); };
  walk(dir);
  return out.sort();
}

// A sparse, shallow checkout of just the paths a source needs, at the remote's current HEAD.
function fetchSource(name) {
  const src = SOURCES[name];
  const dir = mkdtempSync(join(tmpdir(), `mekhor-${name}-`));
  // Keep upstream line endings exactly (no CRLF conversion), so fingerprints match on every machine.
  git(["-c", "core.autocrlf=false", "-c", "core.eol=lf", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", `${src.repo}.git`, dir]);
  git(["config", "core.autocrlf", "false"], dir);
  git(["sparse-checkout", "set", "--no-cone", ...src.files.map(([from]) => `/${from}${from.includes(".") ? "" : "/"}`)], dir);
  git(["checkout", "-q"], dir);
  return dir;
}

function snapshot(base, name) {
  const files = {};
  for (const [from, to] of SOURCES[name].files) {
    for (const f of listFiles(join(base, from))) files[f ? `${to}/${f}` : to] = hash(f ? join(base, from, f) : join(base, from));
  }
  return files;
}

function status() {
  for (const name of Object.keys(SOURCES)) {
    const pin = pinOf(name);
    console.log(`${name.padEnd(20)} ${pin ? `${pin.commit.slice(0, 10)}  pinned ${pin.pinnedAt}` : "not pinned"}  ${SOURCES[name].repo}`);
  }
}

function check() {
  let changes = 0;
  for (const name of Object.keys(SOURCES)) {
    const pin = pinOf(name);
    const head = git(["ls-remote", `${SOURCES[name].repo}.git`, "HEAD"]).split(/\s+/)[0];
    if (pin && head === pin.commit) { console.log(`${name}: up to date (${head.slice(0, 10)})`); continue; }
    const dir = fetchSource(name);
    try {
      const now = snapshot(dir, name);
      const was = pin?.files || {};
      const added = Object.keys(now).filter((f) => !was[f]);
      const removed = Object.keys(was).filter((f) => !now[f]);
      const changed = Object.keys(now).filter((f) => was[f] && was[f] !== now[f]);
      if (!added.length && !removed.length && !changed.length) { console.log(`${name}: upstream moved to ${head.slice(0, 10)}, but none of our files changed`); continue; }
      changes++;
      console.log(`${name}: CHANGED upstream (${pin?.commit.slice(0, 10) || "unpinned"} → ${head.slice(0, 10)})`);
      for (const f of added) console.log(`  + ${f}`);
      for (const f of changed) console.log(`  ~ ${f}`);
      for (const f of removed) console.log(`  - ${f}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  console.log(changes ? `\n${changes} source(s) changed. Review with: node community-sync.mjs pull <source>, then git diff.` : "\nAll pinned skills match upstream.");
}

function pull(name, fromDir) {
  const names = name === "all" ? Object.keys(SOURCES) : [name];
  for (const n of names) {
    if (!SOURCES[n]) throw new Error(`Unknown source "${n}". Known: ${Object.keys(SOURCES).join(", ")}`);
    const dir = fromDir ? resolve(fromDir, names.length > 1 ? n : ".") : fetchSource(n);
    try {
      const commit = git(["rev-parse", "HEAD"], dir);
      const dest = join(ROOT, n);
      rmSync(dest, { recursive: true, force: true });
      for (const [from, to] of SOURCES[n].files) {
        const s = join(dir, from);
        if (!existsSync(s)) throw new Error(`${n}: ${from} is missing upstream. The catalogue entry needs updating.`);
        mkdirSync(dirname(join(dest, to)), { recursive: true });
        cpSync(s, join(dest, to), { recursive: true });
      }
      const pin = { source: n, repo: SOURCES[n].repo, author: SOURCES[n].author, licence: SOURCES[n].licence, commit, pinnedAt: new Date().toISOString().slice(0, 10), files: snapshot(dir, n) };
      writeFileSync(join(dest, "SOURCE.json"), JSON.stringify(pin, null, 2) + "\n");
      console.log(`${n}: pinned ${commit.slice(0, 10)}, ${Object.keys(pin.files).length} files → templates/community/${n}/`);
    } finally { if (!fromDir) rmSync(dir, { recursive: true, force: true }); }
  }
  console.log("Now review every change: git diff -- plugins/mekhor/templates/community/");
}

const [cmd, arg, ...rest] = process.argv.slice(2);
const from = rest[rest.indexOf("--from") + 1] && rest.includes("--from") ? rest[rest.indexOf("--from") + 1] : null;
if (cmd === "status") status();
else if (cmd === "check") check();
else if (cmd === "pull" && arg) pull(arg, from);
else { console.error("Usage: node community-sync.mjs status | check | pull <source|all> [--from <clone-dir>]"); process.exit(2); }
