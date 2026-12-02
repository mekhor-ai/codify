#!/usr/bin/env node
// Lists what the {{orgName}} launcher offers: every folder Claude Code has worked in (from
// ~/.claude.json) and every git repo one level under a code folder, most recently used first.
// Prints {"repos": [{name, path, branch, used, git}]}. Reads only; writes nothing. Node 18+.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";

const ORG_ROOTS = {{herdrRoots}};
const DEFAULT_ROOTS = ["~/code", "~/src", "~/repos", "~/projects", "~/Developer", "~/source/repos", "C:/code", "C:/src", "D:/code"];
const MAX = 600;
const home = homedir();
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const expand = (p) => (p === "~" ? home : /^~[\\/]/.test(p) ? join(home, p.slice(2)) : resolve(p));
const key = (p) => (process.platform === "linux" ? resolve(p) : resolve(p).toLowerCase());
const config = process.env.CLAUDE_CONFIG_DIR || join(home, ".claude");

function branchOf(repo) {
  try {
    let gitDir = join(repo, ".git");
    if (!isDir(gitDir)) {
      const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(gitDir, "utf8"));
      if (!m) return null;
      gitDir = isAbsolute(m[1].trim()) ? m[1].trim() : resolve(repo, m[1].trim());
    }
    const m = /^ref:\s*refs\/heads\/(.+)$/m.exec(readFileSync(join(gitDir, "HEAD"), "utf8"));
    return m ? m[1].trim() : null;
  } catch { return null; }
}

function lastUsed(p) {
  const dir = join(config, "projects", p.replace(/[^a-zA-Z0-9]/g, "-"));
  let newest = 0;
  try {
    for (const f of readdirSync(dir)) if (f.endsWith(".jsonl")) newest = Math.max(newest, statSync(join(dir, f)).mtimeMs);
  } catch {}
  return newest;
}

const found = new Map();
const add = (p) => {
  if (found.size >= MAX || !isDir(p) || found.has(key(p))) return;
  const git = existsSync(join(p, ".git"));
  found.set(key(p), { name: basename(p), path: p, branch: git ? branchOf(p) : null, used: lastUsed(p), git });
};

try {
  const projects = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")).projects || {};
  for (const p of Object.keys(projects)) add(p);
} catch {}

for (const root of [...ORG_ROOTS, ...DEFAULT_ROOTS].map(expand)) {
  if (!isDir(root)) continue;
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch {}
  for (const e of entries) {
    if (e.isDirectory() && !e.name.startsWith(".") && existsSync(join(root, e.name, ".git"))) add(join(root, e.name));
  }
}

const repos = [...found.values()].sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
process.stdout.write(JSON.stringify({ repos }));
