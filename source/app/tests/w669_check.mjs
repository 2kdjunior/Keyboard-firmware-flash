// Witmod W669 (app/w669.mjs) against the pretend keyboard (app/fake_w669.mjs):
// stock extraction from an updater .exe (and the same answer from
// tools/w669_extract.py), the Soul image checks and the stock info block,
// the packet guard, the stock-file-first rule, and a whole install + way back.
// Run: node app/tests/w669_check.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  checkApp, infoOf, findStock, stockFromFile, checkSoulImage, personalize, buildStream, plan, guardPacket, dataPacket, endPacket,
  planInstall, flashW669, hidIo, w669Kind, bootDecision, applyPackets, stockRecord, sha256hex, KNOWN_STOCK, WIN68_BOOT_KEYS,
  APP_BASE, KEEP_START, KEEP_END, SOUL_INFO, FIRMWARE_W669,
} from "../w669.mjs";
import { fakeW669, makeStockApp, makeUpdaterExe, makeSoulImage, FakeHid } from "../fake_w669.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "w669-check-"));

// 1. Programs and the updater
const stock = makeStockApp();
ok(checkApp(stock).length === 0, "a W669 stock program passes");
const inf = infoOf(stock);
ok(inf.model === "SI2828HEARGB" && inf.version === "V3.14.30" && inf.bootKeys === "S + G + C" && inf.infoAddr === 0x0801fe00, `its info block: ${inf.id}, boot keys ${inf.bootKeys}`);
{ const b = stock.slice(); b[0xc000] ^= 1; ok(/header/.test(checkApp(b).join()), "no header -> refused"); }
{ const b = stock.slice(); b[0x1be00 + 0x50] ^= 1; ok(/magic/.test(checkApp(b).join()), "info magic wrong -> refused"); }
{ const b = stock.slice(); b[3] = 0x30; ok(/stack/.test(checkApp(b).join()), "stack outside RAM -> refused"); }

const exe = makeUpdaterExe(stock);
let found = await findStock(exe);
ok(found.length === 1 && found[0].offset === 0x2cfe08 + 0x4000, `program found in the updater at 0x${found[0]?.offset.toString(16)} (AULA's place: 0x2D3E08)`);
ok(found[0].length >= stock.length && found[0].length <= 0x23000 && eq(found[0].bytes.subarray(0, stock.length), stock) && found[0].bytes.subarray(stock.length).every((x) => x === 0),
  `its end without a known length: 0x${found[0].length.toString(16)} (the program, then the updater's zero padding to the sector end)`);
{
  const f2 = await findStock(makeUpdaterExe(stock, { pad: 0xff, offset: 0x10003 }));
  ok(f2.length === 1 && f2[0].length <= stock.length && f2[0].length >= stock.length - 8 && eq(f2[0].bytes, stock.subarray(0, f2[0].length)), "0xFF padding and an odd file offset: found, erased tail dropped");
}
// A known file: its listed length and hash are used
KNOWN_STOCK["SITEST V9.9"] = { length: 0x20010, sha256: await sha256hex(makeStockApp({ model: "SITEST", version: "V9.9" }).subarray(0, 0x20010)) };
{
  const f3 = await findStock(makeUpdaterExe(makeStockApp({ model: "SITEST", version: "V9.9" })));
  ok(f3[0].known && f3[0].length === 0x20010, "a file in the known table: its checked length");
}
const rec = await stockFromFile(exe);
ok(rec.ok && rec.modelName === "AULA WIN 68 HE (standard)" && rec.install === "beta", `stock record: ${rec.modelName}, ${rec.install}`);
ok((await stockFromFile(new Uint8Array([0x4d, 0x5a, 1, 2, 3]))).ok === false, "an updater with no W669 program -> no record");
{
  const two = makeUpdaterExe([makeStockApp(), makeStockApp({ model: "SI2825HEARGB", seed: 60 })]);
  const r2 = await stockFromFile(two);
  ok(!r2.ok && /2 different programs/.test(r2.errors.join()), "an updater with two different programs -> refused (which one is unclear)");
}
ok((await stockFromFile(stock)).ok, "a bare program .bin is taken too");
ok((await stockFromFile(makeStockApp({ model: "SITEST" }))).ok === false, "an unknown W669 model code is refused, not kept as a generic board");
ok(stockRecord(rec).notReadable && stockRecord(rec).sha256 === rec.sha256, "the record says the file is the only way back");

// 2. The same answers from tools/w669_extract.py
const exePath = path.join(tmp, "UpgradeTool.exe");
fs.writeFileSync(exePath, exe);
const py = JSON.parse(execFileSync("python3", ["-I", path.join(ROOT, "tools/w669_extract.py"), exePath, "--json"], { encoding: "utf8" }));
ok(py.length === 1 && py[0].offset === found[0].offset && py[0].length === found[0].length && py[0].sha256 === found[0].sha256 && py[0].model === found[0].model,
  "tools/w669_extract.py finds the same program (offset, length, sha256, model)");

// 3. Soul images and the stock info block
const soul = makeSoulImage();
ok(checkSoulImage(soul).ok, "a Soul W669 image passes (header, info block, CRC, vendor 0x69)");
{ const b = soul.slice(); b[0x15000] ^= 1; ok(/damaged/.test(checkSoulImage(b).errors.join()), "a damaged Soul image -> refused"); }
ok(/another maker/.test(checkSoulImage(makeSoulImage({ vendor: 2 })).errors.join()), "a Soul build for another updater -> refused");
ok(/0x08010040/.test(checkSoulImage(stock).errors.join()), "the stock program is not taken as a Soul build");
const stock60 = makeStockApp({ model: "SI2825KZHEARGB", version: "V3.17.07", boot: [0, 4, 0, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], seed: 61 });
const mine = personalize(soul, stock60);
ok(checkSoulImage(mine).ok, "personalized image passes (CRC worked out again)");
const so = SOUL_INFO - APP_BASE, sio = 0x0801fe00 - APP_BASE;
ok(eq(mine.subarray(so + 0x50, so + 0x80), stock60.subarray(sio + 0x50, sio + 0x80)) && infoOf(mine).model === "SI2825KZHEARGB" && infoOf(mine).id.startsWith("SOUL,W669"),
  `boot keys, flags and sensor mask from the owner's stock file (${infoOf(mine).id})`);
// the same bytes as the Python tool, on the real build when it is there
const built = path.join(ROOT, "build/w669-at32/w669-at32.bin");
for (const [name, s] of [["pretend build", soul], ["build/w669-at32", fs.existsSync(built) ? new Uint8Array(fs.readFileSync(built)) : null]]) {
  if (!s) { console.log(`skip ${name}: not built`); continue; }
  ok(checkSoulImage(s).ok, `${name}: passes the Soul image checks`);
  const sp = path.join(tmp, "soul.bin"), sb = path.join(tmp, "stock.exe"), out = path.join(tmp, "mine.bin");
  fs.writeFileSync(sp, s); fs.writeFileSync(sb, makeUpdaterExe(stock60));
  execFileSync("python3", ["-I", path.join(ROOT, "tools/w669_extract.py"), sb, "--soul", sp, "-o", out]);
  ok(eq(new Uint8Array(fs.readFileSync(out)), personalize(s, stock60)), `${name}: JS and Python give the same personalized image`);
}

// 4. Packets
const st = buildStream(mine);
ok(st.length >= 0x4000 + mine.length && st.subarray(0, 0x4000).every((x) => x === 0xff), "stream: 0xFF for the bootloader's 16 KB, then the program");
const pk = plan(st);
ok(pk.length === Math.ceil(st.length / 56) + 1 && pk[pk.length - 1][3] === 0xff && pk[pk.length - 1][4] === 0xff, `plan: ${pk.length - 1} data packets + end`);
{
  const fl = new Uint8Array(0x40000).fill(0x5a);
  ok(applyPackets(fl, pk) === "end" && eq(fl.subarray(0x4000, 0x4000 + mine.length), mine) && fl.subarray(0, 0x4000).every((x) => x === 0x5a) && bootDecision(fl) === "app",
    "the bootloader model writes the image exactly, leaves its 16 KB, and would start it");
}
const bad = (seq, at, v) => { const p = dataPacket(st, seq); p[6 + at] = v ^ 0xff; return p; };
ok(refuses(() => guardPacket(bad(3, 0, 0x12), 3), /bootloader/), "a byte for the bootloader refused");
{
  const big = buildStream(stock);
  const s = Math.floor((KEEP_START - 0x08000000) / 56) + 2;
  const p = dataPacket(big, s); p[10] = 0x12;
  ok(refuses(() => guardPacket(p, s), /identity record/), "a byte for Witmod's identity record refused");
  ok(big.subarray(KEEP_START - 0x08000000, KEEP_END - 0x08000000).every((x) => x === 0xff), "the stock stream carries 0xFF over Witmod's sector");
}
{ const p = dataPacket(st, 0); p[1] = 0x0d; ok(refuses(() => guardPacket(p, 0), /command/), "the info command (0D) is never sent"); }
ok(refuses(() => guardPacket(dataPacket(st, 5), 4), /due/), "a packet out of order refused");
{ const p = dataPacket(st, 7); p[5] = 60; ok(refuses(() => guardPacket(p, 7), /4 to 56/), "a 58-byte write refused"); }
{ const p = endPacket(); p[7] = 1; ok(refuses(() => guardPacket(p, 0), /end packet/), "an end packet with data refused"); }
{
  const sent = [];
  const io = hidIo({ sendReport(_id, _d) { sent.push(1); return Promise.resolve(); }, addEventListener() {}, removeEventListener() {} });
  const badPkt = dataPacket(st, 0); badPkt[1] = 0x0d;
  let refused = false;
  await io.request(badPkt, 20).catch((e) => { refused = /command/.test(e.message); });
  ok(refused && sent.length === 0, "hidIo refuses an unknown W669 packet before it is sent");
}
ok(refuses(() => buildStream(mine, { pages: [{ addr: 0x08021000, bytes: new Uint8Array(16) }] }), /outside Soul's own area/), "a page below 0x08022000 refused");

// 5. Stock file first
const noStock = planInstall({ kind: "soul", soul });
ok(!noStock.ok && /Stock file first/.test(noStock.errors.join()), "Soul without a checked stock file: refused, nothing planned");
const p1 = planInstall({ kind: "soul", soul, stock: rec });
ok(p1.ok && p1.model === "SI2828HEARGB" && checkSoulImage(p1.image).ok, "with the stock file: planned, with that keyboard's info block");

// 6. A whole install and the way back over the pretend keyboard
const hid = [];
const plug = (d) => hid.push(d), unplug = (d) => { const i = hid.indexOf(d); if (i >= 0) hid.splice(i, 1); };
const kb = fakeW669({ plug, unplug, stockApp: stock, onApp: async (k) => (k === "soul" ? new FakeHid(0x1209, 0x0001, "Soul", [{ usagePage: 0xffab, usage: 1 }]) : new FakeHid(0x2e3c, 0xc365, "WIN 68 HE", [{ usagePage: 0xff1b, usage: 0x91 }])) });
kb.plugNormal();
ok(w669Kind(hid[0]) === "normal" && w669Kind(new FakeHid(0x2e3c, 0xdf11, "", [])) === null, "normal mode is told apart (and the chip's ROM DFU is not this)");
hid.splice(0);
const up = kb.plugUpdate();
ok(w669Kind(up) === "update", "update mode 2E3C:2F00 with its report-1 interface");
await up.open();
const steps = [];
await flashW669(hidIo(up), p1, { progress: (f, t) => steps.push(t) });
await sleep(50);
ok(kb.log.includes("app:soul") && hid.some((d) => d.vendorId === 0x1209), "Soul started after the end packet: " + kb.log.join(","));
ok(eq(kb.mem.subarray(0x4000, 0x4000 + p1.image.length), p1.image) && kb.untouched(), "Soul is on the chip; bootloader and identity record untouched");
ok(kb.bad.length === 0 && kb.sent.every((s) => s[0] === 1 && s[1] === 0x0c), "only the one write packet was ever sent");
// back to stock from update mode (the boot keys, or Soul's LEAVE)
hid.splice(0);
const up2 = kb.plugUpdate();
await up2.open();
await flashW669(hidIo(up2), planInstall({ kind: "stock", stock: rec }));
await sleep(50);
const back = kb.mem.subarray(0x4000, 0x4000 + rec.bytes.length);
const skip = (b) => [...b.subarray(0, KEEP_START - APP_BASE), ...b.subarray(KEEP_END - APP_BASE)];
ok(kb.log[kb.log.length - 1] === "app:stock" && eq(skip(back), skip(rec.bytes)) && kb.untouched(), "the stock program went back the same way and the stock keyboard started");
// a refusal half way: an error, nothing claimed, the keyboard stays in update mode
{
  const hid2 = [];
  const kb2 = fakeW669({ plug: (d) => hid2.push(d), unplug: (d) => hid2.splice(hid2.indexOf(d), 1), stockApp: stock, refuseAt: 5 });
  const u = kb2.plugUpdate(); await u.open();
  let msg = "";
  try { await flashW669(hidIo(u), p1); } catch (e) { msg = e.message; }
  ok(/refused packet 5/.test(msg) && /stays in update mode/.test(msg) && bootDecision(kb2.mem) === "update", "a refused packet: stopped, plain message, the board stays in update mode");
}
// a saved wiring block goes back with Soul
{
  const hid3 = [];
  const kb3 = fakeW669({ plug: (d) => hid3.push(d), unplug: (d) => hid3.splice(hid3.indexOf(d), 1), stockApp: stock });
  const page = new Uint8Array(2048).fill(0x11);
  const p3 = planInstall({ kind: "soul", soul, stock: rec, pages: [{ addr: 0x08036000, bytes: page }] });
  const u = kb3.plugUpdate(); await u.open();
  await flashW669(hidIo(u), p3);
  ok(eq(kb3.mem.subarray(0x36000, 0x36800), page) && kb3.untouched() && kb3.bad.length === 0, "a saved wiring block (0x08036000) goes back in the same write");
}
// an update in place: all of Soul's own pages (0x08036000 to the end of the chip)
{
  const hid4 = [];
  const kb4 = fakeW669({ plug: (d) => hid4.push(d), unplug: (d) => hid4.splice(hid4.indexOf(d), 1), stockApp: stock });
  const own = Uint8Array.from({ length: 0xa000 }, (_, i) => (i * 13 + 5) & 255), pages = [];
  for (let o = 0; o < own.length; o += 2048) if (o !== 0x5000) pages.push({ addr: 0x08036000 + o, bytes: own.subarray(o, o + 2048) });   // (one is empty: left out)
  own.fill(0xff, 0x5000, 0x5800);
  const u = kb4.plugUpdate(); await u.open();
  await flashW669(hidIo(u), planInstall({ kind: "soul", soul, stock: rec, pages }));
  ok(eq(kb4.mem.subarray(0x36000, 0x40000), own) && eq(kb4.mem.subarray(0x4000, 0x4000 + p1.image.length), p1.image) && kb4.untouched() && kb4.bad.length === 0, "keys, settings and lights go back with another Soul, up to the last byte of the chip");
  ok(refuses(() => buildStream(p1.image, { pages: [{ addr: 0x0803f800, bytes: new Uint8Array(2052) }] }), /outside Soul's own area/), "a page past the end of the chip refused");
}
// The files this program carries: both leave those pages free
for (const f of [FIRMWARE_W669.file, FIRMWARE_W669.setup]) {
  const at = path.join(ROOT, "app", f);
  if (!fs.existsSync(at)) { console.log(`note ${f}: not bundled yet`); continue; }
  const b = new Uint8Array(fs.readFileSync(at));
  ok(checkSoulImage(b).ok && APP_BASE + b.length <= 0x08036000, `${f}: a Soul W669 image that ends before the key setup page`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
