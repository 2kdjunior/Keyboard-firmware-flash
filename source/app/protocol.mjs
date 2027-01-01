// Soul 68 HE control app: the keyboard's raw HID protocol (64-byte reports
// on usage page 0xFFAB). libhmk commands 0-0xF0 plus the Soul commands
// 0xC0-0xD6, 0xB0-0xB2, 0xB5 and 0xBB (docs/PROTOCOL.md). No browser APIs here, so the tests can run it
// in Node against the pretend keyboard.

export const KP_APPLY_INTENT = 1, KP_APPLY_DEAD_ZONES = 2, KP_APPLY_ULTRA = 4;

export const CMD = {
  FIRMWARE_VERSION: 0, REBOOT: 1, BOOTLOADER: 2, FACTORY_RESET: 3, RECALIBRATE: 4, ANALOG_INFO: 5,
  GET_PROFILE: 8, GET_OPTIONS: 9, SET_OPTIONS: 10, RESET_PROFILE: 11, DUPLICATE_PROFILE: 12, GET_SERIAL: 14,
  GET_KEYMAP: 128, SET_KEYMAP: 129, GET_ACTUATION_MAP: 130, SET_ACTUATION_MAP: 131,
  GET_ADVANCED_KEYS: 132, SET_ADVANCED_KEYS: 133, GET_TICK_RATE: 134, SET_TICK_RATE: 135,
  GET_GAMEPAD_BUTTONS: 136, SET_GAMEPAD_BUTTONS: 137, GET_GAMEPAD_OPTIONS: 138, SET_GAMEPAD_OPTIONS: 139,
  GET_MACROS: 140, SET_MACROS: 141,
  // lighting (fw/src/rgb.c; refused by builds without lights)
  GET_RGB: 0xE0, SET_RGB: 0xE1, GET_RGB_KEY_COLORS: 0xE2, SET_RGB_KEY_COLORS: 0xE3,
  GET_RGB_CAPS: 0xE7, SET_RGB_CAPS: 0xE8, GET_RGB_LAYER: 0xEB, SET_RGB_LAYER: 0xEC,
  GET_RGB_IDLE: 0xEF, SET_RGB_IDLE: 0xF0,
  SOUL_INFO: 0xC0, SOUL_GET_KEYS: 0xC1, SOUL_SET_KEYS: 0xC2, KEY_PRINT: 0xC3,
  KP_STATS: 0xC4, KP_SUGGEST: 0xC5, KP_APPLY: 0xC6, PAIRS: 0xC7, SOUL_RESET: 0xC8,
  APPLY_SOCD: 0xC9, LIVE: 0xCA, SOCD_STATE: 0xCB, SOCD_SET: 0xCC, SOCD_LIST: 0xCD,
  BOARD: 0xCE, LP_GET: 0xCF, LP_SET: 0xD0, LP_RESET: 0xD1, QSTOP: 0xD2, UNFIRED: 0xD3,
  MULTI: 0xD4, TOURNAMENT: 0xD5, // (2.07 to 2.13 only: tournoff.mjs)
  // 2.08
  KEY_STATS: 0xD6, SET_PROFILE: 0xB0, MISCLICK: 0xB1, NEIGHBOUR: 0xB2,
  // 2.10
  LEARN: 0xB5,
  // 2.11
  ECHO: 0xB8,
  PROOF: 0xB9,
  // 3.0
  KEYS: 0xBE,
  // Firmware 2.18 (Soul HE 4.0): what else the keys learned
  LP_MORE: 0xBB,
  // 4.0: Rapid Trigger + (what each key has learned, forget, the options)
  RTP: 0xBF,
};
// libhmk advanced keys (12 bytes each: layer, key, type, then the type's data)
export const AK = { NONE: 0, NULL_BIND: 1, DKS: 2, TAP_HOLD: 3, TOGGLE: 4, MACRO: 5, TAP_DANCE: 6 };
export const AK_SIZE = 12;
// libhmk macro nodes (4 bytes each: keycode, action 3 bits + delay 13 bits, next)
export const MACRO_NODE_SIZE = 4, NUM_MACRO_NODES = 128, NUM_AK = 32;
// Gamepad options: 4 curve points (8 bytes) and the option bits
export const GAMEPAD_OPTIONS_SIZE = 9;
// Tap-hold and toggle (libhmk tap_hold_t / toggle_t, fw/include/common.h):
// [layer, key, type, tap, hold, term lo, term hi, hold on other key press]
// and [layer, key, type, keycode, term lo, term hi]
export function encodeTapHold({ layer = 0, key, tap, hold, termMs = 200, holdOnOther = false }) {
  const b = new Uint8Array(AK_SIZE), t = Math.max(0, Math.min(65535, Math.round(termMs)));
  b.set([layer, key, AK.TAP_HOLD, tap, hold, t & 255, t >> 8, holdOnOther ? 1 : 0]);
  return b;
}
export function encodeToggle({ layer = 0, key, keycode, termMs = 200 }) {
  const b = new Uint8Array(AK_SIZE), t = Math.max(0, Math.min(65535, Math.round(termMs)));
  b.set([layer, key, AK.TOGGLE, keycode, t & 255, t >> 8]);
  return b;
}
// A macro key starts at node `head`; a tap dance has a node per action (255 =
// none): tap, hold, double tap, tap then hold (tap_dance_t)
export const NO_NODE = 255;
export function encodeMacro({ layer = 0, key, head }) {
  const b = new Uint8Array(AK_SIZE);
  b.set([layer, key, AK.MACRO, head]);
  return b;
}
export function encodeTapDance({ layer = 0, key, tap = NO_NODE, hold = NO_NODE, double = NO_NODE, tapHold = NO_NODE, termMs = 200 }) {
  const b = new Uint8Array(AK_SIZE), t = Math.max(0, Math.min(65535, Math.round(termMs)));
  b.set([layer, key, AK.TAP_DANCE, tap, hold, double, tapHold, t & 255, t >> 8]);
  return b;
}
export const MACRO = { NONE: 0, PRESS: 1, TAP: 2, RELEASE: 3 };
export const MACRO_DELAY_MAX = 8191; // 13 bits, ms
export function encodeNode({ keycode, action, delayMs = 0, next = NO_NODE }) {
  const v = action | (Math.max(0, Math.min(MACRO_DELAY_MAX, Math.round(delayMs))) << 3);
  return [keycode, v & 255, v >> 8, next];
}
export function decodeNode(b, i) {
  const o = i * MACRO_NODE_SIZE, v = b[o + 1] | (b[o + 2] << 8);
  return { keycode: b[o], action: v & 7, delayMs: v >> 3, next: b[o + 3] };
}
// One advanced key as words the app uses (type-specific fields)
export function decodeAk(b) {
  const o = { layer: b[0], key: b[1], type: b[2] };
  if (b[2] === AK.TAP_HOLD) Object.assign(o, { tap: b[3], hold: b[4], termMs: b[5] | (b[6] << 8), holdOnOther: !!b[7] });
  else if (b[2] === AK.TOGGLE) Object.assign(o, { keycode: b[3], termMs: b[4] | (b[5] << 8) });
  else if (b[2] === AK.NULL_BIND) Object.assign(o, { other: b[3], behavior: b[4], bottom: b[5] });
  else if (b[2] === AK.MACRO) o.head = b[3];
  else if (b[2] === AK.TAP_DANCE) Object.assign(o, { tap: b[3], hold: b[4], double: b[5], tapHold: b[6], termMs: b[7] | (b[8] << 8) });
  else if (b[2] === AK.DKS) Object.assign(o, { keycodes: [...b.slice(3, 7)], bits: [...b.slice(7, 11)], bottom: b[11] });
  return o;
}
// Dynamic Keystroke actions (2 bits each, for press / bottom-out / release
// from bottom-out / release)
export const DKS = { NONE: 0, PRESS: 1, RELEASE: 2, TAP: 3 };
export const dksBits = (press, bottom, fromBottom, release) => press | (bottom << 2) | (fromBottom << 4) | (release << 6);
// (RTP: Rapid Trigger +, Soul 4.0; older firmware drops the bit)
export const FLAG = { INTENT: 1, PRINT: 2, ULTRA: 4, RTP: 8 };
export const SOCD = { NONE: 0, LAST: 1, DEEPER: 2, FIRST: 3, SECOND: 4, NEUTRAL: 5, OTHER: 6, UNKNOWN: 255 };
// Results of socdSet
export const SOCD_RESULT = { OK: 0, IN_OTHER_PAIR: 1, IN_OTHER_AK: 2, NO_SLOT: 3, BAD: 4 };
export const USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };
// libhmk's saved options, one bit each (fw/include/eeconfig.h
// eeconfig_options_t; app/tests/winlock_check.mjs reads the bit order from
// there). GUI_LOCK: the Windows keys send nothing (hid.c), for the whole
// keyboard, every profile; the SP_GUI_LOCK key (Fn + Win) flips it too.
export const OPT = { XINPUT: 1 << 0, HIGH_POLL: 1 << 2, WASD_SWAP: 1 << 3, GUI_LOCK: 1 << 4, NKRO_OFF: 1 << 5, MAC: 1 << 6,
  // 3.1 (statuslights.mjs): the two lights are stored as "off", the mode is 2 bits
  CAPS_LIGHT_OFF: 1 << 7, LAYER_LIGHT_OFF: 1 << 8, LAYER_MODE: 3 << 9, SHIFT_CAPS_WORD: 1 << 11 };
// The saved options with one bit set or cleared, every other bit kept
export const withOption = (raw, bit, on) => (on ? raw | bit : raw & ~bit) & 0xffff;

// Travel units (0-255) <-> millimetres, for a given full travel
export const toMm = (units, travelUm) => (units * travelUm) / 255 / 1000;
export const toUnits = (mm, travelUm) =>
  Math.max(0, Math.min(255, Math.round((mm * 1000 * 255) / travelUm)));

// 0xB5 read / set reply (2.10)
export function learnReply(r) {
  const n = Math.min(r[6], 8), trim = [];
  for (let p = 0; p < n; p++) trim.push((r[8 + p] << 24) >> 24);
  // onboard (2.25): this build has the actuation and Rapid Trigger keys.
  // adjusts (firmware 2.18): this build can let every key adjust itself, and
  // adjustOn is the bit per profile where it does. Byte 20 is only read from
  // a build that says so: older firmware leaves there what its last answer had.
  const adjusts = !!(r[7] & 2);
  return { on: r[1], locked: r[2], current: r[3], frozen: !!r[4], menu: !!r[5], profiles: n, trim, onboard: !!(r[7] & 1),
    adjusts, adjustOn: adjusts ? r[20] : 0 };
}

// 0xBB (firmware 2.18): what else each key learned, and what it plays with in
// the current profile. 9 bytes a key, up to 6 keys an answer.
export const LP_MORE_SIZE = 9, LP_MORE_KEYS = 6;
// One key, in the words the page uses. Distances are travel units (255 = the
// full travel), speeds units/ms.
//   letGoLearned: added to the key's own let-go distance (negative: finer)
//   letGo: the let-go distance it plays with now (Rapid Trigger's, or its
//     lift; 0 = it has none)
//   slow: where a slow press fires now (0 = the key does not learn in this profile)
//   depth: how deep a clean press usually goes (0 = not known yet)
//   careful: per kind 0-3, a step lower after 32 / 128 / 512 / 2048 clean presses
//   seen: what the key did that was no press: the fastest movement that did
//     not fire, the deepest one, the most a pressed key rose and came back
//   trial: that kind is on trial after a step lower
//   plain: it learns as a key without early presses (its one point, its let-go)
//   lift: letGo is the key's lift (it has no Rapid Trigger), which lets go one
//     unit sooner than what it learned
//   over: how strict it is (speed) or its slow press point is over where the
//     key starts, and comes back a step every 256 clean presses
// letGo, slow, plain and lift are for the profile the keyboard is on
// (decodeLearned's current); the rest is the key's, whatever the profile.
export function decodeLearnedKey(b, o = 0) {
  const c = b[o + 4], f = b[o + 8];
  return {
    letGoLearned: (b[o] << 24) >> 24, letGo: b[o + 1], slow: b[o + 2], depth: b[o + 3],
    careful: { speed: c & 3, slow: (c >> 2) & 3, letGo: (c >> 4) & 3 },
    seen: { speed: b[o + 5], deep: b[o + 6], bounce: b[o + 7] },
    trial: { speed: !!(f & 1), slow: !!(f & 2), letGo: !!(f & 4) },
    plain: !!(f & 8), lift: !!(f & 16),
    over: { speed: !!(f & 32), slow: !!(f & 64) },
  };
}
export function encodeLearnedKey(k) {
  const c = k.careful || {}, s = k.seen || {}, t = k.trial || {}, v = k.over || {};
  return [(k.letGoLearned || 0) & 255, k.letGo || 0, k.slow || 0, k.depth || 0,
    ((c.speed || 0) & 3) | (((c.slow || 0) & 3) << 2) | (((c.letGo || 0) & 3) << 4),
    s.speed || 0, s.deep || 0, s.bounce || 0,
    (t.speed ? 1 : 0) | (t.slow ? 2 : 0) | (t.letGo ? 4 : 0) | (k.plain ? 8 : 0) | (k.lift ? 16 : 0) | (v.speed ? 32 : 0) | (v.slow ? 64 : 0)];
}
// One answer: { layout (1 = the one above), bits (per profile: every key
// adjusts itself), current (the profile the keyboard is on: byte 58), kept
// (byte 59: these values survive unplugging; false on the two keyboards whose
// settings space has no room for them), keys }
export const LP_MORE_CURRENT = 58, LP_MORE_KEPT = 59;
export function decodeLearned(r) {
  const keys = [];
  for (let i = 0; i < Math.min(r[3], LP_MORE_KEYS); i++) keys.push(decodeLearnedKey(r, 4 + i * LP_MORE_SIZE));
  return { layout: r[1], bits: r[2], current: r[LP_MORE_CURRENT], kept: r[LP_MORE_KEPT] === 1, keys };
}
// The answer itself (the pretend keyboards and the tests): up to 6 keys
export function encodeLearned({ bits = 0, current = 0, kept = true, keys = [] }) {
  const r = new Uint8Array(64), list = keys.slice(0, LP_MORE_KEYS);
  r.set([CMD.LP_MORE, 1, bits & 255, list.length]);
  list.forEach((k, i) => r.set(encodeLearnedKey(k), 4 + i * LP_MORE_SIZE));
  r[LP_MORE_CURRENT] = current;
  r[LP_MORE_KEPT] = kept ? 1 : 0;
  return r;
}

// 0xB8 reply (2.11)
function echoReply(r) {
  const u32 = (o) => (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0;
  return {
    bits: r[1], caught: u32(2), passed: u32(6), retries: r[10] | (r[11] << 8),
    positions: r[12] === 1, depth: r[13], changed: r[14], windowMs: r[15], lagMs: r[16],
  };
}

// 0xB9 reply (2.11)
function proofReply(r) {
  const u32 = (o) => (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0;
  return {
    trialFloor: r[1], fires: u32(2), refused: u32(6), marked: u32(10), markedRefused: u32(14),
    floorUnits: r[18] || r[20], floorBits: r[19], defaultFloor: r[20],
  };
}

export class Keyboard {
  // transport: async (Uint8Array(64)) => Uint8Array(64)
  constructor(transport, numKeys = 68) {
    this.tx = transport;
    this.n = numKeys;
    this.queue = Promise.resolve();
  }

  // One command; resolves with the 64-byte reply, throws when refused
  cmd(id, ...args) {
    const run = async () => {
      const out = new Uint8Array(64);
      out[0] = id;
      let i = 1;
      for (const a of args) {
        if (a instanceof Uint8Array || Array.isArray(a)) for (const b of a) out[i++] = b & 255;
        else out[i++] = a & 255;
      }
      const r = await this.tx(out);
      if (r[0] === 0xff) throw new Error(`The keyboard refused command 0x${id.toString(16)}`);
      if (r[0] !== id) throw new Error("The keyboard did not answer");   // (the answer to another command)
      return r;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async firmwareVersion() {
    const r = await this.cmd(CMD.FIRMWARE_VERSION);
    return r[1] | (r[2] << 8);
  }

  // The chip's own unique ID as hex text (libhmk GET_SERIAL; app/kbid.mjs)
  async serial() {
    const r = await this.cmd(CMD.GET_SERIAL);
    let t = "";
    for (let i = 1; i < 33 && r[i]; i++) t += String.fromCharCode(r[i]);
    return t;
  }
  // libhmk's saved options (16 bits: XInput, polling rate, ...; app/polling.mjs)
  async options() {
    const r = await this.cmd(CMD.GET_OPTIONS);
    return r[1] | (r[2] << 8);
  }
  async setOptions(raw) { await this.cmd(CMD.SET_OPTIONS, raw & 255, (raw >> 8) & 255); }
  // Windows key lock (2.25, app/winlock.mjs): read the options, change that
  // one bit, write, read back. The polling bits stay as they are, so the
  // keyboard does not reconnect (commands.c). Answers the lock as it is now.
  async winLock() { return !!((await this.options()) & OPT.GUI_LOCK); }
  async setWinLock(on) {
    const raw = await this.options();
    const want = withOption(raw, OPT.GUI_LOCK, on);
    if (want !== raw) await this.setOptions(want);
    return this.winLock();
  }

  // The bits of `mask` become `bits`, every other bit kept (read, change, write)
  async setOptionBits(mask, bits) {
    const raw = await this.options();
    const want = ((raw & ~mask) | (bits & mask)) & 0xffff;
    if (want !== raw) await this.setOptions(want);
  }

  async soulInfo() {
    // No Soul empties its answer first: what this version doesn't write is what
    // the last answer left there, and could pass for a newer version or another
    // keyboard. The chip ID right before it leaves text in 1-24 (0-9, A-F: 48
    // and up) and 0 in 25-32 (or more text), none of which is an answer here;
    // the settings version says it too (2: 2.06, 3: 2.07, 4: 2.08)
    this.cmd(CMD.GET_SERIAL).catch(() => {});
    const r = await this.cmd(CMD.SOUL_INFO);
    const td = new TextDecoder(), v = this.format = r[5];
    if (v < 3 || r[24] >= 48) r[24] = 0;
    if (v < 3) r[22] = r[23] = 0;
    if (v < 2) r[21] = 0;
    return {
      magic: td.decode(r.slice(1, 5)), version: r[5], numKeys: r[6], numProfiles: r[7],
      numPairs: r[8], recording: !!r[9],
      recordSeconds: r[10] | (r[11] << 8) | (r[12] << 16) | (r[13] << 24),
      bumpTrips: r[14] | (r[15] << 8), bumpActive: !!r[16], ultraPoint: r[17],
      travelUm: r[18] | (r[19] << 8),
      boardBlock: r[20] === 1, // Soul V1 build: keys come from the board block (boardBlock())
      at32: r[20] === 2, // Soul AT32 build: wiring from the key finder (at32finder.mjs)
      // 2.06: Lowest point mode, Quick Stop, Multi-tap, unfired strokes
      gameKeys: r[21] === 1,
      // 2.07; byte 23: Tournament mode flags of firmware 2.07 to 2.13, which
      // the program only switches off (tournoff.mjs)
      v207: r[22] === 1, tournamentFlags: r[23],
      // 2.08: set profile, misclick key, neighbour guard, key stats
      v208: r[24] >= 1,
      v209: r[24] >= 2,
      v210: r[24] >= 3,
      // 2.11: Echo Guard (0xB8), when byte 27 says this build has it
      v211: r[24] >= 4,
      v212: r[24] >= 5,
      v213: r[24] >= 6,
      v214: r[24] >= 7,
      v217: r[24] >= 10,  // the quicker early press (settingscost.mjs), a change of profile without a light (0xB0)
      // The version itself from 2.08 on (tools/fwversions.py)
      soul: r[24] ? `2.${String(r[24] + 7).padStart(2, "0")}` : v < 2 && r[20] < 2 ? "2.05" : null,   // (2.04 and older leave a letter of the chip ID in 20)
      echoGuard: r[24] >= 4 && r[27] === 1,
      // 2.11: the Proof Recorder (0xB9) and the depth floor, byte 28
      proof: r[24] >= 4 && r[28] === 1,
      // 3.0: the switch type can be picked (0xBD, switchpick.mjs)
      switches: r[24] >= 8 && r[29] === 1,
      // 3.0: the small images say what they leave out (small.mjs LEFT), after
      // the letters "SL" (older firmware leaves old bytes there)
      leftOut: r[24] >= 7 && r[58] === 0x53 && r[59] === 0x4c ? r[60] : 0,
      // 4.0: Rapid Trigger + in this build (0xBF), and how many keys of a
      // profile can have it at once (8, or 2 where the chip has little memory).
      // Older firmware has 0 in both (the chip ID asked for above leaves 0 or
      // text there, never 1)
      rtPlus: r[30] === 1, rtPlusSlots: r[30] === 1 ? r[31] : 0,
      // a board with its own build: which one (5 = Soul Instant 68, instant.mjs)
      boardId: r[25],
    };
  }

  // The Soul V1 board block, whole (see app/boardpatch.mjs parseBlock)
  async boardBlock() {
    const parts = [];
    let size = 0, got = 0;
    do {
      const r = await this.cmd(CMD.BOARD, got & 255, got >> 8);
      size = r[1] | (r[2] << 8);
      if (!size || !r[3]) break;
      parts.push(r.slice(4, 4 + r[3]));
      got += r[3];
    } while (got < size);
    if (!size) return null;
    const out = new Uint8Array(size);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // Lowest point mode: on per profile (bits) + what each key learned
  async lowest() {
    const keys = [];
    let bits = 0, current = 0;
    for (let off = 0; off < this.n; off += 8) {
      const r = await this.cmd(CMD.LP_GET, off);
      bits = r[1]; current = r[2];
      if (this.format < 4) r[60] = r[61] = r[62] = 0;   // (2.06 and 2.07 don't write them)
      for (let i = 0; i < r[3]; i++) {
        const o = 4 + i * 7;
        // 2.08: [60] confirms for 1 ms or longer, [61] 1.5 ms, [62] a reach key (starts stricter: limit 8)
        keys.push({ speed: r[o], firm: r[o + 1], rest: r[o + 2], presses: r[o + 3] | (r[o + 4] << 8), misclicks: r[o + 5] | (r[o + 6] << 8),
          confirmMs: r[61] >> i & 1 ? 1.5 : r[60] >> i & 1 ? 1 : 0.5, reach: !!(r[62] >> i & 1) });
      }
    }
    return { bits, current, keys };
  }
  async setLowest(profile, on) { return (await this.cmd(CMD.LP_SET, profile, on ? 1 : 0))[1]; }
  async resetLowest(key = 255) { await this.cmd(CMD.LP_RESET, key); }

  // Quick Stop: bit per Key Print pair slot, tap length in ms
  async quickStop(profile) {
    const r = await this.cmd(CMD.QSTOP, profile, 0);
    return { mask: r[1], ms: r[2], count: r[3] | (r[4] << 8) };
  }
  async setQuickStop(profile, mask, ms) {
    const r = await this.cmd(CMD.QSTOP, profile, 1, mask, ms);
    return { mask: r[1], ms: r[2], count: r[3] | (r[4] << 8) };
  }

  // 2.08: make a profile the active one (as the profile key does)
  async setProfile(p) { return (await this.cmd(CMD.SET_PROFILE, p))[1]; }

  // 2.08: mark a key's last early press as a misclick (255 = the last key
  // that fired early). Returns the key made stricter, or null for none.
  async misclick(key = 255) {
    const k = (await this.cmd(CMD.MISCLICK, key))[1];
    return k === 255 ? null : k;
  }

  // 2.10: live learning from the keyboard (lock and trim per profile). Older
  // firmware refuses 0xB5. on / locked: bit per profile; trim: -4 (looser)
  // .. +4 (stricter) per profile; frozen: nothing is learned now (locked);
  // menu: this build has the keyboard-only controls
  async learn() { return learnReply(await this.cmd(CMD.LEARN, 0)); }
  async setLearn(profile, locked, trim) { return learnReply(await this.cmd(CMD.LEARN, 1, profile, locked ? 1 : 0, trim & 255)); }
  // As the Missed-it key: the last key that should have fired goes one step
  // looser. Returns { key, step }, or null for none.
  async missed() {
    const r = await this.cmd(CMD.LEARN, 2);
    return r[1] === 255 ? null : { key: r[1], step: r[2] };
  }
  // Firmware 2.18: every key adjusts itself in that profile, or not. Answers
  // as learn(). Lock and trim stay as they are (and setLearn leaves this
  // switch as it is). Refused by older firmware.
  async setAdjust(profile, on) { return learnReply(await this.cmd(CMD.LEARN, 3, profile, on ? 1 : 0)); }
  // Firmware 2.18: what else every key learned (decodeLearnedKey), the bit
  // per profile where every key adjusts itself, and the profile the keyboard
  // is on (what a key plays with is for that one). Older firmware, and a
  // build without Lowest point mode, refuses 0xBB. null: an answer laid out
  // another way than this program knows.
  async lowestMore() {
    const keys = [];
    let bits = 0, current = 0, kept = true;
    for (let off = 0; off < this.n;) {
      const a = decodeLearned(await this.cmd(CMD.LP_MORE, off));
      if (a.layout !== 1) return null;
      bits = a.bits; current = a.current; kept = a.kept;
      const part = a.keys.slice(0, this.n - off);
      if (!part.length) break;
      keys.push(...part);
      off += part.length;
    }
    return { bits, current, kept, keys };
  }

  // 2.08: neighbour guard (a key can't fire early while a neighbour is going
  // down hard), per profile. Returns the bit per profile where it is on.
  async neighbourGuard() { return (await this.cmd(CMD.NEIGHBOUR, 0, 0, 0))[1]; }
  async setNeighbourGuard(profile, on) { return (await this.cmd(CMD.NEIGHBOUR, profile, 1, on ? 1 : 0))[1]; }

  // 2.11: Echo Guard (a key a neighbouring finger only dragged along must go
  // deeper before it fires), per profile, and what it has done since the
  // keyboard was plugged in.
  async echoGuard() { return echoReply(await this.cmd(CMD.ECHO, 0, 0, 0)); }
  async setEchoGuard(profile, on) { return echoReply(await this.cmd(CMD.ECHO, profile, 1, on ? 1 : 0)); }
  // Forget what the misclick and missed-it keys taught it (every key back to
  // the default depth)
  // 2.11: the Proof Recorder. The keyboard judges every press by a stricter
  // trial rule (no early fire shallower than the trial floor) without
  // changing anything, and counts what the misclick key marked.
  async proof() { return proofReply(await this.cmd(CMD.PROOF, 0)); }
  async setTrialFloor(units) { return proofReply(await this.cmd(CMD.PROOF, 1, units)); }
  async resetProof() { return proofReply(await this.cmd(CMD.PROOF, 2)); }
  // The depth floor itself, per profile (saved); units 0 = the default
  async setDepthFloor(profile, on, units = 0) { return proofReply(await this.cmd(CMD.PROOF, 3, profile, on ? 1 : 0, units)); }
  async forgetEcho() { return echoReply(await this.cmd(CMD.ECHO, 0, 2, 0)); }

  // 2.08: per-key sensor numbers. rest and bottom are ADC counts; pp, sd
  // and deepest are from the idle measurement since the last resetKeyStats()
  // (peak-to-peak counts, standard deviation in counts, deepest travel 0-255
  // seen while the key was not pressed).
  async keyStats() {
    const all = [];
    for (let off = 0; off < this.n;) {
      const r = await this.cmd(CMD.KEY_STATS, 0, off);
      const n = Math.min(r[1], 7, this.n - off);
      if (!n) break;
      for (let i = 0; i < n; i++) {
        const b = r.subarray(2 + i * 8);
        all.push({ rest: b[0] | (b[1] << 8), bottom: b[2] | (b[3] << 8), pp: b[4], sd: b[5] / 10, deepest: b[6] });
      }
      off += n;
    }
    return all;
  }
  async resetKeyStats() { await this.cmd(CMD.KEY_STATS, 1); }
  // Ends the bottom capture resetKeyStats() started and puts every key's old
  // bottom back (2.17 and newer; true too when none was going on). false: this
  // firmware can't, the capture runs out by itself.
  async stopBottomCapture() { try { await this.cmd(CMD.KEY_STATS, 2); return true; } catch { return false; } }

  // libhmk ANALOG_INFO (command 5, every Soul build): each key's filtered
  // ADC reading now and its travel 0-255, 21 keys a reply. Reads only.
  // first, count: only these keys (one answer for up to 21; pressurecheck.mjs
  // reads one key many times a second)
  async analogInfo(first = 0, count = this.n - first) {
    const all = [], end = Math.min(this.n, first + count);
    for (let off = first; off < end; off += 21) {
      const r = await this.cmd(CMD.ANALOG_INFO, off);
      for (let i = 0; i < Math.min(21, end - off); i++) {
        const b = 1 + i * 3;
        all.push({ adc: r[b] | (r[b + 1] << 8), distance: r[b + 2] });
      }
    }
    return all;
  }

  // Multi-tap: up to 4 x {key, count, gapMs}
  async multiTap(profile) {
    const r = await this.cmd(CMD.MULTI, profile, 0);
    const out = [];
    for (let i = 0; i < 4; i++) if (r[1 + i * 3] !== 255) out.push({ key: r[1 + i * 3], count: r[2 + i * 3], gapMs: r[3 + i * 3] });
    return out;
  }
  async setMultiTap(profile, list) {
    const b = [];
    for (let i = 0; i < 4; i++) { const m = list[i]; b.push(...(m ? [m.key, m.count, m.gapMs] : [255, 0, 0])); }
    await this.cmd(CMD.MULTI, profile, 1, b);
    return this.multiTap(profile);
  }

  // Key Print: strokes that never fired, per key {count, deepest, average}
  async unfired() {
    const out = [];
    for (let off = 0; off < this.n; off += 15) {
      const r = await this.cmd(CMD.UNFIRED, off);
      for (let i = 0; i < Math.min(15, this.n - off); i++) {
        const o = 1 + i * 4;
        out.push({ count: r[o] | (r[o + 1] << 8), deepest: r[o + 2], average: r[o + 3] });
      }
    }
    return out;
  }

  // 3.0: what this build's keys can do. 0: an older one (it refuses): a macro
  // stops when its key is let go
  async keysVersion() { try { return (await this.cmd(CMD.KEYS))[1]; } catch { return 0; } }

  // libhmk advanced keys of a profile, raw (12 bytes each)
  async advancedKeys(profile, count = 32) {
    const size = count * AK_SIZE, out = new Uint8Array(size);
    for (let off = 0; off < size;) {
      const r = await this.cmd(CMD.GET_ADVANCED_KEYS, profile, off & 255, off >> 8);
      const n = Math.min(r[1], size - off);
      if (!n) break;
      out.set(r.slice(2, 2 + n), off);
      off += n;
    }
    return [...Array(count).keys()].map((i) => out.slice(i * AK_SIZE, (i + 1) * AK_SIZE));
  }
  async setAdvancedKey(profile, index, bytes) {
    const off = index * AK_SIZE;
    await this.cmd(CMD.SET_ADVANCED_KEYS, profile, off & 255, off >> 8, AK_SIZE, bytes);
  }

  async profile() { return (await this.cmd(CMD.GET_PROFILE))[1]; }

  // libhmk macro nodes of a profile, raw (4 bytes each)
  async macros(profile, count = NUM_MACRO_NODES) {
    const size = count * MACRO_NODE_SIZE, out = new Uint8Array(size);
    for (let off = 0; off < size;) {
      const r = await this.cmd(CMD.GET_MACROS, profile, off & 255, off >> 8);
      const n = Math.min(r[1], size - off);
      if (!n) break;
      out.set(r.slice(2, 2 + n), off);
      off += n;
    }
    return out;
  }
  // Write the macro nodes from node `first` on, whole nodes per packet (14 = 56 bytes)
  async setMacros(profile, bytes, first = 0) {
    const step = 14 * MACRO_NODE_SIZE;
    for (let i = 0; i < bytes.length; i += step) {
      const part = bytes.slice(i, i + step), off = first * MACRO_NODE_SIZE + i;
      await this.cmd(CMD.SET_MACROS, profile, off & 255, off >> 8, part.length, part);
    }
  }
  // Tick rate (libhmk: how often tap-hold and the like are timed), per profile
  async tickRate(profile) { return (await this.cmd(CMD.GET_TICK_RATE, profile))[1]; }
  async setTickRate(profile, v) { await this.cmd(CMD.SET_TICK_RATE, profile, v); }
  // XInput gamepad: a button per key (0 = none, up to 25) and the options
  async gamepadButtons(profile) {
    const all = [];
    for (let off = 0; off < this.n; off += 63) {
      const r = await this.cmd(CMD.GET_GAMEPAD_BUTTONS, profile, off);
      all.push(...r.slice(1, 1 + Math.min(63, this.n - off)));
    }
    return all;
  }
  async setGamepadButtons(profile, list) {
    for (let i = 0; i < list.length; i += 60) {
      const part = list.slice(i, i + 60);
      await this.cmd(CMD.SET_GAMEPAD_BUTTONS, profile, i, part.length, part);
    }
  }
  async gamepadOptions(profile) { return [...(await this.cmd(CMD.GET_GAMEPAD_OPTIONS, profile)).slice(1, 1 + GAMEPAD_OPTIONS_SIZE)]; }
  async setGamepadOptions(profile, bytes) { await this.cmd(CMD.SET_GAMEPAD_OPTIONS, profile, bytes.slice(0, GAMEPAD_OPTIONS_SIZE)); }
  // libhmk: profile `dst` becomes a copy of `src` (Soul builds copy their own tables too)
  async duplicateProfile(dst, src) { await this.cmd(CMD.DUPLICATE_PROFILE, dst, src); }

  // libhmk actuation map: 4 bytes per key (point, rt down, rt up, continuous)
  async actuations(profile) {
    const all = [];
    for (let off = 0; off < this.n; off += 15) {
      const r = await this.cmd(CMD.GET_ACTUATION_MAP, profile, off);
      for (let i = 0; i < Math.min(15, this.n - off); i++) {
        const b = r.subarray(1 + i * 4);
        all.push({ point: b[0], rtDown: b[1], rtUp: b[2], continuous: !!b[3] });
      }
    }
    return all;
  }

  async setActuations(profile, offset, list) {
    for (let i = 0; i < list.length; i += 15) {
      const part = list.slice(i, i + 15);
      const bytes = part.flatMap((a) => [a.point, a.rtDown, a.rtUp, a.continuous ? 1 : 0]);
      await this.cmd(CMD.SET_ACTUATION_MAP, profile, offset + i, part.length, bytes);
    }
  }

  // Soul per-key settings: 6 bytes per key
  async soulKeys(profile) {
    const all = [];
    for (let off = 0; off < this.n; off += 10) {
      const r = await this.cmd(CMD.SOUL_GET_KEYS, profile, off);
      for (let i = 0; i < Math.min(10, this.n - off); i++) all.push(decodeSoulKey(r.subarray(1 + i * 6)));
    }
    return all;
  }

  async setSoulKeys(profile, offset, list) {
    for (let i = 0; i < list.length; i += 10) {
      const part = list.slice(i, i + 10);
      await this.cmd(CMD.SOUL_SET_KEYS, profile, offset + i, part.length, part.flatMap(encodeSoulKey));
    }
  }

  // Rapid Trigger + (4.0, command 0xBF; older firmware refuses it). One
  // answer: how many keys can have it at once, the options (RTP_OPT), whether
  // the pressure part also works on a stiff floor (hasStiff, 4.1), and up
  // to 3 rows from slot `first` on, each what one key has learned
  // (decodeRtpRow). Free slots are left out.
  async rtPlus(first = 0) { return rtpReply(await this.cmd(CMD.RTP, 0, first), first); }
  // Every slot (3 an answer)
  async rtPlusAll() {
    let a = await this.rtPlus(0);
    const rows = [...a.rows];
    for (let s = a.perPage; s < a.slots; s += a.perPage) { a = await this.rtPlus(s); rows.push(...a.rows); }
    return { slots: a.slots, options: a.options, floorOnly: a.floorOnly, hasStiff: a.hasStiff, rows };
  }
  // One key: { slots, options, floorOnly, hasStiff, row } with row null when
  // the key has no slot (not flagged, no Rapid Trigger + yet, or no room).
  // slot: where it was last time, so one answer is enough when it is still there
  async rtPlusKey(key, slot = -1) {
    let a = slot >= 0 ? await this.rtPlus(slot) : null, row = a?.rows.find((r) => r.key === key);
    if (!row) { a = await this.rtPlusAll(); row = a.rows.find((r) => r.key === key); }
    return { slots: a.slots, options: a.options, floorOnly: a.floorOnly, hasStiff: a.hasStiff, row: row || null };
  }
  // Forget what a key has learned (no key: every key). It starts learning again.
  async rtPlusForget(key = 255) { return rtpReply(await this.cmd(CMD.RTP, 1, key), 0); }
  // The options byte, saved on the keyboard (RTP_OPT; any other bit is
  // refused). Bit 7 is the keyboard's to say and never goes back to it: an
  // answer's `options` is without it, and it is taken off here once more
  async setRtPlusOptions(options) { return rtpReply(await this.cmd(CMD.RTP, 2, options & ~RTP_HAS_STIFF & 255), 0); }

  async keymap(profile, layer) {
    const all = [];
    for (let off = 0; off < this.n; off += 63) {
      const r = await this.cmd(CMD.GET_KEYMAP, profile, layer, off);
      all.push(...r.slice(1, 1 + Math.min(63, this.n - off)));
    }
    return all;
  }

  async setKey(profile, layer, key, keycode) {
    await this.cmd(CMD.SET_KEYMAP, profile, layer, key, 1, keycode);
  }
  // A run of keys from key `offset` on (59 a command)
  async setKeys(profile, layer, offset, codes) {
    for (let i = 0; i < codes.length; i += 59) {
      const part = codes.slice(i, i + 59);
      await this.cmd(CMD.SET_KEYMAP, profile, layer, offset + i, part.length, part);
    }
  }

  async keyPrint(start) { return !!(await this.cmd(CMD.KEY_PRINT, start ? 1 : 0))[1]; }

  async kpStats() {
    const all = [];
    for (let off = 0; off < this.n; off += 6) {
      const r = await this.cmd(CMD.KP_STATS, off);
      for (let i = 0; i < Math.min(6, this.n - off); i++) {
        const b = r.subarray(1 + i * 10);
        all.push({
          strokes: b[0] | (b[1] << 8), depth: b[2], depthSd: b[3], downSpeed: b[4], upSpeed: b[5],
          restWobble: b[6], holdMs: b[7] * 4, intentFires: b[8], shallowFires: b[9],
        });
      }
    }
    return all;
  }

  async kpSuggestions() {
    const all = [];
    let size = 10, dz = true;
    if (this.format < 2) {
      // 2.03 sends 7 x 8 bytes, without the dead zones: bytes 9 and 10 of the
      // answer for the last key are then still the chip ID's
      const id = this.cmd(CMD.GET_SERIAL), r = await this.cmd(CMD.KP_SUGGEST, this.n - 1), s = await id;
      if (s[9] >= 48 && r[9] === s[9] && r[10] === s[10]) { size = 8; dz = false; }
    }
    for (let off = 0; off < this.n; off += 6) {
      const r = await this.cmd(CMD.KP_SUGGEST, off);
      for (let i = 0; i < Math.min(6, this.n - off); i++) {
        const b = r.subarray(1 + i * size, 1 + i * size + 10);
        all.push({
          ok: !!b[0], point: b[1], rtDown: b[2], rtUp: b[3], itSpeed: b[4], itPoint: b[5],
          itLift: b[6], ultraOk: !!(b[7] & 1), stricter: !!(b[7] & 2),
          topDz: dz ? b[8] : 0, bottomDz: dz ? b[9] : 0,
        });
      }
    }
    return all;
  }

  // Apply Key Print's suggestions on the board for these keys.
  // flags: KP_APPLY_INTENT turns Intent Trigger on, KP_APPLY_DEAD_ZONES writes
  // the suggested dead zones, KP_APPLY_ULTRA sets Ultra Click where Key Print
  // says it suits the key and clears it where it doesn't. true/false = old form.
  async kpApply(profile, keys, flags) {
    if (flags === true) flags = KP_APPLY_INTENT;
    if (!flags) flags = 0;
    // The command names keys 0 to 71; a bigger keyboard's other keys get the
    // same numbers written one by one, the way the firmware does it
    const bitmap = new Uint8Array(9), rest = keys.filter((k) => k >= 72 && k < this.n);
    for (const k of keys) if (k < 72) bitmap[k >> 3] |= 1 << (k & 7);
    let n = (await this.cmd(CMD.KP_APPLY, profile, bitmap, flags))[1];
    if (!rest.length) return n;
    const sug = await this.kpSuggestions(), act = await this.actuations(profile), soul = await this.soulKeys(profile);
    for (const k of rest) {
      const g = sug[k];
      if (!g.ok) continue;
      const s = { ...soul[k], itSpeed: g.itSpeed, itPoint: g.itPoint, itLift: g.itLift };
      if (flags & KP_APPLY_INTENT) s.intent = true;
      if (flags & KP_APPLY_DEAD_ZONES && g.topDz + g.bottomDz <= 200) Object.assign(s, { topDz: g.topDz, bottomDz: g.bottomDz });
      if (flags & KP_APPLY_ULTRA) s.ultra = g.ultraOk;
      await this.setActuations(profile, k, [{ ...act[k], point: g.point, rtDown: g.rtDown, rtUp: g.rtUp }]);
      await this.setSoulKeys(profile, k, [s]);
      n++;
    }
    return n;
  }

  async pairs(setTo) {
    const r = setTo
      ? await this.cmd(CMD.PAIRS, 1, setTo.flatMap((p) => (p ? [p[0], p[1]] : [255, 255])))
      : await this.cmd(CMD.PAIRS, 0);
    // Counter-strafe practice: the last change of direction per pair, in
    // bytes older firmware never wrote (it leaves them as its last reply had
    // them, so both marks [57] = 1 and [58] = 0xC7 must be there)
    const last = r[57] === 1 && r[58] === CMD.PAIRS;
    const out = [];
    for (let p = 0; p < 4; p++) {
      const o = r.subarray(1 + p * 11);
      const pair = {
        a: o[0], b: o[1], changes: o[2] | (o[3] << 8), overlaps: o[4] | (o[5] << 8),
        overlapMs: o[6] | (o[7] << 8), gapMs: o[8] | (o[9] << 8), socd: o[10],
      };
      if (last) {
        // ms: > 0 gap between the keys, < 0 both held; lastTo: 255 = none yet
        pair.lastMs = ((r[45 + p * 2] | (r[46 + p * 2] << 8)) << 16) >> 16;
        pair.lastTo = r[53 + p];
      }
      out.push(pair);
    }
    out.lastChange = last;
    return out;
  }

  async applySocd(profile, slot, mode) { return (await this.cmd(CMD.APPLY_SOCD, profile, slot, mode))[1]; }

  // SOCD on any two keys: first key a, second key b, mode SOCD.*; with
  // replace, a or b are taken out of any other SOCD pair first
  async socdSet(profile, a, b, mode, replace = false) {
    const r = await this.cmd(CMD.SOCD_SET, profile, a, b, mode, replace ? 1 : 0);
    return { result: r[1], clash: [r[2], r[3]] };
  }

  // Every SOCD pair on the base layer of a profile
  async socdList(profile) {
    const all = [];
    for (let off = 0; ;) {
      const r = await this.cmd(CMD.SOCD_LIST, profile, off);
      for (let i = 0; i < r[2]; i++) all.push({ a: r[3 + i * 3], b: r[4 + i * 3], mode: r[5 + i * 3] });
      off += r[2];
      if (off >= r[1] || !r[2]) return all;
    }
  }

  // SOCD actually on the keyboard for each pair: 0 off, 1 last input wins,
  // 2 deeper key wins, 3 another Null Bind
  async socdState(profile) {
    const r = await this.cmd(CMD.SOCD_STATE, profile);
    return [0, 1, 2, 3].map((p) => ({ a: r[1 + p * 3], b: r[2 + p * 3], state: r[3 + p * 3] }));
  }

  async live() {
    const all = [];
    for (let off = 0; off < this.n; off += 31) {
      const r = await this.cmd(CMD.LIVE, off);
      for (let i = 0; i < Math.min(31, this.n - off); i++) {
        const s = r[2 + i * 2];
        all.push({
          travel: r[1 + i * 2], pressed: !!(s & 1), byIntent: !!(s & 2), fast: !!(s & 4), bump: !!(s & 8),
        });
      }
    }
    return all;
  }

  async rgb() {
    const r = await this.cmd(CMD.GET_RGB);
    return { effect: r[1], hue: r[2], sat: r[3], val: r[4], speed: r[5], count: r[6], max: r[7], range: r[8] };
  }

  async setRgb(c) { await this.cmd(CMD.SET_RGB, c.effect, c.hue, c.sat, c.val, c.speed, c.range); }
  // Per-key colours (R, G, B; 20 keys a packet)
  async keyColors() {
    const all = [];
    for (let off = 0; off < this.n;) {
      const r = await this.cmd(CMD.GET_RGB_KEY_COLORS, off);
      const n = Math.min(r[1], this.n - off);
      if (!n) break;
      for (let i = 0; i < n; i++) all.push([r[2 + i * 3], r[3 + i * 3], r[4 + i * 3]]);
      off += n;
    }
    return all;
  }
  async setKeyColors(list, offset = 0) {
    for (let i = 0; i < list.length; i += 20) {
      const part = list.slice(i, i + 20);
      await this.cmd(CMD.SET_RGB_KEY_COLORS, offset + i, part.length, part.flat());
    }
  }
  // Caps Lock indicator and layer indicator colours (hue, sat, val), lights-off minutes
  async rgbCaps() { return [...(await this.cmd(CMD.GET_RGB_CAPS)).slice(1, 4)]; }
  async setRgbCaps(hsv) { await this.cmd(CMD.SET_RGB_CAPS, hsv); }
  async rgbLayer(layer) { return [...(await this.cmd(CMD.GET_RGB_LAYER, layer)).slice(1, 4)]; }
  async setRgbLayer(layer, hsv) { await this.cmd(CMD.SET_RGB_LAYER, hsv, layer); }
  async rgbIdle() { return (await this.cmd(CMD.GET_RGB_IDLE))[1]; }
  async setRgbIdle(min) { await this.cmd(CMD.SET_RGB_IDLE, min); }
}

export function decodeSoulKey(b) {
  return {
    intent: !!(b[0] & FLAG.INTENT), keyPrint: !!(b[0] & FLAG.PRINT), ultra: !!(b[0] & FLAG.ULTRA),
    topDz: b[1], bottomDz: b[2], itSpeed: b[3], itPoint: b[4], itLift: b[5],
    rtPlus: !!(b[0] & FLAG.RTP),   // Rapid Trigger + (4.0)
  };
}

export function encodeSoulKey(k) {
  const flags = (k.intent ? FLAG.INTENT : 0) | (k.keyPrint ? FLAG.PRINT : 0) | (k.ultra ? FLAG.ULTRA : 0) | (k.rtPlus ? FLAG.RTP : 0);
  return [flags, k.topDz, k.bottomDz, k.itSpeed, k.itPoint, k.itLift];
}

// Rapid Trigger + (4.0, command 0xBF). The numbers are the firmware's
// (core/soul_rtp.h); a change there must be made here too.
export const RTP_ROW = 18, RTP_ROWS = 3;
export const RTP_OPT = { FLOOR_ONLY: 1 };          // bit 0: off the floor only (the pressure part never lets go)
// Bit 7 of the options byte in an answer (4.1, SOUL_RTP_HAS_STIFF): this
// firmware has the pressure part on a stiff floor too. Read only: it is not an
// option, it is never saved and never sent (a set with it is refused). 4.0,
// and a 4.1 file built without it (SOUL_RTP_STIFF 0), leave it clear
export const RTP_HAS_STIFF = 0x80;
export const RTP_SEATS_MIN = 4, RTP_SPREAD_MAX = 12; // the off-the-floor part works from here
export const RTP_SCORE_ON = 12, RTP_SCORE_MAX = 24;  // the pressure part switches itself on at this score
// A floor that gives at least RTP_SQUASH_MIN times the key's noise (the noise
// taken as RTP_NOISE_MIN..MAX sixteenths of a count) is read by the share of
// the squash that has gone. One that gives less is "stiff", from
// RTP_SEATS_STIFF let-gos on
export const RTP_SEATS_STIFF = 16, RTP_SQUASH_MIN = 6, RTP_NOISE_MIN = 8, RTP_NOISE_MAX = 32;
// 4.1, a stiff floor: read by the smallest change the key itself shows to be
// no accident, in the last moment before the key rises. `sway` is how far the
// mean of the last few levels wanders under the held level in a hold (1/64 of
// a count), taken as at least RTP_SWAY_MIN; a new key starts with
// RTP_SWAY_FIRST. A let-go is RTP_STIFF_MEAN / 32 of sway x (8 + step) in
// that mean, or RTP_STIFF_FAST / 32 of it in one level (in sixteenths of a
// count)
export const RTP_SWAY_MIN = 15, RTP_SWAY_FIRST = 64, RTP_STIFF_FAST = 11, RTP_STIFF_MEAN = 5;
export const RTP_STEP_SHARE = [50, 56, 62, 69, 75, 81]; // % of the squash that must be gone, by step
export const RTP_STATE = { IDLE: 0, LANDING: 1, HELD: 2, CHECKING: 3, OFF_FLOOR: 4 };
// One 18-byte row: the start of the firmware's rtp_slot_t as it is, little
// endian. null: the slot is free. The units are the firmware's:
//   seat    level = counts x16 (0: not learned yet); seatCounts in counts
//   spread  half counts          squash  counts
//   noise   sixteenths of a count  lead  quarter ms (leadMs in ms)
//   sway    1/64 of a count: how far the mean of the last few levels
//           wanders in a hold on a stiff floor, a long and exact mean
//           (byte 15; 4.1, always 0 on 4.0)
export function decodeRtpRow(b, slot = 0) {
  if (!b || b.length < RTP_ROW || !b[14]) return null;
  const seat = b[0] | (b[1] << 8);
  const row = {
    slot, key: b[14] - 1, seat, seatCounts: seat / 16, spread: b[2], squash: b[3], noise: b[4], lead: b[5], leadMs: b[5] / 4,
    score: b[6], step: b[7], seats: b[8], flags: b[9], on: !!(b[9] & 1), clean: b[10], odd: b[11], wrongs: b[12],
    trim: (b[13] << 24) >> 24, sway: b[15], state: b[16], bits: b[17],
    // now: pressed by the usual rules, let go by Rapid Trigger + at this moment
    pressed: !!(b[17] & 1), letGo: !!(b[17] & 16),
    // 4.1: this press's pressure call was made the stiff floor's way
    stiffCall: !!(b[17] & 32),
  };
  row.floorWorks = rtpFloorWorks(row); row.stiff = rtpStiff(row);
  return row;
}
// The off-the-floor part is at work: enough seats, and they agree
export const rtpFloorWorks = (r) => r.seats >= RTP_SEATS_MIN && r.spread <= RTP_SPREAD_MAX;
// The floor gives little (rtp_stiff() in core/soul_rtp.h). On 4.0, and on a
// 4.1 file built without the stiff floor's way, the pressure part never lets
// go on such a key. With it (an answer's hasStiff) the key has the pressure
// part too, for a smaller gain
export function rtpStiff(r) {
  const q = Math.max(RTP_NOISE_MIN, Math.min(RTP_NOISE_MAX, r.noise));
  return r.seats >= RTP_SEATS_STIFF && r.squash * 16 < RTP_SQUASH_MIN * q + r.spread * 16;
}
// A whole 0xBF answer. first: the slot its first row is (0 after forget / set).
// options: what is saved and may be set again (bit 7 is not one of them).
// hasStiff: bit 7, the pressure part works on a stiff floor too (4.1)
export function rtpReply(r, first = 0) {
  const slots = r[1], len = r[3];
  if (len < RTP_ROW || 4 + len > r.length) throw new Error("The keyboard's Rapid Trigger + answer is not one this program knows. Update the program.");
  const perPage = Math.min(RTP_ROWS, Math.floor((r.length - 4) / len)), rows = [];
  for (let n = 0; n < perPage && first + n < slots; n++) {
    const row = decodeRtpRow(r.subarray(4 + n * len, 4 + n * len + RTP_ROW), first + n);
    if (row) rows.push(row);
  }
  return { slots, options: r[2] & ~RTP_HAS_STIFF, floorOnly: !!(r[2] & RTP_OPT.FLOOR_ONLY), hasStiff: !!(r[2] & RTP_HAS_STIFF), perPage, rows };
}

// WebHID transport (browser only)
export async function webHidTransport(device) {
  if (!device.opened) await device.open();
  // late: a command was given up on, and its answer may still come. It must not
  // be taken for the next one's (settings of other keys), so a plain question
  // goes first and everything before its answer is thrown away
  let waiting = null, late = false, lateId = 0;
  device.addEventListener("inputreport", (e) => {
    if (waiting) {
      const w = waiting;
      w(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice(0, 64));
    }
  });
  const ask = (out, mine = (r) => r[0] === out[0] || r[0] === 0xff) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting = null; late = true;
        reject(new Error("The keyboard did not answer"));
      }, 1500);
      waiting = (r) => {
        if (!mine(r)) return;
        clearTimeout(timer); waiting = null;
        resolve(r);
      };
      device.sendReport(0, out).catch((e) => {
        clearTimeout(timer);
        waiting = null;
        reject(e);
      });
    });
  return async (out) => {
    if (late) {
      const id = lateId === CMD.FIRMWARE_VERSION ? CMD.GET_PROFILE : CMD.FIRMWARE_VERSION, q = new Uint8Array(64);
      q[0] = id;
      await ask(q, (r) => r[0] === id);
      late = false;
    }
    lateId = out[0];
    return ask(out);
  };
}
