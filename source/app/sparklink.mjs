// SparkLink XS117 keyboards (HPMicro HPM5300, RISC-V): Everglide AE64 Pro,
// Everglide SU75 Pro (V1 board), WLMOUSE Ying75, Chilkey Slice75 HE. Soul HPM
// goes on through SparkLink's own updater, with the case shut, and the way
// back is always open.
//
// How it works (public sources, see docs/SPARKLINK.md):
//  - The keyboard's vendor HID collection (usage page 0xFFB0, usage 1) takes
//    64-byte output reports, report ID 0, zero padded. The answer to a
//    request starts with the same two bytes.
//      01 02                       DeviceInfo
//      08 01                       app: copy itself to the backup bank, mark
//                                  the active bank, restart into the loader
//      08 02 off(LE32) len(LE16) data(<= 56)   loader: write the container,
//                                  in order from offset 0
//      08 03                       loader: check the whole image; [2] == 1 ok
//      08 04                       loader: restart
//    Sources: SparkLink's own web updater (xsyd.top v2 app, upgrade() in the
//    device bundle, read as text from a public HAR); the AE64 Pro web driver
//    (tuk3kCS/everglide-ae64-pro-webdriver: js/firmware/flasher.js, which has
//    been used on AE64 Pro keyboards, and its docs FLASH_PROTOCOL.md,
//    BOOTLOADER_READBACK.md and bootloader_reference.c, a static reading of
//    the AE64 Pro's own loader V1.0.4.0). Facts only: no code is copied.
//  - The file the loader takes is a container: a 4096-byte head (magic
//    0xBEAF5AA5, board ID, 0x1000, payload length, zlib CRC-32 of the payload,
//    zeros) and the program, which runs at 0x80021000. At most 256 KB in all.
//  - At start the loader: marker 0xA9B8C7D6 in the active bank -> erase its
//    head and wait for an update; else a valid active image (magic, board,
//    CRC) -> start it; else a valid backup at 0x80060000 -> copy it back and
//    start it; else wait for an update. A cut-off update therefore comes back
//    as the backup, which the stock firmware's own 08 01 made.
//
// Soul (fw/keyboards/soul-hpm-sparklink) is built for 0x80021000 and keeps the
// loader's rules: its first three starts erase the active head and only write
// it back once USB has run for 1.5 s, so a Soul that does not come up leaves
// an invalid image and the loader puts the stock backup back by itself. Soul
// never copies itself into the backup bank.
//
// What this file never sends: anything but 01 02, 08 01, 08 02 (in order,
// from offset 0, <= 56 bytes, inside 256 KB), 08 03 and 08 04. There is no
// erase or read command on this channel, and no option bytes, OTP or fuses.
//
// Untested on a real keyboard: built and checked against app/fake_sparklink.mjs
// (app/tests/sparklink_check.mjs) only.

export const SPARKLINK_OFFERED = true;   // beta: the wire bytes are all sourced
export const USAGE = Object.freeze({ page: 0xffb0, usage: 1 });
export const REPORT = 64;
export const CHUNK = 56;
export const RUN = Object.freeze({ APP: 0, LOADER: 255 });
export const CMD = Object.freeze({ INFO: [0x01, 0x02], ENTER: [0x08, 0x01], WRITE: [0x08, 0x02], VALIDATE: [0x08, 0x03], RESTART: [0x08, 0x04] });
export const MAGIC = 0xbeaf5aa5;
export const HEADER = 0x1000;
export const MAX_CONTAINER = 0x40000;              // the 256 KB active bank
export const FLASH = Object.freeze({
  BASE: 0x80000000, CONFIG: 0x8001f000, BANK: 0x80020000, APP: 0x80021000,
  BACKUP: 0x80060000, BANK_SIZE: 0x40000, SETTINGS: 0x800a0000, END: 0x80100000,
});
export const MAX_PROGRAM = FLASH.BACKUP - FLASH.APP; // 252 KB
export const UPDATE_MARKER = 0xa9b8c7d6;
export const TIMEOUT = Object.freeze({ normal: 1000, enter: 10000, validate: 10000 });
// Soul's info block, 0x40 into the program (fw/hardware/hpm5300/sparklink.h)
export const SOUL_INFO = Object.freeze({ at: 0x40, soul: 0x4c554f53, sprk: 0x4b525053 });
export const SOUL_USB = Object.freeze({ vid: 0x1209, pid: 0x0001 });

// The boards. `board`: the loader's board ID when known. `layout`:
// "read-back" = the AE64 Pro's whole flash was read and its loader traced;
// "stock-file" = the same layout is checked from the maker's stock file at
// install time (the program must run at 0x80021000) and the loader must name
// the same board in DeviceInfo.
export const SPARKLINK_MODELS = [
  { vid: 0x1ca6, pids: [0x300a], name: "Everglide AE64 Pro", board: 0x0030000a, layout: "read-back", offered: true,
    // SHA-256 of SparkLink's own stock containers (AE64 web driver's release
    // table and SHA256SUMS; the files themselves are on SparkLink's server)
    stock: {
      "c7b14473c088edd1eb48fcf8099a3ac3c3a58b381f6793c8b3b8ba3a85d10785": "0.0.5.0",
      "f950df33cb39f21b73a8d836262453561b11f95b4152409efde620fac6c04c85": "0.0.6.0",
      "4381feb550b632cd5e9aaf9e7737a7ac039bd0cbf771bd28795be02151919042": "0.0.7.0",
      "3fcca6d179cba068cb9204dd0cc5fd673f277560781844bd003a54ff4f94d522": "0.0.8.0",
      "3f99093d07426db7c0a4329f3b171eafe2544c92cf5d1e1c99faa358e5b61a1d": "0.1.0.0",
      "f0ca339b8db04cdbbfff8c5a47dd245aa75be3189b5879569edfd326428a4d81": "0.1.3.0",
    } },
  // SU75 Pro V1: SparkLink's server lists XS117_C048P002 files for board
  // 0x00300002 (same naming as the AE64 Pro's XS117_C048P010), and SparkLink's
  // v2 web updater lists 1CA6:3002 on usage page 0xFFB0
  { vid: 0x1ca6, pids: [0x3002], name: "Everglide SU75 Pro (V1 board)", board: 0x00300002, layout: "stock-file", offered: true },
  // Ying75 and Slice75 HE: their stock files have an older SparkLink head
  // (92 bytes, 0xA5A55A5A at 4), so their loader may differ: not offered
  { vid: 0x36a7, pids: [0xf887], name: "WLMOUSE Ying75", board: null, layout: "older-head", offered: false },
  { vid: 0x1ca3, pids: [0x0701], name: "Chilkey Slice75 HE", board: null, layout: "older-head", offered: false },
];
export const sparklinkModel = (vid, pid) => SPARKLINK_MODELS.find((m) => m.vid === vid && m.pids.includes(pid)) || null;

export class SparkRefused extends Error {}
const refuse = (m) => { throw new SparkRefused(m); };
const hex = (n, w = 8) => "0x" + (n >>> 0).toString(16).toUpperCase().padStart(w, "0");
const u8 = (b) => (b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b));
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(b, crc = 0) {
  crc = ~crc >>> 0;
  for (let i = 0; i < b.length; i++) crc = CRC_TABLE[(crc ^ b[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

export async function sha256hex(b) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", u8(b));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

//--------------------------------------------------------------------+
// The container
//--------------------------------------------------------------------+

// Read a container's head. Never throws: errors[] says what is wrong.
export function parseContainer(bytes) {
  const b = u8(bytes);
  const errors = [];
  if (b.length <= HEADER) return { ok: false, errors: [`The file is ${b.length} bytes: too short for a SparkLink firmware file.`], bytes: b };
  const magic = rd32(b, 0), board = rd32(b, 4), hdr = rd32(b, 8), len = rd32(b, 12), crc = rd32(b, 16);
  if (magic !== MAGIC) errors.push("This is not a SparkLink firmware file (no 0xBEAF5AA5 at the start).");
  if (hdr !== HEADER) errors.push(`The file's head says the program starts at ${hex(hdr)}, not 0x1000.`);
  if (b.length > MAX_CONTAINER) errors.push(`The file is ${b.length} bytes; the keyboard's program bank holds 262144.`);
  if (len !== b.length - HEADER) errors.push(`The file's head says ${len} program bytes, the file has ${b.length - HEADER}.`);
  const payload = b.subarray(HEADER);
  const actual = crc32(payload);
  if (actual !== crc) errors.push(`The file's checksum does not match (head ${hex(crc)}, program ${hex(actual)}): the file is damaged.`);
  if (b.subarray(20, HEADER).some((x) => x)) errors.push("The file's head has data after its 20 bytes (all SparkLink files have zeros there).");
  return { ok: errors.length === 0, errors, bytes: b, board, payloadLength: payload.length, crc: actual, payload };
}

// The SparkLink container for a program that runs at 0x80021000.
export function packContainer(program, board) {
  const p = u8(program);
  if (!p.length) refuse("The program is empty.");
  if (p.length > MAX_PROGRAM) refuse(`The program is ${p.length} bytes; at most ${MAX_PROGRAM} fit before the backup bank.`);
  if (!Number.isInteger(board) || board < 0 || board > 0xffffffff) refuse("No board ID.");
  const out = new Uint8Array(HEADER + p.length);
  put32(out, 0, MAGIC); put32(out, 4, board); put32(out, 8, HEADER); put32(out, 12, p.length); put32(out, 16, crc32(p));
  out.set(p, HEADER);
  return out;
}

export function unpackContainer(bytes) {
  const c = parseContainer(bytes);
  if (!c.ok) refuse(c.errors[0]);
  return { board: c.board, program: c.payload.slice() };
}

// Soul's info block (0x40 into the program): "SOUL" "SPRK" app vendor ...
export function soulInfo(program) {
  const p = u8(program);
  if (p.length < SOUL_INFO.at + 32) return null;
  const o = SOUL_INFO.at;
  if (rd32(p, o) !== SOUL_INFO.soul || rd32(p, o + 4) !== SOUL_INFO.sprk) return null;
  return { app: rd32(p, o + 8), vendor: rd32(p, o + 12), version: rd32(p, o + 16), bank: rd32(p, o + 20), bankSize: rd32(p, o + 24), backup: rd32(p, o + 28) };
}

// USB device descriptors (12 01 ...) in a program
export function usbIdsIn(p) {
  const out = [];
  for (let i = 0; i + 18 <= p.length; i++) {
    if (p[i] !== 0x12 || p[i + 1] !== 0x01 || (p[i + 3] !== 0x01 && p[i + 3] !== 0x02) || ![8, 16, 32, 64].includes(p[i + 7])) continue;
    if (p[i + 17] < 1 || p[i + 17] > 4) continue;
    const vid = p[i + 8] | (p[i + 9] << 8), pid = p[i + 10] | (p[i + 11] << 8);
    if (vid && vid !== 0xffff && !out.some((x) => x.vid === vid && x.pid === pid)) out.push({ vid, pid });
  }
  return out;
}

// Is this program linked to run at 0x80021000 on an HPM5300? Two checks that
// do not need the source:
//  - its first two instructions are auipc gp / addi gp (the HPM SDK start and
//    Soul's), and the gp they make lands in the chip's RAM when run there;
//  - most absolute flash addresses its code builds (lui) are inside
//    [0x80021000, end]; a program linked for another place points elsewhere.
const RAM = [[0x00000000, 0x00020000], [0x00080000, 0x000a0000], [0xf0400000, 0xf0408000]];
export function linkCheck(program, base = FLASH.APP) {
  const p = u8(program), n = p.length;
  const problems = [];
  const w0 = rd32(p, 0), w1 = rd32(p, 4);
  let gp = null;
  if ((w0 & 0xfff) === 0x197 && (w1 & 0xfffff) === 0x18193) {
    gp = (base + (w0 & 0xfffff000) + ((w1 | 0) >> 20)) >>> 0;
    if (!RAM.some(([a, b]) => gp >= a && gp < b)) problems.push(`Run at ${hex(base)}, the program's start sets its data pointer to ${hex(gp)}, which is not RAM.`);
  } else problems.push("The program does not start the way HPM5300 programs start (auipc gp / addi gp).");
  let flash = 0, inside = 0;
  const lo = base >>> 12, hi = (base + n + 0x800) >>> 12;
  for (let i = 0; i + 4 <= n;) {
    if ((p[i] & 3) !== 3) { i += 2; continue; }
    const w = rd32(p, i);
    if ((w & 0x7f) === 0x37) {
      const h = w >>> 12;
      if (h >= 0x80000 && h < 0x80100) { flash++; if (h >= lo && h <= hi) inside++; }
    }
    i += 4;
  }
  const share = flash ? inside / flash : 0;
  if (flash < 50 || share < 0.5) problems.push(`Only ${inside} of ${flash} flash addresses in the program point inside it when it runs at ${hex(base)}.`);
  return { ok: problems.length === 0, problems, gp, flashRefs: flash, insideRefs: inside, share };
}

// The maker's stock file for this keyboard: a whole, valid container for the
// same board, a program for 0x80021000, and not Soul.
export async function checkStock(bytes, { board = null, model = null } = {}) {
  const c = parseContainer(bytes);
  const errors = [...c.errors];
  let sha = null, known = null, link = null;
  if (c.ok) {
    if (board !== null && c.board !== board) errors.push(`This stock file is for board ${hex(c.board)}; the keyboard is board ${hex(board)}.`);
    if (model?.board && c.board !== model.board) errors.push(`This stock file is for board ${hex(c.board)}, not the ${model.name} (${hex(model.board)}).`);
    if (c.payloadLength > MAX_PROGRAM) errors.push("The stock program reaches into the backup bank.");
    if (soulInfo(c.payload)) errors.push("This is a Soul file, not the maker's stock file.");
    link = linkCheck(c.payload);
    if (!link.ok) errors.push(...link.problems);
    sha = await sha256hex(c.bytes);
    known = model?.stock?.[sha] || null;
  }
  return { ok: errors.length === 0, errors, board: c.board, size: c.bytes.length, crc: c.crc, sha256: sha, knownVersion: known, link, bytes: c.bytes };
}

// A Soul program (soul-hpm-sparklink.bin) or a Soul container: the Soul info
// block for this layout, Soul's USB IDs, room before the backup bank.
export function checkSoul(bytes, board) {
  const b = u8(bytes);
  const isContainer = b.length > 4 && rd32(b, 0) === MAGIC;
  let program = b, errors = [];
  if (isContainer) {
    const c = parseContainer(b);
    if (!c.ok) return { ok: false, errors: c.errors };
    if (board !== undefined && board !== null && c.board !== board) return { ok: false, errors: [`This Soul file was packed for board ${hex(c.board)}; the keyboard is board ${hex(board)}.`] };
    program = c.payload;
  }
  const info = soulInfo(program);
  if (!info) errors.push("This is not Soul for SparkLink XS117 boards (no SOUL/SPRK block). Use soul-hpm-sparklink.bin.");
  else {
    if (info.app !== FLASH.APP) errors.push(`This Soul runs at ${hex(info.app)}, not 0x80021000.`);
    if (info.bank !== FLASH.BANK || info.bankSize !== FLASH.BANK_SIZE || info.backup !== FLASH.BACKUP) errors.push("This Soul was built for another flash layout.");
    if (info.vendor !== 16) errors.push(`This Soul build says vendor ${info.vendor}, not SparkLink (16).`);
  }
  if (program.length > MAX_PROGRAM) errors.push(`The Soul program is ${program.length} bytes; ${MAX_PROGRAM} fit.`);
  if (!usbIdsIn(program).some((x) => x.vid === SOUL_USB.vid && x.pid === SOUL_USB.pid)) errors.push("The Soul program has no Soul USB descriptor (1209:0001).");
  const link = linkCheck(program);
  if (!link.ok) errors.push(...link.problems);
  if (errors.length) return { ok: false, errors };
  const container = board === undefined || board === null ? null : isContainer ? b : packContainer(program, board);
  return { ok: true, errors, info, program: program.slice(), container, link };
}

//--------------------------------------------------------------------+
// Reports
//--------------------------------------------------------------------+
const plain = (two) => { const f = new Uint8Array(REPORT); f[0] = two[0]; f[1] = two[1]; return f; };
export const infoReport = () => plain(CMD.INFO);
export const enterReport = () => plain(CMD.ENTER);
export const validateReport = () => plain(CMD.VALIDATE);
export const restartReport = () => plain(CMD.RESTART);
export function writeReport(offset, data) {
  const d = u8(data);
  if (!d.length || d.length > CHUNK || offset < 0 || offset + d.length > MAX_CONTAINER) refuse("Bad firmware chunk.");
  const f = plain(CMD.WRITE);
  put32(f, 2, offset); f[6] = d.length & 255; f[7] = d.length >> 8;
  f.set(d, 8);
  return f;
}

// DeviceInfo answer: [2] type, [3] subtype, [4..7] board (big-endian),
// [8..11] app version, [12..15] PCB version, [16] run mode (0 app, 255
// loader), [17..28] serial (zeros in the loader).
export function parseInfo(r) {
  const b = u8(r);
  if (b.length < 41 || b[0] !== 0x01 || b[1] !== 0x02) refuse("The keyboard's DeviceInfo answer is not complete.");
  const board = ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0;
  const serial = [...b.subarray(17, 29)];
  return {
    type: b[2], subType: b[3], board, appVersion: [...b.subarray(8, 12)].join("."), pcbVersion: [...b.subarray(12, 16)].join("."),
    runMode: b[16], inLoader: b[16] === RUN.LOADER, serial: serial.some((x) => x !== 0 && x !== 0xff) ? serial.map((x) => x.toString(16).padStart(2, "0")).join("") : "",
  };
}

// Shape only. hidIo refuses a report this program never sends. Write order
// and "validate only after the whole file" stay with the session guard.
export function guardShape(f) {
  f = u8(f);
  if (f.length !== REPORT) refuse(`Not sent: a ${f.length}-byte report (always 64).`);
  const a = f[0], b = f[1];
  const rest = (from) => f.subarray(from).every((x) => x === 0);
  if (a === 0x01 && b === 0x02 && rest(2)) return "info";
  if (a === 0x08 && b === 0x01 && rest(2)) return "enter";
  if (a === 0x08 && b === 0x02) {
    const off = rd32(f, 2), len = f[6] | (f[7] << 8);
    if (!len || len > CHUNK || off + len > MAX_CONTAINER) refuse("Not sent: a write chunk outside the file.");
    if (!rest(8 + len)) refuse("Not sent: bytes after the chunk.");
    return "write";
  }
  if (a === 0x08 && b === 0x03 && rest(2)) return "validate";
  if (a === 0x08 && b === 0x04 && rest(2)) return "restart";
  refuse(`Not sent: a report this program does not know (${[...f.subarray(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join(" ")}).`);
}

// The guard: every report this program sends passes here first.
export function guard() {
  let next = null, end = 0;
  return {
    check(f) {
      f = u8(f);
      if (f.length !== REPORT) refuse(`Not sent: a ${f.length}-byte report (always 64).`);
      const a = f[0], b = f[1];
      const rest = (from) => f.subarray(from).every((x) => x === 0);
      if (a === 0x01 && b === 0x02 && rest(2)) return "info";
      if (a === 0x08 && b === 0x01 && rest(2)) { next = null; return "enter"; }
      if (a === 0x08 && b === 0x02) {
        const off = rd32(f, 2), len = f[6] | (f[7] << 8);
        if (next === null || off !== next) refuse(`Not sent: a write at ${off}, the next one must be at ${next ?? "the start of a new update"}.`);
        if (!len || len > CHUNK || off + len > end) refuse("Not sent: a write chunk outside the file.");
        if (!rest(8 + len)) refuse("Not sent: bytes after the chunk.");
        next = off + len;
        return "write";
      }
      if (a === 0x08 && b === 0x03 && rest(2)) { if (next !== end) refuse("Not sent: validate before the whole file was written."); next = null; return "validate"; }
      if (a === 0x08 && b === 0x04 && rest(2)) { next = null; return "restart"; }
      refuse(`Not sent: a report this program does not know (${[...f.subarray(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join(" ")}).`);
    },
    beginWrite(size) { if (size <= HEADER || size > MAX_CONTAINER) refuse("Bad file size."); next = 0; end = size; },
    get next() { return next; },
  };
}

// WebHID: one request at a time; the answer is the next input report whose
// first two bytes match the request's.
export function hidIo(device) {
  let chain = Promise.resolve();
  const request = (f, ms = TIMEOUT.normal) => (chain = chain.catch(() => {}).then(() => new Promise((resolve, reject) => {
    try { guardShape(f); } catch (e) { reject(e); return; }
    const on = (ev) => {
      const r = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice();
      if (r[0] === f[0] && r[1] === f[1]) { clearTimeout(t); device.removeEventListener("inputreport", on); resolve(r); }
    };
    const t = setTimeout(() => { device.removeEventListener("inputreport", on); reject(new Error("no answer")); }, ms);
    device.addEventListener("inputreport", on);
    device.sendReport(0, f).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
  })));
  return { request, device };
}

// Which collection of a SparkLink keyboard is the update channel
export const isUpdateChannel = (d) => (d?.collections || []).some((c) => c.usagePage === USAGE.page && c.usage === USAGE.usage);

//--------------------------------------------------------------------+
// The update itself
//--------------------------------------------------------------------+

// Send a request through the guard; answer must echo its first two bytes.
async function ask(io, g, f, ms) {
  g.check(f);
  const r = await io.request(f, ms);
  if (!r || r.length < 3 || r[0] !== f[0] || r[1] !== f[1]) throw new Error("The keyboard sent an unrelated answer.");
  return r;
}

export async function deviceInfo(io, g = guard()) { return parseInfo(await ask(io, g, infoReport())); }

// Write a container through the loader (keyboard already in the loader).
export async function writeContainer(io, container, { board, progress = () => {}, log = () => {} } = {}) {
  const c = parseContainer(container);
  if (!c.ok) refuse(c.errors[0]);
  const g = guard();
  const info = await deviceInfo(io, g);
  if (!info.inLoader) refuse("The keyboard is not in its SparkLink loader.");
  if (info.board !== c.board || (board !== undefined && board !== null && board !== info.board)) refuse(`The loader is board ${hex(info.board)}; the file is for board ${hex(c.board)}. Nothing was written.`);
  g.beginWrite(c.bytes.length);
  log(`Writing ${c.bytes.length} bytes`);
  let wrote = false;
  try {
    for (let off = 0; off < c.bytes.length; off += CHUNK) {
      wrote = true;
      await ask(io, g, writeReport(off, c.bytes.subarray(off, Math.min(off + CHUNK, c.bytes.length))));
      if ((off / CHUNK) % 64 === 0) progress(off / c.bytes.length);
    }
    const v = await ask(io, g, validateReport(), TIMEOUT.validate);
    if (v[2] !== 1) refuse("The loader did not accept the written file. Unplug the keyboard and plug it back in: the loader then puts the backup copy back.");
    progress(1);
    log("Restarting");
    try { await ask(io, g, restartReport()); } catch { /* the reset can drop USB before it answers */ }
    return { size: c.bytes.length, crc: c.crc, board: c.board, chunks: Math.ceil(c.bytes.length / CHUNK) };
  } catch (e) {
    e.wrote = wrote;
    throw e;
  }
}

/**
 * Put Soul on a SparkLink XS117 keyboard that runs its stock firmware.
 *
 * @param io           hidIo() of the keyboard's 0xFFB0 collection (stock running)
 * @param opts.soul    soul-hpm-sparklink.bin (program) or a Soul container
 * @param opts.stock   the maker's stock file for THIS keyboard. Required before
 *                     anything is changed: the loader cannot read flash back.
 * @param opts.saveWayBack async ({stock, info, check}) => void: keep the stock
 *                     file (and what was found) before 08 01 is sent
 * @param opts.reconnect async ({mode, info}) => io of the keyboard's loader
 * @param opts.vid, opts.pid  the keyboard's USB IDs
 * @param opts.confirmUnknownStock true when the user confirmed a stock file
 *                     whose checksum is not in the model's list
 */
export async function installSoul(io, opts = {}) {
  const { soul, stock, saveWayBack, reconnect, vid, pid, confirmUnknownStock = false, research = false, progress = () => {}, log = () => {} } = opts;
  const model = sparklinkModel(vid, pid);
  if (!model) refuse("This keyboard is not one of the SparkLink XS117 boards Soul knows.");
  if (!model.offered && !research) refuse(`Soul is not offered on the ${model.name} yet: its stock files use an older SparkLink head, so its loader must be checked first. Nothing was sent.`);
  if (!stock) refuse("The maker's stock file for this keyboard must be on this PC first. The keyboard cannot send its own firmware back, so that file is the way back.");
  if (typeof saveWayBack !== "function" || typeof reconnect !== "function") refuse("Internal: no way-back store or reconnect handler.");
  const g = guard();
  const info = await deviceInfo(io, g);
  if (info.inLoader) refuse("The keyboard is already in its loader. Put the stock file back first (Put stock back), then install Soul from the running stock firmware, so the loader's backup copy is the stock firmware.");
  if (info.runMode !== RUN.APP) refuse(`The keyboard reports run mode ${info.runMode}; Soul only starts from the stock firmware (run mode 0).`);
  if (model.board && info.board !== model.board) refuse(`This ${model.name} reports board ${hex(info.board)}, not ${hex(model.board)}. Nothing was changed.`);
  const st = await checkStock(stock, { board: info.board, model });
  if (!st.ok) refuse(st.errors[0]);
  if (!st.knownVersion && !confirmUnknownStock) refuse("Soul does not know this stock file by its checksum. Confirm it is the maker's own file for this keyboard (from the maker's updater) first.");
  const so = checkSoul(soul, info.board);
  if (!so.ok) refuse(so.errors[0]);
  await saveWayBack({ stock: st.bytes, info, check: st });
  log("Asking the stock firmware to copy itself to its backup bank and start the loader");
  try { await ask(io, g, enterReport(), TIMEOUT.enter); } catch { /* the app restarts; its answer may be lost */ }
  const lio = await reconnect({ mode: RUN.LOADER, info });
  const linfo = await deviceInfo(lio);
  if (!linfo.inLoader) refuse("The keyboard came back running its firmware, not its loader. Nothing was written.");
  if (linfo.board !== info.board) refuse(`A different board came back (${hex(linfo.board)}). Nothing was written.`);
  try {
    const w = await writeContainer(lio, so.container, { board: info.board, progress, log });
    return { ...w, stock: { sha256: st.sha256, knownVersion: st.knownVersion }, info };
  } catch (e) {
    e.needsStock = true;   // the loader restores its backup on the next start; the stock file is there too
    throw e;
  }
}

// The way back with the stock file: the keyboard is in its loader (Soul's
// "update mode" or LEAVE 0/1 puts it there; so does a cut-off update).
export async function restoreStock(io, { stock, vid, pid, progress, log } = {}) {
  const g = guard();
  const info = await deviceInfo(io, g);
  if (!info.inLoader) refuse("Put the keyboard in its SparkLink loader first (Soul: Update mode).");
  const st = await checkStock(stock, { board: info.board, model: sparklinkModel(vid, pid) });
  if (!st.ok) refuse(st.errors[0]);
  return writeContainer(io, st.bytes, { board: info.board, progress, log });
}

// The way back with no file: in the loader after Soul's update mode the
// active head is erased, so a plain restart makes the loader copy the backup
// bank back. Only after the backup bank was read and checked through Soul
// (checkBackupBank) while Soul still ran.
export async function restoreBackup(io, { backup } = {}) {
  if (!backup?.ok || !backup.isStock) refuse("The backup bank was not checked (or is not the stock firmware). Use the stock file instead.");
  const g = guard();
  const info = await deviceInfo(io, g);
  if (!info.inLoader) refuse("Put the keyboard in its SparkLink loader first (Soul: Update mode).");
  if (info.board !== backup.board) refuse("The loader's board differs from the backup copy's.");
  try { await ask(io, g, restartReport()); } catch { /* reset */ }
  return { board: info.board, size: backup.size };
}

// Read the loader's record and the backup bank through Soul's read-memory
// command. readMemory(addr, n <= 63) -> Uint8Array. Returns the backup
// container's bytes too, which can be saved as a second copy of the stock file.
export async function checkBackupBank(readMemory, { stock = null, progress = () => {} } = {}) {
  const read = async (addr, n) => {
    const out = new Uint8Array(n);
    for (let o = 0; o < n; o += 63) {
      const k = Math.min(63, n - o), r = u8(await readMemory(addr + o, k));
      if (r.length < k) refuse("The keyboard did not send its flash.");
      out.set(r.subarray(0, k), o);
    }
    return out;
  };
  const rec = await read(FLASH.CONFIG, 8);
  if (rd32(rec, 0) !== MAGIC) return { ok: false, errors: ["The loader's record at 0x8001F000 is not there: this is not the XS117 layout."] };
  const board = rd32(rec, 4);
  const head = await read(FLASH.BACKUP, 20);
  const len = rd32(head, 12);
  if (rd32(head, 0) !== MAGIC || rd32(head, 4) !== board || rd32(head, 8) !== HEADER || len === 0 || len > MAX_PROGRAM)
    return { ok: false, board, errors: ["The backup bank holds no valid firmware for this board."] };
  const payload = new Uint8Array(len);
  for (let o = 0; o < len; o += 63 * 64) {
    payload.set(await read(FLASH.BACKUP + HEADER + o, Math.min(63 * 64, len - o)), o);
    progress(o / len);
  }
  const crc = crc32(payload);
  const errors = [];
  if (crc !== rd32(head, 16)) errors.push("The backup bank's checksum does not match: the loader would not use it.");
  const container = packContainer(payload, board);
  const isSoul = !!soulInfo(payload);
  let sameAsStock = null;
  if (stock) sameAsStock = u8(stock).length === container.length && u8(stock).every((x, i) => x === container[i]);
  return { ok: errors.length === 0, errors, board, size: container.length, crc, isSoul, isStock: !isSoul && sameAsStock !== false, sameAsStock, container };
}

// What will happen, in plain words, before anything is sent
export function plan({ model, info, stock, soul }) {
  return [
    `Keyboard: ${model?.name || "SparkLink XS117 board"}, board ${hex(info.board)}, firmware ${info.appVersion}.`,
    `Stock file: ${stock.size} bytes, checksum ${hex(stock.crc)}${stock.knownVersion ? `, SparkLink's own v${stock.knownVersion}` : ""}. It is kept on this PC first.`,
    "1. The stock firmware copies itself to its backup bank and restarts into SparkLink's loader (its own 08 01 command).",
    `2. Soul (${soul.program.length} bytes) is written as a SparkLink file, checked by the loader (08 03), and started (08 04).`,
    "3. Soul's first three starts are on probation: if Soul does not come up, the loader puts the stock backup back by itself.",
    "Way back: Soul's Update mode, then Put stock back (the stock file), or the backup bank once Soul has read and checked it.",
  ];
}

export const waitMs = sleep;
