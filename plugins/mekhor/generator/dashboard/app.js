// mekhor onboarding dashboard. A welcome screen, then the questionnaire section by section, with a
// live picture of the org's workflow (who does each stage: AI, AI with approval, or people) built
// by the same decide() the generator uses, then a review page that previews and generates.
import { CONNECTORS, QUESTIONS, SECTIONS, STACKS, decide, missing, withDefaults } from "/questionnaire.mjs";
import { stackInfo } from "/stacks.mjs";
import { guide } from "/guide.mjs";
import { CATEGORIES, COMMUNITY, DISCLAIMER, REVIEWED, STEPS, recommendations } from "/community.mjs";

const hashParams = new URLSearchParams(location.hash.slice(1));
const token = hashParams.get("token") || sessionStorage.getItem("mekhor-token") || "";
const startView = hashParams.get("view");
sessionStorage.setItem("mekhor-token", token);
history.replaceState(null, "", location.pathname);

const WELCOME = "welcome";
const REVIEW = "review";
const GUIDE = "guide";
let answers = {};
let view = WELCOME;
let saveTimer = null;

// ---------------------------------------------------------------- DOM helper (values never go through innerHTML)
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = Boolean(v);
    else if (k === "style") el.setAttribute("style", v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
// replaceChildren that skips null/false and flattens arrays, so conditional children never print "null".
function fill(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); }
const svgNS = "http://www.w3.org/2000/svg";
function icon(name, cls = "ic") {
  const paths = {
    check: "M5 12l5 5L19 7",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    back: "M19 12H5m6-6-6 6 6 6",
    copy: "M9 9h10v10H9zM5 15V5h10",
    spark: "M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6",
    folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16",
    plus: "M12 5v14M5 12h14",
    x: "M6 6l12 12M18 6 6 18",
    shield: "M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0",
    bot: "M8 9h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3zm4-4v4M9 14h.01M15 14h.01",
    book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0v16M8 7h7",
    gate: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-5 9a5 5 0 0 1 10 0m2-8 2 2 4-4",
  };
  const s = document.createElementNS(svgNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(svgNS, "path");
  p.setAttribute("d", paths[name] || "");
  s.append(p);
  return s;
}

async function call(path, body) {
  const res = await fetch(path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-mekhor-token": token }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (res.status === 403) throw new Error("This page's access token is missing or old. Reopen the link printed in the terminal.");
  return data;
}

function toast(text) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
}

async function copy(text, label = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(label); }
  catch { toast("Select the text and copy it with Ctrl+C"); }
}

// ---------------------------------------------------------------- answers and progress
function setAnswer(id, value, { rerender = false } = {}) {
  answers[id] = value;
  scheduleSave();
  renderHeader();
  renderNav();
  renderAside();
  if (rerender) renderMain();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  const el = document.getElementById("save-state");
  el.textContent = "Saving…";
  el.dataset.state = "saving";
  saveTimer = setTimeout(async () => {
    try { await call("/api/save", { answers }); el.textContent = "All changes saved"; el.dataset.state = "saved"; }
    catch (e) { el.textContent = "Not saved"; el.dataset.state = "error"; el.title = e.message; }
  }, 500);
}

const visible = (q, a) => !q.when || q.when(a);
const answered = (v) => !(v === undefined || v === "" || (Array.isArray(v) && !v.length));

function sectionStatus(sectionId) {
  const a = withDefaults(answers);
  const qs = QUESTIONS.filter((q) => q.section === sectionId && visible(q, a));
  const req = qs.filter((q) => q.required);
  const missingReq = req.filter((q) => !answered(a[q.id])).length;
  const touched = qs.some((q) => answered(answers[q.id]));
  const optional = Boolean(SECTIONS.find((s) => s.id === sectionId)?.optional);
  return { total: qs.length, missingReq, optional, touched, done: optional || (missingReq === 0 && touched) };
}

function progress() {
  const done = SECTIONS.filter((s) => sectionStatus(s.id).done).length;
  return { done, total: SECTIONS.length, pct: Math.round((done / SECTIONS.length) * 100) };
}

// ---------------------------------------------------------------- the workflow model
// Each stage of delivery, and who does it given the org's answers.
function workflow(profile) {
  const has = (m) => profile.modules.includes(m);
  const au = profile.autonomy;
  const req = au.requirements === "file" ? ["gate", "Claude drafts, files after your OK"] : ["ai", "Claude interviews and drafts"];
  const stage = (name, owner, text, skill) => ({ name, owner, text, skill });
  return [
    stage("Business request", has("skill-create-brd") ? req[0] : "off", has("skill-create-brd") ? req[1] : "Not in your process", has("skill-create-brd") && "create-brd"),
    stage("Requirements", has("skill-create-frd") ? req[0] : "off", has("skill-create-frd") ? req[1] : "Not in your process", has("skill-create-frd") && "create-frd"),
    stage("Technical design", has("skill-create-tech-plan") ? "gate" : "off", has("skill-create-tech-plan") ? "Claude maps the services, the architect decides" : "Not needed for your setup", has("skill-create-tech-plan") && "create-tech-plan"),
    stage("Understand the ticket", has("skill-explain-ticket") ? "ai" : "human", has("skill-explain-ticket") ? "Claude explains it and where it lands" : "People", has("skill-explain-ticket") && "explain-ticket"),
    stage("Plan", has("skill-implement-ticket") ? "gate" : "human", has("skill-implement-ticket") ? "Claude plans, you approve" : "People", has("skill-implement-ticket") && "implement-ticket"),
    stage("Build", au.build === "gated" && has("skill-implement-ticket") ? "gate" : "human", au.build === "gated" ? "Claude builds test-first after approval" : "Developers write the code", au.build === "gated" && "implement-ticket"),
    stage("Review", has("agent-code-reviewer") ? "ai" : "human", !has("agent-code-reviewer") ? "People" : au.build === "gated" && (au.review || "repair") === "repair" ? "Claude reviews and fixes its own work, up to 3 rounds" : "Claude reviews every change first", has("agent-code-reviewer") && "code-reviewer"),
    stage("Pull request", au.pr === "none" ? "human" : "gate", au.pr === "ready" ? "Claude opens it and answers review comments" : au.pr === "draft" ? "Claude opens a draft PR" : "Developers open PRs", au.pr !== "none" && "pr-open"),
    stage("Release notes", has("skill-release-note") ? "ai" : "off", has("skill-release-note") ? "Claude drafts them from merged work" : "Not in your process", has("skill-release-note") && "release-note"),
  ];
}

const OWNER = {
  ai: { label: "Claude", icon: "bot" },
  gate: { label: "Claude + your approval", icon: "gate" },
  human: { label: "People", icon: "user" },
  off: { label: "Not included", icon: "x" },
};

// The workflow check that runs after Generate (verify.mjs): failures and warnings up front, every
// check behind a toggle, grouped by what it checks.
const CHECK_LABEL = { pass: "Pass", fail: "Fails", warn: "Note", skip: "Skipped" };
const CHECK_GROUP = { choices: "Your choices", structure: "Structure", live: "Tried for real" };
// `text` in a check's name renders as code, the rest as plain text.
const withCode = (s) => String(s).split(/`([^`]+)`/).map((part, i) => (i % 2 ? h("code", {}, part) : part));
function workflowCheck(v, smokeCommand) {
  const row = (c) => h("li", { class: `chk-${c.status}` }, h("span", { class: "chg" }, CHECK_LABEL[c.status]), h("span", {}, ...withCode(c.name), c.detail ? h("span", { class: "muted small" }, ` · ${c.detail}`) : null));
  const problems = v.checks.filter((c) => c.status === "fail" || c.status === "warn");
  const head = v.ok
    ? `Workflow check: everything matches your choices (${v.passed} checks passed${v.warned ? `, ${v.warned} to note` : ""})`
    : `Workflow check: ${v.failed} check${v.failed === 1 ? "" : "s"} failed. Don't roll this out until they're fixed.`;
  return h("div", { class: "changes workflow-check" },
    h("h4", { class: v.ok ? "" : "warn-text" }, head),
    problems.length ? h("ul", {}, problems.map(row)) : null,
    h("details", {}, h("summary", {}, `See all ${v.checks.length} checks`),
      Object.entries(CHECK_GROUP).map(([g, label]) => {
        const items = v.checks.filter((c) => c.group === g);
        return items.length ? h("div", {}, h("p", { class: "muted small" }, label), h("ul", {}, items.map(row))) : null;
      })),
    v.ok && smokeCommand ? h("div", {},
      h("p", { class: "muted small" }, "Optional: watch it work for real. This runs your ticket workflow in a real Claude session on a throwaway repo (no connectors, nothing pushed) and checks each step. It uses your Claude account, about $1–3."),
      h("div", { class: "cmd" }, h("code", {}, smokeCommand), h("button", { class: "icon-btn", "aria-label": "Copy", title: "Copy", onclick: () => copy(smokeCommand) }, icon("copy")))) : null);
}

function counts(profile) {
  const skills = profile.modules.filter((m) => m.startsWith("skill-")).length + 1; // + setup
  const agents = profile.modules.filter((m) => m.startsWith("agent-")).length;
  const guards = profile.modules.filter((m) => ["guard-commands", "guard-files", "session-context"].includes(m)).length + (profile.enforcement === "strict" ? profile.stacks.length : 0);
  const plugins = 1 + (profile.modules.some((m) => /create-|write-tech|release-note/.test(m)) ? 1 : 0) + profile.stacks.length;
  return { plugins, skills, agents, guards, repos: (profile.workspace.repos || []).length };
}

// ---------------------------------------------------------------- layout
function render() {
  renderHeader();
  const app = document.getElementById("app");
  if (view === WELCOME) { fill(app, overview()); return; }
  fill(app, h("div", { class: "workspace" },
    h("nav", { class: "steps", id: "steps", "aria-label": "Sections" }),
    h("main", { id: "main", tabindex: "-1" }),
    h("aside", { class: "aside", id: "aside", "aria-label": "Your workflow" })));
  renderNav();
  renderMain();
  renderAside();
}

function go(id) {
  view = id;
  render();
  window.scrollTo({ top: 0 });
  document.getElementById("main")?.focus({ preventScroll: true });
}

function renderHeader() {
  const a = withDefaults(answers);
  document.getElementById("org-title").textContent = a["org.name"] || "";
  const bar = document.getElementById("progress");
  bar.hidden = view === WELCOME;
  const p = progress();
  document.getElementById("progress-fill").style.width = `${p.pct}%`;
  document.getElementById("progress-text").textContent = `${p.done} of ${p.total} sections`;
}

// ---------------------------------------------------------------- overview (the setup home)
function overview() {
  const p = progress();
  const a = withDefaults(answers);
  const profile = decide(answers).profile;
  const c = counts(profile);
  const next = SECTIONS.find((s) => !sectionStatus(s.id).done);
  const org = a["org.name"];
  return h("div", { class: "overview" },
    h("section", { class: "ov-head" },
      h("div", {},
        h("p", { class: "eyebrow" }, "Workflow setup"),
        h("h1", {}, org ? `${org}'s Claude Code workflow` : "Set up your Claude Code workflow"),
        h("p", { class: "intro" }, p.done === p.total
          ? "Every section is answered. Review the result and generate your plugins, or change any answer first."
          : "Work through the sections below. Your plugins update as you answer, and every answer saves automatically.")),
      h("div", { class: "ov-actions" },
        next
          ? h("button", { class: "btn primary", onclick: () => go(next.id) }, `Continue: ${next.title}`, icon("arrow"))
          : h("button", { class: "btn primary", onclick: () => go(REVIEW) }, "Review and generate", icon("arrow")),
        )),
    h("div", { class: "ov-grid" },
      h("section", { class: "panel-card" },
        h("div", { class: "card-head" }, h("h2", {}, "Setup"), h("span", { class: "muted" }, `${p.done} of ${p.total} sections done`)),
        h("div", { class: "meter", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(p.total), "aria-valuenow": String(p.done) }, h("span", { style: `width:${p.pct}%` })),
        h("ol", { class: "checklist" }, SECTIONS.map((s, i) => {
          const st = sectionStatus(s.id);
          const touched = QUESTIONS.some((q) => q.section === s.id && answered(answers[q.id]));
          const state = st.optional && !st.touched ? "optional" : st.done ? "done" : touched ? "started" : "todo";
          return h("li", {}, h("button", { class: `check-row ${state}`, onclick: () => go(s.id) },
            h("span", { class: "num" }, state === "done" ? icon("check") : String(i + 1)),
            h("span", { class: "check-text" }, h("span", { class: "check-title" }, s.title), h("span", { class: "check-intro" }, s.intro)),
            h("span", { class: `pill ${state === "done" ? "ok" : state === "started" ? "warn" : "todo"}` },
              state === "optional" ? "Optional" : st.optional ? `${[].concat(answers.communitySkills || []).length} chosen` : state === "done" ? "Done" : st.missingReq ? `${st.missingReq} required` : state === "started" ? "In progress" : "Not started")));
        })),
        h("button", { class: `check-row review ${next ? "" : "ready"}`, onclick: () => go(REVIEW) },
          h("span", { class: "num" }, icon("spark")),
          h("span", { class: "check-text" }, h("span", { class: "check-title" }, "Review and generate"), h("span", { class: "check-intro" }, "Preview the files and generate your marketplace repo.")),
          h("span", { class: `pill ${next ? "todo" : "ok"}` }, next ? "Waiting" : "Ready"))),
      h("section", { class: "panel-card" },
        h("div", { class: "card-head" }, h("h2", {}, "Your workflow")),
        h("dl", { class: "stats" }, [["Plugins", c.plugins], ["Skills", c.skills], ["Agents", c.agents], ["Guardrails", c.guards]].map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, String(v))))),
        pipeline(workflow(profile), { compact: true }),
        legend())));
}

// ---------------------------------------------------------------- pipeline and legend
function pipeline(stages, { compact = false } = {}) {
  return h("div", { class: compact ? "pipeline-box compact" : "pipeline-box" }, h("ol", { class: `pipeline${compact ? " compact" : ""}`, "aria-label": "Your delivery workflow" },
    stages.map((s) => h("li", { class: `stage ${s.owner}` },
      h("span", { class: "node", title: OWNER[s.owner].label }, icon(OWNER[s.owner].icon)),
      h("div", { class: "stage-body" },
        h("span", { class: "stage-name" }, s.name),
        h("span", { class: "stage-text" }, s.text),
        !compact && s.skill ? h("code", { class: "stage-skill" }, s.skill) : null)))));
}

function legend() {
  return h("ul", { class: "legend" }, Object.entries(OWNER).map(([k, o]) => h("li", { class: k }, h("span", { class: "node" }, icon(o.icon)), o.label)));
}

// ---------------------------------------------------------------- navigation
function renderNav() {
  const nav = document.getElementById("steps");
  if (!nav) return;
  fill(nav, 
    ...SECTIONS.map((s, i) => {
      const st = sectionStatus(s.id);
      return h("button", { class: `step${view === s.id ? " on" : ""}${st.done ? " done" : ""}`, onclick: () => go(s.id), "aria-current": view === s.id ? "step" : null },
        h("span", { class: "num" }, st.done && !(st.optional && !st.touched) ? icon("check") : String(i + 1)),
        h("span", { class: "label" }, s.title),
        st.missingReq ? h("span", { class: "need", title: `${st.missingReq} required` }, String(st.missingReq)) : null);
    }),
    h("button", { class: `step review${view === REVIEW ? " on" : ""}`, onclick: () => go(REVIEW) }, h("span", { class: "num" }, icon("spark")), h("span", { class: "label" }, "Review and generate")),
    h("button", { class: `step${view === GUIDE ? " on" : ""}`, onclick: () => go(GUIDE) }, h("span", { class: "num" }, icon("book")), h("span", { class: "label" }, "Getting started")));
}

// ---------------------------------------------------------------- questions
function renderMain() {
  const main = document.getElementById("main");
  if (!main) return;
  if (view === REVIEW) return renderReview(main);
  if (view === GUIDE) return renderGuide(main);
  const section = SECTIONS.find((s) => s.id === view);
  const idx = SECTIONS.indexOf(section);
  const a = withDefaults(answers);
  const qs = QUESTIONS.filter((q) => q.section === view && visible(q, a));
  const compact = qs.filter((q) => q.compact);
  const regular = qs.filter((q) => !q.compact);
  fill(main, 
    h("p", { class: "eyebrow" }, `Step ${idx + 1} of ${SECTIONS.length}`),
    h("h1", {}, section.title),
    h("p", { class: "intro" }, section.intro),
    h("div", { class: "questions" },
      regular.slice(0, regular.findIndex((q) => q.id === "enforcement") >= 0 ? regular.findIndex((q) => q.id === "enforcement") : regular.length).map((q) => question(q, a)),
      compact.length ? h("fieldset", { class: "tooling" }, h("legend", {}, "Standard tooling"),
        h("p", { class: "help" }, "What new code uses in each language. An existing repo's own setup still wins."),
        // One group per language, so three "Framework" boxes never sit side by side unlabelled.
        [...new Set(compact.map((q) => q.label.split(": ")[0]))].map((lang) =>
          h("div", { class: "tooling-lang" }, h("h4", {}, lang), h("div", { class: "tooling-grid" }, compact.filter((q) => q.label.split(": ")[0] === lang).map((q) => question(q, a)))))) : null,
      regular.findIndex((q) => q.id === "enforcement") >= 0 ? regular.slice(regular.findIndex((q) => q.id === "enforcement")).map((q) => question(q, a)) : null,
      view === "workspace" && a["herdr.enabled"] ? herdrPreview(a) : null),
    h("div", { class: "nav-row" },
      h("button", { class: "btn ghost", onclick: () => go(idx > 0 ? SECTIONS[idx - 1].id : WELCOME) }, icon("back"), idx > 0 ? "Back" : "Overview"),
      h("button", { class: "btn primary", onclick: () => go(SECTIONS[idx + 1]?.id || REVIEW) }, idx < SECTIONS.length - 1 ? `Next: ${SECTIONS[idx + 1].title}` : "Review", icon("arrow"))),
  );
}

function question(q, a) {
  const value = a[q.id];
  const id = `in-${q.id.replace(/\W/g, "-")}`;
  const field = h("div", { class: `q q-${q.type}${q.compact ? " compact" : ""}` },
    h("label", { class: "q-label", for: id }, q.compact ? q.label.split(": ").pop() : q.label, q.required ? h("span", { class: "req", title: "Required" }, "Required") : null),
    q.help ? h("p", { class: "help" }, q.help) : null);

  switch (q.type) {
    case "text":
      field.append(h("input", { id, type: "text", value: value ?? "", placeholder: q.placeholder || "", oninput: (e) => setAnswer(q.id, e.target.value) }));
      break;
    case "textarea":
      field.append(h("textarea", { id, rows: 5, placeholder: q.placeholder || "", oninput: (e) => setAnswer(q.id, e.target.value) }, value ?? ""));
      break;
    case "color":
      field.append(h("div", { class: "row" },
        h("input", { id, type: "color", value: value || "#3355ff", oninput: (e) => setAnswer(q.id, e.target.value, { rerender: true }) }),
        h("code", {}, value || "")));
      break;
    case "bool":
      field.append(h("label", { class: "switch" },
        h("input", { id, type: "checkbox", role: "switch", checked: value === true, onchange: (e) => setAnswer(q.id, e.target.checked, { rerender: true }) }),
        h("span", { class: "track" }), h("span", {}, value ? "Yes" : "No")));
      break;
    case "choice":
      if (q.compact) {
        field.append(h("select", { id, onchange: (e) => setAnswer(q.id, e.target.value) }, q.options.map((o) => h("option", { value: o.value, selected: value === o.value ? "" : null }, o.label))));
        break;
      }
      field.append(h("div", { class: `choices${q.options.length > 3 ? " many" : ""}`, role: "radiogroup", "aria-label": q.label }, q.options.map((o) =>
        h("label", { class: `choice${value === o.value ? " on" : ""}` },
          h("input", { type: "radio", name: q.id, value: o.value, checked: value === o.value, onchange: () => setAnswer(q.id, o.value, { rerender: true }) }),
          h("span", { class: "radio" }),
          h("span", { class: "choice-text" }, h("span", { class: "choice-title" }, o.label), o.help ? h("span", { class: "choice-help" }, o.help) : null)))));
      break;
    case "multi": {
      const set = new Set([].concat(value || []));
      field.append(h("div", { class: "choices many", role: "group", "aria-label": q.label }, q.options.map((o) =>
        h("label", { class: `choice${set.has(o.value) ? " on" : ""}` },
          h("input", { type: "checkbox", value: o.value, checked: set.has(o.value), onchange: (e) => { e.target.checked ? set.add(o.value) : set.delete(o.value); setAnswer(q.id, [...set], { rerender: true }); } }),
          h("span", { class: "box" }, icon("check")),
          h("span", { class: "choice-text" }, h("span", { class: "choice-title" }, o.label), o.help ? h("span", { class: "choice-help" }, o.help) : null)))));
      break;
    }
    case "list":
      field.append(listEditor(q, value || [], q.fields));
      break;
    case "patterns":
      field.append(listEditor(q, value || [], [
        { id: "id", label: "Name", placeholder: "bus-publish" },
        { id: "kind", label: "Kind", placeholder: "event" },
        { id: "role", label: "Role", placeholder: "provides" },
        { id: "files", label: "Files", placeholder: "**/*.cs" },
        { id: "regex", label: "Pattern", placeholder: "Bus\\.Emit\\(\"(?<name>[^\"]+)\"" },
      ]));
      break;
    case "repos":
      field.append(reposEditor(q, value || [], a));
      break;
    case "community":
      field.replaceChildren(communityPicker(q, value || [], a));
      break;
  }
  return field;
}

function listEditor(q, items, fields) {
  const update = (next) => setAnswer(q.id, next, { rerender: true });
  const cell = (item, i, f) => {
    const text = Array.isArray(item[f.id]) ? item[f.id].join(", ") : (item[f.id] ?? "");
    const attrs = { placeholder: f.placeholder || "", "aria-label": `${f.label} ${i + 1}`, oninput: (e) => { items[i] = { ...items[i], [f.id]: e.target.value }; setAnswer(q.id, [...items]); } };
    let input;
    if (f.options) {
      // A fixed choice per row (e.g. must / pattern). The first option is the default.
      input = h("select", { ...attrs, onchange: attrs.oninput, oninput: null }, f.options.map((o) => h("option", { value: o.value, selected: (item[f.id] ?? f.options[0].value) === o.value ? "" : null }, o.label)));
    } else if (f.multiline) input = h("textarea", { ...attrs, rows: 3 }, text);
    else {
      // Suggestions from another answer (e.g. the org's repo names) without restricting the input.
      const listId = f.suggest ? `dl-${q.id}-${f.id}`.replace(/[^\w-]/g, "-") : null;
      const names = f.suggest ? [].concat(answers[f.suggest] || []).map((r) => r.name || r.path).filter(Boolean) : [];
      input = [h("input", { ...attrs, type: "text", value: text, list: listId }), listId ? h("datalist", { id: listId }, names.map((n) => h("option", { value: n }))) : null];
    }
    return h("div", { class: `cell${f.multiline ? " wide" : ""}` }, h("span", { class: "cell-label" }, f.label), input);
  };
  return h("div", { class: "list" },
    items.map((item, i) => h("div", { class: "list-item" },
      h("div", { class: "cells", style: `--cols:${Math.min(fields.filter((f) => !f.multiline).length, 4)}` }, fields.map((f) => cell(item, i, f))),
      h("button", { class: "icon-btn", "aria-label": "Remove", title: "Remove", onclick: () => update(items.filter((_, j) => j !== i)) }, icon("x")))),
    h("button", { class: "btn ghost sm", onclick: () => update([...items, {}]) }, icon("plus"), items.length ? "Add another" : "Add"));
}

function reposEditor(q, repos, a) {
  const status = h("span", { class: "muted", "aria-live": "polite" });
  const scan = async () => {
    const folder = a["workspace.root"];
    if (!folder) { status.textContent = "Fill in the folder above first."; return; }
    status.textContent = "Scanning…";
    const res = await call("/api/scan", { folder });
    if (res.errors) { status.textContent = res.errors.join("; "); return; }
    const known = new Map(repos.map((r) => [r.path, r]));
    const merged = res.repos.map((r) => ({ ...r, ...(known.get(r.path) || {}), stack: known.get(r.path)?.stack || r.stack }));
    const stacks = new Set([].concat(answers.stacks || []));
    merged.flatMap((r) => r.stack).filter((s) => STACKS[s]).forEach((s) => stacks.add(s));
    answers.stacks = [...stacks];
    setAnswer(q.id, merged, { rerender: true });
    toast(`Found ${res.repos.length} repos`);
  };
  const edit = (i, k) => (e) => { repos[i] = { ...repos[i], [k]: e.target.value }; setAnswer(q.id, [...repos]); };
  return h("div", { class: "repos" },
    h("div", { class: "row" }, h("button", { class: "btn ghost sm", onclick: scan }, icon("scan"), "Scan the folder"), status),
    repos.length ? h("div", { class: "repo-grid" }, repos.map((r, i) => h("article", { class: "repo" },
      h("div", { class: "repo-head" },
        h("input", { class: "repo-name", type: "text", value: r.name ?? "", "aria-label": "Repo name", placeholder: "name", oninput: edit(i, "name") }),
        h("div", { class: "chips" }, [].concat(r.stack || []).map((s) => h("span", { class: `chip stack-${s}` }, STACKS[s]?.label.split(" ")[0] || s))),
        h("button", { class: "icon-btn", "aria-label": `Remove ${r.name || "repo"}`, onclick: () => setAnswer(q.id, repos.filter((_, j) => j !== i), { rerender: true }) }, icon("x"))),
      h("input", { class: "repo-desc", type: "text", value: r.description ?? "", placeholder: "What it does", "aria-label": "What it does", oninput: edit(i, "description") }),
      h("div", { class: "repo-meta" },
        h("span", { class: "repo-path", title: r.path || "" }, icon("folder"), h("span", {}, r.path || "no folder")),
        h("input", { class: "repo-owner", type: "text", value: r.owner ?? "", placeholder: "Owner (team)", "aria-label": "Owner", oninput: edit(i, "owner") }))))) : h("p", { class: "empty" }, "No repos yet. Scan your code folder, or add them one by one."),
    h("button", { class: "btn ghost sm", onclick: () => setAnswer(q.id, [...repos, { kind: "service", path: "" }], { rerender: true }) }, icon("plus"), "Add a repo"));
}

function communityPicker(q, chosen, a) {
  const selected = new Set(chosen);
  const recs = recommendations(a);
  const set = (next) => setAnswer(q.id, [...next], { rerender: true });
  const card = (c) => {
    const on = selected.has(c.id);
    return h("label", { class: `skill${on ? " on" : ""}` },
      h("input", { type: "checkbox", checked: on, onchange: (e) => { e.target.checked ? selected.add(c.id) : selected.delete(c.id); set(selected); } }),
      h("div", { class: "skill-head" },
        h("span", { class: "box" }, icon("check")),
        h("div", { class: "skill-title" }, h("strong", {}, c.name), h("span", { class: "muted small" }, `by ${c.author}`)),
        recs[c.id] ? h("span", { class: "pill ok rec", title: recs[c.id] }, "Recommended for you") : null),
      h("p", { class: "skill-what" }, c.what),
      h("p", { class: "skill-who muted small" }, c.who),
      h("div", { class: "badges" },
        h("span", { class: "badge" }, c.licence),
        h("span", { class: `badge ${c.runs === "scripts" ? "warn" : "safe"}` }, c.runs === "scripts" ? "Runs scripts" : "Instructions only"),
        h("span", { class: "badge" }, CATEGORIES[c.category])),
      h("p", { class: "skill-uses" }, h("strong", {}, "Used by the workflow when: "), c.uses.map((u) => STEPS[u.step].title.toLowerCase()).join("; ")),
      c.overlap ? h("p", { class: "skill-note" }, h("strong", {}, "With Codify: "), c.overlap) : null,
      c.note ? h("p", { class: "skill-note" }, c.note) : null,
      h("a", { class: "skill-link", href: c.repo, target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation() }, c.repo.replace("https://github.com/", "github.com/")));
  };
  const recommended = COMMUNITY.filter((c) => recs[c.id]);
  const others = COMMUNITY.filter((c) => !recs[c.id]);
  return h("div", { class: "community" },
    h("div", { class: "disclaimer" }, h("strong", {}, "Optional suggestions"), DISCLAIMER.map((t) => h("p", {}, t)),
      h("p", { class: "muted small" }, `Reviewed by mekhor on ${new Date(REVIEWED).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}. Nothing is included unless you tick it.`)),
    h("div", { class: "row community-actions" },
      h("span", { class: "muted" }, selected.size ? `${selected.size} chosen` : "None chosen. That's fine: you can skip this step."),
      recommended.length ? h("button", { class: "btn ghost sm", onclick: () => set(new Set([...selected, ...recommended.map((c) => c.id)])) }, "Add the recommended ones") : null,
      selected.size ? h("button", { class: "btn ghost sm", onclick: () => set(new Set()) }, "Clear") : null),
    recommended.length ? h("h3", { class: "skill-group" }, "Recommended for your setup") : null,
    recommended.length ? h("div", { class: "skills" }, recommended.map(card)) : null,
    h("h3", { class: "skill-group" }, recommended.length ? "More suggestions" : "Suggestions"),
    h("div", { class: "skills" }, others.map(card)));
}

function herdrPreview(a) {
  const accent = a["herdr.accent"] || "#3355ff";
  const bg = a["herdr.background"] || "#0b1020";
  const links = (a.links || []).filter((l) => l.label).slice(0, 6);
  return h("figure", { class: "herdr-preview" },
    h("figcaption", {}, "Preview of your Herdr top bar"),
    h("div", { class: "hp-bar", style: `background:${bg};` },
      h("span", { class: "hp-dot", style: `background:${accent}` }),
      h("strong", { class: "hp-name" }, a["org.name"] || "Your org"),
      h("span", { class: "hp-btn" }), h("span", { class: "hp-btn" }), h("span", { class: "hp-btn" }),
      h("span", { class: "hp-spacer" }),
      links.length ? links.map((l) => h("span", { class: "hp-link" }, l.label)) : h("span", { class: "hp-link" }, "Your links appear here")),
    h("div", { class: "hp-body", style: `background:${bg}` },
      h("div", { class: "hp-side" }, ["Spaces", "Agents"].map((t) => h("span", {}, t))),
      h("div", { class: "hp-main", style: `border-color:${accent}` }, h("code", {}, `/${a["org.prefix"] || "org"}-core:implement-ticket`))));
}

// ---------------------------------------------------------------- aside: the live workflow
function renderAside() {
  const el = document.getElementById("aside");
  if (!el) return;
  let result;
  try { result = decide(answers); } catch (e) { fill(el, h("p", { class: "muted" }, "Answer a few questions to see your workflow.")); return; }
  const { profile, rationale } = result;
  const prefix = profile.org.prefix || "org";
  const c = counts(profile);
  const gaps = missing(answers);
  const groups = [
    [`${prefix}-core`, rationale.filter((r) => !/^skill-create|skill-write|skill-release|^stack-|^herdr|^connector-|^community-/.test(r.module))],
    [`${prefix}-docs`, rationale.filter((r) => /^skill-create|skill-write|skill-release/.test(r.module))],
    ...profile.stacks.map((s) => [`${prefix}-${s}`, rationale.filter((r) => r.module === `stack-${s}`)]),
    ["Connectors", rationale.filter((r) => r.module.startsWith("connector-"))],
    ["Herdr workspace", rationale.filter((r) => r.module === "herdr")],
    ["Community skills (optional)", rationale.filter((r) => r.module.startsWith("community-"))],
  ].filter(([, rs]) => rs.length);
  fill(el, 
    h("div", { class: "aside-head" }, h("h2", {}, "Your workflow"), gaps.length ? h("span", { class: "pill warn" }, `${gaps.length} required left`) : h("span", { class: "pill ok" }, icon("check"), "Ready")),
    h("dl", { class: "stats" }, [["Plugins", c.plugins], ["Skills", c.skills], ["Agents", c.agents], ["Guardrails", c.guards]].map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, String(v))))),
    pipeline(workflow(profile), { compact: true }),
    legend(),
    h("h3", { class: "why-title" }, "What's included, and why"),
    groups.map(([name, rs], i) => h("details", { class: "plugin", open: i === 0 ? "" : null },
      h("summary", {}, h("code", {}, name), h("span", { class: "count" }, String(rs.length))),
      h("ul", {}, rs.map((r) => h("li", {}, h("span", { class: "mod" }, label(r.module, prefix, profile)), h("span", { class: "why" }, r.why)))))));
}

function label(module, prefix, profile) {
  if (module.startsWith("skill-")) return `/${prefix}-${/create|write|release/.test(module) ? "docs" : "core"}:${module.slice(6)}`;
  if (module.startsWith("agent-")) return `${module.slice(6)} agent`;
  if (module.startsWith("community-")) { const c = COMMUNITY.find((x) => `community-${x.id}` === module); return c ? `${c.name} (${c.author})` : module; }
  if (module.startsWith("connector-")) return `${CONNECTORS[module.slice(10)]?.label || module} connector`;
  if (module.startsWith("stack-")) return `${stackInfo(module.slice(6), profile?.customStacks).label} conventions`;
  return { "guard-commands": "Destructive-command guard", "guard-files": "Secrets and lockfile guard", "session-context": "Session context", "rule-coding-discipline": "Coding discipline rule", "rule-engineering-principles": "Engineering principles (every language)", blueprint: "Your blueprint (how we build)", knowledge: "Org knowledge (what code can't show)", "architecture-map": "Architecture map", herdr: "Branded Herdr workspace" }[module] || module;
}

// ---------------------------------------------------------------- review and generate
async function renderReview(main) {
  let profile;
  try { profile = decide(answers).profile; } catch { profile = null; }
  const gaps = missing(answers);
  const outId = "out-dir";
  let saved = "";
  try { saved = localStorage.getItem("mekhor-out") || ""; } catch {}
  const out = h("input", { id: outId, type: "text", value: saved, oninput: (e) => { try { localStorage.setItem("mekhor-out", e.target.value); } catch {} } });
  const result = h("div", { class: "result", "aria-live": "polite" });
  const files = h("div", { class: "files" }, h("p", { class: "muted" }, "Preparing the file preview…"));
  const c = profile ? counts(profile) : null;

  fill(main, 
    h("p", { class: "eyebrow" }, "Last step"),
    h("h1", {}, profile?.org.name ? `${profile.org.name}'s workflow is ready to generate` : "Review and generate"),
    gaps.length ? h("div", { class: "callout warn" }, h("strong", {}, "A few required answers are missing."), h("ul", {}, gaps.map((q) => h("li", {}, h("button", { class: "linkish", onclick: () => go(q.section) }, q.label))))) : null,
    c ? h("dl", { class: "big-stats" }, [["plugins", c.plugins], ["skills", c.skills], ["review & debug agents", c.agents], ["guardrails", c.guards], ["repos mapped", c.repos]].map(([k, v]) => h("div", {}, h("dd", {}, String(v)), h("dt", {}, k)))) : null,
    profile ? h("section", { class: "panel" }, h("h2", {}, "How work will flow"), pipeline(workflow(profile)), legend()) : null,
    h("section", { class: "panel" }, h("h2", {}, "Files"), files),
    h("section", { class: "panel generate" },
      h("h2", {}, "Generate"),
      h("label", { class: "q-label", for: outId }, "Where should the marketplace repo go?"),
      h("p", { class: "help" }, "An empty folder, or one mekhor generated before. Regenerating keeps files you've edited by hand."),
      h("div", { class: "row grow" }, out,
        h("button", { class: "btn primary", disabled: gaps.length ? "" : null, onclick: () => generate(false) }, icon("spark"), "Generate")),
      result),
  );

  async function generate(force) {
    fill(result, h("p", { class: "muted" }, "Generating…"));
    const res = await call("/api/generate", { answers, outDir: out.value.trim(), force });
    if (res.errors?.length) { fill(result, h("div", { class: "callout warn" }, res.errors.map((e) => h("p", {}, e)))); return; }
    const p = res.profile.org.prefix;
    const m = res.profile.org.marketplace || p;
    const repo = res.profile.org.repoUrl || "<your repo url>";
    const cmd = (text) => h("div", { class: "cmd" }, h("code", {}, text), h("button", { class: "icon-btn", "aria-label": "Copy", title: "Copy", onclick: () => copy(text) }, icon("copy")));
    const sum = res.summary || { added: [], removed: [], settings: [] };
    const changed = sum.added.length + sum.removed.length + sum.settings.length;
    const headline = res.first ? `Version ${res.version} generated` : res.bump ? `Updated to version ${res.version}` : `No changes. Still version ${res.version}`;
    const sub = res.first ? `${res.plugins.join(", ")} in ${res.out}` : res.bump ? `From ${res.previousVersion}: a ${res.bump === "minor" ? "minor update (plugins or skills added or removed)" : "patch (settings or content changed)"}. ${res.out}` : `Your answers produce the same plugins as before. ${res.out}`;
    fill(result,
      h("div", { class: "success" },
        h("div", { class: "success-head" }, h("span", { class: "node ai big" }, icon("check")), h("div", {}, h("h3", {}, headline), h("p", { class: "muted" }, sub))),
        !res.first && changed ? h("div", { class: "changes" }, h("h4", {}, "What changed"),
          h("ul", {},
            sum.added.map((x) => h("li", { class: "add" }, h("span", { class: "chg" }, "Added"), x)),
            sum.removed.map((x) => h("li", { class: "rem" }, h("span", { class: "chg" }, "Removed"), x)),
            sum.settings.map((x) => h("li", { class: "mod" }, h("span", { class: "chg" }, "Changed"), x))),
          h("p", { class: "muted small" }, "Also recorded in CHANGELOG.md in the repo.")) : null,
        res.report.keptEdited?.length || res.report.keptRemoved?.length ? h("div", { class: "callout warn" },
          h("p", {}, `Kept ${res.report.keptEdited.length + res.report.keptRemoved.length} file(s) you edited by hand: ${[...res.report.keptEdited, ...res.report.keptRemoved].join(", ")}`),
          h("button", { class: "btn ghost sm", onclick: () => generate(true) }, "Overwrite them")) : null,
        res.snapshot ? h("p", { class: res.snapshot.published ? "muted small" : "callout warn" }, res.snapshot.published ? `Map snapshot published: ${res.snapshot.repos} repos and ${res.snapshot.facts} facts, so everyone sees the whole system. It's in your marketplace repo; commit it with the rest.` : `Map snapshot not published: ${res.snapshot.reason}. People will only see the repos they have cloned until a maintainer publishes one.`) : null,
        res.verify ? workflowCheck(res.verify, res.smokeCommand) : null,
        res.first
          ? h("ol", { class: "next" },
              h("li", {}, h("strong", {}, "Push it to your git host"), cmd(`cd "${res.out}" && git init && git add -A && git commit -m "Add ${p} Claude Code plugins ${res.version}" && git remote add origin ${repo} && git push -u origin HEAD`)),
              h("li", {}, h("strong", {}, "Everyone adds the marketplace once"), cmd(`claude plugin marketplace add ${repo}`)),
              h("li", {}, h("strong", {}, "And installs the plugins they need"), cmd(`claude plugin install ${p}-core@${m}`), ...res.plugins.filter((n) => n !== `${p}-core`).map((n) => cmd(`claude plugin install ${n}@${m}`))),
              h("li", {}, h("strong", {}, "In each repo, once"), cmd(`/${p}-core:setup`)),
              res.profile.herdr?.enabled ? h("li", {}, h("strong", {}, "Herdr users"), cmd("node herdr/install.mjs")) : null)
          : res.bump ? h("ol", { class: "next" },
              h("li", {}, h("strong", {}, "Push the update"), cmd(`cd "${res.out}" && git add -A && git commit -m "Update ${p} Claude Code plugins to ${res.version}" && git push`)),
              h("li", {}, h("strong", {}, "Teammates pick it up"), cmd(`claude plugin marketplace update ${m}`), h("p", { class: "muted small" }, "then start a new Claude Code session."))) : null,
        h("div", { class: "row" }, h("button", { class: "btn ghost", onclick: () => go(GUIDE) }, icon("book"), "Open the getting-started guide"),
          h("span", { class: "muted small" }, "The same guide is in the repo as GETTING-STARTED.md."))));
  }

  if (gaps.length) { fill(files, h("p", { class: "muted" }, "Answer the required questions to see the files.")); return; }
  const res = await call("/api/preview", { answers });
  if (res.errors?.length) { fill(files, h("div", { class: "callout warn" }, res.errors.map((e) => h("p", {}, e)))); return; }
  const byPlugin = {};
  for (const f of res.files) { const top = f.startsWith("plugins/") ? f.split("/")[1] : f.startsWith("herdr/") ? "herdr" : "repo root"; (byPlugin[top] ||= []).push(f); }
  fill(files, 
    h("div", { class: "file-cards" }, Object.entries(byPlugin).map(([name, fs]) => h("div", { class: "file-card" },
      h("code", {}, name), h("span", { class: "muted" }, `${fs.length} files`),
      h("span", { class: "muted small" }, `${fs.filter((f) => f.endsWith("SKILL.md")).length} skills · ${fs.filter((f) => /\/rules\//.test(f)).length} rules · ${fs.filter((f) => /\/agents\//.test(f)).length} agents`)))),
    h("details", {}, h("summary", {}, `All ${res.files.length} files`), h("pre", { class: "tree" }, res.files.join("\n"))));
}

// ---------------------------------------------------------------- getting started
function renderGuide(main) {
  let profile;
  try { profile = decide(answers).profile; } catch { profile = null; }
  if (!profile?.org?.prefix) {
    fill(main, h("p", { class: "eyebrow" }, "Getting started"), h("h1", {}, "Start using your plugins"),
      h("p", { class: "intro" }, "Answer the first sections to see who installs what and which commands to try."));
    return;
  }
  const g = guide(profile);
  const cmd = (text) => h("div", { class: "cmd" }, h("code", {}, text), h("button", { class: "icon-btn", "aria-label": "Copy", title: "Copy", onclick: () => copy(text) }, icon("copy")));
  fill(main,
    h("p", { class: "eyebrow" }, "Getting started"),
    h("h1", {}, `Start using ${g.org}'s plugins`),
    h("p", { class: "intro" }, "Share this with your team. Each person adds the marketplace once, installs the plugins for their role, and runs setup in each repo. It's also in the generated repo as GETTING-STARTED.md."),
    h("section", { class: "panel" }, h("h2", {}, "1. Add the marketplace, once per person"), cmd(g.addMarketplace)),
    h("section", { class: "panel" }, h("h2", {}, "2. Install what your role needs"),
      h("div", { class: "roles" }, g.roles.map((r) => h("article", { class: "role" },
        h("h3", {}, r.label),
        r.install.map(cmd),
        r.first.length ? h("p", { class: "role-first" }, "First commands to try") : null,
        r.first.length ? h("ul", { class: "first" }, r.first.map((c) => h("li", {}, h("code", {}, c.example)))) : null)))),
    h("section", { class: "panel" }, h("h2", {}, "3. In each repo you work in"), cmd(`/${g.plugins[0].name}:setup`)),
    h("section", { class: "panel" }, h("h2", {}, "What each plugin gives you"),
      g.plugins.map((pl) => h("div", { class: "plugin-guide" },
        h("div", { class: "pg-head" }, h("code", {}, pl.name), h("p", { class: "muted" }, pl.about)),
        pl.commands.length || pl.agents.length ? h("dl", { class: "commands" },
          pl.commands.map((c) => h("div", {}, h("dt", {}, h("code", {}, c.command)), h("dd", {}, c.what, h("span", { class: "example" }, "Example: ", h("code", {}, c.example))))),
          pl.agents.map((ag) => h("div", {}, h("dt", {}, `${ag.name} agent`), h("dd", {}, ag.what, h("span", { class: "example" }, "Ask Claude: ", h("code", {}, ag.ask)))))) : null))),
    g.guardrails.length ? h("section", { class: "panel" }, h("h2", {}, "Guardrails, always on"), h("ul", { class: "guard-list" }, g.guardrails.map((x) => h("li", {}, icon("shield"), h("span", {}, x))))) : null,
    g.map ? h("section", { class: "panel" }, h("h2", {}, "Architecture map"), h("p", {}, g.map)) : null,
    g.herdr ? h("section", { class: "panel" }, h("h2", {}, "Herdr workspace"), h("p", {}, g.herdr)) : null,
    g.community.length ? h("section", { class: "panel" }, h("h2", {}, "Community skills included in your plugins"),
      h("p", { class: "muted" }, `Already included: installing ${g.plugins[0].name} installs these too, and the workflow uses them at the steps shown. Authors and licences are in THIRD-PARTY-NOTICES.md.`),
      g.community.map((c) => h("div", { class: "plugin-guide" },
        h("div", { class: "pg-head" }, h("code", {}, c.name), h("p", { class: "muted" }, `by ${c.author} · ${c.licence} · ${c.runs === "scripts" ? "runs scripts" : "instructions only"}`)),
        h("p", {}, c.what),
        h("p", { class: "skill-uses" }, h("strong", {}, "Used by the workflow when: "), c.usedIn.join("; ")),
        c.commands.length ? h("dl", { class: "commands" }, c.commands.map(([command, what]) => h("div", {}, h("dt", {}, h("code", {}, command)), h("dd", {}, `Run it yourself: ${what}`)))) : null))) : null,
    h("section", { class: "panel" }, h("h2", {}, "Getting updates"), h("p", { class: "muted" }, "When the plugins change (CHANGELOG.md lists what changed), each person runs this and starts a new Claude Code session:"), cmd(g.updateMarketplace)));
}

// ---------------------------------------------------------------- start
document.getElementById("home").addEventListener("click", (e) => { e.preventDefault(); go(WELCOME); });
(async () => {
  try { answers = (await call("/api/state")).answers || {}; }
  catch (e) { fill(document.getElementById("app"), h("div", { class: "callout warn page" }, e.message)); return; }
  if (startView && (startView === REVIEW || startView === GUIDE || SECTIONS.some((s) => s.id === startView))) view = startView;
  render();
})();
