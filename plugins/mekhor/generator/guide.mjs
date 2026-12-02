// The "start using it" guide for an org's generated plugins: who installs what, the first commands
// to try, what each command does, and what the guardrails block. Pure module (no Node imports): the
// dashboard renders it in the browser and the generator writes it as GETTING-STARTED.md.

import { byId as COMMUNITY_BY_ID, DISCLAIMER, REVIEWED, STEPS } from "./community.mjs";
import { stackInfo } from "./stacks.mjs";

// What implement-ticket does after the build, by the org's autonomy.review setting.
const REVIEW_STEP = {
  report: " Then a separate reviewer checks the change and Claude lists what it found.",
  repair: " Then a separate reviewer checks the change, and Claude fixes the must-fix findings and re-checks, up to 3 rounds.",
};

const COMMANDS = {
  "skill-setup": { plugin: "core", name: "setup", arg: "", what: "Run once in each repo. Detects the stack and the commands that prove a change works (lint, types, build, tests) and saves them for the other commands." },
  "skill-explain-ticket": { plugin: "core", name: "explain-ticket", arg: "{ticket}", what: "Explains a ticket in plain words: what's asked, where it lands in the code, which other services it touches, and what to ask before starting." },
  "skill-implement-ticket": { plugin: "core", name: "implement-ticket", arg: "{ticket}", what: "Reads the ticket, branches from the latest main, asks only the questions that change the approach, and writes a plan. After you approve, builds it test-first and verifies. Leaves the changes for you to review; never commits or pushes.", planOnly: "Reads the ticket, branches from the latest main and writes the implementation plan for a developer to code. Your org chose to keep coding with people." },
  "skill-pr-open": { plugin: "core", name: "pr-open", arg: "", what: "Reviews your branch, runs the repo's checks, writes the title and description in your PR template, links the ticket, and opens the pull request after you confirm." },
  "skill-pr-address": { plugin: "core", name: "pr-address", arg: "{pr}", what: "Collects the unresolved review comments on a pull request, makes the requested fixes, re-runs the checks, and replies on each thread." },
  "skill-new-service": { plugin: "core", name: "new-service", arg: "orders-api", what: "Starts a new service the way your organisation builds them: copies the reference repo's structure, follows the blueprint, plans it, and after you approve scaffolds it test-first with every must-have (health, logging, tracing, Dockerfile, CI, README), then verifies and reviews it. Never pushes or creates the remote repo." },
  "skill-learn": { plugin: "core", name: "learn", arg: "\"exports bugs belong to reporting-api\"", what: "Shares something you learned (where a kind of ticket really lands, who owns what, a gotcha) as a pull request on your marketplace repo. Other skills propose these as they work; a maintainer reviews and merges them, and everyone gets them on the next update." },
  "skill-investigate-bug": { plugin: "core", name: "investigate-bug", arg: "{ticket}", what: "Finds a bug's root cause with file and line evidence, checks who else is affected, and proposes a fix with the test that proves it. Changes nothing unless you ask. You can also paste an error message instead of a ticket." },
  "skill-map-workspace": { plugin: "core", name: "map-workspace", arg: "", what: "Builds the architecture map from the repos cloned on your machine. Run it from the folder that holds them. Planning and debugging use the map to see which service calls which." },
  "skill-feedback": { plugin: "core", name: "feedback", arg: "", what: "Reports a command or hook that did the wrong thing to the team that maintains these plugins, without sharing your code or ticket contents." },
  "skill-create-brd": { plugin: "docs", name: "create-brd", arg: "", what: "Turns a business request into a Business Requirements Document through a short interview: the problem, who it affects, the value, scope and success measures. Paste the request after the command." },
  "skill-create-frd": { plugin: "docs", name: "create-frd", arg: "{ticket}", what: "Turns a BRD or a thin ticket into a Functional Requirements Document with flows, business rules and testable acceptance criteria, through a business-analyst interview." },
  "skill-create-tech-plan": { plugin: "docs", name: "create-tech-plan", arg: "{ticket}", what: "Plans a feature that spans services: maps the current system, agrees contracts and rollout order with the architect, and files one work package per repo that implement-ticket builds from." },
  "skill-write-tech-doc": { plugin: "docs", name: "write-tech-doc", arg: "\"how invoicing works\"", what: "Writes a short technical brief about part of the system, grounded in the code with file and line references, and publishes it only after you approve." },
  "skill-release-note": { plugin: "docs", name: "release-note", arg: "v2.4.0..v2.5.0", what: "Writes release notes from the merged pull requests and tickets in a release, with user-facing changes first." },
};

const AGENTS = {
  "agent-code-reviewer": { name: "code-reviewer", ask: "\"review my changes\"", what: "A read-only reviewer that checks correctness, security, contracts and tests. It remembers its findings per branch, so the second review only checks what changed. pr-open runs it for you." },
  "agent-debugger": { name: "debugger", ask: "\"find the root cause of this error\"", what: "Works through competing explanations for a bug and reports the one the evidence supports. investigate-bug uses it." },
};

const ROLES = {
  developers: { label: "Developers", plugins: ["core", "stacks"], first: ["skill-setup", "skill-explain-ticket", "skill-implement-ticket", "skill-pr-open"] },
  business: { label: "Business stakeholders", plugins: ["docs"], first: ["skill-create-brd"] },
  ba_po: { label: "Business analysts and product owners", plugins: ["docs", "core"], first: ["skill-create-frd", "skill-explain-ticket"] },
  architects: { label: "Architects and tech leads", plugins: ["core", "docs"], first: ["skill-map-workspace", "skill-create-tech-plan", "skill-new-service"] },
  qa: { label: "QA engineers", plugins: ["core"], first: ["skill-explain-ticket", "skill-investigate-bug"] },
  ops: { label: "DevOps, SRE and support engineers", plugins: ["core"], first: ["skill-investigate-bug"] },
};


export function guide(profile) {
  const p = profile.org.prefix;
  const market = profile.org.marketplace || p;
  const has = (m) => profile.modules.includes(m) || m === "skill-setup";
  const key = profile.tracker.projects?.[0]?.key;
  const ticket = profile.tracker.type === "github" ? "#123" : `${key || "PROJ"}-123`;
  const hasDocs = profile.modules.some((m) => COMMANDS[m]?.plugin === "docs");
  const pluginName = (short) => `${p}-${short}`;
  const command = (id) => {
    const c = COMMANDS[id];
    const arg = c.arg.replace("{ticket}", ticket).replace("{pr}", "318");
    return {
      id,
      command: `/${pluginName(c.plugin)}:${c.name}`,
      example: `/${pluginName(c.plugin)}:${c.name}${arg ? " " + arg : ""}`,
      what: id !== "skill-implement-ticket" ? c.what : profile.autonomy?.build === "plan" ? c.planOnly : c.what.replace(" Leaves the changes", `${REVIEW_STEP[profile.autonomy?.review || "repair"] || ""} Leaves the changes`),
    };
  };

  const plugins = [{ name: pluginName("core"), about: "The engineering workflow, the guardrails and the architecture map. Everyone installs this one.", commands: Object.keys(COMMANDS).filter((m) => COMMANDS[m].plugin === "core" && has(m)).map(command), agents: Object.keys(AGENTS).filter(has).map((m) => AGENTS[m]) }];
  if (hasDocs) plugins.push({ name: pluginName("docs"), about: "Requirements and documentation: BRDs, FRDs, technical plans, tech docs and release notes.", commands: Object.keys(COMMANDS).filter((m) => COMMANDS[m].plugin === "docs" && has(m)).map(command), agents: [] });
  for (const s of profile.stacks || []) { const label = stackInfo(s, profile.customStacks).label; plugins.push({ name: pluginName(s), about: `${label} conventions. Nothing to run: its rules appear automatically when Claude edits ${label} files${profile.enforcement === "advise" ? "" : ", and its checks stop Claude finishing with lint errors or leftover debug code"}.`, commands: [], agents: [] }); }

  const install = (short) => `claude plugin install ${pluginName(short)}@${market}`;
  const roles = (profile.roles || ["developers"]).filter((r) => ROLES[r]).map((r) => {
    const role = ROLES[r];
    const shorts = [...new Set(role.plugins.flatMap((x) => (x === "stacks" ? profile.stacks || [] : x === "docs" && !hasDocs ? [] : [x])))];
    if (!shorts.includes("core")) shorts.unshift("core");
    return { label: role.label, install: shorts.map(install), first: role.first.filter(has).map(command) };
  });

  const guardrails = [];
  if (profile.modules.includes("guard-commands")) guardrails.push("Commands that destroy work or data are blocked: rm -rf outside build folders, git reset --hard, git clean, git stash, force pushes, branch -D and DROP TABLE. You can still approve one by hand.");
  if (profile.modules.includes("guard-files")) guardrails.push("Claude can't edit .env files, keys and credential files, or edit lockfiles by hand.");
  if (profile.modules.includes("session-context")) guardrails.push("Each session starts knowing the branch, any uncommitted changes, and whether the repo has been set up.");
  if ((profile.stacks || []).length) guardrails.push(`${profile.org.name}'s coding conventions are shown to Claude the moment it edits a matching file.`);
  if (profile.autonomy) guardrails.push(`Claude ${profile.autonomy.trackerWrites === "never" ? "never writes to the tracker" : profile.autonomy.trackerWrites === "ask" ? "asks before every write to the tracker" : "makes routine tracker moves itself and asks before anything else"}.`);

  const repo = profile.org.repoUrl || "<your marketplace repo URL>";
  return {
    org: profile.org.name,
    addMarketplace: `claude plugin marketplace add ${repo}`,
    updateMarketplace: `claude plugin marketplace update ${market}`,
    plugins,
    roles,
    guardrails,
    map: profile.modules.includes("architecture-map") ? `Run /${pluginName("core")}:map-workspace once from the folder that holds your cloned repos, and again when services change. Planning, debugging and review use it to see which service calls which.` : null,
    community: (profile.community || []).map((id) => COMMUNITY_BY_ID[id]).filter(Boolean).map(({ recommend, ...c }) => ({ ...c, usedIn: c.uses.map((u) => STEPS[u.step].title) })),
    communityDisclaimer: DISCLAIMER,
    communityReviewed: REVIEWED,
    herdr: profile.herdr?.enabled ? "Herdr users: run node herdr/install.mjs from the marketplace folder, then switch layouts with Ctrl+Shift+L (Cmd+Shift+L on macOS)." : null,
  };
}

export function guideMarkdown(profile) {
  const g = guide(profile);
  const out = [`# Getting started with ${g.org}'s Claude Code plugins`, "",
    "## 1. Add the marketplace (once per person)", "", "```bash", g.addMarketplace, "```", "",
    "## 2. Install what your role needs", ""];
  for (const r of g.roles) {
    out.push(`**${r.label}**`, "", "```bash", ...r.install, "```", "");
    if (r.first.length) out.push("First commands to try:", "", ...r.first.map((c) => `- \`${c.example}\``), "");
  }
  out.push(`## 3. In each repo you work in`, "", "```", `/${g.plugins[0].name}:setup`, "```", "");
  out.push("## What each plugin gives you", "");
  for (const p of g.plugins) {
    out.push(`### ${p.name}`, "", p.about, "");
    for (const c of p.commands) out.push(`- **\`${c.command}\`**: ${c.what}  `, `  Example: \`${c.example}\``);
    for (const a of p.agents) out.push(`- **${a.name} agent**: ${a.what} Ask Claude ${a.ask}.`);
    if (p.commands.length || p.agents.length) out.push("");
  }
  if (g.guardrails.length) out.push("## Guardrails", "", ...g.guardrails.map((x) => `- ${x}`), "");
  if (g.map) out.push("## Architecture map", "", g.map, "");
  if (g.herdr) out.push("## Herdr workspace", "", g.herdr, "");
  if (g.community.length) {
    out.push("## Community skills included in your plugins", "",
      `These reviewed open-source skills were chosen for your team. They're **already included**: installing \`${g.plugins[0].name}\` installs them too, and the workflow uses them at the steps below. See THIRD-PARTY-NOTICES.md for authors and licences.`, "");
    for (const c of g.community) {
      out.push(`### ${c.name} (by ${c.author})`, "", c.what, "", `- Used by the workflow when: ${c.usedIn.join("; ")}`, `- ${c.runs === "scripts" ? "Runs scripts on your machine" : "Instructions only; runs no scripts"}${c.note ? `. ${c.note}` : ""}`, `- Licence: ${c.licence} · Source: ${c.repo}`);
      for (const [cmd, what] of c.commands) out.push(`- Run it yourself: \`${cmd}\` (${what})`);
      out.push("");
    }
    out.push(`_Reviewed by mekhor on ${g.communityReviewed}. Updates arrive with your plugins once mekhor has reviewed them._`, "");
  }
  out.push("## Getting updates", "", "When the plugins are updated (see CHANGELOG.md), run:", "", "```bash", g.updateMarketplace, "```", "", "then start a new Claude Code session.", "");
  return out.join("\n");
}
