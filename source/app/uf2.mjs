// UF2 files: read them, make them, and check one against the maker's stock
// file. UF2 is the "copy a file to the drive the keyboard shows" update
// (Pulsar PCMK 2 HE shows a drive named PULSARUF2). Format: 512-byte blocks,
// magic 0x0A324655 / 0x9E5D5157 / 0x0AB16F30, a target address and up to 476
// data bytes each, flag 0x2000 = "family ID present" (github.com/microsoft/uf2,
// MIT; this file is our own code written from the format description).
//
// Why the stock check matters: a UF2 loader writes only blocks whose family ID
// matches its own, at the addresses the blocks name. If Soul's file uses the
// stock file's family ID and stays inside the address range the stock file
// covers, it cannot touch the loader, and copying the stock file back undoes
// it. That only holds if the loader really checks nothing more (no signature):
// not proven for any keyboard yet (docs/ODD-CHIPS.md, section 3).
//
// Nothing here writes to a keyboard.

export const UF2 = { magic0: 0x0a324655, magic1: 0x9e5d5157, magicEnd: 0x0ab16f30, flagNotMain: 0x1, flagFamily: 0x2000, flagMd5: 0x4000, flagExt: 0x8000 };

// Families Soul builds for, with their official UF2 IDs where one exists
// (microsoft/uf2 utils/uf2families.json). AT32F405 and GD32F4 have none: a
// loader on those chips would use its own; take it from the stock file.
export const UF2_SOUL_FAMILIES = {
  stm32f4: { id: 0x57755a57, name: "ST STM32F4xx" },
  stm32f407: { id: 0x6d0922fa, name: "ST STM32F407" },
  stm32f411xe: { id: 0x2dc309c5, name: "ST STM32F411xE" },
  stm32f411xc: { id: 0x06d1097b, name: "ST STM32F411xC" },
  at32f405: { id: null, name: "Artery AT32F405 (no official UF2 ID: use the stock file's)" },
  gd32f4: { id: null, name: "GigaDevice GD32F4 (no official UF2 ID: use the stock file's)" },
};

const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const put32 = (b, i, v) => { b[i] = v & 255; b[i + 1] = (v >>> 8) & 255; b[i + 2] = (v >>> 16) & 255; b[i + 3] = (v >>> 24) & 255; };

// bin: the program as it sits in flash from address base.
// familyId: 32-bit number (required: a loader drops blocks without the right one).
// payload: data bytes per block, 256 by default (what most loaders expect).
export function packUf2(bin, { base, familyId, payload = 256 } = {}) {
  const data = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
  if (!Number.isInteger(base) || base < 0 || base % 4) throw new Error("base must be a whole, 4-byte aligned address");
  if (!Number.isInteger(familyId) || familyId < 0 || familyId > 0xffffffff) throw new Error("a 32-bit family ID is required");
  if (!Number.isInteger(payload) || payload < 4 || payload > 476 || payload % 4) throw new Error("payload must be a multiple of 4, up to 476");
  if (!data.length) throw new Error("empty program");
  const n = Math.ceil(data.length / payload);
  const out = new Uint8Array(n * 512);
  for (let i = 0; i < n; i++) {
    const o = i * 512, chunk = data.subarray(i * payload, (i + 1) * payload);
    put32(out, o, UF2.magic0); put32(out, o + 4, UF2.magic1);
    put32(out, o + 8, UF2.flagFamily);
    put32(out, o + 12, (base + i * payload) >>> 0);
    put32(out, o + 16, payload);                 // the last block is padded with zeros to the full payload
    put32(out, o + 20, i); put32(out, o + 24, n);
    put32(out, o + 28, familyId >>> 0);
    out.set(chunk, o + 32);
    put32(out, o + 508, UF2.magicEnd);
  }
  return out;
}

// Reads every block. Returns blocks, family IDs, the address ranges written
// and any problems found (bad magic, gaps in numbering, mixed families...).
export function readUf2(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const problems = [], blocks = [];
  if (!b.length || b.length % 512) problems.push(`size ${b.length} is not a whole number of 512-byte blocks`);
  const families = new Set();
  let total = null;
  for (let o = 0; o + 512 <= b.length; o += 512) {
    if (le32(b, o) !== UF2.magic0 || le32(b, o + 4) !== UF2.magic1 || le32(b, o + 508) !== UF2.magicEnd) { problems.push(`block at byte ${o} has bad magic`); continue; }
    const flags = le32(b, o + 8), addr = le32(b, o + 12), size = le32(b, o + 16), no = le32(b, o + 20), count = le32(b, o + 24), fam = le32(b, o + 28);
    if (size > 476) { problems.push(`block ${no} claims ${size} data bytes`); continue; }
    if (flags & UF2.flagNotMain) continue;       // not for the main flash
    if (flags & UF2.flagFamily) families.add(fam);
    if (total == null) total = count; else if (count !== total) problems.push(`block ${no} says ${count} blocks, the first said ${total}`);
    blocks.push({ no, addr, size, flags, family: flags & UF2.flagFamily ? fam : null, data: b.subarray(o + 32, o + 32 + size) });
  }
  if (!blocks.length) problems.push("no usable blocks");
  if (families.size > 1) problems.push(`more than one family ID: ${[...families].map((f) => "0x" + f.toString(16)).join(", ")}`);
  if (blocks.some((x) => x.family == null)) problems.push("some blocks have no family ID");
  const seen = new Set(blocks.map((x) => x.no));
  if (total != null && seen.size !== total) problems.push(`${seen.size} of ${total} blocks present`);
  const sorted = [...blocks].sort((a, c) => a.addr - c.addr);
  const ranges = [];
  for (const x of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && x.addr <= last.end) last.end = Math.max(last.end, x.addr + x.size);
    else ranges.push({ start: x.addr, end: x.addr + x.size });
  }
  const familyId = families.size === 1 ? [...families][0] : null;
  return { ok: !problems.length, problems, blocks, familyId, ranges, start: ranges[0]?.start ?? null, end: ranges.length ? ranges[ranges.length - 1].end : null };
}

// Back to a flat program (gaps filled with 0xFF)
export function unpackUf2(bytes) {
  const r = readUf2(bytes);
  if (r.start == null) return null;
  const img = new Uint8Array(r.end - r.start).fill(0xff);
  for (const x of r.blocks) img.set(x.data, x.addr - r.start);
  return { base: r.start, data: img, familyId: r.familyId };
}

// The program should be linked for the address it is put at: its reset vector
// (word 1 of a Cortex-M start table) must point inside it.
export function linkedFor(bin, base) {
  const d = bin instanceof Uint8Array ? bin : new Uint8Array(bin);
  if (d.length < 8) return false;
  const sp = le32(d, 0), reset = le32(d, 4);
  return sp >= 0x20000000 && sp < 0x30000000 && (reset & 1) === 1 && reset - 1 >= base && reset - 1 < base + d.length;
}

// Is Soul's UF2 safe to copy onto a board whose stock file is stock?
// Same single family ID, every block inside the range the stock file writes.
export function checkAgainstStock(mine, stock) {
  const a = readUf2(mine), s = readUf2(stock);
  const problems = [];
  if (!s.ok) problems.push(...s.problems.map((p) => `stock file: ${p}`));
  if (!a.ok) problems.push(...a.problems.map((p) => `Soul file: ${p}`));
  if (a.familyId == null || s.familyId == null || a.familyId !== s.familyId)
    problems.push(`family ID ${a.familyId == null ? "missing" : "0x" + a.familyId.toString(16)} does not match the stock file's ${s.familyId == null ? "(missing)" : "0x" + s.familyId.toString(16)}`);
  if (s.start != null && a.start != null && (a.start < s.start || a.end > s.end))
    problems.push(`writes 0x${a.start.toString(16)}..0x${a.end.toString(16)}, outside the stock file's 0x${s.start.toString(16)}..0x${s.end.toString(16)} (could reach the maker's loader or settings)`);
  return { ok: !problems.length, problems, familyId: s.familyId, stockRange: [s.start, s.end], mineRange: [a.start, a.end] };
}
