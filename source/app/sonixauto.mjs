// Sonix SN34F280: find the places Soul needs in ANY stock file of this
// firmware family, by the shape of the code, so a new keyboard or a new stock
// version needs no recipe written by hand.
//
// AULA, AJAZZ, Epomaker, Langtu, Red Square and Fantech all ship builds of one
// firmware. A recipe (tools/sonix_overlay.py RECIPES) is only a list of
// addresses in one exact build. autoRecipe() finds the same addresses in
// another build and says no unless every single one is found exactly once and
// they agree with each other:
//   hook      the main loop: bl A; bl B; b back to the start
//   table     key number -> key, read from the instruction that loads it; all
//             26 letters and Space must be in it once
//   key event the two bytes and the "held" bits the key code writes, found in
//             the press AND the release code, which must agree
//   emit      the report builder, whose own base must point at the same bytes
//   clock     the tick function, reached from the SysTick vector, and its
//             reader, which must use the same counter
//   memory    the start-up table must end exactly at the stack top, so RAM
//             above it and flash after the image are unused; no instruction
//             may load an address in the place Soul's code goes
// Soul's code is then moved there from the two builds in the overlay file
// (relocate), which must agree with each other word for word.
//
// Checked on the public AULA V1.52 file (it finds the hand-written recipe,
// number for number) and on broken copies of it. Not tried on a real keyboard.
import { checkImage, sha256hex, usbIdsInImage, decodeBL, IMAGE_SIZE, SonixRefused } from "./sonix.mjs";

const no = (m) => { throw new SonixRefused(`Soul could not find its way in this stock version (${m}). Nothing is changed: the plain update and the way back still work.`); };
const rd16 = (b, o) => b[o] | (b[o + 1] << 8);
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const RAM0 = 0x20000000, RAM_END = 0x20008000, CAVE = 0x1000, STATE = 0x200, HELD_BYTES = 0x20;

// "f04f ?? 4e4?": hex bytes, ? = any nibble
function shape(text) {
  return text.trim().split(/\s+/).map((t) => {
    let v = 0, m = 0;
    for (const c of t) { v <<= 4; m <<= 4; if (c !== "?") { v |= parseInt(c, 16); m |= 15; } }
    return [v, m];
  });
}
function hits(b, sh, from, to) {
  const out = [];
  for (let o = from; o + sh.length <= to; o += 2) {
    let i = 0;
    while (i < sh.length && (b[o + i] & sh[i][1]) === sh[i][0]) i++;
    if (i === sh.length) out.push(o);
  }
  return out;
}
const one = (list, what) => (list.length === 1 ? list[0] : no(list.length ? `more than one place looks like ${what}` : `no place looks like ${what}`));
// The word a PC-relative load at o reads: ldr rN,[pc,#x] (2 or 4 bytes), or null
function lit(b, o) {
  const h = rd16(b, o), base = (o + 4) & ~3;
  let at = null;
  if ((h & 0xf800) === 0x4800) at = base + (h & 255) * 4;
  else if (h === 0xf8df) at = base + (rd16(b, o + 2) & 0xfff);
  else if (h === 0xf85f) at = base - (rd16(b, o + 2) & 0xfff);
  return at !== null && !(at & 3) && at + 4 <= b.length ? rd32(b, at) : null;
}

// Keil's start-up table: { packed values -> RAM start } { zeros up to the stack top }
function layout(b, sp) {
  const found = [];
  for (let o = 0x200; o + 0x20 < 0x7d000; o += 4) {
    if (rd32(b, o + 4) !== RAM0 || rd32(b, o) !== o + 0x20) continue;
    const n1 = rd32(b, o + 8), end = rd32(b, o + 16), dst = rd32(b, o + 20), n2 = rd32(b, o + 24);
    if (dst === RAM0 + n1 && dst + n2 === sp && end > o + 0x20 && end < IMAGE_SIZE - 0x2000) found.push(end);
  }
  return one([...new Set(found)], "the start-up table");
}

const SH = {
  loop: shape("?? f? ?? f? ?? f? ?? f? fa e7"),
  // ldrb r3,[r6,#9]; ... ldr r2,=table; ldr r4,=event key; ldrb fp,[r2,r3]; strb fp,[r4]; ldr r2,=slots; ldrb ip,[r2,r3]
  route: shape("?? 4a ?? 4c 12 f8 03 b0 84 f8 00 b0 ?? 4a 12 f8 03 c0"),
  press: shape("96 2a ?? d3 df f8 ?? c? 77 5c 1c f8 00 30 3b 42 ?? d1 84 f8 00 b0 ?? 49 81 f8 00 90 3b 43 0c f8 00 30 01 25"),
  release: shape("96 2a ?? d8 ?? 4b 71 5c 1a 5c 0a 42 ?? d0 84 f8 00 b0 ?? 4d 85 f8 00 80 8a 43 1a 54 01 25"),
  emit: shape("2d e9 f0 5f ?? 4f ?? 4e 3a 46 38 79 12 7a a0 f1 e0 03 01 24 00 f0 07 01 07 f1 ?? 05 07 2b"),
  tick: shape("?? 48 41 68 02 78 11 44 41 60 70 47"),
  read: shape("?? 48 40 68 70 47"),
};

const LETTERS = Array.from({ length: 26 }, (_, i) => 4 + i);
const isKey = (v) => v === 0 || v === 1 || (v >= 4 && v <= 0xa4) || (v >= 0xa5 && v <= 0xe7) || v >= 0xf0;

// The start-up values, unpacked (Keil's __decompress1: a token, literals, then
// zeros or a copy from earlier). null when they do not come out right.
export function startValues(image) {
  const b = image, sp = rd32(b, 0);
  let end;
  try { end = layout(b, sp); } catch { return null; }
  let at = -1;
  for (let o = 0x200; o + 0x20 < end; o += 4) if (rd32(b, o + 4) === RAM0 && rd32(b, o) === o + 0x20 && rd32(b, o + 16) === end) { at = o; break; }
  if (at < 0) return null;
  const n = rd32(b, at + 8), out = new Uint8Array(n);
  let p = at + 0x20, q = 0;
  while (q < n) {
    if (p >= end) return null;
    const t = b[p++];
    let lits = t & 7 || b[p++], rest = t >> 4 || b[p++];
    while (--lits > 0) { if (q >= n || p >= end) return null; out[q++] = b[p++]; }
    if (t & 8) {
      const back = b[p++];
      if (!back || back > q) return null;
      for (rest += 2; rest > 0; rest--) { if (q >= n) return null; out[q] = out[q - back]; q++; }
    } else while (rest-- > 0) { if (q >= n) return null; q++; }
  }
  return end - p >= 0 && end - p < 4 ? out : null;
}
// The keyboard's USB IDs in the file: in plain sight, or in the packed start-up values
export function idsInFile(image) {
  const plain = usbIdsInImage(image);
  if (plain.length) return plain;
  const v = startValues(image);
  return v ? usbIdsInImage(v) : [];
}

// The addresses, or a SonixRefused that says which one was not clear
export function findPlaces(image) {
  const c = checkImage(image, "stock file");
  if (!c.ok) no(c.errors[0]);
  const b = c.bytes, sp = rd32(b, 0), reset = rd32(b, 4);
  const end = layout(b, sp);

  const hook = one(hits(b, SH.loop, 0x200, end).filter((o) => {
    const x = decodeBL(o, b.subarray(o, o + 4)), y = decodeBL(o + 4, b.subarray(o + 4, o + 8));
    return x !== null && y !== null && x >= 0x200 && x < end && y >= 0x200 && y < end && !(x & 1) && x !== y;
  }), "the main loop");
  const stockTarget = decodeBL(hook, b.subarray(hook, hook + 4));

  const route = one(hits(b, SH.route, 0x200, end), "the key code");
  const table = lit(b, route), key = lit(b, route + 2), slots = lit(b, route + 12);
  if (table === null || table < 0x200 || table + 126 > end || slots === null || slots >= table || table - slots > 0x100) no("the key table is not in the file");
  const tab = b.subarray(table, table + 126);
  if ([...LETTERS, 0x2c].some((k) => tab.filter((v) => v === k).length !== 1) || !tab.every(isKey)) no("the key table does not look like a keyboard");

  const near = [route, Math.min(route + 0x400, end)];
  const p = one(hits(b, SH.press, ...near), "the press code"), r = one(hits(b, SH.release, ...near), "the release code");
  const down = lit(b, p + 22), held = lit(b, p + 4);
  if (down !== lit(b, r + 18) || held !== lit(b, r + 4)) no("press and release do not agree");
  if (down !== key + 4) no("the key event is not where it should be");

  const emit = one(hits(b, SH.emit, 0x200, end), "the report builder");
  if (lit(b, emit + 4) !== key - 4) no("the report builder uses other memory than the key code");

  const tick = one(hits(b, SH.tick, 0x200, end), "the clock");
  const clock = lit(b, tick);
  const isr = rd32(b, 15 * 4);
  if (!(isr & 1) || isr >= end) no("the clock has no start address");
  let reach = (isr & ~1) === tick;
  for (let o = isr & ~1; !reach && o < (isr & ~1) + 0x20; o += 2) reach = decodeBL(o, b.subarray(o, o + 4)) === tick;
  if (!reach) no("the clock is not the one the chip calls");
  if (!hits(b, SH.read, 0x200, end).some((o) => lit(b, o) === clock)) no("nothing reads the clock");

  // Memory: every address is in the stock RAM, and none overlap
  const spots = [[key, 1], [down, 1], [held, HELD_BYTES], [clock + 4, 4]];
  for (const [a, n] of spots) if (!(a >= RAM0 && a + n <= sp)) no("an address is outside the keyboard's memory");
  for (const [a, n] of spots) for (const [x, m] of spots) if (a !== x && a < x + m && x < a + n) no("two addresses overlap");
  if ((clock + 4) & 3) no("the clock is not where it should be");
  const state = (sp + 15) & ~15;
  if (state + STATE > RAM_END) no("no free memory");
  const cave = (end + 0x7ff) & ~0x3ff;
  if (b.subarray(end, cave + CAVE).some((x) => x)) no("no empty place in the flash");
  for (let o = 0x200; o + 4 <= end; o += 2) {
    const v = lit(b, o);
    if (v === null) continue;
    if (v >= cave && v < cave + CAVE) no("the keyboard's own code uses the empty place in the flash");
    if (v >= state && v < state + STATE) no("the keyboard's own code uses the free memory");
  }
  const sanity = {};
  for (const k of [0x04, 0x07, 0x16, 0x1a, 0x2c]) sanity[tab.indexOf(k)] = k;
  return {
    sp, reset, end, cave: [cave, CAVE], hook: { at: hook, stockTarget },
    defaultMap: { at: table, len: 126, sanity }, ram: { state: [state, state + STATE] },
    stock: { timer: clock + 4, held, eventKey: key, eventDown: down, emit }, ids: idsInFile(b),
  };
}

//--------------------------------------------------------------------+
// Soul's code at another place, with other stock addresses. The overlay file
// holds the same code built twice; the words that differ are the addresses.
//--------------------------------------------------------------------+
const params = (r) => ({ base: r.cave[0], state: r.ram.state[0], timer: r.stock.timer, held: r.stock.held, eventKey: r.stock.eventKey, eventDown: r.stock.eventDown, emit: r.stock.emit, call: r.hook.stockTarget });
const ROOM = { base: CAVE, state: STATE, timer: 4, held: 16, eventKey: 1, eventDown: 1, emit: 2, call: 2 };

export function relocate(overlay, to) {
  const [A, B] = overlay.recipes.filter((r) => r.overlay?.bytes);
  if (!A || !B) no("the overlay file has no second build");
  const a = A.overlay.bytes, b = B.overlay.bytes, pa = params(A), pb = params(B), pt = params(to);
  if (a.length !== b.length || a.length > to.cave[1] || A.overlay.entry - pa.base !== B.overlay.entry - pb.base) no("the two builds differ");
  const out = a.slice(), used = new Set();
  for (let o = 0; o < a.length; o += 4) {
    if (o + 4 > a.length) { for (let i = o; i < a.length; i++) if (a[i] !== b[i]) no("the two builds differ"); break; }
    const x = rd32(a, o), y = rd32(b, o);
    if (x === y) { if (Object.entries(pa).some(([k, v]) => x >= v && x < v + ROOM[k])) no("the two builds share an address"); continue; }
    const fit = Object.keys(pa).filter((k) => x - pa[k] === y - pb[k] && x >= pa[k] && x - pa[k] < ROOM[k]);
    if (fit.length !== 1) no("the two builds differ");
    used.add(fit[0]);
    const v = (pt[fit[0]] + (x - pa[fit[0]])) >>> 0;
    for (let i = 0; i < 4; i++) out[o + i] = (v >>> (8 * i)) & 255;
  }
  for (const k of ["state", "timer", "held", "eventKey", "eventDown", "emit", "call"]) if (!used.has(k)) no(`the overlay does not use ${k}`);
  return { base: pt.base, entry: pt.base + (A.overlay.entry - pa.base), size: out.length, bytes: out };
}

// A whole recipe for this stock file, made now. `dev`: { vid, pid, name }
export async function autoRecipe(stock, overlay, dev) {
  const f = findPlaces(stock);
  if (!f.ids.length) no("the file does not name its keyboard");
  if (!f.ids.some((x) => x.vid === dev.vid && x.pid === dev.pid)) no("the file names another keyboard");
  const sha256 = await sha256hex(stock);
  const r = {
    id: `auto-${sha256.slice(0, 12)}`, auto: true, name: `${dev.name || "this keyboard"}, places found by Soul`, vid: dev.vid, pids: [dev.pid], sha256, size: IMAGE_SIZE,
    sp: f.sp, reset: f.reset, cave: f.cave, hook: f.hook, defaultMap: f.defaultMap, ram: f.ram, stock: f.stock,
  };
  const code = relocate(overlay, r);
  return { ...r, overlay: { ...code, sha256: await sha256hex(code.bytes) } };
}
