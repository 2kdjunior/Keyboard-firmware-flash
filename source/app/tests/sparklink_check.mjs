// app/sparklink.mjs against the pretend SparkLink XS117 keyboard
// (app/fake_sparklink.mjs): the container (read, write, CRC), the link check,
// the stock-file-first rule, the report guard, a whole install of Soul, Soul's
// probation start, the two ways back (stock file, backup bank) and the ways an
// install can fail.
// With SPARKLINK_FILES=<dir with SparkLink's XS117_*.bin> also: every real
// stock file unpacks and packs back byte for byte and passes the checks.
// With SPARKLINK_SOUL=<soul-hpm-sparklink.bin> also: the real Soul build.
// Run: node app/tests/sparklink_check.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  parseContainer, packContainer, unpackContainer, checkStock, checkSoul, linkCheck, soulInfo, crc32, guard, writeReport, infoReport,
  enterReport, validateReport, restartReport, parseInfo, hidIo, guardShape, installSoul, restoreStock, restoreBackup, checkBackupBank,
  writeContainer, sparklinkModel, SparkRefused, MAX_CONTAINER, MAX_PROGRAM, HEADER, CHUNK, SPARKLINK_MODELS, isUpdateChannel, plan,
} from "../sparklink.mjs";
import { fakeSparklink, makeStockContainer, makeStockProgram, makeSoulProgram } from "../fake_sparklink.mjs";

let fails = 0, count = 0;
const ok = (c, m) => { count++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refusesSync = (f, re) => { try { f(); return false; } catch (e) { return e instanceof SparkRefused && re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return null; } catch (e) { return re.test(e.message) ? e : null; } };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOARD = 0x0030000a;

// ---- the container ----
{
  const prog = makeStockProgram();
  const c = packContainer(prog, BOARD);
  const p = parseContainer(c);
  ok(p.ok && p.board === BOARD && p.payloadLength === prog.length && c.length === HEADER + prog.length, "pack: head of 4096 bytes, board, length");
  ok(p.crc === crc32(prog) && crc32(new TextEncoder().encode("123456789")) === 0xcbf43926, "the checksum is zlib CRC-32 (check value 0xCBF43926)");
  ok(eq(unpackContainer(c).program, prog), "unpack gives the program back");
  const bad = c.slice(); bad[HEADER + 100] ^= 1;
  ok(/damaged/.test(parseContainer(bad).errors.join()), "a damaged program is caught by its checksum");
  const m = c.slice(); m[0] = 0; ok(/not a SparkLink/.test(parseContainer(m).errors.join()), "no magic: not a SparkLink file");
  const h = c.slice(); h[30] = 1; ok(/after its 20 bytes/.test(parseContainer(h).errors.join()), "data in the head's zero area is refused");
  ok(refusesSync(() => packContainer(new Uint8Array(MAX_PROGRAM + 1), BOARD), /backup bank/), "a program that would reach the backup bank is refused");
  ok(packContainer(new Uint8Array(MAX_PROGRAM), BOARD).length === MAX_CONTAINER, "the largest program fills the 256 KB bank exactly");
}

// ---- link check ----
{
  const prog = makeStockProgram();
  ok(linkCheck(prog).ok && linkCheck(prog).gp === 0x80b00, "a program for 0x80021000 passes; its data pointer is 0x80B00 (RAM)");
  ok(!linkCheck(prog, 0x80003000).ok, "the same program run at 0x80003000 fails the check");
  const shifted = prog.slice();
  for (let i = 8; i + 4 <= shifted.length; i += 4) {
    const w = (shifted[i] | (shifted[i + 1] << 8) | (shifted[i + 2] << 16) | (shifted[i + 3] << 24)) >>> 0;
    if ((w & 0x7f) === 0x37) { const v = (w - (0x1e << 12)) >>> 0; shifted.set([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24], i); }
  }
  ok(!linkCheck(shifted).ok, "a program linked 120 KB lower is caught");
  const noGp = prog.slice(); noGp[0] = 0x13; ok(/auipc/.test(linkCheck(noGp).problems.join()), "a program without the HPM start is caught");
}

// ---- stock and Soul files ----
{
  const model = sparklinkModel(0x1ca6, 0x300a);
  const st = await checkStock(makeStockContainer(), { board: BOARD, model });
  ok(st.ok && st.knownVersion === null, "a valid stand-in stock file passes (not one of SparkLink's known AE64 files)");
  ok(/board/.test((await checkStock(makeStockContainer({ board: 0x00300002 }), { board: BOARD, model })).errors.join()), "a stock file for another board is refused");
  const soulAsStock = packContainer(makeSoulProgram(), BOARD);
  ok(/Soul file/.test((await checkStock(soulAsStock, { board: BOARD })).errors.join()), "a Soul file is never taken as the stock file");
  const s = checkSoul(makeSoulProgram(), BOARD);
  ok(s.ok && s.info.app === 0x80021000 && s.info.vendor === 16 && parseContainer(s.container).board === BOARD, "a Soul program passes and is packed for the keyboard's board");
  ok(checkSoul(s.container, BOARD).ok && /packed for board/.test(checkSoul(s.container, 0x1234).errors.join()), "a Soul container for another board is refused");
  ok(/SOUL\/SPRK/.test(checkSoul(makeStockProgram(), BOARD).errors.join()), "a program without Soul's SparkLink block is refused as Soul");
  const wrongApp = makeSoulProgram(); wrongApp[0x48] = 0; wrongApp[0x49] = 0x30; wrongApp[0x4a] = 0; ok(/runs at/.test(checkSoul(wrongApp, BOARD).errors.join()), "a Soul built for another address is refused");
  ok(SPARKLINK_MODELS.length === 4 && Object.keys(model.stock).length === 6, "four XS117 boards; six SparkLink AE64 stock files known by SHA-256");
  ok(SPARKLINK_MODELS.filter((m) => m.offered).map((m) => m.pids[0]).join() === [0x300a, 0x3002].join(), "offered: AE64 Pro and SU75 Pro V1 only (Ying75 / Slice75 have an older file head)");
}

// ---- reports and the guard ----
{
  const g = guard();
  ok(g.check(infoReport()) === "info" && g.check(enterReport()) === "enter" && g.check(restartReport()) === "restart", "01 02, 08 01, 08 04 pass the guard");
  ok(refusesSync(() => g.check(writeReport(0, [1, 2, 3])), /new update/), "no write before an update is started");
  g.beginWrite(HEADER + 112);
  ok(g.check(writeReport(0, new Uint8Array(56))) === "write", "the first chunk at 0 passes");
  ok(refusesSync(() => g.check(writeReport(112, new Uint8Array(56))), /must be at 56/), "a chunk out of order is refused");
  ok(refusesSync(() => g.check(validateReport()), /before the whole file/), "validate before the end is refused");
  const f = writeReport(56, new Uint8Array(56)); f[63] = 0; ok(g.check(f) === "write", "the next chunk passes");
  const x = infoReport(); x[5] = 1; ok(refusesSync(() => g.check(x), /does not know/), "a DeviceInfo with extra bytes is refused");
  for (const [a, b] of [[0x08, 0x05], [0x08, 0x00], [0x02, 0x01], [0x09, 0x01]]) {
    const r = new Uint8Array(64); r[0] = a; r[1] = b;
    ok(refusesSync(() => g.check(r), /does not know/), `an unknown report ${a.toString(16).padStart(2, "0")} ${b.toString(16).padStart(2, "0")} is never sent`);
  }
  ok(refusesSync(() => writeReport(0, new Uint8Array(57)), /chunk/) && refusesSync(() => writeReport(MAX_CONTAINER - 10, new Uint8Array(56)), /chunk/), "chunks over 56 bytes or past 256 KB cannot be built");
  ok(guardShape(infoReport()) === "info" && guardShape(writeReport(0, [1, 2, 3])) === "write", "hidIo shape check allows DeviceInfo and a write chunk without the session order");
  {
    const sent = [];
    const io = hidIo({ sendReport() { sent.push(1); return Promise.resolve(); }, addEventListener() {}, removeEventListener() {} });
    const odd = new Uint8Array(64); odd[0] = 0x08; odd[1] = 0x05;
    ok(await rejects(io.request(odd, 20), /does not know/) && sent.length === 0, "hidIo refuses an unknown SparkLink report before it is sent");
  }
  const w = writeReport(0x12345, [0xaa, 0xbb]);
  ok(eq([...w.subarray(0, 10)], [8, 2, 0x45, 0x23, 0x01, 0, 2, 0, 0xaa, 0xbb]) && w.subarray(10).every((v) => !v), "08 02: LE32 offset, LE16 length, data, zeros");
  const r = new Uint8Array(64); r.set([1, 2, 1, 3, 0x00, 0x30, 0x00, 0x0a, 0, 1, 3, 0, 1, 0, 0, 0, 255]);
  const i = parseInfo(r);
  ok(i.board === BOARD && i.inLoader && i.appVersion === "0.1.3.0" && i.serial === "", "DeviceInfo: big-endian board at 4, run mode 255 = loader, empty serial");
  ok(isUpdateChannel({ collections: [{ usagePage: 0xffb0, usage: 1 }] }) && !isUpdateChannel({ collections: [{ usagePage: 0xff60, usage: 0x61 }] }), "the update channel is usage page 0xFFB0");
}

// ---- a pretend keyboard and its "navigator.hid" ----
function rig(opts = {}) {
  const plugged = [];
  const kb = fakeSparklink({ plug: (d) => plugged.push(d), unplug: (d) => plugged.splice(plugged.indexOf(d) >>> 0, 1), ...opts });
  kb.start();
  const waitFor = async (pred, ms = 2000) => {
    for (let t = 0; t < ms; t += 5) { const d = plugged.find(pred); if (d) return d; await sleep(5); }
    throw new Error("no device came back");
  };
  const open = async (d) => { await d.open(); return hidIo(d); };
  const reconnect = async ({ mode }) => open(await waitFor((d) => d.mode === (mode === 255 ? "loader" : "app")));
  return { kb, plugged, waitFor, open, reconnect };
}
const soulProg = makeSoulProgram();

// ---- install Soul ----
{
  const stock = makeStockContainer();
  const r = rig({ stock });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  let saved = null;
  const base = { soul: soulProg, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async (w) => { saved = w; } };
  ok(await rejects(installSoul(io, { ...base, stock: null }), /stock file .* must be on this PC/), "no stock file: refused before anything is sent");
  ok(await rejects(installSoul(io, { ...base, stock }), /Confirm it is the maker's own file/), "an unknown stock file needs the user's confirmation");
  ok(r.kb.sent.every((f) => f[0] === 1 && f[1] === 2) && r.kb.mode === "app", "so far only DeviceInfo was sent; the keyboard still runs stock");
  ok(await rejects(installSoul(io, { ...base, stock: makeStockContainer({ board: 0x00300002 }), confirmUnknownStock: true }), /board/), "a stock file for another board: refused");
  const res = await installSoul(io, { ...base, stock, confirmUnknownStock: true });
  ok(saved && eq(saved.stock, stock), "the stock file was handed to the way-back store before 08 01");
  ok(r.kb.backupIs(stock), "the stock firmware's own 08 01 copied it into the backup bank");
  ok(res.chunks === Math.ceil((HEADER + soulProg.length) / CHUNK) && res.board === BOARD, `Soul written as ${res.chunks} chunks of 56 bytes`);
  await sleep(40);
  ok(r.kb.mode === "soul" && r.kb.activeIsSoul() && r.kb.st.soulGood === 1, "08 04: the loader starts Soul (probation start 1, head written back)");
  ok(r.kb.untouched() && r.kb.bad.length === 0, "the loader, its record and the stock settings are untouched; nothing unknown was sent");
  // the backup bank through Soul's read-memory command
  const soul = r.kb.device;
  const b = await checkBackupBank((a, n) => soul.readMemory(a, n), { stock });
  ok(b.ok && b.isStock && b.sameAsStock && eq(b.container, stock), "Soul reads the backup bank: it is the stock file, byte for byte");
  // way back 1: no file, the backup bank
  await soul.enterUpdater();
  const lio = await r.reconnect({ mode: 255 });
  ok(r.kb.mode === "loader", "Soul's update mode starts SparkLink's loader");
  await restoreBackup(lio, { backup: b });
  await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock) && r.kb.st.starts.at(-1) === "stock:restored", "a plain restart in the loader puts the stock backup back (no file sent)");
}

// ---- way back 2: the stock file ----
{
  const stock = makeStockContainer();
  const r = rig({ stock });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  await installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} });
  await sleep(40);
  ok(await rejects(restoreBackup(null, { backup: { ok: true, isStock: false } }), /not checked/), "the no-file way back is refused unless the backup bank was checked");
  await r.kb.device.enterUpdater();
  const lio = await r.reconnect({ mode: 255 });
  ok(await rejects(restoreStock(lio, { stock: packContainer(soulProg, BOARD) }), /Soul file/), "Put stock back refuses a Soul file");
  await restoreStock(lio, { stock, vid: 0x1ca6, pid: 0x300a });
  await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock) && r.kb.st.starts.at(-1) === "stock:active", "the stock file goes back through the loader; stock runs");
  // and Soul again on top, three good starts end probation
  const io2 = await r.open(await r.waitFor((d) => d.mode === "app"));
  await installSoul(io2, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} });
  await sleep(40);
  for (let i = 0; i < 3; i++) { r.kb.replug(); await sleep(30); }
  ok(r.kb.mode === "soul" && r.kb.st.soulGood === 4 && r.kb.bad.length === 0, "after three good starts Soul is trusted and keeps its head");
}

// ---- failures ----
{
  // Soul does not come up: the loader puts stock back by itself
  const stock = makeStockContainer();
  const r = rig({ stock, soulComesUp: false });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  await installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} });
  await sleep(40);
  ok(r.kb.mode === "dead", "a Soul that hangs before USB: the keyboard shows nothing");
  r.kb.replug(); await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock) && r.kb.st.starts.at(-1) === "stock:restored", "unplug and plug back in: the loader restores the stock backup (Soul had erased its own head)");
}
{
  // cable pulled during the write
  const stock = makeStockContainer();
  const r = rig({ stock, cutAfterChunks: 700 });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  const e = await rejects(installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} }), /no answer|gone/);
  ok(e && e.needsStock && e.wrote, "cable pulled during the write: the error says the way back is needed");
  r.kb.replug(); await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock), "plugged back in: the half-written image fails its checksum and the loader restores stock");
}
{
  // the loader rejects the image
  const stock = makeStockContainer();
  const r = rig({ stock, corruptWriteAt: HEADER + 5000 });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  const e = await rejects(installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} }), /did not accept/);
  ok(e instanceof SparkRefused && r.kb.mode === "loader" && !r.kb.sent.some((f) => f[0] === 8 && f[1] === 4), "08 03 says no: no restart is sent, the keyboard waits in the loader");
  r.kb.replug(); await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock), "a replug brings the stock backup back");
}
{
  // the stock app's answer to 08 01 is lost (it resets first)
  const stock = makeStockContainer();
  const r = rig({ stock, enterReplyLost: true });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  const t0 = Date.now();
  const p = installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} });
  const res = await p.catch((e) => e);
  ok(!(res instanceof Error) && Date.now() - t0 < 15000, "no answer to 08 01 is fine: the loader is found on reconnect");
}
{
  // keyboard already in its loader: refused (the backup may not be stock)
  const stock = makeStockContainer();
  const r = rig({ stock: new Uint8Array(HEADER + 64) });   // no valid image: loader at power-on
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "loader"));
  ok(await rejects(installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} }), /already in its loader/), "a keyboard sitting in its loader: Soul is refused, Put stock back first");
  await restoreStock(io, { stock, vid: 0x1ca6, pid: 0x300a });
  await sleep(40);
  ok(r.kb.mode === "app" && r.kb.activeIsStock(stock), "Put stock back works from there");
  ok(!(await checkBackupBank(async (a, n) => r.kb.flash.slice(a - 0x80000000, a - 0x80000000 + n))).ok, "its backup bank is empty: the no-file way back is not offered");
}
{
  // other board, other model
  const stock = makeStockContainer({ board: 0x00300002 });
  const r = rig({ stock, board: 0x00300002, pid: 0x3002 });
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "app"));
  ok(await rejects(installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x300a, reconnect: r.reconnect, saveWayBack: async () => {} }), /reports board/), "an AE64 Pro that reports another board: refused");
  const res = await installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x1ca6, pid: 0x3002, reconnect: r.reconnect, saveWayBack: async () => {} });
  await sleep(40);
  ok(res.board === 0x00300002 && r.kb.mode === "soul", "SU75 Pro V1 (board 0x00300002, layout checked from its stock file): Soul installs");
  ok(await rejects(installSoul(io, { soul: soulProg, stock, confirmUnknownStock: true, vid: 0x36a7, pid: 0xf887, reconnect: r.reconnect, saveWayBack: async () => {} }), /not offered on the WLMOUSE Ying75/), "Ying75: not offered (older file head), refused before anything is sent");
  const st = await checkStock(stock, { board: 0x00300002 });
  ok(plan({ model: sparklinkModel(0x1ca6, 0x3002), info: { board: 0x00300002, appVersion: "0.1.0.0" }, stock: st, soul: checkSoul(soulProg, 0x00300002) }).length === 6, "the plan says what will happen in six lines");
}

// ---- a recording of the maker's update gives the stock file back (app/usbcap.mjs) ----
{
  const { CapWriter } = await import("./make_usbcap.mjs");
  const { readCapture, rebuild, knownDevice } = await import("../usbcap.mjs");
  const stock = makeStockContainer({ seed: 9 });
  const r = rig({ stock: new Uint8Array(HEADER + 64) });   // sits in its loader
  await sleep(20);
  const io = await r.open(await r.waitFor((d) => d.mode === "loader"));
  const w = new CapWriter();
  w.enumerate(1, 7, 0x1ca6, 0x300a);
  const rec = { request: async (f, ms) => { w.intOut(1, 7, 0x04, f); const a = await io.request(f, ms); w.intIn(1, 7, 0x83, a); return a; } };
  await restoreStock(rec, { stock, vid: 0x1ca6, pid: 0x300a });
  const cap = readCapture(w.bytes());
  const got = rebuild(cap, 0x1ca6, 0x300a);
  ok(knownDevice(0x1ca6, 0x300a).proto === "sparklink" && got.length === 1 && got[0].protocol === "sparklink", "usbcap knows the AE64 Pro and rebuilds its SparkLink update");
  ok(got[0].complete && eq(got[0].bytes, stock), "the rebuilt file is the stock file, byte for byte (head, length and CRC-32 checked)");
}

// ---- real files (optional) ----
const dir = process.env.SPARKLINK_FILES;
if (dir && existsSync(dir)) {
  const model = sparklinkModel(0x1ca6, 0x300a);
  for (const f of readdirSync(dir).filter((x) => /^XS117_.*\.bin$/.test(x)).sort()) {
    const b = new Uint8Array(readFileSync(join(dir, f)));
    const u = unpackContainer(b);
    const st = await checkStock(b, { board: BOARD, model });
    ok(eq(packContainer(u.program, u.board), b) && st.ok && st.knownVersion, `${f}: unpack + pack gives the same file; a known stock file (v${st.knownVersion}); link check ${st.link.insideRefs}/${st.link.flashRefs}`);
  }
}
const soulFile = process.env.SPARKLINK_SOUL;
if (soulFile && existsSync(soulFile)) {
  const s = checkSoul(new Uint8Array(readFileSync(soulFile)), BOARD);
  ok(s.ok && soulInfo(s.program).app === 0x80021000, `the real Soul build passes (${s.program.length} bytes, link check ${s.link.insideRefs}/${s.link.flashRefs})`);
}

console.log(fails ? `\n${fails} of ${count} FAILED` : `\nall ${count} sparklink checks passed`);
process.exit(fails ? 1 : 0);
