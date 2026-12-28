// The two Soul AT32 files (devices.mjs `setup`) for the page tests.
//   const S = require("./at32_setup.cjs");
//   await S.serve(page)        before goto: a setup file that is not bundled yet
//                              gets a stand-in, made from the everyday file with
//                              a few bytes changed (its check number worked out
//                              again), and the program knows its build
//   S.bytes("at32", "setup")   a file's bytes (real when it is bundled)
//   await page.addInitScript(S.mock)   window.__part(mem, base, "at32"):
//                              which one is on a pretend chip: "setup",
//                              "everyday" or "whole" (some other Soul)
const fs = require("node:fs"), path = require("node:path");
const APP = path.join(__dirname, ".."), DIR = path.join(APP, "firmware/soul-at32");
const NAME = { at32: "Soul-AT32", ml2: "Soul-AT32-ML2", w669: "Soul-AT32-W669" }, VENDOR = { at32: 0, ml2: 1, w669: 0x69 };
const ver = fs.readdirSync(DIR).map((n) => /^Soul-AT32-v([\d.]+)\.bin$/.exec(n)).find(Boolean)[1];
const file = (fam, part) => `${NAME[fam]}${part === "setup" ? "-setup" : ""}-v${ver}.bin`;
const real = (fam, part) => fs.existsSync(path.join(DIR, file(fam, part)));
const le32 = (b, o) => b.readUInt32LE(o);
function crc(words, a, b) {   // app/casefree.mjs soulCrc
  let c = 0xffffffff;
  words.forEach((w, i) => { c = (c ^ (i === a || i === b ? 0 : w)) >>> 0; for (let n = 0; n < 32; n++) c = c & 0x80000000 ? ((c << 1) ^ 0x04c11db7) >>> 0 : (c << 1) >>> 0; });
  return c;
}
const made = {};
function bytes(fam, part = "everyday") {
  if (real(fam, part)) return fs.readFileSync(path.join(DIR, file(fam, part)));
  return made[fam] ??= (() => {
    const b = Buffer.from(fs.readFileSync(path.join(DIR, file(fam, "everyday"))));
    for (let i = 0; i < 32; i++) b[0x8010 + i] ^= 0x55;
    if (VENDOR[fam]) {
      let h = 0x100;
      while (le32(b, h) !== 0x4c554f53 || le32(b, h + 12) !== VENDOR[fam]) h += 4;
      const w = Array.from({ length: le32(b, h + 4) / 4 }, (_, i) => le32(b, i * 4));
      b.writeUInt32LE(crc(w, h / 4 + 1, h / 4 + 2), h + 8);
    }
    return b;
  })();
}
async function serve(page, fams = Object.keys(NAME)) {
  const missing = fams.filter((f) => !real(f, "setup"));
  for (const f of missing) await page.route("**/" + file(f, "setup"), (r) => r.fulfill({ status: 200, contentType: "application/octet-stream", body: bytes(f, "setup") }));
  if (!missing.length) return;
  const { buildOfFile } = await import("../at32version.mjs");
  const more = missing.map((f) => `AT32_BUILDS[${JSON.stringify(buildOfFile(new Uint8Array(bytes(f, "setup")), VENDOR[f]))}] = ${JSON.stringify(ver)};`).join("\n");
  await page.route("**/at32builds.mjs", (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(path.join(APP, "at32builds.mjs"), "utf8") + "\n" + more }));
}
// Where the two files differ, for window.__part (not in the headers: a W669
// one carries the keyboard's own info block and another check number)
const marks = {};
for (const f of Object.keys(NAME)) {
  const a = bytes(f), s = bytes(f, "setup"), at = [];
  for (let i = 0x1000; i < Math.min(a.length, s.length) && at.length < 64; i++) if (a[i] !== s[i] && !(i >= 0xc000 && i < 0xc800)) at.push([i, a[i], s[i]]);
  marks[f] = at;
}
const mock = `window.__part = ((M) => (mem, base, fam) => { const all = (n) => M[fam].every((m) => mem[base + m[0]] === m[n]); return all(2) ? "setup" : all(1) ? "everyday" : "whole"; })(${JSON.stringify(marks)});`;
module.exports = { ver, file, bytes, serve, mock, real };
