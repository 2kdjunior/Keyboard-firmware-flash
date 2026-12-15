// The chip's own recovery mode (USB DFU with ST's "DfuSe" extensions), as the
// Artery AT32 mask ROM provides it: USB 2E3C:DF11, alt setting 0 = the whole
// internal flash, alt setting 1 = the option bytes (never written here: the
// flash lock lives there). It is in ROM, so nothing done here can remove it.
//
// Works on a WebUSB USBDevice (Chrome, Edge, the Soul HE program) or on the
// pretend device in fake_dfu.mjs. Facts used: monsgeek-m1v5-recovery docs/04
// and docs/05 (dfu-util against the AT32F405 ROM), USB DFU 1.1, ST UM0424.

export const ARTERY_DFU = { vendorId: 0x2e3c, productId: 0xdf11 };

const REQ = { DNLOAD: 1, UPLOAD: 2, GETSTATUS: 3, CLRSTATUS: 4, GETSTATE: 5, ABORT: 6 };
export const STATE = { IDLE: 2, DNLOAD_SYNC: 3, DNBUSY: 4, DNLOAD_IDLE: 5, MANIFEST_SYNC: 6, MANIFEST: 7, MANIFEST_WAIT_RESET: 8, UPLOAD_IDLE: 9, ERROR: 10 };
const CMD = { SET_ADDRESS: 0x21, ERASE_PAGE: 0x41 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");

// "@Internal Flash  /0x08000000/128*002Kg" -> { name, start, pages: [{ addr, size }], size }
export function parseLayout(text) {
  const m = /^@([^/]*)\/0x([0-9a-f]+)\/(.*)$/i.exec(String(text || "").trim());
  if (!m) return null;
  let addr = parseInt(m[2], 16);
  const start = addr, pages = [];
  for (const part of m[3].split(",")) {
    const p = /^\s*(\d+)\*\s*(\d+)\s*([BKM ]?)([a-g])/i.exec(part);
    if (!p) return null;
    const mult = { K: 1024, M: 1024 * 1024 }[p[3].toUpperCase()] || 1;
    const size = parseInt(p[2], 10) * mult, flags = p[4].charCodeAt(0) - 0x60;
    for (let i = 0; i < parseInt(p[1], 10); i++) { pages.push({ addr, size, readable: !!(flags & 1), erasable: !!(flags & 2), writable: !!(flags & 4) }); addr += size; }
  }
  return { name: m[1].trim(), start, pages, size: addr - start };
}

// wTransferSize from the DFU functional descriptor (type 0x21) in the raw
// configuration descriptor
export function transferSizeFrom(config) {
  for (let i = 0; i + 1 < config.length && config[i] > 0; i += config[i])
    if (config[i + 1] === 0x21 && config[i] >= 7) return config[i + 5] | (config[i + 6] << 8);
  return 0;
}

export class Dfu {
  constructor(device) { this.dev = device; this.xfer = 1024; this.layout = null; this.iface = 0; }

  async open() {
    const d = this.dev;
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const itf = d.configuration.interfaces.find((i) => i.alternates.some((a) => a.interfaceClass === 0xfe && a.interfaceSubclass === 0x01)) || d.configuration.interfaces[0];
    this.iface = itf.interfaceNumber;
    await d.claimInterface(this.iface);
    const alt = itf.alternates.find((a) => a.alternateSetting === 0) || itf.alternates[0];
    await d.selectAlternateInterface(this.iface, alt.alternateSetting);
    this.layout = parseLayout(alt.interfaceName);
    if (!this.layout) throw new Error(`The recovery mode did not say how its memory is laid out ("${alt.interfaceName || "nothing"}").`);
    if (this.layout.start !== 0x08000000) throw new Error(`Its memory starts at ${hex8(this.layout.start)}, not 0x08000000: not the chip this program knows.`);
    try {
      const r = await d.controlTransferIn({ requestType: "standard", recipient: "device", request: 6, value: 0x0200, index: 0 }, 512);
      const ts = r.status === "ok" ? transferSizeFrom(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)) : 0;
      if (ts >= 64) this.xfer = Math.min(ts, 1024);   // 1024 is what dfu-util users found safe on the AT32
    } catch { /* keep 1024 */ }
    await this.toIdle();
    return this.layout;
  }

  async status() {
    const r = await this.dev.controlTransferIn({ requestType: "class", recipient: "interface", request: REQ.GETSTATUS, value: 0, index: this.iface }, 6);
    if (r.status !== "ok" || r.data.byteLength < 6) throw new Error("The keyboard stopped answering in recovery mode.");
    const b = new Uint8Array(r.data.buffer, r.data.byteOffset, 6);
    return { status: b[0], poll: b[1] | (b[2] << 8) | (b[3] << 16), state: b[4] };
  }
  async out(request, value, data = new Uint8Array(0)) {
    const r = await this.dev.controlTransferOut({ requestType: "class", recipient: "interface", request, value, index: this.iface }, data);
    if (r.status !== "ok") throw new Error("The keyboard refused a recovery-mode command.");
  }
  async toIdle() {
    let s = await this.status();
    if (s.state === STATE.ERROR) { await this.out(REQ.CLRSTATUS, 0); s = await this.status(); }
    if (s.state !== STATE.IDLE) { await this.out(REQ.ABORT, 0); s = await this.status(); }
    if (s.state !== STATE.IDLE) throw new Error("The keyboard's recovery mode is stuck. Unplug it and start again.");
  }
  // DNLOAD, then wait while it is busy (erase / program)
  async download(block, data) {
    await this.out(REQ.DNLOAD, block, data);
    for (let i = 0; i < 400; i++) {
      const s = await this.status();
      if (s.status !== 0) { await this.toIdle().catch(() => {}); throw new Error(`The keyboard reported an error (${s.status}) while writing.`); }
      if (s.state === STATE.DNLOAD_IDLE || s.state === STATE.IDLE) return;
      if (s.state === STATE.MANIFEST || s.state === STATE.MANIFEST_SYNC || s.state === STATE.MANIFEST_WAIT_RESET) return;
      await sleep(Math.min(Math.max(s.poll, 1), 200));
    }
    throw new Error("The keyboard took too long to write.");
  }
  async command(cmd, addr) {
    await this.download(0, new Uint8Array([cmd, addr & 255, (addr >>> 8) & 255, (addr >>> 16) & 255, (addr >>> 24) & 255]));
  }
  inFlash(addr, len) { const L = this.layout; return addr >= L.start && addr + len <= L.start + L.size; }

  // Read len bytes at addr. A locked chip stalls the read or sends nothing:
  // that comes back as an error with .locked set.
  async read(addr, len, progress = () => {}) {
    if (!this.inFlash(addr, len)) throw new Error("That is outside the chip's memory.");
    const out = new Uint8Array(len);
    // The ROM places block b at pointer + (b - 2) * ITS transfer size, which
    // may differ from ours, so the pointer is set again for every chunk and
    // block 2 is always read.
    for (let off = 0; off < len;) {
      const n = Math.min(this.xfer, len - off);
      await this.toIdle();
      await this.command(CMD.SET_ADDRESS, addr + off);
      await this.toIdle();
      const r = await this.dev.controlTransferIn({ requestType: "class", recipient: "interface", request: REQ.UPLOAD, value: 2, index: this.iface }, n);
      if (r.status !== "ok" || r.data.byteLength !== n) {
        await this.toIdle().catch(() => {});
        const e = new Error("The chip would not let its memory be read: its maker locked it."); e.locked = true; throw e;
      }
      out.set(new Uint8Array(r.data.buffer, r.data.byteOffset, n), off);
      off += n; progress(off / len);
    }
    await this.toIdle();
    return out;
  }

  // Write data at addr: each page it touches is erased first. Never the
  // option bytes (alt 1), never outside alt 0's flash.
  async write(addr, data, progress = () => {}) {
    if (!this.inFlash(addr, data.length)) throw new Error("That is outside the chip's memory.");
    const pages = this.layout.pages.filter((p) => p.addr < addr + data.length && p.addr + p.size > addr);
    if (pages.some((p) => !p.erasable || !p.writable)) throw new Error("Part of that memory can't be written.");
    if (pages[0].addr !== addr || (addr + data.length) % pages[0].size) throw new Error("Writes must start and end on a page boundary.");
    await this.toIdle();
    let done = 0;
    const total = data.length * 2;
    for (const p of pages) { await this.command(CMD.ERASE_PAGE, p.addr); done += p.size; progress(done / total); }
    for (let off = 0; off < data.length;) {
      await this.command(CMD.SET_ADDRESS, addr + off);
      const n = Math.min(this.xfer, data.length - off);
      await this.download(2, data.subarray(off, off + n));
      off += n; done += n; progress(done / total);
    }
    await this.toIdle();
  }

  // Start the program in flash (the chip resets and leaves recovery mode)
  async leave(addr = 0x08000000) {
    await this.toIdle();
    await this.command(CMD.SET_ADDRESS, addr);
    try {
      await this.out(REQ.DNLOAD, 0, new Uint8Array(0));
      await this.status();
    } catch { /* it has reset */ }
    try { await this.dev.close(); } catch { /* gone */ }
  }
}

// What a full flash dump is: whose firmware, which layout
export function describeDump(img) {
  const t = new TextDecoder("latin1").decode(img.subarray(0, Math.min(img.length, 0x6000)));
  const allSame = img.every((b) => b === img[0]);
  if (allSame) return { kind: "empty", text: img[0] === 0xff ? "The chip's memory is empty (erased)." : "The chip sent only zeros: its memory is locked." };
  const le32 = (o) => (img[o] | (img[o + 1] << 8) | (img[o + 2] << 16) | (img[o + 3] << 24)) >>> 0;
  const sp = le32(0), reset = le32(4);
  const vectors = sp >= 0x20000000 && sp <= 0x20040000 && (reset & 1) && reset >= 0x08000000 && reset < 0x08000000 + img.length;
  if (t.indexOf("AT32F405 8KMKB") === 0x5000) return { kind: "rongyuan", text: "RongYuan Hall effect board (Attack Shark, MonsGeek, Akko, ...): its bootloader, firmware, settings and key calibration." };
  if (/SOULAT32/.test(t)) return { kind: "soul", text: "The Soul firmware." };
  if (vectors && le32(0x10000) >= 0x20000000 && le32(0x10000) <= 0x20040000 && (le32(0x10004) & 1)) return { kind: "madlions-v2", text: "A bootloader with its program at 0x08010000 (the MadLions V2 layout)." };
  if (vectors) return { kind: "program", text: "A program starting at the beginning of flash." };
  return { kind: "unknown", text: "Contents this program does not recognise." };
}
