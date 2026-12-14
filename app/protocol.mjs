// Soul 68 HE control app: the keyboard's raw HID protocol (64-byte reports
// on usage page 0xFFAB). libhmk commands 0-0xF0 plus the Soul commands
// 0xC0-0xCE (docs/PROTOCOL.md). No browser APIs here, so the tests can run it
// in Node against the pretend keyboard.

export const KP_APPLY_INTENT = 1, KP_APPLY_DEAD_ZONES = 2, KP_APPLY_ULTRA = 4;

export const CMD = {
  FIRMWARE_VERSION: 0, REBOOT: 1, BOOTLOADER: 2, FACTORY_RESET: 3, RECALIBRATE: 4,
  GET_PROFILE: 8, RESET_PROFILE: 11,
  GET_KEYMAP: 128, SET_KEYMAP: 129, GET_ACTUATION_MAP: 130, SET_ACTUATION_MAP: 131,
  GET_ADVANCED_KEYS: 132,
  GET_RGB: 0xE0, SET_RGB: 0xE1,
  SOUL_INFO: 0xC0, SOUL_GET_KEYS: 0xC1, SOUL_SET_KEYS: 0xC2, KEY_PRINT: 0xC3,
  KP_STATS: 0xC4, KP_SUGGEST: 0xC5, KP_APPLY: 0xC6, PAIRS: 0xC7, SOUL_RESET: 0xC8,
  APPLY_SOCD: 0xC9, LIVE: 0xCA, SOCD_STATE: 0xCB, SOCD_SET: 0xCC, SOCD_LIST: 0xCD,
  BOARD: 0xCE,
};
export const FLAG = { INTENT: 1, PRINT: 2, ULTRA: 4 };
export const SOCD = { NONE: 0, LAST: 1, DEEPER: 2, FIRST: 3, SECOND: 4, NEUTRAL: 5, OTHER: 6, UNKNOWN: 255 };
// Results of socdSet
export const SOCD_RESULT = { OK: 0, IN_OTHER_PAIR: 1, IN_OTHER_AK: 2, NO_SLOT: 3, BAD: 4 };
export const USB = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };

// Travel units (0-255) <-> millimetres, for a given full travel
export const toMm = (units, travelUm) => (units * travelUm) / 255 / 1000;
export const toUnits = (mm, travelUm) =>
  Math.max(0, Math.min(255, Math.round((mm * 1000 * 255) / travelUm)));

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
    const out = [];
    for (let p = 0; p < 4; p++) {
      const o = r.subarray(1 + p * 11);
      out.push({
        a: o[0], b: o[1], changes: o[2] | (o[3] << 8), overlaps: o[4] | (o[5] << 8),
        overlapMs: o[6] | (o[7] << 8), gapMs: o[8] | (o[9] << 8), socd: o[10],
      });
    }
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
