// Runs before the maker's own scripts in every page and frame of the recording
// window (desktop/catcher.js). It puts a listener on the browser's USB calls
// (WebHID, WebUSB, WebSerial) in the page's own world, so the recording has
// every packet the maker's updater sends and gets, byte for byte.
//
// The page must not feel it:
//  - each browser function is replaced by a Proxy of itself: same name, same
//    length, still prints as native code, same "this", same errors;
//  - the page gets the very same promise the browser made (never a new one),
//    so results, order and timing stay as they were;
//  - nothing is added to the page's global names;
//  - a fault in here is swallowed: the call to the browser always goes through.
//
// No typing: an input report that belongs to a keyboard, mouse or media-key
// part of the device is dropped here, before it leaves the page.
//
// A sandboxed preload can't load other files, so it is all in this one.
const { contextBridge, ipcRenderer } = require("electron");

/* eslint-disable no-undef -- this function runs in the page */
function wrap(send) {
  const now = () => performance.timeOrigin + performance.now();
  const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  const hex = (src) => {
    let u;
    if (src instanceof ArrayBuffer) u = new Uint8Array(src);
    else if (ArrayBuffer.isView(src)) u = new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
    else return null;
    let s = "";
    for (let i = 0; i < u.length; i++) s += HEX[u[i]];
    return s;
  };
  let seq = 0;
  const emit = (o) => { try { send(JSON.stringify({ t: now(), n: ++seq, ...o })); } catch { /* never the page's problem */ } return seq; };
  const quiet = (f) => { try { return f(); } catch { return undefined; } };
  const bad = (e) => String(e && e.name ? e.name + ": " + e.message : e).slice(0, 160);
  // how a call sent earlier ended: only written down when it failed, or how long it took
  const after = (n, t0) => [() => emit({ k: "+", of: n, dt: now() - t0 }), (e) => emit({ k: "+", of: n, dt: now() - t0, status: bad(e) })];
  const swap = (proto, name, handler) => quiet(() => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d || typeof d.value !== "function") return;
    Object.defineProperty(proto, name, { ...d, value: new Proxy(d.value, { apply: handler }) });
  });
  const listen = EventTarget.prototype.addEventListener;

  // Every device object gets one number per page; the program joins the same
  // device over reloads by its IDs, name and parts.
  const ids = new WeakMap();
  let count = 0;

  //---------------------------------------------------------------- WebHID
  const TYPING = (c) => c.usagePage === 0x07 || c.usagePage === 0x0c || (c.usagePage === 0x01 && [0x01, 0x02, 0x06, 0x07, 0x80].includes(c.usage));
  const parts = (d) => (d.collections || []).map((c) => {
    const reps = (l) => (l || []).map((r) => ({ id: r.reportId, bytes: Math.ceil((r.items || []).reduce((n, i) => n + (i.reportSize || 0) * (i.reportCount || 0), 0) / 8) }));
    return { usagePage: c.usagePage, usage: c.usage, inputReports: reps(c.inputReports), outputReports: reps(c.outputReports), featureReports: reps(c.featureReports) };
  });
  const hidId = (d) => {
    if (!d || typeof d !== "object") return 0;
    let id = ids.get(d);
    if (id) return id;
    ids.set(d, id = ++count);
    const cols = quiet(() => parts(d)) || [];
    emit({ k: "device", d: id, api: "webhid", vid: d.vendorId, pid: d.productId, name: d.productName || "", collections: cols });
    const typing = new Set(), other = new Set();
    for (const c of cols) for (const r of c.inputReports) (TYPING(c) ? typing : other).add(r.id);
    const drop = (rid) => typing.has(rid) || (!other.has(rid) && cols.length > 0 && cols.every(TYPING));
    quiet(() => listen.call(d, "inputreport", (e) => quiet(() => {
      if (!drop(e.reportId)) emit({ k: "in", d: id, r: e.reportId, h: hex(e.data) });
    })));
    return id;
  };
  if (typeof HIDDevice === "function" && navigator.hid) {
    const P = HIDDevice.prototype;
    for (const [name, k] of [["sendReport", "out"], ["sendFeatureReport", "fout"]]) swap(P, name, (f, self, a) => {
      const h = quiet(() => hex(a[1]));
      if (h == null) return Reflect.apply(f, self, a);       // not a packet: the browser says no by itself
      const n = quiet(() => emit({ k, d: hidId(self), r: Number(a[0]), h })), t0 = now();
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then(...after(n, t0)));
      return p;
    });
    swap(P, "receiveFeatureReport", (f, self, a) => {
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then((v) => quiet(() => emit({ k: "fin", d: hidId(self), r: Number(a[0]), h: hex(v) })), (e) => emit({ k: "fin", d: hidId(self), r: Number(a[0]), h: "", status: bad(e) })));
      return p;
    });
    for (const name of ["open", "close"]) swap(P, name, (f, self, a) => {
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then(() => emit({ k: name, d: hidId(self) }), (e) => emit({ k: name, d: hidId(self), status: bad(e) })));
      return p;
    });
    const H = Object.getPrototypeOf(navigator.hid);
    for (const name of ["getDevices", "requestDevice"]) swap(H, name, (f, self, a) => {
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then((l) => quiet(() => l.forEach(hidId)), () => {}));
      return p;
    });
    quiet(() => listen.call(navigator.hid, "connect", (e) => quiet(() => emit({ k: "back", d: hidId(e.device) }))));
    quiet(() => listen.call(navigator.hid, "disconnect", (e) => quiet(() => emit({ k: "gone", d: hidId(e.device) }))));
  }

  //---------------------------------------------------------------- WebUSB
  const usbId = (d) => {
    if (!d || typeof d !== "object") return 0;
    let id = ids.get(d);
    if (id) return id;
    ids.set(d, id = ++count);
    const ifaces = quiet(() => (d.configuration || d.configurations[0]).interfaces.map((i) => {
      const a = i.alternate || i.alternates[0];
      return { n: i.interfaceNumber, cls: a.interfaceClass, sub: a.interfaceSubclass, proto: a.interfaceProtocol, eps: a.endpoints.map((e) => ({ n: e.endpointNumber | (e.direction === "in" ? 0x80 : 0), type: e.type, size: e.packetSize })) };
    })) || [];
    emit({ k: "device", d: id, api: "webusb", vid: d.vendorId, pid: d.productId, name: d.productName || "", collections: [], interfaces: ifaces });
    return id;
  };
  if (typeof USBDevice === "function" && navigator.usb) {
    const P = USBDevice.prototype;
    const TYPES = { standard: 0, class: 0x20, vendor: 0x40 }, TO = { device: 0, interface: 1, endpoint: 2, other: 3 };
    const setup = (s, dir) => ({ bm: dir | (TYPES[s.requestType] ?? 0) | (TO[s.recipient] ?? 0), req: s.request, val: s.value, idx: s.index });
    swap(P, "controlTransferOut", (f, self, a) => {
      const n = quiet(() => emit({ k: "ctlout", d: usbId(self), ...setup(a[0], 0), h: hex(a[1]) || "" })), t0 = now();
      const p = Reflect.apply(f, self, a), [ok, no] = after(n, t0);
      quiet(() => p.then((r) => (r.status === "ok" ? ok() : no(r.status)), no));
      return p;
    });
    swap(P, "controlTransferIn", (f, self, a) => {
      const s = quiet(() => ({ d: usbId(self), ...setup(a[0], 0x80), len: a[1] }));
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then((r) => emit({ k: "ctlin", ...s, h: hex(r.data) || "", ...(r.status === "ok" ? {} : { status: r.status }) }), (e) => emit({ k: "ctlin", ...s, h: "", status: bad(e) })));
      return p;
    });
    swap(P, "transferOut", (f, self, a) => {
      const n = quiet(() => emit({ k: "bulkout", d: usbId(self), ep: Number(a[0]), h: hex(a[1]) || "" })), t0 = now();
      const p = Reflect.apply(f, self, a), [ok, no] = after(n, t0);
      quiet(() => p.then((r) => (r.status === "ok" ? ok() : no(r.status)), no));
      return p;
    });
    swap(P, "transferIn", (f, self, a) => {
      const s = quiet(() => ({ d: usbId(self), ep: Number(a[0]) | 0x80, len: a[1] }));
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then((r) => emit({ k: "bulkin", ...s, h: hex(r.data) || "", ...(r.status === "ok" ? {} : { status: r.status }) }), (e) => emit({ k: "bulkin", ...s, h: "", status: bad(e) })));
      return p;
    });
    for (const [name, k, arg] of [["open", "open"], ["close", "close"], ["reset", "busreset"], ["selectConfiguration", "config", "val"], ["claimInterface", "claim", "idx"], ["releaseInterface", "release", "idx"], ["selectAlternateInterface", "alt", "idx"], ["clearHalt", "clearhalt", "ep"]])
      swap(P, name, (f, self, a) => {
        const s = quiet(() => ({ k, d: usbId(self), ...(arg ? { [arg]: name === "clearHalt" ? Number(a[1]) | (a[0] === "in" ? 0x80 : 0) : Number(a[0]) } : {}), ...(k === "alt" ? { val: Number(a[1]) } : {}) }));
        const p = Reflect.apply(f, self, a);
        quiet(() => p.then(() => emit(s), (e) => emit({ ...s, status: bad(e) })));
        return p;
      });
    const U = Object.getPrototypeOf(navigator.usb);
    swap(U, "getDevices", (f, self, a) => { const p = Reflect.apply(f, self, a); quiet(() => p.then((l) => quiet(() => l.forEach(usbId)), () => {})); return p; });
    swap(U, "requestDevice", (f, self, a) => { const p = Reflect.apply(f, self, a); quiet(() => p.then((d) => quiet(() => usbId(d)), () => {})); return p; });
    quiet(() => listen.call(navigator.usb, "connect", (e) => quiet(() => emit({ k: "back", d: usbId(e.device) }))));
    quiet(() => listen.call(navigator.usb, "disconnect", (e) => quiet(() => emit({ k: "gone", d: usbId(e.device) }))));
  }

  //---------------------------------------------------------------- WebSerial
  // Bytes go through the port's streams: the reader's and writer's own
  // read()/write() are listened to, for streams that belong to a port. A page
  // that pipes a port's stream gets a pass-through that notes the bytes.
  if (typeof SerialPort === "function" && navigator.serial) {
    const P = SerialPort.prototype;
    const owner = new WeakMap();      // stream, reader or writer -> port
    const serId = (d) => {
      let id = ids.get(d);
      if (id) return id;
      ids.set(d, id = ++count);
      const i = quiet(() => d.getInfo()) || {};
      emit({ k: "device", d: id, api: "webserial", vid: i.usbVendorId || 0, pid: i.usbProductId || 0, name: "", collections: [] });
      return id;
    };
    for (const name of ["open", "close", "setSignals"]) swap(P, name, (f, self, a) => {
      const s = quiet(() => ({ k: name === "setSignals" ? "signals" : name, d: serId(self), ...(name === "close" ? {} : { opt: JSON.stringify(a[0] || {}) }) }));
      const p = Reflect.apply(f, self, a);
      quiet(() => p.then(() => emit(s), (e) => emit({ ...s, status: bad(e) })));
      return p;
    });
    for (const name of ["readable", "writable"]) quiet(() => {
      const d = Object.getOwnPropertyDescriptor(P, name);
      Object.defineProperty(P, name, { ...d, get: new Proxy(d.get, { apply(f, self, a) { const s = Reflect.apply(f, self, a); if (s) quiet(() => owner.set(s, self)); return s; } }) });
    });
    const note = (port, k, v) => quiet(() => emit({ k, d: serId(port), ep: k === "bulkin" ? 0x80 : 0, h: hex(v) || "" }));
    const through = (port, k) => new TransformStream({ transform(v, c) { note(port, k, v); c.enqueue(v); } });
    swap(ReadableStream.prototype, "getReader", (f, self, a) => { const r = Reflect.apply(f, self, a); if (owner.has(self)) owner.set(r, owner.get(self)); return r; });
    swap(WritableStream.prototype, "getWriter", (f, self, a) => { const w = Reflect.apply(f, self, a); if (owner.has(self)) owner.set(w, owner.get(self)); return w; });
    for (const R of [ReadableStreamDefaultReader, ReadableStreamBYOBReader]) swap(R.prototype, "read", (f, self, a) => {
      const p = Reflect.apply(f, self, a), port = owner.get(self);
      if (port) quiet(() => p.then((r) => { if (r.value) note(port, "bulkin", r.value); }, () => {}));
      return p;
    });
    swap(WritableStreamDefaultWriter.prototype, "write", (f, self, a) => { const port = owner.get(self); if (port) note(port, "bulkout", a[0]); return Reflect.apply(f, self, a); });
    const pipeThrough = ReadableStream.prototype.pipeThrough;
    swap(ReadableStream.prototype, "pipeTo", (f, self, a) => {
      let src = self;
      quiet(() => { if (owner.has(self)) src = pipeThrough.call(src, through(owner.get(self), "bulkin")); });
      quiet(() => { if (a[0] && owner.has(a[0])) src = pipeThrough.call(src, through(owner.get(a[0]), "bulkout")); });
      return Reflect.apply(f, src, a);
    });
    swap(ReadableStream.prototype, "pipeThrough", (f, self, a) => {
      let src = self;
      quiet(() => { if (owner.has(self)) src = Reflect.apply(f, self, [through(owner.get(self), "bulkin")]); });
      return Reflect.apply(f, src, a);
    });
    quiet(() => listen.call(navigator.serial, "connect", (e) => quiet(() => emit({ k: "back", d: serId(e.target) }))));
    quiet(() => listen.call(navigator.serial, "disconnect", (e) => quiet(() => emit({ k: "gone", d: serId(e.target) }))));
  }
}
/* eslint-enable no-undef */

// One number per page load, so the program can tell a reloaded page's devices apart
const page = Math.random().toString(36).slice(2);
contextBridge.executeInMainWorld({ func: wrap, args: [(s) => ipcRenderer.send("soul-record", page, s)] });
