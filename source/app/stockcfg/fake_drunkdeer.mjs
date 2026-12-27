// A pretend DrunkDeer on its stock firmware, as RoadSobriety documents the
// settings channel. Older models take tables but can't be asked for them; the
// newer ones answer FD 07. Anything it does not know is recorded in .bad.
export class FakeDrunkDeer {
  constructor({ ids = [11, 2, 1], fw = 19, mode = "hp", pid = 0x2383, turbo = 1, dropChunk = -1 } = {}) {
    Object.assign(this, { ids, fw, mode, pid, turbo, dropChunk, rapid: 0, sent: [], bad: [], listeners: [] });
    this.t = { 1: new Array(126).fill(1.5), 4: new Array(126).fill(0), 5: new Array(126).fill(0) };
  }
  async sendReport(rid, data) {
    const b = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    this.sent.push(b.slice());
    if (rid !== 4 || b.length !== 63) { this.bad.push(["frame", rid, b.length]); return; }
    for (const r of this.handle(b)) setTimeout(() => this.listeners.forEach((f) => f({ reportId: 4, data: new DataView(r.buffer) })), 1);
  }
  handle(b) {
    const out = (a) => { const r = new Uint8Array(63); r.set(a); return r; };
    if (b[0] === 0xa0 && b[1] === 2 && !b[2]) {
      const r = out([0xa0, 2, 0, 0, ...this.ids, this.fw % 10, Math.floor(this.fw / 10)]);
      r[15] = this.turbo; r[16] = this.rapid; r[19] = 1; return [r];
    }
    if (b[0] === 0xb5) { this.turbo = b[7]; this.rapid = b[8]; this.pairs = b[10]; return [out([0xb5])]; }
    if (b[0] === 0xb6 && this.mode !== "new" && this.t[b[1]]) {
      const scale = this.mode === "hp" ? 100 : 10;
      for (let i = 0; i < 59 && b[3] * 59 + i < 126; i++) this.t[b[1]][b[3] * 59 + i] = b[4 + i] / scale;
      return [out([0xb6])];
    }
    if (b[0] === 0xfd && this.mode === "new") {
      if (b[1] === 7) {
        const [k, reply] = { 1: [1, 8], 3: [4, 10], 4: [5, 11] }[b[2]];
        return [0, 1, 2, 3, 4].filter((c) => c !== this.dropChunk).map((c) => { const r = out([0xfd, reply, c]); for (let i = 0; i < 30 && c * 30 + i < 126; i++) { const n = Math.round(this.t[k][c * 30 + i] * 200); r[3 + 2 * i] = n & 255; r[4 + 2 * i] = n >> 8; } return r; });
      }
      if (this.t[b[1]]) { for (let i = 0; i < 30 && b[2] * 30 + i < 126; i++) this.t[b[1]][b[2] * 30 + i] = (b[3 + 2 * i] | (b[4 + 2 * i] << 8)) / 200; return [out([0xfd])]; }
    }
    this.bad.push(["unknown", b[0]]);
    return [];
  }
  asHid(extra = {}) {
    const self = this;
    return { vendorId: 0x352d, productId: this.pid, productName: "DrunkDeer", opened: true, collections: [{ usagePage: 0xff00, usage: 0 }],
      async open() { this.opened = true; }, sendReport: (i, d) => self.sendReport(i, d),
      addEventListener: (t, f) => { if (t === "inputreport") self.listeners.push(f); }, removeEventListener() {}, ...extra };
  }
}
