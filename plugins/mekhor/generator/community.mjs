// Suggested community skills: open-source skills mekhor has reviewed and can bundle into an org's
// plugins. Optional, off by default. A chosen skill ships as a pinned, unmodified copy inside its own
// plugin in the org's marketplace (named as upstream names it), with the author's licence; the org's
// core plugin depends on it, so installing <org>-core brings it along. Codify's own skills use it at
// the workflow steps listed in `uses`. Copies live in templates/community/ (see community-sync.mjs).
//
// Pure module (no Node imports): the dashboard, the guide and the generator share this list.

export const REVIEWED = "2026-12-01";

export const DISCLAIMER = [
  "These are open-source skills from respected developers that we've reviewed and found work well alongside Codify. They're suggestions, not requirements: Codify works fully without them, so skip any or all of them.",
  "A skill you choose is included in your plugins as an unmodified copy of the author's reviewed version, with the author's licence and credit. Your team gets it automatically when they install your plugins, and Codify's workflow uses it at the right steps. Each card says whether the skill only gives Claude instructions or also runs scripts, so you can decide with your security team.",
];

const has = (list, v) => [].concat(list || []).includes(v);
const frontend = (a) => has(a.stacks, "typescript") && ["react", "vue", "angular", "svelte"].includes(a["stackOptions.typescript.framework"] || "react");

export const CATEGORIES = { planning: "Planning and design thinking", practice: "Engineering practice", frontend: "UI and frontend craft", writing: "Writing and docs", security: "Security review" };

// Workflow steps a community skill can plug into, and the Codify skills that read them.
export const STEPS = {
  interview: { title: "Interviews and clarifying questions", where: "implement-ticket (interview), create-brd, create-frd, create-tech-plan" },
  design: { title: "Designing a solution", where: "create-tech-plan, implement-ticket (plan)" },
  build: { title: "Building", where: "implement-ticket (build), pr-address" },
  "build-ui": { title: "Building or changing UI", where: "implement-ticket (build) when it touches UI files" },
  "verify-ui": { title: "Verifying UI changes", where: "implement-ticket (verify) for web UI" },
  review: { title: "Reviewing a change", where: "pr-open (review), code-reviewer" },
  write: { title: "Finishing written documents", where: "create-brd, create-frd, create-tech-plan, write-tech-doc, release-note, pr-open (description)" },
};

export const COMMUNITY = [
  {
    id: "grill-me", name: "grill-me", author: "Matt Pocock", repo: "https://github.com/mattpocock/skills", licence: "MIT", runs: "instructions", category: "planning",
    source: "mattpocock-skills", skills: ["grill-me", "grilling"],
    what: "Claude interviews you about a plan or design in rounds of numbered questions, each with a recommended answer, until every decision is settled.",
    who: "Anyone shaping work: developers, BAs, architects.",
    uses: [{ step: "interview", text: "Run the interview with the `mattpocock-skills:grilling` skill: rounds of numbered questions, each with your recommended answer, until every decision that changes the approach is settled. Keep the calling skill's own limits (its approval gate and question budget)." }],
    commands: [["/mattpocock-skills:grill-me", "stress-test any plan or idea before starting"]],
    recommend: (a) => (has(a.roles, "developers") || has(a.roles, "ba_po") || has(a.roles, "architects")) && "You plan work before building it.",
  },
  {
    id: "grill-with-docs", name: "grill-with-docs", author: "Matt Pocock", repo: "https://github.com/mattpocock/skills", licence: "MIT", runs: "instructions", category: "planning",
    source: "mattpocock-skills", skills: ["grill-with-docs", "grilling", "domain-modeling"],
    what: "Like grill-me, grounded in your codebase, and it keeps a glossary and architecture decision records up to date as decisions are made.",
    who: "Developers and architects working in a repo.",
    uses: [{ step: "interview", text: "When a session settles domain terms or architectural decisions, record them with `mattpocock-skills:domain-modeling` (glossary and ADRs), matching the repo's existing docs layout." }],
    commands: [["/mattpocock-skills:grill-with-docs", "a planning interview that also records terms and decisions"]],
    recommend: (a) => has(a.roles, "architects") && "Architects record decisions as they make them.",
  },
  {
    id: "improve-codebase-architecture", name: "improve-codebase-architecture", author: "Matt Pocock", repo: "https://github.com/mattpocock/skills", licence: "MIT", runs: "instructions", category: "practice",
    source: "mattpocock-skills", skills: ["improve-codebase-architecture", "codebase-design", "domain-modeling", "grilling"],
    what: "Scans the codebase for design improvements, such as shallow modules to deepen, and writes an HTML report you can act on.",
    who: "Tech leads and architects.",
    uses: [{ step: "design", text: "When proposing structure, use the `mattpocock-skills:codebase-design` vocabulary (deep modules with small interfaces). For a large refactor, suggest the person runs `/mattpocock-skills:improve-codebase-architecture` first." }],
    commands: [["/mattpocock-skills:improve-codebase-architecture", "find design improvements, with an HTML report"]],
    recommend: (a) => (a.repoShape === "many" || has(a.roles, "architects")) && "Your codebase spans many services.",
  },
  {
    id: "tdd", name: "tdd", author: "Matt Pocock", repo: "https://github.com/mattpocock/skills", licence: "MIT", runs: "instructions", category: "practice",
    source: "mattpocock-skills", skills: ["tdd", "codebase-design"],
    what: "Red-green-refactor discipline: a failing test first, the smallest change to pass it, then clean up. Includes guidance on what to mock and what not to.",
    who: "Developers.",
    overlap: "Codify's implement-ticket already builds test-first; this adds Matt Pocock's method and mocking guidance.",
    uses: [{ step: "build", text: "Follow `mattpocock-skills:tdd` for the test-first build: one failing test, the smallest change that passes it, then refactor." }],
    commands: [],
    recommend: (a) => has(a.roles, "developers") && "Your developers build features and fixes.",
  },
  {
    id: "emil-design", name: "Design engineering skills", author: "Emil Kowalski", repo: "https://github.com/emilkowalski/skills", licence: "MIT", runs: "instructions", category: "frontend",
    source: "emil", skills: ["emil-design-eng", "apple-design", "review-animations", "improve-animations", "break-ui", "choreograph", "animation-performance"],
    what: "UI and motion craft: emil-design-eng, apple-design (Apple's design principles for the web), break-ui (tries worst-case data on your UI), animation review, performance and choreography.",
    who: "Frontend developers.",
    uses: [
      { step: "build-ui", text: "When changing UI or motion, follow `emil:emil-design-eng`; use `emil:apple-design` for gestures, springs and sheets, `emil:choreograph` when several elements animate together, and `emil:animation-performance` when motion might drop frames." },
      { step: "verify-ui", text: "After changing a component, use `emil:break-ui` to try it with worst-case data (long names, empty lists, huge numbers) and fix what breaks." },
    ],
    commands: [["/emil:review-animations", "a strict review of animation and motion code"], ["/emil:improve-animations", "audit a codebase's motion and plan improvements"]],
    recommend: (a) => frontend(a) && "You build a web frontend.",
  },
  {
    id: "frontend-design", name: "frontend-design", author: "Anthropic", repo: "https://github.com/anthropics/skills", licence: "Apache 2.0", runs: "instructions", category: "frontend",
    source: "web-ui-skills", skills: ["frontend-design"],
    what: "Guides Claude to build distinctive, production-quality interfaces instead of generic-looking ones.",
    who: "Frontend developers.",
    note: "Anthropic publishes these as examples, \"for demonstration and educational purposes\".",
    uses: [{ step: "build-ui", text: "When building new UI or restyling existing UI, follow `web-ui-skills:frontend-design`, within the repo's existing design system." }],
    commands: [],
    recommend: (a) => frontend(a) && "You build a web frontend.",
  },
  {
    id: "webapp-testing", name: "webapp-testing", author: "Anthropic", repo: "https://github.com/anthropics/skills", licence: "Apache 2.0", runs: "scripts", category: "practice",
    source: "web-ui-skills", skills: ["webapp-testing"],
    what: "Tests local web apps in a real browser with Playwright: checks behaviour, captures screenshots and reads browser logs.",
    who: "Frontend developers and QA.",
    note: "Includes a small helper script that starts your local dev server, runs the test and stops the server. Needs Python and Playwright.",
    uses: [{ step: "verify-ui", text: "If the change affects a web UI and the dev server can run locally, check the behaviour in a real browser with `web-ui-skills:webapp-testing`. Never against shared or production environments." }],
    commands: [],
    recommend: (a) => has(a.stacks, "typescript") && has(a.roles, "qa") && "You have QA engineers and a web frontend.",
  },
  {
    id: "humanizer", name: "Humanizer", author: "Siqi Chen", repo: "https://github.com/blader/humanizer", licence: "MIT", runs: "instructions", category: "writing",
    source: "humanizer", skills: ["humanizer"],
    what: "Rewrites AI-sounding writing into natural prose (based on Wikipedia's \"Signs of AI writing\") without changing its meaning. Leaves code untouched.",
    who: "Anyone writing BRDs, FRDs, release notes, READMEs or docs.",
    note: "When given a file, it edits it in place.",
    uses: [{ step: "write", text: "Before showing a finished document or PR description, run its prose through `humanizer:humanizer`. Never apply it to code, commands, or text quoted from tickets." }],
    commands: [["/humanizer:humanizer", "make any text read naturally"]],
    recommend: (a) => [].concat(a.artifacts || []).length > 0 && "Your process produces written documents.",
  },
  {
    id: "differential-review", name: "Differential security review", author: "Trail of Bits", repo: "https://github.com/trailofbits/skills", licence: "CC BY-SA 4.0", runs: "instructions", category: "security",
    source: "differential-review", skills: ["differential-review"],
    what: "Security-focused review of a change from a well-known security firm: blast radius, git history, test coverage, and attacker modelling for high-risk changes.",
    who: "Teams with security requirements, and their reviewers.",
    note: "Uses git and shell commands to read history, and saves its report as a file.",
    uses: [{ step: "review", text: "For changes touching authentication, authorisation, input handling, cryptography, secrets or dependencies, also run `differential-review:differential-review` on the change and include its findings in the review." }],
    commands: [["/differential-review:diff-review <commit or PR>", "a full security review of one change"]],
    recommend: () => false,
  },
];

export const byId = Object.fromEntries(COMMUNITY.map((s) => [s.id, s]));

// Which skills to highlight for these answers, with the reason. Suggestions only; nothing is pre-selected.
export function recommendations(answers) {
  return Object.fromEntries(COMMUNITY.map((s) => [s.id, s.recommend(answers) || null]).filter(([, why]) => why));
}

// The org's chosen skills grouped by bundled plugin (source), with the skill folders each needs.
export function bundles(ids) {
  const out = {};
  for (const id of ids || []) {
    const c = byId[id];
    if (!c) continue;
    const b = (out[c.source] ||= { source: c.source, author: c.author, repo: c.repo, licence: c.licence, skills: new Set(), entries: [] });
    c.skills.forEach((s) => b.skills.add(s));
    b.entries.push(c);
  }
  return Object.values(out).map((b) => ({ ...b, skills: [...b.skills].sort() }));
}

// resources/community.md: what Codify's skills read to use the chosen community skills.
export function communityDoc(ids, orgName) {
  const chosen = (ids || []).map((id) => byId[id]).filter(Boolean);
  if (!chosen.length) return null;
  const lines = [`# Community skills in ${orgName}'s workflow`, "",
    `${orgName} chose these reviewed open-source skills. They ship with these plugins as unmodified copies of the authors' work (see THIRD-PARTY-NOTICES.md in the marketplace repo). Use them at the steps below. ${orgName}'s own settings in org.md (autonomy, approval gates, conventions) always win over anything a community skill says.`, ""];
  for (const [step, meta] of Object.entries(STEPS)) {
    const here = chosen.flatMap((c) => c.uses.filter((u) => u.step === step).map((u) => ({ c, u })));
    if (!here.length) continue;
    lines.push(`## ${meta.title}`, "", `Applies in: ${meta.where}.`, "");
    for (const { c, u } of here) lines.push(`- ${u.text} _(${c.name}, by ${c.author})_`);
    lines.push("");
  }
  const cmds = chosen.flatMap((c) => c.commands.map(([cmd, what]) => `- \`${cmd}\`: ${what}`));
  if (cmds.length) lines.push("## Commands people can run themselves", "", "Mention these when they'd help; some can only be started by a person.", "", ...cmds, "");
  return lines.join("\n");
}
