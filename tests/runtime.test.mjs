// Runtime tests: generated hooks (through bash + Python) and the architecture map (through Node).
// Run: node --test tests/
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { decide } from "../plugins/mekhor/generator/questionnaire.mjs";
import { plan, write } from "../plugins/mekhor/generator/generate.mjs";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const answers = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/sample.answers.json"), "utf8"));
let out;

before(() => {
  out = mkdtempSync(join(tmpdir(), "mekhor-rt-"));
  write(plan(decide(answers).profile), out);
});

function hook(plugin, script, payload, env = {}) {
  const root = join(out, "plugins", plugin);
  const r = spawnSync("bash", [join(root, "hooks", "run.sh"), script], {
    input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_ROOT: root, ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}
const denied = (res) => res?.hookSpecificOutput?.permissionDecision === "deny";

test("guard_bash blocks destructive commands and allows safe ones", () => {
  for (const cmd of ["rm -rf src", "rm -fr ./ --no-preserve-root", "git reset --hard", "git push -f origin main", "git push origin +main",
    "git clean -fd", "git stash", "git checkout -- .", "git restore app.py", "git branch -D old", "find . -name '*.py' -delete",
    "echo hi && git reset --hard HEAD~2", "psql -c 'DROP TABLE users'"]) {
    assert.ok(denied(hook("sample-core", "guard_bash.py", { tool_input: { command: cmd } })), `should block: ${cmd}`);
  }
  for (const cmd of ["rm -rf node_modules dist", "git status", "git stash list", "git restore --staged a.py", "git clean -n", "git push origin feature/x", "ls -la"]) {
    assert.equal(denied(hook("sample-core", "guard_bash.py", { tool_input: { command: cmd } })), false, `should allow: ${cmd}`);
  }
});

test("guard_files protects secrets and lockfiles only", () => {
  for (const f of ["/r/.env", "C:\\r\\.env.production", "/r/package-lock.json", "/r/uv.lock", "/r/certs/server.key"]) {
    assert.ok(denied(hook("sample-core", "guard_files.py", { tool_input: { file_path: f } })), f);
  }
  for (const f of ["/r/.env.example", "/r/src/app.py", "/r/package.json"]) {
    assert.equal(denied(hook("sample-core", "guard_files.py", { tool_input: { file_path: f } })), false, f);
  }
});

test("apply_rules injects matching rules once per session, again after cleanup", () => {
  const project = mkdtempSync(join(tmpdir(), "mekhor-proj-"));
  const env = { CLAUDE_PROJECT_DIR: project };
  const payload = { session_id: `s-${Date.now()}`, tool_input: { file_path: join(project, "tests", "test_billing.py") } };
  const first = hook("sample-python", "apply_rules.py", payload, env);
  const text = first.hookSpecificOutput.additionalContext;
  assert.match(text, /python-style/);
  assert.match(text, /python-tests/);
  assert.equal(hook("sample-python", "apply_rules.py", payload, env), null);
  hook("sample-python", "cleanup_markers.py", { session_id: payload.session_id });
  assert.match(hook("sample-python", "apply_rules.py", payload, env).hookSpecificOutput.additionalContext, /python-style/);
  const core = hook("sample-core", "apply_rules.py", { ...payload, session_id: `${payload.session_id}-c` }, env).hookSpecificOutput.additionalContext;
  assert.match(core, /coding-discipline/);
  assert.match(core, /org-money/);
});

test("the architecture map builds, joins contracts and cites evidence", () => {
  const ws = mkdtempSync(join(tmpdir(), "mekhor-ws-"));
  const file = (p, text) => { mkdirSync(join(ws, p, ".."), { recursive: true }); writeFileSync(join(ws, p), text); };
  for (const r of ["orders-api", "billing", "web"]) { mkdirSync(join(ws, r), { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: join(ws, r) }); }
  file("orders-api/src/Api/C.cs", '[HttpGet("/orders/{id}")]\nproducer.Produce("order.completed", m);\n');
  file("billing/app/main.py", '@router.post("/invoices")\nasync def f(): ...\nconsumer.subscribe(["order.completed"])\n');
  file("web/.env.example", "VITE_BILLING_URL=http://x\n");
  const map = (...args) => execFileSync("node", [join(out, "plugins/sample-core/resources/map/map.mjs"), ...args], { cwd: join(ws, "billing"), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.match(map("build"), /3 repos/);
  const contract = map("contract", "topic", "order.completed");
  assert.match(contract, /orders\s+topic order\.completed\s+orders-api\/src\/Api\/C\.cs:2/);
  assert.match(contract, /billing\s+topic order\.completed\s+billing\/app\/main\.py:3/);
  assert.match(map("path", "billing", "orders"), /billing -> orders/);
  assert.match(map("service", "web"), /-> billing\s+url-env VITE_BILLING_URL \[heuristic\]/);
});

test("a published map snapshot gives everyone the whole system; local clones overlay it", () => {
  const market = mkdtempSync(join(tmpdir(), "mekhor-market-"));
  write(plan(decide(answers).profile), market);
  const mapJs = join(market, "plugins/sample-core/resources/map/map.mjs");
  const ws = mkdtempSync(join(tmpdir(), "mekhor-ws-pub-"));
  const file = (root, p, text) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), text); };
  for (const r of ["orders-api", "billing", "web"]) { mkdirSync(join(ws, r), { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: join(ws, r) }); }
  file(ws, "orders-api/src/Api/C.cs", '[HttpGet("/orders/{id}")]\nproducer.Produce("order.completed", m);\n');
  file(ws, "billing/app/main.py", '@router.post("/invoices")\nconsumer.subscribe(["order.completed"])\n');
  file(ws, "web/.env.example", "VITE_BILLING_URL=http://x\n");
  const map = (cwd, ...args) => execFileSync("node", [mapJs, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

  // a maintainer publishes from the folder holding every repo
  assert.match(map(join(ws, "billing"), "publish", market), /Published the snapshot \(3 repos[\s\S]*plugins\/sample-core\/resources\/map\/snapshot\.json/);
  const snap = JSON.parse(readFileSync(join(market, "plugins/sample-core/resources/map/snapshot.json"), "utf8"));
  assert.equal(snap.repos.length, 3);
  assert.ok(snap.repos.every((r) => !("branch" in r)), "no machine state in the snapshot");

  // a developer with nothing cloned still sees the whole system, labelled as snapshot
  const empty = mkdtempSync(join(tmpdir(), "mekhor-empty-"));
  const repos = map(empty, "repos");
  assert.match(repos, /^orders .*\[snapshot \d{4}-\d{2}-\d{2}/m);
  assert.match(repos, /^web .*\[snapshot/m);
  assert.match(map(empty, "contract", "topic", "order.completed"), /billing\s+topic order\.completed/);

  // a developer with only billing cloned (and changed) gets live facts for it, snapshot for the rest,
  // and the links between them
  const dev = mkdtempSync(join(tmpdir(), "mekhor-dev-"));
  mkdirSync(join(dev, "billing"), { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: join(dev, "billing") });
  file(dev, "billing/app/main.py", '@router.post("/invoices")\n@router.get("/invoices/{id}")\nconsumer.subscribe(["order.completed"])\n');
  map(join(dev, "billing"), "build");
  const billing = map(join(dev, "billing"), "service", "billing");
  assert.match(billing, /GET \/invoices\/\{id\}/, "the local change is visible");
  assert.doesNotMatch(billing, /\[snapshot/);
  assert.match(billing, /-> orders\s+topic order\.completed/, "linked to a repo only the snapshot knows");
  assert.match(map(join(dev, "billing"), "service", "orders"), /\[snapshot [\d-]+/);
  assert.match(map(join(dev, "billing"), "path", "billing", "orders"), /billing -> orders/);
});

test("Generate publishes the map snapshot when the admin shares it and the repos are here", async () => {
  const { generateAndVerify } = await import("../plugins/mekhor/generator/generate.mjs");
  const ws = mkdtempSync(join(tmpdir(), "mekhor-ws-gen-"));
  for (const r of ["orders-api", "billing", "web"]) { mkdirSync(join(ws, r), { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: join(ws, r) }); }
  writeFileSync(join(ws, "billing", "main.py"), '@router.post("/invoices")\n');
  const withWs = { ...answers, "workspace.root": ws };

  const out1 = mkdtempSync(join(tmpdir(), "mekhor-gen-pub-"));
  const g = await generateAndVerify(decide(withWs).profile, out1, { answers: withWs });
  assert.equal(g.snapshot.published, true, g.snapshot.reason);
  assert.equal(g.snapshot.repos, 3);
  assert.ok(existsSync(join(out1, "plugins/sample-core/resources/map/snapshot.json")));
  assert.ok(g.verify.checks.some((c) => c.name === "Map snapshot shared with everyone" && c.status === "pass"));
  assert.match(readFileSync(join(out1, "CLAUDE.md"), "utf8"), /## The architecture map snapshot[\s\S]*map\.mjs publish/);
  // regenerating keeps it current and never counts it as a hand edit or deletes it
  const again = await generateAndVerify(decide(withWs).profile, out1, { answers: withWs });
  assert.equal(again.snapshot.published, true);
  assert.ok(!again.report.removed.some((f) => f.endsWith("snapshot.json")));

  // opted out, or the folder isn't on this machine: skipped with a reason, never an error
  const out2 = mkdtempSync(join(tmpdir(), "mekhor-gen-nopub-"));
  const off = await generateAndVerify(decide({ ...withWs, "workspace.publish": false }).profile, out2, {});
  assert.deepEqual([off.snapshot.published, /chose not to/.test(off.snapshot.reason)], [false, true]);
  const out3 = mkdtempSync(join(tmpdir(), "mekhor-gen-away-"));
  const away = await generateAndVerify(decide({ ...answers, "workspace.root": join(ws, "nope") }).profile, out3, {});
  assert.match(away.snapshot.reason, /isn't on this machine/);
  assert.ok(away.verify.checks.some((c) => c.name === "Map snapshot shared with everyone" && c.status === "skip"));
});

test("the architecture map reads Rust, Rails, Laravel and Phoenix services too", () => {
  const ws = mkdtempSync(join(tmpdir(), "mekhor-ws-poly-"));
  const file = (p, text) => { mkdirSync(join(ws, p, ".."), { recursive: true }); writeFileSync(join(ws, p), text); };
  const repos = ["ledger-rs", "shop-rails", "crm-php", "chat-ex"];
  for (const r of repos) { mkdirSync(join(ws, r), { recursive: true }); execFileSync("git", ["init", "-q"], { cwd: join(ws, r) }); }
  file("ledger-rs/src/main.rs", 'let app = Router::new().route("/ledger/entries", get(list));\ntable! { entries (id) { id -> Int4, } }\n');
  file("shop-rails/config/routes.rb", 'Rails.application.routes.draw do\n  get "/orders/:id", to: "orders#show"\nend\n');
  file("shop-rails/db/migrate/001_create_orders.rb", "create_table :orders do |t|\nend\n");
  file("crm-php/routes/api.php", "<?php\nRoute::post('/contacts', [ContactController::class, 'store']);\nSchema::create('contacts', function ($t) {});\n");
  file("chat-ex/lib/router.ex", 'scope "/api" do\n  get "/rooms", RoomController, :index\nend\n');
  writeFileSync(join(ws, "mekhor.workspace.json"), JSON.stringify({ version: 1, name: "Poly", repos: repos.map((r) => ({ path: r, name: r })), packs: ["http-routes", "sql-tables"] }));
  const map = (...args) => execFileSync("node", [join(out, "plugins/sample-core/resources/map/map.mjs"), ...args], { cwd: ws, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MEKHOR_WORKSPACE: join(ws, "mekhor.workspace.json") } });
  assert.match(map("build"), /4 repos/);
  assert.match(map("service", "ledger-rs"), /\/ledger\/entries[\s\S]*ledger-rs\/src\/main\.rs:1/);
  assert.match(map("service", "ledger-rs"), /Provides table[\s\S]*entries/);
  assert.match(map("service", "shop-rails"), /\/orders\/:id/);
  assert.match(map("service", "shop-rails"), /Provides table[\s\S]*orders/);
  assert.match(map("service", "crm-php"), /\/contacts/);
  assert.match(map("service", "crm-php"), /Provides table[\s\S]*contacts/);
  assert.match(map("service", "chat-ex"), /\/rooms/);
});

test("generic stack hooks work for any language: format on edit, check and leftovers before finishing", () => {
  const out2 = mkdtempSync(join(tmpdir(), "mekhor-any-"));
  const toyAnswers = { "org.name": "Any Co", roles: ["developers"], repoShape: "single", "autonomy.build": "gated", "autonomy.pr": "none", "tracker.type": "github", "scm.host": "github",
    stacks: ["rust"], "stacks.custom": [{ name: "Toy", files: "**/*.toy", format: "node fmt.mjs {file}", check: "node check.mjs {files}" }, { name: "Ghost", files: "**/*.gh", format: "no-such-formatter-xyz {file}" }] };
  write(plan(decide(toyAnswers).profile), out2);
  const project = mkdtempSync(join(tmpdir(), "mekhor-any-proj-"));
  execFileSync("git", ["init", "-q"], { cwd: project });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base"], { cwd: project });
  writeFileSync(join(project, "fmt.mjs"), `import { appendFileSync } from "node:fs"; appendFileSync(process.argv[2], " formatted");\n`);
  writeFileSync(join(project, "check.mjs"), `import { readFileSync } from "node:fs"; process.exit(process.argv.slice(2).some((f) => readFileSync(f, "utf8").includes("BAD")) ? 1 : 0);\n`);
  const run = (plugin, script, payload) => {
    const root = join(out2, "plugins", plugin);
    const r = spawnSync("bash", [join(root, "hooks", "run.sh"), script], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_ROOT: root, CLAUDE_PROJECT_DIR: project } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : null;
  };
  const blocked = (res) => res?.decision === "block";

  // the custom language's formatter runs on its files only
  const toy = join(project, "app.toy");
  writeFileSync(toy, "hello\n");
  run("any-co-toy", "format_any.py", { tool_input: { file_path: toy } });
  assert.match(readFileSync(toy, "utf8"), /formatted/);
  const other = join(project, "notes.txt");
  writeFileSync(other, "x\n");
  run("any-co-toy", "format_any.py", { tool_input: { file_path: other } });
  assert.equal(readFileSync(other, "utf8"), "x\n");
  // a formatter that isn't installed is skipped silently
  writeFileSync(join(project, "a.gh"), "y\n");
  assert.equal(run("any-co-ghost", "format_any.py", { tool_input: { file_path: join(project, "a.gh") } }), null);

  // the custom check blocks finishing only when it fails on the changed files
  assert.equal(run("any-co-toy", "verify_any.py", {}), null);
  writeFileSync(toy, "BAD\n");
  const res = run("any-co-toy", "verify_any.py", {});
  assert.ok(blocked(res));
  assert.match(res.reason, /node check\.mjs/);
  assert.equal(run("any-co-toy", "verify_any.py", { stop_hook_active: true }), null, "blocks once, never loops");

  // a catalogue language's leftover-debugging patterns block too (Rust dbg!)
  writeFileSync(join(project, "main.rs"), "fn main() { let x = 1; dbg!(x); }\n");
  const rust = run("any-co-rust", "verify_any.py", {});
  assert.ok(blocked(rust));
  assert.match(rust.reason, /leftover debugging in: .*main\.rs/);
});
