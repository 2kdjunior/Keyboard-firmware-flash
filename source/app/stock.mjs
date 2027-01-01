// Read the settings a MadLions keyboard keeps under its STOCK firmware, so the
// Soul firmware can start with them instead of the user typing them in again.
//
// The stock firmware speaks VIA raw HID (32-byte reports on usage page 0xFF60)
// plus a MadLions channel 0x96 for the Hall-effect settings. The packet layouts
// here follow OpenMAD (github.com/acciaw/OpenMAD, GPL-3), which was checked on
// real boards including the MAD68 HE Limited 373B:105C, with protocol version 9.
// This file only READS: it never sends a write, save or reset to the stock
// firmware.

export const STOCK_HID = { usagePage: 0xff60, usage: 0x61, size: 32 };
export const STOCK_PROTOCOL = 9;
const CH = 0x96;
const GET = 0x02;                 // id_get_keyboard_value
const SUB = { ACTUATION: 0x0d, RT: 0x0e, DEAD_BAND: 0x0b, ADVANCED: 0x20 };
const AK = { NONE: 0, RS: 1, SOCD: 2, SOCD_KEY1: 3, SOCD_KEY2: 4, SOCD_BALANCE: 5, OKS: 6 };
const SLOTS = 75;                 // 5 x 15 matrix
const LAYERS = 4;
const ADVANCED_SLOTS = 16;

// Request/reply over a WebHID device. Replies are matched on the question
// they answer (the table, and the place in it), so a stray telemetry report
// (02 96 14 ...) or a late answer from the last place can't pass as this one.
export function stockExchange(device, timeoutMs = 1500) {
  let waiting = null;
  device.addEventListener("inputreport", (e) => {
    const r = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    if (waiting && waiting.match(r)) { const w = waiting; waiting = null; w.resolve(r); }
  });
  return async (pkt) => {
    // The reply repeats the question: the table, and for a bulk read the place in it.
    // Matching only the first bytes let a late answer from the last place through.
    // The dead-band reply puts the bottom dead band in bytes 5 and 6, so those
    // bytes are not an echo of the request and must not be matched.
    const match = (r) => r[0] === 0xff || (pkt[0] === 0x12 ? r[0] === 0x12 && r[1] === pkt[1] && r[2] === pkt[2]
      : pkt[1] === CH ? r[0] === pkt[0] && r[1] === CH && r[2] === pkt[2] && (pkt[2] === SUB.DEAD_BAND || (r[5] === pkt[5] && r[6] === pkt[6]))
      : r[0] === pkt[0] && (pkt[0] !== 0x02 || r[1] === pkt[1]));
    const reply = new Promise((resolve) => {
      waiting = { resolve, match };
      setTimeout(() => { if (waiting && waiting.resolve === resolve) { waiting = null; resolve(null); } }, timeoutMs);
    });
    await device.sendReport(0, pkt);
    const r = await reply;
    if (!r) throw new Error("The keyboard did not answer a settings read.");
    if (r[0] === 0xff) throw new Error("The keyboard's firmware does not know this settings read.");
    if (r.length < 32) throw new Error("The keyboard's settings read was cut short.");
    return r.length > 32 ? r.subarray(0, 32) : r;
  };
}

const packet = (bytes) => { const p = new Uint8Array(32); p.set(bytes); return p; };
const u16 = (b, i) => (b[i] << 8) | b[i + 1];

// Everything the Soul firmware has a place for. Values in mm as the stock
// firmware keeps them (0.01 mm steps).
export async function readStock(xchg) {
  const version = u16(await xchg(packet([0x01])), 1);
  let firmware = null;
  try { const f = await xchg(packet([GET, 0x04])); firmware = ((f[2] << 24) | (f[3] << 16) | (f[4] << 8) | f[5]) >>> 0; } catch { /* not every firmware says */ }
  const bulk = async (sub, per, size, decode) => {
    const out = [];
    while (out.length < SLOTS) {
      const want = Math.min(per, SLOTS - out.length);
      const r = await xchg(packet([GET, CH, sub, 0, 0, out.length >> 8, out.length & 255, want]));
      if (r.length < 8 + want * size) throw new Error("The keyboard's settings read was cut short.");
      for (let i = 0; i < want; i++) out.push(decode(r.subarray(8 + i * size, 8 + (i + 1) * size)));
    }
    return out;
  };
  const actuation = await bulk(SUB.ACTUATION, 12, 2, (e) => u16(e, 0) / 100);
  const rapid = await bulk(SUB.RT, 4, 5, (e) => ({ on: !!e[0], release: u16(e, 1) / 100, press: u16(e, 3) / 100 }));
  const db = await xchg(packet([GET, CH, SUB.DEAD_BAND]));
  if (db.length < 7) throw new Error("The keyboard's settings read was cut short.");
  const deadBand = { top: u16(db, 3) / 100, bottom: u16(db, 5) / 100 };
  const advanced = [];
  for (let i = 0; i < ADVANCED_SLOTS; i++) {
    const r = await xchg(packet([GET, CH, SUB.ADVANCED, 0, 0, 0x01, i, i]));
    if (r.length < 18) throw new Error("The keyboard's settings read was cut short.");
    if (r[7] === AK.NONE) continue;
    advanced.push({ index: i, mode: r[7], key1: r[13] * 15 + r[14], key2: r[15] * 15 + r[16], layer: r[17] });
  }
  const bytes = [];
  for (let off = 0; off < LAYERS * SLOTS * 2;) {
    const want = Math.min(28, LAYERS * SLOTS * 2 - off);
    const r = await xchg(packet([0x12, off >> 8, off & 255, want]));
    if (r.length < 4 + want) throw new Error("The keyboard's settings read was cut short.");
    bytes.push(...r.subarray(4, 4 + want));
    off += want;
  }
  const keymap = [...Array(LAYERS)].map((_, l) => [...Array(SLOTS)].map((_, s) => (bytes[(l * SLOTS + s) * 2] << 8) | bytes[(l * SLOTS + s) * 2 + 1]));
  return { protocol: version, firmware, actuation, rapid, deadBand, advanced, keymap };
}

// A stock (QMK / VIA) keycode as a libhmk keycode, or null if Soul has no
// match (that key then keeps the Soul default)
export function qmkToHmk(code, moMin, layers) {
  if (code === 0x00) return 0;                      // KC_NO
  if (code === 0x01) return 1;                      // KC_TRANSPARENT
  if (code >= 0x04 && code <= 0x65) return code - 2;          // letters .. Application
  if (code >= 0x68 && code <= 0x73) return code - 4;          // F13 .. F24
  if (code >= 0x87 && code <= 0x8c) return 112 + code - 0x87; // International 1-6
  if (code >= 0x90 && code <= 0x94) return 118 + code - 0x90; // Language 1-5
  if (code >= 0xe0 && code <= 0xe7) return 123 + code - 0xe0; // modifiers
  const media = { 0xa5: 131, 0xa6: 132, 0xa7: 133, 0xa8: 134, 0xa9: 135, 0xaa: 136, 0xab: 137, 0xac: 138, 0xad: 139,
    0xae: 140, 0xaf: 141, 0xb1: 142, 0xb2: 143, 0xb3: 144, 0xb4: 145, 0xb5: 146, 0xb6: 147, 0xb7: 148, 0xb9: 149,
    0xba: 150, 0xbd: 151, 0xbe: 152 };
  if (media[code] !== undefined) return media[code];
  let layer = -1;
  if (code === 0x409) layer = 1;                    // MadLions' own Fn key
  else if (code >= 0x5220 && code <= 0x523f) layer = code & 0x1f; // MO(n), QMK 0.19+
  else if (code >= 0x5100 && code <= 0x51ff) layer = code & 0xff; // MO(n), older QMK
  if (layer >= 0 && layer < layers && moMin != null) return moMin + layer;
  return null;
}

const SOCD_FROM_STOCK = { [AK.SOCD]: 1, [AK.RS]: 2, [AK.SOCD_KEY1]: 3, [AK.SOCD_KEY2]: 4, [AK.SOCD_BALANCE]: 5 };

// Turn what was read into Soul settings for one profile. board = BOARD from
// board.js; travelUm = the key travel the app uses (mm -> 0..255 units).
export function stockToSoul(raw, board, travelUm, currentKeymap = board.defaultKeymap) {
  const units = (mm) => Math.round((mm * 1000 * 255) / travelUm);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const notes = [];
  if (raw.protocol !== STOCK_PROTOCOL) notes.push(`This stock firmware reports settings format ${raw.protocol}, not ${STOCK_PROTOCOL}; the numbers may not be right.`);
  const slotOf = board.stockSlot;
  const keyOf = new Map(slotOf.map((s, k) => [s, k]));
  const act = slotOf.map((s) => {
    const rt = raw.rapid[s];
    return {
      point: clamp(units(raw.actuation[s]), 1, 255),
      rtDown: rt.on ? clamp(units(rt.press), 1, 255) : 0,
      rtUp: rt.on ? clamp(units(rt.release), 1, 255) : 0,
      continuous: false,
    };
  });
  let top = clamp(units(raw.deadBand.top), 0, 100), bottom = clamp(units(raw.deadBand.bottom), 0, 100);
  const deadZones = { top, bottom };
  const socd = [];
  for (const a of raw.advanced) {
    if (![a.mode, a.key1, a.key2, a.layer].every(Number.isInteger)) continue;
    const mode = SOCD_FROM_STOCK[a.mode];
    const ka = keyOf.get(a.key1), kb = keyOf.get(a.key2);
    if (mode === undefined) { notes.push("One OKS key (MadLions' two-actions-on-one-key) has no Soul match and was left out."); continue; }
    if (a.layer !== 0) { notes.push(`An SOCD pair on layer ${a.layer + 1} was left out (Soul's SOCD works on the base layer).`); continue; }
    if (ka === undefined || kb === undefined || ka === kb) continue;
    socd.push({ a: ka, b: kb, mode });
  }
  let untranslated = 0;
  const keymap = currentKeymap.map((layer, l) => layer.map((cur, k) => {
    const code = raw.keymap[l]?.[slotOf[k]];
    if (code === undefined) return cur;
    const hmk = qmkToHmk(code, board.moMin, board.numLayers);
    if (hmk === null) { untranslated++; return cur; }
    return hmk;
  }));
  if (untranslated) notes.push(`${untranslated} key${untranslated === 1 ? "" : "s"} on the Fn layers use MadLions-only actions (lighting and the like) and keep Soul's own.`);
  return { act, deadZones, socd, keymap, notes };
}

// Values sane enough to trust? (a different stock format reads as nonsense)
export function looksRight(raw, slots) {
  const okMm = (v) => v > 0 && v <= 4.5;
  const okCode = (c) => Number.isInteger(c) && c >= 0 && c <= 0xffff;
  const keysOk = Array.isArray(raw.keymap) && raw.keymap.length === LAYERS && raw.keymap.every((layer) => Array.isArray(layer) && layer.length === SLOTS && layer.every(okCode));
  const advOk = Array.isArray(raw.advanced) && raw.advanced.every((a) => [a.mode, a.key1, a.key2, a.layer].every(Number.isInteger) && a.key1 >= 0 && a.key1 < SLOTS && a.key2 >= 0 && a.key2 < SLOTS && a.layer >= 0 && a.layer < LAYERS);
  return keysOk && advOk && slots.every((s) => raw.rapid[s] && okMm(raw.actuation[s]) && (!raw.rapid[s].on || (okMm(raw.rapid[s].press) && okMm(raw.rapid[s].release))))
    && raw.deadBand.top >= 0 && raw.deadBand.top < 2 && raw.deadBand.bottom >= 0 && raw.deadBand.bottom < 2;
}
