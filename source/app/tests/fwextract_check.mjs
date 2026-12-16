// The firmware finder (app/fwextract.mjs) and its Python twin
// (tools/fw_extract.py), on pretend updaters made by make_fx_samples.py
// (no vendor firmware): what each must give, the same answer from both,
// the same answer on damaged copies of them, the same images as the
// RongYuan reader (app/rypackage.mjs) on its own pretend packages, and the
// limits (zip bombs, depth, size).
// usage: node fwextract_check.mjs
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { deflateRawSync, gzipSync } from "node:zlib";
import * as fx from "../fwextract.mjs";
import { readRyPackage, checkRyImage, matchRyPackage } from "../rypackage.mjs";
import { parseStockV2 } from "../casefree.mjs";

let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };
const root = new URL("../../", import.meta.url).pathname;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const tmp = mkdtempSync("/tmp/fxcheck-");
const py = (dir) => JSON.parse(execFileSync("python3", ["-I", `${root}tools/fw_extract.py`, "--json", dir], { maxBuffer: 1 << 28 }).toString());
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- the pretend updaters: what each gives, and the same from both readers
const S = `${tmp}/s`;
execFileSync("python3", ["-I", `${root}app/tests/make_fx_samples.py`, S]);
const man = JSON.parse(readFileSync(`${S}/manifest.json`, "utf8"));
const pyAll = py(S);
const results = {};
for (const [file, want] of Object.entries(man)) {
  const bytes = new Uint8Array(readFileSync(`${S}/${file}`));
  const r = fx.extractFile(bytes, file);
  results[file] = r;
  const js = fx.summary(r), p = pyAll[`s/${file}`] && JSON.parse(JSON.stringify(pyAll[`s/${file}`]));
  // the Python twin names files by their folder: compare with that removed
  const strip = (s) => JSON.parse(JSON.stringify(s).replaceAll('"s/', '"'));
  p.images.forEach((x, i) => { ok(x.sha256 === sha(r.images[i]?.file || new Uint8Array()), `${file}: image ${i + 1} SHA-256 the same in Python`); delete x.sha256; });
  ok(same(js, strip(p)), `${file}: Python twin gives the same answer`);
  ok(r.images.length === want.images.length, `${file}: ${want.images.length} image(s) (got ${r.images.length}: ${r.images.map((x) => x.kind + " " + x.where).join("; ")})`);
  want.images.forEach((w, i) => {
    const im = r.images[i];
    if (!im) return;
    ok(im.kind === w.kind && im.base === w.base, `${file}: image ${i + 1} is ${w.kind} at 0x${w.base.toString(16)} (got ${im.kind} at ${im.base?.toString(16)})`);
    if (w.usb) ok(same(im.usb, w.usb), `${file}: USB IDs ${w.usb} (got ${im.usb})`);
    if (w.versions) ok(same(im.versions, w.versions), `${file}: version ${w.versions} (got ${im.versions})`);
    if (w.size) ok(im.size === w.size, `${file}: ${w.size} bytes`);
    if (w.whereEnds) ok(im.where.endsWith(w.whereEnds), `${file}: found in ...${w.whereEnds} (${im.where})`);
    if (w.whereHas) ok(im.where.includes(w.whereHas), `${file}: found in ${w.whereHas} (${im.where})`);
  });
  for (const u of want.unreadable || []) ok(r.unreadable.some((x) => x.where.endsWith(u)), `${file}: ${u} reported as encrypted or scrambled`);
  if (!want.unreadable) ok(!r.unreadable.length, `${file}: nothing reported as encrypted`);
  for (const [w, why] of want.refused || []) ok(r.refused.some((x) => x.why === why && x.where.includes(w)), `${file}: ${w} refused (${why}): ${JSON.stringify(r.refused)}`);
  for (const nt of want.notes || []) ok(r.notes.includes(nt), `${file}: note ${nt}`);
  for (const im of r.images) ok(im.size <= fx.LIMITS.maxImage && im.file.length <= fx.LIMITS.maxImage + 18, `${file}: image within the size limit`);
}

// --- what the finds are good for
{
  const ml = results["MAD68R_Updater.exe"].images[0];
  ok(parseStockV2(ml.file, 0x10a7).version === "1.03", "the MadLions file found passes the MAD68 R stock check (AT32F405, high-speed USB)");
  let refused = false; try { parseStockV2(ml.file, 0x1123); } catch { refused = true; }
  ok(refused, "and is refused for another keyboard (MAD68 HE V2)");
  const ry = results["ID_2949_RY5088_AKKO_M1V5_TMR_V407.zip"];
  const { slice, whole } = checkRyImage(ry.images[0].bytes);
  ok(whole && slice.length <= 0x23000, "the RongYuan image found passes the RongYuan check (whole chip, part from 0x08005000 kept)");
  ok(matchRyPackage(ry.hints, 2949) === "the package's name", "and matches model 2949 by the package's name");
  ok(ry.hints.version === "v407", "the package's version (v407) is read from its name");
  let other = false; try { matchRyPackage(ry.hints, 2307); } catch { other = true; }
  ok(other, "and is refused for another model (2307)");
  const sigs = results["rsrc_updater.exe"];
  ok(sigs.images[0].where === "rsrc_updater.exe > resource RCDATA/#101" && !sigs.images.some((x) => /ICON/.test(x.where)), "resources: RCDATA opened, icons skipped");
}

// --- damaged copies: both readers still agree, and nothing throws
{
  const F = `${tmp}/fuzz`;
  mkdirSync(F);
  let x = 4242;
  const r = () => (x = (x * 1103515245 + 12345) >>> 0) >>> 8;
  const files = Object.keys(man).sort();
  for (let i = 0; i < 90; i++) {
    const f = files[i % files.length], b = new Uint8Array(readFileSync(`${S}/${f}`));
    for (let k = 1 + (r() % 6); k > 0; k--) b[r() % b.length] = r() & 255;
    writeFileSync(`${F}/${String(i).padStart(2, "0")}_${f}`, b);
  }
  const p = py(F);
  let agree = 0, threw = 0;
  for (const f of readdirSync(F).sort()) {
    let js;
    try { js = fx.summary(fx.extractFile(new Uint8Array(readFileSync(`${F}/${f}`)), `fuzz/${f}`)); } catch { threw++; continue; }
    const q = p[`fuzz/${f}`]; q.images.forEach((y) => delete y.sha256);
    if (same(js, q)) agree++; else console.log("  differs:", f, JSON.stringify(js), JSON.stringify(q));
  }
  ok(threw === 0, `90 damaged copies: the page's reader never throws (${threw})`);
  ok(agree === 90, `90 damaged copies: both readers agree on ${agree}`);
}

// --- the RongYuan reader's own pretend packages: the same images
{
  const R = `${tmp}/ry`;
  execFileSync("python3", ["-I", `${root}app/tests/make_ry_packages.py`, R]);
  const rm = JSON.parse(readFileSync(`${R}/manifest.json`, "utf8"));
  let checked = 0;
  for (const m of rm) {
    const bytes = new Uint8Array(readFileSync(`${R}/${m.file}`));
    let pkg = null; try { pkg = await readRyPackage(bytes, m.file.split("/").pop()); } catch { /* refused there */ }
    const r = fx.extractFile(bytes, m.file.split("/").pop());
    if (pkg) { checked++; ok(r.images.some((im) => im.kind === "rongyuan" && sha(im.bytes) === sha(pkg.image)), `${m.file}: the same keyboard image as the RongYuan reader`); }
    if (/DONGLE/.test(m.file)) ok(r.images.length && r.images.every((im) => im.kind === "rongyuan-dongle"), `${m.file}: named the wireless receiver's firmware`);
    if (/LOCKED/.test(m.file)) ok(r.refused.some((x) => x.why === "locked"), `${m.file}: locked, said so`);
    if (/DAMAGED/.test(m.file)) ok(r.refused.some((x) => x.why === "damaged"), `${m.file}: damaged, said so`);
  }
  ok(checked >= 9, `${checked} RongYuan packages compared`);
}

// --- the decoder and the limits
{
  let x = 7;
  const r = () => (x = (x * 1103515245 + 12345) >>> 0) >>> 16;
  let good = 0;
  for (let i = 0; i < 40; i++) {
    const data = Uint8Array.from({ length: 1000 + r() * 2 }, () => (r() % 7 ? r() % 16 : r() & 255));
    const z = deflateRawSync(data, { level: i % 10 });
    const out = fx.inflateAt(z, 0, { cap: 1 << 20 });
    if (out.done && out.used === z.length && sha(out.out) === sha(data)) good++;
  }
  ok(good === 40, "the decoder gives zlib's bytes back, and where each stream ends (40 streams)");
  const zeros = deflateRawSync(new Uint8Array(1 << 20));
  let big = null; try { fx.inflateAt(zeros, 0, { cap: 1 << 16 }); } catch (e) { big = e.message; }
  ok(big === "too big", "the decoder stops at its limit (1 MB of zeros, 64 KB allowed)");
  const deep = fx.extractFile(new Uint8Array(readFileSync(`${S}/deep.zip`)), "deep.zip");
  ok(deep.refused.length === 1 && deep.refused[0].why === "too-deep" && (deep.refused[0].where.match(/ > /g) || []).length === fx.LIMITS.maxDepth + 1, `opened ${fx.LIMITS.maxDepth} files deep, no deeper`);
  const huge = fx.extractFile(new Uint8Array(16), "x", { limits: { ...fx.LIMITS, maxFile: 8 } });
  ok(huge.refused[0]?.why === "file-too-big" && !huge.images.length, "a file over the size limit is not read");
  // many gzip streams of 1 MB each: stops at the total limit
  const one = gzipSync(new Uint8Array(1 << 20));
  const many = new Uint8Array(one.length * 40 + 64);
  for (let i = 0; i < 40; i++) many.set(one, 32 + i * one.length);
  const bud = fx.extractFile(many, "many.bin", { limits: { ...fx.LIMITS, maxTotalOut: 8 << 20 } });
  ok(bud.refused.some((q) => q.why === "budget"), "everything unpacked from one file is limited too (8 MB here)");
  // a big file of noise: reported, and read in reasonable time
  const noise = new Uint8Array(16 << 20);
  for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536));
  const t0 = Date.now();
  const nr = fx.extractFile(noise, "noise.bin");
  const ms = Date.now() - t0;
  ok(!nr.images.length && nr.unreadable.length === 1, "16 MB of noise: no image, reported as scrambled");
  ok(ms < 20000, `16 MB of noise read in ${(ms / 1000).toFixed(1)} s`);
  // a whole folder at once, with SHA-256s and no duplicates
  const files = readdirSync(S).sort().map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(`${S}/${f}`)) }));
  const all = await fx.extractFiles(files, { yieldEvery: null });
  ok(all.images.length === 11 && all.images.every((im) => /^[0-9a-f]{64}$/.test(im.sha256) && im.sha256 === sha(im.file)), `a folder: 11 images with their SHA-256 (${all.images.length})`);
  ok(new Set(all.images.map((im) => im.sha256)).size === all.images.length, "no image listed twice");
}

// --- nothing in the finder writes to a keyboard
{
  const src = readFileSync(`${root}app/fwextract.mjs`, "utf8") + readFileSync(`${root}app/fwextractui.mjs`, "utf8");
  ok(!/sendReport|sendFeatureReport|transferOut|controlTransferOut|writeImage|ryWrite|navigator\.usb/.test(src), "the finder has no way to send anything to a keyboard");
  ok(!/eval\(|new Function|import\(/.test(src), "and runs nothing it reads");
}

rmSync(tmp, { recursive: true, force: true });
console.log(`${n - fails}/${n} checks passed`);
process.exitCode = fails ? 1 : 0;
