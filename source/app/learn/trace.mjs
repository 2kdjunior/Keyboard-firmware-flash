// Recordings for app/learn: reads Soul HE's own trace JSON ("soulhe-trace")
// or a USBPcap .pcapng / .pcap (through app/usbcap.mjs), and turns one into
// sessions: what one device was sent and answered from when it appeared until
// it went away, as a list of steps.
//
// A step: { k, ch, key, b, a, t, ei }
//   k   "o" the PC sent something, "r" the PC asked for something (a feature
//       report, a control read), "i" the device sent something by itself
//   ch  the channel: { k: "out"|"fout"|"fin"|"in"|"ctlout"|"ctlin"|"bulkout"|"bulkin", r | bm, req | ep }
//   b   the bytes the PC sent. Control transfers get wValue and wIndex in
//       front (4 bytes, little-endian), reads also their length (2 bytes), so
//       a block number in wValue is learned like any other number.
//   a   the answer ("r", "i")
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
import { readCapture } from "../usbcap.mjs";

export class LearnError extends Error { constructor(m, code = "unknown", more = {}) { super(m); this.code = code; Object.assign(this, more); } }

export const hx = (b) => { let s = ""; for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16); return s; };
export const unhx = (s) => {
  const t = String(s || "").replace(/[\s:]/g, "");
  if (t.length % 2 || /[^0-9a-fA-F]/.test(t)) throw new LearnError("The recording has a damaged line in it.", "damaged");
  const b = new Uint8Array(t.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(t.substr(i * 2, 2), 16);
  return b;
};
export const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
export const id4 = (v) => (v >>> 0).toString(16).toUpperCase().padStart(4, "0");
export const idText = (d) => (d ? `${id4(d.vid)}:${id4(d.pid)}` : "?");

export const FORMAT = "soulhe-trace";

// Bytes of a .pcapng / .pcap / trace JSON, a JSON string, or a parsed trace
export function readTrace(x) {
  if (x && x.format === FORMAT) return check(x);
  if (typeof x === "string") return check(parse(x));
  const b = x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : null;
  if (!b) throw new LearnError("This is not a USB recording.", "damaged");
  const m = b.length >= 4 ? (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0 : 0;
  if ([0x0a0d0d0a, 0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(m)) {
    let cap;
    try { cap = readCapture(b); } catch (e) { throw new LearnError(e.message, "damaged"); }
    return traceFromCapture(cap);
  }
  return check(parse(new TextDecoder().decode(b)));
}
function parse(s) { try { return JSON.parse(s); } catch { throw new LearnError("This is not a USB recording Soul HE can read.", "damaged"); } }
function check(t) {
  if (!t || t.format !== FORMAT) throw new LearnError("This is not a USB recording Soul HE can read.", "damaged");
  if (t.v !== 1) throw new LearnError("This recording was made by a newer Soul HE.", "damaged");
  if (!Array.isArray(t.events) || !Array.isArray(t.devices)) throw new LearnError("The recording is damaged.", "damaged");
  return t;
}

//--------------------------------------------------------------------+
// USBPcap -> trace
//--------------------------------------------------------------------+

// Top-level collections and report IDs of a HID report descriptor
export function parseReportDescriptor(d) {
  const cols = [], ids = { in: new Set(), out: new Set(), feature: new Set() };
  let page = 0, usage = 0, rid = 0, depth = 0, bits = 0, count = 0, cur = null;
  for (let i = 0; i < d.length;) {
    const p = d[i];
    if (p === 0xfe) { i += 3 + d[i + 1]; continue; }
    const n = [0, 1, 2, 4][p & 3];
    let v = 0;
    for (let k = 0; k < n; k++) v += (d[i + 1 + k] || 0) * 2 ** (8 * k);
    i += 1 + n;
    const tag = p & 0xfc;
    if (tag === 0x04) page = v;
    else if (tag === 0x08) { if (!usage) usage = v; }
    else if (tag === 0x84) rid = v;
    else if (tag === 0x74) bits = v;
    else if (tag === 0x94) count = v;
    else if (tag === 0xa0) { if (depth++ === 0) { cur = { usagePage: n === 4 ? page : page, usage: usage & 0xffff, inputReports: [], outputReports: [], featureReports: [] }; cols.push(cur); } usage = 0; }
    else if (tag === 0xc0) { depth--; usage = 0; }
    else if (tag === 0x80 || tag === 0x90 || tag === 0xb0) {
      const [k, l] = tag === 0x80 ? ["in", "inputReports"] : tag === 0x90 ? ["out", "outputReports"] : ["feature", "featureReports"];
      ids[k].add(rid);
      if (cur) {
        let r = cur[l].find((x) => x.reportId === rid);
        if (!r) cur[l].push(r = { reportId: rid, bits: 0 });
        r.bits += bits * count;
      }
      usage = 0;
    }
  }
  return { cols, ids };
}

// Endpoint -> interface, from a configuration descriptor
function endpointMap(cfgs) {
  const m = new Map();
  for (const c of cfgs || []) for (let i = 0, itf = 0; i + 1 < c.length && c[i] > 0; i += c[i]) {
    if (c[i + 1] === 4) itf = c[i + 2];
    else if (c[i + 1] === 5) m.set(c[i + 2], itf);
  }
  return m;
}

export function traceFromCapture(cap) {
  const devices = new Map(), events = [], report = new Map(), eps = new Map();
  // the descriptors first: Windows may ask for them after the first transfers
  for (const t of cap.transfers) {
    const s = t.setup;
    if (t.type === "control" && t.dir === "in" && s && s.rt === 0x81 && s.req === 6 && s.value >> 8 === 0x22)
      report.set(`${t.vid}:${t.pid}:${s.index & 255}`, parseReportDescriptor(t.data));
  }
  const epOf = (t) => {
    const k = `${t.vid}:${t.pid}`;
    if (!eps.has(k)) eps.set(k, endpointMap(cap.configs?.get(`${id4(t.vid)}:${id4(t.pid)}`)));
    return eps.get(k).get(t.ep);
  };
  const dev = (t, itf) => {
    const rd = report.get(`${t.vid}:${t.pid}:${itf}`);
    const id = `${t.bus}:${t.dev}:${id4(t.vid)}${id4(t.pid)}${itf == null ? "" : `/${itf}`}`;
    if (!devices.has(id)) { devices.set(id, { id, vid: t.vid, pid: t.pid, name: "", collections: rd?.cols || [], iface: itf ?? 0, idsKnown: !!rd, first: t.t, last: t.t }); }
    const d = devices.get(id);
    d.last = t.t;
    return [d, rd];
  };
  const split = (d, data, ids, idsKnown) => {
    if (idsKnown && ids.size && !(ids.size === 1 && ids.has(0))) return ids.has(data[0]) ? [data[0], data.subarray(1)] : [0, data];
    return data.length === 65 && data[0] === 0 ? [0, data.subarray(1)] : [0, data];
  };
  for (const t of cap.transfers) {
    const at = Math.round(t.t * 1e6) / 1e3, s = t.setup;
    if (t.type === "control") {
      if ((s.rt & 0x60) === 0) {                                  // standard requests: only "choose this alternate setting" matters
        if (s.rt === 0x01 && s.req === 11) { const [d] = dev(t, s.index & 255); events.push({ t: at, d: d.id, k: "ctlout", bm: 1, req: 11, val: s.value, idx: s.index, h: "" }); }
        continue;
      }
      if (s.rt === 0x21 && (s.req === 0x0a || s.req === 0x0b)) continue;   // HID SET_IDLE / SET_PROTOCOL: the PC's own
      const [d] = dev(t, s.index & 255);
      const rid = s.value & 255, type = s.value >> 8;
      if (s.rt === 0x21 && s.req === 9 && (type === 2 || type === 3))
        events.push({ t: at, d: d.id, k: type === 3 ? "fout" : "out", r: rid, h: hx(rid && t.data[0] === rid ? t.data.subarray(1) : t.data) });
      else if (s.rt === 0xa1 && s.req === 1 && type === 3)
        events.push({ t: at, d: d.id, k: "fin", r: rid, h: hx(rid && t.data[0] === rid ? t.data.subarray(1) : t.data) });
      else events.push({ t: at, d: d.id, k: t.dir === "out" ? "ctlout" : "ctlin", bm: s.rt, req: s.req, val: s.value, idx: s.index, len: s.length, h: hx(t.data) });
    } else {
      const [d, rd] = dev(t, epOf(t) ?? null);
      if (t.type === "bulk") { events.push({ t: at, d: d.id, k: t.dir === "out" ? "bulkout" : "bulkin", ep: t.ep & 15, h: hx(t.data) }); continue; }
      const [r, body] = split(d, t.data, rd?.ids[t.dir] || new Set(), !!rd);
      events.push({ t: at, d: d.id, k: t.dir, r, h: hx(body) });
    }
  }
  // endpoints whose interface is not known: join them to the same address's only interface
  for (const d of [...devices.values()]) if (!d.id.includes("/")) {
    const mates = [...devices.values()].filter((x) => x.id.startsWith(d.id + "/"));
    if (mates.length !== 1) continue;
    for (const e of events) if (e.d === d.id) e.d = mates[0].id;
    mates[0].first = Math.min(mates[0].first, d.first); mates[0].last = Math.max(mates[0].last, d.last);
    devices.delete(d.id);
  }
  // A recording says when a device showed up (Windows asks who it is), but not
  // when it left: it did when nothing more comes from it and another one shows up
  const last = new Map(), first = new Map(), addr = (t) => `${t.bus}:${t.dev}:${id4(t.vid)}${id4(t.pid)}`, ms = (t) => Math.round(t * 1e6) / 1e3;
  for (const t of cap.transfers) { const k = addr(t); last.set(k, t.t); if (!first.has(k) && (t.type !== "control" || t.setup.rt & 0x60)) first.set(k, t.t); }
  for (const d of devices.values()) {
    const k = d.id.split("/")[0], c = cap.came.find((x) => addr(x) === k), next = cap.came.find((x) => x.live && x.t > last.get(k));
    if (c && (c.live || first.get(k) - c.t > 0.3)) events.unshift({ t: ms(c.t), d: d.id, k: "back" });
    if (next) events.push({ t: ms(next.t), d: d.id, k: "gone" });
  }
  return {
    format: FORMAT, v: 1, source: "usbpcap", site: "", when: "",
    devices: [...devices.values()].map(({ first, last, ...d }) => ({ ...d, seen: [Math.round(first * 1e3), Math.round(last * 1e3)] })),
    events, files: [],
  };
}

//--------------------------------------------------------------------+
// Trace -> sessions
//--------------------------------------------------------------------+
const le2 = (v) => [v & 255, (v >> 8) & 255];
function step(e, ei) {
  const h = unhx(e.h || "");
  const base = { t: +e.t || 0, ei, fail: !!e.status && e.status !== "ok" };
  switch (e.k) {
    case "out": case "fout": return { ...base, k: "o", ch: { k: e.k, r: e.r || 0 }, b: h, hdr: 0 };
    case "bulkout": return { ...base, k: "o", ch: { k: e.k, ep: e.ep }, b: h, hdr: 0 };
    case "ctlout": return { ...base, k: "o", ch: { k: e.k, bm: e.bm, req: e.req }, b: Uint8Array.from([...le2(e.val || 0), ...le2(e.idx || 0), ...h]), hdr: 4 };
    case "fin": return { ...base, k: "r", ch: { k: e.k, r: e.r || 0 }, b: new Uint8Array(0), hdr: 0, a: base.fail ? null : h };
    case "ctlin": return { ...base, k: "r", ch: { k: e.k, bm: e.bm, req: e.req }, b: Uint8Array.from([...le2(e.val || 0), ...le2(e.idx || 0), ...le2(e.len ?? h.length)]), hdr: 6, a: base.fail ? null : h };
    case "in": return { ...base, k: "i", ch: { k: e.k, r: e.r || 0 }, b: new Uint8Array(0), a: h };
    case "bulkin": return base.fail || !h.length ? null : { ...base, k: "i", ch: { k: e.k, ep: e.ep }, b: new Uint8Array(0), a: h };
    default: return null;
  }
}
export const chKey = (c) => `${c.k}:${c.r ?? c.ep ?? `${c.bm}.${c.req}`}`;

// [{ d, dev, from, to, start, end, ended, seen, steps, outBytes }] in order of time
// seen: the recording was running when it was plugged in ("back") or opened ("open"), so nothing before it is missing
export function sessions(trace) {
  const devs = new Map(trace.devices.map((d) => [d.id, d]));
  const open = new Map(), all = [];
  const get = (d, t) => {
    let s = open.get(d);
    if (!s) { s = { d, dev: devs.get(d) || { id: d, vid: 0, pid: 0, collections: [] }, start: t, end: t, ended: null, seen: false, steps: [], outBytes: 0 }; open.set(d, s); all.push(s); }
    return s;
  };
  const ev = trace.events.map((e, i) => [e, i]).sort((a, b) => (a[0].t - b[0].t) || (a[1] - b[1]));
  for (const [e, i] of ev) {
    if (e.k === "busreset" || e.k === "close") continue;
    if (e.k === "gone") { const s = open.get(e.d); if (s) { s.ended = +e.t; open.delete(e.d); } else for (const x of all) if (x.d === e.d && x.ended == null) x.ended = +e.t; continue; }
    if (e.k === "back" || e.k === "open") { const s = open.get(e.d); if (e.k === "back" && s && s.steps.length) open.delete(e.d); const n = get(e.d, +e.t); if (!n.steps.length) n.seen = n.seen === "back" ? "back" : e.k; continue; }
    if ((e.k === "ctlin" || e.k === "ctlout") && (e.bm & 0x60) === 0 && !(e.bm === 1 && e.req === 11)) continue;   // descriptors and the like
    const st = step(e, i);
    if (!st) continue;
    st.key = chKey(st.ch);
    const s = get(e.d, st.t);
    s.steps.push(st); s.end = st.t;
    if (st.k === "o") s.outBytes += st.b.length;
  }
  // a USBPcap file has no "gone" event: a device whose traffic stops for good while others go on
  return all.sort((a, b) => a.start - b.start);
}
