// A pretend MCHOSE Ace 60 in MCHOSE's update mode (41E4:2102), for
// app/tests/mchose_check.mjs. Modelled on what is public: backaround/ace60-re
// (MIT, ace60-flash.py: the five commands, a reply with [0] = [1] = 0 on
// success) and the sister Luminkey Magger60 bootloader (open-magger60,
// Apache-2.0, BOOTLOADER_ANALYSIS.md: erase sets the write pointer to the
// program start and erases; data always lands from the program start up;
// the bootloader cannot write its own code). How much the real erase covers
// is NOT known: `eraseAll` picks the whole program area (default) or only
// the pages the old program used.
//
// It also notes, in `bad`, every report Soul must never send.

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const APP_BASE = 0x08004000, FLASH_END = 0x08020000, PAGE = 2048;

export class FakeAce60Boot {
  constructor({ image = null, eraseAll = true, dropAt = -1, corruptAt = -1, refuseErase = false } = {}) {
    this.boot = new Uint8Array(0x4000).fill(0x5a);          // the bootloader: never changes
    this.app = new Uint8Array(FLASH_END - APP_BASE).fill(0xff);
    if (image) this.app.set(image);
    this.used = image ? image.length : 0;
    Object.assign(this, { eraseAll, dropAt, corruptAt, refuseErase, seen: 0 });
    this.erased = false;
    this.ops = [];
    this.bad = [];
    this.running = "update mode";
  }

  // One report -> one reply (or null: no answer)
  handle(req) {
    this.seen++;
    const op = req[0];
    this.ops.push(op);
    if (this.seen === this.dropAt) return null;
    const r = new Uint8Array(64);
    const fail = () => { r[0] = 1; r[1] = op; return r; };
    if (req.length !== 64) { this.bad.push("length"); return fail(); }
    if (op === 0x81) {
      const want = [0x81, 0x07, 0xe4, 0x41, 0x02, 0x21, 0x00];
      if (!want.every((x, i) => req[i] === x)) { this.bad.push("erase bytes"); return fail(); }
      if (this.refuseErase) return fail();
      const end = this.eraseAll ? this.app.length : Math.ceil(this.used / PAGE) * PAGE;
      this.app.fill(0xff, 0, end);
      this.erased = true;
      return r;
    }
    if (op === 0x80 || op === 0x82) {
      const off = le32(req, 2), n = req[1];
      if (n !== 32 || off % 32 || off + 32 > this.app.length) { this.bad.push(`chunk ${op.toString(16)} @${off}`); return fail(); }
      const data = req.subarray(6, 38);
      if (op === 0x80) {
        if (!this.erased) return fail();
        const chunk = data.slice();
        if (this.seen === this.corruptAt) chunk[0] ^= 0xff;
        for (let i = 0; i < 32; i++) this.app[off + i] &= chunk[i];
        this.used = Math.max(this.used, off + 32);
        return r;
      }
      for (let i = 0; i < 32; i++) if (this.app[off + i] !== data[i]) return fail();
      return r;
    }
    if (op === 0x83) { if (req[1] !== 1) this.bad.push("end"); return r; }
    if (op === 0x84) { if (req[1] !== 1) this.bad.push("exit"); this.running = "program"; return null; } // restarts
    this.bad.push(`op 0x${op.toString(16)}`);
    return fail();
  }

  // The io shape app/mchose.mjs uses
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
