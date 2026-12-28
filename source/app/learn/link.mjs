// The wires for app/learn: one small interface over WebHID, WebUSB and
// pretend keyboards.
//
//   send(ch, bytes)          the PC sends
//   read(ch, bytes, length)  the PC asks (feature report, control read) -> bytes, or null when refused
//   next(ms, ch)             what the keyboard sends by itself -> { ch, bytes } or null after ms
//   drop()                   throws away what has come in and nobody asked for yet -> [{ ch, bytes }]
//   close()
//
// ch and bytes are as in trace.mjs: control transfers carry wValue and wIndex
// (and the length, for reads) in front of the data.
//
// This program is free software: you can redistribute it and/or modify it under
// the terms of the GNU General Public License as published by the Free Software
// Foundation, either version 3 of the License, or (at your option) any later
// version. See <https://www.gnu.org/licenses/>.
// (.buffer, not ArrayBuffer.isView: V8 13.6, in Node 24 and Chrome 136, sometimes says no to a DataView once
// the code is compiled, and a whole report became one of 0 bytes)
const u8 = (d) => (d instanceof Uint8Array ? d : d?.buffer ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d || 0));

function inbox() {
  const q = [], wait = [];
  return {
    put(x) { const w = wait.shift(); if (w) w(x); else q.push(x); },
    get(ms) {
      if (q.length) return Promise.resolve(q.shift());
      return new Promise((res) => {
        const w = (x) => { clearTimeout(t); res(x); };
        const t = setTimeout(() => { const i = wait.indexOf(w); if (i >= 0) wait.splice(i, 1); res(null); }, ms);
        wait.push(w);
      });
    },
    clear() { return q.splice(0); },
  };
}

// A browser waits without end for a keyboard that takes nothing more
const STUCK = 30000;
function inTime(job) {
  let t;
  return Promise.race([job, new Promise((_, no) => { t = setTimeout(() => no(new Error("The keyboard takes no more messages. Unplug it, plug it back in and try again.")), STUCK); })]).finally(() => clearTimeout(t));
}
const ends = (l) => ({ ...l, send: (...a) => inTime(l.send(...a)), read: (...a) => inTime(l.read(...a)) });

const LISTS = { out: "outputReports", in: "inputReports", fout: "featureReports", fin: "featureReports" };
const idsOf = (d, l) => (d.collections || []).flatMap((c) => (c[l] || []).map((r) => r.reportId || 0));

// devices: one opened HIDDevice, or all the parts (interfaces) of one keyboard
export function hidLink(devices, { collections = null } = {}) {
  const list = Array.isArray(devices) ? devices : [devices];
  const box = inbox(), cache = new Map();
  const wanted = new Set((collections || []).map((c) => `${c.usagePage}:${c.usage}`));
  const like = (d) => (d.collections || []).filter((c) => wanted.has(`${c.usagePage}:${c.usage}`)).length;
  // which part has this report; a recording without report IDs has them as the first byte
  const pick = (k, r) => {
    const key = `${k}:${r}`;
    if (!cache.has(key)) {
      const l = LISTS[k];
      let fit = list.filter((d) => idsOf(d, l).includes(r));
      let inside = false;
      if (!fit.length && r === 0) { fit = list.filter((d) => idsOf(d, l).some((x) => x)); inside = fit.length > 0; }
      if (!fit.length) fit = list;
      fit = [...fit].sort((a, b) => like(b) - like(a));
      cache.set(key, { dev: fit[0], inside });
    }
    return cache.get(key);
  };
  const on = list.map((d) => { const f = (e) => box.put({ r: e.reportId || 0, b: Uint8Array.from(u8(e.data)) }); d.addEventListener("inputreport", f); return () => d.removeEventListener?.("inputreport", f); });
  return ends({
    async send(ch, b) {
      const { dev, inside } = pick(ch.k, ch.r || 0);
      const r = inside ? b[0] : ch.r || 0, d = inside ? b.slice(1) : b;
      if (ch.k === "out") await dev.sendReport(r, d); else if (ch.k === "fout") await dev.sendFeatureReport(r, d); else throw new Error("This recording needs a USB connection of another kind (WebUSB).");
    },
    async read(ch, _b, len) {
      if (ch.k !== "fin") throw new Error("This recording needs a USB connection of another kind (WebUSB).");
      const { dev } = pick(ch.k, ch.r || 0);
      const a = Uint8Array.from(u8(await dev.receiveFeatureReport(ch.r || 0)));
      return a.length === len + 1 && a[0] === (ch.r || 0) ? a.slice(1) : a;          // browsers put the report's number in front
    },
    async next(ms, ch) {
      const x = await box.get(ms);
      if (!x) return null;
      if (ch && !ch.r && x.r && pick("in", 0).inside) { const b = new Uint8Array(x.b.length + 1); b[0] = x.r; b.set(x.b, 1); return { ch: { k: "in", r: 0 }, bytes: b }; }
      return { ch: { k: "in", r: x.r }, bytes: x.b };
    },
    drop() { return box.clear().map((x) => ({ ch: { k: "in", r: x.r }, bytes: x.b })); },
    close() { for (const f of on) f(); },
  });
}

const TYPES = ["standard", "class", "vendor"], WHO = ["device", "interface", "endpoint", "other"];
// dev: an opened USBDevice with the interface claimed
export function usbLink(dev, { packet = 512 } = {}) {
  const pend = new Map();
  const setup = (ch, b) => ({ requestType: TYPES[(ch.bm >> 5) & 3], recipient: WHO[Math.min(3, ch.bm & 31)], request: ch.req, value: b[0] | (b[1] << 8), index: b[2] | (b[3] << 8) });
  const ok = (r, what) => { if (r && r.status && r.status !== "ok") throw new Error(`The keyboard refused ${what} (${r.status}).`); return r; };
  return ends({
    async send(ch, b) {
      if (ch.k === "bulkout") return void ok(await dev.transferOut(ch.ep, b), "a message");
      if (ch.k !== "ctlout") throw new Error("This recording needs a USB connection of another kind (WebHID).");
      const s = setup(ch, b);
      if (ch.bm === 1 && ch.req === 11) return void await dev.selectAlternateInterface(s.index, s.value);
      ok(await dev.controlTransferOut(s, b.slice(4)), "a message");
    },
    async read(ch, b) {
      if (ch.k !== "ctlin") throw new Error("This recording needs a USB connection of another kind (WebHID).");
      const r = await dev.controlTransferIn(setup(ch, b), b[4] | (b[5] << 8));
      return r.status && r.status !== "ok" ? null : Uint8Array.from(u8(r.data));
    },
    async next(ms, ch) {
      if (!ch || ch.k !== "bulkin") return null;
      let p = pend.get(ch.ep);                                    // a read that ran out of time is still there: keep it
      if (!p) { const read = { got: null }; p = read.p = dev.transferIn(ch.ep, packet).then((r) => (read.got = { r }), (e) => (read.got = { e })); pend.set(ch.ep, read); } else p = p.p;
      let t; const late = new Promise((res) => { t = setTimeout(() => res(null), ms); });
      const x = await Promise.race([p, late]);
      clearTimeout(t);
      if (!x) return null;
      pend.delete(ch.ep);
      if (x.e) throw x.e;
      ok(x.r, "a read");
      return { ch, bytes: Uint8Array.from(u8(x.r.data)) };
    },
    drop() {
      const out = [];
      for (const [ep, x] of [...pend]) if (x.got?.r?.data) { pend.delete(ep); out.push({ ch: { k: "bulkin", ep }, bytes: Uint8Array.from(u8(x.got.r.data)) }); }
      return out;
    },
    close() {},
  });
}

// device: { send(ch, bytes, say), read(ch, bytes) } where say(ch, bytes) is the
// keyboard answering. No real time passes.
export function pretendLink(device) {
  const q = [];
  let t = 0;
  const say = (ch, bytes) => q.push({ ch, bytes: Uint8Array.from(bytes) });
  return {
    now: () => t, sleep: async (ms) => { t += ms; device.tick?.(ms, say); },
    async send(ch, b) { t += 0.1; await device.send(ch, Uint8Array.from(b), say); },
    async read(ch, b) { t += 0.1; const a = await device.read(ch, Uint8Array.from(b)); return a ? Uint8Array.from(a) : null; },
    drop: () => q.splice(0),
    async next(ms) { if (q.length) return q.shift(); t += ms; device.tick?.(ms, say); return q.shift() || null; },
    close() {},
  };
}
