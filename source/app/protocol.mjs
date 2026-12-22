// Soul 68 HE control app: the keyboard's raw HID protocol (64-byte reports
// on usage page 0xFFAB). libhmk commands 0-0xF0 plus the Soul commands
// 0xC0-0xD6, 0xB0-0xB2 and 0xB5 (docs/PROTOCOL.md). No browser APIs here, so the tests can run it
// in Node against the pretend keyboard.

export const KP_APPLY_INTENT = 1, KP_APPLY_DEAD_ZONES = 2, KP_APPLY_ULTRA = 4;

export const CMD = {
  FIRMWARE_VERSION: 0, REBOOT: 1, BOOTLOADER: 2, FACTORY_RESET: 3, RECALIBRATE: 4, ANALOG_INFO: 5,
  GET_PROFILE: 8, GET_OPTIONS: 9, SET_OPTIONS: 10, RESET_PROFILE: 11, GET_SERIAL: 14,
  GET_KEYMAP: 128, SET_KEYMAP: 129, GET_ACTUATION_MAP: 130, SET_ACTUATION_MAP: 131,
  GET_ADVANCED_KEYS: 132, SET_ADVANCED_KEYS: 133,
  GET_RGB: 0xE0, SET_RGB: 0xE1,
  SOUL_INFO: 0xC0, SOUL_GET_KEYS: 0xC1, SOUL_SET_KEYS: 0xC2, KEY_PRINT: 0xC3,
  KP_STATS: 0xC4, KP_SUGGEST: 0xC5, KP_APPLY: 0xC6, PAIRS: 0xC7, SOUL_RESET: 0xC8,
  APPLY_SOCD: 0xC9, LIVE: 0xCA, SOCD_STATE: 0xCB, SOCD_SET: 0xCC, SOCD_LIST: 0xCD,
  BOARD: 0xCE, LP_GET: 0xCF, LP_SET: 0xD0, LP_RESET: 0xD1, QSTOP: 0xD2, UNFIRED: 0xD3,
  MULTI: 0xD4, TOURNAMENT: 0xD5,
  // 2.08
  KEY_STATS: 0xD6, SET_PROFILE: 0xB0, MISCLICK: 0xB1, NEIGHBOUR: 0xB2,
  // 2.10
  LEARN: 0xB5,
  // 2.11
  ECHO: 0xB8,
  PROOF: 0xB9,
};
// Tournament mode flags (2.08; 2.07 knows only TM.ON)
export const TM = { ON: 1, KEEP_SOCD: 2 };
// libhmk advanced keys (12 bytes each: layer, key, type, then the type's data)
export const AK = { NONE: 0, NULL_BIND: 1, DKS: 2, TAP_HOLD: 3, TOGGLE: 4, MACRO: 5, TAP_DANCE: 6 };
export const AK_SIZE = 12;
// Dynamic Keystroke actions (2 bits each, for press / bottom-out / release
// from bottom-out / release)
export const DKS = { NONE: 0, PRESS: 1, RELEASE: 2, TAP: 3 };
export const dksBits = (press, bottom, fromBottom, release) => press | (bottom << 2) | (fromBottom << 4) | (release << 6);
export const FLAG = { INTENT: 1, PRINT: 2, ULTRA: 4 };
export const SOCD = { NONE: 0, LAST: 1, DEEPER: 2, FIRST: 3, SECOND: 4, NEUTRAL: 5, OTHER: 6, UNKNOWN: 255 };
// Results of socdSet
export const SOCD_RESULT = { OK: 0, IN_OTHER_PAIR: 1, IN_OTHER_AK: 2, NO_SLOT: 3, BAD: 4 };
export const USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };
// libhmk's saved options, one bit each (fw/include/eeconfig.h
// eeconfig_options_t; app/tests/winlock_check.mjs reads the bit order from
// there). GUI_LOCK: the Windows keys send nothing (hid.c), for the whole
// keyboard, every profile; the SP_GUI_LOCK key (Fn + Win) flips it too.
export const OPT = { XINPUT: 1 << 0, HIGH_POLL: 1 << 2, WASD_SWAP: 1 << 3, GUI_LOCK: 1 << 4, NKRO_OFF: 1 << 5, MAC: 1 << 6 };
// The saved options with one bit set or cleared, every other bit kept
export const withOption = (raw, bit, on) => (on ? raw | bit : raw & ~bit) & 0xffff;

// Travel units (0-255) <-> millimetres, for a given full travel
export const toMm = (units, travelUm) => (units * travelUm) / 255 / 1000;
export const toUnits = (mm, travelUm) =>
  Math.max(0, Math.min(255, Math.round((mm * 1000 * 255) / travelUm)));

// 0xB5 read / set reply (2.10)
function learnReply(r) {
  const n = Math.min(r[6], 8), trim = [];
  for (let p = 0; p < n; p++) trim.push((r[8 + p] << 24) >> 24);
  // onboard (2.23): this build has the actuation and Rapid Trigger keys
  return { on: r[1], locked: r[2], current: r[3], frozen: !!r[4], menu: !!r[5], profiles: n, trim, onboard: !!(r[7] & 1) };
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
      if (r[0] !== id) throw new Error(`The keyboard refused command 0x${id.toString(16)}`);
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
  // Windows key lock (2.23, app/winlock.mjs): read the options, change that
  // one bit, write, read back. The polling bits stay as they are, so the
  // keyboard does not reconnect (commands.c). Answers the lock as it is now.
  async winLock() { return !!((await this.options()) & OPT.GUI_LOCK); }
  async setWinLock(on) {
    const raw = await this.options();
    const want = withOption(raw, OPT.GUI_LOCK, on);
    if (want !== raw) await this.setOptions(want);
    return this.winLock();
  }

  async soulInfo() {
    const r = await this.cmd(CMD.SOUL_INFO);
    const td = new TextDecoder();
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
      // 2.07: Tournament mode (0xD5), byte 23 = on (2.08: flags, TM.*)
      v207: r[22] === 1, tournament: (r[23] & TM.ON) === TM.ON, tournamentFlags: r[23],
      // 2.08: set profile, misclick key, neighbour guard, key stats
      v208: r[24] >= 1,
      v209: r[24] >= 2,
      v210: r[24] >= 3,
      // 2.11: Echo Guard (0xB8), when byte 27 says this build has it
      v211: r[24] >= 4,
      v212: r[24] >= 5,
      echoGuard: r[24] >= 4 && r[27] === 1,
      // 2.11: the Proof Recorder (0xB9) and the depth floor, byte 28
      proof: r[24] >= 4 && r[28] === 1,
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

  // Tournament mode (2.07, whole keyboard): SOCD, Full press, macros, Quick
  // Stop and Multi-tap off, so every key sends only its own press
  async tournament() { return (await this.cmd(CMD.TOURNAMENT, 0))[1] === 1; }
  async setTournament(on) { return (await this.cmd(CMD.TOURNAMENT, 1, on ? 1 : 0))[1] === 1; }
  // 2.08: the flags (TM.ON, TM.KEEP_SOCD = SOCD stays on, for Valorant)
  async tournamentFlags() { return (await this.cmd(CMD.TOURNAMENT, 0))[1]; }
  async setTournamentFlags(flags) { return (await this.cmd(CMD.TOURNAMENT, 1, flags & 3))[1]; }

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
  // .. +4 (stricter) per profile; frozen: nothing is learned now (locked or
  // Tournament mode); menu: this build has the keyboard-only controls
  async learn() { return learnReply(await this.cmd(CMD.LEARN, 0)); }
  async setLearn(profile, locked, trim) { return learnReply(await this.cmd(CMD.LEARN, 1, profile, locked ? 1 : 0, trim & 255)); }
  // As the Missed-it key: the last key that should have fired goes one step
  // looser. Returns { key, step }, or null for none.
  async missed() {
    const r = await this.cmd(CMD.LEARN, 2);
    return r[1] === 255 ? null : { key: r[1], step: r[2] };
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

  // libhmk ANALOG_INFO (command 5, every Soul build): each key's filtered
  // ADC reading now and its travel 0-255, 21 keys a reply. Reads only.
  async analogInfo() {
    const all = [];
    for (let off = 0; off < this.n; off += 21) {
      const r = await this.cmd(CMD.ANALOG_INFO, off);
      for (let i = 0; i < Math.min(21, this.n - off); i++) {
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
    for (let off = 0; off < this.n; off += 6) {
      const r = await this.cmd(CMD.KP_SUGGEST, off);
      for (let i = 0; i < Math.min(6, this.n - off); i++) {
        const b = r.subarray(1 + i * 10);
        all.push({
          ok: !!b[0], point: b[1], rtDown: b[2], rtUp: b[3], itSpeed: b[4], itPoint: b[5],
          itLift: b[6], ultraOk: !!(b[7] & 1), stricter: !!(b[7] & 2),
          topDz: b[8], bottomDz: b[9],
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
    const bitmap = new Uint8Array(9);
    for (const k of keys) bitmap[k >> 3] |= 1 << (k & 7);
    return (await this.cmd(CMD.KP_APPLY, profile, bitmap, flags))[1];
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
}

export function decodeSoulKey(b) {
  return {
    intent: !!(b[0] & FLAG.INTENT), keyPrint: !!(b[0] & FLAG.PRINT), ultra: !!(b[0] & FLAG.ULTRA),
    topDz: b[1], bottomDz: b[2], itSpeed: b[3], itPoint: b[4], itLift: b[5],
  };
}

export function encodeSoulKey(k) {
  const flags = (k.intent ? FLAG.INTENT : 0) | (k.keyPrint ? FLAG.PRINT : 0) | (k.ultra ? FLAG.ULTRA : 0);
  return [flags, k.topDz, k.bottomDz, k.itSpeed, k.itPoint, k.itLift];
}

// WebHID transport (browser only)
export async function webHidTransport(device) {
  if (!device.opened) await device.open();
  let waiting = null;
  device.addEventListener("inputreport", (e) => {
    if (waiting) {
      const w = waiting;
      waiting = null;
      w(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice(0, 64));
    }
  });
  return (out) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting = null;
        reject(new Error("The keyboard did not answer"));
      }, 1500);
      waiting = (r) => {
        clearTimeout(timer);
        resolve(r);
      };
      device.sendReport(0, out).catch((e) => {
        clearTimeout(timer);
        waiting = null;
        reject(e);
      });
    });
}
