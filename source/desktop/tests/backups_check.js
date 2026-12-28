// The settings kept by itself (backups.js) and the question for a newer
// version (newver.js), plain Node with stand-ins.   node tests/backups_check.js
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createBackups } = require("../backups");
const { createNewVersion, newer, readRelease, API } = require("../newver");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "backups-"));

(async () => {
  const b = createBackups({ folder: () => path.join(dir, "Soul HE", "backups") });
  ok(b.list().length === 0, "no folder yet: an empty list");
  const text = JSON.stringify({ soulhe: 2, kind: "keyboard" });
  for (let i = 0; i < 9; i++) b.keep(`MAD60_aaaaaaaa_2026-12-0${i + 1}_100000_auto.json`, text);
  b.keep("MAD60_aaaaaaaa_2026-01-01_100000_update.json", text); b.keep("X68_bbbbbbbb_2026-01-01_100000_auto.json", text);
  const l = b.list().sort();
  ok(l.length === 8 && !l.includes("MAD60_aaaaaaaa_2026-12-03_100000_auto.json") && l.includes("MAD60_aaaaaaaa_2026-12-04_100000_auto.json") && l.includes("MAD60_aaaaaaaa_2026-01-01_100000_update.json"), "six plain ones each, the one from before an update stays", l.join());
  ok(b.read("X68_bbbbbbbb_2026-01-01_100000_auto.json") === text && !fs.readdirSync(path.join(dir, "Soul HE", "backups")).some((n) => n.endsWith(".part")), "read back whole, nothing half written");
  ok(["../x.json", "a.json", "MAD60_aaaaaaaa_2026-12-01_100000_auto.json/../../x", "MAD60_aaaaaaaa_2026-12-01_100000_evil.json"].every((n) => throws(() => b.keep(n, text)) && throws(() => b.read(n))), "only its own names: no other file can be read or written");
  ok(throws(() => b.keep(l[0], "nope")) && throws(() => b.keep(l[0], "{}")) && b.read(l[0]) === text, "not a backup: refused, the old one stays");
  const full = createBackups({ folder: () => path.join(dir, "Soul HE", "backups"), fs: { ...fs, writeFileSync: (f) => { fs.writeFileSync(f, "{"); throw new Error("disk full"); } } });
  ok(throws(() => full.keep("MAD60_aaaaaaaa_2026-12-10_100000_auto.json", text)) && fs.readdirSync(path.join(dir, "Soul HE", "backups")).length === l.length, "a full disk: it says so, and leaves no half file behind");
  fs.writeFileSync(path.join(dir, "Soul HE", "backups", "mine.json"), "{}");
  for (let i = 0; i < 9; i++) b.keep(`X68_bbbbbbbb_2026-11-0${i + 1}_100000_auto.json`, text);
  ok(fs.existsSync(path.join(dir, "Soul HE", "backups", "mine.json")), "your own file in that folder is never cleared away");

  ok(newer("3.0.1", "3.0.0") && newer("3.1", "3.0.9") && newer("10.0.0", "9.9.9") && !newer("3.0.0", "3.0.0") && !newer("2.28.0", "3.0.0") && !newer("x", "3.0.0"), "which version is newer");
  ok(readRelease({ tag_name: "v3.0.1" }).url.endsWith("/2kdjunior/Keyboard-firmware-flash/releases/tag/v3.0.1") && !readRelease({ tag_name: "v3.0.1", draft: true }) && !readRelease({ tag_name: "v3.1.0", prerelease: true }) && !readRelease({ tag_name: "nightly" }) && !readRelease(null), "GitHub's answer: drafts, test versions and odd names don't count; the link is always the project's own");
  let t = 1e12, calls = [], reply = { ok: true, json: async () => ({ tag_name: "v3.0.1", html_url: "https://evil.example/" }) };
  const mk = (version = "3.0.0") => createNewVersion({ dir: path.join(dir, "ud"), version, now: () => t, fetch: async (...a) => { calls.push(a); if (reply instanceof Error) throw reply; return reply; } });
  let v = mk(), r = await v.check();
  ok(r.latest?.version === "3.0.1" && /^https:\/\/github\.com\/2kdjunior\//.test(r.latest.url) && calls.length === 1 && calls[0][0] === API, "asks once and says 3.0.1 is out");
  ok(calls[0][1].credentials === "omit" && calls[0][1].headers["user-agent"] === "Soul-HE" && !calls[0][1].body && Object.keys(calls[0][1].headers).length === 2, "the request says nothing about the PC, not even the version");
  t += 23 * 3600e3; v = mk(); r = await v.check();
  ok(calls.length === 1 && r.latest?.version === "3.0.1", "started again the same day: no second question, still says so");
  t += 2 * 3600e3; reply = new Error("offline"); r = await v.check(); await v.check();
  ok(calls.length === 2 && r.latest?.version === "3.0.1", "the next day it asks again; offline: quiet, and not again and again");
  ok((await mk("3.0.1").check()).latest === null, "after the update: nothing to say");
  r = v.set(false); t += 9 * 24 * 3600e3; await v.check(); r = await mk().check();
  ok(calls.length === 2 && r.on === false && r.latest === null, "switched off: never asks, also after a restart");
  reply = { ok: true, json: async () => ({ tag_name: "v3.2.0" }) }; v = mk(); v.set(true); r = await v.check();
  ok(calls.length === 3 && r.latest?.version === "3.2.0", "switched on again: asks at once");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : "all ok"); process.exit(fails ? 1 : 0);
})();
