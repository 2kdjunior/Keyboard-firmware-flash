// A pretend AULA MINI 60 HE PRO on its stock firmware (V1.53), speaking the
// settings channel as OpenAula documents it: 32-byte output reports
// AA cmd len addr_lo addr_hi 0 last 0 + 24 bytes, each answered with an
// input report 55 cmd ... carrying the block's bytes at that address.
// Anything it does not know (or a blocked command) is recorded in .bad.

const BLOCK = { 16: 56, 17: 64, 18: 512, 23: 1008, 31: 512 };
const WRITE = { 33: 17, 39: 23 };   // set -> the block it writes

export class FakeAula {
  constructor({ pid = 0x80b2, version = [0x53, 0x01], pollingCode = 4 } = {}) {
    this.pid = pid; this.sent = []; this.bad = []; this.listeners = [];
    this.blocks = { 16: new Uint8Array(56), 17: new Uint8Array(64), 18: new Uint8Array(512), 23: new Uint8Array(1008), 31: new Uint8Array(512) };
    const info = this.blocks[16];
    info.set([0, 0, 0, 0, 0x45, 0x0c, pid & 255, pid >> 8, ...version]);
    const g = this.blocks[17];
    g.set([0, 1, 0, 10, 0, pollingCode, 0, 0, 0, 0, 0, 0, 0, 0, 1]);   // game mode 1, polling code, dead zones 0
    // 61-key default map: usages in slots 0..60; slots 70..125 empty
    const usages = [0x29, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17,
      0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x28,
      0xe1, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0xe0, 0xe3, 0xe2, 0x2c, 0xe6, 0x65, 0xe4, 0x35];
    usages.forEach((u, s) => { this.blocks[31].set([2, 0, u, 0], s * 4); this.blocks[23].set([s === 56 ? 6 : 0, 0, 0, 0, 30, 0, 30, 0], s * 8); });
    // A few keys were set in the maker's app: W A S D at 1.20 mm with Rapid Trigger
    for (const s of [16, 29, 30, 31]) this.blocks[23].set([1, 2, 120, 0, 15, 0, 15, 0], s * 8);
    this.pending = {};
  }
  addEventListener(t, f) { if (t === "inputreport") this.listeners.push(f); }
  removeEventListener(t, f) { this.listeners = this.listeners.filter((x) => x !== f); }
  async sendReport(id, data) {
    const b = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
    this.sent.push(b.slice());
    const r = this.handle(b);
    if (r) setTimeout(() => this.listeners.forEach((f) => f({ reportId: 0, data: new DataView(r.buffer) })), 1);
  }
  handle(b) {
    if (b.length !== 32 || b[0] !== 0xaa) { this.bad.push(["bad frame", [...b.slice(0, 8)]]); return null; }
    const cmd = b[1], len = b[2], addr = b[3] | (b[4] << 8), last = b[6];
    const out = new Uint8Array(32);
    out.set([0x55, cmd, len, b[3], b[4]]);
    if (BLOCK[cmd]) { out.set(this.blocks[cmd].subarray(addr, addr + len), 8); return out; }
    if (WRITE[cmd]) {
      const target = this.blocks[WRITE[cmd]];
      const buf = (this.pending[cmd] ||= target.slice());
      if (addr + len > buf.length) { this.bad.push(["write past the end", cmd]); return out; }
      buf.set(b.subarray(8, 8 + len), addr);
      if (last) { target.set(buf); delete this.pending[cmd]; this.saves = (this.saves || 0) + 1; }
      return out;
    }
    this.bad.push(["unknown", cmd]);
    return null;
  }
  rt(slot) { const b = this.blocks[23], o = slot * 8; return { act: (b[o + 2] | (b[o + 3] << 8)) / 100, on: !!(b[o + 1] & 2), press: (b[o + 4] | (b[o + 5] << 8)) / 100, release: (b[o + 6] | (b[o + 7] << 8)) / 100 }; }
  asHid(extra = {}) {
    const self = this;
    return {
      vendorId: 0x0c45, productId: this.pid, productName: "MINI 60 HE PRO", opened: true,
      collections: [{ usagePage: 0xff68, usage: 0x61, outputReports: [{ reportId: 0 }] }],
      async open() { this.opened = true; },
      sendReport: (id, d) => self.sendReport(id, d),
      addEventListener: (t, f) => self.addEventListener(t, f),
      removeEventListener: (t, f) => self.removeEventListener(t, f),
      ...extra,
    };
  }
}
