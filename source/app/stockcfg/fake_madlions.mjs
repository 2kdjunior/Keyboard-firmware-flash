// A pretend MadLions keyboard on its stock firmware, as OpenMAD documents the
// settings channel. A table is only kept when it was saved the way the maker's
// app does it: 1 on the first packet (which clears all of it), 2 on the last.
export class FakeMadLions {
  constructor({ pid = 0x10a9, cols = 15, protocol = 9 } = {}) {
    Object.assign(this, { pid, n: 5 * cols, protocol, sent: [], bad: [], listeners: [], saves: 0 });
    this.map = new Uint8Array(this.n * 2);
    const row = (r, us) => us.forEach((u, i) => { this.map[(r * cols + i) * 2] = u >> 8; this.map[(r * cols + i) * 2 + 1] = u & 255; });
    row(0, [0x29, 0x1e, 0x1f, 0x20]); row(1, [0x2b, 0x14, 0x1a, 0x08]); row(2, [0x39, 0x04, 0x16, 0x07, 0x09]); row(3, [0xe1, 0x1d]); row(4, [0xe0, 0, 0, 0x2c, 0x5220]);
    this.t = { 0x0d: new Uint8Array(this.n * 2), 0x0e: new Uint8Array(this.n * 5) };
    for (let i = 0; i < this.n; i++) { this.t[0x0d][i * 2 + 1] = 150; this.t[0x0e].set([0, 0, 30, 0, 25], i * 5); }
    this.flash = { 0x0d: this.t[0x0d].slice(), 0x0e: this.t[0x0e].slice() };
  }
  async sendReport(id, data) {
    const b = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    this.sent.push(b.slice());
    const r = this.handle(b);
    if (r) setTimeout(() => this.listeners.forEach((f) => { f({ reportId: 0, data: new DataView(Uint8Array.from([2, 0x96, 0x14, 1, ...new Array(28).fill(0)]).buffer) }); f({ reportId: 0, data: new DataView(r.buffer) }); }), 1);
  }
  handle(b) {
    const out = b.slice(), off = (b[5] << 8) | b[6], n = b[7];
    if (b[0] === 1) { out[1] = 0; out[2] = this.protocol; return out; }
    if (b[0] === 0x12) { const o = (b[1] << 8) | b[2]; out.set(this.map.subarray(o, o + b[3]), 4); return out; }
    if (b[1] === 0x96 && this.t[b[2]] && (b[0] === 2 || b[0] === 3)) {
      const size = b[2] === 0x0d ? 2 : 5, t = this.t[b[2]];
      if (b[0] === 2) { out.set(t.subarray(off * size, (off + n) * size), 8); return out; }
      if (b[8] === 1) this.flash[b[2]].fill(0xff);
      t.set(b.subarray(9, 9 + n * size), off * size);
      if (b[8] === 2) { this.flash[b[2]].set(t); this.saves++; }
      return out;
    }
    this.bad.push(["unknown", b[0], b[1], b[2]]);
    out[0] = 0xff; return out;
  }
  asHid(extra = {}) {
    const self = this;
    return { vendorId: 0x373b, productId: this.pid, productName: "FIRE68", opened: true, collections: [{ usagePage: 0xff60, usage: 0x61 }],
      async open() { this.opened = true; }, sendReport: (i, d) => self.sendReport(i, d),
      addEventListener: (t, f) => { if (t === "inputreport") self.listeners.push(f); }, removeEventListener() {}, ...extra };
  }
}
