// MCHOSE Ace 60 writer (app/mchose.mjs) against the pretend update mode in
// app/fake_mchose.mjs, made-up stock files (no vendor bytes) and, when it
// has been built, the real build/soul-n32g/soul-n32g.bin.
// Run: node app/tests/mchose_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  OP, ALLOWED, ERASE_BYTES, KNOWN_STOCK, APP_BASE, APP_MAX, OFFERED, erasePacket, writePacket, verifyPacket, endPacket,
  exitPacket, guardPacket, replyOk, checkStock, checkSoul, planWrite, writeImage, flashAce60, isAce60Boot, isAce60,
  n32gPinName, sha256hex, hidIo,
} from "../mchose.mjs";
import { FakeAce60Boot } from "../fake_mchose.mjs";
import { MCHOSE_ROWS } from "../routes_mchose.mjs";
import { identify } from "../devices.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return false; } catch (e) { return re.test(e.message); } };
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// A made-up MCHOSE-style update file: vector table for 0x08004000, filler
function makeStock(size = 0xc000, sp = 0x20008000) {
  let x = 11;
  const b = new Uint8Array(size);
  for (let i = 8; i < size; i++) b[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  put32(b, 0, sp); put32(b, 4, APP_BASE + 0x1e1);
  return b;
}
function makeSoul(size = 0x13a00) {
  const b = new Uint8Array(size);
  for (let i = 8; i < size; i++) b[i] = (i * 2654435761) >>> 24;
  put32(b, 0, 0x20007ff0); put32(b, 4, APP_BASE + 0xe4f9);
  b.set(new TextEncoder().encode("Soul N32G HE\0"), Math.min(0x2000, size - 16));
  return b;
}

// 1. Packets and the guard
const e = erasePacket();
ok(e.length === 64 && ERASE_BYTES.every((v, i) => e[i] === v) && e.subarray(7).every((v) => v === 0), "erase: 81 07 E4 41 02 21 00, zeros after (as ace60-re)");
const img = makeSoul(100);
const w = writePacket(64, img.subarray(64));
ok(w[0] === 0x80 && w[1] === 32 && w[2] === 64 && w[3] === 0 && w[6] === img[64] && w[37] === img[95] && w.subarray(38).every((v) => v === 0),
  "write: 80 20, LE offset, 32 bytes, zeros after");
const last = writePacket(96, img.subarray(96));
ok(last[6] === img[96] && last[9] === img[99] && last.subarray(10, 38).every((v) => v === 0xff), "the last chunk is padded with 0xFF");
ok(verifyPacket(0, img)[0] === 0x82, "verify: 82 20 ...");
ok(same(endPacket().subarray(0, 5), [0x83, 1, 0, 0, 0]) && same(exitPacket().subarray(0, 5), [0x84, 1, 0, 0, 0]), "end 83 01 00 00 00, exit 84 01 00 00 00");
ok(ALLOWED.size === 5 && [...ALLOWED].every((o) => o >= 0x80 && o <= 0x84), "five commands, 0x80..0x84 only");
for (const op of [0x00, 0x55, 0x7f, 0x85, 0xa0, 0xe0, 0xff]) {
  const p = new Uint8Array(64); p[0] = op; p[1] = 1;
  ok(throws(() => guardPacket(p), /never sent/), `guard refuses command 0x${op.toString(16)}`);
}
{ const p = erasePacket().slice(); p[4] = 0x01; ok(throws(() => guardPacket(p), /erase command is only/), "guard refuses an erase with other IDs"); }
{ const p = erasePacket().slice(); p[20] = 1; ok(throws(() => guardPacket(p), /erase command is only/), "guard refuses an erase with extra bytes"); }
{ const p = writePacket(0, img).slice(); p[2] = 4; ok(throws(() => guardPacket(p), /32-byte step/), "guard refuses a write off the 32-byte grid"); }
{ const p = writePacket(0, img).slice(); p[1] = 64; ok(throws(() => guardPacket(p), /32-byte step/), "guard refuses a 64-byte write"); }
{ const p = writePacket(0, img).slice(); put32(p, 2, APP_MAX); ok(throws(() => guardPacket(p), /32-byte step/), "guard refuses a write past the flash end"); }
ok(throws(() => writePacket(APP_MAX, img), /inside the program area/), "writePacket refuses past the flash end");
ok(throws(() => guardPacket(new Uint8Array(63)), /64-byte/), "guard refuses a short report");
{ const p = endPacket().slice(); p[3] = 1; ok(throws(() => guardPacket(p), /end \/ exit/), "guard refuses an end with extra bytes"); }
ok(replyOk(new Uint8Array(64)) && !replyOk(Uint8Array.of(0, 1)) && !replyOk(Uint8Array.of(1, 0)) && !replyOk(null), "success = reply bytes 0 and 1 both 0");

// 2. Stock and Soul file checks
const stock = makeStock();
const st = await checkStock(stock);
ok(st.ok && !st.known && st.notes.length === 1, "a made-up MCHOSE-style update file passes by its shape (unknown version noted)");
ok(Object.keys(KNOWN_STOCK).every((h) => /^[0-9a-f]{64}$/.test(h)) && /1\.20/.test(Object.values(KNOWN_STOCK)[0]), "known stock: Ace 60 1.20 by SHA-256");
ok((await sha256hex(new Uint8Array(0))) === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "SHA-256 of nothing");
ok(!(await checkStock(makeStock(0xc000, 0x20010000))).ok, "stock with a stack outside 32 KB RAM refused");
{ const b = makeStock(); put32(b, 4, 0x08000101); ok(!(await checkStock(b)).ok, "stock whose reset points into the bootloader refused"); }
ok(!(await checkStock(makeStock(0x1000))).ok && !(await checkStock(makeStock(APP_MAX + 32))).ok, "stock too small / too big refused");
ok(/Soul file/.test((await checkStock(makeSoul())).errors.join()), "a Soul file is not a stock file");
const soul = makeSoul();
ok(checkSoul(soul).ok, "a made-up Soul N32G file passes");
ok(!checkSoul(makeStock()).ok, "a stock file is not a Soul file");
{ const b = makeSoul(); put32(b, 0, 0x20007ff4); ok(/aligned/.test(checkSoul(b).errors.join()), "Soul stack must be 8-byte aligned"); }
ok(!checkSoul(soul, { chip: "n32h48x", board: "mchose-ace60", flash_address: "0x08004000", size: soul.length }).ok, "a .json for another chip refused");
ok(!checkSoul(soul, { chip: "n32g43x", board: "mchose-ace60", flash_address: "0x08004000", size: soul.length + 4 }).ok, "a .json of another size refused");
ok(!checkSoul(makeSoul(0x18820), { chip: "n32g43x", board: "mchose-ace60", flash_address: "0x08004000", size: 0x18820, max_size: 0x18800 }).ok,
  "a Soul file past its own pages (max_size) refused");

// The real build, when there is one
const binPath = join(ROOT, "build/soul-n32g/soul-n32g.bin");
if (existsSync(binPath)) {
  const real = new Uint8Array(readFileSync(binPath));
  const meta = JSON.parse(readFileSync(join(ROOT, "build/soul-n32g/soul-n32g.json"), "utf8"));
  const r = checkSoul(real, meta);
  ok(r.ok, `the real build/soul-n32g/soul-n32g.bin passes checkSoul with its .json (${r.errors.join(" ")})`);
  ok(meta.offer === false && meta.boot_pid === "0x2102", "the real build is marked not offered, update mode 41E4:2102");
  ok((await sha256hex(real)) === meta.sha256, "its .json SHA-256 matches");
} else console.log("(build/soul-n32g not built: real-file checks skipped)");

// 3. Stock file first: nothing reaches the keyboard without one
{
  const f = new FakeAce60Boot({ image: stock });
  const r = await flashAce60(f.io(), { soul, research: true });
  ok(!r.ok && /stock file/.test(r.errors[0]) && f.ops.length === 0, "no stock file: refused, not one report sent");
  const r2 = await flashAce60(f.io(), { stock: makeSoul(), soul, research: true });
  ok(!r2.ok && f.ops.length === 0, "a Soul file given as the stock file: refused, nothing sent");
  const r3 = await flashAce60(f.io(), { stock, soul });
  ok(!r3.ok && /research only/.test(r3.errors[0]) && f.ops.length === 0, "without research: true nothing is sent (not offered)");
  ok(OFFERED === false, "the route is not offered");
  const plan = await planWrite({ stock, soul, which: "bogus" });
  ok(!plan.ok, "an unknown image name is refused");
}

// 4. Soul on, then the stock file back, through the pretend update mode
{
  const f = new FakeAce60Boot({ image: stock });
  let prog = 0;
  const r = await flashAce60(f.io(), { stock, soul, research: true, progress: (p) => { prog = p; } });
  const chunks = Math.ceil(soul.length / 32);
  ok(r.ok && r.chunks === chunks && prog === 1, `Soul written: ${chunks} chunks, progress to 100%`);
  ok(same(f.app.subarray(0, soul.length), soul) && f.app.subarray(soul.length).every((v) => v === 0xff), "the update mode's flash holds the Soul file, blank after it");
  ok(f.ops[0] === OP.ERASE && f.ops.filter((o) => o === OP.WRITE).length === chunks && f.ops.filter((o) => o === OP.VERIFY).length === chunks &&
     f.ops.slice(-2).join() === [OP.END, OP.EXIT].join(), "order: erase, every write, every verify, end, exit");
  ok(f.bad.length === 0 && f.boot.every((v) => v === 0x5a), "no report the update mode would refuse; bootloader untouched");
  ok(f.running === "program", "exit restarts the keyboard");
  const f2 = new FakeAce60Boot({ image: soul });
  const back = await flashAce60(f2.io(), { stock, which: "stock", research: true });
  ok(back.ok && same(f2.app.subarray(0, stock.length), stock), "the stock file goes back the same way");
  const f3 = new FakeAce60Boot({ image: soul, eraseAll: false });
  await flashAce60(f3.io(), { stock, which: "stock", research: true });
  ok(same(f3.app.subarray(0, stock.length), stock) && f3.app.subarray(stock.length, Math.ceil(soul.length / 2048) * 2048).every((v) => v === 0xff),
    "with a page-by-page erase too, nothing of Soul is left behind");
}

// 5. Failures stop the write and keep the keyboard in update mode
{
  const f = new FakeAce60Boot({ image: stock, dropAt: 40 });
  const r = flashAce60(f.io(), { stock, soul, research: true });
  ok(await rejects(r, /stays in update mode/), "no answer half way: stops, says to write the stock file");
  ok(!f.ops.includes(OP.EXIT) && !f.ops.includes(OP.END) && f.ops.length === 40 && f.running === "update mode", "nothing sent after the failure, no exit");
  const back = await flashAce60(f.io(), { stock, which: "stock", research: true });
  ok(back.ok && same(f.app.subarray(0, stock.length), stock), "then the stock file goes back");
}
{
  const f = new FakeAce60Boot({ image: stock, corruptAt: 10 });
  ok(await rejects(flashAce60(f.io(), { stock, soul, research: true }), /read-back check failed at 0x00100/), "a chunk that lands wrong fails the verify pass at its offset");
  ok(!f.ops.includes(OP.EXIT) && f.running === "update mode", "no exit after a failed verify");
}
{
  const f = new FakeAce60Boot({ image: stock, refuseErase: true });
  ok(await rejects(flashAce60(f.io(), { stock, soul, research: true }), /did not accept the erase/), "a refused erase: stops before any write");
  ok(f.ops.join() === [OP.ERASE].join(), "only the erase was sent");
}
{
  // writeImage itself also runs every packet through the guard
  const sent = [];
  const io = { request: async (p) => { sent.push(guardPacket(p)); return new Uint8Array(64); } };
  await writeImage(io, soul.subarray(0, 100));
  ok(sent.length === 1 + 4 + 4 + 2, "writeImage: erase, 4 writes, 4 verifies, end, exit for 100 bytes");
}

// 6. Devices and the pin names
{
  const sent = [];
  const listeners = [];
  const hid = {
    addEventListener(_t, fn) { listeners.push(fn); },
    removeEventListener(_t, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    sendReport(_id, p) {
      sent.push(p);
      const reply = new Uint8Array(64);
      queueMicrotask(() => { for (const fn of [...listeners]) fn({ data: reply }); });
      return Promise.resolve();
    },
  };
  const io = hidIo(hid);
  ok(await rejects(io.request(new Uint8Array(64), 50), /never sent/) && sent.length === 0,
    "hidIo refuses an unknown Ace 60 packet before it is sent");
  const reply = await io.request(endPacket(), 50);
  ok(sent.length === 1 && replyOk(reply), "after a refused packet, hidIo still sends the next Ace 60 packet");
}
ok(isAce60Boot({ vendorId: 0x41e4, productId: 0x2102 }) && !isAce60Boot({ vendorId: 0x41e4, productId: 0x2101 }) && isAce60({ vendorId: 0x41e4, productId: 0x2101 }),
  "41E4:2102 is the update mode, 41E4:2101 the keyboard");
const names = (crystal) => Array.from({ length: 96 }, (_, i) => n32gPinName(i, { crystal })).filter(Boolean);
ok(names(true).length === 43 && names(false).length === 45, "43 finder pins with a crystal, 45 without");
ok(new Set(names(true)).size === 43 && new Set(names(false)).size === 45, "no N32G43x pin used twice");
ok(["PA11", "PA12", "PA13", "PA14", "PC14", "PC15", "PD0", "PD1"].every((p) => !names(true).includes(p)), "never USB, SWD, PC14/PC15 or the crystal pins");
ok(n32gPinName(5 * 16 + 4) === "PB14" && n32gPinName(5 * 16 + 5) === "PB15" && n32gPinName(16 + 14) === null, "AT32 PF4 / PF5 are PB14 / PB15; AT32 PB14 has none");
ok(n32gPinName(5 * 16 + 6, { crystal: false }) === "PD0" && n32gPinName(5 * 16 + 7, { crystal: true }) === null, "PF6 / PF7 are PD0 / PD1 only without a crystal");
const csrc = readFileSync(join(ROOT, "fw/src/hardware/n32g43x/soul_n32g_hw.c"), "utf8").split("N32G_PIN_MAP begin")[1].split("N32G_PIN_MAP end")[0];
ok(/n >= 11 && n <= 14\) \? N32G_NONE/.test(csrc) && /n >= 14 \? N32G_NONE : pin/.test(csrc) && /SA_PIN\(1, 14\); \/\/ PF4 -> PB14/.test(csrc) &&
   /SA_PIN\(1, 15\); \/\/ PF5 -> PB15/.test(csrc) && /!sa_hw_hext\(\)\)\s*return SA_PIN\(3, n - 6\)/.test(csrc) && /n == 2\)\s*return pin; \/\/ PD2/.test(csrc),
  "the C pin map says the same (soul_n32g_hw.c N32G_PIN_MAP)");

// 7. Catalogue: wired as given, research only
for (const r of MCHOSE_ROWS) for (const p of r.pids) {
  const d = identify(r.vid, p);
  ok(d && d.status === "research" && d.note === r.note && !!d.updater === !!r.updater && /N32G43x/.test(d.chip), `catalogue 41E4:${p.toString(16)}: research, note from routes_mchose.mjs`);
}
ok(/stock file/.test(MCHOSE_ROWS[0].note) && /not offered/.test(MCHOSE_ROWS[0].note) && /emulator/.test(MCHOSE_ROWS[0].note), "Ace 60 note: emulator only, not offered, stock file first");

console.log(fails ? `${fails} of ${n} FAILED` : `all ok (${n} checks)`);
process.exit(fails ? 1 : 0);
