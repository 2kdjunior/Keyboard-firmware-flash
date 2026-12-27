// A pretend navigator.hid / usb / serial for tests/record_electron_check.js,
// put in the page before the recorder's listener (as if the browser had it).
// It writes down every call it gets, bytes and all: the truth the recording is
// checked against. The pretend keyboard restarts in update mode (another USB
// ID) and remembers that over a page reload, like a real one.
const { contextBridge } = require("electron");
function mock() {
  const hex = (d) => { const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength); return [...u].map((x) => x.toString(16).padStart(2, "0")).join(""); };
  const store = (k, v) => (v === undefined ? sessionStorage.getItem(k) : sessionStorage.setItem(k, v));
  const truth = (...a) => store("truth", (store("truth") || "") + JSON.stringify(a) + "\n");
  const later = (ms, f) => new Promise((ok, no) => setTimeout(() => { try { ok(f()); } catch (e) { no(e); } }, ms));
  const native = (C) => { globalThis[C.name] = C; return C; };
  const col = (usagePage, usage, i, o, f) => { const r = (id, n) => (id == null ? [] : [{ reportId: id, items: [{ reportSize: 8, reportCount: n }] }]); return { usagePage, usage, type: 1, children: [], inputReports: r(i, 32), outputReports: r(o, 32), featureReports: r(f, 16) }; };

  const HIDDevice = native(class HIDDevice extends EventTarget {
    #o = false; #h = null;
    constructor(vendorId, productId, productName, collections) { super(); Object.assign(this, { vendorId, productId, productName, collections }); }
    get opened() { return this.#o; }
    set oninputreport(f) { if (this.#h) this.removeEventListener("inputreport", this.#h); this.#h = f; if (f) this.addEventListener("inputreport", f); }
    report(id, bytes) { const e = new Event("inputreport"); Object.assign(e, { device: this, reportId: id, data: new DataView(Uint8Array.from(bytes).buffer) }); truth("in", this.productId, id, hex(e.data)); this.dispatchEvent(e); }
    open() { return later(1, () => { this.#o = true; truth("open", this.productId); }); }
    close() { return later(1, () => { this.#o = false; truth("close", this.productId); }); }
    sendReport(id, data) {
      if (!this.#o) return Promise.reject(new DOMException("The device must be opened first.", "InvalidStateError"));
      const h = hex(data), first = parseInt(h.slice(0, 2), 16);
      truth("out", this.productId, id, h);
      if (first === 0xdd) return later(1, () => { throw new DOMException("Failed to write the report.", "NotAllowedError"); });
      return later(0, () => {
        if (first === 0xee) return restart("boot");
        if (first === 0x99) return restart("app");
        this.report(id, [first ^ 0x80, 1, 2, 3]);
        if (first === 0x01 && this.productId === 0x105c) this.report(1, [0, 0, 0x04, 0x05, 0x06]);     // someone types
      });
    }
    sendFeatureReport(id, data) { if (!this.#o) return Promise.reject(new DOMException("The device must be opened first.", "InvalidStateError")); truth("fout", this.productId, id, hex(data)); return later(1, () => {}); }
    receiveFeatureReport(id) { return later(2, () => { const d = Uint8Array.from([id, 9, 8, 7, 6]); truth("fin", this.productId, id, hex(d)); return new DataView(d.buffer); }); }
  });
  const APP = () => new HIDDevice(0x373b, 0x105c, "Pretend 68", [col(1, 6, 1, 1), col(0xff60, 0x61, 4, 4, 5)]);
  const BOOT = () => new HIDDevice(0x373b, 0x2045, "Pretend updater", [col(0xff00, 1, 0, 0)]);
  const here = () => (store("mode") === "boot" ? BOOT() : APP());
  let dev = here();
  const HID = native(class HID extends EventTarget {
    getDevices() { return later(1, () => [dev]); }
    requestDevice({ filters }) { return later(1, () => (filters.some((f) => f.vendorId === dev.vendorId) ? [dev] : [])); }
  });
  const hid = new HID();
  const fire = (type, device) => { const e = new Event(type); e.device = device; truth(type, device.productId); hid.dispatchEvent(e); };
  function restart(mode) {
    store("mode", mode);
    setTimeout(() => fire("disconnect", dev), 5);
    setTimeout(() => { dev = here(); fire("connect", dev); }, 40);
  }

  const USBDevice = native(class USBDevice {
    constructor() { Object.assign(this, { vendorId: 0x2e3c, productId: 0xdf11, productName: "Pretend DFU", configuration: null, configurations: [{ interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xfe, interfaceSubclass: 1, interfaceProtocol: 2, endpoints: [{ endpointNumber: 1, direction: "in", type: "bulk", packetSize: 64 }] }] }] }] }); }
    open() { return later(0, () => truth("open", 0xdf11)); }
    close() { return later(0, () => truth("close", 0xdf11)); }
    selectConfiguration() { return later(0, () => {}); }
    claimInterface() { return later(0, () => {}); }
    releaseInterface() { return later(0, () => {}); }
    selectAlternateInterface() { return later(0, () => {}); }
    clearHalt() { return later(0, () => {}); }
    reset() { return later(0, () => truth("busreset", 0xdf11)); }
    controlTransferOut(s, d) { truth("ctlout", 0xdf11, s.request, s.value, s.index, d ? hex(d) : ""); return later(0, () => ({ status: s.request === 99 ? "stall" : "ok", bytesWritten: d ? d.byteLength : 0 })); }
    controlTransferIn(s, n) { return later(1, () => { const d = new Uint8Array(n).fill(s.request); truth("ctlin", 0xdf11, s.request, s.value, s.index, hex(d)); return { status: "ok", data: new DataView(d.buffer) }; }); }
    transferOut(ep, d) { truth("bulkout", 0xdf11, ep, hex(d)); return later(0, () => ({ status: "ok", bytesWritten: d.byteLength })); }
    transferIn(ep, n) { return later(1, () => { const d = new Uint8Array(n).fill(7); truth("bulkin", 0xdf11, ep | 0x80, hex(d)); return { status: "ok", data: new DataView(d.buffer) }; }); }
  });
  const udev = new USBDevice();
  const USB = native(class USB extends EventTarget { getDevices() { return later(0, () => [udev]); } requestDevice() { return later(0, () => udev); } });

  const SerialPort = native(class SerialPort extends EventTarget {
    #r = null; #w = null;
    getInfo() { return { usbVendorId: 0x1a86, usbProductId: 0x7523 }; }
    open() { return later(0, () => { truth("open", 0x7523); this.#r = new ReadableStream({ start: (c) => { this.c = c; } }); this.#w = new WritableStream({ write: (v) => { truth("bulkout", 0x7523, 0, hex(v)); const b = Uint8Array.from([v[0] ^ 0xff]); truth("bulkin", 0x7523, 0x80, hex(b)); this.c.enqueue(b); } }); }); }
    close() { return later(0, () => truth("close", 0x7523)); }
    setSignals() { return later(0, () => {}); }
    get readable() { return this.#r; }
    get writable() { return this.#w; }
  });
  const port = new SerialPort();
  const Serial = native(class Serial extends EventTarget { getPorts() { return later(0, () => [port]); } requestPort() { return later(0, () => port); } });
  const usb = new USB(), serial = new Serial();
  for (const [k, v] of Object.entries({ hid, usb, serial })) Object.defineProperty(Navigator.prototype, k, { configurable: true, enumerable: true, get: () => v });
}
contextBridge.executeInMainWorld({ func: mock });
