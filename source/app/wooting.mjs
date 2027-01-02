// Wooting 80HE and 60HE+: Soul goes on through Wooting's own factory
// bootloader, which sits at the start of the chip (80HE: 32 KB, 60HE+: 28 KB)
// and is never written by an update. So the case stays shut, and a held key
// combination at plug-in (80HE: Pause + Right arrow, 60HE+: Fn + Backspace)
// always brings the keyboard back to update mode, whatever the program on it
// does. The way back to stock is Wootility's own update.
//
// 60HE+ (bootloader 2.0): replies come as four 64-byte reports, blocks go as
// four 64-byte output reports, and LastBlock (cmd 8) answers 0x66
// "unsupported", so the check is the CRC-24 alone. Source:
// iris8721/wooting-spoof (commit 977f9c4, no licence: read as documentation
// only, no code taken), README sections 3-11 and
// docs/wooting-60he-plus-firmware-interface.md, which flashed a changed stock
// image onto a real 60HE+ this way and put stock back.
//
// Sources:
//  - research/any-keyboard-2026-12-16/wooting.md, section 2 (the protocol as
//    Soul HE implements it) and section 1 (IDs, flash map);
//  - Mewski/openwoot (MIT) commit 0a2e4d0, the source wooting.md cites:
//    crates/openwoot-host/src/bootloader/{command,port,session,upload}.rs
//    (command numbers, reply parsing, report sizes, upload checks, CRC-24)
//    and docs/protocol.md "Stock identification responder" (the stock
//    feature commands 0, 1, 2, 3, 19 and their answers).
//
// No device I/O here except through the HIDDevice handed in (WebHID); all
// checks are plain functions so they can be tested in node.
//
// GAPS (see GAPS below; a "blocking" gap makes the install refuse):
//  - There is NO read-back. The bootloader has no command that reads flash,
//    so the only check of a transfer is "last block written" + the
//    bootloader's CRC-24 over what it wrote (both compared with the image
//    before the image is marked complete). That is exactly what openwoot
//    does on real 80HEs. Not blocking.
//  - The stock firmware cannot be saved: neither the stock program nor the
//    bootloader hands flash back. The way back is Wootility's own update,
//    which downloads the stock firmware again. Not blocking.
//  - The command numbers (Ping 0 ... Serial 9) are not written out in
//    wooting.md; they come from openwoot's command.rs at the commit
//    wooting.md cites. Closed.

export const WOOTING_VID = 0x31e3;
export const MODE_MASK = 0xfff0;        // normal PID = base + mode (0, 1, 2)
export const UPDATE_NIBBLE = 0x0f;      // update mode PID = base | 0x0F
export const CONFIG_PAGE = 0xff55;      // stock firmware: interface 2, feature report 1
export const BOOT_PAGE = 0xffff;        // factory bootloader

export const baseOf = (pid) => pid & MODE_MASK;
export const isUpdateMode = (pid) => (pid & 0x0f) === UPDATE_NIBBLE;

// Models the factory-bootloader route is known for (wooting.md section 1)
export const MODELS = {
  0x1400: {
    name: "Wooting 80HE", boot: 0x140f, chip: "GigaDevice GD32F425",
    appBase: 0x08008000,          // block 0 lands here; the bootloader is 0x08000000-0x08007FFF
    serialPage: 0x080fe000,       // never written: the upload must end below it
    maxBlocks: 3936,              // (0x080FE000 - 0x08008000) / 256
    zeroWaitEnd: 0x08080000,      // code past it runs ~20x slower
    ram: [0x20000000, 0x20030000],
    combo: "Pause (the top-right key) + Right arrow",
    soulName: "Soul 80HE",        // the USB product name in Soul's build for it
    installable: true,
    firmware: { version: "2.19", file: "firmware/wooting/Soul-Wooting-80HE-v2.19.bin", sha256: "3afd8cc60a6a409107642707fa8c0852b52a9679b6f2ce5569bd57ffb42e7c99" },
  },
  0x1320: {
    name: "Wooting 60HE+", boot: 0x132f, chip: "GigaDevice GD32F303",
    appBase: 0x08007000,          // the bootloader is 0x08000000-0x08006FFF
    serialPage: 0x080fd000,       // Wooting's pages: 0x080FD000 (openwoot) or 0x080FF000 (wooting-spoof); never written
    maxBlocks: 912,               // Soul's own limit: (0x08040000 - 0x08007000) / 256, all code in zero-wait flash
    zeroWaitEnd: 0x08040000,
    ram: [0x20000000, 0x20010000], // 64 KB: the chip marking (VE) says 64 KB, openwoot says 96 KB; Soul uses 64
    combo: "Fn + Backspace",
    reportLen: 64,                // bootloader 2.0: 256-byte replies as four 64-byte reports
    lastBlock: "unsupported-ok",  // LastBlock answers 0x66 on bootloader 2.0: the CRC-24 is the check
    soulName: "Soul 60HE+",
    installable: true,
    firmware: { version: "2.19", file: "firmware/wooting/Soul-Wooting-60HEplus-v2.19.bin", sha256: "91f0b1d1d80a833ebafab2ff442b58599ddb8ce79787c7f8426ddc5669aad153" },
  },
  // Listed so the card can say why; never installable. offered: false keeps
  // Install off whatever else changes.
  0x1310: {
    // Round 5 (newer): Wooting's batch post "The 60HE has become the 60HE+"
    // says the only physical change is the PCBA (screw-in stabilisers), and
    // two 60HE+ reviews name its GD32F303 (modding.fr 2024-05-26: GD32F303VET6).
    // So the 60HE (ARM) most likely has that chip too, but its bootloader
    // (version, report size) and its key wiring have never been seen, and
    // Wootility's files (wootility.io) were not reachable: still not offered.
    name: "Wooting 60HE (ARM)", boot: 0x131f, chip: "not published (guessed GigaDevice GD32F303, like the 60HE+)",
    appBase: 0x08007000, serialPage: 0x08007000, maxBlocks: 0, zeroWaitEnd: 0x08007000, ram: [0x20000000, 0x20000000],
    combo: "Fn + Backspace", installable: false, offered: false, firmware: null,
    why: "Not offered. Its chip is only guessed (probably the 60HE+'s GD32F303: Wooting says the 60HE+ changed only the circuit board for screw-in stabilisers) and its update mode and key wiring have not been seen. One look at its stock firmware file would settle it.",
  },
  0x1230: {
    name: "Wooting Two HE (ARM)", boot: 0x123f, chip: "not published (guessed GigaDevice GD32F303 class)",
    appBase: 0x08007000, serialPage: 0x08007000, maxBlocks: 0, zeroWaitEnd: 0x08007000, ram: [0x20000000, 0x20000000],
    combo: "not documented", installable: false, offered: false, firmware: null,
    why: "Not offered. Its chip is only guessed and its update mode has not been seen. One look at its stock firmware file would settle it.",
  },
  0x1340: {
    name: "Wooting 60HE v2", boot: 0x134f, chip: "not published",
    appBase: 0x08000000, serialPage: 0x08000000, maxBlocks: 0, zeroWaitEnd: 0x08000000, ram: [0x20000000, 0x20000000],
    combo: "not documented", installable: false, offered: false, firmware: null,
    why: "Not offered. Its updates are reported to be signed (a secure bootloader with certificate attestation), so only Wooting's own firmware goes on. Nothing is sent to it.",
  },
  0x1410: {
    name: "Wooting 80HE+", boot: 0x141f, chip: "not published",
    appBase: 0x08000000, serialPage: 0x08000000, maxBlocks: 0, zeroWaitEnd: 0x08000000, ram: [0x20000000, 0x20000000],
    combo: "not documented", installable: false, offered: false, firmware: null,
    why: "Not offered. Its updates are reported to be signed (a secure bootloader with certificate attestation), so only Wooting's own firmware goes on. Nothing is sent to it.",
  },
};
export const modelOf = (pid) => MODELS[baseOf(pid)] || null;
export const bootPidOf = (pid) => baseOf(pid) | UPDATE_NIBBLE;

// Gaps in what is known. A gap with blocking: true makes installImage and
// the install button refuse. None is blocking for the 80HE now.
export const GAPS = [
  { id: "readback", blocking: false, text: "The bootloader cannot read flash back. The check after writing is the bootloader's own count of blocks written and its CRC-24 over them, compared with the file before the new firmware is allowed to start (as openwoot does on real 80HEs)." },
  { id: "stock-copy", blocking: false, text: "The stock firmware cannot be copied off the keyboard (neither the stock program nor the bootloader reads flash out). The way back is Wootility's own update, which downloads Wooting's firmware again." },
];
export const blockingGaps = (pid) => {
  const m = modelOf(pid);
  const g = GAPS.filter((x) => x.blocking);
  if (m && (!m.installable || m.offered === false)) g.push({ id: m.offered === false ? "not-offered" : "no-build", blocking: true, text: m.why });
  return g;
};

//--------------------------------------------------------------------+
// CRC-24 the bootloader reports (XMEGA NVM style, 16-bit LE words)
//--------------------------------------------------------------------+
export function crc24(bytes) {
  let crc = 0;
  for (let i = 0; i < bytes.length; i += 2) {
    const w = bytes[i] | ((i + 1 < bytes.length ? bytes[i + 1] : 0) << 8);
    const fb = crc & 0x800000 ? 0x80001b : 0;
    crc = (((crc << 1) & 0xfffffe) ^ w ^ fb) & 0xffffff;
  }
  return crc;
}

//--------------------------------------------------------------------+
// Images
//--------------------------------------------------------------------+
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");

// Intel HEX -> { base, bytes } (one contiguous area, gaps filled with 0xFF)
export function parseIntelHex(text) {
  let upper = 0, ended = false;
  const recs = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (ended) throw new Error("This HEX file has records after its end.");
    if (line[0] !== ":" || line.length < 11 || line.length % 2 === 0) throw new Error("This is not an Intel HEX file.");
    const b = Uint8Array.from(line.slice(1).match(/../g).map((h) => parseInt(h, 16)));
    if (b.some((x) => Number.isNaN(x)) || b.length !== b[0] + 5) throw new Error("This HEX file has a broken line.");
    if ((b.reduce((s, x) => s + x, 0) & 255) !== 0) throw new Error("This HEX file has a line with a wrong check sum.");
    const n = b[0], off = (b[1] << 8) | b[2], type = b[3], data = b.subarray(4, 4 + n);
    if (type === 0) recs.push({ addr: (upper + off) >>> 0, data });
    else if (type === 1) ended = true;
    else if (type === 4) upper = ((data[0] << 24) | (data[1] << 16)) >>> 0;
    else if (type === 2) upper = ((data[0] << 12) | (data[1] << 4)) >>> 0;
    else if (type !== 5 && type !== 3) throw new Error("This HEX file has a record type this program does not read.");
  }
  if (!recs.length) throw new Error("This HEX file has no data.");
  const base = Math.min(...recs.map((r) => r.addr));
  const end = Math.max(...recs.map((r) => r.addr + r.data.length));
  if (end - base > 4 * 1024 * 1024) throw new Error("This HEX file spans more than the chip.");
  const bytes = new Uint8Array(end - base).fill(0xff);
  const seen = new Uint8Array(end - base);
  for (const r of recs) {
    const o = r.addr - base;
    if (seen.subarray(o, o + r.data.length).some((x) => x)) throw new Error("This HEX file writes the same address twice.");
    seen.fill(1, o, o + r.data.length);
    bytes.set(r.data, o);
  }
  return { base, bytes };
}

// Does `b` hold the ASCII text `s`?
function hasText(b, s) {
  const n = [...s].map((c) => c.charCodeAt(0));
  outer: for (let i = b.indexOf(n[0]); i >= 0 && i + n.length <= b.length; i = b.indexOf(n[0], i + 1)) {
    for (let j = 1; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}

// Check an image for the factory bootloader of `pid`'s model and pad it to
// whole blocks. `bytes` is a .bin that starts at the model's app base, or
// { base, bytes } (from a HEX file). Throws with the reason on anything that
// could put code below the app base, over the serial page, or that would
// not start. Returns { blocks: Uint8Array[], count, crc, size, sp, reset }.
export function checkImage(input, pid) {
  const m = modelOf(pid);
  if (!m || !m.installable || m.offered === false) throw new Error("This is not a Wooting model this program installs on.");
  let base = m.appBase, b = input;
  if (input && input.bytes) { base = input.base; b = input.bytes; }
  b = b instanceof Uint8Array ? b : new Uint8Array(b);
  if (base < m.appBase)
    throw new Error(`This image starts at ${hex8(base)}, below ${hex8(m.appBase)}: that is Wooting's bootloader, which is never written. Nothing was written.`);
  if (base !== m.appBase)
    throw new Error(`This image starts at ${hex8(base)}; the bootloader writes the first block to ${hex8(m.appBase)}. Nothing was written.`);
  if (b.length < 0x200) throw new Error("This image is cut short. Nothing was written.");
  // A Soul build for another Wooting model (its USB name is in it) would
  // start at the wrong address here: refuse it
  const other = Object.values(MODELS).find((o) => o !== m && o.soulName && hasText(b, o.soulName) && !hasText(b, m.soulName));
  if (other) throw new Error(`This is Soul's build for the ${other.name}, not for the ${m.name}. Nothing was written.`);
  const sp = le32(b, 0), reset = le32(b, 4);
  // A program linked for 0x08000000 (a whole-chip image, or one for another
  // bootloader) would have its vectors below the app base: refuse it
  if (reset < m.appBase && reset >= 0x08000000)
    throw new Error(`This image is built to run from ${hex8(reset & ~0xff)}, inside Wooting's bootloader (below ${hex8(m.appBase)}). It is not a build for this keyboard. Nothing was written.`);
  if (sp <= m.ram[0] || sp > m.ram[1] || sp & 3)
    throw new Error("This image does not start like a program for this keyboard's chip (its stack is outside the chip's RAM). Nothing was written.");
  if ((reset & 1) !== 1 || reset < m.appBase || reset >= m.appBase + b.length || reset >= m.zeroWaitEnd)
    throw new Error(`This image does not start inside itself at ${hex8(m.appBase)} (start ${hex8(reset)}). Nothing was written.`);
  const count = Math.ceil(b.length / 256);
  if (count < 1 || count > m.maxBlocks || m.appBase + count * 256 > m.serialPage)
    throw new Error(`This image is ${b.length} bytes: more than the ${m.maxBlocks} blocks below the keyboard's serial page. Nothing was written.`);
  const padded = new Uint8Array(count * 256).fill(0xff);
  padded.set(b);
  const blocks = [];
  for (let i = 0; i < count; i++) blocks.push(padded.subarray(i * 256, i * 256 + 256));
  return { blocks, count, crc: crc24(padded), size: b.length, sp, reset, padded };
}

// Where the bootloader puts block i (it is given block numbers, never
// addresses). Every block is checked against the app area before it goes.
export function blockAddress(pid, i, count) {
  const m = modelOf(pid);
  const a = m.appBase + i * 256;
  if (!Number.isInteger(i) || i < 0 || a < m.appBase || a + 256 > m.serialPage || i >= count)
    throw new Error(`Block ${i} would land outside ${hex8(m.appBase)}-${hex8(m.serialPage)}. Stopped.`);
  return a;
}

//--------------------------------------------------------------------+
// Stock firmware: feature commands on interface 2 (usage page 0xFF55)
//--------------------------------------------------------------------+
// SET_REPORT feature report 1: D1 DA <cmd> <arg u32 LE>; the answer is an
// input report (id 1-6): D1 DA <cmd> <status> <len u16 LE> <payload>
export const STOCK = { ping: 0, version: 1, toUpdate: 2, serial: 3, settings: 19 };
export const STOCK_OK = 0x88;

export function stockRequest(cmd, arg = 0) {
  const r = new Uint8Array(7);
  r.set([0xd1, 0xda, cmd, arg & 255, (arg >>> 8) & 255, (arg >>> 16) & 255, (arg >>> 24) & 255]);
  return r;
}
// Enter update mode: cmd 2 with option bits 0. Bit 1 would switch the
// recovery key combination off for one start, so the arg is always 0.
export const stockToUpdate = () => stockRequest(STOCK.toUpdate, 0);

export function parseStockReply(u8) {
  if (!u8 || u8.length < 6 || u8[0] !== 0xd1 || u8[1] !== 0xda) return null;
  const len = u8[4] | (u8[5] << 8);
  return { cmd: u8[2], status: u8[3], payload: u8.slice(6, 6 + len) };
}
export const stockVersion = (p) => (p && p.length >= 3 ? `${p[0]}.${p[1]}.${p[2]}` : null);
// Serial selector 0: supplier u16, year, week, product u16, revision u16, product id u16, stage
export function stockSerial(p) {
  if (!p || p.length < 11) return null;
  const u16 = (o) => p[o] | (p[o + 1] << 8);
  return { supplier: u16(0), year: p[2], week: p[3], product: u16(4), revision: u16(6), productId: u16(8), stage: p[10] };
}

//--------------------------------------------------------------------+
// Factory bootloader: feature report 0, 7 bytes DF DB <cmd> <param u32 LE>;
// a 256-byte reply DF DB <echo|FF> <status> <len> <body> in one 256-byte
// input report (bootloader 2.3) or four 64-byte ones (2.0)
//--------------------------------------------------------------------+
export const BL = { ping: 0, version: 1, startUpload: 2, writeBlock: 3, crc: 4, reboot: 5, unlock: 6, lastBlock: 8, serial: 9 };
export const BL_OK = 0x88;
export const UNLOCK_KEY = 0xffaaffbb;
export const MARK_COMPLETE = 1;
const BL_NAME = Object.fromEntries(Object.entries(BL).map(([k, v]) => [v, k]));

export function blRequest(cmd, param = 0) {
  const r = new Uint8Array(7);
  r.set([0xdf, 0xdb, cmd, param & 255, (param >>> 8) & 255, (param >>> 16) & 255, (param >>> 24) & 255]);
  return r;
}
export class Refused extends Error {
  constructor(cmd, status) { super(`Wooting's bootloader refused ${BL_NAME[cmd] || cmd} (status 0x${status.toString(16)}).`); this.status = status; this.cmd = cmd; }
}
export function parseBlReply(cmd, r) {
  if (!r || r.length < 5 || r[0] !== 0xdf || r[1] !== 0xdb || (r[2] !== cmd && r[2] !== 0xff))
    throw new Error(`Wooting's bootloader gave an answer this program does not understand (to ${BL_NAME[cmd] || cmd}).`);
  if (r[3] !== BL_OK) throw new Refused(cmd, r[3]);
  if (5 + r[4] > r.length) throw new Error("Wooting's bootloader gave a short answer.");
  return r.slice(5, 5 + r[4]);
}
const u32le = (b) => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
const view = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);

// A session with the factory bootloader on a WebHID device (31E3:xx0F)
export class WootingBootloader {
  constructor(dev, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.dev = dev; this.sleep = sleep; this.reportLen = null; this.queue = []; this.wake = null;
    this.onReport = (e) => { this.queue.push(view(e.data).slice()); this.wake?.(); };
    dev.addEventListener("inputreport", this.onReport);
  }
  close() { this.dev.removeEventListener?.("inputreport", this.onReport); }
  async nextReport(ms) {
    const until = Date.now() + ms;
    while (!this.queue.length) {
      const left = until - Date.now();
      if (left <= 0) return null;
      await new Promise((res) => { this.wake = res; setTimeout(res, Math.min(left, 50)); });
      this.wake = null;
    }
    return this.queue.shift();
  }
  async send(cmd, param) {
    this.queue.length = 0;    // a reply left over from before would be taken for this one's
    await this.dev.sendFeatureReport(0, blRequest(cmd, param));
  }
  // Every report of a reply is read (the bootloader drops the next command
  // otherwise); the report size is taken from the first reply of a session
  async exchange(cmd, param = 0, ms = 4000) {
    await this.send(cmd, param);
    const reply = [];
    while (reply.length < 256) {
      const r = await this.nextReport(ms);
      if (!r || !r.length) throw new Error(`Wooting's bootloader did not answer (${BL_NAME[cmd] || cmd}).`);
      if (this.reportLen == null) {
        if (r.length !== 64 && r.length !== 256) throw new Error(`Wooting's bootloader answers in ${r.length}-byte reports; this program knows the 64- and 256-byte kinds only. Nothing was written.`);
        this.reportLen = r.length;
      } else if (r.length !== this.reportLen) throw new Error("Wooting's bootloader changed its report size mid-way.");
      reply.push(...r);
    }
    return parseBlReply(cmd, Uint8Array.from(reply.slice(0, 256)));
  }
  async ping() {
    for (let i = 1; ; i++) {
      try { return await this.exchange(BL.ping, 0, 1000); } catch (e) {
        if (i >= 5) throw e;
        await this.sleep(500);
      }
    }
  }
  async optional(cmd, param) { try { return await this.exchange(cmd, param); } catch (e) { if (e instanceof Refused) return null; throw e; } }
  // What it reports: why it is in update mode, its version, its serial
  async state() {
    const p = await this.ping();
    const flags = p.length > 1 ? p[1] : null;
    const v = await this.optional(BL.version, 0);
    const s = await this.optional(BL.serial, 0);
    return {
      flags, comboHeld: flags != null && !!(flags & 1), fromFirmware: flags != null && !!(flags & 2), noFirmware: flags != null && !!(flags & 4),
      version: v ? [...v].join(".") : null, serial: s ? new TextDecoder().decode(s).replace(/\0+$/, "") : null, reportLen: this.reportLen,
    };
  }
  async crc() { const b = await this.exchange(BL.crc, 0); if (b.length < 3) throw new Error("Short CRC answer."); return b[0] | (b[1] << 8) | (b[2] << 16); }

  // Write an image checked by checkImage(). From StartUpload on the old
  // program counts as invalid, so the keyboard stays in update mode at every
  // start until an upload completes: an interrupted install is safe.
  async install(pid, img, progress = () => {}) {
    const gaps = blockingGaps(pid);
    if (gaps.length) throw new Error(gaps.map((g) => g.text).join(" ") + " Nothing was written.");
    const m = modelOf(pid);
    if (!img || !img.count || img.count > m.maxBlocks || img.blocks.length !== img.count || img.blocks.some((b) => b.length !== 256))
      throw new Error("The image was not checked for this keyboard. Nothing was written.");
    if (!this.reportLen) await this.ping();
    if (m.reportLen && this.reportLen !== m.reportLen)
      throw new Error(`This update mode answers in ${this.reportLen}-byte reports; Wooting's ${m.name} bootloader answers in ${m.reportLen}-byte ones. It may be another model. Nothing was written.`);
    await this.exchange(BL.unlock, UNLOCK_KEY);
    await this.exchange(BL.startUpload, img.count);
    for (let i = 0; i < img.count; i++) {
      blockAddress(pid, i, img.count);
      for (let o = 0; o < 256; o += this.reportLen) await this.dev.sendReport(0, img.blocks[i].subarray(o, o + this.reportLen));
      await this.exchange(BL.writeBlock, i);
      if (i % 16 === 0 || i === img.count - 1) progress((i + 1) / img.count, `Writing block ${i + 1} of ${img.count}`);
    }
    // The check: the last block it wrote and its CRC-24 over what it wrote.
    // The 60HE+'s bootloader 2.0 has no LastBlock (0x66, "unsupported"):
    // there every block was acknowledged in order and the CRC-24 decides.
    let last;
    try { last = await this.exchange(BL.lastBlock, 0); } catch (e) {
      if (!(m.lastBlock === "unsupported-ok" && e instanceof Refused && e.status === 0x66)) throw e;
      last = null;
    }
    if (last && (last.length < 4 || u32le(last) !== img.count - 1))
      throw new Error(`Wooting's bootloader says the last block written was ${last.length >= 4 ? u32le(last) : "?"}, not ${img.count - 1}. The new firmware was not allowed to start; the keyboard stays in update mode. Try again.`);
    const crc = await this.crc();
    if (crc !== img.crc)
      throw new Error(`What Wooting's bootloader wrote does not match the file (CRC-24 0x${crc.toString(16)} vs 0x${img.crc.toString(16)}). The new firmware was not allowed to start; the keyboard stays in update mode. Try again.`);
    progress(1, "Checked. Starting the new firmware");
    // Only now: mark complete and restart (no answer: it resets at once)
    await this.send(BL.reboot, MARK_COMPLETE).catch(() => {});
  }
}

// Ask the stock firmware one feature command and wait for its answer on the
// same interface. Returns the payload, or null if it did not answer.
export async function stockAsk(dev, cmd, arg = 0, ms = 1000) {
  let got = null, wake = null;
  const on = (e) => { const r = parseStockReply(view(e.data)); if (r && r.cmd === cmd) { got = r; wake?.(); } };
  dev.addEventListener("inputreport", on);
  try {
    await dev.sendFeatureReport(1, stockRequest(cmd, arg));
    const until = Date.now() + ms;
    while (!got && Date.now() < until) await new Promise((res) => { wake = res; setTimeout(res, 50); });
  } finally { dev.removeEventListener?.("inputreport", on); }
  return got && got.status === STOCK_OK ? got.payload : null;
}
