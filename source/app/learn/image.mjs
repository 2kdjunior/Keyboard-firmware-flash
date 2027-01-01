// The firmware image itself, for app/learn: is it a program, where does it
// start, is there a block of the maker's in front of it or a check number at
// its end, does it look encrypted or signed.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { entropy, fingerprint } from "../chipid.mjs";
import { evalSum, fnOf, getN, imageRules, putN } from "./sums.mjs";
import { LearnError } from "./trace.mjs";

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const HEAD_MAX = 0x1000;

// Where a program starts in b: { arch, at, reset, base } or null.
// base = the address of b[0] when the program says it.
export function findProgram(b, { base = null, deep = true, strict = false } = {}) {
  const lim = Math.min(b.length - 8, 0x10000);
  for (let at = 0; at <= lim; at += at < HEAD_MAX ? 4 : 0x100) {
    const sp = le32(b, at), reset = le32(b, at + 4);
    if (sp <= 0x20000000 || sp > 0x20100000 || sp & 3 || !(reset & 1)) continue;
    if (strict && at && !vectors(b, at, reset) && !(at % 0x100 === 0 && b.subarray(0, at).every((v) => v === 0xff))) continue;
    if (base != null && base >= 0x08000000) { if (reset >= base + at && reset < base + b.length) return { arch: "arm", at, reset, base }; continue; }
    const flash = reset >= 0x08000000 && reset < 0x08400000, low = reset > 0x40 && reset < 0x100000;
    if (!flash && !low) continue;
    // the program is linked somewhere at or under its first instruction, on a round address
    const link = guessLink(b, at, reset);
    if (link == null) continue;
    return { arch: "arm", at, reset, base: link - at };
  }
  for (const at of [0, 0x20, 0x40, 0x80, 0x100, 0x200, 0x400, 0x800, 0x1000, 0x2000, 0x3000, 0x4000, 0x8000]) {
    if (at + 8 > b.length) break;
    const w = le32(b, at), w2 = le32(b, at + 4);
    if ((w & 0xfff) === 0x06f) {                                     // jal x0
      let imm = (((w >>> 31) & 1) << 20) | (((w >>> 12) & 0xff) << 12) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1);
      if (imm & 0x100000) imm -= 0x200000;
      if (imm > 0 && at + imm < b.length) return { arch: "riscv", at, reset: null, base: null };
    }
    if ((w & 0xfff) === 0x197 && (w2 & 0xfffff) === 0x18193) return { arch: "riscv", at, reset: null, base: null };   // la gp
  }
  if (deep) {
    try { const f = fingerprint(b); if ((f.arch === "arm" || f.arch === "riscv") && f.confidence !== "low") return { arch: f.arch, at: 0, reset: null, base: f.base ?? null, chip: f.family || null }; } catch { /* no fingerprint */ }
  }
  return null;
}
// The program check learn and canCarry share. ARM needs the stack-pointer
// window (fingerprint alone is not a program). RISC-V may be named by the
// fingerprint when the start is a boot header, but filler is not a program.
export function findKnownProgram(b, { base = null } = {}) {
  const p = findProgram(b, { base, deep: false });
  if (p) return p;
  let f;
  try { f = fingerprint(b); } catch { return null; }
  if (f.arch !== "riscv" || filler(b)) return null;
  return { arch: "riscv", at: 0, reset: null, base: f.base ?? null, chip: f.family || null };
}
// Bytes that are not blank, and all the same value: a filled file, not code
function filler(b) {
  const body = [];
  for (let i = 0; i < b.length && body.length < 65536; i++) if (b[i] !== 0 && b[i] !== 0xff) body.push(b[i]);
  if (body.length < 64) return true;
  return entropy(Uint8Array.from(body)) < 1;
}
// the rest of the table: mostly empty places or handlers near the first instruction
function vectors(b, at, reset) {
  let good = 0, bad = 0;
  for (let i = 2; i < 16 && at + 4 * i + 4 <= b.length; i++) { const v = le32(b, at + 4 * i); if (v === 0 || v === 0xffffffff) continue; if ((v & 1) && Math.abs(v - reset) < 0x100000) good++; else bad++; }
  return good >= 3 && bad <= 3;
}
function guessLink(b, at, reset) {
  const low = [];
  for (let i = 1; i < 16; i++) { const v = le32(b, at + 4 * i); if ((v & 1) && v > 0x40 && Math.abs(v - reset) < b.length) low.push(v); }
  const min = Math.min(reset, ...low);
  for (const r of [0x4000, 0x1000, 0x800, 0x400, 0x200, 0x100]) {
    const a = Math.floor(min / r) * r;
    if (reset - a < b.length - at && min - a >= 0x40) return a;
  }
  return null;
}

export const randomLooking = (b) => b.length >= 2048 && entropy(b.subarray(0, Math.min(b.length, 131072))) > 7.85;

// A stretch of n bytes that looks like noise (a signature, a key)
export function noisy(b) {
  if (b.length < 32) return false;
  return entropy(b) > 0.9 * Math.log2(Math.min(b.length, 256));
}

// { arch, at, base, head, tail, signed }
export function studyImage(img, { base = null } = {}) {
  const prog = findKnownProgram(img, { base });
  const out = { arch: prog?.arch || null, at: prog?.at ?? null, base: base ?? prog?.base ?? null, reset: prog?.reset ?? null, head: null, tail: null, signed: null };
  if (!prog) return out;
  if (prog.at > 0 && prog.at <= HEAD_MAX) out.head = studyHead(img, prog.at);
  if (out.head?.noise >= 32) out.signed = "a block in front of the program that looks like a signature";
  // a check number at the very end
  const body = [["image", img.subarray(0, img.length - 4)], ["program", img.subarray(prog.at, img.length - 4)]];
  for (const [scope, b] of prog.at ? body : body.slice(0, 1)) {
    for (const r of imageRules()) {
      if (fnOf(r.fn).w !== 4) continue;
      const v = evalSum(r, b);
      for (const be of [false, true]) if (v && v === getN(img, img.length - 4, 4, be)) { out.tail = { ...r, w: 4, be, scope }; break; }
      if (out.tail) break;
    }
    if (out.tail) break;
  }
  // a signature after a blank stretch
  if (!out.tail) {
    let e = img.length;
    for (const n of [64, 72, 96, 128, 256, 384, 512]) {
      const a = e - n;
      if (a < 1024) break;
      const f = img[a - 1];
      if (f !== 0 && f !== 0xff) continue;
      let k = a; while (k > 0 && img[k - 1] === f) k--;
      if (a - k >= 16 && noisy(img.subarray(a, e))) { out.signed = `${n} bytes at the end of the file that look like a signature`; break; }
    }
  }
  return out;
}

// The maker's block in front of the program: which of its numbers follow from
// the program (length, check number)
function studyHead(img, at) {
  const prog = img.subarray(at), head = img.subarray(0, at);
  const fields = [], used = new Set();
  const nums = [["programSize", prog.length], ["imageSize", img.length], ["programEnd", null]];
  const put = (o, w, be, rule) => { for (let i = 0; i < w; i++) if (used.has(o + i)) return; for (let i = 0; i < w; i++) used.add(o + i); fields.push({ at: o, w, be, ...rule }); };
  const vals = [...imageRules()].filter((r) => fnOf(r.fn).w >= 2).map((r) => ({ r, w: fnOf(r.fn).w, v: evalSum(r, prog) }));
  for (let o = 0; o + 4 <= head.length; o += 2) for (const be of [false, true]) {
    const v = getN(head, o, 4, be);
    if (!v || v === 0xffffffff) continue;
    for (const [n, x] of nums) if (v === x && v > 255) put(o, 4, be, { num: n });
    for (const x of vals) if (x.w === 4 && x.v === v) put(o, 4, be, { sum: x.r });
  }
  if (!fields.some((f) => f.sum)) for (let o = 0; o + 2 <= head.length; o += 2) for (const be of [false, true]) {
    const v = getN(head, o, 2, be);
    if (!v || v === 0xffff || used.has(o)) continue;
    if (fields.length < 8) for (const x of vals) if (x.w === 2 && x.v === v && x.r.fn.startsWith("crc") && x.r.x !== 0xffff) { put(o, 2, be, { sum: x.r }); break; }
  }
  // the longest noisy stretch that is left
  let noise = 0;
  for (let i = 0; i < head.length;) {
    if (used.has(i) || head[i] === 0 || head[i] === 0xff) { i++; continue; }
    let z = i, gap = 0; while (z + gap < head.length && gap < 3) { if (used.has(z + gap)) break; if (head[z + gap] === 0 || head[z + gap] === 0xff) gap++; else { z += gap + 1; gap = 0; } }
    const s = head.subarray(i, z), printable = s.every((c) => c >= 0x20 && c < 0x7f);
    if (!printable && s.length >= 32 && noisy(s)) noise = Math.max(noise, s.length);
    i = z + 1;
  }
  return { size: at, fields, noise };
}

const headValue = (f, img, at) => (f.num === "programSize" ? img.length - at : f.num === "imageSize" ? img.length : evalSum(f.sum, img.subarray(at)));
export function headOk(info, img) {
  if (info.head) for (const f of info.head.fields) if (getN(img, f.at, f.w, f.be) !== headValue(f, img, info.at)) return false;
  if (info.tail) { const t = info.tail; if (getN(img, img.length - 4, 4, t.be) !== evalSum(t, t.scope === "program" ? img.subarray(info.at, img.length - 4) : img.subarray(0, img.length - 4))) return false; }
  return true;
}
export function fixHead(info, img) {
  if (info.tail) { const t = info.tail; putN(img, img.length - 4, 4, t.be, evalSum(t, t.scope === "program" ? img.subarray(info.at, img.length - 4) : img.subarray(0, img.length - 4))); }
  if (info.head) for (const f of info.head.fields) putN(img, f.at, f.w, f.be, headValue(f, img, info.at));
  return img;
}
// The image to send: the maker's own block (from this keyboard's stock image),
// then the program, then what the stock image had further on (marks a
// bootloader may look for stay where they were), or 0xFF.
export function wrapProgram(info, stock, program, { fill = "stock" } = {}) {
  const at = info.at || 0;
  if (at + program.length > stock.length) throw new LearnError(`The program is ${program.length} bytes; there is room for ${stock.length - at}.`, "size");
  const img = fill === "stock" ? stock.slice() : new Uint8Array(stock.length).fill(0xff);
  img.set(stock.subarray(0, at)); img.set(program, at);
  return fixHead(info, img);
}

export async function sha256(b) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", b);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
