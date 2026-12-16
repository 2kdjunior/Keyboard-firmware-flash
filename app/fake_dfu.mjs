// A pretend chip in its ROM recovery mode, with the WebUSB USBDevice calls
// dfu.mjs uses. By default an Artery AT32F405 (USB 2E3C:DF11, 2 KB pages);
// fakeStm32DfuDevice below is an STM32F401 (0483:DF11, 16/64/128 KB sectors).
// Follows DfuSe as the ROMs do: SET ADDRESS / ERASE PAGE commands in block 0
// (ERASE PAGE must name the first byte of a page or sector here, to catch
// sloppy callers), data in blocks >= 2 at pointer + (block - 2) * transfer
// size, upload the same way. A locked chip (flash access protection / RDP on)
// stalls every read; zeros = it answers reads with zeros instead; flaky = the
// second whole-chip read differs in one byte (a bad cable).
import { parseLayout } from "./dfu.mjs";

export function fakeDfuDevice({ flash = null, size = 256 * 1024, locked = false, zeros = false, flaky = false, xfer = 2048, onLeave = () => {},
  vendorId = 0x2e3c, productId = 0xdf11, productName = "Artery-Tech DFU in FS Mode", alts = null } = {}) {
  const mem = flash ? Uint8Array.from(flash) : new Uint8Array(size).fill(0xff);
  const BASE = 0x08000000;
  let state = 2, status = 0, pointer = BASE, poll = 0;
  const log = [];
  const config = new Uint8Array([9, 2, 36, 0, 1, 1, 0, 0x80, 50,
    9, 4, 0, 0, 0, 0xfe, 1, 2, 4,
    9, 4, 0, 1, 0, 0xfe, 1, 2, 5,
    9, 0x21, 0x0b, 0xff, 0x00, xfer & 255, xfer >> 8, 0x1a, 0x01]);
  const altNames = alts || [`@Internal Flash  /0x08000000/${String(mem.length / 2048).padStart(3, "0")}*002Kg`, "@Option Bytes  /0x1FFFC000/01*512 e"];
  const flashAlt = altNames.findIndex((n) => /^@Internal Flash/.test(n));
  const L = parseLayout(altNames[flashAlt]);
  let reads0 = 0;
  const dev = {
    vendorId, productId, productName, opened: false, configuration: null, alt: 0, log, mem,
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    async selectConfiguration() {
      this.configuration = { interfaces: [{ interfaceNumber: 0, alternates: altNames.map((interfaceName, alternateSetting) =>
        ({ alternateSetting, interfaceClass: 0xfe, interfaceSubclass: 1, interfaceName })) }] };
    },
    async claimInterface() {},
    async selectAlternateInterface(_i, a) { this.alt = a; log.push(["alt", a]); },
    async controlTransferIn(setup, length) {
      const ok = (bytes) => ({ status: "ok", data: new DataView(Uint8Array.from(bytes).buffer) });
      if (setup.requestType === "standard" && setup.request === 6) return ok(config.subarray(0, Math.min(length, config.length)));
      if (setup.request === 3) {                      // GETSTATUS
        if (state === 3) { state = 4; poll = 5; }
        else if (state === 4) { state = 5; poll = 0; }
        else if (state === 6) { state = 8; onLeave(dev); }
        return ok([status, poll, 0, 0, state, 0]);
      }
      if (setup.request === 5) return ok([state]);
      if (setup.request === 2) {                      // UPLOAD
        if (locked || this.alt !== flashAlt || (state !== 2 && state !== 9) || setup.value < 2) { state = 10; status = 0x0f; return { status: "stall", data: new DataView(new ArrayBuffer(0)) }; }
        const at = pointer - BASE + (setup.value - 2) * xfer;
        const n = Math.max(0, Math.min(length, mem.length - at));
        state = n < length ? 2 : 9;
        log.push(["read", pointer + (setup.value - 2) * xfer, n]);
        if (zeros) return ok(new Uint8Array(n));
        if (at === 0) reads0++;
        if (flaky && reads0 === 2 && at <= 0x1234 && 0x1234 < at + n) { const c = mem.slice(at, at + n); c[0x1234 - at] ^= 0x10; return ok(c); }
        return ok(mem.subarray(at, at + n));
      }
      return { status: "stall", data: new DataView(new ArrayBuffer(0)) };
    },
    async controlTransferOut(setup, data = new Uint8Array(0)) {
      const d = data instanceof Uint8Array ? data : new Uint8Array(data.buffer || data);
      if (setup.request === 4) { status = 0; state = 2; return { status: "ok" }; }   // CLRSTATUS
      if (setup.request === 6) { state = 2; return { status: "ok" }; }               // ABORT
      if (setup.request !== 1) return { status: "stall" };
      if (this.alt !== flashAlt) { log.push(["option-bytes-write"]); state = 10; status = 0x03; return { status: "stall" }; }
      if (state !== 2 && state !== 5) { state = 10; status = 0x0f; return { status: "stall" }; }
      if (d.length === 0) { state = 6; log.push(["leave", pointer]); return { status: "ok" }; }
      if (setup.value === 0) {
        const a = (d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0;
        if (d[0] === 0x21) pointer = a;
        else if (d[0] === 0x41) {
          if (locked) { /* a locked chip refuses page erase too */ state = 10; status = 0x04; return { status: "ok" }; }
          const pg = L.pages.find((q) => q.addr === a);
          if (!pg) { state = 10; status = 0x08; return { status: "ok" }; }
          mem.fill(0xff, a - BASE, a - BASE + pg.size); log.push(["erase", a, pg.size]);
        } else { state = 10; status = 0x0f; return { status: "ok" }; }
        state = 3; return { status: "ok" };
      }
      const at = pointer - BASE + (setup.value - 2) * xfer;
      if (locked || at < 0 || at + d.length > mem.length) { state = 10; status = 0x08; return { status: "ok" }; }
      for (let i = 0; i < d.length; i++) {
        if (mem[at + i] !== 0xff && d[i] !== mem[at + i]) { state = 10; status = 0x07; log.push(["write-unerased", pointer]); return { status: "ok" }; }
        mem[at + i] = d[i];
      }
      log.push(["write", pointer + (setup.value - 2) * xfer, d.length]);
      state = 3; return { status: "ok" };
    },
  };
  return dev;
}

// A pretend STM32F401xC (Keychron / Lemokey HE boards) in ST's ROM DFU:
// USB 0483:DF11, alt 0 = 256 KB of flash in 16/64/128 KB sectors, then the
// option bytes, OTP and device-feature alternates nothing may touch.
export const F401_LAYOUT = "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,01*128Kg";
export function fakeStm32DfuDevice({ layout = F401_LAYOUT, ...o } = {}) {
  const L = parseLayout(layout);
  return fakeDfuDevice({ size: L.size, vendorId: 0x0483, productId: 0xdf11, productName: "STM32  BOOTLOADER",
    alts: [layout, "@Option Bytes  /0x1FFFC000/01*016 e", "@OTP Memory /0x1FFF7800/01*512 e,01*016 e", "@Device Feature/0xFFFF0000/01*004 e"], ...o });
}
