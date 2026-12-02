// Generator and decision-engine tests. Run: node --test tests/
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decide, missing, QUESTIONS, SECTIONS } from "../plugins/mekhor/generator/questionnaire.mjs";
import { loadCatalog, plan, write } from "../plugins/mekhor/generator/generate.mjs";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const sampleAnswers = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/sample.answers.json"), "utf8"));

const minimal = {
  "org.name": "Tiny Co",
  roles: ["developers"],
  repoShape: "single",
  "autonomy.build": "explain",
  "autonomy.pr": "none",
  "tracker.type": "github",
  "scm.host": "github",
  stacks: ["python"],
};

test("every question belongs to a known section and has a unique id", () => {
  const sections = new Set(SECTIONS.map((s) => s.id));
  const ids = new Set();
  for (const q of QUESTIONS) {
    assert.ok(sections.has(q.section), `${q.id} has unknown section ${q.section}`);
    assert.ok(!ids.has(q.id), `duplicate question ${q.id}`);
    ids.add(q.id);
  }
});

test("required answers are reported until given", () => {
  assert.deepEqual(missing({}).map((q) => q.id).sort(), ["org.name", "repoShape", "roles", "scm.host", "tracker.type"].filter((id) => missing({}).some((q) => q.id === id)).sort());
  assert.equal(missing(minimal).length, 0);
});

test("a full-process org gets every workflow, with a reason for each", () => {
  const { profile, rationale } = decide(sampleAnswers);
  for (const m of ["skill-implement-ticket", "skill-pr-open", "skill-pr-address", "skill-create-brd", "skill-create-frd", "skill-create-tech-plan", "skill-release-note", "architecture-map"]) {
    assert.ok(profile.modules.includes(m), `expected ${m}`);
  }
  assert.ok(rationale.every((r) => typeof r.why === "string" && r.why.length > 10));
  assert.equal(profile.herdr.enabled, true);
  assert.deepEqual(profile.connectors, ["atlassian"]);
  assert.ok(profile.workspace.packs.includes("kafka"));
});

test("an explain-only, single-repo org gets no build, PR, docs or map modules", () => {
  const { profile } = decide(minimal);
  for (const m of ["skill-implement-ticket", "skill-pr-open", "skill-pr-address", "skill-create-tech-plan", "architecture-map", "skill-create-brd"]) {
    assert.ok(!profile.modules.includes(m), `did not expect ${m}`);
  }
  assert.ok(profile.modules.includes("skill-explain-ticket"));
  assert.ok(profile.modules.includes("skill-investigate-bug"));
  const result = plan(profile);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.plugins.map((p) => p.name).sort(), ["tiny-co-core", "tiny-co-python"]);
  assert.ok(![...result.files.keys()].some((f) => f.startsWith("herdr/")));
});

test("plan mode keeps implement-ticket and says plan-only in the org context", () => {
  const { profile } = decide({ ...minimal, "autonomy.build": "plan" });
  assert.ok(profile.modules.includes("skill-implement-ticket"));
  const org = plan(profile).files.get("plugins/tiny-co-core/resources/org.md");
  assert.match(org, /build: plan/);
  assert.match(org, /--plan-only/);
  assert.equal(profile.autonomy.review, undefined, "review only applies when Claude builds");
  assert.doesNotMatch(org, /review: /);
});

test("review and repair is the default after a gated build, and each level reaches the skills", async () => {
  const { guide } = await import("../plugins/mekhor/generator/guide.mjs");
  const gated = { ...minimal, "autonomy.build": "gated", "autonomy.pr": "ready" };
  const { profile, rationale } = decide(gated);
  assert.equal(profile.autonomy.review, "repair");
  assert.match(rationale.find((r) => r.module === "skill-implement-ticket").why, /fixes must-fix findings \(up to 3 rounds\)/);
  const files = plan(profile).files;
  assert.match(files.get("plugins/tiny-co-core/resources/org.md"), /review: repair\*\*.*up to 3 rounds/);
  const skill = files.get("plugins/tiny-co-core/skills/implement-ticket/SKILL.md");
  assert.match(skill, /## 11\. Review and repair/);
  assert.match(skill, /Maximum 3 rounds/);
  assert.match(files.get("plugins/tiny-co-core/resources/review-ledger.md"), /reviewedTree/);
  assert.match(files.get("plugins/tiny-co-core/skills/pr-open/SKILL.md"), /Already reviewed at this exact code/);
  assert.match(guide(profile).plugins[0].commands.find((c) => c.command.endsWith("implement-ticket")).what, /fixes the must-fix findings/);

  const report = decide({ ...gated, "autonomy.review": "report" });
  assert.match(plan(report.profile).files.get("plugins/tiny-co-core/resources/org.md"), /review: report\*\*.*without fixing them/);
  assert.match(report.rationale.find((r) => r.module === "skill-implement-ticket").why, /reports the findings/);

  const verify = decide({ ...gated, "autonomy.review": "verify" });
  assert.doesNotMatch(verify.rationale.find((r) => r.module === "skill-implement-ticket").why, /reviewer/);
  assert.doesNotMatch(guide(verify.profile).plugins[0].commands.find((c) => c.command.endsWith("implement-ticket")).what, /reviewer/);

  // the question only shows (and its answer only counts) when Claude builds
  const q = QUESTIONS.find((x) => x.id === "autonomy.review");
  assert.ok(q.when(gated) && !q.when(minimal));
  assert.equal(decide({ ...minimal, "autonomy.review": "report" }).profile.autonomy.review, undefined);
});

test("advise enforcement drops Stop hooks but keeps rules", () => {
  const { profile } = decide({ ...minimal, enforcement: "advise" });
  const files = plan(profile).files;
  const hooks = JSON.parse(files.get("plugins/tiny-co-python/hooks/hooks.json"));
  assert.equal(hooks.hooks.Stop, undefined);
  assert.ok(hooks.hooks.PreToolUse.some((g) => g.hooks.some((h) => h.command.includes("apply_rules.py"))));
});

test("generated output is fully rendered and self-consistent", () => {
  const { profile } = decide(sampleAnswers);
  const result = plan(profile);
  assert.deepEqual(result.errors, []);
  for (const [path, data] of result.files) {
    if (typeof data !== "string") continue;
    const left = data.match(/\{\{(prefix|PREFIX|orgName|owner|marketplace|repoUrl|trackerType|scmHost|defaultBranch|branchPattern|herdrLinks|herdrRoots)\}\}/);
    assert.equal(left, null, `${path} still has ${left?.[0]}`);
  }
  for (const [path, data] of result.files) {
    if (!path.endsWith("/SKILL.md") && !/\/agents\/[^/]+\.md$/.test(path)) continue;
    assert.match(data, /^---\nname: [a-z0-9-]+\ndescription: .{40,}/m, `${path} frontmatter`);
  }
  for (const [path, data] of result.files) {
    if (!path.endsWith("hooks/hooks.json")) continue;
    const dir = path.replace(/hooks\.json$/, "");
    for (const groups of Object.values(JSON.parse(data).hooks)) {
      for (const g of groups) for (const h of g.hooks) {
        const script = h.command.match(/run\.sh" (\S+)/)[1];
        assert.ok(result.files.has(`${dir}scripts/${script}`), `${path} runs missing ${script}`);
        assert.ok(result.files.has(`${dir}scripts/_hooklib.py`), `${path} lacks _hooklib.py`);
      }
    }
  }
  const market = JSON.parse(result.files.get(".claude-plugin/marketplace.json"));
  for (const p of market.plugins) assert.ok(result.files.has(`${p.source.slice(2)}/.claude-plugin/plugin.json`));
});

test("custom org rules become path-scoped rule files", () => {
  const { profile } = decide(sampleAnswers);
  const rule = plan(profile).files.get("plugins/sample-core/rules/org-money.md");
  assert.match(rule, /^---\npaths:\n  - "\*\*\/\*\.py"/);
  assert.match(rule, /banker's rounding/);
});

test("every catalog module has files or hooks, and requirements exist", () => {
  const catalog = loadCatalog();
  for (const m of Object.values(catalog)) {
    for (const r of m.requires) assert.ok(catalog[r], `${m.id} requires unknown ${r}`);
    const filesDir = join(ROOT, "plugins/mekhor/templates/modules", m.id, "files");
    assert.ok((existsSync(filesDir) && readdirSync(filesDir).length) || m.hooks, `${m.id} is empty`);
  }
});

test("regenerating keeps hand-edited files unless forced", () => {
  const out = mkdtempSync(join(tmpdir(), "mekhor-gen-"));
  const result = plan(decide(minimal).profile);
  write(result, out);
  const target = join(out, "plugins/tiny-co-core/skills/explain-ticket/SKILL.md");
  writeFileSync(target, "edited by hand\n");
  const again = write(plan(decide(minimal).profile), out);
  assert.deepEqual(again.keptEdited, ["plugins/tiny-co-core/skills/explain-ticket/SKILL.md"]);
  assert.equal(readFileSync(target, "utf8"), "edited by hand\n");
  const forced = write(plan(decide(minimal).profile), out, { force: true });
  assert.ok(forced.updated.includes("plugins/tiny-co-core/skills/explain-ticket/SKILL.md"));
});

test("refuses to write into a folder mekhor didn't generate", () => {
  const out = mkdtempSync(join(tmpdir(), "mekhor-gen-"));
  writeFileSync(join(out, "something.txt"), "x");
  assert.throws(() => write(plan(decide(minimal).profile), out), /not empty/);
});

test("invalid profiles are rejected with readable errors", () => {
  const { profile } = decide(minimal);
  const bad = { ...profile, org: { ...profile.org, prefix: "Bad Prefix" }, tracker: { type: "jira" }, autonomy: { build: "yolo", review: "maybe" } };
  const errors = plan(bad).errors.join("\n");
  assert.match(errors, /org.prefix/);
  assert.match(errors, /tracker.projects/);
  assert.match(errors, /autonomy.build/);
  assert.match(errors, /autonomy.review/);
});

test("regenerating bumps the version, deletes dropped skills and records what changed", async () => {
  const { generate } = await import("../plugins/mekhor/generator/generate.mjs");
  const out = mkdtempSync(join(tmpdir(), "mekhor-ver-"));
  const first = generate(decide(sampleAnswers).profile, out);
  assert.equal(first.version, "0.1.0");
  assert.ok(first.first);
  const same = generate(decide(sampleAnswers).profile, out);
  assert.equal(same.bump, null);
  assert.equal(same.version, "0.1.0");

  const draftNoRelease = { ...sampleAnswers, "autonomy.pr": "draft", artifacts: sampleAnswers.artifacts.filter((a) => a !== "release_notes") };
  const minor = generate(decide(draftNoRelease).profile, out);
  assert.equal(minor.bump, "minor");
  assert.equal(minor.version, "0.2.0");
  assert.ok(minor.summary.removed.includes("Release note"));
  assert.ok(minor.summary.settings.some((s) => s.startsWith("Pull requests: ready → draft")));
  assert.ok(!existsSync(join(out, "plugins/sample-docs/skills/release-note")), "dropped skill folder is gone");
  assert.equal(JSON.parse(readFileSync(join(out, ".claude-plugin/marketplace.json"), "utf8")).plugins[0].version, "0.2.0");
  assert.match(readFileSync(join(out, "CHANGELOG.md"), "utf8"), /## 0\.2\.0[\s\S]*Removed: Release note[\s\S]*## 0\.1\.0/);

  const patch = generate(decide({ ...draftNoRelease, "scm.mergePolicy": "rebase" }).profile, out);
  assert.equal(patch.bump, "patch");
  assert.equal(patch.version, "0.2.1");
});

test("a dropped skill that was edited by hand is kept, not deleted", async () => {
  const { generate } = await import("../plugins/mekhor/generator/generate.mjs");
  const out = mkdtempSync(join(tmpdir(), "mekhor-ver-"));
  generate(decide(sampleAnswers).profile, out);
  const skill = join(out, "plugins/sample-docs/skills/release-note/SKILL.md");
  writeFileSync(skill, "our own version\n");
  const g = generate(decide({ ...sampleAnswers, artifacts: sampleAnswers.artifacts.filter((a) => a !== "release_notes") }).profile, out);
  assert.deepEqual(g.report.keptRemoved, ["plugins/sample-docs/skills/release-note/SKILL.md"]);
  assert.equal(readFileSync(skill, "utf8"), "our own version\n");
});

test("the getting-started guide follows the org's roles and choices", async () => {
  const { guide } = await import("../plugins/mekhor/generator/guide.mjs");
  const g = guide(decide(sampleAnswers).profile);
  assert.deepEqual(g.roles.map((r) => r.label).slice(0, 2), ["Developers", "Business stakeholders"]);
  assert.ok(g.roles[0].install.includes("claude plugin install sample-python@sample"));
  assert.ok(g.roles[0].first.some((c) => c.example === "/sample-core:implement-ticket ORD-123"));
  const planOnly = guide(decide({ ...minimal, "autonomy.build": "plan" }).profile);
  assert.match(planOnly.plugins[0].commands.find((c) => c.command.endsWith("implement-ticket")).what, /developer to code/);
  assert.equal(planOnly.plugins.some((p) => p.name.endsWith("-docs")), false);
  const files = plan(decide(sampleAnswers).profile).files;
  assert.match(files.get("GETTING-STARTED.md"), /# Getting started with Sample Org/);
  assert.match(files.get("README.md"), /GETTING-STARTED\.md/);
});

test("suggested community skills are optional, recommended by answers, and bundled as unmodified copies", async () => {
  const { COMMUNITY, recommendations } = await import("../plugins/mekhor/generator/community.mjs");
  const { guide } = await import("../plugins/mekhor/generator/guide.mjs");
  assert.ok(COMMUNITY.every((c) => c.repo.startsWith("https://github.com/") && c.licence && c.source && c.skills.length && c.uses.length));
  assert.ok(!COMMUNITY.some((c) => /lemo-opuscar|superpowers/.test(c.repo)), "excluded skills stay out of the catalogue");
  for (const c of COMMUNITY) for (const s of c.skills) {
    assert.ok(existsSync(join(ROOT, "plugins/mekhor/templates/community", c.source, "skills", s, "SKILL.md")), `${c.source}/${s} is pinned`);
  }

  const none = decide(sampleAnswers).profile;
  assert.deepEqual(none.community, [], "nothing is chosen by default");
  const plainFiles = plan(none).files;
  assert.ok(![...plainFiles.keys()].some((f) => f.startsWith("plugins/mattpocock-skills") || f === "THIRD-PARTY-NOTICES.md"));
  assert.equal(JSON.parse(plainFiles.get("plugins/sample-core/.claude-plugin/plugin.json")).dependencies, undefined);
  const recs = recommendations(decide(sampleAnswers).answers);
  assert.ok(recs["grill-me"] && recs.humanizer && recs["emil-design"], "recommended from roles, documents and a Vue frontend");
  assert.equal(recs["differential-review"], undefined, "security review is opt-in only");

  const chosen = decide({ ...sampleAnswers, communitySkills: ["grill-me", "humanizer", "differential-review", "not-a-skill"] }).profile;
  assert.deepEqual(chosen.community, ["grill-me", "humanizer", "differential-review"], "unknown ids are dropped");
  const files = plan(chosen).files;
  // only the chosen skills (plus their companions) are bundled, each in its own plugin
  assert.ok(files.has("plugins/mattpocock-skills/skills/grill-me/SKILL.md"));
  assert.ok(files.has("plugins/mattpocock-skills/skills/grilling/SKILL.md"));
  assert.ok(!files.has("plugins/mattpocock-skills/skills/tdd/SKILL.md"), "unchosen skills are left out");
  assert.ok(files.has("plugins/mattpocock-skills/LICENSE"));
  assert.ok(files.has("plugins/differential-review/agents/adversarial-modeler.md"), "the skill's helper agent comes with it");
  // unmodified copies
  const tpl = (rel) => readFileSync(join(ROOT, "plugins/mekhor/templates/community", rel));
  assert.equal(Buffer.compare(files.get("plugins/humanizer/skills/humanizer/SKILL.md"), tpl("humanizer/skills/humanizer/SKILL.md")), 0);
  // installing core installs them; the marketplace lists them
  const core = JSON.parse(files.get("plugins/sample-core/.claude-plugin/plugin.json"));
  assert.deepEqual(core.dependencies.map((d) => d.name).sort(), ["differential-review", "humanizer", "mattpocock-skills"]);
  const market = JSON.parse(files.get(".claude-plugin/marketplace.json"));
  for (const n of ["mattpocock-skills", "humanizer", "differential-review"]) assert.ok(market.plugins.some((p) => p.name === n && p.source === `./plugins/${n}`));
  // the workflow knows when to use them
  for (const pl of ["sample-core", "sample-docs"]) {
    const doc = files.get(`plugins/${pl}/resources/community.md`);
    assert.match(doc, /## Interviews and clarifying questions[\s\S]*mattpocock-skills:grilling/);
    assert.match(doc, /## Finishing written documents[\s\S]*humanizer:humanizer/);
  }
  assert.match(files.get("plugins/sample-core/skills/implement-ticket/SKILL.md"), /resources\/community\.md/);
  assert.match(files.get("THIRD-PARTY-NOTICES.md"), /## differential-review[\s\S]*CC BY-SA 4\.0[\s\S]*unmodified/);
  const md = files.get("GETTING-STARTED.md");
  assert.match(md, /## Community skills included in your plugins/);
  assert.match(md, /\/mattpocock-skills:grill-me/);
  assert.equal(guide(none).community.length, 0);
  assert.match(plan({ ...chosen, community: ["bogus"] }).errors.join(), /unknown community skill "bogus"/);
});

test("the optional community step never blocks setup", () => {
  const section = SECTIONS.find((s) => s.id === "community");
  assert.ok(section?.optional);
  assert.equal(missing(sampleAnswers).length, 0);
});

test("the workflow check passes a fresh generation and catches output that drifts from the choices", async () => {
  const { generateAndVerify } = await import("../plugins/mekhor/generator/generate.mjs");
  const { verifyGenerated } = await import("../plugins/mekhor/generator/verify.mjs");
  const { rmSync, unlinkSync } = await import("node:fs");
  const check = (dir) => verifyGenerated(dir, { answers: sampleAnswers, live: false });
  const failed = (v) => v.checks.filter((c) => c.status === "fail").map((c) => c.name);

  // every real generation runs the check
  const out = mkdtempSync(join(tmpdir(), "mekhor-verify-"));
  const g = await generateAndVerify(decide(sampleAnswers).profile, out, { answers: sampleAnswers });
  assert.ok(g.verify, "generateAndVerify returns the check");
  const fresh = check(out);
  assert.deepEqual(failed(fresh), []);
  assert.equal(fresh.warned, 0);
  assert.ok(fresh.passed > 30);

  // an explain-only, single-repo org passes too (skills correctly left out)
  const tiny = mkdtempSync(join(tmpdir(), "mekhor-verify-"));
  write(plan(decide(minimal).profile), tiny);
  assert.deepEqual(failed(verifyGenerated(tiny, { answers: minimal, live: false })), []);

  // drift: a skill the admin chose is missing, a setting is wrong, a placeholder is left unrendered
  rmSync(join(out, "plugins/sample-core/skills/pr-address"), { recursive: true });
  const orgMd = join(out, "plugins/sample-core/resources/org.md");
  writeFileSync(orgMd, readFileSync(orgMd, "utf8").replace("**review: repair**", "**review: verify**"));
  const debuggerMd = join(out, "plugins/sample-core/agents/debugger.md");
  writeFileSync(debuggerMd, readFileSync(debuggerMd, "utf8") + "\nAsk {{owner}}.\n");
  unlinkSync(join(out, "plugins/sample-core/hooks/scripts/guard_files.py"));
  const drifted = check(out);
  assert.equal(drifted.ok, false);
  const names = failed(drifted).join("\n");
  assert.match(names, /PRs = ready: pr-address included/);
  assert.match(names, /org\.md states "review: repair"/);
  assert.match(names, /No template placeholders left unfilled/);
  assert.match(names, /sample-core: every hook points at a script that exists/);
  // a hand edit on its own is a note, not a failure
  assert.ok(drifted.checks.some((c) => c.status === "warn" && /edited by hand/.test(c.detail)));
});

test("any language works: catalogue stacks, custom ones and unknown ids all generate, none are rejected", async () => {
  const { verifyGenerated } = await import("../plugins/mekhor/generator/verify.mjs");
  const answers = { ...minimal, "autonomy.build": "gated", stacks: ["java", "go", "rust"], "stackOptions.java.framework": "spring-boot",
    "stacks.custom": [{ name: "Elixir", files: "**/*.ex, **/*.exs", format: "mix format {file}", check: "mix credo", notes: "Phoenix contexts own their data." }] };
  const { profile, rationale } = decide(answers);
  assert.deepEqual(profile.stacks, ["java", "go", "rust", "elixir"]);
  assert.ok(rationale.some((r) => r.module === "stack-elixir" && /Elixir/.test(r.why)));
  const result = plan(profile);
  assert.deepEqual(result.errors, []);
  const f = result.files;
  // a catalogue language gets its idioms and the org's tooling; a custom one gets the admin's notes
  assert.match(f.get("plugins/tiny-co-java/rules/java-conventions.md"), /paths:\n  - "\*\*\/\*\.java"[\s\S]*framework: `spring-boot`[\s\S]*Constructor injection/);
  assert.match(f.get("plugins/tiny-co-elixir/rules/elixir-conventions.md"), /"\*\*\/\*\.exs"[\s\S]*Phoenix contexts own their data/);
  assert.deepEqual(JSON.parse(f.get("plugins/tiny-co-elixir/resources/stack.json")).check, ["mix", "credo"]);
  assert.match(f.get("plugins/tiny-co-go/hooks/hooks.json"), /format_any\.py[\s\S]*verify_any\.py/);
  // the language-agnostic principles and discipline cover every language's files
  for (const rule of ["engineering-principles", "coding-discipline"]) {
    const text = f.get(`plugins/tiny-co-core/rules/${rule}.md`);
    for (const g of ["**/*.java", "**/*.go", "**/*.rs", "**/*.ex", "**/*.py"]) assert.ok(text.includes(`"${g}"`), `${rule} covers ${g}`);
  }
  // the reviewer applies them, with the new-code vs existing-code rule
  assert.match(f.get("plugins/tiny-co-core/agents/code-reviewer.md"), /engineering-principles\.md[\s\S]*New code[\s\S]*established pattern is not a finding/);
  // and the workflow check confirms it all on disk
  const out = mkdtempSync(join(tmpdir(), "mekhor-poly-"));
  write(result, out);
  const v = verifyGenerated(out, { answers, live: false });
  assert.deepEqual(v.checks.filter((c) => c.status === "fail").map((c) => c.name), []);
  assert.ok(v.checks.some((c) => c.name === "Elixir: your conventions notes reach Claude" && c.status === "pass"));

  // a stack id nobody described still generates a working plugin; only an unusable id is refused
  const cobol = plan({ ...profile, stacks: ["cobol"], customStacks: undefined });
  assert.deepEqual(cobol.errors, []);
  assert.match(cobol.files.get("plugins/tiny-co-cobol/rules/cobol-conventions.md"), /idiomatic cobol/i);
  assert.match(plan({ ...profile, stacks: ["Bad Name"] }).errors.join(), /lowercase name/);
});

test("the blueprint: presets, must vs pattern, reference repos, and every skill uses it", async () => {
  const { verifyGenerated } = await import("../plugins/mekhor/generator/verify.mjs");
  // the presets alone give a complete blueprint
  const preset = decide({ ...minimal, "autonomy.build": "gated" }).profile.blueprint;
  assert.equal(preset.architecture, "layered");
  assert.deepEqual(preset.rules.map((r) => r.id).slice(0, 6), ["BP-ARCH-1", "BP-DATA-1", "BP-API-1", "BP-API-2", "BP-API-3", "BP-TEST-1"]);
  assert.ok(preset.rules.some((r) => r.id === "BP-SVC-1" && /health/i.test(r.title)));
  assert.equal(decide({ ...minimal, roles: ["business"] }).profile.blueprint, undefined, "no developers, no blueprint");

  const answers = { ...minimal, "autonomy.build": "gated", "blueprint.architecture": "vertical-slices",
    "blueprint.references": [{ repo: "payments-api", for: "service", note: "layout and CI" }],
    "workspace.repos": [{ path: "payments-api", name: "payments-api" }],
    "blueprint.rules": [{ title: "Money is integer cents", level: "must", body: "Never float for money; integer cents everywhere.", paths: "**/billing/**" },
      { title: "Feature folders are named after the use case", body: "features/create-order, not features/orders." }] };
  const { profile, rationale } = decide(answers);
  assert.ok(rationale.some((r) => r.module === "blueprint") && rationale.some((r) => r.module === "skill-new-service" && /reference repo/.test(r.why)));
  const f = plan(profile).files;
  const doc = f.get("plugins/tiny-co-core/resources/blueprint.md");
  assert.match(doc, /## Must \(all code\)[\s\S]*BP-DATA-1[\s\S]*BP-ORG-1: Money is integer cents[\s\S]*## Patterns \(new code\)[\s\S]*BP-ARCH-1[\s\S]*vertical slices/);
  assert.match(doc, /\*\*payments-api\*\*: the reference for new services\. Copy: layout and CI/);
  assert.match(doc, /surrounding code's pattern wins/);
  // on every edit: must rules in full, patterns as reminders; a path-scoped must rule gets its own file
  const injected = f.get("plugins/tiny-co-core/rules/blueprint.md");
  assert.match(injected, /\*\*BP-DATA-1\*\* Data ownership: Each service owns its data/);
  assert.match(injected, /new code only[\s\S]*\*\*BP-ARCH-1\*\* Architecture inside a service/);
  assert.ok(injected.includes(`"**/*.go"`) && !injected.includes("BP-ORG-1"));
  assert.match(f.get("plugins/tiny-co-core/rules/blueprint-bp-org-1.md"), /paths:\n  - "\*\*\/billing\/\*\*"[\s\S]*BP-ORG-1\*\* Money is integer cents/);
  assert.match(f.get("plugins/tiny-co-core/resources/org.md"), /## How we build[\s\S]*resources\/blueprint\.md[\s\S]*payments-api/);
  // the skills and the reviewer use it
  for (const rel of ["skills/implement-ticket/SKILL.md", "skills/new-service/SKILL.md", "agents/code-reviewer.md"]) assert.match(f.get(`plugins/tiny-co-core/${rel}`), /resources\/blueprint\.md/, rel);
  assert.match(f.get("plugins/tiny-co-core/agents/code-reviewer.md"), /\*\*must\*\* rule broken anywhere → `must`[\s\S]*\*\*pattern\*\* rule broken by new code → `should`/);
  // new-service follows the build setting
  assert.ok(!plan(decide({ ...answers, "autonomy.build": "explain" }).profile).files.has("plugins/tiny-co-core/skills/new-service/SKILL.md"));
  assert.ok(plan(decide({ ...answers, "autonomy.build": "plan" }).profile).files.has("plugins/tiny-co-core/skills/new-service/SKILL.md"));

  // the workflow check: all pass, then catches drift and warns about an unknown reference repo
  const out = mkdtempSync(join(tmpdir(), "mekhor-bp-"));
  write(plan(profile), out);
  const ok = verifyGenerated(out, { answers, live: false });
  assert.deepEqual(ok.checks.filter((c) => c.status !== "pass").map((c) => c.name), []);
  assert.ok(ok.checks.filter((c) => c.group === "blueprint").length >= 15);
  const rule = join(out, "plugins/tiny-co-core/rules/blueprint-bp-org-1.md");
  writeFileSync(rule, readFileSync(rule, "utf8").replace("Never float for money", "Prefer decimals"));
  const unknownRef = { ...answers, "workspace.repos": [{ path: "web", name: "web" }] };
  const drifted = verifyGenerated(out, { answers: unknownRef, live: false });
  assert.ok(drifted.checks.some((c) => c.status === "fail" && c.name === "BP-ORG-1 is shown to Claude on every matching edit"));
  assert.ok(drifted.checks.some((c) => c.status === "warn" && /payments-api is one of your repos/.test(c.name)));
});

test("org knowledge: seeded from onboarding, read by skills, grown by PRs that regeneration never touches", async () => {
  const { generate } = await import("../plugins/mekhor/generator/generate.mjs");
  const { verifyGenerated } = await import("../plugins/mekhor/generator/verify.mjs");
  const answers = { ...sampleAnswers, "knowledge.routing": [{ signal: "Component: Checkout", repo: "orders", note: "Except refunds: billing" }, { signal: "", repo: "web" }] };
  const { profile, rationale } = decide(answers);
  assert.deepEqual(profile.knowledge.routing, [{ signal: "Component: Checkout", repo: "orders", note: "Except refunds: billing" }], "empty rows dropped");
  assert.ok(rationale.some((r) => r.module === "knowledge" && /1 routing hints/.test(r.why)));
  assert.equal(decide({ ...minimal, roles: ["business"] }).profile.modules.includes("knowledge"), false);

  const f = plan(profile).files;
  const seeded = f.get("plugins/sample-core/resources/knowledge/onboarding.md");
  assert.match(seeded, /\| orders \| service \| dotnet \| team-orders \| Checkout/);
  assert.match(seeded, /\| Component: Checkout \| orders \| Except refunds: billing \|/);
  assert.equal(f.get("plugins/sample-docs/resources/knowledge/onboarding.md"), seeded, "docs plugin gets its own copy");
  assert.ok(![...f.keys()].some((k) => k.includes("/knowledge/learned/")), "the generator never writes learned/");
  for (const s of ["investigate-bug", "explain-ticket", "implement-ticket"]) assert.match(f.get(`plugins/sample-core/skills/${s}/SKILL.md`), /mechanisms\/knowledge\.md/, s);
  assert.match(f.get("plugins/sample-core/skills/investigate-bug/SKILL.md"), /Knowledge first/);
  assert.match(f.get("plugins/sample-core/skills/learn/SKILL.md"), /git clone --depth 1 https:\/\/github\.com\/example\/sample-marketplace[\s\S]*plugins\/sample-core\/resources\/knowledge\/learned/);
  assert.match(f.get("plugins/sample-core/resources/mechanisms/knowledge.md"), /\.mekhor\/proposals\/[\s\S]*Never propose secrets/);

  // a learned file merged by PR survives regeneration untouched, and isn't reported as a hand edit
  const out = mkdtempSync(join(tmpdir(), "mekhor-know-"));
  generate(profile, out);
  const { mkdirSync } = await import("node:fs");
  const learned = join(out, "plugins/sample-core/resources/knowledge/learned/routing.md");
  mkdirSync(join(learned, ".."), { recursive: true });
  writeFileSync(learned, "# Routing\n\n- **Exports bugs are billing** · evidence: BUG-1\n");
  const again = generate(decide({ ...answers, "knowledge.routing": [] }).profile, out);
  assert.equal(readFileSync(learned, "utf8"), "# Routing\n\n- **Exports bugs are billing** · evidence: BUG-1\n");
  assert.ok(![...again.report.removed, ...again.report.keptEdited].some((x) => x.includes("learned/")));
  assert.doesNotMatch(readFileSync(join(out, "plugins/sample-core/resources/knowledge/onboarding.md"), "utf8"), /Component: Checkout/, "the seeded file follows the answers");

  // the workflow check confirms it, and warns when a hint points at an unknown repo
  const out2 = mkdtempSync(join(tmpdir(), "mekhor-know2-"));
  write(plan(profile), out2);
  const v = verifyGenerated(out2, { answers, live: false });
  assert.deepEqual(v.checks.filter((c) => c.status === "fail").map((c) => c.name), []);
  assert.ok(v.checks.some((c) => c.name === 'Routing hint "Component: Checkout" → orders' && c.status === "pass"));
  const typo = { ...answers, "knowledge.routing": [{ signal: "Exports", repo: "reportz" }] };
  const out3 = mkdtempSync(join(tmpdir(), "mekhor-know3-"));
  write(plan(decide(typo).profile), out3);
  assert.ok(verifyGenerated(out3, { answers: typo, live: false }).checks.some((c) => c.status === "warn" && /reportz is one of your repos/.test(c.name)));
});

test("the repo scan recognises every catalogue language", async () => {
  const { scanWorkspace } = await import("../plugins/mekhor/generator/scan.mjs");
  const { execFileSync } = await import("node:child_process");
  const { mkdirSync } = await import("node:fs");
  const ws = mkdtempSync(join(tmpdir(), "mekhor-scan-"));
  const repos = { "a-go": ["go.mod"], "b-rust": ["Cargo.toml"], "c-java": ["pom.xml"], "d-ruby": ["Gemfile"], "e-php": ["composer.json"], "f-net": ["Api.csproj"], "g-mystery": ["README.md"] };
  for (const [name, marks] of Object.entries(repos)) {
    mkdirSync(join(ws, name)); execFileSync("git", ["init", "-q"], { cwd: join(ws, name) });
    for (const m of marks) writeFileSync(join(ws, name, m), "");
  }
  const found = Object.fromEntries(scanWorkspace(ws).repos.map((r) => [r.name, r.stack]));
  assert.deepEqual(found, { "a-go": ["go"], "b-rust": ["rust"], "c-java": ["java"], "d-ruby": ["ruby"], "e-php": ["php"], "f-net": ["dotnet"], "g-mystery": ["other"] });
});

test("the live smoke test skips cleanly when the org has no build workflow", async () => {
  const { runSmoke } = await import("../plugins/mekhor/generator/smoke.mjs");
  const out = mkdtempSync(join(tmpdir(), "mekhor-smoke-"));
  write(plan(decide(minimal).profile), out); // build = explain: no implement-ticket
  const r = runSmoke(out);
  assert.equal(r.ok, true);
  assert.equal(r.checks[0].status, "skip");
  assert.match(r.checks[0].detail, /Explain only/);
});
