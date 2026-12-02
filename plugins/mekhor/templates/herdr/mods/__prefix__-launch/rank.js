// Ordering and matching for the launcher, free of the `herdr` import so it can be tested with node.

export const folderKey = (p, caseless = true) => {
  const k = String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return caseless ? k.toLowerCase() : k;
};

export const within = (child, parent, caseless = true) => {
  if (!child || !parent) return false;
  const c = folderKey(child, caseless);
  const p = folderKey(parent, caseless);
  return c === p || c.startsWith(p + "/");
};

// Name prefix beats a word start inside the name, which beats a substring, then the path, then
// the letters in order. -1 means no match.
export function score(filter, repo) {
  const f = filter.trim().toLowerCase();
  if (!f) return 0;
  const name = repo.name.toLowerCase();
  if (name === f) return 400;
  if (name.startsWith(f)) return 300;
  const at = name.indexOf(f);
  if (at > 0) return /[-_. ]/.test(name[at - 1]) ? 200 : 150;
  if (folderKey(repo.path).includes(f)) return 60;
  let i = 0;
  for (let j = 0; j < name.length && i < f.length; j++) if (name[j] === f[i]) i++;
  return i === f.length ? 10 : -1;
}

export const order = (repos, filter) => repos
  .map((r) => ({ r, s: score(filter, r) }))
  .filter((x) => x.s >= 0)
  .sort((a, b) => b.s - a.s || (b.r.used ?? 0) - (a.r.used ?? 0))
  .map((x) => x.r);

// The space already working in this repo, if any.
export function openSpace(repo, spaces, panes, caseless = true) {
  for (const s of spaces) {
    if (s.machine) continue;
    const tabs = new Set((s.tabs ?? []).map((t) => t.id));
    if (panes.some((p) => tabs.has(p.tab) && within(p.cwd, repo.path, caseless))) return s;
  }
  return spaces.find((s) => !s.machine && within(s.folder, repo.path, caseless)) ?? null;
}

export function ago(ms, now = Date.now()) {
  if (!ms) return "";
  const m = Math.max(1, Math.round((now - ms) / 60000));
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  if (m < 20160) return `${Math.round(m / 1440)}d`;
  return `${Math.round(m / 10080)}w`;
}
