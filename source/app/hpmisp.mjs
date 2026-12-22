// HPMicro ROM USB ISP: the recovery mode built into every HPMicro chip
// (HPM5300 and others). With the BOOT strap set (HPM5300: PA03 high, PA02
// low) the chip's ROM starts as a USB HID device, VID 0x34B7, PID = chip
// family (HPM5300 = 5), and lets a PC read and write its memories.
//
// BETA (round 5). Nothing here has run on a real keyboard. The Soul HE app
// offers it in the "open the case once" box (app/opencaseui.mjs), which
// first saves the whole chip twice and checks that the ROM erases before it
// writes (app/opencase.mjs). installSoul() refuses unless it is called with
// { beta: true } (that box) or { research: true } (tests).
//
// Protocol: from the hpm_isp crate 0.5.0 (MIT, tfx2001, crates.io), which
// talks to the same ROM. Only three of its commands are ever sent here:
// ConfigureMemory (3), WriteMemory (4) and ReadMemory (5). Memories: ILM
// (only the 12-byte flash set-up block at 0x200, as hpm_isp does) and XPI0
// (the flash). Never OTP, never fuses, never any other command: send()
// throws before anything goes out if asked to.
//
// HID framing (hpm_isp hid.rs): host to device = report 1, device to host =
// report 2. Each report: [type, length lo, length hi, payload 512].
// Types: 0xA1 ack, 0xA2 nak, 0xA3 abort, 0xA5 payload. A payload is a
// packet: [cmd, arg count, cmd type (0 command+data, 1 data only, 2 response
// only), 0, 508 bytes]; length = 4 + the bytes used. Every payload packet is
// answered with an ack report, both ways.
//
// The honest rule (docs/HPM.md): the maker's update files (.mg) are partly
// encrypted, so they are no way back. This route installs only after it has
// read the whole flash twice, got the same bytes both times, and checked the
// stock image is unsigned and not encrypted. The saved copy is the only way
// back; installSoul() demands it.

export const HPM_VID = 0x34b7;
export const HPM_FAMILY = { 1: "HPM6700/6400", 2: "HPM6300", 3: "HPM6200", 4: "HPM6800", 5: "HPM5300", 6: "HPM6E00" };
export const HPM5300_PID = 5;
export const HPM_FILTERS = [{ vendorId: HPM_VID, productId: HPM5300_PID }];
export const HPM_ROUTE = { research: false, beta: true, uiExposed: true, chip: "HPM5300", flashSize: 1 << 20 };

export const MEM = Object.freeze({ ILM: 0x0, XPI0: 0x10000 });
const MEM_BASE = { [MEM.ILM]: 0x0, [MEM.XPI0]: 0x80000000 };
export const FLASH_BASE = 0x80000000;
export const FLASH_SIZE = 1 << 20;
const SECTOR = 4096;
const CMD = Object.freeze({ configureMemory: 3, writeMemory: 4, readMemory: 5 });
const ALLOWED_CMDS = new Set(Object.values(CMD));
const T = Object.freeze({ ack: 0xa1, nak: 0xa2, abort: 0xa3, payload: 0xa5 });
const REPORT_OUT = 1, REPORT_IN = 2, PAYLOAD = 512, PKT_DATA = 508;
const CFG_ADDR = 0x200;   // where hpm_isp puts the flash set-up block in ILM

// XPI NOR set-up blocks the ROM is asked to use, tried in order. The first
// is HPMicro's for the flash inside an HPM53x1 package (pin group 2,
// hpm_sdk hpm5300evk board.c); the second the same flash type on pin group 1
// (an outside flash chip). A block is kept only if the flash then reads back
// a valid option block (tag 0xFCF9) at 0x400.
export const NOR_CONFIGS = [
  { name: "flash in the package (pin group 2)", words: [0xfcf90002, 0x00000005, 0x00001000] },
  { name: "outside flash (pin group 1)", words: [0xfcf90002, 0x00000005, 0x00000000] },
];

export class IspError extends Error {}
export class Refused extends Error {}   // the chip or its stock firmware is one we will not touch

const u8 = (d) => (d instanceof Uint8Array ? d : d instanceof DataView ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d.buffer || d));
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const hex = (v, n = 8) => "0x" + (v >>> 0).toString(16).padStart(n, "0");

export class HpmIsp {
  constructor(dev, { timeout = 3000 } = {}) {
    this.dev = dev; this.timeout = timeout; this.queue = []; this.wake = null; this.configured = null; this.log = [];
    this.onReport = (e) => { if (e.reportId === REPORT_IN) { this.queue.push(u8(e.data).slice()); this.wake?.(); } };
  }
  get family() { return this.dev.vendorId === HPM_VID ? HPM_FAMILY[this.dev.productId] || null : null; }
  // Size of output report 1 from the HID descriptor (515 when unknown):
  // short reports are padded, as hidapi does on Windows.
  outLen() {
    for (const c of this.dev.collections || []) for (const r of c.outputReports || [])
      if (r.reportId === REPORT_OUT) { const bits = (r.items || []).reduce((s, i) => s + i.reportSize * i.reportCount, 0); if (bits) return bits >> 3; }
    return 3 + PAYLOAD;
  }
  async open() {
    if (this.dev.vendorId !== HPM_VID) throw new Refused("This is not an HPMicro chip in its ROM recovery mode.");
    if (this.dev.productId !== HPM5300_PID)
      throw new Refused(`This is an ${HPM_FAMILY[this.dev.productId] || "unknown HPMicro"} chip in recovery mode. Soul HPM is built for the HPM5300 only. Nothing was sent.`);
    if (!this.dev.opened) await this.dev.open();
    this.dev.addEventListener("inputreport", this.onReport);
    return this;
  }
  async close() { this.dev.removeEventListener?.("inputreport", this.onReport); try { await this.dev.close(); } catch { /* gone */ } }

  async next() {
    const until = Date.now() + this.timeout;
    while (!this.queue.length) {
      const left = until - Date.now();
      if (left <= 0) throw new IspError("The chip stopped answering.");
      await new Promise((r) => { this.wake = r; setTimeout(r, Math.min(left, 50)); });
      this.wake = null;
    }
    return this.queue.shift();
  }
  async raw(type, payload = null) {
    const out = new Uint8Array(this.outLen());
    out[0] = type;
    if (payload) { out[1] = payload.length & 255; out[2] = payload.length >> 8; out.set(payload, 3); }
    await this.dev.sendReport(REPORT_OUT, out);
  }
  // One packet out, then the chip's ack
  async sendPacket(cmd, argc, ctype, body) {
    if (!ALLOWED_CMDS.has(cmd)) throw new IspError(`Command ${cmd} is not one this program sends.`);
    if (body.length > PKT_DATA) throw new IspError("Packet too long.");
    const p = new Uint8Array(4 + body.length);
    p[0] = cmd; p[1] = argc; p[2] = ctype; p.set(body, 4);
    await this.raw(T.payload, p);
    const a = await this.next();
    if (a[0] === T.ack) return;
    throw new IspError(a[0] === T.nak ? "The chip said no (NAK)." : a[0] === T.abort ? "The chip stopped the transfer (abort)." : `Unexpected answer type ${hex(a[0], 2)}.`);
  }
  // One payload packet in, then our ack. Returns the packet's data bytes.
  async recvPacket() {
    const r = await this.next();
    if (r[0] !== T.payload) throw new IspError(`Expected data from the chip, got type ${hex(r[0], 2)}.`);
    const len = le16(r, 1);
    if (len < 4 || len > PAYLOAD) throw new IspError("Bad packet length from the chip.");
    await this.raw(T.ack);
    return r.slice(3 + 4, 3 + len);
  }
  async status(what) {
    const d = await this.recvPacket();
    const s = d.length >= 4 ? le32(d, 0) : 0xffffffff;
    if (s !== 0) throw new IspError(`${what}: the chip answered status ${hex(s)}.`);
  }
  checkTarget(mem, start, len, write) {
    if (mem === MEM.ILM) {
      if (!write || start !== CFG_ADDR || len !== 12) throw new IspError("Only the flash set-up block may go to ILM.");
      return;
    }
    if (mem !== MEM.XPI0) throw new IspError(`Memory ${hex(mem)} is not one this program touches.`);
    if (start < FLASH_BASE || len < 0 || start + len > FLASH_BASE + FLASH_SIZE) throw new IspError("Address outside the flash.");
    if (write && ((start - FLASH_BASE) % SECTOR || len % SECTOR)) throw new IspError("Flash writes must be whole 4 KB sectors.");
  }

  async configureMemory(mem, cfgAddr) {
    const b = new Uint8Array(8); put32(b, 0, mem); put32(b, 4, cfgAddr);
    this.log.push(["configure", mem, cfgAddr]);
    await this.sendPacket(CMD.configureMemory, 2, 2, b);
    await this.status("Flash set-up");
  }
  async writeMemory(mem, offset, data, onProgress) {
    const start = (MEM_BASE[mem] + offset) >>> 0;
    this.checkTarget(mem, start, data.length, true);
    this.log.push(["write", mem, start, data.length]);
    const head = new Uint8Array(12); put32(head, 0, start); put32(head, 4, data.length); put32(head, 8, mem);
    let done = Math.min(data.length, PKT_DATA - 12);
    const first = new Uint8Array(12 + done); first.set(head); first.set(data.subarray(0, done), 12);
    await this.sendPacket(CMD.writeMemory, 3, 0, first);
    onProgress?.(done, data.length);
    while (done < data.length) {
      const n = Math.min(PKT_DATA, data.length - done);
      await this.sendPacket(CMD.writeMemory, 0, 1, data.subarray(done, done + n));
      done += n; onProgress?.(done, data.length);
    }
    await this.status(`Write at ${hex(start)}`);
  }
  async readMemory(mem, offset, len, onProgress) {
    const start = (MEM_BASE[mem] + offset) >>> 0;
    this.checkTarget(mem, start, len, false);
    this.log.push(["read", mem, start, len]);
    const b = new Uint8Array(12); put32(b, 0, start); put32(b, 4, len); put32(b, 8, mem);
    await this.sendPacket(CMD.readMemory, 3, 0, b);
    await this.status(`Read at ${hex(start)}`);
    const out = new Uint8Array(len);
    let got = 0;
    while (got < len) {
      const d = await this.recvPacket();
      if (!d.length || d.length > len - got) throw new IspError("The chip sent the wrong amount of data.");
      out.set(d, got); got += d.length; onProgress?.(got, len);
    }
    return out;
  }

  // Set the flash up (hpm_isp's order: block to ILM 0x200, then configure
  // XPI0 from it). A set-up counts only if the option block then reads back.
  async setupFlash() {
    const errors = [];
    for (const c of NOR_CONFIGS) {
      const blk = new Uint8Array(12); c.words.forEach((w, i) => put32(blk, i * 4, w));
      try {
        await this.writeMemory(MEM.ILM, CFG_ADDR, blk);
        await this.configureMemory(MEM.XPI0, MEM_BASE[MEM.ILM] + CFG_ADDR);
        const opt = await this.readMemory(MEM.XPI0, 0x400, 16);
        if ((le32(opt, 0) >>> 16) === 0xfcf9) { this.configured = c; return c; }
        errors.push(`${c.name}: no option block at 0x400`);
      } catch (e) {
        if (!(e instanceof IspError)) throw e;
        errors.push(`${c.name}: ${e.message}`);
      }
    }
    throw new Refused(`Could not read the flash (${errors.join("; ")}). Without a readable copy of the stock firmware there is no way back, so nothing was written.`);
  }
  async readFlash(onProgress, chunk = 64 * 1024) {
    const out = new Uint8Array(FLASH_SIZE);
    for (let at = 0; at < FLASH_SIZE; at += chunk) {
      out.set(await this.readMemory(MEM.XPI0, at, chunk), at);
      onProgress?.((at + chunk) / FLASH_SIZE);
    }
    return out;
  }
  // Write the whole flash: every sector is sent (0xFF where the image has
  // nothing), so nothing of the old program stays behind.
  async writeFlash(image, onProgress, chunk = 64 * 1024) {
    if (image.length !== FLASH_SIZE) throw new IspError("A whole-flash image is needed.");
    for (let at = 0; at < FLASH_SIZE; at += chunk) {
      await this.writeMemory(MEM.XPI0, at, image.subarray(at, at + chunk));
      onProgress?.((at + chunk) / FLASH_SIZE);
    }
  }
}

// ---------------------------------------------------------------------------
// Looking at a flash image (stock or Soul)
// ---------------------------------------------------------------------------

// Shannon entropy in bits per byte
export function entropy(b) {
  if (!b.length) return 0;
  const n = new Array(256).fill(0);
  for (const x of b) n[x]++;
  let h = 0;
  for (const c of n) if (c) { const p = c / b.length; h -= p * Math.log2(p); }
  return h;
}

// Read the option block, boot header and first fw_info entry
// (hpm_sdk soc/HPM5300/HPM5361/boot/hpm_bootheader.h, BSD-3).
export function parseImage(img) {
  const opt = { tag: le32(img, 0x400) >>> 16, words: [le32(img, 0x400), le32(img, 0x404), le32(img, 0x408), le32(img, 0x40c)] };
  const H = 0x1000;
  const header = {
    tag: img[H], version: img[H + 1], length: le16(img, H + 2), flags: le32(img, H + 4), swVersion: le16(img, H + 8),
    fuseVersion: img[H + 10], fwCount: img[H + 11], dcOffset: le16(img, H + 12), sigOffset: le16(img, H + 14),
  };
  const F = H + 16;
  const fw = { offset: le32(img, F), size: le32(img, F + 4), flags: le32(img, F + 8), loadAddr: le32(img, F + 16), entry: le32(img, F + 24) };
  return { opt, header, fw };
}

// Is this stock flash one we may replace? Returns { ok, refuse[], notes[], info }.
// Every refusal leaves the chip as it was.
export function checkStock(flash) {
  const refuse = [], notes = [];
  if (flash.length !== FLASH_SIZE) return { ok: false, refuse: ["The copy is not the whole 1 MB flash."], notes, info: null };
  const info = parseImage(flash);
  const { opt, header: h, fw } = info;
  if (opt.tag !== 0xfcf9) refuse.push("No flash option block at 0x400: this is not a normal HPM5300 flash layout.");
  if (h.tag !== 0xbf) refuse.push("No boot header at 0x1000: this is not a normal HPM5300 flash layout.");
  else {
    if (h.version !== 0x10) refuse.push(`Boot header version ${hex(h.version, 2)} is unknown.`);
    if (((h.flags >>> 16) & 0xf) !== 0 || h.sigOffset !== 0)
      refuse.push("The stock firmware is signed. The chip may only run signed programs (secure boot), and Soul HE cannot be signed with the maker's key.");
    if (h.dcOffset !== 0) refuse.push("The boot header carries a device set-up block this program does not understand.");
    if (h.fwCount !== 1) refuse.push(`The boot header lists ${h.fwCount} programs; only one is understood.`);
    if ((fw.flags & 0xf) !== 0) refuse.push("The stock image is not a plain program (it is a command container).");
    if (fw.offset < 0x1000 || fw.size === 0 || 0x1000 + fw.offset + fw.size > FLASH_SIZE) refuse.push("The stock image's size or place does not fit in the flash.");
    if ((fw.flags >> 8) & 0xf) notes.push("The stock image carries a hash (a check sum, not a signature).");
  }
  if (!refuse.length) {
    // An encrypted (EXIP) image looks like noise. Plain RISC-V code sits far lower (about 5.5-6.8).
    const at = 0x1000 + fw.offset, code = flash.subarray(at, at + Math.min(fw.size, 32 * 1024));
    const e = entropy(code);
    info.codeEntropy = e;
    if (e > 7.5) refuse.push(`The stock program looks encrypted (${e.toFixed(2)} bits per byte). The chip probably decrypts its flash on the fly (EXIP); Soul HE would not run.`);
    if (h.swVersion) notes.push(`Stock software version ${h.swVersion}; Soul HE's header takes the same number so a version floor in the chip still lets it start.`);
  }
  if (flash.every((x) => x === 0xff)) refuse.push("The flash reads as blank. Either there is nothing to save or the read did not really work.");
  if (flash.every((x) => x === 0)) refuse.push("The flash reads as all zeros. The chip is probably hiding it.");
  return { ok: !refuse.length, refuse, notes, info };
}

// Is this a Soul HPM image as build.py makes it?
export function checkSoulImage(bin) {
  const bad = [];
  if (bin.length < 0x3000 || bin.length > FLASH_SIZE - 64 * 1024) bad.push("Wrong size for a Soul HPM image.");
  else {
    const { opt, header: h, fw } = parseImage(bin);
    if (opt.tag !== 0xfcf9) bad.push("No option block at 0x400.");
    if (h.tag !== 0xbf || h.version !== 0x10 || h.flags !== 0 || h.sigOffset !== 0 || h.fwCount !== 1) bad.push("Boot header is not the plain one Soul HPM uses.");
    if (fw.offset !== 0x2000 || fw.loadAddr !== FLASH_BASE + 0x3000 || fw.entry < fw.loadAddr || fw.entry >= fw.loadAddr + fw.size) bad.push("Program table does not match Soul HPM's layout.");
    if (0x3000 + fw.size > bin.length) bad.push("Image is shorter than its program table says.");
  }
  return { ok: !bad.length, bad };
}

// The Soul image as it will sit in this chip's flash: the stock first 4 KB
// (its own flash option block, so the flash is set up exactly as before),
// the stock software / fuse version numbers in Soul's header, and 0xFF to
// the end of the 1 MB (Soul's settings pages start out blank).
export function buildInstallImage(soulBin, stock) {
  const s = checkSoulImage(soulBin);
  if (!s.ok) throw new Refused(`Not a Soul HPM image: ${s.bad.join(" ")}`);
  const img = new Uint8Array(FLASH_SIZE).fill(0xff);
  img.set(soulBin);
  img.set(stock.subarray(0, 0x1000), 0);
  img[0x1008] = stock[0x1008]; img[0x1009] = stock[0x1009]; img[0x100a] = stock[0x100a];
  return img;
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const firstDiff = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i; return -1; };

export async function sha256hex(b) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  return [...d].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Read the whole flash twice. Anything short of two identical, sensible
// copies is a refusal: without a copy there is no way back.
export async function backupStock(isp, { onProgress } = {}) {
  if (!isp.configured) await isp.setupFlash();
  let a, b;
  try {
    a = await isp.readFlash((f) => onProgress?.(f / 2));
    b = await isp.readFlash((f) => onProgress?.(0.5 + f / 2));
  } catch (e) {
    if (e instanceof IspError) throw new Refused(`The chip would not let the whole flash be read (${e.message}). Without a copy of the stock firmware there is no way back, so nothing was written.`);
    throw e;
  }
  if (!same(a, b)) throw new Refused(`Two reads of the flash differ (first at ${hex(firstDiff(a, b), 5)}). Check the cable. Nothing was written.`);
  const check = checkStock(a);
  return { flash: a, sha256: await sha256hex(a), family: isp.family, config: isp.configured.name, ...check };
}

async function verify(isp, want, what) {
  const got = await isp.readFlash();
  const d = firstDiff(got, want);
  if (d >= 0) throw new IspError(`${what}: the flash does not match at ${hex(d, 5)}.`);
}

// Put Soul HE on. Needs the backup made by backupStock() from this same
// chip in this session; checks it again; writes; reads all back.
export async function installSoul(isp, soulBin, backup, { research = false, beta = false, onProgress, log = () => {} } = {}) {
  if (!research && !beta) throw new Refused("The HPMicro route only runs from the open-the-case box (beta), after its checks.");
  if (!backup?.flash || backup.flash.length !== FLASH_SIZE) throw new Refused("No copy of the stock firmware: make one first.");
  if (!backup.ok) throw new Refused(backup.refuse.join(" "));
  const again = await isp.readMemory(MEM.XPI0, 0, 64 * 1024);
  if (!same(again, backup.flash.subarray(0, again.length))) throw new Refused("The flash no longer matches the saved copy (another keyboard?). Nothing was written.");
  const img = buildInstallImage(soulBin, backup.flash);
  log("writing Soul HE (whole 1 MB)");
  await isp.writeFlash(img, (f) => onProgress?.(f * 0.6));
  log("reading back");
  await verify(isp, img, "Soul HE did not write correctly; put the stock copy back with restoreStock()");
  onProgress?.(1);
  return { image: img, sha256: await sha256hex(img) };
}

// Put the stock copy back and read it all back
export async function restoreStock(isp, backup, { onProgress } = {}) {
  if (!backup?.flash || backup.flash.length !== FLASH_SIZE) throw new Refused("No stock copy to put back.");
  if (!isp.configured) await isp.setupFlash();
  await isp.writeFlash(backup.flash, (f) => onProgress?.(f * 0.6));
  await verify(isp, backup.flash, "The stock copy did not write correctly; try again");
  onProgress?.(1);
}
