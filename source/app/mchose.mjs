// MCHOSE Ace 60 (Nations N32G43x): Soul N32G through MCHOSE's own update
// mode (USB 41E4:2102, Fn + Esc held while plugging in). See docs/MCHOSE.md.
//
// RESEARCH ONLY. Nothing here is offered on screen: flashAce60() refuses to
// run unless the caller passes { research: true }. Untested on a keyboard:
// checked against the pretend update mode in app/fake_mchose.mjs only.
//
// What this file does:
//  - checks the maker's stock file (MCHOSE's update file for the Ace 60, as
//    the M HUB web driver sends it) and a Soul N32G file before anything is
//    written;
//  - talks to MCHOSE's update mode with the five commands documented by
//    backaround/ace60-re (MIT, ace60-flash.py and README "Bootloader"), the
//    same bytes as Luminkey's Magger60 bootloader (open-magger60,
//    Apache-2.0, BOOTLOADER_ANALYSIS.md):
//      erase   81 07 E4 41 02 21 00     (the update mode's own USB IDs)
//      write   80 20 a0 a1 a2 a3 + 32 bytes (a = offset in the file, LE)
//      verify  82 20 a0 a1 a2 a3 + 32 bytes
//      end     83 01 00 00 00
//      exit    84 01 00 00 00
//    every 64-byte report answered with [0] = 0 and [1] = 0 on success;
//  - refuses everything else.
//
// Rules (docs/MCHOSE.md, "Safety"):
//  1. The stock file first. Neither the update mode nor the Ace 60's stock
//     firmware (1.20: flash read command E0 not handled, HallJoy
//     MCHOSE_ACE60 notes) can read the chip back, so the maker's update file
//     is the only way back. No stock file that passes checkStock(): nothing
//     is erased.
//  2. Only the five commands above, in that order, are ever sent. The erase
//     command carries exactly the bytes ace60-re sends. guardPacket() throws
//     before any other packet exists. No option bytes, no read protection:
//     this update mode has no command for them and Soul has none either.
//  3. Writes start at the file's first byte (the update mode puts it at
//     0x08004000; it cannot reach its own code below that).
//  4. On any failed answer the write stops and "exit" is NOT sent: the
//     keyboard stays in update mode, ready for the stock file.

export const MCHOSE_VID = 0x41e4;
export const ACE60_PID = 0x2101;             // Ace 60, running
export const ACE60_BOOT_PID = 0x2102;        // Ace 60, MCHOSE's update mode
export const REPORT = 64;
export const CHUNK = 32;
export const APP_BASE = 0x08004000;          // where the update mode writes offset 0
export const FLASH_END = 0x08020000;         // 128 KB part
export const APP_MAX = FLASH_END - APP_BASE; // 112 KB the update mode could write at most
export const RAM_TOP = 0x20008000;           // 32 KB SRAM
export const TIMEOUT = { erase: 10000, chunk: 1000, end: 2000 };
export const OFFERED = false;                // research: never on screen

export const OP = { WRITE: 0x80, ERASE: 0x81, VERIFY: 0x82, END: 0x83, EXIT: 0x84 };
export const ALLOWED = new Set(Object.values(OP));
// The erase command exactly as ace60-re sends it (VID / PID of the update mode)
export const ERASE_BYTES = [0x81, 0x07, 0xe4, 0x41, 0x02, 0x21, 0x00];

// MCHOSE's Ace 60 update files Soul knows by their SHA-256 (public, M HUB
// CDN; HallJoy MCHOSE_ACE60 notes). Any other file is checked by its shape.
export const KNOWN_STOCK = {
  ac7707b421f88677017122e80d7bc727b3ce78c940b2a8c12026b94410196835: "MCHOSE Ace 60 firmware 1.20 (update_ace60.1424ea73_9a5d091b2432.bin)",
};

const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const find = (b, s) => { const t = new TextEncoder().encode(s); outer: for (let i = 0; i + t.length <= b.length; i++) { for (let j = 0; j < t.length; j++) if (b[i + j] !== t[j]) continue outer; return i; } return -1; };
const bytesOf = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

export async function sha256hex(b) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", bytesOf(b));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// The shape every Ace 60 program file must have: a Cortex-M vector table at
// offset 0 (it lands at 0x08004000) with a stack in the 32 KB SRAM and a
// reset address inside the file
function vectorErrors(b, what) {
  const errors = [];
  const sp = b.length >= 8 ? le32(b, 0) : 0, reset = b.length >= 8 ? le32(b, 4) : 0;
  if (!(sp > 0x20000000 && sp <= RAM_TOP)) errors.push(`${what}: its first word is not a stack address in the chip's 32 KB RAM.`);
  if (!(reset & 1) || reset < APP_BASE || reset >= APP_BASE + b.length)
    errors.push(`${what}: its reset address does not point inside the file at 0x${hex(APP_BASE)}.`);
  return errors;
}

// The maker's stock file: MCHOSE's Ace 60 update file (offset 0 =
// 0x08004000). Async: it is hashed.
export async function checkStock(input) {
  const b = bytesOf(input);
  const errors = [], notes = [];
  if (b.length < 0x2000 || b.length > APP_MAX) errors.push(`An Ace 60 update file is 8 KB to ${APP_MAX >> 10} KB; this one is ${b.length} bytes.`);
  errors.push(...vectorErrors(b, "Stock file"));
  if (find(b, "Soul N32G") >= 0 || find(b, "SOULAT32") >= 0) errors.push("That is a Soul file, not the maker's stock file.");
  const sha = await sha256hex(b);
  const known = KNOWN_STOCK[sha] || null;
  if (!known) notes.push("Not a version Soul knows by its hash; checked by its shape only. Use the file the MCHOSE web driver sends to this keyboard.");
  return { ok: errors.length === 0, errors, notes, known, sha256: sha, bytes: b };
}

// A Soul N32G file: build/soul-n32g/soul-n32g.bin (and its .json)
export function checkSoul(input, meta = null) {
  const b = bytesOf(input);
  const errors = [];
  const max = meta?.max_size ?? APP_MAX;
  if (b.length < 0x1000 || b.length > max) errors.push(`A Soul N32G file is 4 KB to ${max} bytes; this one is ${b.length} bytes.`);
  errors.push(...vectorErrors(b, "Soul file"));
  if (le32(b, 0) & 7) errors.push("Soul file: its stack address is not 8-byte aligned.");
  if (find(b, "Soul N32G") < 0) errors.push("It is not a Soul N32G build.");
  if (meta) {
    if (meta.chip !== "n32g43x" || meta.board !== "mchose-ace60") errors.push("Its .json says it is for another chip or board.");
    if (Number(meta.flash_address) !== APP_BASE) errors.push(`Its .json puts it at ${meta.flash_address}, not 0x${hex(APP_BASE)}.`);
    if (meta.size !== b.length) errors.push("Its .json gives another size: the two files do not belong together.");
  }
  return { ok: errors.length === 0, errors, bytes: b };
}

//--------------------------------------------------------------------+
// Packets
//--------------------------------------------------------------------+

function chunkPacket(op, offset, data) {
  if (offset % CHUNK || offset < 0 || offset + CHUNK > APP_MAX) throw new Error(`Refused: offset 0x${hex(offset, 5)} is not a 32-byte step inside the program area.`);
  const p = new Uint8Array(REPORT);
  p[0] = op; p[1] = CHUNK;
  p[2] = offset & 255; p[3] = (offset >>> 8) & 255; p[4] = (offset >>> 16) & 255; p[5] = (offset >>> 24) & 255;
  const c = new Uint8Array(CHUNK).fill(0xff);           // the last chunk padded with 0xFF
  c.set(data.subarray(0, CHUNK));
  p.set(c, 6);
  return guardPacket(p);
}

export const erasePacket = () => { const p = new Uint8Array(REPORT); p.set(ERASE_BYTES); return guardPacket(p); };
export const writePacket = (offset, data) => chunkPacket(OP.WRITE, offset, data);
export const verifyPacket = (offset, data) => chunkPacket(OP.VERIFY, offset, data);
export const endPacket = () => { const p = new Uint8Array(REPORT); p.set([OP.END, 1]); return guardPacket(p); };
export const exitPacket = () => { const p = new Uint8Array(REPORT); p.set([OP.EXIT, 1]); return guardPacket(p); };

// The last check on every packet that leaves: one of the five commands in
// exactly its documented form. Throws (nothing is sent) otherwise.
export function guardPacket(p) {
  if (!(p instanceof Uint8Array) || p.length !== REPORT) throw new Error("Refused: not a 64-byte update-mode report.");
  const op = p[0];
  if (!ALLOWED.has(op)) throw new Error(`Refused: command 0x${hex(op, 2)} is never sent to MCHOSE's update mode.`);
  const zeroFrom = (k) => p.subarray(k).every((x) => x === 0);
  if (op === OP.ERASE) {
    if (!ERASE_BYTES.every((x, i) => p[i] === x) || !zeroFrom(7)) throw new Error("Refused: the erase command is only ever sent as 81 07 E4 41 02 21 00.");
  } else if (op === OP.END || op === OP.EXIT) {
    if (p[1] !== 1 || !zeroFrom(2)) throw new Error("Refused: end / exit are only ever sent as 8x 01 00 00 00.");
  } else {
    const off = le32(p, 2);
    if (p[1] !== CHUNK || off % CHUNK || off + CHUNK > APP_MAX || !zeroFrom(6 + CHUNK))
      throw new Error("Refused: a write / verify carries 32 bytes at a 32-byte step inside the program area.");
  }
  return p;
}

export const replyOk = (r) => !!r && r.length >= 2 && r[0] === 0 && r[1] === 0;

// Plan a write: every rule above, before the first packet.
// which: "soul" or "stock" (the way back uses the same update mode and file).
export async function planWrite({ stock, soul, soulMeta = null, which = "soul" }) {
  const errors = [];
  const st = stock ? await checkStock(stock) : null;
  if (!st) errors.push("First load the maker's stock file for this keyboard (the update file MCHOSE's web driver sends). Neither this update mode nor the stock firmware can read the chip back, so the stock file is the only way back; without it nothing is erased.");
  else if (!st.ok) errors.push(...st.errors.map((e) => `Stock file: ${e}`));
  let sl = null;
  if (which === "soul") {
    sl = checkSoul(soul || new Uint8Array(0), soulMeta);
    if (!sl.ok) errors.push(...sl.errors.map((e) => `Soul file: ${e}`));
  } else if (which !== "stock") errors.push(`Unknown image "${which}".`);
  const image = which === "stock" ? st?.bytes : sl?.bytes;
  return { ok: errors.length === 0, errors, stock: st, soul: sl, image };
}

//--------------------------------------------------------------------+
// Talking to the update mode
//--------------------------------------------------------------------+

// io: { request(packet, timeoutMs) -> reply bytes }. On any failure: throw,
// send nothing more (no exit: the keyboard stays in update mode).
export async function writeImage(io, image, progress = () => {}) {
  const ask = async (p, ms, what) => {
    const r = await io.request(guardPacket(p), ms).catch(() => null);
    if (!replyOk(r)) throw new Error(`${what} The keyboard stays in update mode: write the stock file now (Fn + Esc while plugging in, if it was unplugged).`);
  };
  const n = Math.ceil(image.length / CHUNK);
  await ask(erasePacket(), TIMEOUT.erase, "The update mode did not accept the erase. Nothing was written.");
  for (let i = 0; i < n; i++) {
    await ask(writePacket(i * CHUNK, image.subarray(i * CHUNK)), TIMEOUT.chunk, `Write stopped at 0x${hex(i * CHUNK, 5)} of 0x${hex(image.length, 5)}.`);
    if (i % 64 === 0 || i === n - 1) progress(((i + 1) / n) * 0.5);
  }
  for (let i = 0; i < n; i++) {
    await ask(verifyPacket(i * CHUNK, image.subarray(i * CHUNK)), TIMEOUT.chunk, `The read-back check failed at 0x${hex(i * CHUNK, 5)}.`);
    if (i % 64 === 0 || i === n - 1) progress(0.5 + ((i + 1) / n) * 0.5);
  }
  await ask(endPacket(), TIMEOUT.end, "The update mode did not accept the end of the update.");
  // exit restarts the keyboard; it may not answer
  await io.request(exitPacket(), TIMEOUT.end).catch(() => null);
  return { chunks: n };
}

// The whole write. research: must be true (not offered: docs/MCHOSE.md).
export async function flashAce60(io, { stock, soul, soulMeta = null, which = "soul", research = false, progress = () => {} }) {
  if (!research) return { ok: false, errors: ["The MCHOSE Ace 60 route is research only and is not offered yet (docs/MCHOSE.md)."] };
  const plan = await planWrite({ stock, soul, soulMeta, which });
  if (!plan.ok) return { ok: false, errors: plan.errors, plan };
  const r = await writeImage(io, plan.image, progress);
  return { ok: true, plan, bytes: plan.image.length, chunks: r.chunks };
}

// Request/reply over a WebHID HIDDevice (report ID 0, 64 bytes)
export function hidIo(device) {
  let chain = Promise.resolve();
  const request = (p, ms) => {
    const run = () => new Promise((resolve, reject) => {
      try { guardPacket(p); } catch (e) { reject(e); return; }
      const on = (ev) => {
        clearTimeout(t); device.removeEventListener("inputreport", on);
        resolve(new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice());
      };
      const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("The update mode stopped answering.")); }, ms);
      device.addEventListener("inputreport", on);
      device.sendReport(0, p).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
    });
    // A refused or unanswered packet must not stop the next request on this io.
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  return { request };
}

export const isAce60Boot = (d) => d?.vendorId === MCHOSE_VID && d.productId === ACE60_BOOT_PID;
export const isAce60 = (d) => d?.vendorId === MCHOSE_VID && d.productId === ACE60_PID;

// Finder pin id (AT32 numbering, port * 16 + pin) -> N32G43x pin name. Must
// match n32g_pin() in fw/src/hardware/n32g43x/soul_n32g_hw.c (checked by
// app/tests/mchose_check.mjs and fw/keyboards/soul-n32g/tests/check_n32g_emu.py).
// PA..PC are the same pins, less PA11..PA14 (USB, SWD) and PB14 / PB15 /
// PC14 / PC15; PD2; AT32 PF4 / PF5 are PB14 / PB15; PF6 / PF7 are PD0 /
// PD1 only on a board without a crystal.
export function n32gPinName(id, { crystal = true } = {}) {
  const port = id >> 4, n = id & 15, name = (p, k) => `P${"ABCDEF"[p]}${k}`;
  if (port === 0) return n >= 11 && n <= 14 ? null : name(0, n);
  if (port === 1 || port === 2) return n >= 14 ? null : name(port, n);
  if (port === 3) return n === 2 ? "PD2" : null;
  if (port === 5) {
    if (n === 4) return "PB14";
    if (n === 5) return "PB15";
    if ((n === 6 || n === 7) && !crystal) return `PD${n - 6}`;
  }
  return null;
}
