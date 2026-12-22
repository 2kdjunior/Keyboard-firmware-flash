// A pretend SparkLink XS117 keyboard for tests (app/sparklink.mjs): SparkLink's
// loader V1.0.4.0, the stock firmware and Soul, over a 1 MB pretend flash.
// The loader follows the AE64 Pro web driver's static reading of the real one
// (docs/firmware-research/protocol/BOOTLOADER_READBACK.md and
// bootloader_reference.c): the start decision (update marker / active image /
// backup copy / stay), sequential 56-byte writes buffered to 256-byte blocks
// with a 4 KB sector erase when a block starts a sector, 08 03 = flush and
// check, 08 04 = restart. The stock firmware's 08 01 copies the active bank
// to the backup bank, erases the active head, writes the marker and restarts
// (NATIVE_HANDLERS.md). Soul's start follows fw/src/hardware/hpm5300/
// sparklink.c: the first starts erase the active head and write it back only
// once USB has run.
//
// Everything the keyboard should never be asked to do goes in `bad`.
import { FakeHid } from "./fake_nuphy.mjs";
import { crc32, packContainer, soulInfo, MAGIC, HEADER } from "./sparklink.mjs";

const BASE = 0x80000000, CONFIG = 0x1f000, BANK = 0x20000, BACKUP = 0x60000, BANK_SIZE = 0x40000, SECTOR = 0x1000;
const MARKER = 0xa9b8c7d6;
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };

// A stock-like program for 0x80021000: auipc gp / addi gp (gp 0x80B00, as
// SparkLink's), then code whose lui point inside the program, and one USB
// descriptor for the keyboard's IDs.
export function makeStockProgram({ size = 0x1c000, seed = 117, vid = 0x1ca6, pid = 0x300a } = {}) {
  const p = new Uint8Array(size);
  put32(p, 0, 0x80060197); put32(p, 4, 0xb0018193);
  let x = seed;
  for (let i = 8; i + 4 <= size; i += 4) {
    x = (x * 1103515245 + 12345) >>> 0;
    if (i % 64 === 8) put32(p, i, ((0x80021 + ((x >>> 8) % (size >>> 12))) << 12) | 0x537);   // lui a0, inside
    else put32(p, i, (x & 0xffffff7c) | 0x13);                                                // addi-like, never lui
  }
  const d = [0x12, 0x01, 0x00, 0x02, 0, 0, 0, 64, vid & 255, vid >> 8, pid & 255, pid >> 8, 0, 1, 1, 2, 3, 1];
  p.set(d, 0x200);
  return p;
}
export const makeStockContainer = (opts = {}) => packContainer(makeStockProgram(opts), opts.board ?? 0x0030000a);

// A Soul-like program: same start, the Soul info block at 0x40, 1209:0001.
export function makeSoulProgram({ size = 0x1b000, seed = 5 } = {}) {
  const p = makeStockProgram({ size, seed, vid: 0x1209, pid: 0x0001 });
  put32(p, 8, 0x0000006f);   // a jump over the info block
  const info = [0x4c554f53, 0x4b525053, 0x80021000, 16, 1, 0x80020000, 0x40000, 0x80060000];
  info.forEach((v, i) => put32(p, 0x40 + i * 4, v));
  return p;
}

/**
 * plug(dev) / unplug(dev): the test's navigator.hid.
 * opts.board, vid, pid: the loader record. opts.stock: the stock container in
 * the active bank at the start (the backup bank starts empty or with
 * opts.backup). opts.soulComesUp: false = Soul starts, erases its head and
 * hangs before USB (a replug then restarts the loader).
 */
export function fakeSparklink({ plug, unplug, board = 0x0030000a, vid = 0x1ca6, pid = 0x300a, stock = makeStockContainer(), backup = null,
  soulComesUp = true, enterReplyLost = false, corruptWriteAt = -1, cutAfterChunks = -1, later = (ms, f) => setTimeout(f, ms) } = {}) {
  const flash = new Uint8Array(0x100000).fill(0xff);
  for (let i = 0; i < 0xa000; i++) flash[i] = (i * 7 + 1) & 255;                 // the loader
  put32(flash, CONFIG, MAGIC); put32(flash, CONFIG + 4, board); put32(flash, CONFIG + 8, vid | (pid << 16));
  flash.set(stock, BANK);
  if (backup) flash.set(backup, BACKUP);
  for (let i = 0xa0000; i < 0xc0000; i++) flash[i] = (i * 3) & 255;              // the stock settings
  const loaderCopy = flash.slice(0, 0x20000), settingsCopy = flash.slice(0xa0000, 0xc0000);
  const log = [], bad = [], sent = [];
  const st = { mode: "off", dev: null, upd: null, soulGood: 0, soulHead: null, chunks: 0, starts: [] };

  const validImage = (at) => {
    if (rd32(flash, at) !== MAGIC || rd32(flash, at + 4) !== board) return false;
    const off = rd32(flash, at + 8), len = rd32(flash, at + 12);
    if (off > BANK_SIZE || len > BANK_SIZE - off) return false;
    return crc32(flash.subarray(at + off, at + off + len)) === rd32(flash, at + 16);
  };
  const erase = (at) => flash.fill(0xff, at - (at % SECTOR), at - (at % SECTOR) + SECTOR);

  function makeDev(mode) {
    const name = mode === "loader" ? "SparkLink loader" : "Keyboard";
    const d = new FakeHid(vid, pid, name, [[0x0001, 0x0006], [0xffb0, 0x0001]], (dev, f) => onReport(dev, f, mode));
    d.mode = mode;
    return d;
  }
  function show(mode) {
    if (st.dev) { st.dev.gone = true; unplug?.(st.dev); st.dev = null; }
    st.mode = mode;
    if (mode === "app" || mode === "loader") { st.dev = makeDev(mode); later(5, () => plug?.(st.dev)); }
    if (mode === "soul") { st.dev = soulDev(); later(5, () => plug?.(st.dev)); }
  }

  // The loader's start decision (0x80004E8A)
  function boot() {
    st.upd = null;
    log.push("boot");
    if (rd32(flash, CONFIG) !== MAGIC) { show("loader"); return; }
    if (rd32(flash, BANK) === MARKER) { erase(BANK); log.push("marker: wait for update"); show("loader"); return; }
    if (validImage(BANK)) return startApp("active");
    if (validImage(BACKUP)) {
      flash.copyWithin(BANK, BACKUP, BACKUP + BANK_SIZE);
      log.push("restored backup");
      if (validImage(BANK)) return startApp("restored");
    }
    show("loader");
  }
  function startApp(how) {
    const prog = flash.subarray(BANK + HEADER, BANK + HEADER + rd32(flash, BANK + 12));
    const soul = !!soulInfo(prog);
    st.starts.push(`${soul ? "soul" : "stock"}:${how}`);
    if (!soul) { show("app"); return; }
    // Soul: probation starts erase the head first, write it back after USB ran
    const good = rd32(flash, BANK + 0x100) === 0x4b525053 ? rd32(flash, BANK + 0x104) : 0;
    const head = flash.slice(BANK, BANK + 20);
    if (good < 3) erase(BANK);
    if (!soulComesUp) { log.push("soul hangs"); show("dead"); return; }
    if (good < 3) { flash.set(head, BANK); put32(flash, BANK + 0x100, 0x4b525053); put32(flash, BANK + 0x104, good + 1); }
    st.soulGood = good + 1;
    show("soul");
  }

  // Soul as the app sees it (Soul's own protocol, not SparkLink's)
  function soulDev() {
    return {
      kind: "soul", vendorId: 0x1209, productId: 0x0001, collections: [{ usagePage: 0xff60, usage: 0x61 }],
      async readMemory(addr, n) {
        if (n > 63 || addr < BASE || addr + n > BASE + flash.length) throw new Error("read refused");
        return flash.slice(addr - BASE, addr - BASE + n);
      },
      async enterUpdater() { erase(BANK); put32(flash, BANK, MARKER); put32(flash, BANK + 4, 0); log.push("soul: update mode"); later(5, boot); },
    };
  }

  function info(mode) {
    const r = new Uint8Array(64);
    r[0] = 1; r[1] = 2; r[2] = 1; r[3] = 3;
    r[4] = board >>> 24; r[5] = (board >>> 16) & 255; r[6] = (board >>> 8) & 255; r[7] = board & 255;
    r.set(mode === "loader" ? [1, 0, 4, 0] : [0, 1, 3, 0], 8);
    r[16] = mode === "loader" ? 255 : 0;
    if (mode !== "loader") r.set([0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc], 17);
    return r;
  }

  function flushBlock(u) {
    const off = u.received - u.buffered;
    if (off % SECTOR === 0) erase(BANK + off);
    flash.set(u.block, BANK + off);
    u.block.fill(0); u.buffered = 0;
  }

  function onReport(dev, f, mode) {
    sent.push(f.slice());
    const zeros = (from) => f.subarray(from).every((x) => x === 0);
    if (f[0] === 1 && f[1] === 2 && zeros(2)) { dev.reply(info(mode)); return; }
    if (mode === "app") {
      if (f[0] === 8 && f[1] === 1 && zeros(2)) {
        flash.copyWithin(BACKUP, BANK, BANK + BANK_SIZE);          // stock stages itself
        erase(BANK); put32(flash, BANK, MARKER); put32(flash, BANK + 4, 0);
        log.push("app: 08 01");
        if (!enterReplyLost) dev.reply([8, 1, 1]);
        later(10, boot);
        return;
      }
      bad.push(["app", [...f.subarray(0, 8)]]);
      return;
    }
    // loader
    if (f[0] === 8 && f[1] === 2) {
      const off = rd32(f, 2), len = f[6] | (f[7] << 8);
      if (!st.upd) st.upd = { received: 0, buffered: 0, block: new Uint8Array(256), finalized: false };
      const u = st.upd;
      if (!len || len > 56 || off !== u.received || u.finalized || off + len > BANK_SIZE || !zeros(8 + len)) { bad.push(["write", off, len]); dev.reply([8, 2, 0xff]); return; }
      if (cutAfterChunks >= 0 && st.chunks >= cutAfterChunks) { log.push("cut"); dev.gone = true; unplug?.(dev); st.dev = null; st.mode = "cut"; return; }
      st.chunks++;
      const data = f.slice(8, 8 + len);
      if (off <= corruptWriteAt && corruptWriteAt < off + len) data[corruptWriteAt - off] ^= 0x5a;
      for (let i = 0; i < len;) {
        const k = Math.min(256 - u.buffered, len - i);
        u.block.set(data.subarray(i, i + k), u.buffered);
        u.buffered += k; u.received += k; i += k;
        if (u.buffered === 256) flushBlock(u);
      }
      dev.reply([8, 2, 0, 0, 0, 0]);
      return;
    }
    if (f[0] === 8 && f[1] === 3 && zeros(2)) {
      const u = st.upd;
      if (u && u.buffered) flushBlock(u);
      if (u) u.finalized = true;
      dev.reply([8, 3, validImage(BANK) ? 1 : 0]);
      return;
    }
    if (f[0] === 8 && f[1] === 4 && zeros(2)) { dev.reply([8, 4, 1]); log.push("loader: 08 04"); later(10, boot); return; }
    bad.push(["loader", [...f.subarray(0, 8)]]);
  }

  return {
    flash, log, bad, sent, st,
    start() { boot(); return this; },
    replug() { if (st.dev) { st.dev.gone = true; unplug?.(st.dev); st.dev = null; } later(5, boot); },
    get mode() { return st.mode; },
    get device() { return st.dev; },
    activeIsSoul() { return validImage(BANK) && !!soulInfo(flash.subarray(BANK + HEADER, BANK + HEADER + 0x100)); },
    activeIsStock(stockBytes) { return validImage(BANK) && flash.subarray(BANK, BANK + stockBytes.length).every((x, i) => x === stockBytes[i]); },
    backupIs(bytes) { return flash.subarray(BACKUP, BACKUP + bytes.length).every((x, i) => x === bytes[i]); },
    untouched() { return flash.subarray(0, 0x20000).every((x, i) => x === loaderCopy[i]) && flash.subarray(0xa0000, 0xc0000).every((x, i) => x === settingsCopy[i]); },
  };
}
