// "Share what I learned": one small file with how a keyboard model updates,
// which chip it has and where its keys are wired, so the next owner of the
// same keyboard skips the recording. Never any of the maker's firmware: the
// next owner brings their own copy, checked against its fingerprint.
//
// { format:"soulhe-learned", v:1, vid, pid, name, chip, template,
//   stock:{ sha256, size, base }, wiring:{ block, wire } | null, made }
//
// A file from somebody else is data only and is checked strictly: anything
// unknown, too big or damaged is refused, and the keyboard's own stock
// firmware still goes back on first as the proof before Soul does.
import { decodeBlock, BLOCK_SIZE } from "../at32block.mjs";
import { decodeWire } from "../at32wire.mjs";
import { b64, unb64 } from "./store.mjs";

export const FORMAT = "soulhe-learned";
const MAX_FILE = 256 * 1024, MAX_TEMPLATE = 64 * 1024, MAX_TEXT = 1100, MAX_LIST = 1024, MAX_DEPTH = 12, MAX_THINGS = 6000;
const TOP = ["format", "v", "vid", "pid", "name", "chip", "template", "stock", "wiring", "made"];
// Names inside the wiring are shown on the page later: letters and plain signs only
const SAFE_NAME = /^[\w .,+()\/-]*$/;
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const isId = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffff;
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const only = (o, keys) => plain(o) && Object.keys(o).every((k) => keys.includes(k));

// Plain JSON of a sane size: no traps in the names, no long runs of data
function sane(v, depth = 0, n = { left: MAX_THINGS }) {
  if (--n.left < 0 || depth > MAX_DEPTH) return false;
  if (v === null || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "string") return v.length <= MAX_TEXT;
  if (Array.isArray(v)) return v.length <= MAX_LIST && v.every((x) => sane(x, depth + 1, n));
  if (!plain(v)) return false;
  return Object.keys(v).every((k) => k.length <= 64 && !["__proto__", "constructor", "prototype"].includes(k) && sane(v[k], depth + 1, n));
}

// Byte runs held in a description: hex or base64 text, and lists of bytes
function* runs(v) {
  if (typeof v === "string") {
    const t = v.replace(/\s+/g, "");
    if (/^(?:[0-9a-f]{2})+$/i.test(t)) yield Uint8Array.from(t.match(/../g), (h) => parseInt(h, 16));
    if (/^[A-Za-z0-9+/]{40,}={0,2}$/.test(t)) { try { yield unb64(t); } catch { /* not that */ } }
  } else if (Array.isArray(v)) {
    if (v.length >= 32 && v.every((x) => Number.isInteger(x) && x >= 0 && x < 256)) yield Uint8Array.from(v);
    else for (const x of v) yield* runs(x);
  } else if (plain(v)) for (const x of Object.values(v)) yield* runs(x);
}
// Does the description hold 32 or more bytes of the maker's firmware?
export function holdsFirmware(template, stock) {
  const N = 32;
  if (!stock?.length) return false;
  const hay = new Map();   // first 4 bytes of each place -> places
  const at = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  for (let i = 0; i + N <= stock.length; i++) { const k = at(stock, i); if (!hay.has(k)) hay.set(k, []); if (hay.get(k).length < 64) hay.get(k).push(i); }
  for (const r of runs(template)) for (let i = 0; i + N <= r.length; i++) {
    if (new Set(r.subarray(i, i + N)).size < 4) continue;   // filler, not a program
    for (const p of hay.get(at(r, i)) || []) { let j = 4; while (j < N && stock[p + j] === r[i + j]) j++; if (j === N) return true; }
  }
  return false;
}

export function exportLearned({ vid, pid, name, chip, template, stock, wiring }) {
  if (!template) throw new Error("There is nothing learned to share yet.");
  if (!stock?.sha256 || !stock.size) throw new Error("The stock firmware this was learned from is not on this PC any more.");
  if (holdsFirmware(template, stock.bytes)) throw new Error("What was learned holds a piece of the maker's firmware, so it can't be shared.");
  const out = {
    format: FORMAT, v: 1, vid, pid, name: String(name || "").replace(/[^\x20-\x7e]/g, "").slice(0, 60), chip, template,
    stock: { sha256: stock.sha256, size: stock.size, base: stock.base >>> 0 },
    wiring: wiring?.block ? { block: b64(wiring.block), wire: wiring.wire?.length ? b64(wiring.wire) : null } : null,
    made: new Date().toISOString().slice(0, 10),
  };
  const text = JSON.stringify(out);
  const back = readLearned(text, { vid, pid });   // never hand out a file this program would refuse
  if (!back.ok) throw new Error(back.why);
  return text;
}

// { ok:true, data } or { ok:false, why }. data.wiring holds bytes.
export function readLearned(text, want = null) {
  const no = (why) => ({ ok: false, why });
  const bad = no("This file is not what Soul HE shares, or it is damaged. Nothing was used from it.");
  if (typeof text !== "string" || text.length > MAX_FILE) return bad;
  let d;
  try { d = JSON.parse(text); } catch { return bad; }
  if (!only(d, TOP) || d.format !== FORMAT) return bad;
  if (d.v !== 1) return no("This file comes from a newer Soul HE. Update Soul HE first.");
  if (!isId(d.vid) || !isId(d.pid) || typeof d.name !== "string" || d.name.length > 60 || /[^\x20-\x7e]/.test(d.name)) return bad;
  if (typeof d.chip !== "string" || !/^[A-Za-z0-9_.-]{2,32}$/.test(d.chip)) return bad;
  if (d.made != null && !/^\d{4}-\d\d-\d\d$/.test(d.made)) return bad;
  if (!plain(d.template) || !Object.keys(d.template).length || !sane(d.template) || JSON.stringify(d.template).length > MAX_TEMPLATE) return bad;
  const s = d.stock;
  if (!only(s, ["sha256", "size", "base"]) || !/^[0-9a-f]{64}$/.test(s.sha256) || !Number.isInteger(s.size) || s.size < 1024 || s.size > 4 << 20 || !Number.isInteger(s.base) || s.base < 0 || s.base > 0xffffffff) return bad;
  let wiring = null;
  if (d.wiring != null) {
    if (!only(d.wiring, ["block", "wire"]) || typeof d.wiring.block !== "string" || d.wiring.block.length > 2048) return bad;
    try {
      const block = unb64(d.wiring.block), blk = block.length === BLOCK_SIZE ? decodeBlock(block) : null;
      if (!blk?.checkOk || !blk.numKeys || !SAFE_NAME.test(blk.name)) return bad;
      let wire = null;
      if (d.wiring.wire != null) {
        if (typeof d.wiring.wire !== "string" || d.wiring.wire.length > 8192) return bad;
        wire = unb64(d.wiring.wire);
        const w = decodeWire(wire);
        if (!w?.magicOk || !w.checkOk || !SAFE_NAME.test(w.name)) return bad;
      }
      wiring = { block, wire, keys: blk.numKeys };
    } catch { return bad; }
  }
  if (want && (want.vid !== d.vid || want.pid !== d.pid))
    return no(`That file is for ${d.name || "another keyboard"} (USB ${hex4(d.vid)}:${hex4(d.pid)}), not for this one. Nothing was used from it.`);
  return { ok: true, data: { vid: d.vid, pid: d.pid, name: d.name, chip: d.chip, template: d.template, stock: { ...s }, wiring } };
}
