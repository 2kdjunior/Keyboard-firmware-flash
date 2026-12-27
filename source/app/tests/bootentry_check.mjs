// How stock restarts into the maker's updater: app/bootentry.mjs against our
// own small samples, Soul's own images (which use the makers' ways) and, where
// they are on this machine, two real stock files (never committed).
//   node app/tests/bootentry_check.mjs
import fs from "fs";
import assert from "assert";
import { findBootEntry, KINDS, kindCode } from "../bootentry.mjs";

const here = new URL(".", import.meta.url).pathname;
const fx = JSON.parse(fs.readFileSync(here + "fixtures/bootentry_samples.json"));
const sample = (n) => { const b = Buffer.from(fx.bins[n], "base64"), o = new Uint8Array(1024).fill(0xff); o.set(b); return o; };
const hex = (r) => r && { kind: r.kind, addr: "0x" + r.addr.toString(16), value: "0x" + r.value.toString(16), width: r.width };
let n = 0;
const is = (what, r, want) => { assert.deepStrictEqual(hex(r), want, what); n++; console.log("ok", what); };

is("magic word in RAM", findBootEntry(sample(1), 0x08008000), { kind: "ram", addr: "0x2000bff0", value: "0xdeadbeef", width: 4 });
is("backup register through a function", findBootEntry(sample(2), 0x08008000), { kind: "backup", addr: "0x40006c04", value: "0x424c", width: 2 });
is("flash flag written as two half-words", findBootEntry(sample(3), 0x08008000), { kind: "flash", addr: "0x801fc00", value: "0x5aa5f00f", width: 4 });
is("page erased before the restart", findBootEntry(sample(4), 0x08008000), { kind: "erase", addr: "0x8007800", value: "0x0", width: 4 });
is("jump to the chip's ROM", findBootEntry(sample(5), 0x08008000), { kind: "jump", addr: "0x1ffff000", value: "0x0", width: 4 });
is("a plain restart is not a way back", findBootEntry(sample(6), 0x08008000), null);
is("no program at all", findBootEntry(new Uint8Array(70000).fill(0x5a), 0x08008000), null);

// Another magic word must come out as itself; without the restart, nothing
{
  const b = sample(1), dv = new DataView(b.buffer);
  let hit = 0;
  for (let o = 0; o < 1020; o += 2) if (dv.getUint32(o, true) === 0xdeadbeef) { dv.setUint32(o, 0x1234abcd, true); hit++; }
  if (hit) is("another word", findBootEntry(b, 0x08008000), { kind: "ram", addr: "0x2000bff0", value: "0x1234abcd", width: 4 });
  const c = sample(1), dc = new DataView(c.buffer);
  let gone = 0;
  for (let o = 0; o < 1020; o += 2) if (dc.getUint32(o, true) === 0x05fa0004) { dc.setUint32(o, 0x05fa0000, true); gone++; }
  assert(gone, "the sample has a restart");
  is("a write with no restart after it", findBootEntry(c, 0x08008000), null);
}
assert.equal(kindCode({ kind: "backup", width: 2 }), KINDS.backup | 0x200);

const fw = here + "../firmware/";
for (const [f, base, want] of [
  ["soul-at32/Soul-AT32-ML2-v1.18.1.bin", 0x08010000, { kind: "ram", addr: "0x20017ffc", value: "0x96969696", width: 4 }],
  ["soul-at32/Soul-AT32-RY-v1.18.1.bin", 0x08005000, { kind: "flash", addr: "0x8004800", value: "0x55aa55aa", width: 4 }],
  ["nuphy/Soul-NuPhy-Air75HE-v2.15.bin", 0x08005000, { kind: "erase", addr: "0x8020800", value: "0x0", width: 4 }],
  ["wooting/Soul-Wooting-60HEplus-v2.15.bin", 0x08007000, { kind: "backup", addr: "0x40006c04", value: "0x504", width: 2 }],
  ["wooting/Soul-Wooting-80HE-v2.15.bin", 0x08008000, { kind: "backup", addr: "0x40002850", value: "0x504", width: 4 }],
]) {
  if (!fs.existsSync(fw + f)) { console.log("skip", f); continue; }
  is(f, findBootEntry(new Uint8Array(fs.readFileSync(fw + f)), base), want);
}

// Real stock: MAD Light 60 HE restarts, the MAD 68 HE jumps
const real = "/mnt/project-files/madlions-68he/";
for (const [f, base, want] of [
  ["mad-light-60/MAD-Light-60-HE-10F6-stock-v1.03.bin", 0x08010000, { kind: "ram", addr: "0x20017ffc", value: "0x96969696", width: 4 }],
  ["stock-backup/MAD68HE-Limited-105C-stock-v1.01.bin", 0x08020000, { kind: "ram", addr: "0x2001fffc", value: "0x96969696", width: 4 }],
]) {
  let b;
  try { b = fs.readFileSync(real + f); } catch { console.log("skip", f); continue; }
  is("real stock: " + f.split("/").pop(), findBootEntry(new Uint8Array(b).slice(14), base), want);
}
console.log(`${n} checks passed`);
