// Generates an org's Herdr workspace: layout, theme (derived from two brand colours), the top-bar
// mod with the org's links, the repo launcher, and an installer. Templates live in
// templates/herdr/; `__prefix__` in a path and {{var}} in a file are filled per org.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "templates", "herdr");

const hex = (h) => h.replace("#", "").match(/../g).map((x) => parseInt(x, 16));
const toHex = (rgb) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));
const luminance = (h) => { const [r, g, b] = hex(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

export function theme(accent = "#3355ff", background = "#0b1020") {
  const dark = luminance(background) < 0.5;
  const fg = dark ? "#eceef5" : "#16181f";
  const step = (t) => mix(background, fg, t);
  return {
    background, foreground: fg,
    selection: mix(background, accent, 0.35), cursor: accent,
    ansi: dark
      ? ["#1d2335", "#ff5c7a", "#3ddc97", "#ffc857", accent, "#d16bff", "#38c6f4", "#c5c9d8", "#4a5578", "#ff8aa0", "#8ef0c0", "#ffdd8a", mix(accent, "#ffffff", 0.45), "#e7a6ff", "#8be3ff", "#ffffff"]
      : ["#16181f", "#c8243f", "#1d8a5a", "#9a6a00", accent, "#8a2bb0", "#0f7fa8", "#5a5f6e", "#6b7083", "#e0405c", "#28a86e", "#b88400", mix(accent, "#000000", 0.2), "#a646cc", "#1696c4", "#2a2d36"],
    colors: {
      canvas: background, chrome: background, surface: step(0.03), popover: step(0.06), raised: step(0.09),
      hover: step(0.09), selected: step(0.13), border: step(0.13), input: step(0.18),
      muted: step(0.6), dim: step(0.42), accent, accent_foreground: luminance(accent) > 0.6 ? "#000000" : "#ffffff",
      solid: accent, solid_foreground: luminance(accent) > 0.6 ? "#000000" : "#ffffff",
    },
  };
}

export function layout(prefix) {
  const block = (id, size, content, extra = {}) => ({ id, type: "block", ...(size ? { size } : {}), content, ...extra });
  return {
    id: "root", theme: prefix, titlebar: "none", traffic_lights: [12, 21], background: "canvas",
    terminal_padding: [14, 12], type: "column", resizable: false, divider: { width: 1, color: "border" },
    children: [
      block("topbar", { px: 52 }, { mod: `${prefix}-chrome` }, { window_drag: true }),
      {
        id: "body", type: "row", divider: { width: 1, color: "border" },
        children: [
          {
            id: "sidebar", type: "column", size: { px: 260 }, min: 44, max: 480, background: "chrome", resizable: false,
            children: [
              { id: "sidebar-lists", type: "column", children: [
                block("spaces", { weight: 1 }, { mod: "spaces" }, { min: 90 }),
                block("agents", { weight: 1 }, { mod: "agents" }, { min: 90 }),
              ] },
              block("sidebar-footer", { px: 69 }, { mod: "workspace-chrome", props: { footer: true } }),
            ],
          },
          {
            id: "work", type: "column", resizable: false,
            children: [
              block("tabs", { px: 42 }, { mod: "tabs" }, { window_drag: true }),
              {
                id: "work-body", type: "row", padding: 8, gap: 8,
                children: [
                  block("main", null, { tab: "active", pane: { gap: 8, radius: 10, background: "background", lone: true, border: { width: 1, color: "border" }, focus: { width: 1, color: "accent" } } }),
                  { id: "panel", type: "column", hidden: true, size: { px: 368 }, min: 280, max: 900, children: [
                    { id: "panel-body", type: "stack", active: "files", children: [block("files", null, { mod: "files" }), block("changes", null, { mod: "changes" })] },
                  ] },
                ],
              },
              block("status", { px: 28 }, { mod: "workspace-status" }),
            ],
          },
        ],
      },
    ],
  };
}

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else out.push(relative(DIR, full).split("\\").join("/"));
  }
  return out;
}

export function herdrFiles(cfg, vars) {
  const prefix = vars.prefix;
  const links = (cfg.links || []).filter((l) => l.label && /^https?:\/\//.test(l.url || "")).slice(0, 6)
    .map((l, i) => ({ id: `l${i}`, label: l.label, url: l.url }));
  const v = { ...vars, herdrLinks: JSON.stringify(links), herdrRoots: JSON.stringify(cfg.herdr.roots || []) };
  const files = new Map();
  for (const rel of walk(DIR)) {
    const out = `herdr/${rel.replace(/__prefix__/g, prefix)}`;
    const raw = readFileSync(join(DIR, rel));
    files.set(out, /\.(js|mjs|json|md)$/.test(rel) ? raw.toString("utf8").replace(/\r\n/g, "\n").replace(/\{\{(\w+)\}\}/g, (m, k) => (k in v ? v[k] : m)) : raw);
  }
  files.set(`herdr/layouts/${prefix}.json`, JSON.stringify(layout(prefix), null, 2) + "\n");
  files.set(`herdr/themes/${prefix}.json`, JSON.stringify(theme(cfg.herdr.accent, cfg.herdr.background), null, 2) + "\n");
  return files;
}
