#!/usr/bin/env node
// Installs {{orgName}}'s Herdr workspace into Herdr's home ($HERDR_APP_HOME, else
// ~/.config/herdr-app): the layout, the theme and the two mods. Run it again to update.
//
//   node herdr/install.mjs [--dry-run]
//
// Prints + for each file added and ~ for each file changed. It never deletes anything, and it adds
// the launcher shortcut to keys.json only when that file exists and the key is free.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HERDR_APP_HOME || join(homedir(), ".config", "herdr-app");
const ITEMS = ["layouts/{{prefix}}.json", "themes/{{prefix}}.json", "mods/{{prefix}}-chrome", "mods/{{prefix}}-launch"];
const dry = process.argv.includes("--dry-run");

if (!existsSync(HOME)) {
  console.error(`Herdr's home ${HOME} doesn't exist. Install and start Herdr once, then run this again.`);
  process.exit(1);
}

const files = (item) => {
  const top = join(SRC, item);
  if (statSync(top).isFile()) return [item];
  const out = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : out.push(relative(SRC, join(d, e.name))); };
  walk(top);
  return out;
};

let changed = 0;
for (const rel of ITEMS.flatMap(files)) {
  const from = readFileSync(join(SRC, rel));
  const to = join(HOME, rel);
  const exists = existsSync(to);
  if (exists && Buffer.compare(from, readFileSync(to)) === 0) continue;
  console.log(`${exists ? "~" : "+"} ${rel.split("\\").join("/")}`);
  changed++;
  if (!dry) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, from); }
}

const keysPath = join(HOME, "keys.json");
if (existsSync(keysPath)) {
  const keys = JSON.parse(readFileSync(keysPath, "utf8"));
  const section = "layout:{{prefix}}";
  const combo = process.platform === "darwin" ? "cmd-shift-j" : "ctrl-shift-j";
  const action = "mod.open:{{prefix}}-launch";
  const have = keys[section]?.[combo];
  if (have === undefined) {
    console.log(`+ keys.json ${section} ${combo} → ${action}`);
    if (!dry) { (keys[section] ??= {})[combo] = action; writeFileSync(keysPath, JSON.stringify(keys, null, 2) + "\n"); }
  } else if (have !== action) console.log(`! keys.json: ${combo} is already bound to ${JSON.stringify(have)}; left as is`);
}

console.log(changed ? `${dry ? "Would update" : "Updated"} ${changed} file(s) in ${HOME}.` : "Already up to date.");
if (!dry) console.log("In Herdr: ctrl-shift-l (cmd-shift-l on macOS) switches to the {{prefix}} layout.");
