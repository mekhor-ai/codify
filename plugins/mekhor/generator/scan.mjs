// Lists the git repos under a workspace folder (up to two levels deep) with their detected stacks,
// remotes and a first-line description from the README, to pre-fill the onboarding's repo list.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { homedir } from "node:os";
import { STACKS } from "./stacks.mjs";

const expand = (p) => (p === "~" ? homedir() : /^~[\\/]/.test(p) ? join(homedir(), p.slice(2)) : resolve(p));

function detectStack(dir) {
  const has = (f) => existsSync(join(dir, f));
  let names = [];
  try { names = readdirSync(dir); } catch {}
  const any = (re) => names.some((f) => re.test(f));
  // Every language in the catalogue, by its marker files ("*.csproj" style patterns match by name).
  const marks = (m) => (m.startsWith("*") ? any(new RegExp(`${m.slice(1).replace(/[.]/g, "\\.")}$`)) : has(m));
  const stacks = Object.entries(STACKS).filter(([, s]) => (s.detect || []).some(marks)).map(([id]) => id);
  return stacks.length ? stacks : ["other"];
}

function describe(dir) {
  for (const f of ["README.md", "readme.md", "README"]) {
    try {
      const lines = readFileSync(join(dir, f), "utf8").split(/\r?\n/).map((l) => l.trim());
      const line = lines.find((l) => l && !l.startsWith("#") && !l.startsWith("[!") && !l.startsWith("<") && !l.startsWith("!["));
      if (line) return line.replace(/[*_`]/g, "").slice(0, 160);
    } catch {}
  }
  return "";
}

const remote = (dir) => {
  try { return execFileSync("git", ["remote", "get-url", "origin"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
};

export function scanWorkspace(folder, depth = 2) {
  const root = expand(folder);
  if (!existsSync(root)) throw new Error(`${root} does not exist`);
  const repos = [];
  const visit = (dir, d) => {
    if (existsSync(join(dir, ".git"))) {
      repos.push({ path: relative(root, dir).split("\\").join("/") || ".", name: basename(dir), kind: "service", stack: detectStack(dir), description: describe(dir), owner: "", remote: remote(dir) });
      return;
    }
    if (d === 0) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch {}
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") visit(join(dir, e.name), d - 1);
  };
  visit(root, depth);
  return { root, repos };
}
