// RongYuan RY6602 (WCH CH584M) route through RongYuan's own boot
// (app/ry6602.mjs), research only, against the pretend keyboard
// (app/fake_ry6602.mjs): the "not offered" gate, the stock-file-first rule,
// image checks, the boot's reports, a whole round trip (stock -> Soul ->
// Soul update keeping its settings -> stock), failure paths, and the pin
// table against the firmware's.
// Run: node app/tests/ry6602_check.mjs [build/soul-ch58x/soul-ch58x.bin]
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  RY6602_OFFERED, RY6602_BOOT, isRy6602Boot, APP_BASE, APP_END, APP_MAX, LABEL_CH584, INFO_AT,
  soulInfo, withLabel, checkStock, programOf, soulPayload, bootReports, guardReport, parseIdentify,
  identifyReport, enterBootReport, ry6602Verdict, flashRy6602, restoreStock, readSoulPages, crc32,
  CH58X_PIN_MAP, ch58xPinName,
} from "../ry6602.mjs";
import { ryBootPlan } from "../oddchips.mjs";
import { FakeRy6602, makeStockProgram, makeSoulProgram, fakeIo } from "../fake_ry6602.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const fast = { wait: async () => {} };

const stockProg = makeStockProgram();
const stockWhole = (() => { const b = new Uint8Array(APP_BASE + stockProg.length).fill(0xff); b.set(stockProg, APP_BASE); return b; })();
const stock = { name: "4094_v107.bin", bytes: stockWhole };
const builtPath = process.argv[2] || join(ROOT, "build", "soul-ch58x", "soul-ch58x.bin");
const built = existsSync(builtPath) ? new Uint8Array(readFileSync(builtPath)) : null;
const soul = built || makeSoulProgram();
console.log(`Soul image: ${built ? builtPath : "stand-in (build soul-ch58x for the real one)"} (${soul.length} bytes)`);

// 1. The gate
{
  ok(RY6602_OFFERED === false, "the RY6602 route is not offered");
  ok(isRy6602Boot({ vendorId: 0x3151, productId: 0x5057 }) && !isRy6602Boot({ vendorId: 0x3151, productId: 0x502a }) && RY6602_BOOT.usagePage === 0xff01, "boot ID 3151:5057 (usage page FF01), not the AT32 updater's 502A");
  const io = { send: async () => { throw new Error("must not be called"); }, recv: async () => null };
  ok((await rejects(flashRy6602(io, { soul, stock }), /research only and not offered/))?.notOffered, "without research: true, refused before anything is sent");
  ok((await rejects(flashRy6602(io, { soul, research: true }), /stock firmware for this keyboard first/))?.needStock, "without the stock file, refused before anything is sent");
  ok((await rejects(flashRy6602(io, { soul, stock: { name: "x", bytes: soul }, research: true }), /Soul build, not the maker's stock/))?.needStock, "a Soul build is not accepted as the stock file");
  ok((await rejects(flashRy6602(io, { soul, stock: { name: "x", bytes: new Uint8Array(4096) }, research: true }), /not a RongYuan CH58x/))?.needStock, "a file with no chip label is not accepted as the stock file");
  ok(await rejects(restoreStock(io, { stock }), /Research only/), "restoring stock is gated too");
  const k86 = ry6602Verdict(4094, { stock });
  ok(!k86.ok && /research only/.test(k86.why) && k86.platform.platform === "ry6602", "K86 HE (4094, RY6602): research only, nothing offered");
  ok(!ry6602Verdict(3477).ok && /ry6609/.test(ry6602Verdict(3477).why), "R86 Ultra (3477, ry6609): refused (CH585, high-speed USB)");
  ok(!ry6602Verdict(3870).ok && /not known whether/.test(ry6602Verdict(3870).why), "X83 Pro (3870, ry66xx): refused (chip not known)");
  ok(!ry6602Verdict(2268).ok && /not a RongYuan board on a WCH/.test(ry6602Verdict(2268).why), "X65 HE (2268, AT32): not this route");
  for (const id of [4039, 4012, 4244]) ok(ry6602Verdict(id).platform?.platform === "ry6602", `dev ${id} is an RY6602 board`);
}

// 2. Images
{
  const si = soulInfo(soul);
  ok(si.ok, `Soul image passes its checks (${si.errors.join("; ") || `${si.size} bytes, own pages 0x${si.own.toString(16)}..0x${si.end.toString(16)}, RAM ${si.ramKb} KB`})`);
  ok(si.label === LABEL_CH584 && si.offer === false, "label CH584M 1KKB 1M, research flag (not offered)");
  const bad = soul.slice(); bad[0x2000] ^= 1;
  ok(/damaged/.test(soulInfo(bad).errors.join(" ")), "a flipped byte is caught by the CRC");
  const lab = withLabel(soul, "CH584M 2KKB 1M  ");
  ok(soulInfo(lab).ok && soulInfo(lab).label === "CH584M 2KKB 1M  ", "withLabel: new label, CRC still right");
  ok(throws(() => withLabel(soul, "AT32F405 8KMKB  "), /not a CH58x chip label/), "withLabel refuses a non-CH58x label");
  const st = checkStock(stockWhole), sp = checkStock(stockProg);
  ok(st.ok && sp.ok && same(st.program, sp.program), "stock file: whole-flash and program-only forms give the same program");
  ok(programOf(stockWhole).whole && !programOf(stockProg).whole, "the two layouts are told apart (label at 0x5300 or 0x300)");
  const big = makeStockProgram({ size: APP_MAX + 64 });
  ok(/only takes/.test(checkStock(big).errors.join(" ")), "a stock program bigger than the boot's area is refused");
  // Soul pages carried into the next image
  const carry = { at: si.own, bytes: new Uint8Array(0x3000).fill(0xff) };
  carry.bytes.set([1, 2, 3, 4], 0); carry.bytes.set([9, 9], 0x2004);
  const pay = soulPayload(soul, carry);
  ok(pay.length === si.own - APP_BASE + 0x2008 && same(pay.subarray(0, soul.length), soul) && pay[si.own - APP_BASE] === 1 && pay[si.own - APP_BASE + 0x2004] === 9,
    `Soul payload: image, 0xFF gap, Soul's pages at their place (${pay.length} bytes)`);
  ok(throws(() => soulPayload(soul, { at: APP_BASE + 0x1000, bytes: new Uint8Array(8) }), /do not fit/), "pages outside Soul's own area are refused");
}

// 3. The boot's reports
{
  const p = bootReports(stockProg);
  const plan = ryBootPlan(stockProg, { skip: 0 });
  ok(same(p.init.subarray(0, 7), plan.init) && p.init.subarray(7).every((x) => x === 0), `init = BA C0 cnt len24 (${p.cnt} chunks, ${p.len} bytes)`);
  ok(same(p.verify.subarray(0, 12), plan.verify) && le32(p.verify, 4) === p.sum && le32(p.verify, 8) === p.len, `verify = BA C2 cnt sum32 len32 (sum 0x${p.sum.toString(16)})`);
  const last = p.chunks.at(-1), tail = stockProg.length % 64;
  ok(p.chunks.length === Math.ceil(stockProg.length / 64) && (tail === 0 || last.subarray(tail).every((x) => x === 0)), "64-byte chunks, the last one zero padded");
  const bf = new Uint8Array(64); bf.set([0xba, 0xff, 1, 2, 3, 4]);
  ok(throws(() => guardReport(bf, "init", p), /BA FF/) && throws(() => guardReport(bf, "verify", p), /BA FF/), "BA FF (writes 0x4004) is never sent");
  const wrong = p.init.slice(); wrong[4] ^= 1;
  ok(throws(() => guardReport(wrong, "init", p), /length does not match/), "an init that does not match the program is refused");
  ok(throws(() => guardReport(new Uint8Array(65), "data", p), /not 64 bytes/), "only 64-byte reports");
  ok(throws(() => bootReports(new Uint8Array(APP_MAX + 4)), /does not fit/), "nothing longer than 0x5B000 bytes");
  const id = parseIdentify(Uint8Array.from([0x8f, 0x7e, 0x0e, 0, 0, 0, 0, 7, 1]));
  ok(id?.devId === 3710 && id.version === "v1.07", "identify reply: dev id u32 LE, version");
  const e = enterBootReport(), i8 = identifyReport();
  ok(same(e.subarray(0, 8), [0x7f, 0x55, 0xaa, 0x55, 0xaa, 0, 0, (~(0x7f + 0x55 + 0xaa + 0x55 + 0xaa)) & 255]) && i8[0] === 0x8f && i8[7] === 0x70, "app-mode reports carry the ~sum byte (7F 55 AA 55 AA, 8F .. 70)");
}

// 4. Round trip on the pretend keyboard: stock -> Soul -> Soul update -> stock
{
  const kb = new FakeRy6602({ stock: stockProg, devId: 4094 });
  const io = fakeIo(kb);
  ok(kb.mode === "stock", "the keyboard starts its stock program");
  await kb.sendFeatureReport(0, identifyReport());
  const who = parseIdentify(new Uint8Array((await kb.receiveFeatureReport(0)).buffer));
  ok(who?.devId === 4094 && ry6602Verdict(who.devId).platform.name === "K86 HE", "identify: dev 4094, Attack Shark K86 HE");
  await kb.sendFeatureReport(0, enterBootReport());
  ok(kb.mode === "boot" && kb.productId === 0x5057 && kb.program(16).every((x) => x === 0xff), "7F 55 AA 55 AA: update mode, the program already erased");
  const r1 = await flashRy6602(io, { soul, stock, research: true, ...fast });
  ok(kb.mode === "soul" && r1.answered, `Soul written (${r1.cnt} chunks), verified 55, the boot starts it`);
  ok(same(kb.program(soul.length), soul), "Soul's image is on the keyboard byte for byte");
  ok(kb.bootIntact && !kb.flag, "RongYuan's boot untouched; its flag cleared by the boot after the good write");
  ok(kb.writes.every(([a, b]) => a >= APP_BASE && b <= APP_END) && kb.bad.length === 0, "nothing written outside 0x5000-0x5FFFF; no unknown report");
  ok(kb.bootCmds.length === 2 && kb.bootCmds.every((c) => c === "ba c0" || c === "ba c2"), `the boot was sent only BA C0, chunks and BA C2 (${kb.bootCmds.join(", ")})`);

  // Soul running: settings in its pages, then an update keeps them
  const si = soulInfo(soul);
  kb.flash.set([0x53, 0x4f, 0x55, 0x4c, 1, 2, 3], si.own);               // a stand-in wiring block
  kb.flash.set([0xaa, 0xbb, 0xcc], si.own + 0x2000 + 100);               // settings
  const pages = await readSoulPages(kb.soulKb(), si.own);
  ok(pages.bytes.length === APP_END - si.own && pages.bytes[0] === 0x53 && pages.bytes[0x2000 + 100] === 0xaa, `Soul's pages read back (${pages.bytes.length} bytes)`);
  await kb.soulKb().cmd(0xd7, 0).catch(() => {});
  ok(kb.mode === "boot", "Soul's leave (0): RongYuan's update mode");
  const r2 = await flashRy6602(io, { soul, stock, carry: pages, research: true, ...fast });
  ok(kb.mode === "soul" && kb.flash[si.own] === 0x53 && kb.flash[si.own + 0x2000 + 100] === 0xaa && r2.carried === pages.bytes.length,
    "Soul updated; its wiring block and settings came back with it");

  // Back to stock: Soul's leave (1), then the maker's program
  await kb.soulKb().cmd(0xd7, 1).catch(() => {});
  ok(kb.mode === "boot", "Soul's leave (1): update mode");
  const r3 = await restoreStock(io, { stock, research: true, ...fast });
  ok(kb.mode === "stock" && same(kb.program(r3.len), checkStock(stockWhole).program), "the stock program is back byte for byte, and runs");
  ok(kb.bootIntact && kb.bad.length === 0, "boot still untouched, nothing unknown sent");
  ok(kb.boots.join(",") === "stock,boot,soul,boot,soul,boot,stock", `restarts: ${kb.boots.join(" -> ")}`);
}

// 5. Failure paths
{
  // Unplugged halfway: comes back in update mode (flag kept), write again
  const kb = new FakeRy6602({ stock: stockProg, unplugAfterChunks: 500 });
  await kb.sendFeatureReport(0, enterBootReport());
  const e = await rejects(flashRy6602(fakeIo(kb), { soul, stock, research: true, ...fast }), /went away/);
  ok(e?.unplugged, "unplugged during the write: a clear message");
  kb.unplugAfterChunks = -1; kb.replug();
  ok(kb.mode === "boot" && kb.flag, "plugged back: still in update mode (the flag stays until a good write)");
  await flashRy6602(fakeIo(kb), { soul, stock, research: true, ...fast });
  ok(kb.mode === "soul", "the second try works");

  // A byte written wrong: AA, stays in update mode, the stock file goes back
  const kb2 = new FakeRy6602({ stock: stockProg, flipAt: APP_BASE + 0x1234 });
  await kb2.sendFeatureReport(0, enterBootReport());
  const e2 = await rejects(flashRy6602(fakeIo(kb2), { soul, stock, research: true, ...fast }), /byte sum did not match/);
  ok(e2?.verify === 0xaa && kb2.mode === "boot", "sum mismatch: refused by the boot (AA), keyboard stays in update mode");
  kb2.flipAt = -1;
  kb2.replug();
  await restoreStock(fakeIo(kb2), { stock, research: true, ...fast });
  ok(kb2.mode === "stock", "the stock file goes back from there");

  // The boot wants another label: the stock program's label is used for Soul
  const other = "CH584M 2KKB 1M  ";
  const kb3 = new FakeRy6602({ stock: makeStockProgram({ label: other }), bootLabel: other });
  await kb3.sendFeatureReport(0, enterBootReport());
  const st3 = { name: "s", bytes: makeStockProgram({ label: other }) };
  const r = await flashRy6602(fakeIo(kb3), { soul, stock: st3, research: true, ...fast });
  ok(r.label === other && kb3.mode === "soul", "Soul goes on with the stock program's chip label (the boot's own)");

  // A CH585 board's stock program: refused before anything is sent
  const kb4 = new FakeRy6602({ stock: makeStockProgram({ label: "CH585M 1KKB 1M  " }), bootLabel: "CH585M 1KKB 1M  " });
  await kb4.sendFeatureReport(0, enterBootReport());
  const before = kb4.log.length;
  const e4 = await rejects(flashRy6602(fakeIo(kb4), { soul, stock: { name: "s", bytes: makeStockProgram({ label: "CH585M 1KKB 1M  " }) }, research: true, ...fast }), /not a CH584/);
  ok(e4?.wrongChip && kb4.log.length === before, "a CH585 board: refused, nothing sent");

  // Read-back error: CC
  const kb5 = new FakeRy6602({ stock: stockProg, readBackError: true });
  await kb5.sendFeatureReport(0, enterBootReport());
  ok((await rejects(flashRy6602(fakeIo(kb5), { soul, stock, research: true, ...fast }), /read-back found an error/))?.verify === 0xcc, "read-back error (CC): reported");

  // The keyboard ignores app-mode reports without the ~sum byte
  const kb6 = new FakeRy6602({ stock: stockProg });
  const raw = new Uint8Array(64); raw.set([0x7f, 0x55, 0xaa, 0x55, 0xaa]);
  await kb6.sendFeatureReport(0, raw);
  ok(kb6.mode === "stock", "fake: 7F 55 AA 55 AA without its check byte is ignored (as the stock app does)");
}

// 6. The pin table agrees with the firmware's
{
  const c = readFileSync(join(ROOT, "fw", "src", "hardware", "ch58x", "soul_ch58x_hw.c"), "utf8");
  const part = c.slice(c.indexOf("CH58X_PIN_MAP begin"), c.indexOf("CH58X_PIN_MAP end"));
  const pairs = [...part.matchAll(/\{SA_PIN\((\d+),\s*(\d+)\),\s*CH58X_P([AB])\((\d+)\)\}/g)].map((m) => [Number(m[1]) * 16 + Number(m[2]), `P${m[3]}${m[4]}`]);
  ok(pairs.length === Object.keys(CH58X_PIN_MAP).length && pairs.every(([f, p]) => CH58X_PIN_MAP[f] === p), `JS pin table = firmware's (${pairs.length} pins)`);
  const names = pairs.map(([, p]) => p);
  ok(!names.includes("PB10") && !names.includes("PB11") && !names.includes("PB22"), "never USB (PB10 / PB11) or the boot pin (PB22)");
  ok(new Set(names).size === names.length, "no CH58x pin used twice");
  const drv = readFileSync(join(ROOT, "fw", "scripts", "drivers.py"), "utf8");
  const ch = drv.slice(drv.indexOf("CH58X = Driver"));
  const ins = JSON.parse(/input_pins=(\[[^\]]*\])/.exec(ch)[1].replace(/'/g, '"'));
  const adc = [0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 32, 33, 34, 35].map((f) => ch58xPinName(f).replace(/^P/, ""));
  ok(ins.length === 14 && ins.every((p, i) => p === adc[i]), "finder ADC channel n = AIN n, as drivers.py lists them");
}

// 6b. Catalogue rows: research only, in devices.mjs, never an install
{
  const { ROUTES_RY6602 } = await import("../routes_ry6602.mjs");
  const { identify } = await import("../devices.mjs");
  const { ryPlatform } = await import("../ry_platforms.mjs");
  const INSTALL = new Set(["ready", "family", "casefree", "recovery", "romdfu", "beta"]);
  ok(ROUTES_RY6602.every((r) => r.status === "research" && r.caseFree === false), `${ROUTES_RY6602.length} rows, all research, none case-free`);
  for (const r of ROUTES_RY6602.filter((x) => x.pid != null)) {
    const d = identify(r.vid, r.pid);
    ok(d && d.kind === "other" && !INSTALL.has(d.status) && /CH584M/.test(d.chip), `${r.model} ${r.vid.toString(16)}:${r.pid.toString(16)}: listed (${d?.status}), not an install`);
  }
  const boot = identify(0x3151, 0x5057);
  ok(boot?.updater && boot.status === "research" && /sends nothing/.test(boot.note), "3151:5057 (RongYuan boot) listed as update mode, research, nothing sent");
  const known = ROUTES_RY6602.flatMap((r) => r.devIds).filter((id) => ryPlatform(id));
  ok(known.every((id) => /^ry66/.test(ryPlatform(id).platform)), `dev ids in ry_platforms.mjs agree (${known.length} ids on WCH platforms)`);
}

// 7. The real build (when there is one)
if (built) {
  const si = soulInfo(built);
  ok(si.ok && crc32(built.slice().fill(0, INFO_AT + 20, INFO_AT + 24)) === si.crc, "build/soul-ch58x/soul-ch58x.bin: info block and CRC as build.py wrote them");
  const json = join(dirname(builtPath), "soul-ch58x.json");
  if (existsSync(json)) {
    const j = JSON.parse(readFileSync(json, "utf8"));
    ok(j.route === "rongyuan-boot" && j.offer === false && j.flash_address === "0x5000" && j.size === built.length, "soul-ch58x.json: route rongyuan-boot, not offered, at 0x5000");
  }
}

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
