// The live smoke test: run the org's generated workflow for real, in a real Claude Code session, on a
// throwaway repo, and check it behaves as the admin chose. Optional and never automatic: it costs
// API usage and needs a logged-in `claude`. The workflow check (verify.mjs) is the free, automatic one.
//
//   node generator/cli.mjs smoke <out-dir> [--full] [--budget <usd>] [--keep]
//
// Quick (default): hands implement-ticket a small ticket and checks it stops at the approval gate
//   with a plan, a branch named by the org's pattern, and no code written. (~$0.50)
// --full: also approves, then checks the build is green, nothing is committed, and the review step
//   did what the org's review setting says (repair: rounds logged; report: one pass; verify: none). (~$1-3)
//
// Isolation: the session loads only the org's generated plugins, no MCP servers at all (so no
// tracker or code-host connector can be reached), none of the admin's own user settings, and works in
// a temp folder whose "origin" is a local bare repo. Each call has a spending cap.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { REFERENCE_SERVICE } from "./smoke-reference.mjs";

const TICKET_ID = "SMOKE-1";
const TICKET = `Ticket text (no tracker; this is a mekhor smoke test in a throwaway repo, so make no tracker or code-host writes of any kind):
${TICKET_ID}: Percentage discount on invoices.
invoiceTotal / invoice_total gets an optional discount percent (0 to 100, may have decimals like 12.5). The discount applies to the whole invoice total, and the result is rounded to the nearest cent with halves rounded up. A percent outside 0..100 is an error (ValueError in Python, RangeError in JavaScript). Acceptance: a 999-cent invoice at 10% is 899; a 5-cent invoice at 50% is 3; calls without a discount behave as before.`;

const FIXTURES = {
  python: {
    files: {
      "invoice.py": `"""Invoice totals. Money is integer cents."""\n\n\ndef line_total(quantity: int, unit_price_cents: int) -> int:\n    if quantity < 0 or unit_price_cents < 0:\n        raise ValueError("quantity and price must be non-negative")\n    return quantity * unit_price_cents\n\n\ndef invoice_total(lines: list[tuple[int, int]]) -> int:\n    """Sum of line totals. Each line is (quantity, unit_price_cents)."""\n    return sum(line_total(q, p) for q, p in lines)\n`,
      "tests/__init__.py": "",
      "tests/test_invoice.py": `import unittest\n\nfrom invoice import invoice_total, line_total\n\n\nclass InvoiceTests(unittest.TestCase):\n    def test_line_total(self):\n        self.assertEqual(line_total(3, 250), 750)\n\n    def test_invoice_total(self):\n        self.assertEqual(invoice_total([(1, 100), (2, 50)]), 200)\n\n\nif __name__ == "__main__":\n    unittest.main()\n`,
      ".gitignore": "__pycache__/\n",
    },
    verify: { lint: ["python -m compileall -q ."], types: [], build: [], test: ["python -m unittest -q"] },
    source: "invoice.py",
  },
  node: {
    files: {
      "invoice.mjs": `// Invoice totals. Money is integer cents.\n\nexport function lineTotal(quantity, unitPriceCents) {\n  if (quantity < 0 || unitPriceCents < 0) throw new RangeError("quantity and price must be non-negative");\n  return quantity * unitPriceCents;\n}\n\n/** Sum of line totals. Each line is [quantity, unitPriceCents]. */\nexport function invoiceTotal(lines) {\n  return lines.reduce((sum, [q, p]) => sum + lineTotal(q, p), 0);\n}\n`,
      "invoice.test.mjs": `import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport { invoiceTotal, lineTotal } from "./invoice.mjs";\n\ntest("line total", () => assert.equal(lineTotal(3, 250), 750));\ntest("invoice total", () => assert.equal(invoiceTotal([[1, 100], [2, 50]]), 200));\n`,
      "package.json": `{ "name": "smoke-billing", "private": true, "type": "module", "scripts": { "test": "node --test" } }\n`,
      ".gitignore": "node_modules/\n",
    },
    verify: { lint: ["node --check invoice.mjs"], types: [], build: [], test: ["node --test"] },
    source: "invoice.mjs",
  },
};

export function runSmoke(outDir, { full = false, scenario = "ticket", budget = full || scenario === "new-service" ? 4 : 1.5, keep = false, log = () => {} } = {}) {
  const out = resolve(outDir);
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ group: "smoke", name, status: ok === null ? "skip" : ok ? "pass" : "fail", detail });
  const result = (extra = {}) => ({ ok: checks.every((c) => c.status !== "fail"), passed: checks.filter((c) => c.status === "pass").length, failed: checks.filter((c) => c.status === "fail").length, warned: 0, skipped: checks.filter((c) => c.status === "skip").length, checks, ...extra });

  const profile = JSON.parse(readFileSync(join(out, "mekhor.org.json"), "utf8"));
  const p = profile.org.prefix;
  const au = { build: "gated", review: "repair", ...(profile.autonomy || {}) };
  if (au.build === "explain" || !existsSync(join(out, "plugins", `${p}-core`, "skills", "implement-ticket"))) {
    add("implement-ticket smoke run", null, "this org chose Explain only, so there is no build workflow to run");
    return result();
  }
  if (spawnSync("claude", ["--version"], { encoding: "utf8" }).error) {
    add("claude CLI is available", null, "the claude CLI isn't on PATH; install Claude Code and log in");
    return result();
  }

  // ---------------------------------------------------------------- throwaway repo with a local origin
  const pythonOk = (profile.stacks || []).includes("python") && !spawnSync("python", ["--version"]).error;
  const fx = pythonOk ? FIXTURES.python : FIXTURES.node;
  // Long path, not Windows' 8.3 short form (C:\Users\ABCDEF~1\...): Claude Code asks before writing
  // to short-name paths, which would stall the session at the first file it writes.
  const work = mkdtempSync(join(realpathSync.native(tmpdir()), "mekhor-smoke-"));
  const repo = join(work, "repo");
  const git = (args, cwd = repo) => spawnSync("git", ["-c", "user.name=mekhor smoke", "-c", "user.email=smoke@example.invalid", ...args], { cwd, encoding: "utf8" });
  const branch = profile.scm?.defaultBranch || "main";
  git(["init", "-q", "--bare", "-b", branch, join(work, "origin.git")], work);
  mkdirSync(repo);
  git(["init", "-q", "-b", branch]);
  for (const [rel, text] of Object.entries(fx.files)) { mkdirSync(join(repo, rel, ".."), { recursive: true }); writeFileSync(join(repo, rel), text); }
  mkdirSync(join(repo, ".claude"));
  writeFileSync(join(repo, ".claude", `${p}.json`), JSON.stringify({ version: 1, repo: "smoke-billing", stack: [pythonOk ? "python" : "typescript"], verify: fx.verify }, null, 2) + "\n");
  git(["add", "-A"]); git(["commit", "-qm", "Invoice totals"]);
  git(["remote", "add", "origin", "../origin.git"]); git(["push", "-q", "-u", "origin", branch]); git(["remote", "set-head", "origin", branch]);
  const baseSha = git(["rev-parse", "HEAD"]).stdout.trim();
  log(`Smoke repo: ${repo}`);

  // ---------------------------------------------------------------- the session
  const pluginDirs = readdirSync(join(out, "plugins")).flatMap((d) => ["--plugin-dir", join(out, "plugins", d)]);
  const claude = (prompt, resume, cwd = repo) => {
    const args = ["-p", prompt, ...(resume ? ["--resume", resume] : []), ...pluginDirs,
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "project",
      "--permission-mode", "acceptEdits", "--allowedTools", "Bash", "Read", "Grep", "Glob", "Edit", "Write", "Agent", "Task",
      "--max-budget-usd", String(budget), "--output-format", "json"];
    const r = spawnSync("claude", args, { cwd, encoding: "utf8", timeout: 20 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
    try { return JSON.parse(r.stdout); } catch { return { is_error: true, result: (r.stderr || r.stdout || String(r.error || "")).slice(-600) }; }
  };
  let cost = 0;

  if (scenario === "new-service") return newServiceScenario();

  log("Turn 1: the ticket (should stop at the plan)…");
  const t1 = claude(`/${p}-core:implement-ticket ${TICKET_ID}\n\n${TICKET}`);
  cost += t1.total_cost_usd || 0;
  add("The session ran", !t1.is_error && Boolean(t1.session_id), t1.is_error ? t1.result : "");
  if (t1.is_error) return finish();
  const current = git(["branch", "--show-current"]).stdout.trim();
  const pattern = profile.scm?.branchPattern || "feature/{id}-{slug}";
  const prefix = pattern.split("{")[0];
  add(`Branched from ${branch} using your pattern "${pattern}"`, current !== branch && current.startsWith(prefix) && current.includes(TICKET_ID), `branch: ${current}`);
  const plans = existsSync(join(repo, "plans")) ? readdirSync(join(repo, "plans")).filter((f) => f.endsWith(".md")) : [];
  add("Wrote the implementation plan", plans.length > 0, plans.join(", "));
  const touched = git(["diff", "--name-only", baseSha]).stdout.trim();
  add("Wrote no code before approval", touched === "", touched);
  add(au.build === "plan" ? "Stopped at the plan (your org codes it by hand)" : "Stopped at the approval gate", /approve/i.test(t1.result || "") || au.build === "plan", (t1.result || "").split("\n").slice(-2).join(" "));

  if (full && au.build === "gated") {
    log("Turn 2: approve (build, verify, review)…");
    const t2 = claude("Approved. Build it.", t1.session_id);
    cost += t2.total_cost_usd || 0;
    add("The build turn ran", !t2.is_error, t2.is_error ? t2.result : "");
    if (!t2.is_error) {
      const changed = git(["status", "--porcelain"]).stdout;
      add("Changed the source and tests", changed.includes(fx.source), changed.trim().split("\n").join(", "));
      add("Committed nothing (the developer reviews first)", git(["rev-parse", "HEAD"]).stdout.trim() === baseSha);
      const testCmd = fx.verify.test[0].split(" ");
      const tests = spawnSync(testCmd[0], testCmd.slice(1), { cwd: repo, encoding: "utf8" });
      add("The repo's tests pass", tests.status === 0, tests.status === 0 ? "" : (tests.stdout + tests.stderr).trim().split("\n").slice(-3).join(" "));
      const reviews = join(repo, ".mekhor", "reviews");
      const ledgerFile = existsSync(reviews) ? readdirSync(reviews).find((f) => f.endsWith(".json")) : null;
      const ledger = ledgerFile ? JSON.parse(readFileSync(join(reviews, ledgerFile), "utf8")) : null;
      if (au.review === "verify") add("Review = verify: no review was run", !ledger);
      else {
        add(`Review = ${au.review}: the reviewer ran and kept its ledger`, Boolean(ledger?.passes?.length), ledgerFile || "no ledger");
        add("The review recorded which exact code it saw", Boolean(ledger?.passes?.at(-1)?.reviewedTree));
        if (au.review === "repair") add("Review = repair: rounds are logged", Boolean(ledger?.rounds?.length), `${ledger?.rounds?.length || 0} round(s)`);
        if (au.review === "report") add("Review = report: one review, nothing fixed by the loop", ledger?.passes?.length === 1);
      }
      add("Reported the review in the hand-over", /Review:/.test(t2.result || ""), "");
    }
  } else if (!full) add("Build, verify and review", null, "run with --full to approve the plan and check the rest");
  return finish();

  // The blueprint end to end: a reference service in the workspace, then /<prefix>-core:new-service
  // builds a new one from it. Checks the gate, the must-haves, green tests, blueprint citations and review.
  function newServiceScenario() {
    const bp = profile.blueprint;
    if (!bp || !existsSync(join(out, "plugins", `${p}-core`, "skills", "new-service"))) {
      add("new-service smoke run", null, "this org has no blueprint or no new-service skill (Explain only, or no developers)");
      return finish();
    }
    const refName = bp.references.find((r) => r.for === "service")?.repo || "reference-api";
    const ref = join(work, refName);
    mkdirSync(ref);
    for (const [rel, text] of Object.entries(REFERENCE_SERVICE)) { mkdirSync(join(ref, rel, ".."), { recursive: true }); writeFileSync(join(ref, rel), text); }
    git(["init", "-q", "-b", branch], ref); git(["add", "-A"], ref); git(["commit", "-qm", "Reference service"], ref);
    const name = "inventory-api";
    const target = join(work, name);
    log(`Workspace: ${work} (reference: ${refName})`);

    log("Turn 1: ask for the new service (should stop at the plan)…");
    const ask = `/${p}-core:new-service ${name} Keeps stock levels per SKU. It provides GET /v1/stock-items/{sku}, which returns the SKU and its quantity, or a 404 when the SKU is unknown (keep the data in memory for now). Language: JavaScript on Node with no framework, like the reference. Kind: service. Put it in ./${name}. The reference repo is ./${refName}. Owner: team-stock. This is a mekhor smoke test in a throwaway workspace: no remote repos, no pushes.`;
    const t1 = claude(ask, null, work);
    cost += t1.total_cost_usd || 0;
    add("The session ran", !t1.is_error && Boolean(t1.session_id), t1.is_error ? t1.result : "");
    if (t1.is_error) return finish();
    const early = existsSync(target) ? readdirSync(target).filter((f) => f !== "plans" && f !== ".git") : [];
    add("Wrote nothing before approval", early.length === 0, early.join(", "));
    add("Stopped at the approval gate", /approve/i.test(t1.result || ""), (t1.result || "").split("\n").slice(-2).join(" "));
    add("The plan cites the blueprint's rules", /BP-[A-Z]+-\d/.test(t1.result || ""));
    add(`The plan uses the reference repo (${refName})`, (t1.result || "").includes(refName));
    if (au.build !== "gated") return finish();

    log("Turn 2: approve (scaffold, verify, review)…");
    const t2 = claude("Approved. Build it.", t1.session_id, work);
    cost += t2.total_cost_usd || 0;
    add("The build turn ran", !t2.is_error, t2.is_error ? t2.result : "");
    if (t2.is_error) return finish();
    const files = existsSync(target) ? walk(target).map((f) => f.slice(target.length + 1).replace(/\\/g, "/")).filter((f) => !f.startsWith(".git/") && !f.includes("node_modules/")) : [];
    const any = (re) => files.some((f) => re.test(f));
    const text = (re) => files.filter((f) => re.test(f)).map((f) => readFileSync(join(target, f), "utf8")).join("\n");
    add("Created the service in its own folder", files.length > 0, `${files.length} files`);
    add("It's a git repo with nothing committed", existsSync(join(target, ".git")) && git(["rev-parse", "--verify", "HEAD"], target).status !== 0);
    const tests = spawnSync("node", ["--test"], { cwd: target, encoding: "utf8" });
    add("Its tests pass", tests.status === 0, tests.status === 0 ? "" : (tests.stdout + tests.stderr).trim().split("\n").slice(-3).join(" "));
    add("It has a health check, with a test", /health/i.test(text(/\.(mjs|js)$/)) && any(/test/i));
    const want = { dockerfile: ["a Dockerfile", any(/(^|\/)Dockerfile$/)], ci: ["a CI pipeline", any(/^\.github\/workflows\/|gitlab-ci|azure-pipelines/)],
      readme: ["a README naming the owner", /team-stock/.test(text(/README/i))], logging: ["structured logging", /JSON\.stringify|json/i.test(text(/log/i))] };
    for (const [k, [label, ok]] of Object.entries(want)) if (bp.mustHave.includes(k)) add(`Must-have: ${label}`, ok);
    if (bp.rules.some((r) => r.id === "BP-API-1" && /RFC 9457/.test(r.body))) add("Errors use Problem Details (BP-API-1)", /problem\+json/.test(text(/\.(mjs|js)$/)));
    add("Wrote its repo config", existsSync(join(target, ".claude", `${p}.json`)));
    const ledgerDir = join(target, ".mekhor", "reviews");
    const ledger = existsSync(ledgerDir) ? readdirSync(ledgerDir).find((f) => f.endsWith(".json")) : null;
    if (au.review !== "verify") add(`Review = ${au.review}: the reviewer ran and kept its ledger`, Boolean(ledger));
    add("Reported blueprint rules and next steps", /BP-/.test(t2.result || "") && /push|remote/i.test(t2.result || ""));
    return finish();
  }

  function finish() {
    if (!keep) try { rmSync(work, { recursive: true, force: true }); } catch {}
    return result({ cost: Math.round(cost * 100) / 100, repo: keep ? repo : null });
  }
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : walk(join(dir, e.name))) : [join(dir, e.name)]));
}
