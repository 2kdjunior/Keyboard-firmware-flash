// The chip's own recovery mode (USB DFU with ST's "DfuSe" extensions), as the
// mask ROM of several ARM chips provides it: Artery AT32 (2E3C:DF11), ST STM32
// (0483:DF11), GigaDevice GD32 (28E9:0189) and Geehy APM32 (314B:0106). The
// alternate setting named "@Internal Flash" is the whole internal flash; the
// others (option bytes, OTP, device feature) are never selected here: the
// flash lock lives in the option bytes. It is in ROM, so nothing done here can
// remove it.
//
// Works on a WebUSB USBDevice (Chrome, Edge, the Soul HE program) or on the
// pretend devices in fake_dfu.mjs. Facts used: monsgeek-m1v5-recovery docs/04
// and docs/05 (dfu-util against the AT32F405 ROM), USB DFU 1.1, ST UM0424 and
// AN3156 (STM32 ROM DFU), ST RM0368 (STM32F401 flash sectors), the "any
// keyboard" research of 2026-12-16 (ROM bootloader IDs; GD32 and APM32 layouts
// are inferred from their STM32-compatible flash and are marked as guesses).

export const ARTERY_DFU = { vendorId: 0x2e3c, productId: 0xdf11 };
export const STM32_DFU = { vendorId: 0x0483, productId: 0xdf11 };
export const GD32_DFU = { vendorId: 0x28e9, productId: 0x0189 };
export const APM32_DFU = { vendorId: 0x314b, productId: 0x0106 };
// Every ROM recovery mode this file talks to (desktop/main.js RECOVERY keeps the same list)
export const ROM_DFU = [
  { ...ARTERY_DFU, maker: "artery", name: "Artery AT32" },
  { ...STM32_DFU, maker: "st", name: "ST STM32" },
  { ...GD32_DFU, maker: "gd", name: "GigaDevice GD32" },
  { ...APM32_DFU, maker: "geehy", name: "Geehy APM32" },
];
export const romDfuOf = (d) => ROM_DFU.find((r) => r.vendorId === d.vendorId && r.productId === d.productId) || null;

const REQ = { DNLOAD: 1, UPLOAD: 2, GETSTATUS: 3, CLRSTATUS: 4, GETSTATE: 5, ABORT: 6 };
export const STATE = { IDLE: 2, DNLOAD_SYNC: 3, DNBUSY: 4, DNLOAD_IDLE: 5, MANIFEST_SYNC: 6, MANIFEST: 7, MANIFEST_WAIT_RESET: 8, UPLOAD_IDLE: 9, ERROR: 10 };
const CMD = { SET_ADDRESS: 0x21, ERASE_PAGE: 0x41 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (v) => (v >>> 0).toString(16).toUpperCase().padStart(4, "0");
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

// The flash layout as runs of equal pages: "4x16K,1x64K,1x128K"
export function layoutShape(L) {
  const runs = [];
  for (const p of L.pages) {
    const last = runs[runs.length - 1];
    if (last && last.size === p.size) last.n++; else runs.push({ n: 1, size: p.size });
  }
  return runs.map((r) => `${r.n}x${r.size % 1024 ? r.size + "B" : r.size / 1024 + "K"}`).join(",");
}

// STM32F4-style sectors (16/64/128 KB), as ST's ROM reports them; GD32F4 and
// APM32F4 copy this flash map [guess: their ROM DFU strings are not public]
const F4_SHAPES = {
  "4x16K,1x64K": { kb: 128, st: "STM32F401xB / F411xB" },
  "4x16K,1x64K,1x128K": { kb: 256, st: "STM32F401xC / F411xC", id: "stm32f401xc" },
  "4x16K,1x64K,3x128K": { kb: 512, st: "STM32F401xE / F411xE / F446xE" },
  "4x16K,1x64K,7x128K": { kb: 1024, st: "STM32F405 / F407 / F415 / F417" },
  "4x16K,1x64K,7x128K,4x16K,1x64K,7x128K": { kb: 2048, st: "STM32F427 / F429 / F437 / F439 (two banks)" },
};
// STM32F7: 32/128/256 KB sectors
const F7_SHAPES = {
  "4x32K,1x128K,1x256K": { kb: 512, st: "STM32F72x / F73x" },
  "4x32K,1x128K,3x256K": { kb: 1024, st: "STM32F74x / F75x" },
};
const UNIFORM_PAGES = [1024, 2048, 4096, 8192, 128 * 1024];

// Which chip a recovery mode is, from its USB ID and the flash layout string
// it reports. null = a layout this program does not know: nothing is done.
// { maker, id, name, kb, exact }  exact = the layout names one chip family
export function identifyChip(rom, L) {
  if (!rom || !L || L.start !== 0x08000000 || !L.pages.length) return null;
  if (!/^internal flash$/i.test(L.name.replace(/\s+/g, " ").trim())) return null;
  const shape = layoutShape(L), kb = L.size / 1024;
  const uniform = L.pages.every((p) => p.size === L.pages[0].size) && UNIFORM_PAGES.includes(L.pages[0].size) && kb >= 16 && kb <= 4096;
  const pageKb = L.pages[0].size / 1024;
  const f4 = F4_SHAPES[shape], f7 = F7_SHAPES[shape];
  switch (rom.maker) {
    case "artery":
      if (!uniform || pageKb > 4) return null;
      return pageKb === 2 && (kb === 256 || kb === 128)
        ? { maker: "artery", id: `at32f405-${kb}`, name: `Artery AT32F405 class (${kb} KB)`, kb, exact: true }
        : { maker: "artery", id: "at32", name: `Artery AT32 (${kb} KB in ${pageKb} KB pages)`, kb, exact: false };
    case "st":
      if (f4) return { maker: "st", id: f4.id || `stm32f4-${f4.kb}k`, name: `${f4.st} (${f4.kb} KB)`, kb, exact: !!f4.id };
      if (f7) return { maker: "st", id: `stm32f7-${f7.kb}k`, name: `${f7.st} (${f7.kb} KB)`, kb, exact: false };
      if (uniform) return { maker: "st", id: "stm32", name: `STM32 (${kb} KB in ${pageKb} KB pages)`, kb, exact: false };
      return null;
    case "gd":
      if (f4) return { maker: "gd", id: `gd32f4-${f4.kb}k`, name: `GigaDevice GD32F4 class (${f4.kb} KB)`, kb, exact: false };
      if (uniform && pageKb <= 4) return { maker: "gd", id: "gd32", name: `GigaDevice GD32 (${kb} KB in ${pageKb} KB pages)`, kb, exact: false };
      return null;
    case "geehy":
      if (f4) return { maker: "geehy", id: `apm32f4-${f4.kb}k`, name: `Geehy APM32F4 class (${f4.kb} KB)`, kb, exact: false };
      if (uniform && pageKb <= 4) return { maker: "geehy", id: "apm32", name: `Geehy APM32 (${kb} KB in ${pageKb} KB pages)`, kb, exact: false };
      return null;
    default:
      return null;
  }
}

export class Dfu {
  constructor(device) { this.dev = device; this.xfer = 1024; this.layout = null; this.iface = 0; }

  async open() {
    const d = this.dev;
    const rom = romDfuOf(d);
    if (!rom) throw new Error(`USB ${hex4(d.vendorId)}:${hex4(d.productId)} is not a chip recovery mode this program knows.`);
    if (!d.opened) await d.open();
    if (!d.configuration) await d.selectConfiguration(1);
    const itf = d.configuration.interfaces.find((i) => i.alternates.some((a) => a.interfaceClass === 0xfe && a.interfaceSubclass === 0x01)) || d.configuration.interfaces[0];
    this.iface = itf.interfaceNumber;
    // Only the alternate setting named Internal Flash, never the option bytes,
    // OTP or device-feature ones
    const alt = itf.alternates.find((a) => /^@\s*Internal Flash\s*\//i.test(a.interfaceName || ""));
    if (!alt) throw new Error(`The recovery mode did not offer its internal flash (it said: ${itf.alternates.map((a) => `"${a.interfaceName || "nothing"}"`).join(", ")}).`);
    this.layout = parseLayout(alt.interfaceName);
    if (!this.layout) throw new Error(`The recovery mode did not say how its memory is laid out ("${alt.interfaceName || "nothing"}").`);
    if (this.layout.start !== 0x08000000) throw new Error(`Its memory starts at ${hex8(this.layout.start)}, not 0x08000000: not the chip this program knows.`);
    this.chip = identifyChip(rom, this.layout);
    if (!this.chip) throw new Error(`The ${rom.name} recovery mode reports a flash layout this program does not know ("${alt.interfaceName.trim()}"). Nothing was read or written.`);
    this.rom = rom;
    await d.claimInterface(this.iface);
    await d.selectAlternateInterface(this.iface, alt.alternateSetting);
    this.alt = alt.alternateSetting;
    try {
      const r = await d.controlTransferIn({ requestType: "standard", recipient: "device", request: 6, value: 0x0200, index: 0 }, 512);
      const ts = r.status === "ok" ? transferSizeFrom(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)) : 0;
      if (ts >= 64) this.xfer = Math.min(ts, 1024);   // 1024 is what dfu-util users found safe on the AT32 and STM32 ROMs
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
  inFlash(addr, len) { const L = this.layout; return len >= 0 && addr >= L.start && addr + len <= L.start + L.size; }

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

  // Write data at addr: each page (or sector) it touches is erased first, and
  // the data must fill them exactly. Never the option bytes, never outside the
  // internal flash. (DfuSe ERASE PAGE: the ST ROM erases the sector that holds
  // the address; the Artery ROM the 2 KB page.)
  async write(addr, data, progress = () => {}) {
    if (!this.inFlash(addr, data.length)) throw new Error("That is outside the chip's memory.");
    const pages = this.layout.pages.filter((p) => p.addr < addr + data.length && p.addr + p.size > addr);
    if (pages.some((p) => !p.erasable || !p.writable)) throw new Error("Part of that memory can't be written.");
    const last = pages[pages.length - 1];
    if (pages[0].addr !== addr || last.addr + last.size !== addr + data.length) throw new Error("Writes must start and end on a page boundary.");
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

// USB device descriptors stored in a flash image (a program keeps its own as
// constant data): 12 01, bcdUSB 1.x/2.x, packet size 8-64, VID, PID, ...
export function usbDescriptorsIn(img, from = 0, to = img.length) {
  const out = [];
  for (let i = from; i + 18 <= to; i++) {
    if (img[i] !== 0x12 || img[i + 1] !== 0x01) continue;
    if (img[i + 3] !== 0x01 && img[i + 3] !== 0x02) continue;
    if (![8, 16, 32, 64].includes(img[i + 7])) continue;
    if (img[i + 14] > 16 || img[i + 15] > 16 || img[i + 16] > 16 || img[i + 17] < 1 || img[i + 17] > 4) continue;
    const vid = img[i + 8] | (img[i + 9] << 8), pid = img[i + 10] | (img[i + 11] << 8);
    if (vid === 0 || vid === 0xffff) continue;
    out.push({ offset: i, vid, pid, bcdDevice: img[i + 12] | (img[i + 13] << 8) });
  }
  return out;
}

// What a full flash dump is: whose firmware, which layout
export function describeDump(img) {
  const t = new TextDecoder("latin1").decode(img.subarray(0, Math.min(img.length, 0x6000)));
  const allSame = img.every((b) => b === img[0]);
  if (allSame) return { kind: "empty", text: img[0] === 0xff ? "The chip's memory is empty (erased)." : "The chip sent only zeros: its memory is locked." };
  const le32 = (o) => (img[o] | (img[o + 1] << 8) | (img[o + 2] << 16) | (img[o + 3] << 24)) >>> 0;
  const sp = le32(0), reset = le32(4);
  const vectors = sp >= 0x20000000 && sp <= 0x20040000 && (reset & 1) && reset >= 0x08000000 && reset < 0x08000000 + img.length;
  // Its own header, behind the start-up check (app/instant.mjs)
  if (img.length > 0x9f0 && le32(0x9e0) === 0x4c554f53 && le32(0x9ec) === 5) return { kind: "instant", text: "The Soul Instant 68 firmware." };
  if (t.indexOf("AT32F405 8KMKB") === 0x5000) return { kind: "rongyuan", text: "RongYuan Hall effect board (Attack Shark, MonsGeek, Akko, ...): its bootloader, firmware, settings and key calibration." };
  if (/SOULAT32/.test(t)) return { kind: "soul", text: "The Soul firmware." };
  const usb = vectors ? usbDescriptorsIn(img) : [];
  if (usb.some((u) => u.vid === 0x1209 && u.pid === 0x0001)) return { kind: "soul", text: "The Soul firmware.", usb };
  const kc = usb.find((u) => u.vid === 0x3434 || u.vid === 0x362d);
  if (kc) return { kind: "keychron", text: `A ${kc.vid === 0x3434 ? "Keychron" : "Lemokey"} firmware (USB ${hex4(kc.vid)}:${hex4(kc.pid)}).`, usb, vid: kc.vid, pid: kc.pid };
  if (vectors && le32(0x10000) >= 0x20000000 && le32(0x10000) <= 0x20040000 && (le32(0x10004) & 1)) return { kind: "madlions-v2", text: "A bootloader with its program at 0x08010000 (the MadLions V2 layout)." };
  if (vectors) return { kind: "program", text: "A program starting at the beginning of flash.", usb };
  return { kind: "unknown", text: "Contents this program does not recognise." };
}
