// Read a USB recording (Wireshark + USBPcap, .pcapng or .pcap) of a maker's
// updater at work, and rebuild the firmware it wrote to the keyboard.
//
// Makers that don't publish their firmware still have to send it over USB to
// update a keyboard. Recorded on the owner's own PC with USBPcap, those
// packets carry the whole image; this file puts it back together for the
// protocols Soul HE already speaks:
//   - MadLions updater, V1 and V2 (app/flasher.mjs: AA 01 / AA 02 / AA 03 / AA 96)
//   - RongYuan 3151:502A (app/casefree.mjs: BA C0, 64-byte chunks, BA C2 with the sum)
//   - NuPhy update mode 19F5:6F10 (app/nuphy.mjs: 81 erase, 80 program, 82 verify, 83, 84)
//   - Wooting factory bootloader (app/wooting.mjs: DF DB commands, 256-byte blocks, CRC-24)
//   - ROM USB DFU with ST's DfuSe commands (app/dfu.mjs: Artery, ST, GigaDevice, Geehy)
//   - anything else (Bytech 314B:03EC and others): the HID reports in order, and
//     if they look like address + data chunks, a best-effort rebuild marked "guess"
//
// It only reads the file: nothing is sent to any device. Encrypted data is not
// decrypted; a rebuild whose bytes look random is reported as encrypted.
// tools/by_capture.py reads the same files (same parsing) for the command line.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { crc24, modelOf as wootingModel } from "./wooting.mjs";
import { ROM_DFU } from "./dfu.mjs";
import { entropy } from "./chipid.mjs";

export const LINKTYPE_USBPCAP = 249;
export const MAX_CAPTURE = 1024 * 1024 * 1024;
const XFER = { iso: 0, interrupt: 1, control: 2, bulk: 3 };
const STAGE = { setup: 0, data: 1, status: 2, complete: 3 };

export class BadCapture extends Error {}

const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
export const hex4 = (v) => (v >>> 0).toString(16).toUpperCase().padStart(4, "0");
export const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
export const idText = (vid, pid) => `${hex4(vid)}:${hex4(pid)}`;
const hexBytes = (u8, n = u8.length) => [...u8.subarray(0, n)].map((x) => x.toString(16).padStart(2, "0")).join(" ");

//--------------------------------------------------------------------+
// pcap / pcapng
//--------------------------------------------------------------------+

// [{ t (seconds), link, data }] from a pcapng or pcap file
export function packets(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 24) throw new BadCapture("This file is too short to be a USB recording.");
  if (b.length > MAX_CAPTURE) throw new BadCapture("This recording is over 1 GB. Record only the update itself.");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic === 0x0a0d0d0a) return pcapng(b, dv);
  if ([0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(magic)) return pcap(b, dv);
  throw new BadCapture("This is not a Wireshark recording (.pcapng or .pcap).");
}

function pcap(b, dv) {
  const m = dv.getUint32(0, true);
  const lit = m === 0xa1b2c3d4 || m === 0xa1b23c4d;
  const nano = (lit ? m : dv.getUint32(0, false)) === 0xa1b23c4d;
  const link = dv.getUint32(20, lit) & 0xffff;
  const out = [];
  for (let o = 24; o + 16 <= b.length;) {
    const sec = dv.getUint32(o, lit), frac = dv.getUint32(o + 4, lit), cap = dv.getUint32(o + 8, lit);
    if (o + 16 + cap > b.length) throw new BadCapture("The recording is cut short (a packet runs past the end).");
    out.push({ t: sec + frac * (nano ? 1e-9 : 1e-6), link, data: b.subarray(o + 16, o + 16 + cap) });
    o += 16 + cap;
  }
  return out;
}

function pcapng(b, dv) {
  let lit = true, ifaces = [];
  const out = [];
  for (let o = 0; o + 12 <= b.length;) {
    let type = dv.getUint32(o, lit);
    if (type === 0x0a0d0d0a || dv.getUint32(o, true) === 0x0a0d0d0a) {
      const bom = dv.getUint32(o + 8, true);
      if (bom === 0x1a2b3c4d) lit = true;
      else if (bom === 0x4d3c2b1a) lit = false;
      else throw new BadCapture("This recording has a bad pcapng header.");
      type = 0x0a0d0d0a;
      ifaces = [];
    }
    const len = dv.getUint32(o + 4, lit);
    if (len < 12 || len % 4 || o + len > b.length) throw new BadCapture(`This recording is damaged (bad block at byte ${o}).`);
    const body = o + 8, end = o + len - 4;
    if (type === 1) {
      const link = dv.getUint16(body, lit);
      let res = 1e-6;
      for (let p = body + 8; p + 4 <= end;) {
        const code = dv.getUint16(p, lit), n = dv.getUint16(p + 2, lit);
        if (code === 0) break;
        if (code === 9 && n >= 1) { const r = b[p + 4]; res = r & 0x80 ? 2 ** -(r & 0x7f) : 10 ** -r; }
        p += 4 + ((n + 3) & ~3);
      }
      ifaces.push({ link, res });
    } else if (type === 6) {
      const id = dv.getUint32(body, lit), hi = dv.getUint32(body + 4, lit), lo = dv.getUint32(body + 8, lit), cap = dv.getUint32(body + 12, lit);
      if (id >= ifaces.length || body + 20 + cap > end) throw new BadCapture(`This recording is damaged (bad packet at byte ${o}).`);
      out.push({ t: (hi * 4294967296 + lo) * ifaces[id].res, link: ifaces[id].link, data: b.subarray(body + 20, body + 20 + cap) });
    } else if (type === 3) {
      if (!ifaces.length) throw new BadCapture("This recording is damaged (a packet before any interface).");
      const orig = dv.getUint32(body, lit);
      out.push({ t: 0, link: ifaces[0].link, data: b.subarray(body + 4, Math.min(body + 4 + orig, end)) });
    }
    o += len;
  }
  return out;
}

// The USBPcap header in front of each packet (27 bytes; 28 for control, with the stage)
export function usbpcap(p) {
  if (p.length < 27) return null;
  const hlen = le16(p, 0);
  if (hlen < 27 || hlen > p.length) return null;
  const irp = le32(p, 2) + le32(p, 6) * 4294967296;
  const info = p[16], bus = le16(p, 17), dev = le16(p, 19), ep = p[21], xfer = p[22], dlen = le32(p, 23);
  const stage = xfer === XFER.control && hlen >= 28 ? p[27] : null;
  return { irp, status: le32(p, 10), fromDevice: !!(info & 1), bus, dev, ep, xfer, stage, data: p.subarray(hlen, hlen + dlen) };
}

//--------------------------------------------------------------------+
// Transfers per device
//--------------------------------------------------------------------+

// Read a recording: the devices (by the device descriptors it saw) and every
// transfer that carried data, in order, each tagged with the VID:PID the
// address belonged to at the time (a keyboard that restarts in update mode
// comes back as another device, often at another address).
// A transfer: { i, t, vid, pid, bus, dev, dir: "out"|"in", type: "interrupt"|"bulk"|"control",
//               ep, setup: { rt, req, value, index, length } | null, data }
export function readCapture(bytes) {
  const all = packets(bytes);
  const map = new Map();           // "bus:dev" -> [vid, pid]
  const pending = new Map();       // "bus:dev:irp" -> setup bytes
  const configs = new Map();       // "vid:pid" -> [config descriptor bytes]
  const transfers = [];
  const came = [];                 // [{ bus, dev, vid, pid, t, live }]: devices that said who they are; live: not at the very start (USBPcap asks those that are there already)
  let t0 = null, usb = 0, talk = false;
  for (const pk of all) {
    if (pk.link !== LINKTYPE_USBPCAP) continue;
    const u = usbpcap(pk.data);
    if (!u) continue;
    usb++;
    if (t0 === null) t0 = pk.t;
    if (u.xfer !== XFER.control) talk = true;
    const key = `${u.bus}:${u.dev}`;
    const d = u.data;
    const id = map.get(key);
    const push = (dir, type, setup, data) => {
      if (!id) return;
      transfers.push({ i: transfers.length, t: pk.t - t0, vid: id[0], pid: id[1], bus: u.bus, dev: u.dev, dir, type, ep: u.ep, setup, data });
    };
    if (u.xfer === XFER.control) {
      const pkey = `${key}:${u.irp}`;
      if (u.stage === STAGE.setup && !u.fromDevice && d.length >= 8) {
        const setup = { rt: d[0], req: d[1], value: le16(d, 2), index: le16(d, 4), length: le16(d, 6) };
        if (!(setup.rt & 0x80) && d.length > 8) { push("out", "control", setup, d.subarray(8)); continue; }   // older USBPcap: data with the setup
        pending.set(pkey, setup);
        if (!(setup.rt & 0x80) && setup.length === 0) { pending.delete(pkey); push("out", "control", setup, d.subarray(8, 8)); }
        continue;
      }
      // the device descriptor reply: which VID:PID lives at this address
      if (u.fromDevice && d.length >= 12 && d[0] === 18 && d[1] === 1) {
        const setup = pending.get(pkey);
        if (!setup || (setup.req === 6 && setup.value >> 8 === 1)) {
          map.set(key, [le16(d, 8), le16(d, 10)]);
          came.push({ bus: u.bus, dev: u.dev, vid: le16(d, 8), pid: le16(d, 10), t: pk.t - t0, live: talk });
          pending.delete(pkey);
          continue;
        }
      }
      const setup = pending.get(pkey);
      if (!setup) continue;
      if (u.fromDevice && setup.req === 6 && setup.value >> 8 === 2 && d.length >= 9 && d[1] === 2 && id) {
        const k = idText(id[0], id[1]);
        if (!configs.has(k)) configs.set(k, []);
        configs.get(k).push(d.slice());
      }
      if (d.length) {
        pending.delete(pkey);
        const into = !!(setup.rt & 0x80);
        if (into === u.fromDevice) push(into ? "in" : "out", "control", setup, d);
      } else if (u.fromDevice) pending.delete(pkey);
    } else if (u.xfer === XFER.interrupt || u.xfer === XFER.bulk) {
      const into = !!(u.ep & 0x80);
      if (d.length && into === u.fromDevice) push(into ? "in" : "out", u.xfer === XFER.bulk ? "bulk" : "interrupt", null, d);
    }
  }
  if (!usb) throw new BadCapture("This recording has no USB packets in it (it was not made with USBPcap).");
  return { transfers, configs, came, devices: deviceList(transfers, map) };
}

// What a VID:PID is to this file: which protocol it would speak
export function knownDevice(vid, pid) {
  const rom = ROM_DFU.find((r) => r.vendorId === vid && r.productId === pid);
  if (rom) return { proto: "dfu", name: `${rom.name} chip recovery mode (USB DFU)` };
  if (vid === 0x373b) return { proto: "madlions", name: "MadLions / ATK keyboard or its updater" };
  if (vid === 0x3151 && pid === 0x502a) return { proto: "rongyuan", name: "RongYuan updater (3151:502A)" };
  if (vid === 0x19f5 && pid === 0x6f10) return { proto: "nuphy", name: "NuPhy update mode (19F5:6F10)" };
  if (vid === 0x31e3 && (pid & 0x0f) === 0x0f) return { proto: "wooting", name: "Wooting update mode" };
  if (vid === 0x31e3) return { proto: null, name: "Wooting keyboard" };
  if (vid === 0x314b && pid === 0x03ec) return { proto: "guess", name: "Bytech BY bootloader (314B:03EC)" };
  const more = knownDeviceRiscv(vid, pid); if (more) return more;
  return { proto: null, name: "" };
}

function deviceList(transfers, map) {
  const by = new Map();
  for (const [, [vid, pid]] of map) {
    const k = idText(vid, pid);
    if (!by.has(k)) by.set(k, { id: k, vid, pid, out: 0, in: 0, bytesOut: 0, ...knownDevice(vid, pid) });
  }
  for (const t of transfers) {
    const k = idText(t.vid, t.pid);
    const e = by.get(k);
    if (!e) continue;
    e[t.dir]++;
    if (t.dir === "out") e.bytesOut += t.data.length;
  }
  return [...by.values()].sort((a, b) => b.bytesOut - a.bytesOut);
}

// HID reports (and other data) to and from one device, for showing in order
export function reportLines(cap, vid, pid, max = 2000) {
  const out = [];
  for (const t of cap.transfers) {
    if (t.vid !== vid || t.pid !== pid) continue;
    let what;
    if (t.type === "control") {
      const s = t.setup;
      if (s.rt === 0x21 && s.req === 0x09) what = `SET_REPORT ${["", "input", "output", "feature"][s.value >> 8] || "?"} ${s.value & 255}`;
      else if (s.rt === 0xa1 && s.req === 0x01) what = `GET_REPORT ${["", "input", "output", "feature"][s.value >> 8] || "?"} ${s.value & 255}`;
      else if (s.rt === 0x21 && s.req === 0x01) what = `DFU DNLOAD block ${s.value}`;
      else if (s.rt === 0xa1 && s.req === 0x02) what = `DFU UPLOAD block ${s.value}`;
      else if (s.rt === 0xa1 && s.req === 0x03) what = "DFU GETSTATUS";
      else if ((s.rt & 0x60) === 0) continue;    // standard requests (descriptors): left out
      else what = `control ${s.rt.toString(16)}/${s.req.toString(16)}`;
    } else what = `${t.type} ep ${t.ep.toString(16).padStart(2, "0")}`;
    out.push({ t: t.t, dir: t.dir.toUpperCase(), what, size: t.data.length, hex: hexBytes(t.data, Math.min(t.data.length, 64)) + (t.data.length > 64 ? " …" : "") });
    if (out.length >= max) break;
  }
  return out;
}

//--------------------------------------------------------------------+
// Reports sent to the device (the rebuild only ever reads the host's side)
//--------------------------------------------------------------------+

// { kind: "output"|"feature"|"dfu"|"other", id, data, t, i } for each OUT
// transfer with data; a HID report ID other than 0 is dropped from the data
function outReports(cap, vid, pid) {
  const r = [];
  for (const t of cap.transfers) {
    if (t.vid !== vid || t.pid !== pid || t.dir !== "out") continue;
    if (t.type === "control") {
      const s = t.setup;
      if (s.rt === 0x21 && s.req === 0x09) {
        const type = s.value >> 8, id = s.value & 255;
        r.push({ kind: type === 3 ? "feature" : type === 2 ? "output" : "other", id, data: id && t.data[0] === id ? t.data.subarray(1) : t.data, t: t.t, i: t.i });
      } else if (s.rt === 0x21 && s.req === 0x01) r.push({ kind: "dfu", block: s.value, data: t.data, t: t.t, i: t.i });
    } else if (t.data.length) {
      // a 65-byte write on a 64-byte endpoint carries report ID 0 in front
      const data = t.data.length === 65 && t.data[0] === 0 ? t.data.subarray(1) : t.data;
      r.push({ kind: "output", id: 0, data, t: t.t, i: t.i });
    }
  }
  return r;
}
function inReports(cap, vid, pid) {
  return cap.transfers.filter((t) => t.vid === vid && t.pid === pid && t.dir === "in" && !(t.type === "control" && (t.setup.rt & 0x60) === 0));
}

// A flat image from (address, bytes) writes; later writes win.
// Returns { base, bytes, holes, rewrites, outside: [addr] }
function assemble(writes, { inFlash = () => true } = {}) {
  const inside = writes.filter((w) => inFlash(w.addr));
  const outside = [...new Set(writes.filter((w) => !inFlash(w.addr)).map((w) => w.addr))];
  if (!inside.length) return null;
  const base = Math.min(...inside.map((w) => w.addr));
  const end = Math.max(...inside.map((w) => w.addr + w.data.length));
  if (end - base > 16 * 1024 * 1024) return null;
  const bytes = new Uint8Array(end - base).fill(0xff);
  const seen = new Uint8Array(end - base);
  let rewrites = 0;
  for (const w of inside) {
    const o = w.addr - base;
    for (let i = 0; i < w.data.length; i++) if (seen[o + i] && bytes[o + i] !== w.data[i]) { rewrites++; break; }
    bytes.set(w.data, o);
    seen.fill(1, o, o + w.data.length);
  }
  let holes = 0;
  for (let i = 0; i < seen.length; i++) if (!seen[i] && (i === 0 || seen[i - 1])) holes++;
  return { base, bytes, holes, rewrites, outside };
}

//--------------------------------------------------------------------+
// MadLions updater (app/flasher.mjs), V1 and V2
//--------------------------------------------------------------------+
function mlFrameOk(p) {
  if (p.length !== 64 || p[0] !== 0xaa) return false;
  let acc = 0;
  for (let i = 0; i < 63; i++) acc |= p[i];
  return p[63] === acc;
}
function rebuildMadLions(reps) {
  const pk = reps.filter((r) => r.kind === "output" || r.kind === "feature").map((r) => r.data).filter(mlFrameOk);
  // sessions start at AA 01 (pages, base)
  const sessions = [];
  for (const p of pk) {
    if (p[1] === 0x01) sessions.push({ base: be32(p, 6), pages: be32(p, 2), writes: [], done: false, erase: null });
    else if (!sessions.length) continue;
    else if (p[1] === 0x02) sessions.at(-1).erase = be32(p, 2);
    else if (p[1] === 0x03) {
      const n = p[7];                                   // AA 03 <addr u32> <idx> <len> <last> <data>
      if (n < 1 || n > 54) continue;
      sessions.at(-1).writes.push({ addr: be32(p, 2), data: p.subarray(9, 9 + n), last: p[8] === 1 });
    } else if (p[1] === 0x96) sessions.at(-1).done = true;
  }
  const s = [...sessions].reverse().find((x) => x.writes.length);
  if (!s) return null;
  const a = assemble(s.writes);
  if (!a) return null;
  const notes = [], problems = [];
  const v2 = s.base === 0x08010000;
  notes.push(`MadLions updater${v2 ? " (V2, Artery)" : s.base === 0x08020000 ? " (V1)" : ""}: ${s.writes.length} data packets from ${hex8(s.base)}.`);
  if (a.base !== s.base) problems.push(`The first data packet is at ${hex8(a.base)}, not at the start the updater was given (${hex8(s.base)}).`);
  if (a.holes) problems.push(`${a.holes} gap(s) in the data: some packets are missing from the recording.`);
  if (s.pages && s.pages * 0x800 < a.bytes.length) problems.push("More data than the updater was told to expect.");
  if (s.pages && Math.ceil(a.bytes.length / 0x800) !== s.pages) problems.push(`The updater was told ${s.pages} pages; the data fills ${Math.ceil(a.bytes.length / 0x800)}.`);
  if (!s.writes.at(-1).last) problems.push("The last data packet is not marked as the end of its page: the recording may stop early.");
  if (s.done) notes.push("The updater finished (AA 96 seen).");
  else problems.push("The updater's finish packet (AA 96) is not in the recording.");
  if (sessions.length > 1) notes.push(`${sessions.length} update attempts in the recording; the last one with data is used.`);
  return { protocol: "madlions", label: "MadLions updater", guess: false, base: a.base, bytes: a.bytes, notes, problems };
}

//--------------------------------------------------------------------+
// RongYuan 3151:502A (app/casefree.mjs ryWrite)
//--------------------------------------------------------------------+
const RY_BASE = 0x08005000;
function rebuildRongYuan(reps) {
  const pk = reps.filter((r) => (r.kind === "feature" || r.kind === "output") && r.data.length === 64).map((r) => r.data);
  let result = null, attempts = 0;
  for (let i = 0; i < pk.length; i++) {
    const p = pk[i];
    if (p[0] !== 0xba || p[1] !== 0xc0) continue;
    const count = le16(p, 2), size = p[4] | (p[5] << 8) | (p[6] << 16);
    if (!count || size > count * 64 || size <= (count - 1) * 64) continue;
    attempts++;
    const chunks = pk.slice(i + 1, i + 1 + count);
    if (chunks.length < count) { result = result || { short: true, count, got: chunks.length }; break; }
    const end = pk[i + 1 + count];
    const img = new Uint8Array(count * 64);
    chunks.forEach((c, k) => img.set(c, k * 64));
    let sum = 0;
    for (const x of img) sum += x;
    sum &= 0xffffff;
    const notes = [`RongYuan updater: ${count} chunks of 64 bytes, ${size} bytes from ${hex8(RY_BASE)}.`], problems = [];
    if (end && end[0] === 0xba && end[1] === 0xc2) {
      const want = end[4] | (end[5] << 8) | (end[6] << 16);
      if (le16(end, 2) !== count) problems.push("The updater's closing packet gives another chunk count.");
      if (want === sum) notes.push("The data adds up to the sum the updater sent at the end (BA C2).");
      else problems.push(`The data does not add up to the updater's own sum (${want.toString(16)} vs ${sum.toString(16)}): packets are missing or extra.`);
    } else problems.push("The updater's closing packet (BA C2) is not where it should be.");
    result = { protocol: "rongyuan", label: "RongYuan updater", guess: false, base: RY_BASE, bytes: img.slice(0, size), notes, problems };
    i += count + 1;
  }
  if (!result) return null;
  if (result.short) return { protocol: "rongyuan", label: "RongYuan updater", guess: false, base: RY_BASE, bytes: new Uint8Array(0), notes: [], problems: [`The recording stops after ${result.got} of ${result.count} chunks.`] };
  if (attempts > 1) result.notes.push(`${attempts} update attempts in the recording; the last complete one is used.`);
  return result;
}

//--------------------------------------------------------------------+
// NuPhy update mode 19F5:6F10 (app/nuphy.mjs)
//--------------------------------------------------------------------+
const NUPHY_BASE = 0x08005000;
function rebuildNuphy(reps) {
  const pk = reps.filter((r) => r.kind === "output" && r.data.length === 64).map((r) => r.data);
  let prog = [], verify = [], erase = 0, end = false, success = false;
  for (const p of pk) {
    if (p[0] === 0x81 && p[1] === 0x07) { erase++; prog = []; verify = []; end = false; success = false; continue; }
    if ((p[0] === 0x80 || p[0] === 0x82) && p[1] >= 1 && p[1] <= 32) {
      let tail = true;
      for (let i = 6 + p[1]; i < 64; i++) if (p[i]) { tail = false; break; }
      if (!tail) continue;
      (p[0] === 0x80 ? prog : verify).push({ addr: NUPHY_BASE + le32(p, 2), data: p.subarray(6, 6 + p[1]) });
    } else if (p[0] === 0x83 && p[1] === 0x02) end = true;
    else if (p[0] === 0x84 && p[1] === 0x01) success = true;
  }
  if (prog.length < 4) return null;
  const a = assemble(prog);
  if (!a) return null;
  const notes = [`NuPhy update mode: ${prog.length} PROGRAM packets from ${hex8(a.base)}.`], problems = [];
  if (a.base !== NUPHY_BASE) problems.push(`The first write is at ${hex8(a.base)}, not at the program start ${hex8(NUPHY_BASE)}.`);
  if (a.holes) problems.push(`${a.holes} gap(s) in the data: some packets are missing from the recording.`);
  if (verify.length) {
    const v = assemble(verify);
    if (v && v.base === a.base && v.bytes.length === a.bytes.length && v.bytes.every((x, i) => x === a.bytes[i])) notes.push("The VERIFY packets carry the same data.");
    else problems.push("The VERIFY packets do not carry the same data as the PROGRAM packets.");
  }
  if (!erase) problems.push("The erase packet is not in the recording (it may have started late).");
  if (end && success) notes.push("The updater finished (END and SUCCESS seen).");
  else problems.push("The updater's END / SUCCESS packets are not in the recording.");
  return { protocol: "nuphy", label: "NuPhy update mode", guess: false, base: a.base, bytes: a.bytes, notes, problems };
}

//--------------------------------------------------------------------+
// Wooting factory bootloader (app/wooting.mjs)
//--------------------------------------------------------------------+
function rebuildWooting(reps, cap, vid, pid) {
  const isCmd = (r) => r.kind === "feature" && r.data.length >= 7 && r.data[0] === 0xdf && r.data[1] === 0xdb;
  if (!reps.some(isCmd)) return null;
  const m = wootingModel(pid);
  const base = m ? m.appBase : 0x08008000;
  let buf = [], blocks = new Map(), count = null, crcAsked = null;
  for (const r of reps) {
    if (isCmd(r)) {
      const cmd = r.data[2], param = le32(r.data, 3);
      if (cmd === 2) { count = param; blocks = new Map(); buf = []; }
      else if (cmd === 3) {
        if (buf.length >= 256) blocks.set(param, Uint8Array.from(buf.slice(buf.length - 256)));
        buf = [];
      } else if (cmd === 4) crcAsked = r.t;
    } else if (r.kind === "output") buf.push(...r.data);
  }
  if (!blocks.size) return null;
  const n = count ?? Math.max(...blocks.keys()) + 1;
  const img = new Uint8Array(n * 256).fill(0xff);
  let missing = 0;
  for (let i = 0; i < n; i++) { const b = blocks.get(i); if (b) img.set(b, i * 256); else missing++; }
  const notes = [`Wooting bootloader: ${blocks.size} blocks of 256 bytes from ${hex8(base)}${m ? "" : " (the 80HE's start; this model's is not known)"}.`], problems = [];
  if (missing) problems.push(`${missing} of ${n} blocks are missing from the recording.`);
  if (count == null) problems.push("The start of the upload is not in the recording.");
  // The bootloader's own CRC-24 answer, if the recording has it
  if (crcAsked != null) {
    const ins = inReports(cap, vid, pid).filter((t) => t.t >= crcAsked);
    let bytes = [];
    for (const t of ins) { bytes.push(...t.data); if (bytes.length >= 8) break; }
    if (bytes[0] === 0xdf && bytes[1] === 0xdb && (bytes[2] === 4 || bytes[2] === 0xff) && bytes[3] === 0x88 && bytes[4] >= 3) {
      const crc = bytes[5] | (bytes[6] << 8) | (bytes[7] << 16);
      if (crc === crc24(img)) notes.push("Matches the CRC-24 the bootloader reported after writing.");
      else problems.push(`Does not match the CRC-24 the bootloader reported (${crc.toString(16)} vs ${crc24(img).toString(16)}).`);
    }
  }
  return { protocol: "wooting", label: "Wooting bootloader", guess: false, base, bytes: img, notes, problems };
}

//--------------------------------------------------------------------+
// ROM USB DFU with DfuSe commands (app/dfu.mjs)
//--------------------------------------------------------------------+
// wTransferSize from the DFU functional descriptor (type 0x21) in a configuration descriptor
function transferSize(configs) {
  for (const c of configs || []) {
    for (let i = 0; i + 1 < c.length && c[i] > 0; i += c[i]) if (c[i + 1] === 0x21 && c[i] >= 7) return le16(c, i + 5);
  }
  return 0;
}
const inFlash = (a) => (a >= 0x08000000 && a < 0x08800000) || a < 0x00200000;
function rebuildDfu(reps, cap, vid, pid) {
  const dn = reps.filter((r) => r.kind === "dfu");
  if (!dn.some((r) => r.data.length)) return null;
  const dfuse = dn.some((r) => r.block === 0 && r.data.length === 5 && r.data[0] === 0x21);
  const notes = [], problems = [];
  let xfer = transferSize(cap.configs.get(idText(vid, pid)));
  const dataBlocks = dn.filter((r) => (dfuse ? r.block >= 2 : true) && r.data.length && !(dfuse && r.block === 0));
  const biggest = Math.max(0, ...dataBlocks.map((r) => r.data.length));
  if (!xfer) xfer = biggest;
  else if (biggest > xfer) { problems.push(`Blocks are bigger than the transfer size the device gave (${biggest} vs ${xfer}); the bigger one is used.`); xfer = biggest; }
  const writes = [];
  let ptr = null, erases = 0, mass = false;
  if (dfuse) {
    for (const r of dn) {
      if (r.block === 0) {
        if (r.data.length === 5 && r.data[0] === 0x21) ptr = le32(r.data, 1);
        else if (r.data.length === 5 && r.data[0] === 0x41) erases++;
        else if (r.data.length === 1 && r.data[0] === 0x41) mass = true;
      } else if (r.block >= 2 && r.data.length) {
        if (ptr == null) { problems.push("Data was sent before any address was set: left out."); continue; }
        writes.push({ addr: ptr + (r.block - 2) * xfer, data: r.data });
      }
    }
  } else {
    // plain DFU 1.1: blocks in order from block 0, no addresses
    for (const r of dn) if (r.data.length) writes.push({ addr: 0x08000000 + r.block * xfer, data: r.data });
    problems.push("Plain DFU (no addresses in the recording): the start address 0x08000000 is assumed.");
  }
  const a = assemble(writes, { inFlash });
  if (!a) return null;
  notes.push(`USB DFU${dfuse ? " (DfuSe)" : ""}: ${writes.length} data blocks of up to ${xfer} bytes from ${hex8(a.base)}.`);
  if (erases || mass) notes.push(mass ? "The updater erased the whole chip first." : `The updater erased ${erases} page(s) first.`);
  if (a.holes) problems.push(`${a.holes} gap(s) in the data (filled with FF): the updater skipped them, or packets are missing.`);
  if (a.outside.length) notes.push(`It also wrote outside the program flash (${a.outside.map(hex8).join(", ")}, for example the option bytes); that part is not in the file.`);
  if (a.rewrites) notes.push(`${a.rewrites} write(s) went over data written before; the last one is kept.`);
  return { protocol: "dfu", label: "USB DFU (chip recovery mode)", guess: false, base: a.base, bytes: a.bytes, notes, problems };
}

//--------------------------------------------------------------------+
// Anything else: address + payload chunks, a guess
//--------------------------------------------------------------------+
// Looks through the reports sent to the device for a field that counts up by
// the same step every time (an address or offset) with a payload of that
// step right after it. Only offered when most packets fit the pattern.
export function guessChunks(reps) {
  const pk = reps.filter((r) => r.kind === "output" || r.kind === "feature" || r.kind === "other").map((r) => r.data).filter((d) => d.length >= 16);
  if (pk.length < 8) return null;
  // the most common first byte (the "write" command)
  const groups = new Map();
  for (const p of pk) { const k = `${p.length}:${p[0]}`; groups.set(k, (groups.get(k) || []).concat([p])); }
  const g = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  if (g.length < 8) return null;
  const len = g[0].length;
  let best = null;
  for (let o = 1; o <= 8; o++) {
    for (const big of [false, true]) {
      if (o + 4 > len) continue;
      const all = g.map((p) => (big ? be32(p, o) : le32(p, o)));
      const deltas = new Map();
      for (let i = 1; i < all.length; i++) { const d = all[i] - all[i - 1]; deltas.set(d, (deltas.get(d) || 0) + 1); }
      const [step, hits] = [...deltas.entries()].sort((a, b) => b[1] - a[1])[0] || [0, 0];
      if (step < 8 || step > len - o - 4 || hits < (all.length - 1) * 0.8) continue;
      // only the packets in the counting run (start / end packets of the same shape drop out)
      const keep = all.map((x, i) => (i > 0 && x - all[i - 1] === step) || (i + 1 < all.length && all[i + 1] - x === step));
      const m = g.filter((_, i) => keep[i]), v = all.filter((_, i) => keep[i]);
      if (m.length < 8) continue;
      // payload right after the address, or after a length field equal to the step
      for (const skip of [2, 1, 0]) {
        const p = o + 4 + skip;
        if (p + step > len) continue;
        const body = m.slice(0, -1);
        if (skip === 1 && !body.every((x) => x[o + 4] === step)) continue;
        if (skip === 2 && !body.every((x) => le16(x, o + 4) === step || ((x[o + 4] << 8) | x[o + 5]) === step)) continue;
        const score = m.length / g.length + (skip ? 0.01 : 0);
        if (!best || score > best.score) best = { o, big, step, p, skip, score, v, m };
        break;
      }
    }
  }
  if (!best) return null;
  const first = best.v[0];
  const absolute = first >= 0x08000000 && first < 0x08800000;
  const writes = best.m.map((x, i) => {
    let n = best.step;
    if (best.skip === 1) n = Math.min(x[best.o + 4] || best.step, best.step);
    if (best.skip === 2) n = Math.min(le16(x, best.o + 4) <= best.step ? le16(x, best.o + 4) || best.step : (x[best.o + 4] << 8) | x[best.o + 5], best.step);
    return { addr: (absolute ? 0 : 0x08000000) + best.v[i], data: x.subarray(best.p, best.p + n) };
  });
  const a = assemble(writes);
  if (!a) return null;
  return { a, ...best, count: best.m.length, cmd: g[0][0], absolute };
}
function rebuildGuess(reps) {
  const r = guessChunks(reps);
  if (!r) return null;
  const notes = [
    `Guess: ${r.count} reports that start with ${r.cmd.toString(16).padStart(2, "0")} carry ${r.big ? "a big-endian" : "a little-endian"} ${r.absolute ? "address" : "offset"} at byte ${r.o} that counts up by ${r.step}, with ${r.step} bytes of data from byte ${r.p}.`,
    r.absolute ? `Placed at ${hex8(r.a.base)}.` : "The numbers look like offsets, not addresses: the start address is not known (0x08000000 is shown).",
  ];
  const problems = ["This protocol is not known to Soul HE: the layout of the packets is a guess. Check the result before relying on it."];
  if (r.a.holes) problems.push(`${r.a.holes} gap(s) in the data.`);
  return { protocol: "guess", label: "Unknown protocol", guess: true, base: r.a.base, bytes: r.a.bytes, notes, problems };
}

//--------------------------------------------------------------------+
// All together
//--------------------------------------------------------------------+
const ORDER = ["madlions", "rongyuan", "nuphy", "wooting", "dfu"];
const BUILDERS = { madlions: rebuildMadLions, rongyuan: rebuildRongYuan, nuphy: rebuildNuphy, wooting: rebuildWooting, dfu: rebuildDfu };

// Every image that can be rebuilt from what was sent to vid:pid. Each:
// { protocol, label, guess, base, bytes, notes, problems, encrypted, entropy, name }
export function rebuild(cap, vid, pid) {
  const reps = outReports(cap, vid, pid);
  const known = knownDevice(vid, pid).proto;
  const run = (list) => {
    const got = [];
    for (const p of list) {
      let r = null;
      try { r = BUILDERS[p](reps, cap, vid, pid); } catch { r = null; }
      if (r) got.push(r);
    }
    return got;
  };
  // A device a protocol here belongs to is read only as that protocol; the
  // others are tried only if it gives nothing (a re-badged updater)
  let out = known && BUILDERS[known] ? run([known]) : [];
  if (!out.length) out = run(ORDER.filter((p) => p !== known));
  if (!out.length) { const g = rebuildGuess(reps); if (g) out.push(g); }
  for (const r of out) {
    r.entropy = r.bytes.length ? entropy(r.bytes.subarray(0, Math.min(r.bytes.length, 65536))) : 0;
    r.encrypted = r.entropy > 7.8;
    if (r.encrypted) r.problems.unshift("Encrypted: can't be read. The data the updater sent looks random, so it is encrypted or packed; it can only go back on through the maker's own updater.");
    r.name = `${r.guess ? "guess" : "stock"}-${hex4(vid)}-${hex4(pid)}-${r.protocol}-${hex8(r.base).slice(2)}.bin`.toLowerCase();
    r.complete = !r.problems.length;
  }
  return out;
}

// The device in a recording most likely to have been updated: one a
// protocol here knows, with the most data sent to it
export function pickDevice(cap) {
  const scored = cap.devices.filter((d) => d.out > 0).map((d) => ({ d, s: (d.proto && d.proto !== "guess" ? 4 : d.proto === "guess" ? 2 : 0) * 1e9 + d.bytesOut }));
  scored.sort((a, b) => b.s - a.s);
  return scored[0]?.d || null;
}

//--------------------------------------------------------------------+
// WCH ROM loader (app/wchisp.mjs) and the SparkLink / XSYD bootloader
// (app/xsyd.mjs). Added for the RISC-V routes; nothing above depends on it
// except the one knownDevice line.
//--------------------------------------------------------------------+
function knownDeviceRiscv(vid, pid) {
  if ((vid === 0x4348 || vid === 0x1a86) && pid === 0x55e0) return { proto: "wchisp", name: `WCH chip loader (${idText(vid, pid)})` };
  if (vid === 0x1c4f && pid === 0xee88) return { proto: "guess", name: "SparkLink / XSYD bootloader (1C4F:EE88)" };
  return sparklinkDevice(vid, pid);
}

// WCH ISP over bulk: the data in PROGRAM (A5) packets is XORed with a key made
// from the chip's UID and id, which the loader sends back in its IDENTIFY (A1)
// and READ CONFIG (A7) replies; with those in the recording the image comes
// back in the clear. Offsets are from the start of flash (0x08000000 / 0).
function rebuildWchIsp(reps, cap, vid, pid) {
  const outs = reps.filter((r) => r.kind === "output").map((r) => r.data);
  const ins = inReports(cap, vid, pid).map((t) => t.data);
  const id = ins.find((d) => d[0] === 0xa1 && d[1] === 0 && d.length >= 6);
  const cfg = ins.find((d) => d[0] === 0xa7 && d[1] === 0 && (d[2] | (d[3] << 8)) >= 26);
  const prog = [], ver = [];
  let erase = 0, end = false;
  for (const p of outs) {
    if (p.length < 3) continue;
    const len = p[1] | (p[2] << 8);
    if (len !== p.length - 3) continue;
    if (p[0] === 0xa4 && len === 4) { erase++; prog.length = 0; ver.length = 0; }
    else if ((p[0] === 0xa5 || p[0] === 0xa6) && len >= 5) {
      const d = p.subarray(8);
      if (d.length) (p[0] === 0xa5 ? prog : ver).push({ addr: le32(p, 3), data: d });
    } else if (p[0] === 0xa2) end = true;
  }
  if (prog.length < 4) return null;
  if (!id || !cfg) return null;   // no UID / chip id in the recording: the data can't be unscrambled
  const problems = [], notes = [];
  const chipId = id[4], type = id[5];
  const uid = cfg.subarray(4 + 18, 4 + 26);
  const s = uid.reduce((a, x) => (a + x) & 255, 0);
  const key = new Uint8Array(8).fill(s); key[7] = (key[7] + chipId) & 255;
  const clear = (w) => ({ addr: w.addr, data: w.data.map((x, i) => x ^ key[i % 8]) });
  const a = assemble(prog.map(clear));
  if (!a) return null;
  notes.push(`WCH chip loader: chip id 0x${chipId.toString(16)}, type 0x${type.toString(16)}, ${prog.length} PROGRAM packets; data unscrambled with the key from its UID.`);
  if (cfg[4 + 2] !== 0xa5) notes.push("The chip reported read protection on (RDPR not A5).");
  if (a.base !== 0) problems.push(`The first write is at offset ${hex8(a.base)}, not at the start of flash.`);
  if (a.holes) problems.push(`${a.holes} gap(s) in the data: some packets are missing from the recording.`);
  if (ver.length) {
    const v = assemble(ver.map(clear));
    if (v && v.base === a.base && v.bytes.length === a.bytes.length && v.bytes.every((x, i) => x === a.bytes[i])) notes.push("The VERIFY packets carry the same data.");
    else problems.push("The VERIFY packets do not carry the same data as the PROGRAM packets.");
  }
  if (!erase) problems.push("The erase packet is not in the recording (it may have started late).");
  if (!end) problems.push("The loader's restart (ISP END) is not in the recording.");
  return { protocol: "wchisp", label: "WCH chip loader (ROM ISP)", guess: false, base: a.base, bytes: a.bytes, notes, problems };
}
BUILDERS.wchisp = rebuildWchIsp;

// The XSYD "0x5C" frames sent to and from a device, in order, for working out
// the SparkLink bootloader's commands from a recording (app/xsyd.mjs needs
// them): [{ i, dir, op, len, ck, data (first 16 payload bytes as hex) }]
export function xsydFrames(cap, vid, pid, max = 2000) {
  const out = [];
  const bufs = { out: null, in: null };
  for (const t of cap.transfers) {
    if (t.vid !== vid || t.pid !== pid || !t.data.length || out.length >= max) continue;
    if (t.type === "control" && !(t.setup.rt === 0x21 && t.setup.req === 0x09) && t.dir === "out") continue;
    let d = t.data.length === 65 && t.data[0] === 0 ? t.data.subarray(1) : t.data;
    let b = bufs[t.dir];
    if (!b) {
      if (d[0] !== 0x5c || d.length < 4) continue;
      b = bufs[t.dir] = { i: t.i, need: 4 + d[1], bytes: [] };
    }
    b.bytes.push(...d);
    if (b.bytes.length >= b.need) {
      const f = b.bytes.slice(0, b.need);
      out.push({ i: b.i, dir: t.dir, op: f[2], len: f[1], ck: f[3], data: hexBytes(Uint8Array.from(f.slice(4)), 16) });
      bufs[t.dir] = null;
    }
  }
  return out;
}

//--------------------------------------------------------------------+
// SparkLink XS117 updater (app/sparklink.mjs): 64-byte output reports
// 08 02 offset(LE32) length(LE16) data. What is rebuilt is the whole
// SparkLink file (head + program), checked by its own CRC-32, so a recording
// of the maker's update gives the maker's stock file back byte for byte.
//--------------------------------------------------------------------+
import { parseContainer as slParse, sparklinkModel as slModel } from "./sparklink.mjs";
function rebuildSparkLink(reps) {
  const pk = reps.filter((r) => r.kind === "output" && r.data.length === 64).map((r) => r.data);
  let session = null, done = null;
  for (const p of pk) {
    if (p[0] !== 0x08) continue;
    if (p[1] === 0x01) session = null;
    else if (p[1] === 0x02) {
      const off = le32(p, 2), len = p[6] | (p[7] << 8);
      if (!len || len > 56) continue;
      if (off === 0) session = [];
      session?.push({ addr: off, data: p.subarray(8, 8 + len) });
    } else if (p[1] === 0x03 && session?.length) { done = session; session = null; }
  }
  const writes = done || session;
  if (!writes || writes.length < 4) return null;
  const a = assemble(writes);
  if (!a || a.base !== 0) return null;
  const c = slParse(a.bytes);
  if (c.errors.some((e) => /not a SparkLink/.test(e))) return null;
  const problems = [...c.errors], notes = [];
  if (a.holes) problems.push(`${a.holes} gap(s) in the data: some packets are missing from the recording.`);
  if (!done) problems.push("The check step (08 03) is not in the recording: the update may not have finished.");
  notes.push(`SparkLink XS117 file for board 0x${(c.board >>> 0).toString(16).toUpperCase().padStart(8, "0")}: ${c.payloadLength} program bytes, CRC-32 ${c.ok ? "matches" : "does NOT match"}.`);
  return { protocol: "sparklink", label: "SparkLink XS117 updater (08 02)", guess: false, base: 0, bytes: a.bytes, notes, problems };
}
BUILDERS.sparklink = rebuildSparkLink;
ORDER.push("sparklink");
export const sparklinkDevice = (vid, pid) => (slModel(vid, pid) ? { proto: "sparklink", name: `${slModel(vid, pid).name} (SparkLink XS117)` } : null);
