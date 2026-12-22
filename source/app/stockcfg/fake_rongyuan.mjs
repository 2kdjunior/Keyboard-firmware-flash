// A pretend RongYuan Hall effect keyboard on its stock firmware, speaking the
// settings protocol as documented (sharkfin docs/PROTOCOL.md): feature
// reports of 64 bytes, Bit7 checksum, identify 0x8F, the magnetic columns
// (0xE5 read, 0x65 write, the "last" flag saves and applies), profile and
// polling rate on gen2, the yc500 byte columns. For app/tests/stockcfg_check.mjs
// and app/tests/stockcfg_ui.cjs. Anything else it is sent is recorded in
// .bad (and a blocked command sets .harmed), so the tests can prove the
// program never sent it.

const SUM_OK = (b) => { let s = 0; for (let i = 0; i < 7; i++) s += b[i]; return b[7] === ((0xff - (s & 0xff)) & 0xff); };
const DANGER = new Set([0x01, 0x02, 0x7f, 0xc5, 0xac, 0x2c, 0x30, 0x31, 0x1c, 0x1e, 0x1a, 0x1d]);
// 68-key layout: HID usages placed at made-up slots (column * 6 + row on the real boards)
export const LAYOUT68 = [0x29, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x35,
  0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x4c,
  0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x28, 0x4b,
  0xe1, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0x52, 0x4e,
  0xe0, 0xe3, 0xe2, 0x2c, 0xe6, 0x65, 0xe4, 0x50, 0x51, 0x4f];

export class FakeRongYuan {
  // family "gen2" (devId 2949 = MonsGeek M1 V5 TMR, ry5088) or "yc500" (1618 = an yc3121 board)
  constructor({ devId = 2949, version = 0x0408, family = "gen2", revision = 0x0200, profiles = 4, pollingCode = 3, staleEvery = 0 } = {}) {
    Object.assign(this, { devId, version, family, revision, profiles, pollingCode, staleEvery });
    this.slots = family === "gen2" ? 128 : 126;
    this.wide = (c) => family === "gen2" && [0, 1, 2, 3, 6].includes(c);
    this.profile = 0;
    this.sent = []; this.bad = []; this.harmed = []; this.saves = 0; this.n = 0;
    this.reply = new Uint8Array(64); this.prev = new Uint8Array(64);
    const def = family === "gen2" ? { 0: 200, 1: 280, 2: 50, 3: 50, 6: 30, 7: 0, 9: 255 } : { 0: 18, 1: 28, 2: 2, 3: 2, 6: 33, 7: 0, 9: 255 };
    this.keymap = [...Array(profiles)].map(() => {
      const m = new Uint8Array(512);
      LAYOUT68.forEach((u, i) => m.set([0, 0, u, 0], i * 4));
      return m;
    });
    this.cols = [...Array(profiles)].map((_, p) => Object.fromEntries(Object.entries(def).map(([c, v]) => [c, new Array(this.slots).fill(v)])));
    // Some keys start with a special mode from the maker's app: slot 61 (space) DKS, slot 30 (Caps) mod-tap
    for (const p of this.cols) { p[7][61] = 2; p[7][30] = 3; }
    this.flash = JSON.parse(JSON.stringify(this.cols));
  }
  get layer() { return this.cols[this.profile]; }
  respond(bytes) { this.prev = this.reply; this.reply = new Uint8Array(64); this.reply.set(bytes.slice(0, 64)); }
  echo(op, rest = []) { this.respond([op, ...rest]); }
  // WebHID side
  async sendFeatureReport(id, data) {
    const b = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
    this.sent.push(b.slice());
    this.handle(b);
  }
  async receiveFeatureReport() {
    this.n++;
    const r = this.staleEvery && this.n % this.staleEvery === 0 ? this.prev : this.reply;
    return new DataView(r.slice().buffer);
  }
  handle(b) {
    const op = b[0];
    if (b.length !== 64 || !SUM_OK(b)) { this.bad.push(["bad frame", [...b.slice(0, 8)]]); return; }
    if (DANGER.has(op)) { this.harmed.push(op); this.bad.push(["dangerous", op]); return; }
    const g2 = this.family === "gen2";
    switch (op) {
      case 0x8f: return this.respond([0x8f, this.devId & 255, this.devId >> 8, 0, 0, 0, 0, this.version & 255, this.version >> 8]);
      case 0x80: return g2 ? this.respond([0x80]) : this.echo(0x80, [this.revision & 255, this.revision >> 8]);
      case 0x84: if (g2) return this.echo(0x84, [this.profile]); break;
      case 0x04: if (g2) { if (b[1] < this.profiles) this.profile = b[1]; return; } break;
      case 0x83: if (g2) return this.echo(0x83, [0, this.pollingCode]); break;
      case 0x03: if (g2) { if (b[2] <= 6) this.pollingCode = b[2]; return; } break;
      case 0x85: if (!g2) return this.echo(0x85, [this.profile * 4]); break;
      case 0x8a: if (g2 && b[2] === 0xff) return this.respond(this.keymap[b[1]].slice(b[3] * 64, b[3] * 64 + 64)); break;
      case 0x89: if (!g2) return this.respond(this.keymap[b[1] >> 2].slice(b[2] * 64, b[2] * 64 + 64)); break;
      case 0xe5: return this.readCol(b[1], b[3]);
      case 0x65: return this.writeCol(b);
    }
    this.bad.push(["unknown", op]);
  }
  colBytes(c) {
    const v = this.layer[c];
    if (!v) return null;
    const out = [];
    for (const x of v) this.wide(c) ? out.push(x & 255, x >> 8) : out.push(x);
    return out;
  }
  readCol(c, page) {
    const bytes = this.colBytes(c);
    if (!bytes) { this.bad.push(["read of unknown column", c]); return this.respond([]); }
    const out = bytes.slice(page * 64, page * 64 + 64);
    // yc500: the second page carries two bytes of the next column
    return this.respond(out);
  }
  writeCol(b) {
    const c = b[1], bulk = b[2], page = b[3], last = b[4];
    const col = this.layer[c];
    if (!col || bulk !== 1) { this.bad.push(["column write", c, bulk]); return; }
    const per = this.wide(c) ? 28 : 56;
    for (let i = 0; i < per; i++) {
      const s = page * per + i;
      if (s >= this.slots) break;
      col[s] = this.wide(c) ? b[8 + 2 * i] | (b[9 + 2 * i] << 8) : b[8 + i];
    }
    if (page * per >= this.slots) this.bad.push(["page past the column", c, page]);
    if (last) this.save();
  }
  save() {
    this.saves++;
    if (this.family === "gen2") for (const p of this.cols) {
      // the firmware's apply clamps
      p[0] = p[0].map((v) => (v < 10 ? 15 : v)); p[1] = p[1].map((v) => (v < 10 ? 15 : v));
      p[2] = p[2].map((v) => (v === 0 ? 1 : v)); p[3] = p[3].map((v) => (v === 0 ? 1 : v));
      p[6] = p[6].map((v) => (v > 340 ? 30 : v));
    }
    this.flash = JSON.parse(JSON.stringify(this.cols));
  }
  // What a WebHID device for it looks like
  asHid(extra = {}) {
    const self = this;
    return {
      vendorId: 0x3151, productId: this.family === "gen2" ? 0x5030 : 0x4015, productName: "Pretend RongYuan HE", opened: true,
      collections: [{ usagePage: 1, usage: 6 }, { usagePage: 0xffff, usage: 2, featureReports: [{ reportId: 0 }] }],
      async open() { this.opened = true; },
      sendFeatureReport: (id, d) => self.sendFeatureReport(id, d),
      receiveFeatureReport: (id) => self.receiveFeatureReport(id),
      ...extra,
    };
  }
}
