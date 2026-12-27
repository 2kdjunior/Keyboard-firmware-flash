// Whole-chip copies made through the probe: names that carry the chip's
// unique ID, the checks a copy must pass before it is kept or put back, and
// what a copy's contents are (MadLions V1 layout, Artery boards).
import { describeDump } from "../dfu.mjs";

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

export async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// probe-<family>-<UID>-<KB>KB-<date>.bin: the UID is how a copy is matched to its chip
export function copyName(card, when = new Date()) {
  const d = when.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `probe-${card.family}-${card.uid}-${card.flashKB}KB-${d}.bin`;
}
export function parseCopyName(name) {
  const m = /^probe-(stf4|artery|gd32f3|n32g43|n32h48)-([0-9A-F]{24})-(\d+)KB-/.exec(String(name || ""));
  return m ? { family: m[1], uid: m[2], kb: +m[3] } : null;
}

// a vector table at off: SP in RAM, reset handler odd and inside flash
export function vectorsAt(img, off, base = 0x08000000) {
  if (off + 8 > img.length) return false;
  const sp = le32(img, off), reset = le32(img, off + 4);
  return sp >= 0x20000000 && sp <= 0x20040000 && (reset & 1) === 1 && reset >= base + off && reset < base + img.length;
}

// a USB device descriptor in the image with this VID:PID (18 bytes, type 1)
export function hasUsbId(img, vid, pid, from = 0) {
  for (let i = from; i + 12 <= img.length; i++)
    if (img[i] === 0x12 && img[i + 1] === 0x01 && img[i + 8] === (vid & 255) && img[i + 9] === vid >> 8 && img[i + 10] === (pid & 255) && img[i + 11] === pid >> 8) return true;
  return false;
}

// What a whole-chip copy holds
export function describeCopy(card, img) {
  if (img.every((b) => b === img[0])) return { kind: "empty", text: img[0] === 0xff ? "The chip's flash is empty (erased)." : "The chip sent only zeros: its memory is locked." };
  if (card.family === "stf4") {
    if (vectorsAt(img, 0) && vectorsAt(img, 0x20000)) return { kind: "madlions-v1", text: "A 128 KB bootloader with its program at 0x08020000 (the MadLions V1 layout)." };
    if (vectorsAt(img, 0) && findPrograms(img).length < 2) return { kind: "program", text: "A program starting at the beginning of flash." };
  }
  if (card.family === "artery") return describeDump(img);
  const at = findPrograms(img);
  return at.length ? { kind: "program", text: `A program at ${at.map((o) => "0x" + (0x08000000 + o).toString(16).padStart(8, "0")).join(" and at ")}.` } : { kind: "unknown", text: "Contents this program does not recognise." };
}

// Where programs start in a whole-chip copy: vector tables whose fault
// handlers point into flash too. The first at 0 is the maker's bootloader when
// there is a second one.
export function findPrograms(img, base = 0x08000000) {
  const out = [];
  for (let o = 0; o + 0x40 <= img.length && o <= 0x40000; o += 0x200) {
    if (!vectorsAt(img, o, base)) continue;
    let good = true;
    for (const i of [2, 3, 4, 5, 6]) { const v = le32(img, o + 4 * i); if (v && (!(v & 1) || v < base + o || v >= base + img.length)) good = false; }
    if (good && le32(img, o + 12)) out.push(o);
  }
  return out;
}

// Refuse a read that cannot be a real copy
export function checkRead(a, b) {
  if (!same(a, b)) throw new Error("Two reads of the chip came back different. Nothing was saved. Check the wires (short ones work best) and try again.");
  if (a.every((x) => x === 0xff)) throw new Error("The chip's flash reads as empty (all 0xFF). Nothing was saved: there is no stock firmware to keep.");
  if (a.every((x) => x === 0)) throw new Error("The chip sent only zeros: its memory is locked. Nothing was saved.");
}
