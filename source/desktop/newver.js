// Is there a newer Soul HE (3.0)? Asks GitHub's public list of releases for
// the newest version, at most once a day, and only says so: nothing is
// downloaded or run. The request carries no name, number or account of this
// PC or keyboard. Off with the switch in Settings; then nothing is asked.
const path = require("node:path");
const nodeFs = require("node:fs");

const REPO = "2kdjunior/Keyboard-firmware-flash";
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const PAGE = `https://github.com/${REPO}/releases`;
const DAY = 24 * 3600e3;

const parts = (v) => { const m = /^v?(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?$/.exec(String(v).trim()); return m ? [+m[1], +m[2], +(m[3] || 0)] : null; };
function newer(a, b) {   // is version a newer than b?
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// GitHub's answer -> { version, url } or null (a draft, a test version, anything odd)
function readRelease(j) {
  const v = j && !j.draft && !j.prerelease && parts(j.tag_name);
  if (!v) return null;
  return { version: v.join("."), url: `${PAGE}/tag/${encodeURIComponent(j.tag_name)}` };
}

function createNewVersion({ dir, version, fetch, fs = nodeFs, now = Date.now }) {
  const file = path.join(dir, "newer-version.json");
  let s = { on: true, asked: 0, latest: null };
  try { const o = JSON.parse(fs.readFileSync(file, "utf8")); s = { on: o.on !== false, asked: Number(o.asked) || 0, latest: parts(o.latest?.version) ? { version: o.latest.version, url: readRelease({ tag_name: "v" + o.latest.version }).url } : null }; } catch { /* first time */ }
  const save = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(s)); } catch { /* asks again next start */ } };
  const answer = () => ({ on: s.on, version, latest: s.on && s.latest && newer(s.latest.version, version) ? s.latest : null });
  let going = null;
  async function ask() {
    s.asked = now(); save();   // also when it fails: once a day is enough
    try {
      const r = await fetch(API, { headers: { accept: "application/vnd.github+json", "user-agent": "Soul-HE" }, credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
      const got = r.ok ? readRelease(await r.json()) : null;
      if (got) { s.latest = got; save(); }
    } catch { /* offline: tomorrow */ }
  }
  return {
    async check() {
      const since = now() - s.asked;
      if (s.on && (since >= DAY || since < 0)) await (going ??= ask().finally(() => { going = null; }));
      return answer();
    },
    set(on) { s.on = !!on; if (!on) s.latest = null, s.asked = 0; save(); return answer(); },
  };
}

module.exports = { createNewVersion, newer, readRelease, API, PAGE };
