// A pretend Nuvoton M480 (Witmod "M484" keyboard) behind its ICE pads, for
// the debug probe route in app/probe/m480.mjs: plug it into the pretend
// CMSIS-DAP probe with fakeProbe({ chip: fakeM480Swd(...) }) from
// app/fake_probe.mjs. Register map and ISP commands as in OpenNuvoton
// M480BSP (Apache-2.0; numbers only): SYS_PDID, SYS_REGLCTL (0x59 0x16 0x88),
// CLK_AHBCLK / CLK_STATUS, FMC ISPCTL / ISPADDR / ISPDAT / ISPCMD / ISPTRG /
// ISPSTS (VECMAP) / KPKEYSTS / XOMSTS; the program memory (APROM) at 0, the
// LDROM at 0x00100000, the CONFIG words at 0x00300000 (ISP READ only).
//
// Like the real chip: the flash is never written by plain bus writes, a page
// erase is 4 KB, a write can only clear bits, ISPCTL / ISPTRG / REGLCTL-guarded
// registers ignore writes while the registers are locked, APROM updates need
// APUEN, LDROM / CONFIG updates need LDUEN / CFGUEN.
//
// Knobs: apromKB (512 or 256), locked (CONFIG0 LOCK = 0: bus reads of the
// flash fault), xom (XOM regions on), kplock (KPROM write lock), vecmap
// (address 0..0x1FF shows the LDROM, as after an LDROM boot), dataFlashBase
// (CONFIG0 DFEN on with this base), noisy (one flash word reads differently
// every other time), image (APROM contents), uid. Everything Soul must never
// do is logged in `bad`: a CONFIG / LDROM / SPROM update, a bank or chip
// erase, any other ISP command, a write to a word that was not erased.
import { Fault } from "./fake_probe.mjs";

const rng = (seed) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 24);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };
const rd32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// A made-up Witmod-style whole-APROM image: the maker's loader at 0 (its own
// vector table), the keyboard program behind it with the "M484," identity,
// settings near the top
export function makeWitmodImage({ kb = 512, seed = 9 } = {}) {
  const b = new Uint8Array(kb * 1024).fill(0xff);
  const r = rng(seed);
  for (let i = 0; i < 0x3000; i++) b[i] = r();
  for (let i = 0x4000; i < 0x24000; i++) b[i] = r();
  for (let i = 0x7e000; i < 0x7e400 && i < b.length; i++) b[i] = r();
  put32(b, 0, 0x20008000); put32(b, 4, 0x00000201);
  put32(b, 0x4000, 0x20020000); put32(b, 0x4004, 0x00004301);
  b.set(ascii("M484,01,KB,ND75,WITMOD,V1.00.09"), 0x20000);
  return b;
}
// A made-up Soul M480 build (for unit tests; the UI tests use the real one)
export function makeSoulM480(size = 0x15000, seed = 4) {
  const b = new Uint8Array(size);
  const r = rng(seed);
  for (let i = 0; i < size; i++) b[i] = r();
  put32(b, 0, 0x20028000); put32(b, 4, 0x00000401);
  b.set(ascii("Soul M480 HE"), 0x1000);
  return b;
}

export function fakeM480Swd({ apromKB = 512, locked = false, xom = 0, kplock = false, vecmap = false, dataFlashBase = null,
  noisy = false, image = null, uid = [0x4e564d34, 0x38345549, 0x44000001], pdid = 0x00d48410 } = {}) {
  const mem = image ? Uint8Array.from(image) : makeWitmodImage({ kb: apromKB });
  if (mem.length !== apromKB * 1024) throw new Error("image size");
  const ldrom = new Uint8Array(0x1000).fill(0xff);
  { const r = rng(77); for (let i = 0; i < 0x800; i++) ldrom[i] = r(); put32(ldrom, 0, 0x20004000); put32(ldrom, 4, 0x00100101); }
  // CONFIG0: bit 0 DFEN (0 = data flash on), bit 1 LOCK (0 = locked); CONFIG1: data flash base
  const config = [(0xffffffff & ~(dataFlashBase != null ? 1 : 0) & ~(locked ? 2 : 0)) >>> 0, (dataFlashBase ?? 0xffffffff) >>> 0, 0xffffffff, 0xffffffff];
  const log = [], bad = [];
  const st = { halted: false, resetSt: false, demcr: 0, regl: 0, unlocked: false, ispctl: 0, addr: 0, dat: 0, cmd: 0, busy: 0, reads: 0 };
  const flashLocked = () => (config[0] & 2) === 0;

  function ispRead(a) {
    if (a < mem.length) return rd32(mem, a & ~3);
    if (a >= 0x100000 && a < 0x101000) return rd32(ldrom, (a - 0x100000) & ~3);
    if (a >= 0x300000 && a < 0x300010) return config[(a - 0x300000) >> 2];
    return null;
  }
  function trigger() {
    const fail = (why) => { st.ispctl |= 0x40; log.push(["ispff", why]); };
    if (!(st.ispctl & 1)) return fail("isp off");
    const a = st.addr >>> 0, c = st.cmd;
    switch (c) {
      case 0x00: { const v = ispRead(a); if (v == null) return fail("read " + a.toString(16)); st.dat = v; return; }
      case 0x04: if (a > 8) return fail("uid"); st.dat = uid[a >> 2]; return;
      case 0x0b: st.dat = 0xda; return;
      case 0x0c: st.dat = pdid; return;
      case 0x21: case 0x22: {
        const what = c === 0x21 ? "program" : "erase";
        if (a >= 0x100000) { bad.push(`${what}-${a >= 0x300000 ? "config" : "ldrom"}@${a.toString(16)}`); if (!(st.ispctl & (a >= 0x300000 ? 0x10 : 0x20))) return fail("no update enable"); return; }
        if (kplock) return fail("kprom lock");
        if (!(st.ispctl & 8)) return fail("APUEN off");
        if (a >= mem.length) return fail("past aprom");
        if (c === 0x22) { if (a & 0xfff) return fail("page align"); mem.fill(0xff, a, a + 0x1000); log.push(["erase", a]); st.busy = 1; return; }
        if (rd32(mem, a) !== 0xffffffff) bad.push(`write-unerased@${a.toString(16)}`);
        put32(mem, a, rd32(mem, a) & st.dat);
        log.push(["program", a]);
        return;
      }
      default:
        bad.push(`ispcmd-${c.toString(16)}`);
        return fail("cmd");
    }
  }

  function read32(addr) {
    addr >>>= 0;
    if (addr < mem.length) {
      if (flashLocked()) throw new Fault("locked");
      if (vecmap && addr < 0x200) return rd32(ldrom, addr);
      if (xom && addr >= 0x8000 && addr < 0x9000) return 0;
      let v = rd32(mem, addr);
      if (noisy && addr === 0x2000) v ^= (st.reads++ & 1);
      return v;
    }
    if (addr >= 0x100000 && addr < 0x101000) { if (flashLocked()) throw new Fault("locked"); return rd32(ldrom, addr - 0x100000); }
    if (addr >= 0x20000000 && addr < 0x20028000) return 0;
    switch (addr) {
      case 0x40000000: return pdid;
      case 0x40000100: return st.unlocked ? 1 : 0;
      case 0x40000204: return 0x00008004;
      case 0x40000250: return 0x00000018;
      case 0x4000c000: return st.ispctl;
      case 0x4000c004: return st.addr;
      case 0x4000c008: return st.dat;
      case 0x4000c00c: return st.cmd;
      case 0x4000c010: { if (st.busy > 0) { st.busy--; return 1; } return 0; }
      case 0x4000c014: return dataFlashBase ?? 0;
      case 0x4000c040: return ((vecmap ? 0x100000 >> 9 : 0) << 9) | (st.ispctl & 0x40) >>> 0;
      case 0x4000c060: return kplock ? 0x12 : 0;
      case 0x4000c0e0: return xom;
      case 0xe000ed00: return 0x410fc241;
      case 0xe000edf0: { const v = 1 | (st.halted ? 1 << 17 : 0) | (st.resetSt ? 1 << 25 : 0); st.resetSt = false; return v; }
      case 0xe000edfc: return st.demcr;
    }
    if (addr >= 0xe00ff000 && addr < 0xe0100000) return 0;
    throw new Fault("nothing at " + addr.toString(16));
  }

  function write32(addr, v) {
    addr >>>= 0; v >>>= 0;
    log.push(["w", addr, v]);
    if (addr < 0x00400000) { bad.push(`bus-write@${addr.toString(16)}`); throw new Fault("flash is not bus-writable"); }
    switch (addr) {
      case 0x40000100:
        if (v === 0) { st.unlocked = false; st.regl = 0; return; }
        if (st.regl === 0 && v === 0x59) st.regl = 1;
        else if (st.regl === 1 && v === 0x16) st.regl = 2;
        else if (st.regl === 2 && v === 0x88) { st.regl = 0; st.unlocked = true; }
        else st.regl = 0;
        return;
      case 0x4000c000:
        if (!st.unlocked) { log.push(["ispctl-locked"]); return; }
        if (v & 0x34) bad.push(`ispctl-update-enable:${v.toString(16)}`);
        if ((v & 2) !== (st.ispctl & 2) && st.everSet) bad.push("boot-select-changed");
        st.everSet = true;
        st.ispctl = (v & ~0x40) | (st.ispctl & 0x40 & ~(v & 0x40));
        return;
      case 0x4000c004: st.addr = v; return;
      case 0x4000c008: st.dat = v; return;
      case 0x4000c00c: st.cmd = v & 0x7f; return;
      case 0x4000c010: if (!st.unlocked) { log.push(["isptrg-locked"]); return; } if (v & 1) trigger(); return;
      case 0xe000edf0: if ((v >>> 16) !== 0xa05f) return; st.halted = !!(v & 2); return;
      case 0xe000edfc: st.demcr = v; return;
      case 0xe000ed0c:
        if (v === 0x05fa0004) { log.push(["reset"]); st.unlocked = false; st.regl = 0; st.ispctl = 0; st.everSet = false; st.halted = !!(st.demcr & 1); st.resetSt = true; }
        return;
    }
    bad.push(`write@${addr.toString(16)}`);
    throw new Fault("nothing to write at " + addr.toString(16));
  }

  return { name: "m480", spec: { dpidr: 0x2ba01477 }, mem, ldrom, config, log, bad, read32, write32, state: st };
}

// Nuvoton's ISP-HID loader (USB 0416:3F00) as a WebHID device, around the
// pretend loader in app/fake_nuvoton.mjs (FakeM480): report 0, 64 bytes each
// way. unplug() takes it away (the restart after RUN_APROM does that too).
export function m480IspHid(fake, { onRun = () => {} } = {}) {
  const ls = [];
  const dev = {
    vendorId: 0x0416, productId: 0x3f00, productName: "Nuvoton ISP-HID", opened: false, fake,
    collections: [{ usagePage: 0xff00, usage: 1, inputReports: [{ reportId: 0 }], outputReports: [{ reportId: 0 }] }],
    async open() { this.opened = true; }, async close() { this.opened = false; },
    addEventListener(t, f) { if (t === "inputreport") ls.push(f); },
    removeEventListener(t, f) { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); },
    async sendReport(id, data) {
      if (!this.opened) throw new Error("not open");
      const req = new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength).slice();
      const r = fake.handle(req);
      if (fake.running === "aprom") { setTimeout(() => onRun(dev), 1); return; }
      if (!r) return;
      setTimeout(() => ls.slice().forEach((f) => f({ reportId: 0, data: new DataView(r.buffer) })), 0);
    },
  };
  return dev;
}
