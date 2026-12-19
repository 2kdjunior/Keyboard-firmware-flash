// Bytech "BY" update mode (Geehy 314B:03EC "APM32 HID", protocol name
// GEEHY_USB_V2 in the maker's config.json): learning how the maker's updater
// talks to it from ONE recording of the maker's own updater, then writing a
// file the same way. RESEARCH ONLY: nothing in the app's screens calls this.
//
// Why "learned": the wire protocol is not public (docs/BYTECH.md,
// research any-keyboard-r3/bytech.md). What is public: the bootloader is
// built on Geehy's USB device library (VID 0x314B = 12619 is Geehy's, and
// "Geehy" / "APM32 HID" are the library's own example strings), the updater
// sends the 12-digit UUID first ("upgrade_send_verify_password") and the
// bootloader answers 22 01 'K' 'B' <UUID> when it does not match. Nothing
// else. So instead of guessing frames, this file takes a USBPcap recording
// of BY_UpgradeTool writing the owner's own stock firmware.bin, finds where
// the file's bytes sit in the frames, works out every other byte (address,
// length, checksum, UUID, size), and keeps only a description ("template")
// that rebuilds EVERY frame of the recording byte for byte from the stock
// file. If any byte can't be explained, there is no template.
//
// Writing then sends exactly the frames the maker's updater sent, with the
// new file's bytes in the data frames, and checks each answer against what
// the bootloader answered in the recording. A different answer stops at
// once: the BY bootloader stays in update mode until a good file is on, so
// the stock file can always go back with the maker's tool (or with this file
// and the same template).
//
// Never: a frame that isn't in the template, a frame whose bytes can't be
// rebuilt, a file that doesn't pass app/bytech.mjs parseStock (stock files
// and wrapped Soul files both do), or any write without { research: true }.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.

import { parseStock, BY_BOOTLOADER } from "./bytech.mjs";

// Which files a template takes. "bytech": a BY update file (parseStock: the
// "KB" + UUID tags, trailer); its UUID is put into the frames for each board.
// "raw": any other maker's plain image (e.g. a W669 / Witmod updater's 256 KiB
// file), no UUID; only a file of the recorded length.
export function fileInfo(kind, b) {
  if (kind === "bytech") return parseStock(b);
  if (kind === "raw") {
    if (b.length < 0x1000 || b.length > 0x100000) throw new LearnError(`a ${b.length}-byte file is not a firmware image`);
    return { uuid: null, tag: null };
  }
  throw new LearnError(`unknown kind of file "${kind}"`);
}

export const TEMPLATE_VERSION = 1;
export class LearnError extends Error {}

const hx = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhx = (s) => Uint8Array.from((s || "").match(/../g) || [], (h) => parseInt(h, 16));
const h8 = (v) => "0x" + (v >>> 0).toString(16).padStart(8, "0");
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const mode = (arr) => {
  const m = new Map();
  for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0] || [undefined, 0];
};

//--------------------------------------------------------------------+
// Checksums and numbers
//--------------------------------------------------------------------+
function crc16(b, poly, init) {
  let c = init;
  for (const x of b) { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ poly) & 0xffff : (c << 1) & 0xffff; }
  return c;
}
function crc16r(b, poly, init) {
  let c = init;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ poly : c >>> 1; }
  return c & 0xffff;
}
const CRC32T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b) { let c = 0xffffffff; for (const x of b) c = CRC32T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const sum = (b) => { let s = 0; for (const x of b) s += x; return s; };

// width in bytes, and the function over the covered bytes
export const SUMS = {
  sum8: { w: 1, f: (b) => sum(b) & 0xff },
  sum8to255: { w: 1, f: (b) => (0xff - sum(b)) & 0xff },   // the BY app's framing: all bytes add up to 0xFF
  neg8: { w: 1, f: (b) => -sum(b) & 0xff },
  xor8: { w: 1, f: (b) => b.reduce((a, x) => a ^ x, 0) },
  sum16: { w: 2, f: (b) => sum(b) & 0xffff },
  crc16ccitt: { w: 2, f: (b) => crc16(b, 0x1021, 0xffff) },
  crc16xmodem: { w: 2, f: (b) => crc16(b, 0x1021, 0) },
  crc16modbus: { w: 2, f: (b) => crc16r(b, 0xa001, 0xffff) },
  crc32: { w: 4, f: crc32 },
  sum32: { w: 4, f: (b) => sum(b) >>> 0 },
};

function getN(b, o, w, be) { let v = 0; for (let i = 0; i < w; i++) v = v * 256 + b[o + (be ? i : w - 1 - i)]; return v; }
function putN(b, o, w, be, v) {
  for (let i = 0; i < w; i++) { b[o + (be ? w - 1 - i : i)] = v % 256; v = Math.floor(v / 256); }
}
const modw = (v, w) => ((v % 2 ** (8 * w)) + 2 ** (8 * w)) % 2 ** (8 * w);

// A checksum spec over a frame: bytes [from, to) with the checksum's own
// bytes counted as 0; `to` is a number, or "end" (the frame's length)
function sumOf(frame, s) {
  const to = s.to === "end" ? frame.length : s.to;
  const c = frame.slice(s.from, to);
  for (let i = 0; i < SUMS[s.fn].w; i++) { const j = s.at + i - s.from; if (j >= 0 && j < c.length) c[j] = 0; }
  return SUMS[s.fn].f(c);
}
function applySums(frame, sums) { for (const s of sums || []) putN(frame, s.at, SUMS[s.fn].w, s.be, sumOf(frame, s)); return frame; }
const sumOk = (frame, s) => s.at + SUMS[s.fn].w <= frame.length && (s.to === "end" || s.to <= frame.length) && getN(frame, s.at, SUMS[s.fn].w, s.be) === sumOf(frame, s);

//--------------------------------------------------------------------+
// A recording -> the events of one device
//--------------------------------------------------------------------+
// { dir: "out"|"in", via: "output"|"feature"|"input", get, data, t } in order.
// `data` is what was on the wire (with the report ID byte in front when the
// device uses report IDs), cap from app/usbcap.mjs readCapture.
export function eventsFromCapture(cap, { vid = BY_BOOTLOADER.vendorId, pid = BY_BOOTLOADER.productId } = {}) {
  const ev = [];
  for (const t of cap.transfers) {
    if (t.vid !== vid || t.pid !== pid) continue;
    if (t.type === "control") {
      const s = t.setup;
      if (s.rt === 0x21 && s.req === 0x09) ev.push({ dir: "out", via: s.value >> 8 === 3 ? "feature" : "output", data: t.data.slice(), t: t.t });
      else if (s.rt === 0xa1 && s.req === 0x01) ev.push({ dir: "in", via: s.value >> 8 === 3 ? "feature" : "input", get: true, data: t.data.slice(), t: t.t });
    } else if (t.type === "interrupt") ev.push({ dir: t.dir, via: t.dir === "out" ? "output" : "input", data: t.data.slice(), t: t.t });
  }
  return ev;
}

// OUT frames each with the answers that came before the next OUT
function pairUp(events) {
  const outs = [];
  for (const e of events) {
    if (e.dir === "out") outs.push({ d: e.data, via: e.via, t: e.t, replies: [] });
    else if (outs.length) outs[outs.length - 1].replies.push(e);
  }
  return outs;
}

//--------------------------------------------------------------------+
// Learning
//--------------------------------------------------------------------+
const GRAM = 8;
function gramIndex(file) {
  const idx = new Map();
  for (let f = 0; f + GRAM <= file.length; f++) {
    const k = String.fromCharCode(...file.subarray(f, f + GRAM));
    const a = idx.get(k);
    if (!a) idx.set(k, [f]); else if (a.length < 6) a.push(f);
  }
  return idx;
}
// longest run of the file inside a frame, from a gram found at most 4 times
function bestRun(d, file, idx) {
  let best = null;
  for (let p = 0; p + GRAM <= d.length; p++) {
    const a = idx.get(String.fromCharCode(...d.subarray(p, p + GRAM)));
    if (!a || a.length > 4) continue;
    for (const f of a) {
      let L = 0;
      while (p + L < d.length && f + L < file.length && d[p + L] === file[f + L]) L++;
      if (!best || L > best.L) best = { p, f, L };
    }
  }
  return best;
}

const SRC = ["f", "blk", "n", "seq"];
const srcVal = (g, src, step) => (src === "blk" ? g.f / step : g[src]);

// Varying bytes (not payload) explained as numbers: (source + add) mod 2^8w.
// frames: [{ d, g }]. Returns { fields, left }
function findFields(frames, V, forbid, srcs, step) {
  const fields = [];
  let left = [...V].sort((a, b) => a - b);
  const L = frames[0].d.length;
  let s;
  while (left.length && (s = left.find((v) => !fields.some((f) => v >= f.at && v < f.at + f.w))) != null) {
    const tries = [];
    for (const w of [1, 2, 3, 4]) for (let at = s - w + 1; at <= s; at++) for (const be of w === 1 ? [false] : [false, true]) {
      if (at < 0 || at + w > L) continue;
      let bad = false;
      for (let i = at; i < at + w; i++) if (forbid(i)) bad = true;
      if (!bad) tries.push({ at, w, be, cover: left.filter((v) => v >= at && v < at + w).length });
    }
    tries.sort((a, b) => b.cover - a.cover || a.w - b.w);
    let hit = null;
    for (const c of tries) {
      for (const src of srcs) {
        if (src === "blk" && frames.some((x) => x.g.f % step)) continue;
        if (frames.some((x) => srcVal(x.g, src, step) == null)) continue;
        const v0 = frames.map((x) => getN(x.d, c.at, c.w, c.be));
        const add = modw(v0[0] - srcVal(frames[0].g, src, step), c.w);
        if (frames.every((x, i) => v0[i] === modw(srcVal(x.g, src, step) + add, c.w))) { hit = { at: c.at, w: c.w, be: c.be, src, add }; break; }
      }
      if (hit) break;
    }
    if (!hit) break;
    fields.push(hit);
    left = left.filter((v) => v < hit.at || v >= hit.at + hit.w);
  }
  return { fields, left };
}

// Remaining varying bytes as checksums of the frame
function findSums(frames, left, p, step) {
  const sums = [];
  const L = frames[0].d.length;
  let rest = [...left];
  while (rest.length) {
    const s0 = Math.min(...rest);
    let hit = null;
    for (const [fn, spec] of Object.entries(SUMS)) {
      for (const be of spec.w === 1 ? [false] : [false, true]) {
        for (const at of [s0, s0 - spec.w + 1]) {
          if (at < 0 || at + spec.w > L) continue;
          if (!rest.includes(s0)) continue;
          const froms = [0, 1, 2, 3, 4, p].filter((v, i, a) => a.indexOf(v) === i && v < at + spec.w);
          const tos = [at, "end", p + step].filter((v, i, a) => a.indexOf(v) === i);
          for (const from of froms) for (const to of tos) {
            const s = { at, fn, be, from, to };
            if (to !== "end" && to <= from) continue;
            if (frames.every((x) => sumOk(x.d, s))) { hit = s; break; }
          }
          if (hit) break;
        }
        if (hit) break;
      }
      if (hit) break;
    }
    if (!hit) return null;
    sums.push(hit);
    rest = rest.filter((v) => v < hit.at || v >= hit.at + SUMS[hit.fn].w);
  }
  return sums;
}

// What an answer must look like: bytes equal in every sample, or equal to
// the same byte of the frame that was sent ("echo"); anything else is free
function replyRule(samples, outs) {
  if (!samples.length) return null;
  const len = mode(samples.map((r) => r.length))[0];
  const ok = samples.filter((r) => r.length === len);
  const must = [], echo = [];
  for (let i = 0; i < len; i++) {
    if (ok.every((r) => r[i] === ok[0][i])) must.push([i, ok[0][i]]);
    else if (outs && ok.every((r, k) => outs[k] && r[i] === outs[k][i])) echo.push(i);
  }
  return { len, via: samples.via, must, echo };
}
function replyMatches(rule, r, sent) {
  if (!rule) return true;
  if (r.length !== rule.len) return false;
  for (const [i, v] of rule.must) if (r[i] !== v) return false;
  for (const i of rule.echo) if (r[i] !== sent[i]) return false;
  return true;
}

// Places in a frame where something about the file or board sits
function paramsFor(stock, st, dataCount) {
  const asc = (s) => [...s].map((c) => c.charCodeAt(0));
  const out = st.tag ? [{ kind: "uuid", bytes: st.tag.slice(2) }, { kind: "uuidHex", bytes: asc(st.uuid.toUpperCase()) }, { kind: "uuidhex", bytes: asc(st.uuid) }] : [];
  const num = (kind, v, ws) => {
    for (const w of ws) for (const be of [false, true]) {
      const b = new Uint8Array(w);
      if (v >= 2 ** (8 * w)) continue;
      putN(b, 0, w, be, v);
      out.push({ kind, w, be, bytes: [...b] });
    }
  };
  num("size", stock.length, [4, 3]);
  num("crc32", crc32(stock), [4]);
  num("sum32", sum(stock) >>> 0, [4]);
  num("crc16", crc16(stock, 0x1021, 0xffff), [2]);
  num("sum16", sum(stock) & 0xffff, [2]);
  if (dataCount >= 256) num("frames", dataCount, [4, 2]);
  return out;
}
function paramValue(kind, w, be, image, st, dataCount) {
  switch (kind) {
    case "uuid": return st.tag.slice(2);
    case "uuidHex": return [...st.uuid.toUpperCase()].map((c) => c.charCodeAt(0));
    case "uuidhex": return [...st.uuid].map((c) => c.charCodeAt(0));
  }
  const v = { size: image.length, crc32: crc32(image), sum32: sum(image) >>> 0, crc16: crc16(image, 0x1021, 0xffff), sum16: sum(image) & 0xffff, frames: dataCount }[kind];
  const b = new Uint8Array(w);
  putN(b, 0, w, be, v);
  return [...b];
}
function findParams(d, cands, skip) {
  const hits = [];
  const used = new Set(skip);
  for (const c of cands) {
    for (let o = 0; o + c.bytes.length <= d.length; o++) {
      let okk = true;
      for (let i = 0; i < c.bytes.length && okk; i++) if (d[o + i] !== c.bytes[i] || used.has(o + i)) okk = false;
      if (!okk) continue;
      hits.push({ kind: c.kind, at: o, w: c.w ?? c.bytes.length, be: c.be ?? false });
      for (let i = 0; i < c.bytes.length; i++) used.add(o + i);
    }
  }
  return hits;
}

// A frame sent as recorded, with params put back in and its checksum (the
// data frames' kind, if it fits this frame too) rebuilt
function literal(o, cands, dataSums) {
  const d = o.d;
  let sums = [];
  if (dataSums?.length) {
    const fit = dataSums.map((s) => ({ ...s, at: s.atEnd != null ? d.length - s.atEnd : s.at, to: s.to === "end" ? "end" : s.toEnd != null ? d.length - s.toEnd : s.to }));
    if (fit.every((s) => s.at >= 0 && sumOk(d, s))) sums = fit;
  }
  const skip = [];
  for (const s of sums) for (let i = 0; i < SUMS[s.fn].w; i++) skip.push(s.at + i);
  const params = findParams(d, cands, skip);
  // its checksum is known: the data frames' fits it, or the data frames have none
  return { bytes: hx(d), via: o.via, params, sums, sumsKnown: sums.length > 0 || !dataSums?.length };
}

function literalReply(o, cands, dataSums) {
  if (!o.replies.length) return { count: 0 };
  const r = o.replies[0].data;
  // the whole answer must come back the same, except where it holds the
  // UUID, size or checksum of the file (put in for each file), with the
  // answer's own checksum worked out again when it has one we know
  let sums = [];
  // only the kind the data frames use: one answer is too little to tell a
  // checksum from a chance match
  const tryS = (dataSums || []).map((x) => ({ ...x, at: x.atEnd != null ? r.length - x.atEnd : x.at, to: x.to === "end" ? "end" : x.toEnd != null ? r.length - x.toEnd : x.to }));
  const fit = tryS.find((x) => x.at >= 0 && sumOk(r, x) && r.subarray(0, x.at).some((v) => v));
  if (fit) sums = [fit];
  const skip = sums.flatMap((x) => [...Array(SUMS[x.fn].w).keys()].map((i) => x.at + i));
  const params = findParams(r, cands, skip);
  return { count: o.replies.length, len: r.length, via: o.replies[0].via, get: !!o.replies[0].get, sample: hx(r), params, sums, echo: [] };
}
const waitFor = (o, next) => {
  const r = o.replies.length ? o.replies[o.replies.length - 1].t - o.t : next ? next.t - o.t : 0;
  return Math.round(Math.min(30000, Math.max(1000, r * 1000 * 5)));
};

// Learn a template from the events of the BY bootloader in one recording and
// the stock file that recording wrote. `normal`: events of the board in normal
// mode from the same recording (optional), for how the updater got it into
// update mode. Throws LearnError with a plain reason.
export function learn(events, stock, opts = {}) {
  opts = { kind: "bytech", device: { vid: BY_BOOTLOADER.vendorId, pid: BY_BOOTLOADER.productId }, ...opts };
  const raw = pairUp(events), once = collapse(raw);
  try {
    return learnOuts(once, events, Uint8Array.from(stock), { ...opts, dedup: true, retries: raw.length - once.length });
  } catch (e) {
    // frames with no address: two equal chunks in a row are not a resend
    if (e.retryRaw) return learnOuts(raw, events, Uint8Array.from(stock), { ...opts, dedup: false, retries: 0 });
    throw e;
  }
}
// a frame sent again right after itself (a resend) counts once, with the
// answers of the last send
function collapse(outs) {
  const r = [];
  for (const o of outs) { if (r.length && same(r[r.length - 1].d, o.d)) r[r.length - 1] = o; else r.push(o); }
  return r;
}

function learnOuts(outs, events, stock, { normal = null, normalId = null, dedup, retries, kind, device }) {
  const st = fileInfo(kind, stock);
  if (outs.length < 8) throw new LearnError(`only ${outs.length} frame(s) were sent to the update mode: this is not a recording of a whole update`);
  const idx = gramIndex(stock);
  for (const o of outs) o.run = o.d.length >= 24 ? bestRun(o.d, stock, idx) : null;
  const C0 = outs.filter((o) => o.run && o.run.L >= 16);
  if (C0.length < 8) throw new LearnError("the stock file's bytes are not in the frames sent to the update mode: the recording is of another file, or the data is packed or encrypted");
  const p = mode(C0.map((o) => o.run.p))[0], L = mode(C0.map((o) => o.d.length))[0];
  const C = C0.filter((o) => o.run.p === p && o.d.length === L);
  const steps = [];
  for (let i = 1; i < C.length; i++) if (C[i].run.f > C[i - 1].run.f) steps.push(C[i].run.f - C[i - 1].run.f);
  const step = Math.min(...[mode(steps)[0]].filter(Boolean), L - p);
  if (!(step >= 8) || C.length < 0.5 * C0.length) throw new LearnError("the stock file's bytes do not sit in the same place in every frame");
  const inPay = (i) => i >= p && i < p + step;
  // the bytes every data frame shares
  const K = [];
  for (let i = 0; i < L; i++) if (!inPay(i) && C.every((o) => o.d[i] === C[0].d[i])) K.push(i);
  const Kset = new Set(K);
  const isData = (o) => o.d.length === L && K.every((i) => o.d[i] === C[0].d[i]);
  const first = outs.findIndex(isData);
  let lastI = outs.length - 1;
  while (lastI > first && !isData(outs[lastI])) lastI--;
  const D = outs.slice(first, lastI + 1).filter(isData);
  const V = [];
  for (let i = 0; i < L; i++) if (!inPay(i) && !Kset.has(i) && D.some((o) => o.d[i] !== D[0].d[i])) V.push(i);
  // address / counter fields from the frames whose file offset is known
  const known = D.filter((o) => o.run && o.run.L >= 16 && o.run.p === p).map((o) => ({ d: o.d, g: { f: o.run.f, seq: D.indexOf(o), n: Math.min(step, stock.length - o.run.f) } }));
  const { fields, left } = findFields(known, V, inPay, SRC, step);
  const base0 = known[0].g.f - known[0].g.seq * step;
  let addr = fields.find((f) => f.src === "f") || fields.find((f) => f.src === "blk") || fields.find((f) => f.src === "seq");
  // no address in the data frames: the offset follows from the order (a
  // "set address" frame now and then, below), if every known frame fits that
  if (!addr && known.every((x) => x.g.f === base0 + x.g.seq * step)) addr = { implicit: true };
  if (!addr) throw Object.assign(new LearnError("no field in the data frames counts the file offset"), { retryRaw: dedup });
  const fOf = (d, i) => {
    if (addr.implicit) return base0 + i * step;
    const g = modw(getN(d, addr.at, addr.w, addr.be) - addr.add, addr.w);
    return addr.src === "f" ? g : addr.src === "blk" ? g * step : base0 + i * step;
  };
  const all = D.map((o, i) => { const f = fOf(o.d, i); return { o, d: o.d, g: { f, seq: i, n: Math.min(step, stock.length - f) } }; });
  // a last, shorter chunk in a frame whose length byte(s) differ
  let lastF = all[all.length - 1].g.f;
  const rest = stock.length - (lastF + step);
  const nx = outs[lastI + 1];
  if (rest > 0 && rest < step && nx && nx.d.length === L && same(nx.d.subarray(p, p + rest), stock.subarray(lastF + step))) {
    const diff = K.filter((i) => nx.d[i] !== C[0].d[i]);
    const gl = { f: lastF + step, seq: all.length, n: rest };
    const nf = findFields([{ d: nx.d, g: gl }, { d: C[0].d, g: { f: 0, seq: 0, n: step } }], diff, inPay, ["n"], step);
    if (diff.length && !nf.left.length) { fields.push(...nf.fields); all.push({ o: nx, d: nx.d, g: gl }); D.push(nx); lastI++; lastF = gl.f; }
  }
  for (const x of all) {
    if (!(x.g.n > 0) || !same(x.d.subarray(p, p + x.g.n), stock.subarray(x.g.f, x.g.f + x.g.n)))
      throw new LearnError(`a data frame's bytes don't match the stock file at offset ${h8(x.g.f)}`);
  }
  for (const f of fields) if (!all.every((x) => getN(x.d, f.at, f.w, f.be) === modw(srcVal(x.g, f.src, step) + f.add, f.w)))
    throw new LearnError(`the number at byte ${f.at} of the data frames does not follow one rule in every frame`);
  const sums = findSums(all, left, p, step);
  if (!sums) throw new LearnError(`bytes ${left.join(", ")} of the data frames change from frame to frame and are not an address, a counter or a known checksum`);
  // order: offsets go up by `step`; a gap is allowed only over bytes that
  // are all 0xFF (a skipped blank chunk), and then every blank one is skipped
  let skipBlank = false;
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1].g.f, f = all[i].g.f;
    if (f === a + step) continue;
    if (f < a + step) throw new LearnError(`the updater went back to offset ${h8(f)}: not a plain write from start to end`);
    if (!stock.subarray(a + step, f).every((v) => v === 0xff)) throw new LearnError(`the frames skip ${h8(a + step)}-${h8(f)}, which is not blank`);
    skipBlank = true;
  }
  const seqd = all;
  const fStart = all[0].g.f;
  if (skipBlank && addr.implicit) throw new LearnError("frames with no address skip part of the file");
  if (skipBlank && all.some((x) => x.g.n === step && x.d.subarray(p, p + step).every((v) => v === 0xff))) throw new LearnError("some blank chunks were sent and some skipped: no rule fits");
  if (lastF + Math.min(step, stock.length - lastF) < stock.length && !(skipBlank && stock.subarray(lastF + step).every((v) => v === 0xff)))
    throw new LearnError(`the data stops at ${h8(lastF + step)}, before the end of the file (${h8(stock.length)})`);
  // the last chunk's padding (when the file doesn't end on a whole chunk)
  const rem = stock.length - lastF;
  let pad = null;
  if (rem > 0 && rem < step) {
    const tail = all[all.length - 1].d.subarray(p + rem, p + step);
    pad = tail.every((v) => v === tail[0]) ? { fill: tail[0] } : { bytes: hx(tail), rem };
  }
  const tmplData = C[0].d.slice();
  for (const i of V) tmplData[i] = 0;
  tmplData.fill(0, p, p + step);
  const fOfObj = new Map(all.map((x) => [x.o, x.g.f]));
  // answers to data frames
  const dataReplyIdx = seqd.map((x) => x.o.replies.length);
  let replyEvery = null;
  if (dataReplyIdx.every((n) => n === 1)) replyEvery = { each: true };
  else if (dataReplyIdx.every((n) => n === 0)) replyEvery = { none: true };
  else {
    const at = seqd.filter((x) => x.o.replies.length).map((x) => x.g.f + x.g.n - fStart);
    const period = mode(at.slice(1).map((v, i) => v - at[i]))[0];
    const lastAnswered = seqd[seqd.length - 1].o.replies.length > 0;
    const rule = (x, i) => (x.g.f + x.g.n - fStart) % period === 0 || (i === seqd.length - 1 && lastAnswered);
    if (!period || !seqd.every((x, i) => (x.o.replies.length > 0) === rule(x, i)) || seqd.some((x) => x.o.replies.length > 1))
      throw new LearnError("the bootloader's answers to data frames follow no rule (every frame, or every N bytes)");
    replyEvery = { period, lastAnswered };
  }
  const withR = seqd.filter((x) => x.o.replies.length);
  const dataReply = withR.length ? replyRule(withR.map((x) => x.o.replies[0].data), withR.map((x) => x.d)) : null;
  if (dataReply) { dataReply.via = withR[0].o.replies[0].via; dataReply.get = !!withR[0].o.replies[0].get; }

  // frames between data frames that are not data: one shape, numbers taken
  // from the NEXT data frame's offset (a "set address" every N bytes)
  const mid = outs.slice(first, lastI + 1);
  const between = [];
  for (let i = 0; i < mid.length; i++) if (!fOfObj.has(mid[i])) {
    const next = mid.slice(i + 1).find((o) => fOfObj.has(o));
    between.push({ o: mid[i], d: mid[i].d, g: { f: fOfObj.get(next), seq: 0 } });
  }
  let inter = null;
  const pre = outs.slice(0, first), post = outs.slice(lastI + 1);
  if (between.length) {
    const Li = between[0].d.length;
    if (!between.every((x) => x.d.length === Li)) throw new LearnError("frames between the data frames have different lengths");
    const Vi = [];
    for (let i = 0; i < Li; i++) if (between.some((x) => x.d[i] !== between[0].d[i])) Vi.push(i);
    const fi = findFields(between, Vi, () => false, ["f", "blk"], step);
    const si = fi.left.length ? findSums(between, fi.left, Li, 0) : [];
    if (!si) throw new LearnError("frames between the data frames carry bytes that are not explained");
    const at = between.map((x) => x.g.f - fStart);
    const period = between.length > 1 ? Math.min(...at.slice(1).map((v, i) => v - at[i])) : 0;
    const before = (f) => f > fStart && period > 0 && (f - fStart) % period === 0;
    // the rule must name exactly these
    const want = seqd.filter((x) => before(x.g.f)).map((x) => x.g.f);
    if (want.length !== between.length || want.some((f, i) => f !== between[i].g.f)) throw new LearnError("frames between the data frames come at no fixed spacing");
    // the same frame for the first chunk usually comes just before the data
    let atStart = false;
    const lp = pre[pre.length - 1];
    if (lp && lp.d.length === Li) {
      const t = { d: lp.d, g: { f: fStart } };
      const okk = fi.fields.every((f) => getN(t.d, f.at, f.w, f.be) === modw(srcVal(t.g, f.src, step) + f.add, f.w)) &&
        si.every((s) => sumOk(t.d, s)) && [...Array(Li).keys()].every((i) => Vi.includes(i) || t.d[i] === between[0].d[i]);
      if (okk) { atStart = true; between.unshift({ o: lp, d: lp.d, g: t.g }); pre.pop(); }
    }
    const base = between[0].d.slice();
    for (const i of Vi) base[i] = 0;
    const rs = between.filter((x) => x.o.replies.length);
    if (rs.length && rs.length !== between.length) throw new LearnError("some frames between the data frames are answered and some not");
    inter = {
      bytes: hx(base), via: between[0].o.via, fields: fi.fields, sums: si, period, atStart,
      reply: rs.length ? Object.assign(replyRule(rs.map((x) => x.o.replies[0].data), rs.map((x) => x.d)), { via: rs[0].o.replies[0].via, get: !!rs[0].o.replies[0].get }) : null,
      waitMs: Math.max(...between.map((x, i) => waitFor(x.o, null))),
    };
  }

  const cands = paramsFor(stock, st, seqd.length);
  // checksum kind for the other frames: the data frames', placed from the end
  const dataSums = sums.map((s) => ({ ...s, atEnd: L - s.at, toEnd: s.to === "end" ? null : L - s.to }));
  const lit = (o, i, list) => ({ ...literal(o, cands, dataSums), reply: literalReply(o, cands, dataSums), waitMs: waitFor(o, list[i + 1]) });
  let enter = null;
  if (normal?.length) {
    const nOut = pairUp(normal);
    const lastBefore = nOut.filter((o) => o.t <= outs[0].t);
    if (lastBefore.length) {
      const o = lastBefore[lastBefore.length - 1];
      const sumsN = Object.keys(SUMS).flatMap((fn) => (SUMS[fn].w === 1 ? [{ at: o.d.length - 1, fn, be: false, from: 0, to: "end" }] : []));
      const s = sumsN.find((x) => sumOk(o.d, x));
      enter = { id: normalId, bytes: hx(o.d), via: o.via, sums: s ? [s] : [], params: findParams(o.d, cands, s ? [s.at] : []) };
    }
  }
  const tpl = {
    version: TEMPLATE_VERSION,
    protocol: "GEEHY_USB_V2 (learned from one recording)",
    dedup,
    kind,
    device,
    learnedFrom: { uuid: st.uuid, size: stock.length, crc32: h8(crc32(stock)), frames: outs.length, retries },
    data: { len: L, via: D[0].via, bytes: hx(tmplData), p, step, fields, sums, implicit: !!addr.implicit, fStart, skipBlank, pad, replyEvery, reply: dataReply, waitMs: Math.max(...seqd.map((x, i) => waitFor(x.o, null))) },
    inter,
    pre: pre.map((o, i) => lit(o, i, pre)),
    post: post.map((o, i) => lit(o, i, post)),
    enter,
    assumptions: [],
  };
  const unparamPre = tpl.pre.concat(tpl.post).filter((f) => f.params.length && !f.sumsKnown);
  if (unparamPre.length) tpl.assumptions.push("a frame before or after the data carries the UUID, size or file checksum but its own checksum was not recognised: writing a file where that value differs is refused");
  tpl.assumptions.push("frames before and after the data are sent as recorded (UUID, size and file checksum put in where they were found)");
  tpl.assumptions.push("answers to those frames must match the recording byte for byte (the UUID, size and file checksum put in where they were found)");
  // the template must give back every frame of the recording
  const check = selfCheck(tpl, events, stock);
  if (!check.exact) throw new LearnError(`the rebuilt frames differ from the recording at frame ${check.at}: ${check.why}`);
  tpl.check = check;
  return tpl;
}

//--------------------------------------------------------------------+
// Building the frames for a file
//--------------------------------------------------------------------+
function fill(frameHex, fieldsOrParams, g, step) {
  const d = unhx(frameHex);
  for (const f of fieldsOrParams) putN(d, f.at, f.w, f.be, modw(srcVal(g, f.src, step) + f.add, f.w));
  return d;
}

// Every frame to send for `image`, in order: [{ wire, via, reply, waitMs, what, f }]
export function plan(tpl, image) {
  if (tpl?.version !== TEMPLATE_VERSION) throw new LearnError("not a GEEHY_USB_V2 template of this version");
  image = Uint8Array.from(image);
  if (tpl.kind === "raw" && image.length !== tpl.learnedFrom.size) throw new LearnError(`this template takes ${tpl.learnedFrom.size}-byte files (the recording's), not ${image.length}`);
  const st = fileInfo(tpl.kind || "bytech", image);
  const D = tpl.data;
  const steps = [];
  // data chunks
  const chunks = [];
  for (let f = D.fStart, seq = 0; f < image.length; f += D.step) {
    const n = Math.min(D.step, image.length - f);
    if (D.skipBlank && image.subarray(f, f + n).every((v) => v === 0xff)) continue;
    chunks.push({ f, n, seq: seq++ });
  }
  const litFrame = (x, what) => {
    const d = unhx(x.bytes);
    for (const q of x.params || []) {
      const v = paramValue(q.kind, q.w, q.be, image, st, chunks.length);
      const old = d.slice(q.at, q.at + v.length);
      d.set(v, q.at);
      if (!x.sumsKnown && !same(old, v)) throw new LearnError(`${what}: the ${q.kind} differs from the recording and this frame's checksum is not known`);
    }
    applySums(d, x.sums);
    return d;
  };
  const expectReply = (r) => {
    if (!r || !r.count) return r;
    const e = unhx(r.sample);
    for (const q of r.params || []) e.set(paramValue(q.kind, q.w, q.be, image, st, chunks.length), q.at);
    applySums(e, r.sums);
    return { ...r, must: [...e].map((v, i) => [i, v]) };
  };
  tpl.pre.forEach((x, i) => steps.push({ wire: litFrame(x, `start frame ${i + 1}`), via: x.via, reply: expectReply(x.reply), waitMs: x.waitMs, what: `start ${i + 1}/${tpl.pre.length}` }));
  chunks.forEach((c, i) => {
    if (tpl.inter && ((c.f > D.fStart && (c.f - D.fStart) % tpl.inter.period === 0) || (tpl.inter.atStart && c.f === D.fStart))) {
      const d = applySums(fill(tpl.inter.bytes, tpl.inter.fields, { f: c.f, seq: c.seq, n: c.n }, D.step), tpl.inter.sums);
      steps.push({ wire: d, via: tpl.inter.via, reply: tpl.inter.reply ? { count: 1, ...tpl.inter.reply } : { count: 0 }, waitMs: tpl.inter.waitMs, what: "address", f: c.f });
    }
    const d = fill(D.bytes, D.fields, { f: c.f, seq: c.seq, n: c.n }, D.step);
    d.set(image.subarray(c.f, c.f + c.n), D.p);
    if (c.n < D.step) {
      if (D.pad?.fill != null) d.fill(D.pad.fill, D.p + c.n, D.p + D.step);
      else if (D.pad?.bytes && D.pad.rem === c.n) d.set(unhx(D.pad.bytes), D.p + c.n);
      else throw new LearnError("the last chunk is a different length from the recording's and its padding is not known");
    }
    applySums(d, D.sums);
    const last = i === chunks.length - 1;
    const answered = D.replyEvery.each || (D.replyEvery.period && ((c.f + c.n - D.fStart) % D.replyEvery.period === 0 || (last && D.replyEvery.lastAnswered)));
    steps.push({ wire: d, via: D.via, reply: answered && D.reply ? { count: 1, ...D.reply } : { count: 0 }, waitMs: D.waitMs, what: "data", f: c.f });
  });
  tpl.post.forEach((x, i) => steps.push({ wire: litFrame(x, `end frame ${i + 1}`), via: x.via, reply: expectReply(x.reply), waitMs: x.waitMs, what: `end ${i + 1}/${tpl.post.length}` }));
  return steps;
}

// Rebuild the recording from the stock file: { exact, frames, at, why }
export function selfCheck(tpl, events, stock) {
  let steps;
  try { steps = plan(tpl, stock); } catch (e) { return { exact: false, at: 0, why: e.message }; }
  const outs = pairUp(events);
  const dedup = tpl.dedup ? collapse(outs) : outs;
  if (dedup.length !== steps.length) return { exact: false, at: Math.min(dedup.length, steps.length), why: `${steps.length} frames rebuilt, ${dedup.length} recorded` };
  for (let i = 0; i < steps.length; i++) {
    if (!same(steps[i].wire, dedup[i].d)) return { exact: false, at: i, why: `${steps[i].what} frame differs` };
    const r = steps[i].reply;
    if (r?.count && !(dedup[i].replies.length && replyMatches(r, dedup[i].replies[0].data, steps[i].wire))) return { exact: false, at: i, why: "the recorded answer does not fit the rule" };
  }
  return { exact: true, frames: steps.length };
}

//--------------------------------------------------------------------+
// Writing
//--------------------------------------------------------------------+
// io: { write(wire, via), read(ms, via, get) -> wire bytes or null }.
// Research only: { research: true } must be passed. image: a stock BY file
// or a wrapped Soul file (app/bytech.mjs wrapImage), checked again here.
export async function writeWithTemplate(io, tpl, image, { research = false, progress = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (research !== true) throw new Error("Writing through the Bytech update mode is research-only in this version: nothing was sent.");
  if (!tpl?.check?.exact) throw new Error("This template did not rebuild its own recording exactly: nothing was sent.");
  const steps = plan(tpl, image);
  const dataN = steps.filter((s) => s.what === "data").length;
  let sentData = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    await io.write(s.wire, s.via);
    const want = s.reply?.count || 0;
    for (let k = 0; k < want; k++) {
      const r = await io.read(s.waitMs, s.reply.via, s.reply.get);
      if (!r) throw new Error(`No answer to the ${s.what} frame. ${sentData ? "The keyboard stays in the maker's update mode: put the stock file back (the maker's tool, or this again)." : "Nothing was written."}`);
      if (k === 0 && !replyMatches(s.reply, r, s.wire)) {
        const pw = !sentData && s.what.startsWith("start");
        throw new Error(pw
          ? `The update mode answered the ${s.what} frame differently from the recording (${hx(r.subarray(0, 12))}…). Nothing was written. If this is the UUID check, the file is for another board.`
          : s.what.startsWith("end")
            ? `The update mode answered the ${s.what} frame differently from the recording (${hx(r.subarray(0, 12))}…). Whether it took the file is not known: if the keyboard does not start, it stays in the maker's update mode; put the stock file back.`
            : `The update mode answered the ${s.what} frame differently from the recording. The keyboard stays in the maker's update mode: put the stock file back.`);
      }
    }
    if (!want && s.waitMs && s.what !== "data") await sleep(Math.min(s.waitMs, 3000) / 5);
    if (s.what === "data") { sentData++; if (sentData % 64 === 0 || sentData === dataN) progress(sentData / dataN, `Writing ${Math.round((sentData / dataN) * 100)}%`); }
  }
  progress(1, "Done");
}

// io over a WebHID HIDDevice in the BY update mode
export function hidIoBy(device) {
  const queue = [];
  let waiter = null;
  const ids = new Set((device.collections || []).flatMap((c) => (c.outputReports || []).map((r) => r.reportId)).filter(Boolean));
  device.addEventListener("inputreport", (ev) => {
    const body = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
    const wire = ev.reportId ? Uint8Array.from([ev.reportId, ...body]) : body.slice();
    if (waiter) { const w = waiter; waiter = null; w(wire); } else queue.push(wire);
  });
  return {
    async write(wire, via) {
      const id = ids.size && ids.has(wire[0]) ? wire[0] : 0;
      const body = id ? wire.subarray(1) : wire;
      if (via === "feature") await device.sendFeatureReport(id, body); else await device.sendReport(id, body);
    },
    async read(ms, via, get) {
      if (get && via === "feature") { const dv = await device.receiveFeatureReport(0); return new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice(); }
      if (get) throw new Error("This update mode answers through GET_REPORT input reports, which a browser can't ask for.");
      if (queue.length) return queue.shift();
      return await new Promise((resolve) => { const t = setTimeout(() => { waiter = null; resolve(null); }, ms); waiter = (w) => { clearTimeout(t); resolve(w); }; });
    },
  };
}

// For the CLI and the research write-up: the template in plain words
export function describe(tpl) {
  const D = tpl.data;
  const field = (f) => `bytes ${f.at}-${f.at + f.w - 1} ${f.be ? "big" : "little"}-endian = ${{ f: "file offset", blk: "chunk number", n: "bytes in this frame", seq: "frame counter" }[f.src]}${f.add ? ` + ${h8(f.add)}` : ""}`;
  const sm = (s) => `${s.fn} of bytes ${s.from}..${s.to === "end" ? "end" : s.to - 1} at byte ${s.at}${SUMS[s.fn].w > 1 ? (s.be ? " (big-endian)" : " (little-endian)") : ""}`;
  const lines = [
    `Learned from a recording of ${tpl.learnedFrom.uuid ? `the UUID ${tpl.learnedFrom.uuid}` : "a"} file (${tpl.learnedFrom.size} bytes, CRC-32 ${tpl.learnedFrom.crc32}): ${tpl.learnedFrom.frames} frames, ${tpl.learnedFrom.retries} resent.`,
    `${tpl.pre.length} frame(s) before the data:`,
    ...tpl.pre.map((x, i) => `  ${i + 1}. ${x.bytes.slice(0, 40)}… ${x.params.map((q) => `[${q.kind} at ${q.at}]`).join(" ")}${x.sums.length ? " [checksum]" : ""} -> ${x.reply.count ? `answer ${x.reply.sample.slice(0, 24)}…` : "no answer"}`),
    `Data frames: ${D.len} bytes, file bytes from byte ${D.p}, ${D.step} per frame, from file offset ${h8(D.fStart)}${D.skipBlank ? ", blank chunks skipped" : ""}${D.implicit ? ", no address (the order gives it)" : ""}.`,
    ...D.fields.map((f) => `  ${field(f)}`),
    ...D.sums.map((s) => `  ${sm(s)}`),
    `  answered ${D.replyEvery.each ? "after every frame" : D.replyEvery.none ? "never" : `every ${D.replyEvery.period} bytes`}`,
  ];
  if (tpl.inter) lines.push(`A frame every ${tpl.inter.period} bytes before the data: ${tpl.inter.fields.map(field).join("; ")}`);
  lines.push(`${tpl.post.length} frame(s) after the data:`, ...tpl.post.map((x, i) => `  ${i + 1}. ${x.bytes.slice(0, 40)}… ${x.params.map((q) => `[${q.kind} at ${q.at}]`).join(" ")}${x.sums.length ? " [checksum]" : ""}`));
  if (tpl.enter) lines.push(`Into update mode: ${tpl.enter.bytes.slice(0, 32)}… to the board in normal mode.`);
  lines.push(...tpl.assumptions.map((a) => `Assumed: ${a}`));
  return lines.join("\n");
}
