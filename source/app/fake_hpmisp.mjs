// A pretend HPMicro chip in its ROM USB ISP mode, with the WebHID calls
// app/hpmisp.mjs uses (sendReport, inputreport events). Follows the framing
// and command flow of the hpm_isp crate 0.5.0 (MIT): see app/hpmisp.mjs.
//
// What is a guess about the real ROM (and so a knob here): whether a flash
// write erases the sectors it covers first (eraseOnWrite, default true; with
// false, writes can only clear bits, as raw NOR does, and the read-back
// check must catch it).
//
// Knobs: productId (family), flash (1 MB), group (2 = flash in the package,
// 1 = outside), readRefused (ReadMemory of the flash answers an error
// status), zeros (reads give zeros), flaky (the second whole read differs in
// one byte), nakCmd (the chip NAKs this command number), silent (never
// answers), writeFails (WriteMemory to the flash answers an error status).
// Every command is logged; anything other than commands 3/4/5 or a memory
// other than ILM/XPI0 is logged as "forbidden".

export function fakeHpmIsp({ productId = 5, flash = null, group = 2, readRefused = false, zeros = false, flaky = false,
  nakCmd = null, silent = false, writeFails = false, eraseOnWrite = true } = {}) {
  const SIZE = 1 << 20, BASE = 0x80000000;
  const mem = flash ? Uint8Array.from(flash) : new Uint8Array(SIZE).fill(0xff);
  const ilm = new Uint8Array(0x1000);
  const log = [];
  let listeners = [], configured = false, op = null, waitAck = null, reads0 = 0;
  const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const emit = (type, payload = null) => {
    const d = new Uint8Array(515);
    d[0] = type;
    if (payload) { d[1] = payload.length & 255; d[2] = payload.length >> 8; d.set(payload, 3); }
    const ev = { reportId: 2, data: new DataView(d.buffer) };
    queueMicrotask(() => listeners.forEach((f) => f(ev)));
  };
  const packet = (data) => { const p = new Uint8Array(4 + data.length); p.set(data, 4); return p; };
  const status = (s) => { const b = new Uint8Array(4); b[0] = s & 255; b[1] = (s >> 8) & 255; b[2] = (s >> 16) & 255; b[3] = s >>> 24; return packet(b); };
  // Send a payload packet, then wait for the host's ack before going on
  const sendThenWait = (p, then = null) => { emit(0xa5, p); waitAck = then || (() => {}); };

  function readChunks(start, len) {
    const at = start - BASE;
    if (at === 0 && len >= 0x10000) reads0++;
    const out = zeros ? new Uint8Array(len) : mem.slice(at, at + len);
    if (flaky && reads0 >= 2 && at <= 0x1234 && 0x1234 < at + len && !op?.flipped) out[0x1234 - at] ^= 0x10;
    let i = 0;
    const step = () => {
      if (i >= len) return;
      const n = Math.min(508, len - i);
      const chunk = out.subarray(i, i + n);
      i += n;
      sendThenWait(packet(chunk), step);
    };
    sendThenWait(status(0), step);
  }

  function program(start, data) {
    const at = start - BASE;
    if (eraseOnWrite) {
      const s0 = at & ~4095, s1 = (at + data.length + 4095) & ~4095;
      if (!op.erased) op.erased = new Set();
      for (let s = s0; s < s1; s += 4096) if (!op.erased.has(s)) { mem.fill(0xff, s, s + 4096); op.erased.add(s); log.push(["erase", BASE + s]); }
    }
    for (let i = 0; i < data.length; i++) mem[at + i] &= data[i];
  }

  function command(p, len) {
    const cmd = p[0], ctype = p[2], body = p.subarray(4, len);
    if (op && op.kind === "write" && ctype === 1) {
      const n = Math.min(body.length, op.len - op.done);
      if (op.mem === 0) ilm.set(body.subarray(0, n), op.start + op.done);
      else if (!writeFails) program(op.start + op.done, body.subarray(0, n));
      op.done += n;
      emit(0xa1);
      if (op.done >= op.len) { const s = op.mem === 0x10000 && writeFails ? 0x10 : 0; op = null; sendThenWait(status(s)); }
      return;
    }
    if (![3, 4, 5].includes(cmd)) { log.push(["forbidden", "cmd", cmd]); emit(0xa2); return; }
    if (nakCmd === cmd) { log.push(["nak", cmd]); emit(0xa2); return; }
    if (cmd === 3) {
      const id = le32(body, 0), cfg = le32(body, 4);
      log.push(["configure", id, cfg]);
      emit(0xa1);
      if (id !== 0x10000) { log.push(["forbidden", "mem", id]); sendThenWait(status(0x01)); return; }
      const opt2 = le32(ilm, cfg + 8);
      const wantGroup = (opt2 >> 12) & 0xf ? 2 : 1;
      configured = le32(ilm, cfg) >>> 16 === 0xfcf9 && wantGroup === group;
      sendThenWait(status(configured ? 0 : 0x0c));
      return;
    }
    const start = le32(body, 0), length = le32(body, 4), id = le32(body, 8);
    if (id !== 0 && id !== 0x10000) { log.push(["forbidden", "mem", id]); emit(0xa1); sendThenWait(status(0x01)); return; }
    if (cmd === 5) {
      log.push(["read", id, start, length]);
      emit(0xa1);
      if (id !== 0x10000) { sendThenWait(status(0x01)); return; }
      if (!configured) { sendThenWait(status(0x0d)); return; }
      if (readRefused) { sendThenWait(status(0x5a)); return; }
      readChunks(start, length);
      return;
    }
    // cmd 4: write; the first chunk follows the 12-byte command
    log.push(["write", id, start, length]);
    if (id === 0x10000 && !configured) { emit(0xa1); sendThenWait(status(0x0d)); return; }
    op = { kind: "write", mem: id, start: id === 0 ? start : start, len: length, done: 0 };
    const first = body.subarray(12);
    const n = Math.min(first.length, length);
    if (id === 0) ilm.set(first.subarray(0, n), start);
    else if (!writeFails) program(start, first.subarray(0, n));
    op.done = n;
    emit(0xa1);
    if (op.done >= op.len) { const s = id === 0x10000 && writeFails ? 0x10 : 0; op = null; sendThenWait(status(s)); }
  }

  const dev = {
    vendorId: 0x34b7, productId, productName: "HPMicro ISP", opened: false, log, mem, ilm,
    collections: [{ usagePage: 0xff00, usage: 1, outputReports: [{ reportId: 1, items: [{ reportSize: 8, reportCount: 515 }] }], inputReports: [{ reportId: 2, items: [{ reportSize: 8, reportCount: 515 }] }] }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    addEventListener(t, f) { if (t === "inputreport") listeners.push(f); },
    removeEventListener(t, f) { listeners = listeners.filter((g) => g !== f); },
    async sendReport(id, data) {
      const d = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
      if (id !== 1) { log.push(["forbidden", "report", id]); return; }
      if (d.length !== 515) log.push(["short-report", d.length]);
      if (silent) return;
      const type = d[0], len = d[1] | (d[2] << 8);
      if (type === 0xa1) { const w = waitAck; waitAck = null; if (w) w(); else log.push(["stray-ack"]); return; }
      if (type !== 0xa5) { log.push(["forbidden", "type", type]); return; }
      if (waitAck) { log.push(["out-of-order"]); emit(0xa2); return; }
      command(d.subarray(3, 3 + len), len);
    },
  };
  return dev;
}

// A stock HPM5300 flash as a maker might leave it: option block, plain
// boot header, an unsigned program at 0x3000 that looks like code.
// signed: header says ECDSA with a signature block; encrypted: the program
// is noise (as under EXIP); dc: a device set-up block; swVersion: header
// software version.
export function makeStockFlash({ signed = false, encrypted = false, dc = false, swVersion = 3, fuseVersion = 1, size = 180 * 1024, group = 2 } = {}) {
  const f = new Uint8Array(1 << 20).fill(0xff);
  const p32 = (o, v) => { f[o] = v & 255; f[o + 1] = (v >>> 8) & 255; f[o + 2] = (v >>> 16) & 255; f[o + 3] = (v >>> 24) & 255; };
  p32(0x400, 0xfcf90002); p32(0x404, 5); p32(0x408, group === 2 ? 0x1000 : 0); p32(0x40c, 0);
  f[0x1000] = 0xbf; f[0x1001] = 0x10; f[0x1002] = 0x90; f[0x1003] = 0;
  p32(0x1004, signed ? 0x10000 : 0);
  f[0x1008] = swVersion & 255; f[0x1009] = swVersion >> 8; f[0x100a] = fuseVersion; f[0x100b] = 1;
  f[0x100c] = dc ? 0x90 : 0; f[0x100d] = 0; f[0x100e] = signed ? 0x00 : 0; f[0x100f] = signed ? 0x10 : 0;
  p32(0x1010, 0x2000); p32(0x1014, size); p32(0x1018, 0x100); p32(0x1020, 0x80003000); p32(0x1028, 0x80003000);
  // Code-like bytes: a few common RISC-V compressed / 32-bit patterns with variety
  let x = 12345;
  const rnd = () => (x = (x * 1103515245 + 12345) >>> 0) >>> 16;
  const ops = [0x4501, 0x8082, 0x1141, 0xc606, 0x40b2, 0x0141, 0x4781, 0x853e, 0x97ba, 0x0785];
  for (let i = 0x3000; i < 0x3000 + size; i += 2) {
    const v = encrypted ? rnd() & 0xffff : (rnd() % 4 ? ops[rnd() % ops.length] : (rnd() & 0x0fff));
    f[i] = v & 255; f[i + 1] = v >> 8;
  }
  // a little stock data further up (settings), as a keyboard would have
  for (let i = 0; i < 64; i++) f[0xf0000 + i] = i;
  return f;
}

// A Soul-HPM-shaped image (as build.py writes it) for tests that have no build
export function makeSoulImage(size = 120 * 1024) {
  const f = new Uint8Array(0x3000 + size).fill(0xff);
  const p32 = (o, v) => { f[o] = v & 255; f[o + 1] = (v >>> 8) & 255; f[o + 2] = (v >>> 16) & 255; f[o + 3] = (v >>> 24) & 255; };
  p32(0x400, 0xfcf90002); p32(0x404, 5); p32(0x408, 0x1000); p32(0x40c, 0);
  f.fill(0, 0x1000, 0x1090);
  f[0x1000] = 0xbf; f[0x1001] = 0x10; f[0x1002] = 0x90; f[0x100b] = 1;
  p32(0x1010, 0x2000); p32(0x1014, size); p32(0x1018, 0); p32(0x1020, 0x80003000); p32(0x1028, 0x80003000);
  for (let i = 0x3000; i < f.length; i++) f[i] = (i * 13) & 0xff;
  return f;
}
