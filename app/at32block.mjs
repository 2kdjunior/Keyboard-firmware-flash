// Soul AT32 wiring block: the same packed layout as fw/include/soul_at32.h
// (sa_block_t, sa_scan_t). The key finder (at32finder.mjs) fills it in and
// commits it to the keyboard; the firmware checks it again before it uses it.
import { fnv1a } from "./boardpatch.mjs";

export const SA = {
  MAX_KEYS: 110, MAX_ADDR: 16, MAX_BINARY_ADDR: 6, MAX_HOLD: 4, MAX_INPUTS: 16, MAX_STEPS: 20,
  MAX_SITES: 1024, LAYERS: 2, NONE: 255, SITE_NONE: 0xffff, VERSION: 1,
};
export const FLAG = {
  INVERT: 0x01, ONE_HOT: 0x02, ONE_HOT_LOW: 0x04, CLOCK_FALLING: 0x08, RESET_LOW: 0x10, WEAK: 0x20, DATA_LOW: 0x40,
  // the scan is the SOULWIRE block's (app/at32wire.mjs), committed with it
  WIRE: 0x80,
};
export const USB_PORT = { UNKNOWN: 0, FS: 1, HS: 2 };
export const MODE = { FLOAT: 0, PULL_UP: 1, PULL_DOWN: 2, ANALOG: 3, LOW: 4, HIGH: 5 };
export const CMD = { INFO: 0xd8, PROBE: 0xd9, SET: 0xda, ADC: 0xdb, PULSE: 0xdc, PLAN: 0xdd, SCAN: 0xde, BOARD: 0xdf };

// The firmware's reason codes, in words
export const REASON = [
  "ok", "not a wiring block", "wrong size", "wrong version", "bad key count", "bad pin counts",
  "a pin it may not use", "bad sensor inputs", "the column counter needs a clock and a reset",
  "too many places to scan", "two keys in one place (or a key nowhere)", "Esc / WASD key out of range",
  "name too long", "the block is damaged", "bad timing", "a pin failed the safety check (something else drives it)",
  "writing the flash failed", "the keyboard is already set up (forget the wiring first)", "bad request",
  "the learnt wiring does not check out", "the counter has no reset line and could not line itself up with the keys",
  "the finder is still running",
];

export const site = (step, addr, input) => ((step * 64 + addr) * 16 + input) & 0xffff;
export const siteStep = (s) => Math.floor(s / 1024);
export const siteAddr = (s) => Math.floor(s / 16) % 64;
export const siteInput = (s) => s % 16;

// Pin ids: port * 16 + pin (0 = A, 1 = B, 2 = C, 3 = D)
export const pinName = (p) => (p === SA.NONE ? "-" : `P${"ABCDEF"[p >> 4]}${p & 15}`);
export const ADC_PIN = [0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 32, 33, 34, 35, 36, 37];
export const adcChannelOf = (pin) => ADC_PIN.indexOf(pin);

export const SCAN_SIZE = 48;
export const BLOCK_SIZE = 880;
const O = {
  magic: 0, size: 8, version: 10, numKeys: 11, usbPort: 12, esc: 13, caps: 14, a: 15, d: 16, w: 17, s: 18,
  travel: 20, stockVid: 22, stockPid: 24, scan: 26, keySite: 74, keymap: 294, keyPos: 514, name: 844, check: 876,
};
export const CHECK_AT = O.check;

export function emptyScan() {
  return {
    numSteps: 1, flags: 0, settleUs: 10, stepUs: 10, holdLevel: 0,
    addr: [], hold: [], clock: SA.NONE, reset: SA.NONE, data: SA.NONE, latch: SA.NONE, inputs: [],
  };
}

// A block whose scan comes from its SOULWIRE block
export const WIRE_SCAN = Object.freeze({ wire: true });

export function encodeScan(s) {
  const b = new Uint8Array(SCAN_SIZE).fill(SA.NONE);
  if (s.wire) {
    b[4] = FLAG.WIRE;
    return b;
  }
  b[0] = s.addr.length;
  b[1] = s.hold.length;
  b[2] = s.inputs.length;
  b[3] = s.numSteps;
  b[4] = s.flags;
  b[5] = s.settleUs;
  b[6] = s.stepUs;
  b[7] = s.holdLevel;
  s.addr.forEach((p, i) => (b[8 + i] = p));
  s.hold.forEach((p, i) => (b[24 + i] = p));
  b[28] = s.clock;
  b[29] = s.reset;
  b[30] = s.data;
  b[31] = s.latch;
  s.inputs.forEach((c, i) => (b[32 + i] = c));
  return b;
}

export function decodeScan(b) {
  if (b[4] === FLAG.WIRE) return { ...WIRE_SCAN, flags: FLAG.WIRE };
  return {
    numSteps: b[3], flags: b[4], settleUs: b[5], stepUs: b[6], holdLevel: b[7],
    addr: [...b.slice(8, 8 + b[0])], hold: [...b.slice(24, 24 + b[1])],
    clock: b[28], reset: b[29], data: b[30], latch: b[31], inputs: [...b.slice(32, 32 + b[2])],
  };
}

export const addrStates = (s) => (!s.addr.length ? 1 : s.flags & FLAG.ONE_HOT ? s.addr.length : 1 << s.addr.length);
export const siteCount = (s) => s.numSteps * addrStates(s) * s.inputs.length;

// Sites in the order the firmware walks a plan (the order of SCAN values)
export function planSites(s) {
  const out = [];
  for (let st = 0; st < s.numSteps; st++)
    for (let a = 0; a < addrStates(s); a++)
      for (let i = 0; i < s.inputs.length; i++) out.push(site(st, a, i));
  return out;
}

// b: { name, numKeys, usbPort, keys:{esc,caps,a,d,w,s}, travel, stockVid, stockPid,
//      scan, keySite[], keymap[2][], keyPos[][3] }
export function encodeBlock(b) {
  const out = new Uint8Array(BLOCK_SIZE);
  const dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode("SOULAT32"), O.magic);
  dv.setUint16(O.size, BLOCK_SIZE, true);
  out[O.version] = SA.VERSION;
  out[O.numKeys] = b.numKeys;
  out[O.usbPort] = b.usbPort ?? USB_PORT.UNKNOWN;
  const k = b.keys || {};
  out[O.esc] = k.esc ?? SA.NONE;
  out[O.caps] = k.caps ?? SA.NONE;
  out[O.a] = k.a ?? SA.NONE;
  out[O.d] = k.d ?? SA.NONE;
  out[O.w] = k.w ?? SA.NONE;
  out[O.s] = k.s ?? SA.NONE;
  dv.setUint16(O.travel, b.travel || 0, true);
  dv.setUint16(O.stockVid, b.stockVid || 0, true);
  dv.setUint16(O.stockPid, b.stockPid || 0, true);
  out.set(encodeScan(b.scan), O.scan);
  for (let i = 0; i < SA.MAX_KEYS; i++)
    dv.setUint16(O.keySite + i * 2, i < b.numKeys ? b.keySite[i] : SA.SITE_NONE, true);
  for (let l = 0; l < SA.LAYERS; l++)
    for (let i = 0; i < SA.MAX_KEYS; i++) out[O.keymap + l * SA.MAX_KEYS + i] = (i < b.numKeys && b.keymap[l]?.[i]) || 0;
  for (let i = 0; i < b.numKeys; i++) {
    const p = b.keyPos?.[i] || [0, 4, 0];
    out.set(p.map((v) => v & 255), O.keyPos + i * 3);
  }
  const name = new TextEncoder().encode(String(b.name || "Keyboard").slice(0, 31));
  out.set(name.slice(0, 31), O.name);
  dv.setUint32(O.check, fnv1a(out, O.check), true);
  return out;
}

export function decodeBlock(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < BLOCK_SIZE || new TextDecoder().decode(b.slice(0, 8)) !== "SOULAT32") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = b[O.numKeys];
  const nameEnd = b.indexOf(0, O.name);
  return {
    numKeys: n, usbPort: b[O.usbPort],
    keys: { esc: b[O.esc], caps: b[O.caps], a: b[O.a], d: b[O.d], w: b[O.w], s: b[O.s] },
    travel: dv.getUint16(O.travel, true), stockVid: dv.getUint16(O.stockVid, true), stockPid: dv.getUint16(O.stockPid, true),
    scan: decodeScan(b.slice(O.scan, O.scan + SCAN_SIZE)),
    keySite: [...Array(n)].map((_, i) => dv.getUint16(O.keySite + i * 2, true)),
    keymap: [0, 1].map((l) => [...b.slice(O.keymap + l * SA.MAX_KEYS, O.keymap + l * SA.MAX_KEYS + n)]),
    keyPos: [...Array(n)].map((_, i) => [...b.slice(O.keyPos + i * 3, O.keyPos + i * 3 + 3)]),
    name: new TextDecoder().decode(b.slice(O.name, nameEnd > 0 && nameEnd < O.name + 32 ? nameEnd : O.name + 32)),
    checkOk: dv.getUint32(O.check, true) === fnv1a(b, O.check),
  };
}
