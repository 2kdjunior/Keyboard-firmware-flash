// A pretend WCH chip in its ROM loader (USB 4348:55E0), with the WebUSB
// USBDevice calls app/wchisp.mjs uses, for host tests. It follows the WCH ISP
// protocol as wchisp (ch32-rs) documents it: IDENTIFY, READ CONFIG, ISP KEY
// (all-zero seed: key = 8 x sum(UID), key[7] += chip id), ERASE of 1 KB
// sectors from 0, PROGRAM / VERIFY of XOR-scrambled chunks, ISP END. Like the
// real loader it has no read command. It also notes everything it should
// never be asked (`bad`): a config / OTP / data-flash command, an unknown
// command, a write to a sector that was not erased.
//
// Options: chipId / type (default CH32V307VCT6: 0x70 / 0x17), kb, rdpr (0xA5 =
// not protected), wrp (4 bytes), uid (8 bytes, last word = sum of the others),
// flash (initial contents, the "maker's firmware"), unplugAfter (the device goes
// away after that many PROGRAM packets), corruptAt (one flash offset whose byte
// comes out wrong after programming: a bad chip / bad cable), onReset(dev).

export function makeUid(seed = 7) {
  const u = new Uint8Array(8);
  for (let i = 0; i < 6; i++) u[i] = (seed * 37 + i * 11) & 255;
  const w = (o) => u[o] | (u[o + 1] << 8);
  const s = (w(0) + w(2) + w(4)) & 0xffff;
  u[6] = s & 255; u[7] = s >> 8;
  return u;
}

export function fakeWchIsp({ chipId = 0x70, type = 0x17, kb = 256, rdpr = 0xa5, wrp = [0xff, 0xff, 0xff, 0xff], uid = makeUid(), user = 0x3f,
  flash = null, unplugAfter = -1, corruptAt = -1, vendorId = 0x4348, productId = 0x55e0, onReset = () => {} } = {}) {
  const mem = new Uint8Array(kb * 1024).fill(0xe3);
  if (flash) mem.set(flash.subarray(0, mem.length));
  const log = [], bad = [];
  let key = null, pending = null, programs = 0, gone = false, erased = 0;
  const sum = (b) => b.reduce((s, x) => (s + x) & 255, 0);
  const reply = (cmd, status, payload) => Uint8Array.from([cmd, status, payload.length & 255, payload.length >> 8, ...payload]);
  const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  function handle(p) {
    const cmd = p[0], len = p[1] | (p[2] << 8), d = p.subarray(3, 3 + len);
    switch (cmd) {
      case 0xa1:
        log.push("identify");
        return reply(cmd, 0, [chipId, type]);
      case 0xa7: {
        log.push("read-config");
        const cfg = [rdpr, (~rdpr) & 255, user, (~user) & 255, 0xff, 0x00, 0xff, 0x00, ...wrp];
        return reply(cmd, 0, [d[0], 0, ...cfg, 0x00, 0x02, 0x07, 0x00, ...uid]);
      }
      case 0xa3: {
        key = new Uint8Array(8).fill(sum(uid)); key[7] = (key[7] + chipId) & 255;
        log.push("key");
        return reply(cmd, 0, [sum(key), 0]);
      }
      case 0xa4: {
        const n = le32(d, 0);
        if (rdpr !== 0xa5 || wrp.some((x) => x !== 0xff)) { log.push("erase-refused"); return reply(cmd, 0xfe, [0xfe, 0]); }
        mem.fill(0xe3, 0, Math.min(n * 1024, mem.length));
        erased = n * 1024;
        log.push(`erase:${n}`);
        return reply(cmd, 0, [0, 0]);
      }
      case 0xa5: case 0xa6: {
        if (!key) { bad.push("write-before-key"); return reply(cmd, 0xfe, [0xfe, 0]); }
        const a = le32(d, 0), data = d.subarray(5);
        if (cmd === 0xa5) {
          if (++programs === unplugAfter) { gone = true; log.push(`unplugged@${a}`); throw new Error("device gone"); }
          if (!data.length) { log.push(`program-end@${a}`); return reply(cmd, 0, [0, 0]); }
          if (rdpr !== 0xa5) return reply(cmd, 0xfe, [0xfe, 0]);
          for (let i = 0; i < data.length; i++) {
            if (a + i >= erased) { bad.push(`write-unerased:${a + i}`); return reply(cmd, 0xfe, [0xfe, 0]); }
            mem[a + i] = data[i] ^ key[i % 8];
            if (a + i === corruptAt) mem[a + i] ^= 0x04;
          }
          return reply(cmd, 0, [0, 0]);
        }
        for (let i = 0; i < data.length; i++) if (mem[a + i] !== (data[i] ^ key[i % 8])) { log.push(`verify-bad@${a}`); return reply(cmd, 0, [0xf5, 0]); }
        return reply(cmd, 0, [0, 0]);
      }
      case 0xa2:
        log.push(`end:${d[0]}`);
        setTimeout(() => { gone = true; onReset(dev); }, 1);
        return reply(cmd, 0, [0, 0]);
      default:
        bad.push(`cmd:${cmd.toString(16)}`);
        return reply(cmd, 0xfe, [0xfe, 0]);
    }
  }

  const dev = {
    vendorId, productId, productName: "USB Module", opened: false, configuration: null, mem, log, bad,
    get gone() { return gone; },
    async open() { if (gone) throw new Error("device gone"); this.opened = true; },
    async close() { this.opened = false; },
    async selectConfiguration() {
      this.configuration = { configurationValue: 1, interfaces: [{ interfaceNumber: 0, alternate: { interfaceClass: 0xff,
        endpoints: [{ endpointNumber: 2, direction: "out", type: "bulk", packetSize: 64 }, { endpointNumber: 2, direction: "in", type: "bulk", packetSize: 64 }] } }] };
    },
    async claimInterface() { if (gone) throw new Error("device gone"); },
    async releaseInterface() {},
    async transferOut(ep, data) {
      if (gone) throw new Error("device gone");
      if (ep !== 2) return { status: "stall" };
      pending = handle(Uint8Array.from(data));
      return { status: "ok", bytesWritten: data.length };
    },
    async transferIn(ep, len) {
      if (gone) throw new Error("device gone");
      if (ep !== 2 || !pending) return { status: "stall" };
      const r = pending.subarray(0, len); pending = null;
      return { status: "ok", data: new DataView(r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength)) };
    },
  };
  return dev;
}

// Images for tests. A whole-chip RISC-V image linked at 0: `j` at 0, a vector
// table of low addresses, then code. soul: carries Soul's USB device
// descriptor (1209:0001). linkAt: pretend the code was linked behind a
// bootloader at that offset (an app-only update file).
export function makeRiscvImage({ size = 0x9000, seed = 3, soul = false, linkAt = 0 } = {}) {
  const b = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  const put32 = (o, v) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; b[o + 2] = (v >> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
  // j +0x200 (jal x0, imm=0x200): imm[10:1] at bits 30:21
  put32(0, 0x2000006f);
  put32(4, 0);
  for (let i = 0; i < 100; i++) put32(8 + i * 4, i % 7 === 3 ? 0 : linkAt + 0x200 + i * 0x20);
  if (soul) b.set([18, 1, 0, 2, 0, 0, 0, 64, 0x09, 0x12, 0x01, 0x00, 0x00, 0x01, 1, 2, 3, 1], 0x4000);
  else b.set([18, 1, 0, 2, 0, 0, 0, 64, 0x3b, 0x37, 0x5e, 0x10, 0x00, 0x01, 1, 2, 3, 1], 0x4000);   // the maker's own IDs (373B:105E)
  return b;
}

// A whole-chip Arm (CH32F20x) image linked at 0x08000000
export function makeArmImage({ size = 0x8000, seed = 5, soul = false } = {}) {
  const b = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; }
  const put32 = (o, v) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; b[o + 2] = (v >> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
  put32(0, 0x20010000);
  for (let i = 1; i < 60; i++) put32(i * 4, 0x08000101 + i * 0x40);
  b.set([18, 1, 0, 2, 0, 0, 0, 64, ...(soul ? [0x09, 0x12, 0x01, 0x00] : [0x3b, 0x37, 0x5e, 0x10]), 0x00, 0x01, 1, 2, 3, 1], 0x3000);
  return b;
}
