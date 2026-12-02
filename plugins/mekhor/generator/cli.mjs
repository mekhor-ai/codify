#!/usr/bin/env node
// mekhor command line.
//
//   node generator/cli.mjs questions [--json]              the onboarding questions, by section
//   node generator/cli.mjs decide <answers.json> [-o <profile.json>]
//                                                          answers → org profile, with the reasons
//   node generator/cli.mjs scan <folder>                   list git repos under a folder, with stacks
//   node generator/cli.mjs generate <profile.json> <out-dir> [--dry-run] [--force] [--answers <answers.json>]
//                                                          writes the marketplace, then runs the workflow check
//   node generator/cli.mjs verify <out-dir> [--answers <answers.json>] [--json]
//                                                          checks a generated marketplace against the admin's choices
//   node generator/cli.mjs smoke <out-dir> [--full | --new-service] [--budget <usd>] [--keep]
//                                                          optional: runs the workflow in a real Claude session (costs API usage)
//   node generator/cli.mjs dashboard [--port 4477]         the onboarding dashboard in the browser

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decide, missing, QUESTIONS, SECTIONS } from "./questionnaire.mjs";
import { generateAndVerify } from "./generate.mjs";
import { verifyGenerated, verifyText } from "./verify.mjs";
import { scanWorkspace } from "./scan.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => rest.includes(name);
const opt = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
const positional = rest.filter((a, i) => !a.startsWith("-") && !(i > 0 && rest[i - 1].startsWith("-") && ["-o", "--port", "--answers", "--budget"].includes(rest[i - 1])));
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

switch (cmd) {
  case "questions": {
    if (flag("--json")) {
      // Functions (defaults, conditions) don't survive JSON; the onboarding skill re-runs `decide`,
      // which applies them, so it only needs the wording and the options.
      console.log(JSON.stringify({ sections: SECTIONS, questions: QUESTIONS.map(({ when, default: d, ...q }) => ({ ...q, conditional: Boolean(when), default: typeof d === "function" ? "(derived)" : d })) }, null, 2));
      break;
    }
    for (const s of SECTIONS) {
      console.log(`\n## ${s.title}\n${s.intro}`);
      for (const q of QUESTIONS.filter((x) => x.section === s.id)) {
        console.log(`- ${q.id}${q.required ? " (required)" : ""}${q.when ? " (conditional)" : ""}: ${q.label}`);
        if (q.options) console.log(`    options: ${q.options.map((o) => o.value).join(" | ")}`);
        if (q.fields) console.log(`    each item: ${q.fields.map((f) => f.id).join(", ")}`);
      }
    }
    break;
  }
  case "decide": {
    if (!positional[0]) usage();
    const answers = readJson(positional[0]);
    const gaps = missing(answers);
    if (gaps.length) {
      console.error("Still needed:\n" + gaps.map((q) => `  - ${q.id}: ${q.label}`).join("\n"));
      process.exit(1);
    }
    const { profile, rationale } = decide(answers);
    console.log(`Plugins for ${profile.org.name}, and why:\n`);
    for (const r of rationale) console.log(`  ${r.module.padEnd(24)} ${r.why}`);
    const out = opt("-o");
    if (out) { writeFileSync(out, JSON.stringify(profile, null, 2) + "\n"); console.log(`\nWrote ${out}`); }
    else console.log("\n" + JSON.stringify(profile, null, 2));
    break;
  }
  case "scan": {
    if (!positional[0]) usage();
    console.log(JSON.stringify(scanWorkspace(positional[0]), null, 2));
    break;
  }
  case "generate": {
    if (positional.length < 2) usage();
    try {
      const g = await generateAndVerify(readJson(positional[0]), positional[1], { force: flag("--force"), dryRun: flag("--dry-run"), answers: answersFor(positional[1]) });
      if (g.errors.length) { console.error("The profile has problems:\n  - " + g.errors.join("\n  - ")); process.exit(1); }
      const head = g.first ? "First version" : g.bump ? `${g.previousVersion} → ${g.version} (${g.bump})` : `No changes, still ${g.version}`;
      console.log(`${flag("--dry-run") ? "[dry run] " : ""}${head}: ${g.result.plugins.map((p) => `${p.name} (${p.modules.length} modules)`).join(", ")}`);
      for (const x of g.summary.added) console.log(`  + ${x}`);
      for (const x of g.summary.removed) console.log(`  - ${x}`);
      for (const x of g.summary.settings) console.log(`  ~ ${x}`);
      for (const [k, v] of Object.entries(g.report)) if (v.length) console.log(`  ${k}: ${v.length}${["keptEdited", "keptRemoved"].includes(k) ? "\n    " + v.join("\n    ") : ""}`);
      if (g.snapshot) console.log(g.snapshot.published ? `\nMap snapshot: published (${g.snapshot.repos} repos, ${g.snapshot.facts} facts from ${g.snapshot.root}). Commit it with the rest.` : `\nMap snapshot: not published: ${g.snapshot.reason}.`);
      if (g.verify) { console.log("\n" + verifyText(g.verify)); if (!g.verify.ok) process.exit(1); }
    } catch (e) { console.error(e.message); process.exit(1); }
    break;
  }
  case "verify": {
    if (!positional[0]) usage();
    const v = verifyGenerated(positional[0], { answers: answersFor(positional[0]) });
    console.log(flag("--json") ? JSON.stringify(v, null, 2) : verifyText(v));
    process.exit(v.ok ? 0 : 1);
  }
  case "smoke": {
    if (!positional[0]) usage();
    const { runSmoke } = await import("./smoke.mjs");
    const full = flag("--full");
    console.log(`Running the ${flag("--new-service") ? "new-service" : full ? "full" : "quick"} smoke test in a real Claude session (throwaway repo, no connectors, spending cap $${opt("--budget") || (full || flag("--new-service") ? 4 : 1.5)} per call)…`);
    const v = runSmoke(positional[0], { full, scenario: flag("--new-service") ? "new-service" : "ticket", keep: flag("--keep"), ...(opt("--budget") ? { budget: Number(opt("--budget")) } : {}), log: (m) => console.log("  " + m) });
    console.log("\n" + verifyText(v).replace("Workflow check", "Smoke test") + (v.cost != null ? `\n  Cost: about $${v.cost}` : "") + (v.repo ? `\n  Repo kept at ${v.repo}` : ""));
    process.exit(v.ok ? 0 : 1);
  }
  case "dashboard": {
    const { start } = await import("./dashboard/server.mjs");
    start({ port: Number(opt("--port") || 4477) });
    break;
  }
  default:
    usage();
}

// The answers sharpen the check (artifacts, code layout): --answers, else the copy kept in the output.
function answersFor(outDir) {
  const p = opt("--answers") || join(outDir, "mekhor.answers.json");
  return existsSync(p) ? readJson(p) : null;
}

function usage() {
  console.error(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 16).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(2);
}
