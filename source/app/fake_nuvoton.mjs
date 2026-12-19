// A pretend Nuvoton M480 with Nuvoton's ISP-HID loader in its LDROM, for
// app/tests/nuvoton_check.mjs. The command handling follows M480BSP
// SampleCode/ISP/ISP_HID_20 isp_user.c ParseCmd (Apache-2.0): every reply
// carries the 16-bit sum of the request at [0..1], the loader's packet
// counter at [4..7] and the CONFIG words at [8..] unless a command puts
// something else there. UPDATE_APROM erases the APROM up to the data flash
// and writes from address 0; its last reply holds the 16-bit sum of what was
// read back.
//
// It also notes, in `bad`, every packet Soul must never send.

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const sum16 = (b, n = b.length) => { let s = 0; for (let i = 0; i < n; i++) s = (s + b[i]) & 0xffff; return s; };
const NEVER = new Set([0xa1, 0xa3, 0xc3, 0xc9, 0xff, 0xac, 0xad, 0xaf]);

export class FakeM480 {
  constructor({ pdid = 0x00d48410, config0 = 0xfffffffe | 0, config1 = 0xfffff, apromKB = 512, image = null, dropAt = -1, corruptAt = -1 } = {}) {
    this.pdid = pdid >>> 0;
    this.config = [config0 >>> 0, config1 >>> 0, 0xffffffff, 0xffffffff];
    this.aprom = new Uint8Array(apromKB * 1024).fill(0xff);
    if (image) this.aprom.set(image);
    this.packno = 1;
    this.gcmd = 0;
    this.bad = [];
    this.log = [];
    this.running = "ldrom";
    Object.assign(this, { dropAt, corruptAt, seen: 0 });
  }

  get dataFlashAddr() {
    const size = this.aprom.length;
    if ((this.config[0] & 1) === 0) {
      const d = this.config[1] & 0xfffff;
      return d > size || d & 0xfff ? size : d;
    }
    return size;
  }

  // One request -> one reply (or null: no answer)
  handle(req) {
    const r = new Uint8Array(64);
    const cmd = le32(req, 0);
    this.log.push(cmd);
    this.seen++;
    if (this.seen === this.dropAt) return null;
    if (NEVER.has(cmd) || ![0, 0xa0, 0xa2, 0xa4, 0xa6, 0xab, 0xae, 0xb1, 0xca].includes(cmd)) {
      this.bad.push(cmd);
    }
    for (let k = 0; k < 4; k++) put32(r, 8 + 4 * k, this.config[k]);
    let data = req.subarray(8);
    if (cmd === 0xa4) this.packno = le32(req, 8);
    if (cmd && cmd !== 0xff) this.gcmd = cmd;
    if (cmd === 0xa6) r[8] = 0x32;
    else if (cmd === 0xb1) put32(r, 8, this.pdid);
    else if (cmd === 0xab) { this.running = "aprom"; return null; }   // restarts, no answer
    else if (cmd === 0xae) this.packno = 1;
    else if (cmd === 0xca) put32(r, 8, 2);
    else if (cmd === 0xa3) {                                         // ERASE_ALL: never from Soul
      this.aprom.fill(0xff); this.config[0] |= 2;
    } else if (cmd === 0xa1) {                                       // UPDATE_CONFIG: never from Soul
      this.config[0] = le32(req, 8); this.config[1] = le32(req, 12);
    }
    if (cmd === 0xa0) {
      this.aprom.fill(0xff, 0, Math.min(this.aprom.length, this.dataFlashAddr));
      this.start = 0; this.total = le32(req, 12); this.startBak = 0; this.totalBak = this.total;
      data = req.subarray(16);
    }
    if (this.gcmd === 0xa0 && (cmd === 0 || cmd === 0xa0)) {
      const n = Math.min(this.total, data.length);
      this.total -= n;
      const chunk = data.subarray(0, n).slice();
      if (this.seen === this.corruptAt) chunk[0] ^= 0xff;
      if (this.start + n <= this.dataFlashAddr) {
        for (let i = 0; i < n; i++) this.aprom[this.start + i] &= chunk[i];
      }
      this.start += n;
      if (this.total === 0) {
        const s = sum16(this.aprom.subarray(this.startBak, this.startBak + this.totalBak));
        r[8] = s & 255; r[9] = s >> 8;
      }
    }
    const c = sum16(req);
    r[0] = c & 255; r[1] = c >> 8;
    this.packno = (this.packno + 1) >>> 0;
    put32(r, 4, this.packno);
    this.packno = (this.packno + 1) >>> 0;
    return r;
  }

  // The io shape app/nuvoton.mjs uses
  io() {
    return {
      request: async (p) => {
        const r = this.handle(p);
        if (!r) throw new Error("no answer");
        return r;
      },
    };
  }
}
