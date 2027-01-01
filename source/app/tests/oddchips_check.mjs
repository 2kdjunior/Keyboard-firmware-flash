// Odd chips (app/oddchips.mjs, the chipid additions, app/routes_oddchips.mjs):
// made-up files in each layout, the RongYuan boot plan, SteelSeries GG files.
// Optional real files (not in the repo): pass paths to a RongYuan CH584M image
// (e.g. tapir/epomaker-th80-v2-patches firmware/3720_v107.bin) and/or a YiChip
// image built from RT-Thread's yc3121-pos startup.
// Run: node app/tests/oddchips_check.mjs [ch584.bin] [yichip.bin]
import { ODD_PLATFORMS, platformOf, ryBootPlan, ryCh58xImage, ryYiChipImage, parseSteelSeriesGen1, steelSeriesImage, oddFingerprint, platformLines, RY_BOOT_VERIFY } from "../oddchips.mjs";
import { fingerprint, yichipStubTables } from "../chipid.mjs";
import { ROUTES_ODDCHIPS } from "../routes_oddchips.mjs";
import fs from "node:fs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const put32 = (a, o, v) => { a[o] = v & 255; a[o + 1] = (v >>> 8) & 255; a[o + 2] = (v >>> 16) & 255; a[o + 3] = (v >>> 24) & 255; };
const put16 = (a, o, v) => { a[o] = v & 255; a[o + 1] = (v >>> 8) & 255; };
const utf16 = (s) => new Uint8Array([...s].flatMap((c) => [c.charCodeAt(0), 0]));

// --- 1. Platforms ---
ok(platformOf("yc3123_k2505_soc") === "yc3123" && platformOf("ry6602_qn_nj98ep_v2_3m_1k") === "ry6602" && platformOf("yc500_nj81cp_hall") === "yc500"
  && platformOf("ry5088_x") === "ry5088" && platformOf("abc") === null, "platform from RongYuan's internal name");
ok(ODD_PLATFORMS.ry6602.verdict === "later" && ODD_PLATFORMS.yc3121.verdict === "no" && /Cortex-M0/.test(ODD_PLATFORMS.yc3121.core) && /CH584M/.test(ODD_PLATFORMS.ry6602.chip),
  "verdicts: ry6602 later (CH584M), yc3121 no (Cortex-M0)");
ok(platformLines("ry6602").length === 8 && platformLines("nope").length === 0, "plain lines per platform");

// --- 2. RongYuan boot plan (what the vendor tools send; never sent by Soul HE) ---
const img = new Uint8Array(0x5000 + 130).map((_, i) => (i * 7) & 255);
const plan = ryBootPlan(img);
let sum = 0; for (let i = 0x5000; i < img.length; i++) sum += img[i];
ok(plan.ok && plan.len === 130 && plan.cnt === 3 && plan.sum === sum, `boot plan: ${plan.cnt} chunks, ${plan.len} bytes, sum 0x${plan.sum.toString(16)}`);
ok(plan.init.join() === [0xba, 0xc0, 3, 0, 130, 0, 0].join() && plan.verify.slice(0, 4).join() === [0xba, 0xc2, 3, 0].join() && plan.verify[8] === 130,
  "init / verify reports laid out as the public tools build them");
ok(ryBootPlan(img, { skip: 0x10000 }).ok === false, "yc500 skip (64 KB) on a short file -> nothing to send");
ok(RY_BOOT_VERIFY[0xbb] && RY_BOOT_VERIFY[0x55], "verify reply codes named");

// --- 3. RongYuan CH58x image ---
function ch584(full = true, tag = "CH584M 1KKB 1M  ") {
  const a = new Uint8Array(full ? 0x9000 : 0x4000);
  const app = full ? 0x5000 : 0;
  if (full) { put32(a, 0, 0x0440106f); a.fill(0xff, 0x4000, 0x5000); put32(a, 0x4004, 3720); }
  put32(a, app, 0x0000006f); a.set(new TextEncoder().encode(tag), app + 0x300);
  // RISC-V code: LUI/ADDI pairs to CH58x registers, and "ret"s
  let o = app + 0x1000;
  for (const c of [0x40001000, 0x400010a0, 0x40008000, 0x40002000, 0x40001800, 0x40004000, 0x40003000, 0x4000c000, 0xe000e000, 0xe000f000]) {
    const hi = ((c + 0x800) & 0xfffff000) >>> 0, lo = (c - hi) << 20 >> 20;
    put32(a, o, (hi | (10 << 7) | 0x37) >>> 0); put32(a, o + 4, ((lo & 0xfff) << 20) | (10 << 15) | (10 << 7) | 0x13); o += 8;
  }
  for (let i = 0; i < 40; i++, o += 2) put16(a, o, 0x8082);
  a.set(new TextEncoder().encode("CH585_BLE_LIB_V1.4.9"), o + 16);
  return a;
}
const c1 = ryCh58xImage(ch584(true));
ok(c1 && c1.chip === "WCH CH584M" && c1.appAt === 0x5000 && c1.devId === 3720 && c1.limitOk, `full image: ${c1?.layout}, dev id ${c1?.devId}`);
const c2 = ryCh58xImage(ch584(false));
ok(c2 && c2.appAt === 0, "app-only image (tag at 0x300)");
ok(ryCh58xImage(ch584(true, "STM32 something  ")) === null, "no chip tag -> not a CH58x RongYuan image");
const fc = fingerprint(ch584(true));
ok(fc.arch === "riscv" && fc.family === "ch58x", `chipid: ${fc.arch} / ${fc.family} (${fc.confidence})`);

// a CH32V-style RISC-V image must stay CH32V
function ch32v() {
  const a = new Uint8Array(0x3000);
  put32(a, 0, 0x1000006f); for (let i = 4; i < 0x100; i += 4) put32(a, i, 0x13);
  let o = 0x1100;
  for (const c of [0x40023400, 0xe000f000, 0xe000e000, 0x40021000, 0x40022000, 0x40010800, 0x50000000]) {
    const hi = ((c + 0x800) & 0xfffff000) >>> 0, lo = (c - hi) << 20 >> 20;
    put32(a, o, (hi | (10 << 7) | 0x37) >>> 0); put32(a, o + 4, ((lo & 0xfff) << 20) | (10 << 15) | (10 << 7) | 0x13); o += 8;
  }
  return a;
}
ok(fingerprint(ch32v()).family === "ch32v", "a CH32V image is still read as CH32V");

// --- 4. YiChip image (layout of RT-Thread's yc3121-pos flash_start_gcc.s) ---
function yichip({ header = 0x200 } = {}) {
  const a = new Uint8Array(header + 0x2000);
  let o = header;
  put16(a, o, 0x4853); put16(a, o + 2, 0x4700); o += 4;                                  // Reset: ldr r0,=x; bx r0
  for (let i = 0; i < 4; i++) { put16(a, o, 0x4853); put16(a, o + 2, 0x4700); put16(a, o + 4, 0x46c0); o += 6; }
  for (let n = 0; n < 32; n++) { put16(a, o, 0x2000 | (4 * n)); put16(a, o + 2, 0xe03d - 2 * n); o += 4; }
  o += 0x40;
  for (const c of [0xf8700, 0xf6000, 0xf8500, 0xf8560, 0xf8800, 0xf0c00, 0xc8000]) { put32(a, o, c); o += 4; }
  for (let i = 0; i < 60; i++, o += 4) { put16(a, o, 0xb510); put16(a, o + 2, 0x4770); }   // push {r4,lr}; bx lr
  return a;
}
const y = yichip();
ok(yichipStubTables(y).length === 1 && yichipStubTables(y)[0] === 0x21c, "YiChip stub table found at 0x21C");
const fy = fingerprint(y);
ok(fy.arch === "arm" && fy.family === "yichip" && fy.base === 0x01000000 && /M0/.test(fy.archText), `chipid: ${fy.arch} / ${fy.family} @ 0x${(fy.base ?? 0).toString(16)}`);
const yy = ryYiChipImage(y);
ok(yy && yy.programStarts[0] === 0 && yy.flashBase === 0x01000000, "program start = file offset 0 = flash 0x01000000");
{
  const ry = yichip({ header: 0 });
  const yr = ryYiChipImage(ry), fr = fingerprint(ry);
  ok(yichipStubTables(ry)[0] === 0x1c && yr && yr.flashBase === 0x01000200 && yr.programStarts[0] === 0, "RongYuan update file: file offset 0 = flash 0x01000200");
  ok(fr.family === "yichip" && fr.base === 0x01000200, `chipid RongYuan YiChip base 0x${(fr.base ?? 0).toString(16)}`);
}
ok(yichipStubTables(new Uint8Array(0x4000)).length === 0, "an empty file has no YiChip stubs");

// --- 5. SteelSeries GG files ---
function armApp(len, base, sp, name) {
  const a = new Uint8Array(len);
  put32(a, 0, sp); put32(a, 4, base + 0x9665);
  for (let i = 2; i < 46; i++) if (i < 7 || i > 10) put32(a, i * 4, i === 13 ? 0 : base + 0x96a5);
  if (name) a.set(utf16(name), 0x5000);
  return a;
}
const gen3 = armApp(0x17000, 0x08009000, 0x2000a000, "SteelSeries Apex Pro TKL 2023 Recovery");
gen3.set(new TextEncoder().encode("SteelSeries Apex Pro TKL 2023"), 0x6000);
const s3 = steelSeriesImage(gen3, { name: "firmware-apex-pro-tkl-1.19.7.bin" });
ok(s3 && s3.model === "Apex Pro TKL 2023" && s3.pid === 0x1628 && s3.bootPid === 0x1629 && s3.base === 0x08009000 && s3.bootloaderKB === 36 && s3.recovery,
  `Gen 3 raw image: ${s3?.model}, base 0x${(s3?.base ?? 0).toString(16)}, boot keeps ${s3?.bootloaderKB} KB`);
const mini = armApp(0x15000, 0x08009000, 0x2000a000, "SteelSeries Apex Pro Mini 2024");
ok(steelSeriesImage(mini)?.pid === 0x1648, "Apex Pro Mini 2024 told apart from the Mini");
const g1 = new Uint8Array(0x100000);
g1.set([0xa5, 0xa5, 0x01, 0x00]); put32(g1, 4, 0x100000); put32(g1, 8, 0x1000); put32(g1, 12, 0x1d000); put32(g1, 16, 0x1e000); put32(g1, 20, 0x1d000);
g1.set(armApp(0x1d000, 0x0800a000, 0x2000c000, "SteelSeries Apex Pro"), 0x1000);
g1.set(armApp(0x1d000, 0x08008000, 0x2000c000, null), 0x1e000);
const p1 = parseSteelSeriesGen1(g1);
ok(p1 && p1.totalMatches && p1.records.length === 2 && p1.records.every((r) => r.armApp) && p1.records[1].offset === 0x1e000, `Gen 1 container: ${p1?.records.length} programs at 0x1000 / 0x1E000`);
ok(steelSeriesImage(g1)?.model === "Apex Pro (Gen 1)", "Gen 1 model from its USB name");
ok(fingerprint(g1).wrapper.startsWith("SteelSeries"), "chipid still names the container");
ok(steelSeriesImage(new Uint8Array(0x1000)) === null, "a random file is not a SteelSeries file");

// --- 6. One answer per file ---
const o1 = oddFingerprint(gen3, { name: "firmware-apex-pro-tkl-1.19.7.bin" });
ok(o1.kind === "steelseries" && o1.lines.some((l) => /1038:1628/.test(l)) && o1.lines.some((l) => /never published/.test(l)), "SteelSeries file: plain lines");
const o2 = oddFingerprint(ch584(true));
ok(o2.kind === "rongyuan-ch58x" && o2.lines.some((l) => /keep this file safe/.test(l)), "CH58x file: plain lines");
const o3 = oddFingerprint(y);
ok(o3.kind === "rongyuan-yichip", "YiChip file: plain lines");

// --- 7. Catalogue rows ---
const keys = ["brand", "model", "vid", "pid", "chip", "evidence", "route", "caseFree", "owed"];
ok(ROUTES_ODDCHIPS.length >= 25 && ROUTES_ODDCHIPS.every((r) => keys.every((k) => k in r) && Object.keys(r).length === keys.length), `${ROUTES_ODDCHIPS.length} rows, all in the shared shape`);
ok(ROUTES_ODDCHIPS.every((r) => r.caseFree === false), "no row claims case-free today");
ok(ROUTES_ODDCHIPS.every((r) => (r.vid === null || (Number.isInteger(r.vid) && r.vid <= 0xffff)) && (r.pid === null || (Number.isInteger(r.pid) && r.pid <= 0xffff))), "USB IDs are 16-bit numbers or null");

// --- 8. Real files, when given ---
for (const p of process.argv.slice(2)) {
  if (!fs.existsSync(p)) { console.log(`skip ${p} (not found)`); continue; }
  const b = new Uint8Array(fs.readFileSync(p));
  const r = oddFingerprint(b, { name: p });
  console.log(`  ${p}:\n    ${r.lines.join("\n    ")}`);
  ok(r.chip.family === "ch58x" || r.chip.family === "yichip", `real file read as ${r.chip.family} (${r.chip.confidence})`);
  if (r.kind === "rongyuan-ch58x") {
    const plan2 = ryBootPlan(b);
    ok(plan2.ok && plan2.len === b.length - 0x5000, `real CH584M file: the boot would get ${plan2.cnt} chunks, sum 0x${plan2.sum.toString(16)}`);
  }
}

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
