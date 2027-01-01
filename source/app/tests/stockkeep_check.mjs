// Family disk-only stock copies, and the MAD68 Soul-card stock download.
// usage: node stockkeep_check.mjs
import { readFileSync } from "node:fs";
import { BASE } from "../flasher.mjs";
import { familyStockFileOk, familyCopyKept, mad68KeepDownload } from "../stockkeep.mjs";
import { keptMad68Stock } from "../mad68stock.mjs";

const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };

function pack(image, { normal = [0x373b, 0x1057], boot = [0x373b, 0x2023] } = {}) {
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

const family = pack(image());
const other = pack(image(), { normal: [0x373b, 0x1053], boot: [0x373b, 0x201f] });
const soulFamily = pack(image("Soul V1 HE"));
const mad68 = pack(image(), { normal: [0x373b, 0x105c], boot: [0x373b, 0x2027] });
const soulMad68 = new Uint8Array(readFileSync(new URL("../firmware/Soul68HE-v2.19.bin", import.meta.url)));

ok(familyStockFileOk(family, 0x1057), "a family board's stock file is this board's copy");
ok(!familyStockFileOk(null, 0x1057) && !familyStockFileOk(other, 0x1057), "a missing file or another board is not this copy");
ok(!familyStockFileOk(soulFamily, 0x1057), "a Soul file is not the family stock copy");

ok(!familyCopyKept({ pid: 0x1057 }), "no copy anywhere: the family install stays off");
ok(familyCopyKept({ inProgram: family, pid: 0x1057 }), "the in-program family copy counts");
ok(familyCopyKept({ session: family, pid: 0x1057 }), "a Documents copy kept this session counts when the program had no room");
ok(familyCopyKept({ disk: family, pid: 0x1057 }), "the Documents copy read back after a reload counts");
ok(!familyCopyKept({ session: soulFamily, disk: other, pid: 0x1057 }), "a Soul file or another board on disk is not kept");
ok(familyCopyKept({ inProgram: soulFamily, session: family, pid: 0x1057 }),
  "a Soul file in the program does not hide a real stock copy kept on disk");

ok(keptMad68Stock(mad68) && !keptMad68Stock(soulMad68), "MAD68 still needs a stock file that reads as stock, not Soul");

const soulCard = { kind: "soul", vendorId: 0x1209, productId: 0x0001 };
const fromSoul = mad68KeepDownload(soulCard);
ok(fromSoul && fromSoul.vid === 0x373b && fromSoul.pid === 0x105c && fromSoul.boot === 0x2027,
  "a Soul card with no MadLions vid still asks MadLions for 373B:105C / 2027");
const ready = mad68KeepDownload({ kind: "stock", vid: 0x373b, pid: 0x105c, boot: 0x2027, name: "MADLIONS MAD68 HE Limited" });
ok(ready && ready.vid === 0x373b && ready.boot === 0x2027, "the ready MAD68 card keeps its own MadLions IDs");
ok(!mad68KeepDownload({ kind: "stock", vid: 0x373b, pid: 0x1057, boot: 0x2023 }), "a family card is not the MAD68 download");

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
ok(!page.includes("k.vid === 0x373b) keep.push"), "the keep actions do not require a MadLions vid on the card");
ok(page.includes("mad68KeepDownload") && page.includes("backupStock(from)"), "the MAD68 keep actions download with the stock IDs");
ok(page.includes("rememberFamilyStock") && page.includes("loadFamilyStock") && page.includes("familyCopyKept"),
  "family install and resume read the Documents copy as well as the in-program copy");
ok(page.includes("if (!inProgram) throw new Error(\"The stock firmware could not be kept on this PC"),
  "MAD68 keep still requires the in-program stock copy");

const draw = page.slice(page.indexOf("async function drawScan"), page.indexOf("const isMad68"));
ok(draw.includes("await loadFamilyStock(k.pid);\n  }\n  if (BOARD.generic && BOARD.stockPid && BOARD.stockPid !== 0x105c) await loadFamilyStock(BOARD.stockPid);\n  if (my !== scanTurn) return scanLast;\n  box.innerHTML = \"\";"),
  "family stock is read, then a newer scan can drop this one, before the device list is cleared");
const cardLoop = draw.indexOf('box.innerHTML = "";\n  for (const k of list)');
ok(cardLoop > 0 && !draw.slice(cardLoop).includes("await loadFamilyStock"),
  "the card loop does not wait on a stock read after the list is cleared");
ok(page.includes("familyStockBytes(BOARD.stockPid)"),
  "a running family Soul card uses the Documents copy for put-back and rebuild");
ok(page.includes("mad68StockKept()") && page.includes("keptMad68Stock(loadStockFile(0x105c))"),
  "MAD68 Install still needs the in-program stock copy");
