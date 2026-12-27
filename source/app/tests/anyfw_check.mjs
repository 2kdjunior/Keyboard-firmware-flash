// One Soul image per chip, for any start address: app/anyfw.mjs.
//   node app/tests/anyfw_check.mjs
// Every image in app/firmware/any was linked for real at other addresses by
// build.py, which left the SHA-256 of those files in the .json: the program's
// result must be the same file.
import fs from "fs";
import assert from "assert";
import { createHash } from "crypto";
import { CHIPS, crcWords, finishImage, listChips, loadImage, moveImage, readWrapper, setReader, soulFor, unpackRelocs } from "../anyfw.mjs";
import { parseFirmware, V2 } from "../flasher.mjs";

const here = new URL(".", import.meta.url);
const sha = (b) => createHash("sha256").update(b).digest("hex");
let n = 0;
const ok = (what, x) => { assert(x, what); n++; console.log("ok", what); };
const u32 = (b, o) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);

// 1. Moved by the program = linked by the compiler
for (const { chip, starts } of listChips()) {
  if (starts !== "any") continue;
  for (const small of [false, true]) {
  const { info, bytes } = await loadImage(chip, { small });
  assert(info.proof.length >= 3, chip + " has proof addresses");
  ok(`${chip}${small ? " small" : ""}: the bundled file is the one the .json is about`, sha(bytes) === info.sha256);
  for (const p of info.proof) {
    const pages = Number(p.pages), img = finishImage(moveImage(bytes, info, Number(p.app), pages), info, { pages });
    ok(`${chip}${small ? " small" : ""} at ${p.app}, settings at ${p.pages}: same file as a real link`, sha(img) === p.sha256);
  }
  // One address left out of the table must show
  const less = { ...info, relocs: { ...info.relocs } };
  const list = unpackRelocs(info.relocs.app), p = info.proof[0];
  const bad = moveImage(bytes, info, Number(p.app), Number(p.pages));
  new DataView(bad.buffer).setUint32(list[40], u32(bytes, list[40]), true);
  ok(`${chip}: one word not moved is noticed`, sha(finishImage(bad, less, { pages: Number(p.pages) })) !== p.sha256);
  if (small) ok(`${chip}: the small one is smaller`, bytes.length < (await loadImage(chip)).bytes.length && info.size <= 65536);
  }
}

// 2. A made-up stock program: our own sample code, moved nowhere (0x08008000)
const fx = JSON.parse(fs.readFileSync(new URL("fixtures/bootentry_samples.json", here)));
const sample = (k, size = 0x8000) => { const b = Buffer.from(fx.bins[k], "base64"), o = new Uint8Array(size).fill(0xff); o.set(b); return o; };
const at = { chip: "AT32F405RCT7", appOrigin: 0x08008000, flashKB: 256, ramKB: 96 };
{
  const r = await soulFor({ ...at, stock: sample(1) });
  ok("an ordinary stock program gives a file", r.ok && r.back === "maker" && r.bytes.length === r.image.length);
  const { info } = await loadImage("at32f405");
  ok("its first word is a stack, its second starts at the address", u32(r.image, 0) >>> 16 === 0x2000 + (u32(r.image, 0) >>> 16 & 0xf) && u32(r.image, 4) >= 0x08008000 && u32(r.image, 4) < 0x08008000 + r.image.length);
  ok("the way back is in the image", u32(r.image, info.cfg_at + 40) === 0x401 && u32(r.image, info.cfg_at + 44) === 0x2000bff0 && u32(r.image, info.cfg_at + 48) === 0xdeadbeef);
  ok("the settings start after the program, on a page, inside the flash", r.pages.start >= 0x08008000 + r.image.length && r.pages.start % 2048 === 0 && r.pages.end <= 0x08040000);
  const z = r.image.slice(); const len = u32(z, info.image_at + 4), crc = u32(z, info.image_at + 8);
  new DataView(z.buffer).setUint32(info.image_at + 4, 0, true); new DataView(z.buffer).setUint32(info.image_at + 8, 0, true);
  ok("length and check in the header are right", len === z.length && crcWords(z) === crc);
}
{
  const a = await soulFor({ ...at, stock: sample(6) });
  ok("no way back found: refused, with what the last resort means", !a.ok && a.need === "selfErase" && a.notes.length === 1);
  const b = await soulFor({ ...at, stock: sample(6), selfErase: true });
  ok("only on the owner's word: the last resort, said in the notes", b.ok && b.back === "self" && b.notes.some((x) => /not proven/.test(x)));
}
// The stock program names an address past itself: its settings. Kept free
{
  const s = sample(1), v = new DataView(s.buffer);
  const plain = await soulFor({ ...at, stock: s });
  v.setUint32(0x7000, plain.pages.start + 0x1800, true);
  const r = await soulFor({ ...at, stock: s });
  ok("Soul's settings keep off the stock settings", r.ok && (r.pages.end <= plain.pages.start + 0x1800 || r.pages.start > plain.pages.start + 0x1800));
}
// A MadLions kind of file: 14 bytes in front (length big end first), a sum behind
{
  const prog = sample(1), stock = new Uint8Array(14 + prog.length + 4), v = new DataView(stock.buffer);
  stock.set([0x37, 0x3b, 0x10, 0xf6, 0x37, 0x3b, 0x20, 0x85, 1, 3]);
  v.setUint32(10, prog.length); stock.set(prog, 14);
  let sum = 0; for (const x of prog) sum += x;
  v.setUint32(14 + prog.length, (0x55555555 - sum) >>> 0);
  ok("the length and the check are found", readWrapper(stock, 14).length >= 2);
  const r = await soulFor({ ...at, stock: { bytes: stock, base: 0x08008000 - 14 } });
  ok("a wrapped stock file gives a wrapped Soul file", r.ok && r.bytes.length === r.image.length + 18);
  const p = parseFirmware(r.bytes, { base: 0x08008000, max: V2.max });
  ok("the MadLions updater code of Soul HE takes it", sha(p.image) === sha(r.image) && p.normal[1] === 0x10f6);
  stock[14 + prog.length] ^= 1;
  const w = await soulFor({ ...at, stock: { bytes: stock, base: 0x08008000 - 14 } });
  ok("a check it does not know: refused", !w.ok && /does not know/.test(w.why));
}
// Refusals
for (const [what, o, re] of [
  ["a chip there is no Soul for", { ...at, chip: "BK3633" }, /no Soul for this chip/],
  ["too little flash", { ...at, flashKB: 96, stock: sample(1, 0x4000) }, /does not fit/],
  ["too little memory", { ...at, ramKB: 64, stock: sample(1) }, /memory/],
  ["a start address the chip cannot use", { ...at, appOrigin: 0x08008100, stock: sample(1) }, /multiple/],
  ["outside the flash", { ...at, appOrigin: 0x08080000, stock: sample(1) }, /not in this chip/],
  ["a wrong start address", { ...at, appOrigin: 0x0800a000, stock: { bytes: sample(1), base: 0x08008000 } }, /no program/],
  ["an encrypted file", { ...at, stock: new Uint8Array(0x8000).map((_, i) => (i * 73 + (i >> 5)) & 255) }, /encrypted/],
  ["no stock for the updater", at, /stock firmware first/],
  ["a way back that erases the bootloader", { ...at, stock: sample(4) }, /bootloader/],
]) {
  const r = await soulFor(o);
  ok("refused: " + what, !r.ok && r.bytes === null && re.test(r.why));
}
// The biggest Soul that fits, and what is said about the small one
{
  const kb = (n) => n * 1024, at0 = { ...at, flashKB: 256 }, longer = (most) => ({ most, sizeFor: (n) => Math.ceil(n / 1024) * 1024 });
  const big = await soulFor({ ...at0, stock: sample(1, kb(140)), room: longer(kb(140)) });
  ok("a long stock firmware: the full Soul", big.ok && !big.small && !big.notes.some((x) => /small Soul/.test(x)));
  const mid = await soulFor({ ...at0, stock: sample(1, kb(66)), room: longer(kb(66)) });
  ok("a short one: the small Soul, and what it leaves out in one line", mid.ok && mid.small && mid.notes.filter((x) => /small Soul/.test(x)).length === 1 && /gamepad/.test(mid.notes[0]) && mid.bytes.length <= kb(66));
  const none = await soulFor({ ...at0, stock: sample(1, kb(48)), room: longer(kb(48)) });
  ok("too short for both: refused, with the two numbers", !none.ok && !none.bytes && /^Even the small Soul .*64 KB.*48 KB/.test(none.why));
  const up = await soulFor({ ...at0, stock: sample(1, kb(48)), room: longer(kb(200)) });
  ok("its updater takes longer files: the full Soul, in a length it takes", up.ok && !up.small && up.bytes.length % 1024 === 0 && up.bytes.length > kb(48) && up.pages.start >= up.base + up.bytes.length);
  const z = sample(1, kb(48)); new DataView(z.buffer).setUint32(4, u32(z, 4) - 0x8000, true);
  const zero = await soulFor({ ...at0, appOrigin: 0x08000000, stock: { bytes: z, base: 0x08000000 }, room: longer(kb(200)) });
  ok("never past the maker's firmware when the bootloader may be behind it", !zero.ok && /very start of the chip/.test(zero.why));
  ok("not told how long a file may be: the small one when only that is no longer than stock", (await soulFor({ ...at0, stock: sample(1, kb(66)) })).small === true);
  // Flash nobody read the size of
  const s = sample(1, kb(90)), v = new DataView(s.buffer);
  const a = await soulFor({ ...at, flashKB: 0, stock: s, room: longer(kb(200)) });
  ok("AT32F405 of unknown size: 128 KB, so the small Soul", a.ok && a.small && a.flashKB === 128 && a.pages.end <= 0x08020000);
  v.setUint16(kb(80), 0x4800, true); v.setUint32(kb(80) + 4, 0x08031000, true);
  const c = await soulFor({ ...at, flashKB: 0, stock: s, room: longer(kb(200)) });
  ok("its code uses a page above 128 KB: 256 KB, so the full Soul", c.ok && !c.small && c.flashKB === 256 && !(c.pages.start <= 0x08031000 && c.pages.end > 0x08031000));
}
// The chip's own ROM loader
{
  const r = await soulFor({ chip: "at32f405", appOrigin: 0x08000000, flashKB: 256, ramKB: 96, route: "rom" });
  ok("through the ROM loader: whole flash, back through the ROM", r.ok && r.back === "rom" && r.ways[0].kind === "jump");
}
// A damaged bundled file is noticed
setReader(async (p) => { const b = new Uint8Array(fs.readFileSync(new URL("../" + p, here))); return p.endsWith(".bin") ? b.subarray(0, b.length - 4) : b; });
await assert.rejects(loadImage("at32f405"), /damaged/);
setReader(null);
// Words people read: no long dashes
ok("no long dashes in the texts", !/[\u2013\u2014]/.test(fs.readFileSync(new URL("../anyfw.mjs", here), "utf8")));
// 5. Chips with one file per start address
const fixed = JSON.parse(fs.readFileSync(new URL("../firmware/any/fixed.json", here)));
for (const [id, c] of Object.entries(CHIPS)) if (c.starts !== "any") {
  const files = Object.entries(fixed).filter(([, f]) => f.chip === id);
  ok(`${id}: a file for each start address it promises, and no other`, String([...new Set(files.map(([, f]) => Number(f.app)))].sort((a, b) => a - b)) === String(c.starts));
  for (const app of c.starts) {
    const r = await soulFor({ chip: id, appOrigin: app, route: app % 0x08000000 ? "updater" : "rom" });
    ok(`${id} at 0x${app.toString(16)}: the file build.py made`, r.ok && sha(r.bytes) === fixed[r.keyboard].sha256 && r.notes.length === 2);
  }
  const no = await soulFor({ chip: id, appOrigin: c.starts[0] + 0x1000 });
  ok(`${id} anywhere else: refused`, !no.ok && /only starts at/.test(no.why));
}
{
  const big = await soulFor({ chip: "CH32V307VCT6", appOrigin: 0, route: "rom", ramKB: 96 }), small = await soulFor({ chip: "ch32v303", appOrigin: 0, route: "rom", ramKB: 64 });
  ok("CH32V: the build its memory has room for", big.keyboard === "soul-ch32v-96k" && small.keyboard === "soul-ch32v" && !(await soulFor({ chip: "ch32v303", appOrigin: 0, route: "rom", ramKB: 32 })).ok);
}
console.log(`${n} checks passed`);
