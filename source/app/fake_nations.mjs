// A pretend Luminkey Magger60 HE (or MCHOSE Ace 68 Turbo 8K: board) for app/tests/nations_check.mjs: the stock
// app's read commands (03, E0) and its enter-update-mode packet, the maker's
// bootloader (open-magger60 magger60_flash.py SimBootloader: 8 KB page
// buffer, last page written on the first verify, status sector, boot
// decision) and Soul's "leave" command. Made-up bytes only: no vendor data.
import { L, BOARDS, appIdFor, ENTER_UPDATE, REPORT, BOOT, stockChecksum } from "./nations.mjs";

const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const STATUS = { ERASE: 0xfabc0001, VERIFY_ERR: 0xfabc0002, DONE: 0xfabcffff };

// A made-up stock chip: bootloader, app, settings (app-ID, flag clear,
// calibration-like bytes), RW tail of 0x128 bytes, the rest empty
export function makeChip({ seed = 5, tail = 0x128, board = BOARDS[0] } = {}) {
  let x = seed;
  const rnd = () => (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  const f = new Uint8Array(L.size).fill(0xff);
  for (let i = 0; i < 0x5000; i++) f[i] = rnd();
  put32(f, 0, 0x20004000); put32(f, 4, 0x08000141);
  for (let i = L.app; i < L.app + 0x1c000; i++) f[i] = rnd();
  put32(f, L.app, 0x20010000); put32(f, L.app + 4, 0x08008201);
  f.fill(0xff, L.settings, L.settingsEnd);
  put32(f, L.appId, appIdFor(board.vid, board.pid));
  for (let i = 4; i < 14; i++) f[L.appId + i] = i;
  f[L.flag] = 0x00;
  for (let i = 0x2e000; i < 0x2f000; i++) f[i] = rnd();
  for (let i = 0; i < tail; i++) f[L.tail + i] = rnd();
  return f;
}

export class FakeMagger60 {
  constructor(chip = makeChip(), opts = {}) {
    this.flash = chip;
    this.board = opts.board || BOARDS[0];
    this.mode = opts.mode || "stock";          // stock | boot | soul
    this.readProtected = !!opts.readProtected; // E0 answers zeros
    this.flakyAt = opts.flakyAt ?? null;       // one E0 read at this offset answers wrong bytes, once
    this.unplugAfter = null;                   // bootloader packets before a pretend unplug
    this.corruptVerify = false;
    this.sent = [];                            // every packet, with the mode it went to
    this.forbidden = [];                       // packets no rule allows
    this.violations = 0;                       // programming over non-erased bytes
    this.ops = [];
    this.session();
  }
  session() { this.wptr = this.vptr = L.app; this.lastOff = null; this.verifyStarted = false; this.buf = []; this.bootPackets = 0; }

  // --- flash
  erase(o) { const a = o & ~(L.sector - 1); this.flash.fill(0xff, a, a + L.sector); this.ops.push(["erase", a]); }
  program(o, data) {
    for (let i = 0; i < data.length; i++) {
      const cur = this.flash[o + i];
      if (cur !== 0xff && data[i] !== 0xff && cur !== data[i]) this.violations++;
      this.flash[o + i] = cur & data[i];
    }
    this.ops.push(["program", o, data.length]);
  }
  status(w) { this.erase(L.status); const b = new Uint8Array(8); put32(b, 0, w); put32(b, 4, w); this.program(L.status, b); }
  setFlag() {   // the app's read-modify-write of the flag sector
    const s = this.flash.slice(L.flag, L.flag + L.sector);
    s[0] |= 1; this.erase(L.flag); this.program(L.flag, s);
  }

  // What the bootloader does at power-up (open-magger60 boot_decision)
  bootDecision(keys = false) {
    if (le32(this.flash, L.appId) !== appIdFor(this.board.vid, this.board.pid)) return "boot";
    if (this.flash[L.flag] & 1) return "boot";
    if (keys) return "boot";
    const sp = le32(this.flash, L.app), rst = le32(this.flash, L.app + 4);
    if (sp < 0x20000000 || sp > 0x20028000 || rst < 0x08008000 || rst > 0x08080000) return "boot";
    return le32(this.flash, L.app + 0x218) === 0x4c554f53 ? "soul" : "stock";
  }
  powerCycle(keys = false) {
    this.mode = this.bootDecision(keys); this.session();
    // Soul, once running, sets up its own pages (wiring, settings)
    if (this.mode === "soul" && this.flash[L.soulOwn] === 0xff) this.program(L.soulOwn, new Uint8Array([0x53, 0x4f, 0x55, 0x4c]));
    return this.mode;
  }
  get usb() { return this.mode === "boot" ? [this.board.bootVid, this.board.bootPid] : this.mode === "soul" ? [0x1209, 0x0001] : [this.board.vid, this.board.pid]; }

  // --- one HID exchange: packet in, reply out (null = no reply)
  async request(p) {
    p = Uint8Array.from(p);
    this.sent.push({ mode: this.mode, p });
    if (p.length !== REPORT) { this.forbidden.push(p); return null; }
    if (this.mode === "stock") return this.stock(p);
    if (this.mode === "boot") return this.boot(p);
    if (this.mode === "soul") return this.soul(p);
    return null;
  }

  stock(p) {
    if (p.every((v, i) => v === ENTER_UPDATE[i])) { this.setFlag(); this.powerCycle(); return null; }
    if (p[0] !== 0x55 || p[2] !== 0 || ![0x03, 0xe0].includes(p[1])) { this.forbidden.push(p); return null; }
    const len = p[4], off = p[5] | (p[6] << 8) | (p[7] << 16);
    const r = new Uint8Array(REPORT);
    if (p[3] !== stockChecksum(len, off)) { r[0] = 0xab; r[1] = p[1]; return r; }
    r[0] = 0xaa; r[1] = p[1]; r.set(p.subarray(2, 8), 2);
    if (p[1] === 0x03) { r[8] = 0x15; r[9] = 0x01; r.set(new TextEncoder().encode("Dec 01 2025 12:00:00"), 10); return r; }
    if (off + len > L.size || len > 56) return r;
    if (!this.readProtected) r.set(this.flash.subarray(off, off + len), 8);
    if (this.flakyAt !== null && off <= this.flakyAt && this.flakyAt < off + len) { r[8 + this.flakyAt - off] ^= 0x40; this.flakyAt = null; }
    return r;
  }

  boot(p) {
    this.bootPackets++;
    if (this.unplugAfter !== null && this.bootPackets > this.unplugAfter) { this.unplugged = true; throw new Error("unplugged"); }
    const cmd = p[0], n = p[1], off = le32(p, 2), data = p.slice(6, 6 + n);
    let err = 0;
    if (cmd === BOOT.ERASE) {
      if ((p[2] | (p[3] << 8)) !== this.board.bootVid || (p[4] | (p[5] << 8)) !== this.board.bootPid) this.forbidden.push(p);
      this.session(); this.erase(L.app); this.erase(L.settings); this.status(STATUS.ERASE);
    } else if (cmd === BOOT.WRITE) {
      if (this.lastOff !== off) {
        this.lastOff = off; this.buf.push(...data);
        if (this.buf.length >= L.sector) { this.erase(this.wptr); this.program(this.wptr, this.buf.splice(0, L.sector)); this.wptr += L.sector; }
      }
    } else if (cmd === BOOT.VERIFY) {
      if (!this.verifyStarted) {
        this.verifyStarted = true;
        if (this.buf.length) { const pg = new Uint8Array(L.sector).fill(0xff); pg.set(this.buf); this.erase(this.wptr); this.program(this.wptr, pg); this.buf = []; }
      }
      if (this.lastOff !== off) {
        this.lastOff = off;
        const have = this.flash.slice(this.vptr, this.vptr + n);
        if (this.corruptVerify && this.vptr === L.app + 0x100) have[0] ^= 1;
        if (have.some((v, i) => v !== data[i])) { this.status(STATUS.VERIFY_ERR); err = 1; }
        this.vptr += n;
      }
    } else if (cmd === BOOT.END) {
      this.verifyStarted = false; this.status(STATUS.DONE);
    } else if (cmd === BOOT.RUN) {
      this.powerCycle(); return null;
    } else { this.forbidden.push(p); err = 1; }
    const r = new Uint8Array(REPORT); r[1] = err; return r;
  }

  // Soul N32H: LEAVE (0xD7) mode 0 keeps Soul's pages, mode 1 erases them
  // (src/hardware/n32h48x/startup.c n32h_leave_now), then the flag and a restart
  soul(p) {
    if (p[0] === 0xe4) {   // read memory: u32 address, u8 length
      const at = le32(p, 1) - L.base, r = new Uint8Array(REPORT);
      r[0] = at >= 0 && at + p[5] <= L.size ? 0xe4 : 0xff;
      if (r[0] === 0xe4) r.set(this.flash.subarray(at, at + p[5]), 1);
      return r;
    }
    if (p[0] !== 0xd7 || p[1] > 2) { const r = new Uint8Array(REPORT); r[0] = p[0]; return r; }
    if (p[1] === 1) for (let o = L.soulOwn; o < L.size; o += L.sector) if (this.flash.subarray(o, o + L.sector).some((v) => v !== 0xff)) this.erase(o);
    this.setFlag(); this.powerCycle();
    return null;
  }
}
