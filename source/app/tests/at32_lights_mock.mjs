// A pretend Soul AT32 keyboard in JS for "Find the lights" (app/at32light.mjs):
// a 65% board the key finder has set up (68 keys, its wiring block), with the
// light command (ops 0..6) and a pretend chain of 70 WS2812 lights on PA10 (68
// under the keys in serpentine order, then 2 underglow), GRB unless told
// otherwise; the keyboard's live key readings (LIVE) for the key presses.
// The lights' supply: always on, or switched by one power pin held one way
// (power). An unpowered chain clamps PA10 low, so the probe (op 1 flags bit
// 1, INFO[28] 2) reads PA10 0 before and 1 after the right power pin.
// board "ml60": a pretend MAD Light 60 HE instead, its 61 keys set up with the
// ready-made key map and an LED driver chip in place of the chain (INFO[28] 3:
// the block and the chip part, 909 bytes; op 0's chip answered byte). Its
// lights show a dim colour each from the registers the saved map gives.
// Used by app/tests/at32_lights_check.mjs (node) and at32_lights_ui.cjs
// (MOCK=js, in the page).
import { encodeBlock, decodeBlock, SA } from "../at32block.mjs";
import { shapeKeys, keyPos } from "../at32layouts.mjs";
import { READY_MAPS, mapKeys, mapPlan } from "../at32maps.mjs";
import { LIGHT_WIRE, LIGHT_OP, TEST, TEST_FLAG, DATA_PIN, ORDER_CHIP, STATE, ANSWERED, decodeLight, lightBlockSize, chipPartSize, wiringPins } from "../at32light.mjs";

export const PIN = (s) => ({ A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 })[s[1]] * 16 + Number(s.slice(2));

// The 65% shape the key finder used, and the keyboard's wiring block
export const SHAPE = shapeKeys("65");
export const WIRING = encodeBlock({
  name: "X68", numKeys: SHAPE.length, travel: 900,
  scan: { numSteps: 1, flags: 0, settleUs: 30, stepUs: 30, holdLevel: 0, addr: [PIN("PC6"), PIN("PC7"), PIN("PC8")], hold: [PIN("PA8")],
    clock: SA.NONE, reset: SA.NONE, data: SA.NONE, latch: SA.NONE, inputs: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
  keys: { esc: 0, caps: 30, a: 31, d: 33, w: 17, s: 32 },
  keySite: SHAPE.map((_, i) => i * 3), keymap: [SHAPE.map((k) => k.code), SHAPE.map((k) => k.fn)], keyPos: SHAPE.map(keyPos),
});

// The MAD Light 60 HE's wiring block as the ready-made key map saves it
export const ML60 = READY_MAPS[0];
export const ML60_KEYS = mapKeys(ML60);
export const ml60Wiring = (over = {}) => encodeBlock({
  name: "MAD Light 60 HE", numKeys: ML60_KEYS.length, travel: 1000, scan: mapPlan(ML60),
  keys: { esc: 0, caps: 28, a: 29, d: 31, w: 16, s: 30 },
  keySite: ML60_KEYS.map((k) => k.site), keymap: [ML60_KEYS.map((k) => k.code), ML60_KEYS.map((k) => k.fn)], keyPos: ML60_KEYS.map(keyPos), ...over,
});

// LED -> key: serpentine rows (odd rows right to left), then 2 underglow
function serpentine() {
  const rows = [];
  SHAPE.forEach((k) => (rows[k.y] ||= []).push(k));
  const order = [];
  rows.forEach((r, y) => { const s = [...r].sort((a, b) => a.x - b.x); order.push(...(y % 2 ? s.reverse() : s).map((k) => k.index)); });
  return order;
}
export const LED_KEY = serpentine();

// opts: { chain, chip: "GRB"|"RGB", power: {pin, mode} (the pin that switches
//   the lights' supply; null: always on), dataHeld, ppRefused:[], refused:[],
//   light: true, wire: LIGHT_WIRE,
//   lightOps: 2 (INFO[28]; 1 the older firmware: no probe, flags ignored,
//     junk light info with nothing saved),
//   sender: "any" | "spi" | "bitbang" (which sender the chain answers to),
//   maxLit: the most lights the supply can light at once (more: none),
//   pa10: undefined (follows the supply) | 0 | 1 (PA10 always reads this),
//   board: "x65" | "ml60", wiring: the wiring block's bytes (default: the board's),
//   answered: what the ml60's light chip says (op 0 [14]),
//   commitReason: op 4 refuses with this }
export function pretendKeyboard(opts = {}) {
  const o = { chain: 70, chip: "GRB", power: null, dataHeld: false, ppRefused: [], refused: [], light: true, max: 128, wire: LIGHT_WIRE,
    lightOps: 2, sender: "any", maxLit: Infinity, pa10: undefined, board: "x65", answered: ANSWERED.YES, commitReason: 0,
    ...(opts.board === "ml60" ? { lightOps: 3 } : {}), ...opts };
  const wiring = o.wiring || (o.board === "ml60" ? ml60Wiring() : WIRING), wblk = decodeBlock(wiring);
  const used = wiringPins(wblk);
  // Bytes the light page holds: the block, and the chip part when it can
  const chipOps = () => o.lightOps >= 3;
  const pageSize = lightBlockSize(o.max) + (chipOps() ? chipPartSize(o.max) : 0);
  const st = {
    lit: new Array(o.chain).fill(null), // what each physical light shows {r,g,b} or null
    saved: null, stage: new Uint8Array(1024), sent: [], probes: [], live: new Array(110).fill(0), pressQueue: [], tests: 0,
  };
  const opOf = (out) => {
    if (out[0] !== o.wire.id) return null;
    const pre = o.wire.op(0);
    // the op bytes: compare all but the varying one
    for (let n = 0; n <= 6; n++) { const b = o.wire.op(n); if (b.every((x, i) => out[1 + i] === x)) return { n, at: 1 + pre.length }; }
    return null;
  };
  const visible = (w) => (o.chip === "GRB" ? { r: w[1], g: w[0], b: w[2] } : { r: w[0], g: w[1], b: w[2] });
  const newOps = () => o.lightOps >= 2;
  // PA10 read with its weak pull-up: the chain clamps it low with no supply
  const pa10 = (supply) => o.pa10 ?? (supply ? 1 : 0);
  function light(op, d, r) {
    switch (op) {
      case LIGHT_OP.INFO: {
        const s = st.saved;
        if (s) r.set([1, o.max, 1, s.dataPin, s.powerPin, s.powerMode, s.count, st.savedBytes[8], s.maxBrightness, STATE.LIT], 1);
        // nothing saved: the new firmware says so, the older one leaves junk
        else r.set(newOps() ? [1, o.max, 0, 255, 255, 0, 0, 0, 0] : [1, o.max, 0, 77, 200, 9, 33, 5, 128], 1);
        if (chipOps()) { r[12] = pageSize & 255; r[13] = pageSize >> 8; r[14] = s?.isChip ? o.answered : ANSWERED.UNKNOWN; }
        return r;
      }
      case LIGHT_OP.TEST: {
        const [data, power, mode, count, first, nn, R, G, B, order] = d;
        // the older firmware reads nothing past order
        const flags = newOps() ? d[10] : 0, settle = newOps() ? d[11] : 0;
        st.tests++;
        st.lit.fill(null);
        const probe = !!(flags & TEST_FLAG.PROBE), bitbang = !!(flags & TEST_FLAG.BITBANG);
        if (!probe) st.sent.push({ data, power, mode, count, first, n: nn, rgb: [R, G, B], order, flags, settle, bitbang });
        const rec = probe ? { power, mode, settle } : null;
        if (rec) st.probes.push(rec);
        const out = (status) => { r[1] = status; if (rec) rec.status = status; return r; };
        if (count === 0 || count > o.max || order > 1) return out(TEST.REFUSED);
        if (o.dataHeld && data === DATA_PIN) return out(TEST.DATA_HELD);
        if (power !== 255 && (used.has(power) || o.refused.includes(power) || ![1, 2, 4, 5].includes(mode))) return out(TEST.REFUSED);
        if (power !== 255 && (mode === 4 || mode === 5) && o.ppRefused.includes(power)) return out(TEST.PUSH_PULL_REFUSED);
        out(TEST.OK);
        const supply = !o.power || (power === o.power.pin && mode === o.power.mode);
        if (probe) {
          r[3] = pa10(!o.power); r[2] = pa10(supply);
          Object.assign(rec, { before: r[3], after: r[2] });
          return r;
        }
        if (newOps()) { r[2] = 255; r[3] = 255; }
        const senderOk = o.sender === "any" || (o.sender === "bitbang") === bitbang;
        const lit = Math.max(0, Math.min(first + nn, count, o.chain) - first);
        const on = data === DATA_PIN && supply && senderOk && lit <= o.maxLit;
        if (!on) return r;
        const w = order === 0 ? [G, R, B] : [R, G, B];
        for (let i = first; i < Math.min(first + nn, count, o.chain); i++) st.lit[i] = visible(w);
        return r;
      }
      case LIGHT_OP.OFF: st.lit.fill(null); return r;
      case LIGHT_OP.STAGE: {
        const off = d[0] | (d[1] << 8), len = d[2];
        if (len > 56 || off + len > st.stage.length) { r[1] = 1; return r; }
        st.stage.set(d.slice(3, 3 + len), off);
        return r;
      }
      case LIGHT_OP.COMMIT: {
        const blk = decodeLight(st.stage.slice(0, pageSize), o.max);
        // order byte: bit 0 RGB / GRB, bit 1 bit-bang (the older firmware: 0 / 1 only), 4 alone a light chip
        if (o.commitReason) { r[1] = o.commitReason; return r; }
        if (!blk || !blk.checkOk || blk.count > o.max || st.stage[8] > (chipOps() ? ORDER_CHIP : newOps() ? 3 : 1)) { r[1] = 1; return r; }
        st.saved = blk;
        st.savedBytes = st.stage.slice(0, pageSize);
        r[1] = 0;
        return r;
      }
      case LIGHT_OP.READ: {
        const off = d[0] | (d[1] << 8), b = st.savedBytes && st.saved ? st.savedBytes : new Uint8Array(0);
        const nn = Math.max(0, Math.min(56, b.length - off));
        r[1] = b.length & 255; r[2] = b.length >> 8; r[3] = nn;
        r.set(b.slice(off, off + nn), 4);
        return r;
      }
      case LIGHT_OP.FORGET: st.saved = null; st.savedBytes = null; return r;
    }
    return null;
  }
  const tx = async (out) => {
    const r = new Uint8Array(64);
    r[0] = out[0];
    const lop = opOf(out);
    if (lop && o.light) {
      const d = out.slice(lop.at);
      const res = light(lop.n, d, r);
      if (!res) { r[0] = 0xff; return r; }
      if (o.wire.outShift) { const sh = new Uint8Array(64); sh[0] = r[0]; sh.set(o.wire.op(lop.n).slice(1), 1); sh.set(r.slice(1, 64 - o.wire.outShift), 1 + o.wire.outShift); return sh; }
      return r;
    }
    switch (out[0]) {
      case 0xd8: // SA INFO, set up
        r.set([9, 1, 1, 1, SA.MAX_KEYS, wblk.numKeys], 1);
        for (let p = 0; p < 80; p++) if (![11, 12, 13, 14, 30, 31, 46, 47].includes(p) && (p < 48 || p === 50)) r[9 + (p >> 3)] |= 1 << (p & 7);
        r[24] = 0xf0; r[22] = 1; r[26] = 1; r[27] = 1; r[28] = o.light ? o.lightOps : 0;
        if (o.board === "ml60") r[21] = 1; // behind MadLions' updater
        return r;
      case 0xdf: { // BOARD op 0: the wiring block in parts
        if (out[1] !== 0) break;
        const off = out[2] | (out[3] << 8), nn = Math.max(0, Math.min(56, wiring.length - off));
        r[1] = wiring.length & 255; r[2] = wiring.length >> 8; r[3] = nn; r.set(wiring.slice(off, off + nn), 4);
        return r;
      }
      case 0xca: { // LIVE
        // the pretend owner's finger: each poll moves pressed keys on
        if (out[1] === 0) for (const p of st.pressQueue) p.polls--;
        for (const p of st.pressQueue.filter((x) => x.polls <= 0)) st.live[p.key] = 0;
        st.pressQueue = st.pressQueue.filter((x) => x.polls > 0);
        for (let i = 0; i < Math.min(31, wblk.numKeys - out[1]); i++) {
          const t = st.live[out[1] + i];
          r[1 + i * 2] = t; r[2 + i * 2] = t > 120 ? 1 : 0;
        }
        return r;
      }
    }
    r[0] = 0xff;
    return r;
  };
  const press = (key) => { st.live[key] = 220; st.pressQueue.push({ key, polls: 3 }); };
  const litList = () => st.lit.map((c, i) => (c && (c.r || c.g || c.b) ? i : -1)).filter((i) => i >= 0);
  return { tx, st, press, litList, o };
}
