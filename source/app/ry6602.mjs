// RongYuan "RY6602" boards (a WCH CH584M with RongYuan's name printed on it)
// through RongYuan's own boot: RESEARCH ONLY.
//
// STATUS: NOT OFFERED. RY6602_OFFERED below is false, the catalogue rows are
// "research" (app/routes_ry6602.mjs), and flashRy6602() refuses unless a test
// passes { research: true }. What is missing before it can be offered:
//   1. Soul CH58x (fw/keyboards/soul-ch58x) has been built and checked in an
//      emulator only. It has never run on a CH584, so its clocks, its USB
//      driver (written for this port) and its flash writing are unproven.
//   2. No Hall-effect RY6602 board's wiring has been seen (the proof board,
//      the Epomaker TH80 V2, is mechanical).
//   3. The "ry6609" boards (8000 Hz) most likely use a CH585's high-speed USB
//      (not in Soul CH58x), and their boot's chip label is not known.
//
// What is known, and from where (public; facts only, no code copied):
//  - tapir/epomaker-th80-v2-patches (no licence given): re/FINDINGS.md,
//    tools/flash_boot.py, tools/enter_boot.py, and its vendor image
//    firmware/3720_v107.bin (COOLKILLER CK75SE v1.07), read as data.
//    * App mode (interface 2, usage page 0xFFFF usage 2): 64-byte feature
//      reports, report ID 0, byte 7 = ~(byte0 + ... + byte6). `8F` answers
//      `8F <dev_id u32 LE> 00 00 <minor> <major>`; `7F 55 AA 55 AA` writes
//      0x55AA55AA at flash 0x4000 (the board id at 0x4004) and restarts
//      into the boot.
//    * The boot (flash 0x0000-0x4FFF, USB 3151:5057 "USB Keyboard Boot",
//      usage page 0xFF01): it erases 0x5000-0x5FFFF as soon as it starts in
//      update mode. Then init `BA C0 cntLo cntHi len0 len1 len2`, cnt x
//      64-byte chunks of the program (zero padded), verify
//      `BA C2 cntLo cntHi sum(u32 LE) len(u32 LE)` (sum = byte sum of the
//      program). Replies `AB C0` and `AB C2 .. .. <byte 4>`: 55 written and
//      read back, AA sum wrong, BB chip label wrong, CC read-back error. Only
//      after a good verify does it clear the flag page and restart; until
//      then every power-up comes back to the boot. No read command, no exit
//      command; `BA FF` writes 4 bytes at 0x4004 (Soul HE never sends it).
//    * It starts the program at 0x5000 only if the 16 bytes at 0x5300 read
//      "CH584M 1KKB 1M  "; nothing else is checked (no signature). A
//      patched firmware runs on a TH80 V2 this way.
//  - The chip's read-out is locked and the boot cannot read, so a stock
//    program cannot be saved from the keyboard. The way back is the maker's
//    file from RongYuan's server (app/rypackage.mjs reads those packages).
//
// What this file never does: send anything to a keyboard unless the maker's
// stock program for it is loaded and checked first (the boot erases the
// keyboard's program on entry, and that file is the only way back); send any
// boot command other than BA C0, the data chunks and BA C2; send `BA FF`;
// send more than the boot's area (0x5000-0x5FFFF); send a program whose
// chip label differs from the stock program's.
//
// Soul's own pages (wiring block, SOULWIRE, settings) sit at the top of the
// boot's area (0x54000-0x5FFFF), which the boot erases before every write.
// So an update read them first (Soul's read-memory command) and sends them
// back inside the new program (soulPayload).
//
// Built and checked in host tests against a pretend keyboard
// (app/fake_ry6602.mjs). Untested on hardware.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { ryBootPlan, ryCh58xImage, RY_BOOT_VERIFY } from "./oddchips.mjs";
import { ryFrame, ryEnterUpdater } from "./casefree.mjs";
import { ryPlatform } from "./ry_platforms.mjs";

export const RY6602_OFFERED = false;
export const RY_VID = 0x3151;
export const RY6602_BOOT = { vendorId: 0x3151, productId: 0x5057, usagePage: 0xff01 };
export const RY6602_APP_USAGE = { usagePage: 0xffff, usage: 2 };
export const isRy6602Boot = (d) => !!d && d.vendorId === RY6602_BOOT.vendorId && d.productId === RY6602_BOOT.productId;

export const FLAG_PAGE = 0x4000;
export const APP_BASE = 0x5000;
export const APP_END = 0x60000;               // the boot erases 0x5000 .. 0x5FFFF
export const APP_MAX = APP_END - APP_BASE;    // 0x5B000
export const LABEL_AT = 0x300;                // in the program (flash 0x5300)
export const LABEL_CH584 = "CH584M 1KKB 1M  ";
export const INFO_AT = 0x1a0;                 // Soul's "SOULCH58" block
export const READ_MEMORY = 0xe4;              // Soul: u32 address, u8 length
export const SOUL_LEAVE = 0xd7;               // Soul AT32 universal: leave (0 update, 1 to stock)
export const TIMEOUT = { reply: 1500, verify: 4000 };

const hex = (v, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const latin = (b) => String.fromCharCode(...b);
const u8 = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

//--------------------------------------------------------------------+
// CRC-32 (zlib), for Soul's info block
//--------------------------------------------------------------------+
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

//--------------------------------------------------------------------+
// Images
//--------------------------------------------------------------------+

// The program part (from flash 0x5000) of a whole-flash or program-only file
export function programOf(bytes) {
  const b = u8(bytes);
  const r = ryCh58xImage(b);
  if (!r) return null;
  return { program: b.subarray(r.appAt), label: r.tag, chip: r.chip, whole: r.appAt === APP_BASE, devId: r.devId ?? null };
}

// Soul CH58x image: { ok, errors, size, own, end, label, ramKb, offer, crc }
export function soulInfo(bytes) {
  const b = u8(bytes);
  const errors = [];
  const out = { ok: false, errors, size: b.length };
  if (b.length < LABEL_AT + 16 || latin(b.subarray(INFO_AT, INFO_AT + 8)) !== "SOULCH58") {
    errors.push("This is not a Soul CH58x build (no SOULCH58 block at 0x51A0).");
    return out;
  }
  const flags = b[INFO_AT + 9];
  Object.assign(out, {
    version: b[INFO_AT + 8], ramKb: b[INFO_AT + 10] | (b[INFO_AT + 11] << 8), origin: le32(b, INFO_AT + 12),
    imageSize: le32(b, INFO_AT + 16), crc: le32(b, INFO_AT + 20), own: le32(b, INFO_AT + 24), end: le32(b, INFO_AT + 28),
    offer: !!(flags & 0x04), label: latin(b.subarray(LABEL_AT, LABEL_AT + 16)),
  });
  if (!(flags & 0x02)) errors.push("This Soul build is not for RongYuan's boot.");
  if (out.origin !== APP_BASE) errors.push(`It is built for 0x${hex(out.origin, 5)}, not for RongYuan's 0x05000.`);
  if (out.imageSize !== b.length) errors.push(`Its info block says ${out.imageSize} bytes, the file has ${b.length}.`);
  if (out.end !== APP_END || out.own <= APP_BASE || out.own >= APP_END || out.own % 4096) errors.push("Its own pages are not inside RongYuan's area.");
  if (APP_BASE + b.length > out.own) errors.push("The program runs into Soul's own pages.");
  if ((le32(b, 0) & 0x7f) !== 0x6f) errors.push("It does not start with a jump (what RongYuan's boot runs at 0x5000).");
  if (le32(b, 0x14) !== 0xf3f9bda9) errors.push("WCH's vector-table word is not at 0x5014.");
  const z = b.slice();
  z.set([0, 0, 0, 0], INFO_AT + 20);
  if (crc32(z) !== out.crc) errors.push("The file is damaged (its check number does not match).");
  out.ok = !errors.length;
  return out;
}

// A copy of a Soul image with another 16-byte chip label (the one the
// board's stock program carries), its check number redone
export function withLabel(soul, label) {
  if (typeof label !== "string" || label.length !== 16 || !/^CH58[45]/.test(label)) throw new Error("That is not a CH58x chip label.");
  const b = u8(soul).slice();
  for (let i = 0; i < 16; i++) b[LABEL_AT + i] = label.charCodeAt(i);
  b.set([0, 0, 0, 0], INFO_AT + 20);
  const c = crc32(b);
  b.set([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24], INFO_AT + 20);
  return b;
}

// The maker's stock program, as the way back: { ok, errors, program, label }
export function checkStock(bytes) {
  const errors = [];
  const p = programOf(bytes);
  if (!p) return { ok: false, errors: ["This is not a RongYuan CH58x keyboard program (no chip label at 0x5300)."] };
  const b = p.program;
  if (latin(b.subarray(INFO_AT, INFO_AT + 8)) === "SOULCH58") errors.push("This is a Soul build, not the maker's stock file.");
  if (b.length > APP_MAX) errors.push(`It is ${b.length} bytes: RongYuan's boot only takes ${APP_MAX}.`);
  if (b.length < 0x1000) errors.push("It is far too small to be a keyboard program.");
  if ((le32(b, 0) & 0x7f) !== 0x6f) errors.push("It does not start with a jump.");
  return { ok: !errors.length, errors, program: trimTail(b), label: p.label, chip: p.chip, devId: p.devId };
}

const trimTail = (b) => {
  let n = b.length;
  while (n > 0x400 && b[n - 1] === 0xff) n--;
  return b.subarray(0, (n + 3) & ~3);
};

// What goes to the boot for Soul: the image, then (if any) Soul's own pages
// read back from the keyboard, each at its place. carry: { at, bytes } with
// `at` a flash address inside Soul's pages.
export function soulPayload(soul, carry = null) {
  const info = soulInfo(soul);
  if (!info.ok) throw new Error(`The Soul file did not pass its checks: ${info.errors[0]} Nothing was sent.`);
  const b = u8(soul);
  if (!carry || !carry.bytes?.length) return b;
  const c = trimTail(u8(carry.bytes));
  if (carry.at < info.own || carry.at + c.length > APP_END) throw new Error("Soul's saved pages do not fit where they belong. Nothing was sent.");
  const out = new Uint8Array(carry.at - APP_BASE + c.length).fill(0xff);
  out.set(b, 0);
  out.set(c, carry.at - APP_BASE);
  return out;
}

//--------------------------------------------------------------------+
// The boot's reports
//--------------------------------------------------------------------+

// Every report of one write, in order: init, chunks, verify
export function bootReports(program) {
  const p = u8(program);
  if (p.length < 0x400 || p.length > APP_MAX) throw new Error(`A ${p.length}-byte program does not fit RongYuan's area (${APP_MAX} bytes). Nothing was sent.`);
  const plan = ryBootPlan(p, { skip: 0 });
  if (!plan.ok) throw new Error(`${plan.problems[0]}. Nothing was sent.`);
  const pad = (a) => { const r = new Uint8Array(64); r.set(a); return r; };
  const chunks = [];
  for (let i = 0; i < plan.cnt; i++) chunks.push(pad(p.subarray(i * 64, Math.min(p.length, i * 64 + 64))));
  return { init: pad(plan.init), chunks, verify: pad(plan.verify), cnt: plan.cnt, len: plan.len, sum: plan.sum };
}

// Throws unless `r` is one of the three things the boot is ever sent:
// `phase` "init" | "data" | "verify"
export function guardReport(r, phase, plan) {
  const no = (why) => { throw new Error(`Refused before sending: ${why}. Nothing more is sent.`); };
  if (!(r instanceof Uint8Array) || r.length !== 64) no("a report that is not 64 bytes");
  if (phase === "data") return;
  if (r[0] !== 0xba) no(`a report starting 0x${hex(r[0])}, not 0xBA`);
  if (phase === "init") {
    if (r[1] !== 0xc0) no(`boot command BA ${hex(r[1])} where BA C0 belongs`);
    const cnt = r[2] | (r[3] << 8), len = r[4] | (r[5] << 8) | (r[6] << 16);
    if (len > APP_MAX || cnt !== Math.ceil(len / 64) || (plan && (cnt !== plan.cnt || len !== plan.len))) no("an init whose length does not match the program");
  } else if (phase === "verify") {
    if (r[1] !== 0xc2) no(`boot command BA ${hex(r[1])} where BA C2 belongs`);
  } else no(`an unknown step "${phase}"`);
}

// App mode (stock firmware): the identify reply -> { devId, version }
export function parseIdentify(r) {
  const p = r && r[0] === 0 && r[1] === 0x8f ? r.subarray(1) : r;
  if (!p || p.length < 9 || p[0] !== 0x8f) return null;
  return { devId: le32(p, 1), version: `v${p[8]}.${String(p[7]).padStart(2, "0")}` };
}
export const identifyReport = () => ryFrame([0x8f]);
export const enterBootReport = () => ryEnterUpdater();

// What can be done with a RongYuan board by its dev_id
export function ry6602Verdict(devId, { stock = null } = {}) {
  const p = ryPlatform(devId);
  if (!p || !/^ry66/.test(p.platform || "")) return { ok: false, why: "This is not a RongYuan board on a WCH CH58x chip." };
  const label = `${p.brand} ${p.name}`;
  if (p.platform === "ry6609") return { ok: false, platform: p, why: `The ${label} is an "ry6609" board (most likely a WCH CH585 with high-speed USB). Soul CH58x has full-speed USB only and the boot's chip label for it is not known. Research only.` };
  if (p.platform === "ry66xx") return { ok: false, platform: p, why: `It is not known whether the ${label} is an RY6602 (CH584) or an ry6609 board. Research only.` };
  if (!RY6602_OFFERED) return { ok: false, platform: p, why: `Soul CH58x for the ${label} is research only: built and checked in an emulator, never run on a keyboard. Nothing will be sent.` };
  if (!stock) return { ok: false, platform: p, why: `Load the maker's stock firmware for the ${label} first: RongYuan's boot erases the keyboard's program, and the chip can't be read back.` };
  return { ok: true, platform: p, why: "" };
}

//--------------------------------------------------------------------+
// The write
//--------------------------------------------------------------------+

// io: { send(report64) -> void, recv() -> Uint8Array | null } on the boot's
// feature reports (report ID 0)
async function bootWrite(io, program, { progress = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)), what = "program" } = {}) {
  const plan = bootReports(program);
  const send = async (r, phase) => {
    guardReport(r, phase, plan);
    try { await io.send(r); } catch (e) {
      throw Object.assign(new Error(`The keyboard went away (${e.message}). Its program is erased, so it starts in RongYuan's update mode again: write again, or put the stock file back.`), { unplugged: true });
    }
  };
  progress(0, "Starting the transfer");
  await send(plan.init, "init");
  await wait(300);
  const a = await io.recv().catch(() => null);
  if (!a || a[0] !== 0xab || a[1] !== 0xc0) throw new Error("RongYuan's update mode did not take the start of the transfer. Nothing was written; it stays in update mode.");
  for (let i = 0; i < plan.chunks.length; i++) {
    await send(plan.chunks[i], "data");
    if (i % 64 === 0 || i === plan.chunks.length - 1) progress((i + 1) / plan.chunks.length, `Writing the ${what}`);
    await wait(1);
  }
  await send(plan.verify, "verify");
  await wait(500);
  const v = await io.recv().catch(() => null);
  // A good write restarts the keyboard at once: no answer can be normal
  if (v && v[0] === 0xab && v[1] === 0xc2 && v[4] !== 0x55) {
    const why = RY_BOOT_VERIFY[v[4]] || `answer 0x${hex(v[4])}`;
    throw Object.assign(new Error(`RongYuan's update mode refused the ${what}: ${why}. It stays in update mode: write again, or put the stock file back.`), { verify: v[4] });
  }
  progress(1, "Restarting the keyboard");
  return { cnt: plan.cnt, len: plan.len, sum: plan.sum, answered: !!v };
}

// Soul onto a board already in RongYuan's update mode (3151:5057).
// opts: { soul, stock: { name, bytes }, carry, research, progress, wait }
export async function flashRy6602(io, { soul, stock, carry = null, research = false, progress, wait } = {}) {
  if (!RY6602_OFFERED && !research) throw Object.assign(new Error("Soul CH58x through RongYuan's update mode is research only and not offered: it has never run on a keyboard. Nothing was sent."), { notOffered: true });
  if (!stock || !stock.bytes) throw Object.assign(new Error("Load the maker's stock firmware for this keyboard first. RongYuan's update mode erases the keyboard's program, and the chip can't be read back, so that file is the only way back. Nothing was sent."), { needStock: true });
  const st = checkStock(stock.bytes);
  if (!st.ok) throw Object.assign(new Error(`The stock file can't be the way back: ${st.errors[0]} Nothing was sent.`), { needStock: true });
  const info = soulInfo(soul);
  if (!info.ok) throw new Error(`The Soul file did not pass its checks: ${info.errors[0]} Nothing was sent.`);
  // The boot starts only a program with its own chip label: the stock
  // program's is the best word on what this board's boot wants
  if (!st.label.startsWith("CH584")) throw Object.assign(new Error(`This board's program is for a ${st.label.trim()}, not a CH584. Soul CH58x is built for the CH584 only. Nothing was sent.`), { wrongChip: true });
  const img = info.label === st.label ? u8(soul) : withLabel(soul, st.label);
  const payload = soulPayload(img, carry);
  return { ...(await bootWrite(io, payload, { progress, wait, what: "Soul firmware" })), label: st.label, carried: carry?.bytes?.length || 0 };
}

// The way back: the maker's stock program through the same update mode
export async function restoreStock(io, { stock, research = false, progress, wait } = {}) {
  if (!RY6602_OFFERED && !research) throw Object.assign(new Error("Research only. Nothing was sent."), { notOffered: true });
  const st = checkStock(stock?.bytes || new Uint8Array(0));
  if (!st.ok) throw new Error(`That file can't go back on: ${st.errors[0]} Nothing was sent.`);
  return bootWrite(io, st.program, { progress, wait, what: "stock firmware" });
}

// Soul's own pages, read from a running Soul CH58x (kb.cmd -> reply, byte 0
// the command echo). Returns { at, bytes }.
export async function readSoulPages(kb, own, end = APP_END) {
  if (own < APP_BASE || own >= end || end > APP_END) throw new Error("Soul's pages are not where this program expects them.");
  const out = new Uint8Array(end - own);
  for (let at = own; at < end; at += 60) {
    const n = Math.min(60, end - at);
    const r = await kb.cmd(READ_MEMORY, at & 255, (at >> 8) & 255, (at >> 16) & 255, at >>> 24, n);
    if (!r || r[0] !== READ_MEMORY) throw new Error("The keyboard would not let Soul's settings be read. Nothing was sent.");
    out.set(r.subarray(1, 1 + n), at - own);
  }
  return { at: own, bytes: out };
}

// WebHID transport for the boot: feature reports, report ID 0
export function featureIo(device) {
  return {
    send: (r) => device.sendFeatureReport(0, r),
    recv: async () => {
      const dv = await device.receiveFeatureReport(0);
      const b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      return b.length === 65 && b[0] === 0 ? b.subarray(1) : b;
    },
  };
}

//--------------------------------------------------------------------+
// Pin names
//--------------------------------------------------------------------+

// Soul CH58x's finder pin -> CH58x pin table (fw/src/hardware/ch58x/
// soul_ch58x_hw.c, between "CH58X_PIN_MAP begin" / "end"; the test checks
// they agree). Finder pins are AT32 ids (port * 16 + pin); CH58x pins
// "PA4", "PB16", ... Finder ADC channel n is the CH58x's AIN n.
export const CH58X_PIN_MAP = Object.freeze({
  0: "PA4", 1: "PA5", 2: "PA12", 3: "PA13", 4: "PA14", 5: "PA15", 6: "PA3", 7: "PA2",
  16: "PA1", 17: "PA0", 32: "PA6", 33: "PA7", 34: "PA8", 35: "PA9",
  8: "PA10", 9: "PA11", 10: "PB0", 15: "PB1",
  18: "PB2", 19: "PB3", 20: "PB4", 21: "PB5", 22: "PB6", 23: "PB7", 24: "PB8", 25: "PB9",
  26: "PB12", 27: "PB13", 28: "PB14", 29: "PB15",
  38: "PB16", 39: "PB17", 40: "PB18", 41: "PB19", 42: "PB20", 43: "PB21", 44: "PB23",
});
// The real pin behind a finder pin, or null
export const ch58xPinName = (finderPin) => CH58X_PIN_MAP[finderPin] || null;
