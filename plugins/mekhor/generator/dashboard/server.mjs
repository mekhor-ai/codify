// The mekhor onboarding dashboard: a local web app where an org's admin answers the onboarding
// questions, sees which plugins and skills they'll get and why, previews the files, and generates
// their marketplace. Node 18+, no dependencies.
//
// Listens on 127.0.0.1 only. Every API call needs the per-launch token printed in the URL, so
// another site open in the browser can't drive it.

import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decide, missing } from "../questionnaire.mjs";
import { generateAndVerify, plan } from "../generate.mjs";
import { scanWorkspace } from "../scan.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const STATIC = {
  "/": [join(HERE, "index.html"), "text/html"],
  "/app.js": [join(HERE, "app.js"), "text/javascript"],
  "/styles.css": [join(HERE, "styles.css"), "text/css"],
  "/questionnaire.mjs": [join(HERE, "..", "questionnaire.mjs"), "text/javascript"],
  "/guide.mjs": [join(HERE, "..", "guide.mjs"), "text/javascript"],
  "/community.mjs": [join(HERE, "..", "community.mjs"), "text/javascript"],
  "/stacks.mjs": [join(HERE, "..", "stacks.mjs"), "text/javascript"],
  "/favicon.ico": [join(HERE, "assets", "favicon.ico"), "image/x-icon"],
  "/assets/icon-32.png": [join(HERE, "assets", "icon-32.png"), "image/png"],
  "/assets/icon-64.png": [join(HERE, "assets", "icon-64.png"), "image/png"],
  "/assets/icon-180.png": [join(HERE, "assets", "icon-180.png"), "image/png"],
  "/assets/icon-header.png": [join(HERE, "assets", "icon-header.png"), "image/png"],
};

export function start({ port = 4477, answersFile = resolve("mekhor.answers.json"), open = true } = {}) {
  const token = randomBytes(18).toString("hex");

  const api = {
    "GET /api/state": () => ({ answers: existsSync(answersFile) ? JSON.parse(readFileSync(answersFile, "utf8")) : {}, answersFile }),
    "POST /api/save":({ answers }) => { writeFileSync(answersFile, JSON.stringify(answers, null, 2) + "\n"); return { saved: answersFile }; },
    "POST /api/scan": ({ folder }) => scanWorkspace(folder),
    "POST /api/preview": ({ answers }) => {
      const gaps = missing(answers);
      if (gaps.length) return { errors: gaps.map((q) => `Answer "${q.label}"`) };
      const { profile } = decide(answers);
      const result = plan(profile);
      if (result.errors.length) return { errors: result.errors };
      return { errors: [], plugins: result.plugins, files: [...result.files.keys()].sort(), profile };
    },
    "POST /api/generate": async ({ answers, outDir, force }) => {
      if (!outDir) return { errors: ["Choose an output folder."] };
      const { profile } = decide(answers);
      writeFileSync(answersFile, JSON.stringify(answers, null, 2) + "\n");
      const out = resolve(outDir.replace(/^~(?=[\\/])/, process.env.HOME || process.env.USERPROFILE || "~"));
      const g = await generateAndVerify(profile, out, { force: Boolean(force), answers });
      if (g.errors.length) return { errors: g.errors };
      writeFileSync(join(out, "mekhor.answers.json"), JSON.stringify(answers, null, 2) + "\n");
      const r = g.report;
      return {
        errors: [], out, profile, plugins: g.result.plugins.map((p) => p.name),
        version: g.version, previousVersion: g.previousVersion, bump: g.bump, first: g.first, summary: g.summary,
        report: { created: r.created.length, updated: r.updated.length, removed: r.removed.length, unchanged: r.unchanged.length, keptEdited: r.keptEdited, keptRemoved: r.keptRemoved },
        verify: g.verify,
        snapshot: g.snapshot,
        smokeCommand: `node "${join(HERE, "..", "cli.mjs")}" smoke "${out}" --full`,
      };
    },
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const send = (code, body, type = "application/json") => {
      res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };
    if (STATIC[url.pathname] && req.method === "GET") {
      const [file, type] = STATIC[url.pathname];
      return send(200, readFileSync(file), type);
    }
    const handler = api[`${req.method} ${url.pathname}`];
    if (!handler) return send(404, { error: "not found" });
    if (req.headers["x-mekhor-token"] !== token) return send(403, { error: "bad token: reopen the URL printed in the terminal" });
    let body = {};
    if (req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { return send(400, { error: "invalid JSON" }); }
    }
    try { send(200, await handler(body)); }
    catch (e) { send(200, { errors: [e.message] }); }
  });

  server.listen(port, "127.0.0.1", () => {
    const link = `http://127.0.0.1:${port}/#token=${token}`;
    console.log(`mekhor onboarding: ${link}\nAnswers are saved to ${answersFile}. Ctrl+C to stop.`);
    if (open) {
      const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", link]] : process.platform === "darwin" ? ["open", [link]] : ["xdg-open", [link]];
      execFile(cmd, args, () => {});
    }
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--port");
  start({ port: i > 0 ? Number(process.argv[i + 1]) : 4477, open: !process.argv.includes("--no-open") });
}
