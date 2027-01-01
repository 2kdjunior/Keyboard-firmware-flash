// Sonix SN34F280 keyboards (AULA MINI 60 HE / F75 HE, AJAZZ AK820 / AK980 MAX
// HE on 0C45, Epomaker HE80, Fantech ATOM HE68, Langtu BOOM68, Red Square
// Alumix Yotei): install through the chip's own Sonix update channel, with the
// case shut, and always with a way back to stock.
//
// How it works (public sources, see docs/SONIX.md):
//  - The running stock firmware has a hidden 4th USB interface (interface 3).
//    The maker's updater ("SONiX USB MCU ISP Tool") sends HID feature reports
//    (report 0, 64 bytes) to it: the 8-byte magic AA 55 A5 5A FF 00 33 CC,
//    then commands [cmd] AA 55 00 ...: 01 version, 02 compare code option,
//    04 erase, 05 program + 8064 raw 64-byte chunks, 07 back to the keyboard.
//    Replies are GET_REPORT feature 0: [cmd] AA 55 00 FA FA FA FA ...
//    Source: cvanelteren/OpenAula docs/FIRMWARE.md (two USB captures of the
//    official Windows flash, decoded) and tools/flash_iface3.py, which did a
//    stock round trip and modified images on a MINI 60 HE PRO (2026-06-19/20);
//    SonixQMK/SonixFlasherC (GPL-3.0) for the command numbers, the ACK and
//    the 16-bit word checksum.
//  - If an update is cut off, the chip's own loader shows up as 0C45:7210
//    (one interface, same protocol on interface 0) and an update can finish.
//  - The flash can NOT be read back: there is no read command and the chip's
//    code security blocks reading. So the maker's stock file must be on the
//    PC (saved, checked) before anything is erased. That is enforced here.
//
// What this file never sends: command 03 / 08 (code security = read-out
// protection) and 06 (not seen in the official tool's capture). A guard on
// every frame refuses anything but the magic, 01, 02, 04 (exactly pages
// 0..503), 05 (exactly offset 0, 8064 chunks), the chunks themselves while a
// program step is running, and 07.
//
// Untested on a real keyboard: built and checked against app/fake_sonix.mjs
// (app/tests/sonix_check.mjs) only.

export const SONIX_VID = 0x0c45;
export const LOADER = { vendorId: 0x0c45, productId: 0x7210, iface: 0 };   // chip loader after a cut-off update
export const ISP_IFACE = 3;                                                // in-place update channel of the running keyboard

export const IMAGE_SIZE = 0x7e000;   // 504 KB user flash; the 8 KB loader above it is never addressed
export const PAGE = 1024;
export const ERASE_PAGES = 504;      // what the official tool sends (capture); SonixFlasherC says 1008: not used
export const REPORT = 64;
export const CHUNKS = IMAGE_SIZE / REPORT;   // 8064
export const FOOTER_AT = 0x7dffc;
export const FOOTER = [0x55, 0x55, 0xaa, 0xaa];
export const RAM = [0x20000000, 0x20008000];

export const MAGIC = Uint8Array.from([0xaa, 0x55, 0xa5, 0x5a, 0xff, 0x00, 0x33, 0xcc]);
export const CMD = { VERSION: 0x01, COMPARE: 0x02, ERASE: 0x04, PROGRAM: 0x05, USER_MODE: 0x07 };
export const NEVER = { 0x03: "sets code security (read-out protection)", 0x06: "checksum read, not used by the maker's tool", 0x08: "sets code security (read-out protection)", 0x09: "reads code security" };

// Keyboards on this chip (chip-families.md section 2, other-brands.md C).
// `recipe`: an overlay recipe exists for one exact stock version.
export const SONIX_MODELS = [
  { vid: 0x0c45, pids: [0x80a2, 0x80b2], name: "AULA MINI 60 HE PRO", recipe: "aula-mini60hepro-v1.53" },
  { vid: 0x0c45, pids: [0x80a1], name: "AULA MINI 60 HE MAX", recipe: "aula-mini60hemax-v1.52" },
  { vid: 0x0c45, pids: [0x8032], name: "AULA MINI 60 HE" },
  { vid: 0x38a6, pids: [0x2729, 0x2742], name: "AULA F75 HE" },
  { vid: 0x0c45, pids: [0x80b1, 0x8043], name: "AJAZZ AK820 / AK980 MAX HE (Sonix version)" },
  { vid: 0x0c45, pids: [0x8092], name: "Epomaker HE80" },
  { vid: 0x0c45, pids: [0x80b5], name: "Langtu BOOM68" },
  { vid: 0x0c45, pids: [0x80ac], name: "Red Square Alumix 104 Yotei" },
  { vid: 0x0c45, pids: [0x80f4], name: "Dark Project Frame 83 Grim / Fable" },
  { vid: 0x0c45, pids: [0x0256], name: "IO Type 68 Magnetic" },
  { vid: 0x0c45, pids: [0x80d6], name: "IO Type 84 Magnetic" },
  { vid: 0x30fa, pids: [0x1440], name: "Fantech ATOM HE68 / HE68 Pro [ID likely]" },
];
export const sonixModel = (vid, pid) => SONIX_MODELS.find((m) => m.vid === vid && m.pids.includes(pid)) || null;

export class SonixRefused extends Error {}
const refuse = (m) => { throw new SonixRefused(m); };
const hex = (n, w = 4) => "0x" + n.toString(16).toUpperCase().padStart(w, "0");
const u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b.buffer ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b));
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const rd16 = (b, o) => b[o] | (b[o + 1] << 8);

// 16-bit sum of little-endian words: what the chip reports after a program step.
export function checksum16(b) {
  let s = 0;
  for (let i = 0; i + 1 < b.length; i += 2) s = (s + (b[i] | (b[i + 1] << 8))) & 0xffff;
  if (b.length & 1) s = (s + b[b.length - 1]) & 0xffff;
  return s;
}

export async function sha256hex(b) {
  const d = await globalThis.crypto.subtle.digest("SHA-256", u8(b));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

//--------------------------------------------------------------------+
// Image checks
//--------------------------------------------------------------------+

// USB IDs in the image's own device descriptor (12 01 ... VID PID). Some
// images keep it compressed (Fantech: HallJoy FIRMWARE_TRIAGE), then none.
export function usbIdsInImage(b) {
  const out = [];
  for (let i = 0; i + 18 <= b.length; i++) {
    if (b[i] !== 0x12 || b[i + 1] !== 0x01) continue;
    const bcd = rd16(b, i + 2);
    if (![0x0110, 0x0200, 0x0100, 0x0101].includes(bcd) || ![8, 16, 32, 64].includes(b[i + 7])) continue;
    const vid = rd16(b, i + 8), pid = rd16(b, i + 10);
    if ([0x0c45, 0x38a6, 0x30fa].includes(vid) && !out.some((x) => x.vid === vid && x.pid === pid)) out.push({ vid, pid });
  }
  return out;
}

// A whole SN34F280 user image, as the maker's updater writes it.
export function checkImage(bytes, what = "file") {
  const b = u8(bytes);
  const errors = [];
  if (b.length !== IMAGE_SIZE) errors.push(`The ${what} is ${b.length} bytes; a Sonix SN34F280 image is ${IMAGE_SIZE} (0x7E000).`);
  else {
    const sp = rd32(b, 0), reset = rd32(b, 4);
    if (!(sp > RAM[0] && sp <= RAM[1]) || sp & 3) errors.push(`The ${what}'s stack address ${hex(sp, 8)} is not in the chip's 32 KB of RAM.`);
    if (!(reset & 1) || reset < 0x100 || reset >= IMAGE_SIZE) errors.push(`The ${what}'s start address ${hex(reset, 8)} is not program code inside the image.`);
    if (FOOTER.some((v, i) => b[FOOTER_AT + i] !== v)) errors.push(`The ${what} has no end mark (55 55 AA AA at 0x7DFFC), which every whole Sonix image carries.`);
  }
  return { ok: errors.length === 0, errors, bytes: b, ids: errors.length ? [] : usbIdsInImage(b), checksum: checksum16(b) };
}

// Does this image belong to the keyboard with these IDs? "unknown" when the
// image does not say (then the user has to confirm).
export function imageFits(check, vid, pid) {
  if (!check.ids.length) return "unknown";
  return check.ids.some((x) => x.vid === vid && x.pid === pid) ? "yes" : "no";
}

//--------------------------------------------------------------------+
// The stock image out of the maker's updater (.exe): only read, never run.
// AULA's updater keeps it as RT_RCDATA resource 4000 (OpenAula FIRMWARE.md).
// The SN34F280_User.hex inside the updater's skin ZIP is a DIFFERENT generic
// image (HallJoy AULA_F75_HE_2026-11-13): it is never used.
//--------------------------------------------------------------------+
export function extractFromUpdater(exeBytes, wantId = 4000) {
  const b = u8(exeBytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] !== 0x4d || b[1] !== 0x5a) refuse("This is not a Windows program file (.exe).");
  const pe = dv.getUint32(0x3c, true);
  if (pe + 24 > b.length || dv.getUint32(pe, true) !== 0x4550) refuse("This .exe has no PE header.");
  const nsec = dv.getUint16(pe + 6, true), optSize = dv.getUint16(pe + 20, true), opt = pe + 24;
  const dd = opt + (dv.getUint16(opt, true) === 0x10b ? 96 : 112);
  const rsrcRva = dv.getUint32(dd + 16, true);
  const secs = [];
  for (let i = 0; i < nsec; i++) {
    const o = opt + optSize + i * 40;
    secs.push({ va: dv.getUint32(o + 12, true), size: Math.max(dv.getUint32(o + 8, true), dv.getUint32(o + 16, true)), raw: dv.getUint32(o + 20, true) });
  }
  const off = (rva) => { const s = secs.find((x) => rva >= x.va && rva < x.va + x.size); if (!s) refuse("The .exe's resources are damaged."); return s.raw + rva - s.va; };
  if (!rsrcRva) refuse("This .exe has no resources, so no firmware inside.");
  const base = off(rsrcRva);
  const entries = (d) => { const n = dv.getUint16(d + 12, true) + dv.getUint16(d + 14, true); return Array.from({ length: n }, (_, i) => [dv.getUint32(d + 16 + i * 8, true), dv.getUint32(d + 20 + i * 8, true)]); };
  for (const [tid, tptr] of entries(base)) {
    if (tid !== 10 || !(tptr & 0x80000000)) continue;
    for (const [nid, nptr] of entries(base + (tptr & 0x7fffffff))) {
      if (nid !== wantId || !(nptr & 0x80000000)) continue;
      for (const [, lptr] of entries(base + (nptr & 0x7fffffff))) {
        const rva = dv.getUint32(base + lptr, true), size = dv.getUint32(base + lptr + 4, true);
        const o = off(rva);
        return b.slice(o, o + size);
      }
    }
  }
  refuse(`No firmware found in this .exe (resource RCDATA ${wantId}). It may not be a Sonix updater.`);
}

// A file the user picked: the .bin itself, or the maker's updater .exe.
export function stockFromFile(bytes) {
  const b = u8(bytes);
  const img = b[0] === 0x4d && b[1] === 0x5a ? extractFromUpdater(b) : b;
  return checkImage(img, "stock file");
}

//--------------------------------------------------------------------+
// Frames and the guard
//--------------------------------------------------------------------+
export function frame(cmd, fields = []) {
  const f = new Uint8Array(REPORT);
  f[0] = cmd; f[1] = 0xaa; f[2] = 0x55; f[3] = 0x00;
  for (const [o, v, n] of fields) for (let i = 0; i < n; i++) f[o + i] = (v >>> (8 * i)) & 0xff;
  return f;
}
export const magicFrame = () => { const f = new Uint8Array(REPORT); f.set(MAGIC); return f; };
export const versionFrame = () => frame(CMD.VERSION, [[4, 0, 2]]);
export const compareFrame = () => frame(CMD.COMPARE, [[4, 0, 2]]);
export const eraseFrame = () => frame(CMD.ERASE, [[4, 0, 2], [8, ERASE_PAGES, 2]]);
export const programFrame = () => frame(CMD.PROGRAM, [[4, 0, 4], [8, CHUNKS, 4]]);
export const userModeFrame = () => frame(CMD.USER_MODE);

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const ALLOWED = [magicFrame(), versionFrame(), compareFrame(), eraseFrame(), programFrame(), userModeFrame()];

// Wraps a transport so that nothing but the known frames ever goes out.
// Raw chunks pass only between an ACKed 05 and the last of its 8064 chunks.
export function guarded(t) {
  let chunksLeft = 0;
  return {
    kind: t.kind,
    async set(f) {
      f = u8(f);
      if (f.length !== REPORT) refuse(`Not sent: a ${f.length}-byte report (always 64).`);
      if (chunksLeft > 0) { chunksLeft--; return t.set(f); }
      if (NEVER[f[0]] && f[1] === 0xaa && f[2] === 0x55) refuse(`Not sent: command ${hex(f[0], 2)} ${NEVER[f[0]]}.`);
      if (!ALLOWED.some((a) => same(a, f))) refuse(`Not sent: a frame this program does not know (${[...f.subarray(0, 12)].map((x) => x.toString(16).padStart(2, "0")).join(" ")}).`);
      return t.set(f);
    },
    async get() { return t.get(); },
    startChunks() { chunksLeft = CHUNKS; },
    get chunksLeft() { return chunksLeft; },
  };
}

// Reply to [cmd]: echo [cmd] AA 55 00, then FA FA FA FA.
export function replyOk(r, cmd) {
  return r && r.length >= 8 && r[0] === cmd && r[1] === 0xaa && r[2] === 0x55 && r[3] === 0 && r[4] === 0xfa && r[5] === 0xfa && r[6] === 0xfa && r[7] === 0xfa;
}

// 01 reply: data[8] = 0x20 (SN32 family marker), data[9] = 8 (SN34F280,
// SonixFlasherC chip table), code security at [12..13]. OpenAula and
// docs/SONIX.md: CS 0xFFFF is unlocked. Any other word is treated as locked:
// this program never sends the code-security commands, so a wrong guess
// could erase a chip it cannot unlock again.
export function parseVersion(r) {
  const cs = rd16(r, 12);
  return { family: r[8], chip: r[9], sn34f280: r[8] === 0x20 && r[9] === 0x08, cs, unlocked: cs === 0xffff };
}

//--------------------------------------------------------------------+
// Transports: WebHID (Windows: interface 3 is an HID collection there, the
// maker's tool uses HidD_SetFeature) and WebUSB (Linux / macOS: interface 3
// has no kernel driver on Linux, so it can be claimed; OpenAula used libusb).
//--------------------------------------------------------------------+
export function hidTransport(dev) {
  return {
    kind: "hid",
    async set(f) { await dev.sendFeatureReport(0, f); },
    async get() {
      const dv = await dev.receiveFeatureReport(0);
      let r = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      if (r.length === REPORT + 1 && r[0] === 0) r = r.subarray(1);   // some platforms keep the report ID byte
      return r.slice(0, REPORT);
    },
  };
}

export function usbTransport(dev, iface = ISP_IFACE) {
  const setup = (request) => ({ requestType: "class", recipient: "interface", request, value: 0x0300, index: iface });
  return {
    kind: "usb",
    async open() {
      if (!dev.opened) await dev.open();
      if (!dev.configuration) await dev.selectConfiguration(1);
      await dev.claimInterface(iface);
    },
    async set(f) { const r = await dev.controlTransferOut(setup(0x09), f); if (r.status !== "ok") throw new Error(`USB ${r.status}`); },
    async get() {
      const r = await dev.controlTransferIn(setup(0x01), REPORT);
      if (r.status !== "ok") throw new Error(`USB ${r.status}`);
      return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).slice(0, REPORT);
    },
  };
}

// Which WebHID device is interface 3? Not the keyboard (01/06), the media keys
// (0C / 01-80) or the settings channel (FF68). [guess: its usage page is not
// published; it is the only collection of the keyboard that has a feature
// report, because the maker's tool can send feature reports to it.]
export const ispHids = (devices, vid, pid) => devices.filter((d) => d.vendorId === vid && d.productId === pid && (d.collections || []).some((x) =>
  (x.featureReports || []).length && ![0x0001, 0x000c, 0xff68, 0xff60].includes(x.usagePage)));
export function pickIspHid(devices, vid, pid) {
  const c = ispHids(devices, vid, pid);
  return c.length === 1 ? c[0] : null;
}

//--------------------------------------------------------------------+
// The update itself
//--------------------------------------------------------------------+
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(t, f, cmd, { tries = 40, wait = 20 } = {}) {
  await t.set(f);
  for (let i = 0; i < tries; i++) {
    await sleep(wait);
    let r;
    try { r = await t.get(); } catch (e) { if (i === tries - 1) throw e; continue; }
    if (replyOk(r, cmd)) return r;
    if (r[0] === cmd && r[1] === 0xaa && r[4] !== 0 && r[4] !== 0xfa) refuse(`The keyboard answered command ${hex(cmd, 2)} with an error.`);
  }
  throw new Error(`No answer to command ${hex(cmd, 2)}.`);
}

/**
 * Put a whole image on a Sonix SN34F280 keyboard.
 *
 * @param transport  hidTransport / usbTransport (opened)
 * @param image      0x7E000 bytes: Soul overlay image or the stock image
 * @param opts.stock the maker's stock image for THIS keyboard, already saved
 *                   on the PC. Required: the flash cannot be read back.
 * @param opts.vid, opts.pid  the keyboard's IDs (from its normal mode); on the
 *                   loader (0C45:7210) give the model the stock file is for
 * @param opts.confirmUnknownModel true when the user confirmed a file that does
 *                   not name its keyboard
 * @returns {checksum, chunks, steps}
 */
export async function installImage(transport, image, opts = {}) {
  const { stock, vid, pid, onProgress = () => {}, log = () => {}, confirmUnknownModel = false } = opts;
  const img = checkImage(image, "file to install");
  if (!img.ok) refuse(img.errors[0]);
  if (!stock) refuse("The maker's stock file for this keyboard must be saved on this PC first. The keyboard's own flash cannot be read back, so it is the only way back.");
  const st = checkImage(stock, "stock file");
  if (!st.ok) refuse(st.errors[0]);
  for (const [c, what] of [[st, "stock file"], [img, "file to install"]]) {
    const fit = imageFits(c, vid, pid);
    if (fit === "no") refuse(`The ${what} is for ${c.ids.map((x) => `${hex(x.vid)}:${hex(x.pid)}`).join(", ")}, not this keyboard (${hex(vid)}:${hex(pid)}).`);
    if (fit === "unknown" && !confirmUnknownModel) refuse(`The ${what} does not say which keyboard it is for. Confirm it is the file for this exact keyboard first.`);
  }
  const t = guarded(transport);
  const steps = [];
  let erased = false;
  try {
    log("Opening the update channel");
    await t.set(magicFrame());
    await sleep(50);
    const v = parseVersion(await ask(t, versionFrame(), CMD.VERSION));
    steps.push("version");
    if (!v.sn34f280) refuse(`This is not a Sonix SN34F280 (chip ${hex(v.family, 2)}/${hex(v.chip, 2)}). Nothing was changed.`);
    if (!v.unlocked) refuse(`The chip's code security is set (${hex(v.cs)}). Soul never changes it. Nothing was changed.`);
    await t.set(compareFrame());   // send-only, as the maker's tool
    steps.push("compare");
    await sleep(20);
    log("Erasing (pages 0-503; the chip's loader above is not touched)");
    erased = true;
    const e = await ask(t, eraseFrame(), CMD.ERASE, { tries: 200, wait: 50 });
    steps.push("erase");
    if (rd16(e, 8) !== 0x0000) refuse(`Erase did not finish clean (blank check ${hex(rd16(e, 8))}).`);
    await ask(t, programFrame(), CMD.PROGRAM);
    steps.push("program");
    t.startChunks();
    for (let i = 0; i < CHUNKS; i++) {
      await t.set(img.bytes.subarray(i * REPORT, (i + 1) * REPORT));
      if (i % 64 === 63) onProgress((i + 1) / CHUNKS);
    }
    let fin = null;
    for (let i = 0; i < 100 && !fin; i++) {
      await sleep(20);
      try { const r = await t.get(); if (replyOk(r, CMD.PROGRAM)) fin = r; } catch { /* busy */ }
    }
    if (!fin) throw new Error("The keyboard did not confirm the write.");
    const csum = rd16(fin, 8);
    if (csum !== img.checksum) refuse(`Written data does not match the file (checksum ${hex(csum)}, file ${hex(img.checksum)}).`);
    steps.push("verify");
    log("Starting the new firmware");
    await t.set(userModeFrame());
    steps.push("user");
    return { checksum: csum, chunks: CHUNKS, steps };
  } catch (err) {
    if (!erased) {
      // nothing changed: leave the update channel, back to a normal keyboard
      try { await transport.set(userModeFrame()); } catch { /* it may already be back */ }
      err.nothingChanged = true;
    } else {
      // Erased: the keyboard stays in update mode (or comes back as 0C45:7210
      // after a replug). Do not start a half-written image; put stock back.
      err.needsStock = true;
    }
    err.steps = steps;
    throw err;
  }
}

// Way back: the stock file through the same channel (same checks).
export const putStockBack = (transport, stock, opts = {}) => installImage(transport, stock, { ...opts, stock });

//--------------------------------------------------------------------+
// Soul overlay: added to the user's own stock image (tools/sonix_overlay.py
// builds app/firmware/sonix/soul-sonix-overlay.json; the same checks here).
//--------------------------------------------------------------------+
export const HID_KEYS = (() => {
  const k = {};
  for (let i = 0; i < 26; i++) k[String.fromCharCode(97 + i)] = 0x04 + i;
  for (let i = 1; i <= 9; i++) k[String(i)] = 0x1e + i - 1;
  Object.assign(k, { 0: 0x27, enter: 0x28, esc: 0x29, backspace: 0x2a, tab: 0x2b, space: 0x2c, lctrl: 0xe0, lshift: 0xe1, lalt: 0xe2, rshift: 0xe5, up: 0x52, down: 0x51, left: 0x50, right: 0x4f });
  for (let i = 1; i <= 12; i++) k["f" + i] = 0x3a + i - 1;
  return k;
})();

export function encodeBL(from, to) {
  const off = to - (from + 4);
  if (off & 1) refuse("branch target not aligned");
  let imm = off >> 1;
  if (imm < -(1 << 23) || imm >= 1 << 23) refuse("branch out of range");
  imm &= (1 << 24) - 1;
  const s = (imm >> 23) & 1, i1 = (imm >> 22) & 1, i2 = (imm >> 21) & 1;
  const j1 = (1 ^ i1 ^ s) & 1, j2 = (1 ^ i2 ^ s) & 1;
  const h1 = 0xf000 | (s << 10) | ((imm >> 11) & 0x3ff), h2 = 0xd000 | (j1 << 13) | (j2 << 11) | (imm & 0x7ff);
  return Uint8Array.from([h1 & 0xff, h1 >> 8, h2 & 0xff, h2 >> 8]);
}

export function decodeBL(from, b) {
  const h1 = b[0] | (b[1] << 8), h2 = b[2] | (b[3] << 8);
  if ((h1 & 0xf800) !== 0xf000 || (h2 & 0xd000) !== 0xd000) return null;
  const s = (h1 >> 10) & 1, j1 = (h2 >> 13) & 1, j2 = (h2 >> 11) & 1;
  const i1 = 1 ^ (j1 ^ s), i2 = 1 ^ (j2 ^ s);
  let imm = (s << 23) | (i1 << 22) | (i2 << 21) | ((h1 & 0x3ff) << 11) | (h2 & 0x7ff);
  if (s) imm -= 1 << 24;
  return from + 4 + imm * 2;
}

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function decodeOverlay(json) {
  const bytes = b64(json.blob);
  // each recipe carries its own build (its own cave and stock addresses)
  const recipes = (json.recipes || []).map((r) => (r.overlay && r.overlay.blob ? { ...r, overlay: { ...r.overlay, bytes: b64(r.overlay.blob) } } : r));
  return { ...json, bytes, recipes };
}

// The overlay build that belongs to recipe r. A recipe without its own build
// (older files, test stand-ins) uses the top-level one (MINI 60 HE PRO V1.53).
export function overlayFor(overlay, r) {
  const b = r && r.overlay;
  if (!b) return overlay;
  return { ...overlay, base: b.base, entry: b.entry, size: b.size, sha256: b.sha256, bytes: b.bytes || b64(b.blob) };
}

function keyTable(img, r) {
  const t = img.subarray(r.defaultMap.at, r.defaultMap.at + r.defaultMap.len);
  for (const [k, v] of Object.entries(r.defaultMap.sanity)) if (t[+k] !== v) refuse("The key table in this stock file is not where the recipe says.");
  return t;
}
function indexOf(t, name) {
  const kc = HID_KEYS[name];
  if (kc === undefined) refuse(`Unknown key name '${name}'.`);
  const hits = []; t.forEach((v, i) => { if (v === kc) hits.push(i); });
  if (hits.length !== 1) refuse(hits.length ? `Key '${name}' is on more than one key.` : `This keyboard has no '${name}' key.`);
  return hits[0];
}

// settings: { qstop: [["a","d"],["w","s"]], qstopMs: 40, multi: [["f",3,20]], bypass: "esc" | null }
export function makeOverlayCfg(table, { qstop = [], qstopMs = 40, multi = [], bypass = "esc" } = {}) {
  if (qstop.length > 4 || multi.length > 4) refuse("At most 4 Quick Stop pairs and 4 Multi-tap keys.");
  if (!(qstopMs >= 1 && qstopMs <= 150)) refuse("Quick Stop time must be 1 to 150 ms.");
  const c = new Uint8Array(64);
  c.set([0x53, 0x58, 0x4f, 0x56, 1]);
  let flags = 0;
  for (let p = 0; p < 4; p++) {
    const o = 8 + p * 4;
    if (p < qstop.length) { const [a, b] = qstop[p]; c.set([indexOf(table, a), indexOf(table, b), HID_KEYS[a], HID_KEYS[b]], o); flags |= 1; }
    else c.set([0xff, 0xff, 0, 0], o);
  }
  for (let p = 0; p < 4; p++) {
    const o = 24 + p * 4;
    if (p < multi.length) {
      const [k, n, gap] = multi[p];
      if (!(n >= 2 && n <= 8 && gap >= 5 && gap <= 50)) refuse("Multi-tap: 2 to 8 presses, 5 to 50 ms apart.");
      c.set([indexOf(table, k), HID_KEYS[k], n, gap], o); flags |= 2;
    } else c.set([0xff, 0, 0, 0], o);
  }
  c[7] = 0xff;
  if (bypass) { c[7] = indexOf(table, bypass); flags |= 4; }
  c[5] = flags; c[6] = qstopMs;
  return c;
}

export async function findRecipe(stockBytes, overlay) {
  const h = await sha256hex(stockBytes);
  return { sha256: h, recipe: overlay.recipes.find((r) => r.sha256 === h) || null };
}

// The stock image + the overlay, with every check of tools/sonix_overlay.py.
export async function applyOverlay(stockBytes, overlay, settings = {}, recipes = overlay.recipes) {
  const stock = u8(stockBytes);
  const st = checkImage(stock, "stock file");
  if (!st.ok) refuse(st.errors[0]);
  const h = await sha256hex(stock);
  const r = recipes.find((x) => x.sha256 === h);
  if (!r) refuse(`Soul does not know the addresses in this stock version yet (SHA-256 ${h.slice(0, 16)}...). Each firmware version needs its own recipe; the plain update and the way back still work.`);
  if (rd32(stock, 0) !== r.sp || rd32(stock, 4) !== r.reset) refuse("The stock file's start differs from the recipe.");
  overlay = overlayFor(overlay, r);
  const [cave, caveLen] = r.cave;
  if (overlay.base !== cave || overlay.size > caveLen) refuse("The overlay was built for another place in flash.");
  if (stock.subarray(cave, cave + caveLen).some((x) => x)) refuse("The empty flash the overlay needs is not empty in this file.");
  const at = r.hook.at;
  if (!same([...stock.subarray(at, at + 4)], [...encodeBL(at, r.hook.stockTarget)])) refuse("The stock main loop is not where the recipe says.");
  const cfg = makeOverlayCfg(keyTable(stock, r), settings);
  const img = stock.slice();
  const blob = overlay.bytes.slice();
  blob.set(cfg, overlay.cfgOffset);
  img.set(blob, cave);
  img.set(encodeBL(at, overlay.entry), at);
  const report = checkPatched(stock, img, overlay, r);
  report.sha256 = await sha256hex(img);
  return { image: img, report, recipe: r };
}

// Prove: only the hook and the cave changed, vectors and end mark intact,
// the hook points at the overlay, the code is the built overlay byte for byte.
export function checkPatched(stock, img, overlay, r) {
  overlay = overlayFor(overlay, r);
  const p = checkImage(img, "patched image");
  if (!p.ok) refuse(p.errors[0]);
  const cave = r.cave[0], at = r.hook.at;
  let changed = 0;
  for (let i = 0; i < stock.length; i++) {
    if (stock[i] === img[i]) continue;
    changed++;
    if (!((i >= at && i < at + 4) || (i >= cave && i < cave + overlay.size))) refuse(`Byte ${hex(i, 5)} changed outside the hook and the overlay.`);
  }
  for (let i = 0; i < 0x100; i++) if (stock[i] !== img[i]) refuse("The vector table changed.");
  if (decodeBL(at, img.subarray(at, at + 4)) !== overlay.entry) refuse("The hook does not point at the overlay.");
  const code = img.slice(cave, cave + overlay.size);
  if (code[0] !== 0x53 || code[1] !== 0x58 || code[2] !== 0x4f || code[3] !== 0x56 || code[4] !== 1 || code[5] & ~7 || !(code[6] >= 1 && code[6] <= 150)) refuse("The overlay settings are not valid.");
  code.set(overlay.bytes.subarray(0, overlay.cfgSize), 0);
  if (!same([...code], [...overlay.bytes])) refuse("The overlay code in the image differs from the built overlay.");
  return { changedBytes: changed, identicalBytes: stock.length - changed, checksum: p.checksum, recipe: r.id };
}
