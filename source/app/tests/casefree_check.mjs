// Case-free install logic (app/casefree.mjs, app/flasher.mjs V2): packets
// against ry5088-flasher's own test vectors, the Soul AT32 vendor files
// against the firmware build, stock-file checks, the RongYuan package
// unpacker, and pretend updaters that keep what they are sent.
// usage: node casefree_check.mjs [ML2.bin RY.bin]   (defaults: the build)
import { readFileSync, existsSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import * as cf from "../casefree.mjs";
import { FIRMWARE_CASEFREE } from "../devices.mjs";
import { flashPackets, writeImage, hidExchange, updaterReply, eraseWaitMs, frame, V2 } from "../flasher.mjs";
import { ryModel, RY_MODELS } from "../ry_models.mjs";

let n = 0, fails = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };
const root = new URL("../../", import.meta.url).pathname;
const bundled = (rel, fallback) => existsSync(rel) ? rel : fallback;
const [ml2Arg, ryArg] = process.argv.slice(2);
const ml2Path = ml2Arg || bundled(`${root}build/soul-at32-ml2/soul-at32-ml2.bin`, `${root}app/firmware/soul-at32/Soul-AT32-ML2-v1.22.0.bin`);
const ryPath = ryArg || bundled(`${root}build/soul-at32-ry/soul-at32-ry.bin`, `${root}app/firmware/soul-at32/Soul-AT32-RY-v1.22.0.bin`);
const ML2 = new Uint8Array(readFileSync(ml2Path)), RY = new Uint8Array(readFileSync(ryPath));
const throws = (f) => { try { f(); return false; } catch { return true; } };
const throwsA = async (f) => { try { await f(); return false; } catch { return true; } };

// --- the update mode's USB ID, read from a whole copy
{
  const whole = (put = []) => {
    const b = new Uint8Array(0x40000).fill(0xff);
    for (let i = 0; i < 0x4800; i++) b[i] = (i * 7) & 0x0f;   // no 0x12 in it
    b.set(new TextEncoder().encode("AT32F405 8KMKB  "), 0x5000);
    for (const [at, v] of put) b.set(v, at);
    return b;
  };
  const desc = (v, p) => [0x12, 1, 0x32, 2, 0x16, 0x40, v & 255, v >> 8, p & 255, p >> 8, 0x2c, 1, 1, 2];   // as in the public 2679 / 2949 copies
  const id = (b) => { const r = cf.ryBootIdIn(b); return r && `${r.vid.toString(16)}:${r.pid.toString(16)}`; };
  ok(id(whole([[0x36a5, desc(0x3151, 0x502a)]])) === "3151:502a", "a whole copy names 3151:502A");
  ok(id(whole([[0x36a5, desc(0x374a, 0xa2ff)]])) === "374a:a2ff", "a brand's own update ID is read too");
  ok(id(whole()) === null && id(whole([[0x36a5, desc(0x1234, 0x502a)]])) === null, "none, or a vendor that is not RongYuan's: null");
  ok(id(whole([[0x36a5, desc(0x3151, 0x502a)], [0x2000, desc(0x3151, 0x5039)]])) === null, "two different answers: null");
  ok(id(whole([[0x36a5, desc(0x3151, 0x502a)]]).subarray(0x5000)) === null, "the program part alone does not say");
  ok(id(whole([[0x9000, desc(0x3151, 0x502a)]])) === null, "only the updater's part is looked at");
  for (const f of ["2679-v402/flash_256k.bin", "2949-v407/dfu_dumps/full_flash_v405.bin"]) {
    const p = `/tmp/research/monsgeek-akko-linux/firmwares/${f}`;
    if (existsSync(p)) ok(id(new Uint8Array(readFileSync(p))) === "3151:502a", `real copy ${f}: 3151:502A`);
  }
}

// --- RongYuan frames: ry5088-flasher proto.rs unit tests
const hex = (a) => [...a].map((x) => x.toString(16).padStart(2, "0")).join(" ");
ok(hex(cf.ryStart(1403, 89788).slice(0, 7)) === "ba c0 7b 05 bc 5e 01", "START bytes as ry5088-flasher");
ok(hex(cf.ryComplete(1403, 0x8687e8).slice(0, 7)) === "ba c2 7b 05 e8 87 86", "COMPLETE bytes as ry5088-flasher");
ok(cf.ryChecksum(new Uint8Array([1, 2])) === 1 + 2 + 62 * 0xff, "checksum counts the 0xFF padding");
const gi = cf.ryGetInfor();
ok(gi[0] === 0x8f && gi[7] === 0x70 && gi.slice(0, 8).reduce((a, b) => (a + b) & 255, 0) === 0xff, "GET_INFOR header sums to 0xFF");
ok(hex(cf.ryEnterUpdater().slice(0, 8)) === "7f 55 aa 55 aa 00 00 " + ((0xff - ((0x7f + 0x55 + 0xaa + 0x55 + 0xaa) & 255)) & 255).toString(16).padStart(2, "0"), "enter-updater frame");
ok(JSON.stringify(cf.ryParseInfor(Uint8Array.from([0x8f, 0x03, 0x09, 0, 0, 0, 0, 0x06, 0x03]))) === JSON.stringify({ devId: 2307, version: "v306" }), "GET_INFOR 2307 v306");
ok(cf.ryParseInfor(Uint8Array.from([0, 0x8f, 0x53, 0x09, 0, 0, 0, 0, 0x02, 0x03]))?.devId === 2387, "GET_INFOR with a leading report ID");
ok(cf.ryAck(Uint8Array.from([0xab, 0xc2, 0, 0, 0x55])) === true && cf.ryAck(Uint8Array.from([0xab, 0xc2, 0, 0, 0xaa])) === false, "ACK ok / fail");

// --- the model list
ok(RY_MODELS.length === 291 && RY_MODELS.filter((m) => m.length > 5).length === 34, "291 RY5088 models, 34 with a stock image");
ok(cf.ryVerdict(2307).casefree && ryModel(2307).name === "FUN60 Ultra", "FUN60 Ultra 2307: case-free");
ok(!cf.ryVerdict(1933).casefree && !cf.ryVerdict(2247).casefree, "M1 V5 (no stock image on the server): not case-free");
ok(!cf.ryVerdict(1).casefree && cf.ryVerdict(1).model === null, "unknown model: not case-free");

const { RY_NOT_HALL } = await import("../ry_platforms.mjs");
// --- the platform gate: by model number (dev_id), never by product ID
{
  const { ryPlatform, RY_PLATFORM_IDS, RY_PLATFORMS } = await import("../ry_platforms.mjs");
  ok(RY_MODELS.every((m) => RY_NOT_HALL.has(m[0]) || ryPlatform(m[0])?.at32) && [...RY_NOT_HALL].every((i) => !ryPlatform(i).at32), "every model in the RY5088 list is an Artery AT32 board, but for the ones without Hall sensors");
  ok(RY_PLATFORM_IDS.every((i) => RY_PLATFORMS[ryPlatform(i).platform]), `${RY_PLATFORM_IDS.length} dev_ids in the platform table, each with a known platform`);
  for (const [dev, plat] of [[4039, "ry6602"], [3477, "ry6609"], [1466, "yc3121"], [2730, "yc3123"], [1025, "yc500"], [2408, "pan1086"], [4244, "ry6602"], [3733, "yc3123"]]) {
    const v = cf.ryVerdict(dev);
    ok(v.refuse && !v.casefree && !v.importable && v.platform.platform === plat && /not an Artery AT32 chip/.test(v.why), `model ${dev} (${plat}): refused, plain sentence`);
  }
  // 3.0: every Artery board in RongYuan's own registry can be installed on, no other board can
  const { RY_REGISTRY_ROWS } = await import("../stockcfg/ry_registry.mjs");
  const wrong = RY_REGISTRY_ROWS.filter((r) => { const v = cf.ryVerdict(r[0]); return r[2] === "ry5088" && !RY_NOT_HALL.has(r[0]) ? !v.oneWay && !v.casefree : v.oneWay || v.casefree || (/^(ry|yc|pan)\d/.test(r[2]) && !v.refuse); }).map((r) => r[0]);
  ok(!wrong.length && RY_REGISTRY_ROWS.filter((r) => r[2] === "ry5088").length > 700, `RongYuan's registry: all Artery boards offered, all others refused${wrong.length ? `: wrong ${wrong.slice(0, 8)}` : ""}`);
  ok(cf.ryVerdict(3773).oneWay && cf.ryVerdict(3773).model.name === "5108 V5 HE" && cf.ryVerdict(2314).refuse, "Akko 5108 V5 HE 3773 offered; ikbc CZ-206 2314 (ry5008) refused");
  const m1 = cf.ryVerdict(2949);
  ok(!m1.casefree && m1.importable && !m1.refuse && /no way back/.test(m1.why), "M1 V5 TMR 2949 (no server copy): not case-free, but the maker's update file can unlock it");
  ok(cf.ryVerdict(2949, { stock: { matchedBy: "the package's name" } }).casefree, "2949 with a matched stock copy saved: case-free");
  const v2 = cf.ryVerdict(4298);
  ok(v2.importable && v2.model.name === "X68 HE V2" && !v2.casefree, "X68 HE V2 4298 (not in the server list): known AT32, update file accepted");
  // a brand's own USB ID: only a copy that names the update mode opens the way
  const at = { vid: 0x3151, pid: 0x502a };
  ok(!cf.ryVerdict(4298, { vid: 0x39ab }).casefree && !cf.ryVerdict(4298, { vid: 0x39ab }).oneWay && cf.ryVerdict(4298, { vid: 0x39ab }).importable, "39AB, no copy: a stock file is asked for, and never the no-way-back install");
  ok(!cf.ryVerdict(4298, { vid: 0x39ab, stock: {} }).casefree && /whole copy/.test(cf.ryVerdict(4298, { vid: 0x39ab, stock: {} }).why), "39AB with a program-only copy: still no");
  ok(cf.ryVerdict(4298, { vid: 0x39ab, stock: { boot: at } }).casefree && cf.ryVerdict(4298, { vid: 0x39ab, stock: { boot: at } }).boot.pid === 0x502a, "39AB with a whole copy that names 3151:502A: case-free, and only that update mode");
  ok(!cf.ryVerdict(4298, { vid: 0x39ab, stock: { boot: { vid: 0x374a, pid: 0x1234 } } }).casefree, "a copy whose update mode is on another brand's ID: no");
  ok(cf.ryVerdict(2949).oneWay && !cf.ryVerdict(2949, { stock: {} }).oneWay && cf.ryVerdict(2949).boot.pid === 0x502a, "3151 with no copy: the owner's no-way-back choice stays; with a copy it is gone");
  ok(!cf.ryVerdict(99999).importable && !cf.ryVerdict(99999).casefree, "unknown model number: no case-free, no update file");
  const onServer = RY_MODELS.filter((m) => m.length > 5 && !RY_NOT_HALL.has(m[0]));
  ok(onServer.filter((m) => cf.ryVerdict(m[0], { vid: m[1] }).casefree && cf.ryVerdict(m[0], { vid: m[1] }).boot).length === 23 && onServer.filter((m) => m[1] !== cf.RY_VID).every((m) => { const v = cf.ryVerdict(m[0], { vid: m[1] }); return v.casefree && !v.boot && !cf.ryVerdict(m[0], { vid: m[1], stock: {} }).casefree; }),
    "of the 32 Hall effect models on RongYuan's server, the 23 on USB ID 3151 are case-free; the VKMS / Hator / Cherry ones on their own IDs only once the copy names the update mode");
}

// --- the Soul AT32 vendor files
ok(cf.checkSoulVendorImage(ML2, cf.VENDOR.madlions).length === ML2.length, "Soul ML2 file passes (CRC as the build)");
ok(cf.checkSoulVendorImage(RY, cf.VENDOR.rongyuan).length === RY.length - 0x200, "Soul RY file passes (CRC as the build)");
ok(throws(() => cf.checkSoulVendorImage(ML2, cf.VENDOR.rongyuan)), "ML2 file refused for RongYuan");
// The setup file (the one with the key finder) goes through the same updater
{
  const f = `${root}app/${FIRMWARE_CASEFREE[1].setup}`;
  if (existsSync(f)) {
    const s = new Uint8Array(readFileSync(f));
    ok(cf.checkSoulVendorImage(s, cf.VENDOR.madlions).length === s.length && s.length <= 0x1f800, "Soul ML2 setup file passes too, and ends before the key setup page (0x0802F800)");
    ok(throws(() => cf.checkSoulVendorImage(s, cf.VENDOR.rongyuan)), "ML2 setup file refused for RongYuan");
  } else console.log("note  the ML2 setup file is not bundled yet, so it was not checked");
  ok(!FIRMWARE_CASEFREE[2].setup, "RongYuan has one file");
}
// The start-up test build and what its timing says
{
  const T = new Uint8Array(readFileSync(`${root}app/firmware/soul-at32/Soul-AT32-ML2-test-v1.22.0.bin`));
  ok(cf.checkSoulVendorImage(T, cf.VENDOR.madlions).length === T.length, "start-up test file passes the same checks");
  const w = (o) => (T[o] | (T[o + 1] << 8) | (T[o + 2] << 16) | (T[o + 3] << 24)) >>> 0;
  ok(w(0) === 0x20000400 && w(4) < 0x08010800, "start-up test file: stack word and Reset_Handler where the stock firmware has them");
  const code = (awayMs, x = {}) => cf.ml2StartVerdict({ awayMs, ...x }).code;
  for (const [ms, want] of [[900, "refused"], [2400, "refused"], [4500, "image"], [6300, "image"], [8600, "fault"], [10400, "fault"], [12700, "stop"], [16800, "failed"], [21500, "unclear"], [24500, "crystal"], [29000, "hang-0"], [34000, "hang-1"], [39000, "hang-2"], [54000, "hang-5"], [59000, "hang-6"], [66500, "no-bus"], [74500, "no-setup"], [85000, "unclear"]])
    ok(code(ms) === want, `away ${ms} ms -> ${want}`);
  ok(code(null) === "stayed" && code(null, { back: "none" }) === "none" && code(5000, { back: "soul" }) === "ok" && code(1000, { back: "app" }) === "app", "never restarted / nothing back / Soul up / a stock firmware up");
}
ok(throws(() => cf.checkSoulVendorImage(RY, cf.VENDOR.madlions)), "RY file refused for MadLions");
for (const at of [0x300, ML2.length >> 1, ML2.length - 4]) {
  const b = ML2.slice(); b[at] ^= 0x10;
  ok(throws(() => cf.checkSoulVendorImage(b, cf.VENDOR.madlions)), `one bit changed at ${at.toString(16)} refused`);
}
ok(throws(() => cf.checkSoulVendorImage(ML2.subarray(0, ML2.length - 4), cf.VENDOR.madlions)), "cut-short file refused");
const universalPath = bundled(`${root}build/soul-at32/firmware.bin`, `${root}app/firmware/soul-at32/Soul-AT32-v1.22.0.bin`);
const universal = new Uint8Array(readFileSync(universalPath));
ok(throws(() => cf.checkSoulVendorImage(universal, cf.VENDOR.madlions)), "the universal (recovery-mode) build is refused for an updater");
ok(cf.rySlice(RY).length <= RY.length && cf.rySlice(RY)[0] === 0x41, "Soul RY file is a valid RongYuan slice");
{
  const past = RY.slice();
  new DataView(past.buffer, past.byteOffset, past.byteLength).setUint32(0x204, (0x08005000 + RY.length) | 1, true);
  ok(throws(() => cf.checkSoulVendorImage(past, cf.VENDOR.rongyuan)), "Soul RY reset at the end of the file (past the program start window): refused");
}

// The CRC agrees with the firmware's own C code (fw/src/soul_rescue.c)
{
  const words = Array.from({ length: 64 }, (_, i) => Math.imul(i, 0x9e3779b1) >>> 0);
  ok(cf.soulCrc(words, 5, 6) === 0x01794567 && cf.soulCrc([0x12345678], -1, -1) === 0xdf8a8a2b, "CRC = soul_image_crc_sw");
}

// --- MadLions V2 packets: page counts in both erase packets, base 0x08010000
{
  const { setup, data, pages } = flashPackets(ML2, V2);
  const be = (p, o) => ((p[o] << 24) | (p[o + 1] << 16) | (p[o + 2] << 8) | p[o + 3]) >>> 0;
  ok(pages === Math.ceil(ML2.length / 2048) && be(setup[0], 2) === pages && be(setup[1], 2) === pages, `AA 01 / AA 02 both count ${pages} pages`);
  ok(be(setup[0], 6) === 0x08010000 && be(data[0], 2) === 0x08010000, "base 0x08010000");
  const v1 = flashPackets(ML2);
  ok(be(v1.setup[1], 2) === 1 && be(v1.setup[0], 6) === 0x08020000, "V1 packets unchanged (sectors, 0x08020000)");
}

// pretend MadLions V2 updater: page erase, reply echoes cmd and check byte
function pretendV2({ failAt = -1, noCmdEcho = false } = {}) {
  const flash = new Uint8Array(0x30000).fill(0xff); let erasedPages = 0, started = false, i = 0;
  const fn = async (p) => {
    let acc = 0; for (let j = 0; j < 63; j++) acc |= p[j];
    if (p[0] !== 0xaa || acc !== p[63]) return null;
    if (p[1] === 0x02) { erasedPages = (p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]; }
    if (p[1] === 0x03) {
      if (i++ === failAt) return null;
      const a = (((p[2] << 24) | (p[3] << 16) | (p[4] << 8) | p[5]) >>> 0) - 0x08010000;
      if (a < 0 || a + p[7] > erasedPages * 2048) return null;
      flash.set(p.subarray(9, 9 + p[7]), a);
    }
    if (p[1] === 0x96) started = true;
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = noCmdEcho ? 0 : p[1]; r[63] = p[63]; return r;
  };
  return { fn, flash, get started() { return started; }, get pages() { return erasedPages; } };
}
{
  const u = pretendV2(); let waited = 0;
  await writeImage(u.fn, ML2, () => {}, async (ms) => { waited += ms; }, V2);
  ok(u.started && u.flash.subarray(0, ML2.length).every((x, i) => x === ML2[i]), "V2 updater holds the Soul ML2 image, started");
  ok(waited >= 20 * u.pages, `waited ${waited} ms for ${u.pages} pages`);
  // An updater that does not echo the command (older Artery updaters, e.g.
  // MAD Light 60 HE 373B:2085): MadLions' own web updater only checks the
  // last byte, so this must write too
  const old = pretendV2({ noCmdEcho: true });
  await writeImage(old.fn, ML2, () => {}, async () => {}, V2);
  ok(old.started && old.flash.subarray(0, ML2.length).every((x, i) => x === ML2[i]), "V2: an updater that does not echo the command still takes the image (like MadLions' own updater)");
  // One that echoes in its first answer must keep echoing
  const flaky = pretendV2(); const f0 = flaky.fn; let n = 0;
  const flakyFn = async (p) => { const r = await f0(p); if (r && p[1] === 0x03 && n++ === 10) r[1] = 0; return r; };
  ok(await throwsA(() => writeImage(flakyFn, ML2, () => {}, async () => {}, V2)) && !flaky.started, "V2: an echoing updater that stops echoing stops the write");
  // A reply with the wrong last byte stops it, whatever the updater
  const wrong = pretendV2({ noCmdEcho: true }); const w0 = wrong.fn; let m = 0;
  const wrongFn = async (p) => { const r = await w0(p); if (r && p[1] === 0x03 && m++ === 5) r[63] ^= 1; return r; };
  ok(await throwsA(() => writeImage(wrongFn, ML2, () => {}, async () => {}, V2)) && !wrong.started, "V2: a wrong check byte stops the write");
  const cut = pretendV2({ failAt: 50 });
  ok(await throwsA(() => writeImage(cut.fn, ML2, () => {}, async () => {}, V2)) && !cut.started, "V2: a failed write never starts a half image");
}

// The erase answered only once it is done, at the MAD Light 60 HE's real speed
// (33.5 ms a page), through the real report exchange and its real 2 s wait:
// Soul AT32 1.12.0 has 60 pages, 2.01 s (Soul HE 2.18.0 gave up at 2.00 s)
{
  const u = pretendV2(); let on = null;
  const dev = {
    addEventListener: (_t, f) => { on = f; },
    sendReport: async (_id, p) => {
      const r = await u.fn(p), late = p[1] === 0x02 ? 33.5 * u.pages : 0;
      const send = () => on({ data: new DataView(r.buffer) });
      if (late) setTimeout(send, late); else queueMicrotask(send);
    },
  };
  let err = null;
  // the longest erase an image can ask for here: up to the key wiring page
  await writeImage(hidExchange(dev, 64, 2000, { accept: updaterReply }), ML2, () => {}, async () => {}, V2).catch((e) => { err = e; });
  ok(!err && u.started && u.pages >= 60, `V2: an erase of ${u.pages} pages at 33.5 ms a page is waited for (${err?.message ?? "written"})`);
  ok(eraseWaitMs(1) >= 5000 && eraseWaitMs(63) > 4 * 33.5 * 63, "the erase wait has room for a chip four times slower");
}

// --- MadLions V2 stock files: IDs must be this keyboard's
function container(image, normal, boot) {
  const b = new Uint8Array(14 + image.length + 4);
  const dv = new DataView(b.buffer);
  dv.setUint16(0, 0x373b); dv.setUint16(2, normal); dv.setUint16(4, 0x373b); dv.setUint16(6, boot);
  b[8] = 1; b[9] = 3; dv.setUint32(10, image.length); b.set(image, 14);
  let s = 0; for (const x of image) s = (s + x) >>> 0;
  dv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
  return b;
}
// A stock program the way a compiler lays it out: vector table, handlers,
// and a literal pool with the peripheral addresses it uses
// (AT32F405: STM32F4-style map, chip ID at 0x1FFFF7E0, high-speed USB at 0x40040000)
const AT32F405 = [0x40023800, 0x40023c00, 0x40020000, 0x40020800, 0x40012000, 0x40012300, 0x40040000, 0x40026400, 0x40013c00, 0x1ffff7e0, 0x1ffff7e8];
function stockImage({ base = 0x08010000, sp = 0x20018000, consts = AT32F405, len = 0x8000 } = {}) {
  const a = new Uint8Array(len), dv = new DataView(a.buffer);
  for (let i = 0x200; i < len; i += 2) { a[i] = 0x00; a[i + 1] = 0xbf; }
  const h = (base + 0x201) >>> 0;
  dv.setUint32(0, sp, true); dv.setUint32(4, (base + 0x211) >>> 0, true);
  for (let i = 2; i < 64; i++) if (i < 7 || i > 10) dv.setUint32(i * 4, i === 13 ? 0 : h, true);
  a.set([0x10, 0xb5], 0x200); a.set([0x10, 0xb5], 0x210);
  consts.forEach((c, i) => dv.setUint32(0x400 + i * 4, c, true));
  return a;
}
{
  const img = stockImage();
  ok(cf.parseStockV2(container(img, 0x1123, 0x210e), 0x1123).boot[1] === 0x210e, "MAD68 HE V2 stock file accepted");
  ok(throws(() => cf.parseStockV2(container(img, 0x1123, 0x210e), 0x1125)), "MAD68 V2 file refused for MAD68 V2 Ultra (2110)");
  ok(throws(() => cf.parseStockV2(container(img, 0x105c, 0x2027), 0x1123)), "a V1 file refused for a V2 board");
  ok(!throws(() => cf.parseStockV2(container(img, 0x1122, 0x210d), 0x1120)), "MAD60 V2 file with 210D accepted for 1120");
  const v1img = img.slice(); new DataView(v1img.buffer).setUint32(4, 0x08020201, true);
  ok(throws(() => cf.parseStockV2(container(v1img, 0x1123, 0x210e), 0x1123)), "an image that starts at 0x08020000 refused");
}

// --- More boards on MadLions' Artery updater (MadLions' own driver, export Wl)
{
  const WL = [0x2195, 0x2179, 0x2121, 0x2122, 0x2123, 0x2115, 0x2116, 0x2117, 0x2085, 0x212d, 0x204e, 0x204a, 0x204b, 0x204c, 0x206a, 0x2050,
    0x2051, 0x2052, 0x2031, 0x2102, 0x2053, 0x208e, 0x208f, 0x2090, 0x2101, 0x2063, 0x2054, 0x2064, 0x2075, 0x2076, 0x2091, 0x2060, 0x2061,
    0x2124, 0x210b, 0x210c, 0x210d, 0x210e, 0x210f, 0x2110];
  ok(WL.length === 40 && cf.ML2_BOOT_PIDS.length === 40 && WL.every((p) => cf.ML2_BOOT_PIDS.includes(p)), "the 40 Artery update-mode IDs of MadLions' driver, no more, no less");
  ok(cf.ML2_MODELS.length === 40 && new Set(cf.ML2_MODELS.map((m) => m[0])).size === 40, "40 keyboards on the Artery route, none twice");
  ok(cf.ML2_BOOT[0x1202]?.[0] === 0x2195 && cf.ML2_BOOT[0x10a7]?.[0] === 0x204e && cf.ML2_BOOT[0x1144]?.[0] === 0x212d, "MAD60 HE RGB (ISO) 2195, MAD68 R 204E, MAD Light 68 HE 212D");
  ok(!cf.ML2_BOOT[0x10ba] && !cf.ML2_BOOT[0x10b9] && !cf.ML2_BOOT[0x107d] && !cf.ML2_BOOT[0x105c], "Light 10BA / 10B9, MAD Smart and the V1 boards stay off it");
  ok(!cf.ML2_BOOT[0x1064] && !cf.ML2_BOOT[0x106e] && !cf.ML2_BOOT[0x1109], "the RISC-V NANO68 1064, MAD68 R 106E, MAD 68 Pro R 1109 stay off it");
  // stock file names on MadLions' server: exact name first, then the other case
  ok(JSON.stringify(cf.stockMarks(0x1125)) === JSON.stringify(["mad68", "Mad68"]), "MAD68 HE V2 Ultra: mad68, then Mad68");
  ok(JSON.stringify(cf.stockMarks(0x11c2)) === JSON.stringify(["Mad60", "mad60"]), "MAD60 HE RGB V2: Mad60, then mad60");
  ok(JSON.stringify(cf.stockMarks(0x10a7)) === JSON.stringify(["mad68r", "Mad68r"]), "MAD68 R 10A7: mad68r (its own name)");
  ok(cf.stockMarks(0x10d6)[0] === "mad68pro" && cf.stockMarks(0x10f6)[0] === "mad60-light" && cf.stockMarks(0x10a3)[0] === "nano68", "MAD68 Pro, MAD Light 60 HE, NANO68: the driver's names");
  ok(cf.stockMarks(0x1061).includes("Fire68Ultra") && cf.stockMarks(0x1061).includes("fire68ultra"), "FIRE68 Ultra: Fire68Ultra and lower case");
  ok(cf.stockMarks(0x1057)[0] === "Mad68" && cf.stockMarks(0x1234).length === 0, "V1 MAD68 HE: Mad68; a keyboard not listed: none");
  ok(cf.ML2_MODELS.every(([pid]) => cf.stockMarks(pid).length >= 2), "every Artery-route keyboard has names to try");
  // the desktop download takes the page's names, checked
  const main = readFileSync(`${root}desktop/main.js`, "utf8"), pre = readFileSync(`${root}desktop/preload.js`, "utf8");
  ok(/download-stock", async \(e, vid, boot, name = "", given = \[\]\)/.test(main) && /\[A-Za-z0-9-\]\{1,32\}/.test(main), "download-stock takes the names to try, letters / digits / dashes only");
  ok(/downloadStock: \(vid, boot, name, marks\)/.test(pre), "preload passes the names on");

  // stock files for the new boards: IDs, then the AT32F405 check
  const img = stockImage();
  ok(cf.parseStockV2(container(img, 0x10a7, 0x204e), 0x10a7).boot[1] === 0x204e, "MAD68 R 10A7 stock file (AT32F405, high-speed USB) accepted");
  ok(cf.parseStockV2(container(img, 0x1202, 0x2195), 0x1202).boot[1] === 0x2195, "MAD60 HE RGB (ISO) stock file accepted on the Artery route");
  ok(throws(() => cf.parseStockV2(container(img, 0x10a7, 0x204e), 0x1202)), "MAD68 R file refused for the MAD60 HE RGB (ISO)");
  const msg = (f) => { try { f(); return ""; } catch (e) { return e.message; } };
  // V1 Geehy APM32F405: stack at the top of 128 KB, program at 0x08020000
  const apm = stockImage({ base: 0x08020000, sp: 0x20020000, consts: [...AT32F405.slice(0, 9), 0x1fff7a10], len: 0x18000 });
  ok(msg(() => cf.parseStockV2(container(apm, 0x1202, 0x2195), 0x1202)) === cf.NOT_AT32, "a V1 (APM32) program in a 1202 file: refused, plain message");
  const hiSp = stockImage({ sp: 0x20020000 });
  ok(msg(() => cf.parseStockV2(container(hiSp, 0x10a7, 0x204e), 0x10a7)) === cf.NOT_AT32, "stack above the AT32F405's 96 KB of RAM: refused");
  const outReset = stockImage(); new DataView(outReset.buffer).setUint32(4, 0x08030001, true);
  ok(msg(() => cf.parseStockV2(container(outReset, 0x10a7, 0x204e), 0x10a7)).length > 0, "reset vector outside the image: refused");
  const evenReset = stockImage(); new DataView(evenReset.buffer).setUint32(4, 0x08010210, true);
  ok(msg(() => cf.parseStockV2(container(evenReset, 0x10a7, 0x204e), 0x10a7)) === cf.NOT_AT32, "reset vector that is not Thumb code: refused");
  const stId = stockImage({ consts: [...AT32F405.slice(0, 9), 0x1fff7a10] });
  ok(msg(() => cf.parseStockV2(container(stId, 0x1123, 0x210e), 0x1123)) === cf.NOT_AT32, "reads the chip ID where ST / Geehy keep it: refused, V2 boards too");
  const f1 = stockImage({ consts: [0x40021000, 0x40022000, 0x40010800, 0x40010c00, 0x40011400, 0x40012400, 0x40005c00, 0x40006000, 0x1ffff7e0] });
  ok(msg(() => cf.parseStockV2(container(f1, 0x10a7, 0x204e), 0x10a7)) === cf.NOT_AT32, "an STM32F1-style program (AT32F403A / F415 class, no high-speed USB): refused");
  const noHs = stockImage({ consts: AT32F405.filter((c) => c !== 0x40040000) });
  ok(msg(() => cf.parseStockV2(container(noHs, 0x10a7, 0x204e), 0x10a7)) === cf.NOT_AT32, "MAD68 R file that never uses high-speed USB: refused");
  ok(!throws(() => cf.parseStockV2(container(noHs, 0x1123, 0x210e), 0x1123)), "the same for a MAD68 HE V2 (proven board): accepted as before");
  const noise = new Uint8Array(0x8000); for (let i = 0, x = 1; i < noise.length; i++) { x = (x * 1103515245 + 12345) >>> 0; noise[i] = x >>> 24; }
  new DataView(noise.buffer).setUint32(0, 0x20018000, true); new DataView(noise.buffer).setUint32(4, 0x08010201, true);
  ok(msg(() => cf.parseStockV2(container(noise, 0x1123, 0x210e), 0x1123)) === cf.NOT_AT32, "a file that does not look like an ARM program: refused");
}

// --- RongYuan slices
{
  const fake = new Uint8Array(0x8000).fill(0xff);
  fake.set(new TextEncoder().encode("AT32F405 8KMKB  "));
  new DataView(fake.buffer).setUint32(0x200, 0x20018000, true); new DataView(fake.buffer).setUint32(0x204, 0x08005301, true);
  fake.fill(0x22, 0x208, 0x4000);
  ok(cf.rySlice(fake).length === 0x4000, "slice: erased tail dropped");
  const whole = new Uint8Array(0x40000).fill(0x33); whole.set(fake.subarray(0, 0x4000), 0x5000); whole.fill(0xff, 0x9000, 0x28000);
  ok(cf.rySlice(whole).length === 0x4000, "whole-chip image: only the program part, settings left out");
  const big = new Uint8Array(0x24000).fill(0x44); big.set(fake.subarray(0, 0x208));
  ok(throws(() => cf.rySlice(big)), "image past 0x08028000 refused");
  const dongle = fake.slice(); dongle.set(new TextEncoder().encode("AT32F405 8K-DGKB"));
  ok(throws(() => cf.rySlice(dongle)), "dongle image refused");
  const badVec = fake.slice(); new DataView(badVec.buffer).setUint32(0x204, 0x08030001, true);
  ok(throws(() => cf.rySlice(badVec)), "program start outside the updater's area refused");
  const hiRy = fake.slice(); new DataView(hiRy.buffer).setUint32(0x200, 0x20020000, true);
  ok(throws(() => cf.rySlice(hiRy)), "stack above the AT32F405's 96 KB of RAM: refused");
  // a real stock image, when this machine has one (never in the repo)
  const real = "/tmp/research/monsgeek-akko-linux/firmwares/2679-v402/firmware_2679_v402.bin";
  if (existsSync(real)) {
    const s = cf.rySlice(new Uint8Array(readFileSync(real)));
    ok(s.length > 0x10000 && s.length <= 0x23000, `real MonsGeek 2679 stock image slices to ${s.length} B`);
    const dump = "/tmp/research/monsgeek-akko-linux/firmwares/2679-v402/flash_256k.bin";
    if (existsSync(dump)) ok(cf.rySlice(new Uint8Array(readFileSync(dump))).length <= 0x23000, "real whole-chip dump slices to the program part");
  }

  // RongYuan's server packages: ZIP (deflate / stored, with a data descriptor) or raw DEFLATE
  const zip = (name, data, method, descriptor) => {
    const py = `import zipfile,io,sys
b=io.BytesIO();z=zipfile.ZipFile(b,'w',${method === 8 ? "zipfile.ZIP_DEFLATED" : "zipfile.ZIP_STORED"})
z.writestr('firmwareRFFile.bin',b'x'*100);z.writestr(${JSON.stringify(name)},open(sys.argv[1],'rb').read());z.close();sys.stdout.buffer.write(b.getvalue())`;
    return new Uint8Array(execFileSync("python3", ["-c", py, ryPath]));
  };
  for (const m of [8, 0]) {
    const out = await cf.ryUnpack(zip("firmwareFile.bin", RY, m));
    ok(out.length === RY.length && out.every((x, i) => x === RY[i]), `ZIP (${m ? "deflate" : "stored"}) unpacked`);
  }
  ok(await throwsA(() => cf.ryUnpack(zip("other.bin", RY, 8))), "ZIP without firmwareFile.bin refused");
  const raw = await cf.ryUnpack(new Uint8Array(deflateRawSync(RY)));
  ok(raw.length === RY.length && raw.every((x, i) => x === RY[i]), "raw DEFLATE unpacked");
}

// --- pretend RongYuan updater: keeps 0x08005000.., checks the sum, ACKs
function pretendRy({ corrupt = -1 } = {}) {
  const flash = new Uint8Array(0x23000).fill(0xff); let st = null, sum = 0, got = 0, ack = null;
  const send = async (f) => {
    if (f[0] === 0xba && f[1] === 0xc0) { st = { count: f[2] | (f[3] << 8) }; sum = 0; got = 0; return; }
    if (f[0] === 0xba && f[1] === 0xc2) {
      const want = f[4] | (f[5] << 8) | (f[6] << 16);
      ack = Uint8Array.from([0xab, 0xc2, 0, 0, want === (sum & 0xffffff) && got === st.count ? 0x55 : 0xaa]);
      return;
    }
    const c = f.slice(); if (got === corrupt) c[5] ^= 1;
    for (const x of c) sum += x;
    flash.set(c.subarray(0, Math.min(64, flash.length - got * 64)), got * 64); got++;
  };
  return { send, recv: async () => ack, flash };
}
{
  const u = pretendRy();
  const s = cf.rySlice(RY);
  ok(await cf.ryWrite(u.send, u.recv, s, () => {}, async () => {}) === true, "RongYuan updater ACKs the Soul RY file");
  ok(u.flash.subarray(0, s.length).every((x, i) => x === s[i]), "it holds exactly the slice from 0x08005000");
  const bad = pretendRy({ corrupt: 10 });
  ok(await throwsA(() => cf.ryWrite(bad.send, bad.recv, s, () => {}, async () => {})), "a damaged chunk: the sum does not add up, refused");
  ok(await throwsA(() => cf.ryWrite(u.send, u.recv, new Uint8Array(0x23004), () => {}, async () => {})), "too big refused before sending");
}

// --- the maker's update package (app/rypackage.mjs) against its Python twin
// (tools/ry_package.py), on pretend packages made by make_ry_packages.py
{
  const rp = await import("../rypackage.mjs");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const { inflateRawSync, constants: Z } = await import("node:zlib");
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const dir = mkdtempSync("/tmp/rypkg-");
  execFileSync("python3", ["-I", `${root}app/tests/make_ry_packages.py`, dir]);
  const man = JSON.parse(readFileSync(`${dir}/manifest.json`, "utf8"));
  ok(man.length >= 17, `${man.length} pretend packages made`);
  for (const m of man) {
    const bytes = new Uint8Array(readFileSync(`${dir}/${m.file}`));
    const run = spawnSync("python3", ["-I", `${root}tools/ry_package.py`, "--json", "--dev-id", String(m.dev),
      ...(m.published ? ["--published", m.published] : []), `${dir}/${m.file}`], { encoding: "utf8" });
    const py = JSON.parse(run.stdout.trim() || "{}");
    ok(run.status === (py.ok ? 0 : 1), `${m.file}: Python twin exit code ${run.status} fits its answer`);
    let pkg = null, err = null, how = null, merr = null;
    try { pkg = await rp.readRyPackage(bytes, m.file.split("/").pop()); } catch (e) { err = e.message; }
    if (pkg) { try { how = rp.matchRyPackage(pkg, m.dev, { sha256: sha(pkg.image), published: m.published }); } catch (e) { merr = e.message; } }
    const tag = `package ${m.file}`;
    if (!m.ok) {
      ok(!pkg && new RegExp(m.error).test(err || ""), `${tag}: refused ("${err}")`);
      ok(py.ok === false && !py.image_sha256 && (py.error || "").includes(m.py_error), `${tag}: Python twin refuses too ("${py.error}")`);
      ok(/Nothing was saved\.$/.test(err || ""), `${tag}: the message ends "Nothing was saved."`);
      continue;
    }
    ok(!!pkg, `${tag}: read (${err || pkg?.format})`);
    if (!pkg) continue;
    ok(pkg.image.length <= rp.MAX_IMAGE && pkg.slice.length <= 0x23000, `${tag}: within the chip and the updater's area`);
    ok(sha(pkg.image) === py.image_sha256 && sha(pkg.slice) === py.slice_sha256, `${tag}: same image as the Python twin`);
    if (m.slice_sha256) ok(sha(pkg.slice) === m.slice_sha256, `${tag}: the part from 0x08005000 is the made-up stock, byte for byte`);
    if (m.image_sha256) ok(sha(pkg.image) === m.image_sha256, `${tag}: an x1 that never ends decodes like zlib's decompressobj`);
    ok(cf.rySlice(pkg.image).length === pkg.slice.length, `${tag}: the slice is what rySlice writes`);
    if (pkg.format.includes("payload")) ok(pkg.decoders === "two decoders agree", `${tag}: DecompressionStream and the small decoder agree`);
    if (m.version) ok(pkg.version === m.version && py.version === m.version, `${tag}: version ${m.version} from its name`);
    if (m.matched_by) ok(how === m.matched_by && py.matched_by === m.matched_by, `${tag}: matched to model ${m.dev} by ${how}`);
    if (m.match_error) ok(!how && new RegExp(m.match_error).test(merr || "") && (py.error || "").includes(m.py_error) && !py.matched_by, `${tag}: not matched ("${merr}")`);
    if (m.other_dev) {
      let e2 = null; try { rp.matchRyPackage(pkg, m.other_dev); } catch (e) { e2 = e.message; }
      ok(new RegExp(`for model ${m.dev}, not this keyboard \\(model ${m.other_dev}\\)`).test(e2 || ""), `${tag}: refused for model ${m.other_dev}`);
    }
  }
  rmSync(dir, { recursive: true, force: true });

  // the small decoder against zlib: whole streams, and streams cut short
  let same = 0, cutSame = 0, rounds = 60;
  for (let r = 0; r < rounds; r++) {
    let x = 1000 + r * 7919;
    const rnd = () => ((x = (x * 1103515245 + 12345) >>> 0) >>> 16);
    const len = 1 + (rnd() % 60000), alpha = 2 + (rnd() % 254);
    const data = new Uint8Array(len);
    for (let i = 0; i < len; i++) data[i] = rnd() % 3 ? rnd() % alpha : data[Math.max(0, i - 1 - (rnd() % 300))];
    const z = new Uint8Array((await import("node:zlib")).deflateRawSync(data, { level: r % 10, strategy: r % 7 === 3 ? Z.Z_FIXED : Z.Z_DEFAULT_STRATEGY }));
    const out = rp.inflateRawJs(z);
    if (out.length === data.length && out.every((v, i) => v === data[i])) same++;
    const cutAt = 1 + (rnd() % (z.length - 1));
    const piece = z.subarray(0, cutAt);
    const want = new Uint8Array(inflateRawSync(piece, { finishFlush: Z.Z_SYNC_FLUSH }));
    const got = rp.inflateRawJs(piece);
    if (got.length === want.length && got.every((v, i) => v === want[i])) cutSame++;
  }
  ok(same === rounds, `small decoder = zlib on ${same}/${rounds} streams (levels 0-9, fixed and dynamic blocks)`);
  ok(cutSame === rounds, `small decoder = zlib on ${cutSame}/${rounds} streams cut short`);
  {
    const bomb = new Uint8Array((await import("node:zlib")).deflateRawSync(new Uint8Array(8 << 20)));
    ok(throws(() => rp.inflateRawJs(bomb)), "a stream that inflates past 256 KB is stopped");
    ok(rp.scanBlob(new Uint8Array(1 << 20).map((_, i) => (i * 2654435761) >>> 24)).length === 0, "a 1 MB file with no firmware: nothing found");
  }
  // the public MonsGeek M1 V5 TMR 2949 v408 x1 (echtzeit), when this machine has it (never in the repo)
  const realX1 = "/tmp/research/monsgeek-akko-linux/firmwares/2949-v408/resources/x1";
  if (existsSync(realX1)) {
    const p = await rp.readRyPackage(new Uint8Array(readFileSync(realX1)), "x1");
    const ref = new Uint8Array(readFileSync(realX1.replace("resources/x1", "firmware_2949_v408.bin")));
    ok(p.image.length === 155363 && p.whole && p.decoders === "two decoders agree", "real 2949 v408 x1: 155,363 B, bootloader + program, two decoders agree");
    ok(p.image.subarray(0x5000, 0x5000 + 0x206f0).every((v, i) => v === ref[i]), "real 2949 v408 x1: program matches the captured firmware up to 0x206F0");
    const py = JSON.parse(execFileSync("python3", ["-I", `${root}tools/ry_package.py`, "--json", realX1], { stdio: ["ignore", "pipe", "ignore"] }).toString());
    ok(py.slice_sha256 === sha(p.slice), "real 2949 v408 x1: Python twin gives the same slice");
  }
}

console.log(`${n} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
