// Nuvoton M480 flasher (app/nuvoton.mjs) against the pretend loader in
// app/fake_nuvoton.mjs, made-up stock files (no vendor bytes) and, when it
// has been built, the real build/soul-m480/firmware.bin.
// Run: node app/tests/nuvoton_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  CMD, ALLOWED, packet, guardPacket, replyOk, apromPackets, checkStock, checkSoul, planWrite, decodeConfig, partInfo,
  apromEnd, IspClient, flashNuvoton, M480_PINS, m480PinName, isIspLoader, isWitmodM484, hidIo,
} from "../nuvoton.mjs";
import { FakeM480 } from "../fake_nuvoton.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const rejects = async (p, re) => { try { await p; return false; } catch (e) { return re.test(e.message); } };
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const sum16 = (b) => b.reduce((s, x) => (s + x) & 0xffff, 0);

// A made-up Witmod-style whole-chip image: a loader's vector table at 0, an
// app vector table at 0x2000, the identity string, filler
function makeStock({ size = 0x80000, identity = "M484,01,KB,TEST,MADEUP,V0.00.01", sp = 0x20008000 } = {}) {
  let x = 7;
  const b = new Uint8Array(size).fill(0xff);
  for (let i = 0; i < 0x30000; i++) b[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  put32(b, 0, sp); put32(b, 4, 0x00000101); put32(b, 0x2000, sp); put32(b, 0x2004, 0x00002101);
  if (identity) b.set(new TextEncoder().encode(identity + "\0"), 0x2400);
  return b;
}
function makeSoul(size = 0x14000) {
  const b = new Uint8Array(size);
  for (let i = 8; i < size; i++) b[i] = (i * 2654435761) >>> 24;
  put32(b, 0, 0x2001fff8); put32(b, 4, 0x0000ec15);
  b.set(new TextEncoder().encode("Soul M480 HE\0"), Math.min(0x1000, size - 16));
  return b;
}

// 1. Packets and the guard
const p = packet(CMD.CONNECT, 1);
ok(p.length === 64 && p[0] === 0xae && p[4] === 1, "CONNECT packet: 64 bytes, command at 0, packet number at 4");
for (const bad of [CMD.UPDATE_CONFIG, CMD.ERASE_ALL, CMD.UPDATE_DATAFLASH, CMD.WRITE_CHECKSUM, CMD.RESEND_PACKET, CMD.RUN_LDROM, CMD.RESET, 0x55])
  ok(throws(() => packet(bad, 1), /never sends/), `packet() refuses command 0x${bad.toString(16)}`);
{ const q = new Uint8Array(64); put32(q, 0, CMD.ERASE_ALL); ok(throws(() => guardPacket(q), /never sent/), "guardPacket refuses a hand-made ERASE_ALL"); }
{ const q = new Uint8Array(64); put32(q, 0, CMD.UPDATE_CONFIG); ok(throws(() => guardPacket(q), /never sent/), "guardPacket refuses a hand-made UPDATE_CONFIG"); }
ok(throws(() => guardPacket(new Uint8Array(63)), /64-byte/), "guardPacket refuses a short packet");
ok(!ALLOWED.has(CMD.ERASE_ALL) && !ALLOWED.has(CMD.UPDATE_CONFIG) && ALLOWED.size === 9, "nine allowed commands, none that touch CONFIG");
{
  const img = makeSoul(1000);
  const pk = apromPackets(img, 5);
  ok(pk.length === 1 + Math.ceil((1000 - 48) / 56), `UPDATE_APROM packets: 48 bytes then 56 a packet (${pk.length})`);
  ok(pk[0][0] === 0xa0 && pk[0][12] === (1000 & 255) && pk[0][13] === 1000 >> 8 && pk[0][16] === img[0], "first packet: length at 12, data at 16");
  ok(pk[1][0] === 0 && pk[1][4] === 7 && pk[1][8] === img[48], "next packets: command 0, packet number +2, data at 8");
}

// 2. Stock and Soul file checks
const stock = makeStock();
const st = checkStock(stock);
ok(st.ok && st.identity === "M484,01,KB,TEST,MADEUP,V0.00.01", "a Witmod-style stock image passes, identity read");
ok(!checkStock(stock.subarray(0, 0x1000)).ok, "a 4 KB file is refused");
ok(!checkStock(makeStock({ sp: 0x08000000 })).ok, "a file whose stack is not in M480 RAM is refused");
{ const r = checkStock(makeStock({ identity: null })); ok(!r.ok && /Witmod M484 or Nuvoton/.test(r.errors.join()), "no identity and no Nuvoton fingerprint: refused"); }
ok(!checkStock(makeSoul()).ok && /Soul file/.test(checkStock(makeSoul()).errors.join()), "a Soul file offered as the stock file is refused");
ok(checkSoul(makeSoul()).ok, "a Soul M480-style file passes");
ok(!checkSoul(stock).ok, "the stock file offered as the Soul file is refused");
ok(!checkSoul(makeSoul(0x50000)).ok, "a Soul file over 256 KB is refused");

// 3. Chip facts
ok(partInfo(0x00d48410).name === "M484SIDAE" && partInfo(0x00d48410).apromKB === 512, "M484SIDAE: 512 KB");
ok(partInfo(0x00d48777).apromKB === 512, "any 0x00D48xxx part: 512 KB");
ok(partInfo(0x01341000).apromKB === 256, "M480LD: 256 KB");
ok(partInfo(0x00845410) === null, "another chip: unknown");
ok(decodeConfig(0xfffffffd, 0).locked && !decodeConfig(0xffffffff, 0).locked, "CONFIG0 bit 1 = 0 means locked");
{
  const c = decodeConfig(0xfffffffe, 0x70000);
  ok(c.dataFlash && apromEnd(partInfo(0x00d48410), c) === 0x70000, "data flash at 0x70000: the APROM ends there");
  ok(apromEnd(partInfo(0x00d48410), decodeConfig(0xffffffff, 0x70000)) === 0x80000, "no data flash: the whole 512 KB");
  ok(apromEnd(partInfo(0x00d48410), decodeConfig(0xfffffffe, 0x70800)) === 0x80000, "a data flash base off a page: ignored, as the loader does");
}

// 4. Plans: the stock file first, never a locked chip
const unlocked = { pdid: 0x00d48410, config0: 0xffffffff, config1: 0xffffffff };
const soul = existsSync(join(ROOT, "build/soul-m480/firmware.bin")) ? new Uint8Array(readFileSync(join(ROOT, "build/soul-m480/firmware.bin"))) : makeSoul();
ok(planWrite({ stock, soul, dev: unlocked }).ok, "stock file + Soul file + unlocked M484: the plan passes");
{ const r = planWrite({ soul, dev: unlocked }); ok(!r.ok && /stock file/.test(r.errors[0]), "no stock file: refused before anything"); }
{ const r = planWrite({ stock, soul, dev: { ...unlocked, config0: 0xfffffffd } }); ok(!r.ok && r.errors.some((e) => /locked/.test(e)), "locked chip: refused"); }
{ const r = planWrite({ stock, soul, dev: { ...unlocked, pdid: 0x00845410 } }); ok(!r.ok && r.errors.some((e) => /not a Nuvoton M480/.test(e)), "another chip: refused"); }
{
  const s = makeStock(); s.fill(0x11, 0x70000, 0x70010);
  const r = planWrite({ stock: s, soul, dev: { ...unlocked, config0: 0xfffffffe, config1: 0x70000 } });
  ok(!r.ok && r.errors.some((e) => /data flash/.test(e)), "stock data inside the data flash (which this loader cannot write): refused");
}

// 5. Writing through the pretend loader
{
  const chip = new FakeM480({ image: stock });
  const r = await flashNuvoton(chip.io(), { stock, soul });
  ok(r.ok && r.dev.pdid === 0x00d48410, "Soul written to an unlocked M484");
  ok(chip.aprom.subarray(0, soul.length).every((x, i) => x === soul[i]) && chip.aprom.subarray(soul.length).every((x) => x === 0xff), "the APROM holds exactly the Soul file, the rest erased");
  ok(chip.bad.length === 0, "no forbidden command reached the loader");
  ok(chip.config[0] === 0xfffffffe >>> 0 || chip.config[0] === 0xffffffff, "CONFIG words untouched");
  ok(chip.running === "aprom", "the chip was restarted into the new program");
  const back = await flashNuvoton(chip.io(), { stock, soul, which: "stock" });
  ok(back.ok && chip.aprom.every((x, i) => x === stock[i]), "the way back: the stock file goes back on through the same loader, byte for byte");
  ok(chip.bad.length === 0, "still no forbidden command");
}
{
  const chip = new FakeM480({ config0: 0xfffffffd, image: stock });
  const before = chip.aprom.slice();
  const r = await flashNuvoton(chip.io(), { stock, soul });
  ok(!r.ok && r.errors.some((e) => /locked/.test(e)), "a locked chip: refused after reading its CONFIG");
  ok(chip.aprom.every((x, i) => x === before[i]) && !chip.log.includes(0xa0), "a locked chip: nothing erased, no UPDATE_APROM sent");
}
{
  const chip = new FakeM480({ image: stock });
  const before = chip.aprom.slice();
  const r = await flashNuvoton(chip.io(), { soul });
  ok(!r.ok && !chip.log.includes(0xa0) && chip.aprom.every((x, i) => x === before[i]), "no stock file: the chip is only asked who it is, nothing erased");
}
{
  const chip = new FakeM480({ image: stock, corruptAt: 12 });
  ok(await rejects(flashNuvoton(chip.io(), { stock, soul }), /checksum differs/), "a byte written wrong: caught by the loader's read-back sum");
}
{
  const chip = new FakeM480({ image: stock, dropAt: 20 });
  ok(await rejects(flashNuvoton(chip.io(), { stock, soul }), /Write stopped at packet \d+ of \d+.*stock file/), "the loader stops answering mid-write: the write stops with a way back named");
}
{
  // A reply with the wrong sum is not taken as an answer
  const req = packet(CMD.GET_DEVICEID, 3);
  const r = new Uint8Array(64); const s = sum16(req); r[0] = s & 255; r[1] = s >> 8; put32(r, 4, 4);
  ok(replyOk(req, r), "a reply with the request's sum and number + 1 is taken");
  r[0] ^= 1; ok(!replyOk(req, r), "a reply with another sum is not");
}
{
  const c = new IspClient({ request: async () => { throw new Error("x"); } });
  ok(await rejects(c.connect(2), /No Nuvoton ISP loader/), "no loader: a plain message");
}
{
  const sent = [];
  const listeners = [];
  const replyFor = (p) => {
    const r = new Uint8Array(64);
    const s = sum16(p); r[0] = s & 255; r[1] = s >> 8;
    put32(r, 4, (le32(p, 4) + 1) >>> 0);
    return r;
  };
  const hid = {
    addEventListener(_t, fn) { listeners.push(fn); },
    removeEventListener(_t, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    sendReport(_id, p) {
      sent.push(p);
      const reply = replyFor(p);
      queueMicrotask(() => { for (const fn of [...listeners]) fn({ data: reply }); });
      return Promise.resolve();
    },
  };
  const io = hidIo(hid);
  const bad = new Uint8Array(64); put32(bad, 0, CMD.ERASE_ALL);
  ok(await rejects(io.request(bad, 50), /never sent/) && sent.length === 0,
    "hidIo refuses ERASE_ALL before it is sent");
  await io.request(packet(CMD.CONNECT, 1), 50);
  ok(sent.length === 1, "after a refused packet, hidIo still sends the next loader packet");
}
{
  // First CONNECT answers after its timeout. The retry must not take that
  // late reply, or SYNC_PACKNO sees the retry's own answer and connect stops.
  const listeners = [];
  let n = 0;
  const hid = {
    addEventListener(_t, fn) { listeners.push(fn); },
    removeEventListener(_t, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
    sendReport(_id, p) {
      n++;
      const reply = new Uint8Array(64);
      const s = sum16(p); reply[0] = s & 255; reply[1] = s >> 8;
      put32(reply, 4, (le32(p, 4) + 1) >>> 0);
      const delay = n === 1 ? 400 : 0;
      setTimeout(() => { for (const fn of [...listeners]) fn({ data: reply }); }, delay);
      return Promise.resolve();
    },
  };
  const c = new IspClient(hidIo(hid));
  let connected = false;
  try { await c.connect(3); connected = true; } catch { connected = false; }
  ok(connected && n >= 3, "a late CONNECT reply is dropped, and the retry still reaches SYNC_PACKNO");
}
ok(isIspLoader({ vendorId: 0x0416, productId: 0x3f00 }) && !isIspLoader({ vendorId: 0x0416, productId: 0x7372 }), "0416:3F00 is the ISP loader, 0416:7372 is not");
ok(isWitmodM484({ vendorId: 0x0416, productId: 0x7372 }), "0416:7372 is a Witmod M484 keyboard");

// 6. The pin table matches the firmware's
{
  const src = readFileSync(join(ROOT, "fw/src/hardware/m480/soul_m480_hw.c"), "utf8");
  const body = src.split("M480_PIN_MAP begin")[1].split("M480_PIN_MAP end")[0];
  const c = {};
  for (const m of body.matchAll(/\{SA_PIN\((\d+),\s*(\d+)\),\s*M480_PIN\('([A-H])',\s*(\d+)\)\}/g)) c[Number(m[1]) * 16 + Number(m[2])] = `P${m[3]}${m[4]}`;
  const js = Object.fromEntries(Object.entries(M480_PINS).map(([k, v]) => [Number(k), v]));
  ok(Object.keys(c).length === 49 && JSON.stringify(c) === JSON.stringify(js), `app pin names = firmware pin table (${Object.keys(c).length} pins)`);
  ok(m480PinName(0) === "PB0" && m480PinName(13) === null, "finder pin A0 = PB0; A13 (AT32 SWD) has none");
  ok(!Object.values(js).some((v) => /^P(F[0-5]|A1[2-5])$/.test(v)), "no pin on PF0..PF5 (ICE, crystals) or PA12..PA15 (USB 1.1)");
}

console.log(`${n} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
