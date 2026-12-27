// Which Soul AT32 a keyboard runs, read from the running keyboard over USB
// (READ_MEMORY 0xE4), so the program knows whether the one it carries is newer.
//
//  - behind a maker's updater: the CRC in the "SOUL" image header, at the
//    vector table + 0x1E0 in every build (fw/include/soul_vendor.h);
//  - recovery-mode build: it has no header, so two pieces of its program.
// app/at32builds.mjs turns that number into a version.
import { AT32_BUILDS } from "./at32builds.mjs";
import { VENDOR, RY_APP } from "./casefree.mjs";
import { V2 } from "./flasher.mjs";

const HEADER_AT = 0x1e0;
const SAMPLES = [[0, 240], [0x8000, 240]];   // tools/gen_at32_builds.py has the same
const FLASH = 0x08000000;
const APP = { [VENDOR.madlions]: V2.base, [VENDOR.rongyuan]: RY_APP };
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const hex8 = (v) => v.toString(16).padStart(8, "0");

// zlib's CRC-32
function crc32(bytes) {
  let c = 0xffffffff;
  for (const x of bytes) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
}

// n bytes of the keyboard's flash. Throws when it won't be read.
export async function readFlash(kb, addr, n) {
  const out = new Uint8Array(n);
  for (let o = 0; o < n; o += 60) {
    const len = Math.min(60, n - o), a = addr + o;
    const r = await kb.cmd(0xe4, a & 255, (a >> 8) & 255, (a >> 16) & 255, a >>> 24, len);
    if (!r || r[0] !== 0xe4) throw new Error("The keyboard would not let its chip be read.");
    out.set(r.subarray(1, 1 + len), o);
  }
  return out;
}

const headerKey = (h, vendor) => (le32(h, 0) === 0x4c554f53 && le32(h, 12) === vendor ? `${vendor}:${hex8(le32(h, 8))}` : null);
const sampleKey = (parts) => `0:${hex8(crc32(parts.flatMap((p) => [...p])))}`;

// The build on the keyboard, and the build in a Soul AT32 file: the same key
// for the same build. null when it can't be told.
export async function buildOnKeyboard(kb, vendor) {
  try {
    if (vendor) return APP[vendor] ? headerKey(await readFlash(kb, APP[vendor] + HEADER_AT, 16), vendor) : null;
    const parts = [];
    for (const [off, n] of SAMPLES) parts.push(await readFlash(kb, FLASH + off, n));
    return sampleKey(parts);
  } catch { return null; }
}
export function buildOfFile(bytes, vendor) {
  if (vendor) return headerKey(bytes.subarray((vendor === VENDOR.rongyuan ? 0x200 : 0) + HEADER_AT), vendor);
  return sampleKey(SAMPLES.map(([off, n]) => bytes.subarray(off, off + n)));
}
export const buildVersion = (key) => (key && AT32_BUILDS[key]) || null;

// Whether the settings (not the key setup, which always does) survive an
// update from this version: true, "check" (the newest changes may be missing:
// the settings area got 2 KB shorter in 1.10) or false (they moved in 1.5).
// A version that can't be told: "check", never a promise.
export function settingsKept(vendor, from) {
  if (!vendor) return true;
  if (!from) return "check";
  return compareVersions(from, "1.5") < 0 ? false : compareVersions(from, "1.10") < 0 ? "check" : true;
}

// -1, 0, 1 for "1.9.1" against "1.13.0"
export function compareVersions(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}
