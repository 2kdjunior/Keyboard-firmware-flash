// A pretend Wooting 80HE (31E3:1400) and its factory bootloader (31E3:140F),
// as WebHID HIDDevice objects, for the tests of app/wootingui.mjs. They follow
// the protocol in research/any-keyboard-2026-12-16/wooting.md section 2 and
// openwoot's bootloader code (app/wooting.mjs has the sources):
//
//  - stock firmware: interface 2 (usage page 0xFF55) takes feature report 1
//    "D1 DA cmd arg32" and answers with input report 1 "D1 DA cmd status
//    len16 payload". cmd 0 ping, 1 version, 3 serial (selector 0-3), 19 device
//    settings, 2 = reset into update mode (arg = option bits for the bootloader).
//  - bootloader (usage page 0xFFFF, "Wooting Restore (80HE)"): feature report
//    0 "DF DB cmd param32"; each answer is 256 bytes, in one 256-byte input
//    report (version 2.3) or four 64-byte ones (version 2.0, echo byte 0xFF).
//    Unlock 0xFFAAFFBB, StartUpload(n) (the program counts as invalid from
//    then on), blocks as output reports then WriteBlock(i) at 0x08008000 +
//    i * 256 (each 4 KB page erased when its first block arrives), LastBlock,
//    CRC-24 over what was written, Reboot(1) marks complete and starts it.
//    No command reads flash back.
//  - the recovery key combination: holdCombo() replugs it in update mode.
//
// The chip is 1 MB from 0x08000000: a pretend bootloader below 0x08008000,
// the stock program above it, the serial page at 0x080FE000.
//
// fakeWooting60HEPlus() is the same with the 60HE+'s numbers (31E3:1320 /
// 132F, from iris8721/wooting-spoof's documentation, read only): bootloader
// 2.0 with 64-byte reports (echo byte 0xFF), bootloader below 0x08007000,
// 2 KB flash pages, Wooting's pages at 0x080FD000, and LastBlock (cmd 8) and
// Serial (cmd 9) answered 0x66 "unsupported".
import { crc24 } from "./wooting.mjs";

const SPECS = {
  "80he": { name: "Wooting 80HE", pid: 0x1400, boot: 0x140f, app: 0x8000, page: 0x1000, serial: 0xfe000, maxBlocks: 3936,
    sp: 0x20030000, bootName: (v) => (v === "2.0" ? "Wooting Restore" : "Wooting Restore (80HE)"), lastBlock: true, serialCmd: true,
    soulName: "Soul 80HE" },
  "60he+": { name: "Wooting 60HE+", pid: 0x1320, boot: 0x132f, app: 0x7000, page: 0x800, serial: 0xfd000, maxBlocks: 4064,
    sp: 0x20018000, bootName: () => "Wooting Restore", lastBlock: false, serialCmd: false,
    soulName: "Soul 60HE+" },
};

export function fakeWooting60HEPlus(opts = {}) {
  return fakeWooting80HE({ bootVersion: "2.0", stockVersion: [2, 14, 2], ...opts, model: "60he+" });
}

// Options: bootVersion "2.3" (256-byte reports) or "2.0" (64-byte), the stock
// version it reports, soulImage (the bytes that, once written, start as Soul),
// ignoreToUpdate (the stock program ignores cmd 2: the key combination is
// needed), corruptBlock (that block is written with one bit flipped, so the
// CRC-24 cannot match), startInUpdate (plugged in with the combination held).
export function fakeWooting80HE({ bootVersion = "2.3", stockVersion = [2, 14, 1], soulImage = null, soulUsb = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab },
  ignoreToUpdate = false, corruptBlock = -1, startInUpdate = false, model = "80he" } = {}) {
  const S = SPECS[model];
  const L = { connect: [], disconnect: [] };
  const hid = [];
  const log = [];
  const chip = new Uint8Array(1024 * 1024).fill(0xff);
  for (let i = 0; i < S.app; i++) chip[i] = (i * 13 + 5) & 255;          // bootloader
  const stockLen = 0x20000;
  for (let i = S.app; i < S.app + stockLen; i++) chip[i] = (i * 31 + 7) & 255;
  new DataView(chip.buffer).setUint32(S.app, S.sp, true);
  new DataView(chip.buffer).setUint32(S.app + 4, 0x08000401 + S.app, true);
  const serialText = "A01B2401W01T00100S01H00300";
  chip.set(new TextEncoder().encode(serialText), S.serial);
  const original = chip.slice();
  let complete = true;            // completion marker (0x080FF000 page)
  let mode = "stock";              // what the chip runs: stock | soul | garbage

  const later = (ms, f) => setTimeout(f, ms);
  class Dev {
    constructor(pid, name, cols, h) {
      Object.assign(this, { vendorId: 0x31e3, productId: pid, productName: name, opened: false, ls: [], h });
      this.collections = cols.map(([usagePage, usage]) => ({ usagePage, usage }));
    }
    async open() { this.opened = true; }
    async close() { this.opened = false; }
    addEventListener(t, f) { if (t === "inputreport") this.ls.push(f); }
    removeEventListener(t, f) { this.ls = this.ls.filter((x) => x !== f); }
    emit(reportId, bytes) { const data = new DataView(Uint8Array.from(bytes).buffer); setTimeout(() => this.ls.forEach((f) => f({ data, reportId, device: this })), 1); }
    async sendReport(id, data) { if (!this.opened) throw new Error("not open"); await this.h.report?.(this, id, new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)); }
    async sendFeatureReport(id, data) { if (!this.opened) throw new Error("not open"); await this.h.feature?.(this, id, new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)); }
    async receiveFeatureReport() { return new DataView(new ArrayBuffer(8)); }
  }
  const add = (...ds) => ds.forEach((d) => { hid.push(d); L.connect.forEach((f) => f({ device: d })); });
  const unplug = () => { for (const d of [...hid]) { hid.splice(hid.indexOf(d), 1); L.disconnect.forEach((f) => f({ device: d })); } };

  // Stock 80HE: keyboard, gamepad-ish, and interface 2 (the configuration channel)
  function stock() {
    const cfg = new Dev(S.pid, S.name, [[0xff55, 1]], {
      feature: async (d, id, f) => {
        if (id !== 1 || f.length < 7) { log.push("stock:bad-feature"); return; }
        if (f[0] !== 0xd1 || f[1] !== 0xda) { d.emit(1, [0xd1, 0xda, f[2], 0xff, 0, 0]); return; }
        const cmd = f[2], arg = f[3] | (f[4] << 8) | (f[5] << 16) | (f[6] << 24);
        log.push("stock:" + cmd);
        const ans = (payload, status = 0x88) => { const r = new Uint8Array(32); r.set([0xd1, 0xda, cmd, status, payload.length & 255, payload.length >> 8, ...payload]); d.emit(1, r); };
        if (cmd === 0) return ans([~arg & 255]);
        if (cmd === 1) return ans(stockVersion);
        if (cmd === 3 && (arg & 255) === 0) return ans([1, 0, 24, 1, 1, 0, 1, 0, 0x00, 0x03, 0x48]);
        if (cmd === 3 && (arg & 255) === 1) return ans([...Array(12).keys()].map((i) => 0xa0 + i));
        if (cmd === 3) return ans([], 0xff);
        if (cmd === 19) return ans([0, 0, 0, 0, 0x11, 0, 0]);
        if (cmd === 2) {
          log.push("to-update:" + (arg & 255));
          if (arg & 2) log.push("combo-off!");
          if (ignoreToUpdate) return;
          later(60, () => { unplug(); later(250, () => add(bootloader(2))); });
          return;
        }
        ans([], cmd < 38 || cmd > 88 ? 0x66 : 0xaa);
      },
    });
    return [new Dev(S.pid, S.name, [[1, 6]], {}), cfg];
  }

  // The factory bootloader. flags: 1 combo held, 2 asked by the firmware, 4 no valid firmware
  function bootloader(why) {
    const len = bootVersion === "2.0" ? 64 : 256;
    let unlocked = false, count = -1, buf = [], last = -1, erased = new Set();
    const flags = why | (complete ? 0 : 4);
    const d = new Dev(S.boot, S.bootName(bootVersion), [[0xffff, 1]], {
      report: async (dd, id, r) => {
        if (id !== 0 || r.length !== len) { log.push("bl:bad-report-size:" + r.length); return; }
        buf.push(...r);
        if (buf.length > 256) { log.push("bl:overflow"); buf = buf.slice(-256); }
      },
      feature: async (dd, id, f) => {
        if (id !== 0 || f.length !== 7 || f[0] !== 0xdf || f[1] !== 0xdb) { log.push("bl:bad-cmd"); return; }
        const cmd = f[2], p = (f[3] | (f[4] << 8) | (f[5] << 16) | (f[6] << 24)) >>> 0;
        const ans = (body = [], status = 0x88) => {
          const r = new Uint8Array(256); r.set([0xdf, 0xdb, len === 64 ? 0xff : cmd, status, body.length, ...body]);
          for (let o = 0; o < 256; o += len) dd.emit(0, r.subarray(o, o + len));
        };
        if (cmd !== 3) log.push("bl:" + cmd + (cmd === 2 || cmd === 6 || cmd === 5 ? ":" + p.toString(16) : ""));
        switch (cmd) {
          case 0: return ans([0x01, flags]);
          case 1: return ans(bootVersion.split(".").map(Number));
          case 9: return S.serialCmd ? ans([...new TextEncoder().encode(serialText)]) : ans([], 0x66);
          case 6: if (p !== 0xffaaffbb) return ans([], 0x55); unlocked = true; return ans();
          case 2:
            if (!unlocked || p < 1 || p > S.maxBlocks) return ans([], 0x55);
            count = p; last = -1; buf = []; erased = new Set(); complete = false; mode = "garbage";
            return ans();
          case 3: {
            if (!unlocked || count < 0 || p >= count || p !== last + 1 || buf.length !== 256) { log.push(`bl:write-refused:${p}`); buf = []; return ans([], 0x55); }
            const at = S.app + p * 256;
            if (at < S.app || at + 256 > S.serial) { log.push("bl:below-app!"); return ans([], 0x55); }
            const page = at & ~(S.page - 1);
            if (!erased.has(page)) { chip.fill(0xff, page, page + S.page); erased.add(page); }
            chip.set(buf, at); buf = []; last = p;
            if (p === corruptBlock) chip[at + 17] ^= 4;
            (globalThis.__wootWrites ||= []).push(0x08000000 + at);
            return ans();
          }
          case 8: return S.lastBlock ? ans([last & 255, (last >> 8) & 255, 0, 0]) : ans([], 0x66);
          case 4: { const c = crc24(chip.subarray(S.app, S.app + (last + 1) * 256)); return ans([c & 255, (c >> 8) & 255, (c >> 16) & 255]); }
          case 5:
            later(50, () => {
              unplug();
              if (p === 1 && count > 0 && last === count - 1) {
                complete = true;
                const app = chip.subarray(S.app, S.app + count * 256);
                const same = (a, b) => { for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false; return true; };
                mode = soulImage && same(app, soulImage) ? "soul" : same(app, original.subarray(S.app, S.app + count * 256)) ? "stock" : "garbage";
              }
              log.push("boot:" + (complete ? mode : "update-mode"));
              later(250, start);
            });
            return;
          default: return ans([], 0x66);
        }
      },
    });
    return d;
  }

  // Soul (its USB product name per model). Raw HID report 0 with byte 0 = 2
  // (libhmk COMMAND_BOOTLOADER): Soul writes 0x504 for one start and resets
  // into the bootloader, without a reply
  function soul() {
    return new Dev(soulUsb.productId, S.soulName, [[soulUsb.usagePage, 1]], {
      report: async (d, id, r) => {
        log.push(`soul:${id}:${r[0]}`);
        if (id === 0 && r[0] === 2 && r.length === 64) later(30, () => { unplug(); later(250, () => add(bootloader(2))); });
      },
    });
  }
  // Power-up: the bootloader runs first, then the program if it is complete
  function start(combo = false) {
    if (combo) return add(bootloader(1));
    if (!complete) return add(bootloader(4));
    if (mode === "stock") return add(...stock());
    if (mode === "soul") { const d = soul(); d.vendorId = soulUsb.vendorId; return add(d); }
    log.push("garbage-runs");     // nothing on USB: a broken program
  }
  start(startInUpdate);

  return {
    log, chip, original,
    get mode() { return mode; },
    hid: {
      getDevices: async () => [...hid],
      requestDevice: async ({ filters = [] } = {}) => hid.filter((d) => filters.some((f) => f.vendorId === d.vendorId && (f.productId == null || f.productId === d.productId))),
      addEventListener: (t, f) => L[t] && L[t].push(f),
      removeEventListener: () => {},
    },
    unplug,
    replug: () => { unplug(); setTimeout(() => start(false), 100); },
    holdCombo: () => { unplug(); setTimeout(() => start(true), 100); },
  };
}
