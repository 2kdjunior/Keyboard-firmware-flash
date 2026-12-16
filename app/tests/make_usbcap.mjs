// Synthetic USB recordings (USBPcap, link type 249) of makers' updaters at
// work, for app/tests/usbcap_check.mjs and the getstock UI test. Each one
// carries the packets the updater would send for a known image, built with
// the same packet makers Soul HE itself uses (app/flasher.mjs,
// app/casefree.mjs, app/nuphy.mjs, app/wooting.mjs) or, for DFU and the
// unknown "Bytech-like" protocol, the documented framing.
//
//   node app/tests/make_usbcap.mjs <out dir>     writes every scenario as a file
//
// pcapng block layout: pcapng spec (IETF draft-ietf-opsawg-pcapng); USBPcap
// header: USBPcap's USBPCAP_BUFFER_PACKET_HEADER (27 bytes, +1 stage byte for
// control transfers), the same layout tools/by_capture.py reads.
import { flashPackets, frame, stockToUpdaterPacket } from "../flasher.mjs";
import { ryStart, ryChunks, ryComplete, ryChecksum } from "../casefree.mjs";
import { plan as nuphyPlan, NUPHY_MODELS, PID_AIR75HE } from "../nuphy.mjs";
import { blRequest, checkImage as wootingCheck, crc24 } from "../wooting.mjs";

const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };

// A program-like image: vectors, then low-entropy "code" (so the checks do
// not take it for encrypted), deterministic by seed
export function makeImage(size, { sp = 0x20008000, reset, seed = 1, random = false } = {}) {
  const b = new Uint8Array(size);
  let x = seed >>> 0;
  for (let i = 0; i < size; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    b[i] = random ? x >>> 24 : [0x00, 0x20, 0x46, 0x68, 0x70, 0xbd, 0xb5, 0xf0, 0x08, 0x48, 0x60, 0x4b, 0x01, 0xe7, 0xff, 0x30][(x >>> 24) & 15] ^ ((x >>> 20) & 3);
  }
  if (!random) { put32(b, 0, sp); put32(b, 4, reset); for (let v = 8; v < 0x40; v += 4) put32(b, v, reset + 0x40); }
  return b;
}

export class CapWriter {
  constructor({ format = "pcapng", oldSetup = false } = {}) {
    this.format = format; this.oldSetup = oldSetup; this.pk = []; this.t = 1_700_000_000_000_000; this.irp = 0xffffa00000001000n;
  }
  raw({ info, bus, dev, ep, xfer, stage = null, data = new Uint8Array(0), func = 9, irp }) {
    const hlen = stage == null ? 27 : 28;
    const p = new Uint8Array(hlen + data.length);
    const dv = new DataView(p.buffer);
    dv.setUint16(0, hlen, true);
    dv.setBigUint64(2, irp, true);
    dv.setUint32(10, 0, true);
    dv.setUint16(14, func, true);
    p[16] = info; dv.setUint16(17, bus, true); dv.setUint16(19, dev, true); p[21] = ep; p[22] = xfer;
    dv.setUint32(23, data.length, true);
    if (stage != null) p[27] = stage;
    p.set(data, hlen);
    this.t += 125;
    this.pk.push({ t: this.t, data: p });
  }
  nextIrp() { this.irp += 0x10n; return this.irp; }
  // control transfer: setup, [OUT data stage], completion with [IN data]
  control(bus, dev, setup, out = null, inData = null) {
    const irp = this.nextIrp();
    const s = Uint8Array.from(setup);
    if (out && this.oldSetup) {
      const both = new Uint8Array(8 + out.length); both.set(s); both.set(out, 8);
      this.raw({ info: 0, bus, dev, ep: 0, xfer: 2, stage: 0, data: both, func: 8, irp });
    } else {
      this.raw({ info: 0, bus, dev, ep: 0, xfer: 2, stage: 0, data: s, func: 8, irp });
      if (out) this.raw({ info: 0, bus, dev, ep: 0, xfer: 2, stage: 1, data: out, func: 8, irp });
    }
    if (inData) this.raw({ info: 1, bus, dev, ep: 0x80, xfer: 2, stage: 1, data: inData, func: 8, irp });
    this.raw({ info: 1, bus, dev, ep: inData ? 0x80 : 0, xfer: 2, stage: inData ? 2 : 3, func: 8, irp });
  }
  enumerate(bus, dev, vid, pid, { config = null } = {}) {
    const d = Uint8Array.from([18, 1, 0, 2, 0, 0, 0, 64, vid & 255, vid >> 8, pid & 255, pid >> 8, 0, 1, 1, 2, 3, 1]);
    this.control(bus, dev, [0x80, 6, 0, 1, 0, 0, 18, 0], null, d);
    if (config) this.control(bus, dev, [0x80, 6, 0, 2, 0, 0, config.length & 255, config.length >> 8], null, config);
  }
  setReport(bus, dev, type, id, data, iface = 0) {
    const body = id ? Uint8Array.from([id, ...data]) : Uint8Array.from(data);
    this.control(bus, dev, [0x21, 9, id, type, iface, 0, body.length & 255, body.length >> 8], body);
  }
  dnload(bus, dev, block, data, iface = 0) {
    const s = [0x21, 1, block & 255, block >> 8, iface, 0, data.length & 255, data.length >> 8];
    if (data.length) this.control(bus, dev, s, Uint8Array.from(data));
    else this.control(bus, dev, s);
  }
  getStatus(bus, dev, state = 5, iface = 0) { this.control(bus, dev, [0xa1, 3, 0, 0, iface, 0, 6, 0], null, Uint8Array.from([0, 1, 0, 0, state, 0])); }
  intOut(bus, dev, ep, data) {
    const irp = this.nextIrp();
    this.raw({ info: 0, bus, dev, ep, xfer: 1, data: Uint8Array.from(data), irp });
    this.raw({ info: 1, bus, dev, ep, xfer: 1, irp });
  }
  intIn(bus, dev, ep, data) {
    const irp = this.nextIrp();
    this.raw({ info: 0, bus, dev, ep, xfer: 1, irp });
    this.raw({ info: 1, bus, dev, ep, xfer: 1, data: Uint8Array.from(data), irp });
  }
  // a mouse moving now and then, so the recording has other traffic
  noise(n = 3) { for (let i = 0; i < n; i++) this.intIn(1, 2, 0x81, [0, i & 3, 0xff, 0, 0]); }

  bytes() {
    const parts = [];
    if (this.format === "pcap") {
      const h = new DataView(new ArrayBuffer(24));
      h.setUint32(0, 0xa1b2c3d4, true); h.setUint16(4, 2, true); h.setUint16(6, 4, true); h.setUint32(16, 65535, true); h.setUint32(20, 249, true);
      parts.push(new Uint8Array(h.buffer));
      for (const p of this.pk) {
        const r = new DataView(new ArrayBuffer(16));
        r.setUint32(0, Math.floor(p.t / 1e6), true); r.setUint32(4, p.t % 1e6, true); r.setUint32(8, p.data.length, true); r.setUint32(12, p.data.length, true);
        parts.push(new Uint8Array(r.buffer), p.data);
      }
    } else {
      const block = (type, body) => {
        const pad = (4 - (body.length % 4)) % 4;
        const len = 12 + body.length + pad;
        const b = new Uint8Array(len);
        const dv = new DataView(b.buffer);
        dv.setUint32(0, type, true); dv.setUint32(4, len, true); b.set(body, 8); dv.setUint32(len - 4, len, true);
        return b;
      };
      const shb = new DataView(new ArrayBuffer(16));
      shb.setUint32(0, 0x1a2b3c4d, true); shb.setUint16(4, 1, true); shb.setUint16(6, 0, true); shb.setBigInt64(8, -1n, true);
      parts.push(block(0x0a0d0d0a, new Uint8Array(shb.buffer)));
      const idb = new DataView(new ArrayBuffer(16));
      idb.setUint16(0, 249, true); idb.setUint32(4, 65535, true);
      idb.setUint16(8, 9, true); idb.setUint16(10, 1, true); idb.setUint8(12, 6);   // if_tsresol = 6 (microseconds)
      parts.push(block(1, new Uint8Array(idb.buffer)));
      for (const p of this.pk) {
        const body = new Uint8Array(20 + p.data.length);
        const dv = new DataView(body.buffer);
        const t = BigInt(p.t);
        dv.setUint32(0, 0, true); dv.setUint32(4, Number(t >> 32n), true); dv.setUint32(8, Number(t & 0xffffffffn), true);
        dv.setUint32(12, p.data.length, true); dv.setUint32(16, p.data.length, true);
        body.set(p.data, 20);
        parts.push(block(6, body));
      }
    }
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
}

//--------------------------------------------------------------------+
// Scenarios: { name, capture bytes, vid, pid, protocol, image, base }
//--------------------------------------------------------------------+

export function madlions({ v2 = true, image, drop = -1 } = {}) {
  const base = v2 ? 0x08010000 : 0x08020000;
  image = image || makeImage(v2 ? 0x9a40 : 0xb3f0 + 4 - (0xb3f0 % 4), { reset: base + 0x1c1, seed: v2 ? 2 : 3 });
  const w = new CapWriter();
  w.enumerate(1, 2, 0x046d, 0xc077);
  w.enumerate(1, 5, 0x373b, v2 ? 0x1123 : 0x105c);
  w.noise();
  w.intOut(1, 5, 0x02, stockToUpdaterPacket());
  const boot = v2 ? 0x210e : 0x2045;
  w.enumerate(1, 6, 0x373b, boot);
  const { setup, data } = flashPackets(image, { base, v2 });
  const reply = (p) => { const r = p.slice(); r[1] = p[1]; w.intIn(1, 6, 0x81, r); };
  for (const p of setup) { w.intOut(1, 6, 0x01, p); reply(p); }
  data.forEach((p, i) => { if (i !== drop) { w.intOut(1, 6, 0x01, p); reply(p); } if (i % 50 === 0) w.noise(1); });
  w.intOut(1, 6, 0x01, frame([0xaa, 0x96]));
  return { name: v2 ? "madlions-v2" : "madlions-v1", capture: w.bytes(), vid: 0x373b, pid: boot, protocol: "madlions", image, base };
}

export function rongyuan({ format = "pcapng", oldSetup = false, drop = -1 } = {}) {
  const image = makeImage(0x9c34, { reset: 0x08005200 + 0x1a1, seed: 4 });
  image.set(new TextEncoder().encode("AT32F405 8KMKB"), 0);
  put32(image, 0x200, 0x20008000); put32(image, 0x204, 0x080053a1);
  const w = new CapWriter({ format, oldSetup });
  w.enumerate(1, 7, 0x3151, 0x4011);
  w.setReport(1, 7, 3, 0, Uint8Array.from([0x7f, 0x55, 0xaa, 0x55, 0xaa, 0, 0, 0x5a, ...new Array(56).fill(0)]), 1);
  w.enumerate(1, 8, 0x3151, 0x502a);
  const chunks = ryChunks(image);
  w.setReport(1, 8, 3, 0, ryStart(chunks.length, image.length));
  chunks.forEach((c, i) => { if (i !== drop) w.setReport(1, 8, 3, 0, c); });
  w.setReport(1, 8, 3, 0, ryComplete(chunks.length, ryChecksum(image)));
  w.control(1, 8, [0xa1, 1, 0, 3, 0, 0, 64, 0], null, Uint8Array.from([0xab, 0, 0, 0, 0x55, ...new Array(59).fill(0)]));
  return { name: `rongyuan-${format}${oldSetup ? "-old" : ""}`, capture: w.bytes(), vid: 0x3151, pid: 0x502a, protocol: "rongyuan", image, base: 0x08005000 };
}

export function nuphy() {
  const id = NUPHY_MODELS[PID_AIR75HE].identity;
  const image = makeImage(0x1b840, { sp: 0x20004680, reset: 0x080052c9, seed: 5 });
  image.set(id, 0x1b000);
  image.fill(0xff, 0x1b008, 0x1b800);
  image[0x1b800] = 0x50; image.fill(0xff, 0x1b801);
  const w = new CapWriter();
  w.enumerate(1, 3, 0x19f5, 0x6120);
  w.intOut(1, 3, 0x03, Uint8Array.from([0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01]));
  w.enumerate(1, 4, 0x19f5, 0x6f10);
  for (const p of nuphyPlan(image, id)) { w.intOut(1, 4, 0x01, p); w.intIn(1, 4, 0x81, new Uint8Array(64)); }
  return { name: "nuphy", capture: w.bytes(), vid: 0x19f5, pid: 0x6f10, protocol: "nuphy", image, base: 0x08005000 };
}

export function wooting({ reportLen = 64, viaControl = false } = {}) {
  const raw = makeImage(0x7a10, { sp: 0x20020000, reset: 0x08008000 + 0x2c1, seed: 6 });
  const img = wootingCheck(raw, 0x140f);
  const w = new CapWriter();
  w.enumerate(1, 9, 0x31e3, 0x1400);
  w.setReport(1, 9, 3, 1, Uint8Array.from([0xd1, 0xda, 2, 0, 0, 0, 0]), 2);
  w.enumerate(1, 10, 0x31e3, 0x140f);
  const reply = (cmd, body = []) => {
    const r = new Uint8Array(256); r.set([0xdf, 0xdb, cmd, 0x88, body.length, ...body]);
    for (let o = 0; o < 256; o += reportLen) w.intIn(1, 10, 0x81, r.subarray(o, o + reportLen));
  };
  const cmd = (c, p = 0, body = []) => { w.setReport(1, 10, 3, 0, blRequest(c, p)); reply(c, body); };
  cmd(0); cmd(6, 0xffaaffbb); cmd(2, img.count);
  for (let i = 0; i < img.count; i++) {
    for (let o = 0; o < 256; o += reportLen) {
      const part = img.blocks[i].subarray(o, o + reportLen);
      if (viaControl) w.setReport(1, 10, 2, 0, part); else w.intOut(1, 10, 0x02, part);
    }
    cmd(3, i);
  }
  cmd(8, 0, [img.count - 1, 0, 0, 0]);
  const c = crc24(img.padded);
  cmd(4, 0, [c & 255, (c >> 8) & 255, c >> 16]);
  w.setReport(1, 10, 3, 0, blRequest(5, 1));
  return { name: `wooting-${reportLen}${viaControl ? "-ctrl" : ""}`, capture: w.bytes(), vid: 0x31e3, pid: 0x140f, protocol: "wooting", image: img.padded, base: 0x08008000 };
}

// ROM DFU: style "soul" = SET_ADDRESS before every block (app/dfu.mjs write),
// "dfu-util" = one SET_ADDRESS then blocks 2, 3, 4 ...
export function dfu({ vid = 0x2e3c, pid = 0xdf11, style = "soul", xfer = 2048, descriptor = true, optionBytes = false } = {}) {
  const image = makeImage(0x5000 + 0x3c0, { reset: 0x08000000 + 0x1d1, seed: 7 });
  const w = new CapWriter();
  const config = Uint8Array.from([9, 2, 27, 0, 1, 1, 0, 0x80, 50, 9, 4, 0, 0, 0, 0xfe, 1, 2, 4, 9, 0x21, 0x0b, 0xff, 0, xfer & 255, xfer >> 8, 0x1a, 1]);
  w.enumerate(1, 11, vid, pid, { config: descriptor ? config : null });
  const set = (a) => { w.dnload(1, 11, 0, [0x21, a & 255, (a >>> 8) & 255, (a >>> 16) & 255, a >>> 24]); w.getStatus(1, 11); };
  for (let a = 0x08000000; a < 0x08000000 + image.length; a += 0x800) { w.dnload(1, 11, 0, [0x41, a & 255, (a >>> 8) & 255, (a >>> 16) & 255, a >>> 24]); w.getStatus(1, 11); }
  if (style === "soul") {
    for (let off = 0; off < image.length; off += xfer) { set(0x08000000 + off); w.dnload(1, 11, 2, image.subarray(off, off + xfer)); w.getStatus(1, 11); }
  } else {
    set(0x08000000);
    for (let off = 0, blk = 2; off < image.length; off += xfer, blk++) { w.dnload(1, 11, blk, image.subarray(off, off + xfer)); w.getStatus(1, 11); }
  }
  if (optionBytes) { set(0x1fffc000); w.dnload(1, 11, 2, [0xaa, 0x55, 0xff, 0x00]); }
  set(0x08000000);
  w.dnload(1, 11, 0, []);
  return { name: `dfu-${hexId(vid, pid)}-${style}${descriptor ? "" : "-nodesc"}`, capture: w.bytes(), vid, pid, protocol: "dfu", image, base: 0x08000000 };
}
const hexId = (v, p) => `${v.toString(16).padStart(4, "0")}${p.toString(16).padStart(4, "0")}`;

// A made-up "unknown" protocol of the Bytech kind (its real one is not
// known): 5A 01 start, then 5A 02 <addr LE32> <len> <48 bytes>, then 5A 03
export function bytechLike({ encrypted = false } = {}) {
  const base = 0x08010000;
  const image = makeImage(48 * 300 + 20, { reset: base + 0x1c1, seed: 8, random: encrypted });
  const w = new CapWriter();
  w.enumerate(1, 12, 0x372e, 0x103e);
  w.enumerate(1, 13, 0x314b, 0x03ec);
  const pkt = (body) => { const p = new Uint8Array(64); p.set(body); return p; };
  w.intOut(1, 13, 0x02, pkt([0x5a, 0x01, image.length & 255, (image.length >> 8) & 255, (image.length >> 16) & 255]));
  w.intIn(1, 13, 0x81, pkt([0x5a, 0x01, 0x00]));
  for (let o = 0; o < image.length; o += 48) {
    const c = image.subarray(o, o + 48);
    const a = base + o;
    w.intOut(1, 13, 0x02, pkt([0x5a, 0x02, a & 255, (a >> 8) & 255, (a >> 16) & 255, a >>> 24, c.length, ...c]));
    w.intIn(1, 13, 0x81, pkt([0x5a, 0x02, 0x00]));
  }
  w.intOut(1, 13, 0x02, pkt([0x5a, 0x03]));
  return { name: `bytech-like${encrypted ? "-encrypted" : ""}`, capture: w.bytes(), vid: 0x314b, pid: 0x03ec, protocol: "guess", image, base };
}

export function all() {
  return [madlions({ v2: true }), madlions({ v2: false }), rongyuan(), rongyuan({ format: "pcap", oldSetup: true }), nuphy(),
    wooting({ reportLen: 64 }), wooting({ reportLen: 256, viaControl: true }),
    dfu(), dfu({ vid: 0x0483, pid: 0xdf11, style: "dfu-util", xfer: 1024, descriptor: false, optionBytes: true }),
    dfu({ vid: 0x28e9, pid: 0x0189 }), dfu({ vid: 0x314b, pid: 0x0106, style: "dfu-util" }), bytechLike()];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = process.argv[2] || ".";
  fs.mkdirSync(dir, { recursive: true });
  for (const s of all()) {
    const f = path.join(dir, `${s.name}.${s.name.includes("pcap-") || s.name.endsWith("pcap-old") ? "pcap" : "pcapng"}`);
    fs.writeFileSync(f, s.capture);
    fs.writeFileSync(path.join(dir, `${s.name}.bin`), s.image);
    console.log(f, s.capture.length);
  }
}
