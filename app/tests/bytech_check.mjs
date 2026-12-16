// Bytech BY image wrapper (app/bytech.mjs) against made-up BY files (no vendor
// bytes) and, when it has been built, the real build/soul-bytech/raw.bin.
// Run: node app/tests/bytech_check.mjs
import { readFileSync, existsSync } from "node:fs";
import { parseStock, parseSoul, wrapImage, checkStock, checkSoul, soulCrc, SOUL_MAGIC, FLAG } from "../bytech.mjs";

let fails = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };
const refuses = (f, re) => { try { f(); return false; } catch (e) { return re.test(e.message); } };
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const TRAILER = 0x27ff1;

function makeStock({ size = 0x28400, trailer = TRAILER, uuid0 = 0x11, extra = [] } = {}) {
  let x = 5;
  const b = new Uint8Array(size).map(() => (x = (x * 1103515245 + 12345) >>> 0) >>> 24);
  const tag = [0x4b, 0x42, uuid0, 0, 0, 0, 0, 0x05];
  b.set(tag, 0); b.set([0x2e, 0x37, 0x3e, 0x10], 8); b.set(tag, 0x3ff8); b.set(tag, 0x4000);
  put32(b, 0x8000, 0x20020000); put32(b, 0x8004, 0x08010201);
  b.set(tag, trailer); for (const t of extra) b.set(tag, t);
  return b;
}
function makeSoul({ flags = FLAG.OFFER | FLAG.BOARD, size = 0x10000, vendor = 4 } = {}) {
  const b = new Uint8Array(size), at = 0x188;
  put32(b, 0, 0x20020000); put32(b, 4, 0x080199b9);
  put32(b, at, SOUL_MAGIC); put32(b, at + 4, size); put32(b, at + 12, vendor);
  b.set([..."SOULBY01"].map((c) => c.charCodeAt(0)), at + 16); put32(b, at + 24, flags); put32(b, at + 28, 0x08040000);
  for (let i = 0x400; i < size; i += 4) put32(b, i, Math.imul(i, 2654435761));
  put32(b, at + 8, soulCrc(b, [at / 4 + 1, at / 4 + 2]));
  return b;
}

const stock = makeStock();
const st = parseStock(stock);
ok(st.uuid === "110000000005" && st.vid === 0x372e && st.pid === 0x103e && st.trailerAddr === 0x0802fff1, "a HERO-style stock file parses: UUID, 372E:103E, trailer 0x0802FFF1");
ok(parseStock(makeStock({ uuid0: 0x12 })).uuid.startsWith("12"), "a 0x12 UUID parses");
ok(/bytes/.test(checkStock(stock.subarray(0, 0x1f000)).errors[0]), "a short file is refused");
ok(/"KB"/.test(checkStock(Uint8Array.from([0x58, ...stock.subarray(1)])).errors[0]), "no KB header refused");
ok(/0x11 or 0x12/.test(checkStock(makeStock({ uuid0: 0x13 })).errors[0]), "UUID 0x13... refused");
{ const b = stock.slice(); b[0x3ff9] ^= 1; ok(/0x3ff8/.test(checkStock(b).errors[0]), "tag at 0x3FF8 differs: refused"); }
{ const b = stock.slice(); b[0x4007] ^= 1; ok(/0x4000/.test(checkStock(b).errors[0]), "tag at 0x4000 differs: refused"); }
{ const b = stock.slice(); put32(b, 0x8004, 0x08000201); ok(/reset vector/.test(checkStock(b).errors[0]), "reset vector into the bootloader refused"); }
{ const b = stock.slice(); b[TRAILER + 2] = 0; ok(/0 times/.test(checkStock(b).errors[0]), "no trailer refused"); }
ok(/2 times/.test(checkStock(makeStock({ extra: [0x12000] })).errors[0]), "two trailers refused");
ok(/outside/.test(checkStock(makeStock({ trailer: 0x10000 })).errors[0]), "a trailer far from 0x0802FFF1 refused");

const soul = makeSoul();
ok(checkSoul(soul).ok && checkSoul(soul).offer && checkSoul(soul).board, "a Soul BY image parses (CRC, SOULBY01)");
ok(/vendor 4/.test(checkSoul(makeSoul({ vendor: 1 })).errors[0]), "a MadLions build is refused");
{ const b = soul.slice(); b[0x2000] ^= 1; ok(/CRC/.test(checkSoul(b).errors[0]), "a damaged Soul image refused"); }

const { bytes, manifest } = wrapImage(stock, soul);
ok(bytes.length === stock.length && bytes.subarray(0, 0x8000).every((v, i) => v === stock[i]), "wrapped: header sectors kept from the stock file");
ok(bytes.subarray(0x8000, 0x8000 + soul.length).every((v, i) => v === soul[i]), "wrapped: Soul at 0x08010000");
ok(bytes.subarray(0x8000 + soul.length, TRAILER).every((v) => v === 0xff), "wrapped: 0xFF up to the trailer");
ok(bytes.subarray(TRAILER).every((v, i) => v === stock[TRAILER + i]), "wrapped: trailer and what follows kept");
ok(manifest.trailer === "0x0802fff1" && manifest.uuid === "110000000005", "manifest names UUID and trailer");
ok(refuses(() => wrapImage(stock, makeSoul({ flags: FLAG.BOARD })), /research-only/), "a research-only build is refused (no override)");
ok(refuses(() => wrapImage(stock, makeSoul({ flags: FLAG.OFFER })), /no pin map/), "a build with no board is refused");
ok(refuses(() => wrapImage(stock, makeSoul({ size: 0x1fff0 - 8 })), /too close/), "a Soul image reaching the trailer is refused");
ok(refuses(() => wrapImage(makeStock({ extra: [0x28100] }), soul), /2 times/), "a stock file repeating the tag after the trailer is refused");

const raw = new URL("../../build/soul-bytech/raw.bin", import.meta.url);
if (existsSync(raw)) {
  const real = readFileSync(raw);
  const r = checkSoul(real);
  ok(r.ok && !r.offer && !r.board, `the real soul-bytech build parses (${r.size} bytes) and is research-only`);
  ok(refuses(() => wrapImage(stock, real), /research-only/), "the real soul-bytech build is refused by the app");
} else console.log("skip real build (no build/soul-bytech/raw.bin)");

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
