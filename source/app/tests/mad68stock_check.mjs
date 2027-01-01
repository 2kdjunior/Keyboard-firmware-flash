// MAD68 HE Limited stock copies: only this keyboard's stock file counts.
// usage: node mad68stock_check.mjs
import { readFileSync } from "node:fs";
import { parseFirmware, BASE } from "../flasher.mjs";
import { readMad68Stock, keptMad68Stock, soulMad68Image } from "../mad68stock.mjs";
import { savedCopy } from "../addkb/store.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
const refused = (fn, why) => {
  let threw = false;
  try { fn(); } catch { threw = true; }
  ok(threw, why);
};

function pack(image, { normal = [0x373b, 0x105c], boot = [0x373b, 0x2027] } = {}) {
  const b = new Uint8Array(14 + image.length + 4);
  const dv = new DataView(b.buffer);
  dv.setUint16(0, normal[0]); dv.setUint16(2, normal[1]); dv.setUint16(4, boot[0]); dv.setUint16(6, boot[1]);
  b[8] = 1; b[9] = 1; dv.setUint32(10, image.length);
  b.set(image, 14);
  let s = 0; for (const x of image) s = (s + x) >>> 0;
  dv.setUint32(14 + image.length, (0x55555555 - s) >>> 0);
  return b;
}
function image(text = "") {
  const img = new Uint8Array(1024);
  const dv = new DataView(img.buffer);
  dv.setUint32(0, 0x2001ffe0, true); dv.setUint32(4, BASE + 0x101, true);
  if (text) img.set(new TextEncoder().encode(text), 32);
  return img;
}

const stock = pack(image());
ok(readMad68Stock(stock).version === "1.01" && keptMad68Stock(stock), "a MAD68 HE Limited stock file is kept");
ok(!keptMad68Stock(null) && !keptMad68Stock(new Uint8Array(8)), "a missing or broken copy is not kept");
refused(() => readMad68Stock(pack(image(), { normal: [0x373b, 0x1053], boot: [0x373b, 0x201f] })), "another MadLions file is refused");
const soul = new Uint8Array(readFileSync(new URL("../firmware/Soul68HE-v2.19.bin", import.meta.url)));
ok(soulMad68Image(parseFirmware(soul).image), "the bundled Soul file names itself");
refused(() => readMad68Stock(soul), "the Soul file is not kept as stock");

const mem = new Map();
const ls = { getItem: (k) => mem.get(k) ?? null };
const b64 = (u8) => Buffer.from(u8).toString("base64");
ok(!savedCopy(ls, { vid: 0x373b, pid: 0x105c, box: "devs" }), "no copy: the wizard has not saved");
mem.set("soulhe-addkb-stock-373B-105C", JSON.stringify({ b64: b64(stock), sha256: "x" }));
ok(!savedCopy(ls, { vid: 0x373b, pid: 0x105c, box: "devs" }), "a learned copy alone is not the MAD68 way back");
mem.set("soulhe-stock-file-4188", b64(soul));
ok(!savedCopy(ls, { vid: 0x373b, pid: 0x105c, box: "devs" }), "a Soul file under the stock key is not a way back");
mem.set("soulhe-stock-file-4188", b64(stock));
ok(!!savedCopy(ls, { vid: 0x373b, pid: 0x105c, box: "devs" }), "a real stock copy lets the wizard go on");
mem.set("soulhe-cf-stock-1-4387", "{}");
ok(!!savedCopy(ls, { vid: 0x373b, pid: 0x1123, box: "devs" }), "a V2 MadLions copy is still found the old way");
