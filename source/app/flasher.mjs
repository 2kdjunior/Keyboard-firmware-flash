// Puts a firmware file on a MadLions V1 keyboard through the MadLions
// updater (the vendor bootloader that stays in the first 128 KB and is never
// written). The same steps as tools/fwtool68.py (and the vendor's web
// updater), over WebHID, so the desktop program can do it by itself.
//
// File (all big-endian): u16 normal VID, u16 normal PID, u16 boot VID,
// u16 boot PID, u8 major, u8 minor, u32 length N, image[N], u32 check =
// 0x55555555 - byte sum of the image.
//
// Updater protocol: 64-byte reports, byte 63 = OR of bytes 0..62, the reply's
// last byte must echo it.
//   AA 01 <u32 pages of 0x800> <u32 base>
//   AA 02 <u32 sectors of 0x20000> <u32 base>    erase, then 0.3 s a sector
//   AA 03 <u32 addr> <idx> <len> <last> <data[<=54]>   per 0x800 page
//   AA 96                                       done, start the firmware
//
// MadLions V2 (Artery AT32F405) has the same file and packets, but the app
// starts at 0x08010000 and both erase packets count 2 KB pages (erase then
// waits 20 ms a page). Pass V2 as opts. Replies: see writeImage.

export const BASE = 0x08020000;
const PAGE = 0x800, SECTOR = 0x20000, CHUNK = 54;
export const MAX_IMAGE = 3 * SECTOR;
// MadLions V2: app slot 0x08010000-0x0803BFFF (the stock settings follow)
export const V2 = { base: 0x08010000, max: 176 * 1024, v2: true };
export const UPDATER_USAGE = { usagePage: 0xff, usage: 0x01 };
export const STOCK_RAW = { usagePage: 0xff60, usage: 0x61 };

const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const sum = (img) => { let s = 0; for (const x of img) s = (s + x) >>> 0; return s; };

export function parseFirmware(bytes, { base = BASE, max = MAX_IMAGE } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 18) throw new Error("This is not a MadLions firmware file (too short).");
  const len = be32(b, 10);
  if (14 + len + 4 !== b.length) throw new Error("This is not a MadLions firmware file (its length does not match).");
  const image = b.subarray(14, 14 + len);
  const check = be32(b, 14 + len);
  if (check !== ((0x55555555 - sum(image)) >>> 0)) throw new Error("The file is damaged (its check number is wrong).");
  if (len % 4) throw new Error("The firmware image size is not a multiple of 4.");
  if (len < 512) throw new Error("The firmware image is too small for this keyboard.");
  if (len > max) throw new Error("The firmware image is too big for this keyboard.");
  const sp = image[0] | (image[1] << 8) | (image[2] << 16) | (image[3] << 24);
  const reset = (image[4] | (image[5] << 8) | (image[6] << 16) | (image[7] << 24)) >>> 0;
  // Same start checks as tools/fwtool68.py: stack in RAM, Thumb reset inside the image.
  if ((sp >>> 0) < 0x20000000 || (sp >>> 0) > 0x20040000 || !(reset & 1) || (reset & ~1) < base || (reset & ~1) >= base + len)
    throw new Error("The firmware image does not start like a program for this keyboard.");
  return {
    normal: [be16(b, 0), be16(b, 2)], boot: [be16(b, 4), be16(b, 6)],
    version: `${b[8]}.${b[9].toString(16).padStart(2, "0")}`, image,
  };
}

export function frame(body) {
  const p = new Uint8Array(64);
  p.set(body);
  let acc = 0;
  for (let i = 0; i < 63; i++) acc |= p[i];
  p[63] = acc;
  return p;
}

const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

export function flashPackets(image, { base = BASE, v2 = false } = {}) {
  const BASE = base;
  const pages = Math.ceil(image.length / PAGE), sectors = Math.ceil(image.length / SECTOR);
  const setup = [frame([0xaa, 0x01, ...u32(pages), ...u32(BASE)]), frame([0xaa, 0x02, ...u32(v2 ? pages : sectors), ...u32(BASE)])];
  const data = [];
  let off = 0;
  for (let p = 0; p < image.length; p += PAGE) {
    const page = image.subarray(p, Math.min(p + PAGE, image.length));
    const n = Math.ceil(page.length / CHUNK);
    for (let i = 0; i < n; i++) {
      const c = page.subarray(i * CHUNK, Math.min((i + 1) * CHUNK, page.length));
      data.push(frame([0xaa, 0x03, ...u32(BASE + off), i, c.length, i === n - 1 ? 1 : 0, ...c]));
      off += c.length;
    }
  }
  return { setup, data, sectors, pages };
}

// The packet the stock firmware takes to jump to the updater (raw HID, 32
// bytes). 96 96 96 98 is what the vendor app sends (it also resets the stock
// settings, which does not matter when the stock firmware is being replaced).
export function stockToUpdaterPacket() {
  const p = new Uint8Array(32);
  p.set([0x96, 0x96, 0x96, 0x98]);
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Write the image. `updater` is a function (64-byte packet) -> reply bytes or
// null on timeout. `progress(fraction, text)` is called as it goes.
//
// What counts as an answer is what MadLions' own web updater accepts (hub.f.gg
// `startUpgradeByPage` / `startUpgradeBySector`): any reply to AA 01 and
// AA 02, and for every AA 03 a reply whose last byte is the packet's. The
// MAD60 / MAD68 HE V2 updaters also echo the command in byte 1 (Leiifa60-HE);
// older Artery updaters (MAD Light 60 HE, 373B:2085, ...) need not. So byte 1
// is checked only when the updater showed with its AA 01 reply that it
// echoes. (2.17.3: before, a V2 write demanded the echo from every updater
// and stopped after the erase on boards whose updater does not send it.)
//
// The updater answers AA 02 only once the erase is done. The MAD Light 60 HE
// takes 33.5 ms a 2 KB page (its owner's logs: 58 pages 1942 ms), so 60 pages
// or more outlast the exchange's usual 2 s (Soul HE 2.18.0 gave up there with
// 60). The wait is for a chip far slower than that; nothing is sent meanwhile.
export const eraseWaitMs = (pages) => 10000 + 150 * pages;
const hex = (r) => (r ? [...r.subarray(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join(" ") + (r.length > 8 ? ` … ${r[r.length - 1].toString(16).padStart(2, "0")}` : "") : "none");
export async function writeImage(updater, image, progress = () => {}, wait = sleep, opts = {}) {
  const { setup, data, sectors, pages } = flashPackets(image, opts);
  progress(0, "Preparing the keyboard");
  const r1 = await updater(setup[0]);
  if (!r1)
    throw new Error("The updater did not answer. Nothing was written: unplug the keyboard and plug it back in.");
  const echoes = r1[1] === 0x01;
  progress(0, "Erasing the old firmware");
  const r2 = await updater(setup[1], eraseWaitMs(pages));
  if (!r2)
    throw new Error(`The updater did not answer the erase step (its first answer was ${hex(r1)}). The old firmware may already be erased, so the keyboard stays in update mode: leave it plugged in and install a file again (Soul or stock).`);
  await wait(opts.v2 ? 20 * pages : 300 * sectors);
  for (let i = 0; i < data.length; i++) {
    const r = await updater(data[i]);
    if (!r || r[r.length - 1] !== data[i][63] || (echoes && r[1] !== 0x03))
      throw new Error(`Writing stopped at ${i + 1} of ${data.length} (the updater answered ${hex(r)}). The keyboard stays in update mode: leave it plugged in and install a file again (Soul or stock).`);
    if (i % 16 === 0 || i === data.length - 1) progress((i + 1) / data.length, "Writing");
  }
  await wait(200);
  // MadLions' updater answers AA 96 before it starts the firmware (its own
  // web page waits for that answer); no answer is noted, not an error
  const r96 = await updater(frame([0xaa, 0x96]), 5000);
  progress(1, "Starting the new firmware");
  return { started: !!r96 };
}

// WebHID: a request/reply function for an opened HIDDevice.
//  - accept(reply): which input reports count as the answer. MadLions' own
//    web updater only takes a report whose first byte is 0xAA and skips
//    all-zero ones (2.17.4: before, any report was taken, so one stray report
//    shifted every later answer by one).
//  - log: an array; every packet sent and every report seen goes in it
//    (time, direction, bytes), for the updater log the program saves.
export const updaterReply = (r) => r.length > 0 && r[0] === 0xaa;
export function hidExchange(device, size = 64, timeoutMs = 2000, { accept = null, log = null } = {}) {
  let waiting = null;
  let closed = false;
  let gen = 0;
  const t0 = Date.now();
  const note = (dir, b) => { if (log) log.push(`${String(Date.now() - t0).padStart(7)} ms ${dir} ${hexAll(b)}`); };
  const onReport = (e) => {
    if (closed) return;
    const r = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice(0, size);
    const ok = !accept || accept(r);
    note(ok ? "<-" : "<- (skipped)", r);
    if (!waiting || !ok) return;
    const w = waiting; waiting = null;
    w(r);
  };
  device.addEventListener("inputreport", onReport);
  const xfer = async (pkt, ms = timeoutMs) => {
    if (closed) return null;
    const my = ++gen;
    let finish;
    const reply = new Promise((resolve) => {
      finish = resolve;
      waiting = resolve;
      setTimeout(() => {
        if (waiting === resolve && gen === my) {
          waiting = null;
          note("-- no answer", new Uint8Array(0));
          resolve(null);
        }
      }, ms);
    });
    note("->", pkt);
    try {
      await device.sendReport(0, pkt);
    } catch (e) {
      if (waiting === finish) waiting = null;
      finish(null);
      throw e;
    }
    return reply;
  };
  // Drop the listener when the write ends, so a later report is not kept
  // by an exchange that already finished.
  xfer.close = () => {
    if (closed) return;
    closed = true;
    waiting = null;
    device.removeEventListener?.("inputreport", onReport);
  };
  return xfer;
}
export const hexAll = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
