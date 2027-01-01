// Nuvoton M480 ("M484") keyboards: Witmod-made boards (USB 0416:7372, for
// example E-YOOSO HZ-94, AJAZZ AK820 MAX HE wired 8K, IROK ND75 HE).
// See docs/NUVOTON.md.
//
// What this file does:
//  - checks a stock file (the maker's own firmware for this keyboard) and a
//    Soul M480 file before anything is written;
//  - talks to Nuvoton's own ISP-HID loader (USB 0416:3F00, the program
//    Nuvoton ships for the chip's LDROM: M480BSP SampleCode/ISP/ISP_HID_20,
//    OpenNuvoton ISPTool NuvoISP/ISPLdCMD.cpp, both Apache-2.0) - only on a
//    board whose LDROM holds that loader;
//  - refuses everything else.
//
// Rules (docs/NUVOTON.md, "Safety"):
//  1. The stock file first. The ISP loader cannot read the chip back, so the
//     only way back to stock is the stock file. No stock file that passes
//     checkStock(): nothing is erased.
//  2. A locked chip (CONFIG0 bit 1 = 0) is refused: its program cannot be
//     read through the debug pads either, and unlocking it erases the whole
//     chip and rewrites its CONFIG words, which Soul never does.
//  3. Only these loader commands are ever sent: CONNECT, SYNC_PACKNO,
//     GET_FWVER, GET_DEVICEID, READ_CONFIG, GET_FLASHMODE, UPDATE_APROM (and
//     its data packets), RUN_APROM. Never UPDATE_CONFIG, ERASE_ALL (it
//     rewrites CONFIG0), UPDATE_DATAFLASH, WRITE_CHECKSUM, RESEND_PACKET or
//     an unknown command: guardPacket() throws before such a packet exists.
//
// The maker's own updater (Witmod's IAP on 0416:7372) is NOT used: its
// protocol is not public. Untested on a keyboard: checked against the fake
// loader in app/fake_nuvoton.mjs only.
import { fingerprint } from "./chipid.mjs";

export const NUVOTON_VID = 0x0416;
export const WITMOD_PID = 0x7372;            // Witmod M484 keyboards (stock)
export const ISP_PIDS = [0x3f00, 0xa316];    // Nuvoton ISP-HID (M480BSP / older NuMicro)
export const REPORT = 64;
export const TIMEOUT = { connect: 300, cmd: 2000, erase: 15000 };

export const CMD = {
  UPDATE_APROM: 0xa0, UPDATE_CONFIG: 0xa1, READ_CONFIG: 0xa2, ERASE_ALL: 0xa3, SYNC_PACKNO: 0xa4,
  GET_FWVER: 0xa6, RUN_APROM: 0xab, RUN_LDROM: 0xac, RESET: 0xad, CONNECT: 0xae, DISCONNECT: 0xaf,
  GET_DEVICEID: 0xb1, UPDATE_DATAFLASH: 0xc3, WRITE_CHECKSUM: 0xc9, GET_FLASHMODE: 0xca, RESEND_PACKET: 0xff,
};
// cmd 0 = a data packet that continues UPDATE_APROM
export const ALLOWED = new Set([0, CMD.CONNECT, CMD.SYNC_PACKNO, CMD.GET_FWVER, CMD.GET_DEVICEID,
  CMD.READ_CONFIG, CMD.GET_FLASHMODE, CMD.UPDATE_APROM, CMD.RUN_APROM]);

// M48x part numbers (SYS->PDID) this file knows, from M480BSP and the M480
// series table. Every 0x00D48xxx part has 512 KB APROM, 0x0134xxxx (M480LD)
// 256 KB; all have a 4 KB LDROM.
export const PARTS = {
  0x00d48410: "M484SIDAE", 0x00d48412: "M484SIDAE2U", 0x00d48440: "M484KIDAE",
};
export function partInfo(pdid) {
  pdid >>>= 0;
  if ((pdid & 0xfffff000) === 0x00d48000) return { pdid, name: PARTS[pdid] || `M48x (0x${hex(pdid, 8)})`, apromKB: 512 };
  if ((pdid & 0xffff0000) === 0x01340000) return { pdid, name: `M480LD (0x${hex(pdid, 8)})`, apromKB: 256 };
  return null;
}

const hex = (v, n = 8) => (v >>> 0).toString(16).toUpperCase().padStart(n, "0");
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const sum16 = (b, n = b.length) => { let s = 0; for (let i = 0; i < n; i++) s = (s + b[i]) & 0xffff; return s; };
const find = (b, s) => { const t = new TextEncoder().encode(s); outer: for (let i = 0; i + t.length <= b.length; i++) { for (let j = 0; j < t.length; j++) if (b[i + j] !== t[j]) continue outer; return i; } return -1; };

// CONFIG0 / CONFIG1, only the fields Soul acts on
export function decodeConfig(c0, c1) {
  c0 >>>= 0; c1 >>>= 0;
  const locked = (c0 & 2) === 0;
  const dataFlash = (c0 & 1) === 0;            // DFEN is active low
  return { config0: c0, config1: c1, locked, dataFlash, dataFlashBase: dataFlash ? c1 & 0x000fffff : null };
}

// Where the APROM a loader erases ends: the data flash base when there is
// one, else the whole APROM (M480BSP ISP_HID_20 GetDataFlashInfo)
export function apromEnd(part, cfg) {
  const size = part.apromKB * 1024;
  const d = cfg.dataFlashBase;
  return cfg.dataFlash && d !== null && d <= size && (d & 0xfff) === 0 ? d : size;
}

// A stock file: the maker's whole-chip image (512 / 256 KB) or an APROM
// image from address 0. Must look like an M480 program: vector table with a
// stack in SRAM and a reset address inside, and either Witmod's "M484,"
// identity or a chip fingerprint of the Nuvoton family.
export function checkStock(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const errors = [], notes = [];
  if (b.length < 0x2000 || b.length > 0x80000) errors.push(`A stock file for this chip is 8 KB to 512 KB; this one is ${b.length} bytes.`);
  const sp = b.length >= 8 ? le32(b, 0) : 0, reset = b.length >= 8 ? le32(b, 4) : 0;
  if (!(sp > 0x20000000 && sp <= 0x20028000)) errors.push("Its first word is not a stack address in the chip's RAM: it does not start like an M480 program.");
  if (!(reset & 1) || (reset & ~1) >= b.length) errors.push("Its reset address does not point inside the file.");
  const at = find(b, "M484,");
  let identity = null;
  if (at >= 0) {
    let e = at; while (e < b.length && e - at < 64 && b[e] >= 0x20 && b[e] < 0x7f) e++;
    identity = new TextDecoder("latin1").decode(b.subarray(at, e));
  }
  let family = null;
  try { family = fingerprint(b).family; } catch { family = null; }
  if (!identity && family !== "nuvoton") errors.push("Nothing in it says Witmod M484 or Nuvoton M480: it may be a file for another keyboard.");
  if (find(b, "Soul M480") >= 0) errors.push("That is a Soul file, not the maker's stock file.");
  if (!identity) notes.push("No Witmod identity string found; matched on the chip fingerprint only.");
  return { ok: errors.length === 0, errors, notes, identity, family, bytes: b };
}

// A Soul M480 file: build/soul-m480/firmware.bin
export function checkSoul(input, { apromBytes = 0x40000 } = {}) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const errors = [];
  if (b.length < 0x1000 || b.length > apromBytes) errors.push(`A Soul M480 file is 4 KB to ${apromBytes >> 10} KB; this one is ${b.length} bytes.`);
  const sp = b.length >= 8 ? le32(b, 0) : 0, reset = b.length >= 8 ? le32(b, 4) : 0;
  if (!(sp > 0x20000000 && sp <= 0x20028000) || (sp & 7)) errors.push("Its first word is not a stack address in the chip's RAM.");
  if (!(reset & 1) || (reset & ~1) >= b.length) errors.push("Its reset address does not point inside the file.");
  if (find(b, "Soul M480") < 0) errors.push("It is not a Soul M480 build.");
  return { ok: errors.length === 0, errors, bytes: b };
}

//--------------------------------------------------------------------+
// ISP-HID packets
//--------------------------------------------------------------------+

// 64 bytes: [0..3] command, [4..7] packet number, [8..] data
export function packet(cmd, index, data = null) {
  if (!ALLOWED.has(cmd)) throw new Error(`Soul never sends loader command 0x${hex(cmd, 2)}.`);
  const p = new Uint8Array(REPORT);
  put32(p, 0, cmd); put32(p, 4, index);
  if (data) { if (data.length > REPORT - 8) throw new Error("packet data too long"); p.set(data, 8); }
  return guardPacket(p);
}

// The last check on every packet that leaves: an allowed command, nothing
// else. Throws (nothing is sent) otherwise.
export function guardPacket(p) {
  if (!(p instanceof Uint8Array) || p.length !== REPORT) throw new Error("Refused: not a 64-byte loader packet.");
  const cmd = le32(p, 0);
  if (!ALLOWED.has(cmd)) throw new Error(`Refused: loader command 0x${hex(cmd, 2)} is never sent (it can change the chip's CONFIG words or erase more than the program).`);
  return p;
}

// A reply belongs to a request when its [0..1] is the 16-bit byte sum of the
// request and its [4..7] is the request's packet number + 1
export function replyOk(req, reply) {
  return reply && reply.length >= 12 && (reply[0] | (reply[1] << 8)) === sum16(req) && le32(reply, 4) === ((le32(req, 4) + 1) >>> 0);
}

// The UPDATE_APROM packets for an image: the first carries [8..11] start
// (0; the loader always starts at 0), [12..15] length and 48 bytes, the rest
// 56 bytes each as command 0. index: the first packet number.
export function apromPackets(image, index) {
  const out = [];
  const first = new Uint8Array(56);
  put32(first, 0, 0); put32(first, 4, image.length);
  first.set(image.subarray(0, 48), 8);
  out.push(packet(CMD.UPDATE_APROM, index, first));
  for (let off = 48, i = index + 2; off < image.length; off += 56, i += 2)
    out.push(packet(0, i, image.subarray(off, Math.min(off + 56, image.length))));
  return out;
}

// Plan a write: every rule above, before the first packet. dev: what the
// loader reported ({ pdid, config0, config1 }). Returns { ok, errors, ... }.
export function planWrite({ stock, soul, dev }) {
  const errors = [];
  const st = stock ? checkStock(stock) : null;
  if (!st) errors.push("First load the maker's stock file for this keyboard. This loader cannot read the chip back, so the stock file is the only way back; without it nothing is erased.");
  else if (!st.ok) errors.push(...st.errors.map((e) => `Stock file: ${e}`));
  const part = dev ? partInfo(dev.pdid) : null;
  if (!part) errors.push(dev ? `Chip 0x${hex(dev.pdid)} is not a Nuvoton M480. Nothing was written.` : "No loader answered.");
  const cfg = dev ? decodeConfig(dev.config0, dev.config1) : null;
  if (cfg?.locked) errors.push("The chip is locked (CONFIG0 LOCK = 0). Soul does not write a locked chip: it could not be read back or recovered without erasing everything, CONFIG words included.");
  let end = 0, sl = null;
  if (part && cfg) {
    end = apromEnd(part, cfg);
    sl = checkSoul(soul || new Uint8Array(0), { apromBytes: Math.min(end, 0x40000) });
    if (!sl.ok) errors.push(...sl.errors.map((e) => `Soul file: ${e}`));
    if (st?.ok && st.bytes.length > end && st.bytes.subarray(end).some((x) => x !== 0xff))
      errors.push(`The stock file has data past 0x${hex(end, 5)} (the data flash). This loader cannot put that part back, so Soul does not start.`);
  }
  return { ok: errors.length === 0, errors, part, cfg, aprom: end, stock: st, soul: sl };
}

//--------------------------------------------------------------------+
// Talking to the loader
//--------------------------------------------------------------------+

// io: { request(packet, timeoutMs) -> reply bytes }
export class IspClient {
  constructor(io) { this.io = io; this.index = 1; }

  async cmd(cmd, data = null, ms = TIMEOUT.cmd) {
    const p = packet(cmd, this.index, data);
    const r = await this.io.request(p, ms);
    if (!replyOk(p, r)) throw new Error(`The loader did not answer command 0x${hex(cmd, 2)} properly. Nothing more was sent.`);
    this.index = (this.index + 2) >>> 0;
    return r;
  }

  // CONNECT resets the loader's packet counter to 1; SYNC_PACKNO sets it
  async connect(tries = 10) {
    for (let t = 0; t < tries; t++) {
      this.index = 1;
      try { await this.cmd(CMD.CONNECT, null, TIMEOUT.connect); break; } catch (e) { if (t === tries - 1) throw new Error("No Nuvoton ISP loader answered (USB 0416:3F00)."); }
    }
    const d = new Uint8Array(4); put32(d, 0, this.index);
    await this.cmd(CMD.SYNC_PACKNO, d);
  }

  async info() {
    const id = await this.cmd(CMD.GET_DEVICEID);
    const cf = await this.cmd(CMD.READ_CONFIG);
    const fw = await this.cmd(CMD.GET_FWVER);
    const mode = await this.cmd(CMD.GET_FLASHMODE);
    return { pdid: le32(id, 8), config0: le32(cf, 8), config1: le32(cf, 12), fwver: fw[8], ldrom: le32(mode, 8) === 2 };
  }

  // Write image from address 0 and check the loader's 16-bit sum of what it
  // read back. Does not restart the chip: run() does.
  async writeAprom(image, progress = () => {}) {
    const pk = apromPackets(image, this.index);
    for (let i = 0; i < pk.length; i++) {
      const r = await this.io.request(pk[i], i === 0 ? TIMEOUT.erase : TIMEOUT.cmd).catch(() => null);
      if (!replyOk(pk[i], r)) throw new Error(`Write stopped at packet ${i + 1} of ${pk.length}. The chip's program is now incomplete: write again, or write the stock file.`);
      this.index = (le32(pk[i], 4) + 2) >>> 0;
      if (i === pk.length - 1 && (r[8] | (r[9] << 8)) !== sum16(image))
        throw new Error("The loader read back something else than was written (checksum differs). Write again, or write the stock file.");
      if (i % 256 === 0 || i === pk.length - 1) progress((i + 1) / pk.length);
    }
  }

  async run() {
    const p = packet(CMD.RUN_APROM, this.index);
    await this.io.request(p, 300).catch(() => {});    // it restarts without answering
  }
}

// The whole write: connect, read the chip, plan (every rule), write, check.
// image: "soul" or "stock" (the way back uses the same loader and file).
export async function flashNuvoton(io, { stock, soul, which = "soul", progress = () => {} }) {
  const c = new IspClient(io);
  await c.connect();
  const dev = await c.info();
  const plan = planWrite({ stock, soul, dev });
  if (!plan.ok) return { ok: false, errors: plan.errors, dev };
  const image = which === "stock" ? plan.stock.bytes.subarray(0, Math.min(plan.stock.bytes.length, plan.aprom)) : plan.soul.bytes;
  await c.writeAprom(image, progress);
  await c.run();
  return { ok: true, dev, plan, bytes: image.length };
}

// Request/reply over a WebHID HIDDevice (report ID 0, 64 bytes)
export function hidIo(device) {
  let chain = Promise.resolve();
  // A timed-out request may still be answered. Drop that late report before
  // the next request, or a CONNECT retry takes the old answer and SYNC_PACKNO
  // then sees the retry's own reply.
  let late = Promise.resolve();
  const bytesOf = (ev) => new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength).slice();
  const request = (p, ms) => {
    const run = async () => {
      await late;
      try { guardPacket(p); } catch (e) { throw e; }
      return await new Promise((resolve, reject) => {
        const on = (ev) => {
          const r = bytesOf(ev);
          if (!replyOk(p, r)) return;
          clearTimeout(t); device.removeEventListener("inputreport", on);
          resolve(r);
        };
        const t = setTimeout(() => {
          device.removeEventListener("inputreport", on);
          late = new Promise((done) => {
            const drop = () => { clearTimeout(wait); device.removeEventListener("inputreport", drop); done(); };
            const wait = setTimeout(() => { device.removeEventListener("inputreport", drop); done(); }, ms);
            device.addEventListener("inputreport", drop);
          });
          reject(new Error("The loader stopped answering."));
        }, ms);
        device.addEventListener("inputreport", on);
        device.sendReport(0, p).catch((e) => { clearTimeout(t); device.removeEventListener("inputreport", on); reject(e); });
      });
    };
    // CONNECT retries on this same io. A missed answer must not block the next try.
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  return { request };
}

export const isIspLoader = (d) => d?.vendorId === NUVOTON_VID && ISP_PIDS.includes(d.productId);
export const isWitmodM484 = (d) => d?.vendorId === NUVOTON_VID && d.productId === WITMOD_PID;

// Finder pin id (AT32 numbering, port * 16 + pin) -> M480 pin name. Must
// match fw/src/hardware/m480/soul_m480_hw.c (M480_PIN_MAP); the test
// app/tests/nuvoton_check.mjs compares the two.
const MAP = [
  ["A0", "PB0"], ["A1", "PB1"], ["A2", "PB2"], ["A3", "PB3"], ["A4", "PB4"], ["A5", "PB5"], ["A6", "PB6"], ["A7", "PB7"],
  ["B0", "PB8"], ["B1", "PB9"], ["C0", "PB10"], ["C1", "PB11"], ["C2", "PB12"], ["C3", "PB13"], ["C4", "PB14"], ["C5", "PB15"],
  ["A8", "PA0"], ["A9", "PA1"], ["A10", "PA2"], ["A11", "PA3"], ["A12", "PA4"], ["A15", "PA5"],
  ["B2", "PA6"], ["B3", "PA7"], ["B4", "PA8"], ["B5", "PA9"], ["B6", "PA10"], ["B7", "PA11"],
  ["B8", "PC0"], ["B9", "PC1"], ["B10", "PC2"], ["B11", "PC3"], ["B12", "PC4"], ["B13", "PC5"],
  ["C6", "PC6"], ["C7", "PC7"], ["C8", "PC8"], ["C9", "PC9"], ["C10", "PC10"], ["C11", "PC11"], ["C12", "PC12"], ["C13", "PC13"], ["C14", "PC14"],
  ["C15", "PD0"], ["D2", "PD1"], ["F4", "PD2"], ["F5", "PD3"], ["F6", "PD15"], ["F7", "PE0"],
];
export const M480_PINS = Object.fromEntries(MAP.map(([f, m]) => [(f.charCodeAt(0) - 65) * 16 + Number(f.slice(1)), m]));
export const m480PinName = (id) => M480_PINS[id] || null;
