// Cleans a USBPcap recording before it is saved: a USBPcap capture has
// everything on a USB port hub (the mouse, a USB stick, what is typed). Kept:
//  - the keyboard being recorded, and any small device that showed up while
//    recording (its update mode is another USB device),
//  - of those, not the reports of their keyboard, mouse and media-key parts.
// Everything else is left out, so it never reaches the disk or the page.
//
// Reads classic .pcap files with USBPcap packets (what USBPcapCMD writes) and
// gives one .pcap with the packets of all of them in time order.
// Packet layout: USBPcap's USBPCAP_BUFFER_PACKET_HEADER (27 bytes, 28 for control).
const LINK = 249;
const INTERRUPT = 1, CONTROL = 2, BULK = 3;
const HID = 3;
// Interface classes an updater can live on: HID, serial (CDC), DFU, vendor
const TALK = new Set([0x02, 0x03, 0x0a, 0xfe, 0xff]);
// Devices that are never a keyboard: sound, printer, storage, hub, camera, radio...
const NEVER = new Set([0x01, 0x06, 0x07, 0x08, 0x09, 0x0b, 0x0d, 0x0e, 0x10, 0xe0]);

function* records(buf) {
  if (buf.length < 24) return;
  const m = buf.readUInt32LE(0);
  if (m !== 0xa1b2c3d4 && m !== 0xa1b23c4d) return;
  if ((buf.readUInt32LE(20) & 0xffff) !== LINK) return;
  const unit = m === 0xa1b23c4d ? 1e-9 : 1e-6;
  for (let o = 24; o + 16 <= buf.length;) {
    const n = buf.readUInt32LE(o + 8);
    if (o + 16 + n > buf.length) return;           // cut off while writing: the rest is not there
    yield { t: buf.readUInt32LE(o) + buf.readUInt32LE(o + 4) * unit, data: buf.subarray(o + 16, o + 16 + n) };
    o += 16 + n;
  }
}

function parse(p) {
  if (p.length < 27) return null;
  const hlen = p.readUInt16LE(0);
  if (hlen < 27 || hlen > p.length) return null;
  const xfer = p[22];
  return { irp: p.readBigUInt64LE(2), up: !!(p[16] & 1), bus: p.readUInt16LE(17), dev: p.readUInt16LE(19), ep: p[21], xfer, stage: xfer === CONTROL && hlen > 27 ? p[27] : 0, data: p.subarray(hlen) };
}

// Interfaces of a configuration descriptor: [{ n, cls, sub, proto, eps }]
function interfaces(cfg) {
  const out = [];
  for (let o = 0; o + 2 <= cfg.length && cfg[o] >= 2; o += cfg[o]) {
    if (cfg[o + 1] === 4 && o + 9 <= cfg.length) out.push({ n: cfg[o + 2], cls: cfg[o + 5], sub: cfg[o + 6], proto: cfg[o + 7], eps: [] });
    else if (cfg[o + 1] === 5 && out.length && o + 3 <= cfg.length) out[out.length - 1].eps.push(cfg[o + 2]);
  }
  return out;
}

// A HID report descriptor's top-level parts, with the input report IDs of each
function hidParts(d) {
  const out = [];
  let page = 0, usage = 0, id = 0, depth = 0, cur = null;
  for (let o = 0; o < d.length;) {
    const b = d[o];
    if (b === 0xfe) { o += 3 + (d[o + 1] || 0); continue; }
    const n = [0, 1, 2, 4][b & 3], tag = b & 0xfc;
    let v = 0;
    for (let i = 0; i < n; i++) v += (d[o + 1 + i] || 0) * 2 ** (8 * i);
    if (tag === 0x04) page = v;
    else if (tag === 0x08) { usage = n === 4 ? v & 0xffff : v; if (n === 4) page = v >>> 16; }
    else if (tag === 0x84) id = v;
    else if (tag === 0xa0) { if (!depth++) { cur = { page, usage, ids: new Set() }; out.push(cur); } }
    else if (tag === 0xc0) depth--;
    else if (tag === 0x80 && cur) cur.ids.add(id);
    o += 1 + n;
  }
  return out;
}
const typing = (c) => c.page === 0x07 || c.page === 0x0c || (c.page === 0x01 && [1, 2, 6, 7, 0x80].includes(c.usage));

// files: the captures (Buffers); want: { vid, pid }. Gives { pcap, devices:
// [{ vid, pid, sent, late }], kept, left }
function filterCapture(files, want = {}) {
  const sessions = [], all = [];
  files.forEach((buf, f) => {
    const at = new Map();          // bus:dev -> the device there now
    const loose = new Map();       // bus:dev -> packets before its first descriptor
    const setups = new Map();      // bus:dev:irp -> setup
    let first = null;
    for (const r of records(buf)) {
      const u = parse(r.data);
      if (!u) continue;
      first ??= r.t;
      const key = `${u.bus}:${u.dev}`, pk = { t: r.t, i: all.length, data: r.data, u };
      let setup = null;
      if (u.xfer === CONTROL) {
        const k = `${key}:${u.irp}`;
        if (u.stage === 0 && !u.up && u.data.length >= 8) setups.set(k, setup = u.data.subarray(0, 8));
        else setup = setups.get(k) || null;
      }
      pk.setup = setup;
      const d = u.data;
      if (u.xfer === CONTROL && u.up && d.length >= 18 && d[0] === 18 && d[1] === 1 && (!setup || setup[3] === 1)) {
        const vid = d.readUInt16LE(8), pid = d.readUInt16LE(10), old = at.get(key);
        if (!old || old.vid !== vid || old.pid !== pid || loose.has(key)) {
          const s = { vid, pid, cls: d[4], file: f, late: r.t - first > 1.5, ifs: [], parts: new Map(), sent: 0, sentTo: new Set(), packets: loose.get(key) || [] };
          loose.delete(key);
          at.set(key, s); sessions.push(s);
        }
      }
      const s = at.get(key);
      if (!s) {
        if (u.xfer === CONTROL) { const l = loose.get(key) || []; if (l.length < 64) l.push(pk); loose.set(key, l); all.push(pk); }
        continue;
      }
      s.packets.push(pk); all.push(pk);
      if (u.xfer === CONTROL && setup) {
        if (u.up && setup[1] === 6 && setup[3] === 2 && d.length >= 9 && d[1] === 2 && d.length >= d.readUInt16LE(2)) s.ifs = interfaces(d);
        if (u.up && setup[0] === 0x81 && setup[1] === 6 && setup[3] === 0x22 && d.length) s.parts.set(setup[4], hidParts(d));
        const out = u.up ? 0 : (u.stage === 0 ? d.length - 8 : d.length);
        if (!(setup[0] & 0x80) && (setup[0] & 0x60) && out > 0) { s.sent += out; if (out >= 8) s.sentTo.add(setup[4]); }
      } else if (!u.up && !(u.ep & 0x80) && (u.xfer === INTERRUPT || u.xfer === BULK) && d.length) {
        s.sent += d.length;
        const i = s.ifs.find((x) => x.eps.includes(u.ep));
        if (i && d.length >= 8) s.sentTo.add(i.n);
      }
    }
  });
  const hubs = new Set(sessions.filter((s) => want.vid && s.vid === want.vid).map((s) => s.file));
  const keepDevice = (s) => {
    if (want.vid && s.vid === want.vid) return true;
    if (hubs.size && !hubs.has(s.file)) return false;      // plugged in somewhere else
    if (NEVER.has(s.cls) || s.ifs.some((i) => NEVER.has(i.cls))) return false;
    const small = !s.ifs.length || s.ifs.some((i) => TALK.has(i.cls));
    return small && (s.late || !want.vid) && s.sent >= (s.late ? 1 : 4096);
  };
  // the reports of the keyboard, mouse and media-key parts
  const isTyping = (s, pk) => {
    const { u, setup } = pk;
    if (!u.up || !u.data.length) return false;
    let n = null;
    if (u.xfer === CONTROL) { if (setup && setup[0] === 0xa1 && setup[1] === 1 && setup[3] === 1) n = setup[4]; else return false; }
    else if (u.xfer === INTERRUPT) n = s.ifs.find((i) => i.eps.includes(u.ep))?.n ?? null;
    else return false;
    const i = s.ifs.find((x) => x.n === n);
    if (!i) return !s.late && !s.sentTo.size;
    if (i.cls !== HID) return false;
    const parts = s.parts.get(n);
    if (parts && parts.length) {
      const mine = parts.filter((c) => c.ids.has(0) || c.ids.has(u.data[0]));
      return mine.length ? mine.some(typing) : parts.every(typing);
    }
    if (i.proto) return true;                 // the plain keyboard or mouse part
    return !s.sentTo.has(n);                  // a part the updater never spoke to
  };
  const keep = [], devices = [];
  for (const s of sessions) {
    if (!keepDevice(s)) continue;
    devices.push({ vid: s.vid, pid: s.pid, sent: s.sent, late: s.late });
    const gone = new Set(s.packets.filter((pk) => isTyping(s, pk)).map((pk) => pk.i));
    keep.push(...s.packets.filter((pk) => !gone.has(pk.i)));
  }
  keep.sort((a, b) => a.t - b.t || a.i - b.i);
  const head = Buffer.alloc(24);
  head.writeUInt32LE(0xa1b2c3d4, 0); head.writeUInt16LE(2, 4); head.writeUInt16LE(4, 6); head.writeUInt32LE(65535, 16); head.writeUInt32LE(LINK, 20);
  const out = [head];
  for (const pk of keep) {
    const h = Buffer.alloc(16), us = Math.round(pk.t * 1e6);
    h.writeUInt32LE(Math.floor(us / 1e6), 0); h.writeUInt32LE(us % 1e6, 4); h.writeUInt32LE(pk.data.length, 8); h.writeUInt32LE(pk.data.length, 12);
    out.push(h, pk.data);
  }
  return { pcap: Buffer.concat(out), devices, kept: keep.length, left: all.length - keep.length };
}

module.exports = { filterCapture, interfaces, hidParts, records, parse };
