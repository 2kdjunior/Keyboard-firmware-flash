// One recording of a maker's updater: takes what desktop/recpreload.js reports
// from the maker's page (over reloads, frames and pop-ups) and keeps it as the
// "soulhe-trace" that app/learn reads:
//   { format:"soulhe-trace", v:1, source, site, when,
//     devices:[{ id, vid, pid, name, collections }],
//     events:[{ t, d, k, r, h, bm, req, val, idx, ep, status }], files, notes }
// t is milliseconds from the start. An event that has to be waited for
// (fin, ctlin, bulkin) is written when its answer came; one that is sent (out,
// fout, ctlout, bulkout) when it was sent, with dt = how long it took and
// status = why it failed, if it did. WebUSB housekeeping (claim, config, alt,
// release, clearhalt) and WebSerial signals are in `notes`, each with `at` =
// the number of events before it.
//
// It also says how far the update is: idle, talking, updating, done.
// Plain Node: desktop/tests/record_state_check.js runs it.
const SENT = new Set(["out", "fout", "ctlout", "bulkout"]);
const GOT = new Set(["in", "fin", "ctlin", "bulkin"]);
const EVENTS = new Set(["open", "close", "gone", "back", "busreset", ...SENT, ...GOT]);
const NOTES = new Set(["claim", "config", "alt", "release", "clearhalt", "signals"]);

// What counts as a firmware being written: this much real data (the padding at
// the end of a packet left out), with no long pause in it
const BURST_BYTES = 12 * 1024, BURST_GAP = 4000;
const SETTLED = 1500;      // quiet this long after the keyboard came back: done
const QUIET = 12000;       // quiet this long without coming back: most likely done
const MAX_CHARS = 256 * 1024 * 1024;   // hex kept at most

// Bytes in a packet once its padding (one byte repeated to the end) is off
function payload(h) {
  let n = h.length;
  if (n < 4) return n / 2;
  const pad = h.slice(-2);
  if (pad !== "00" && pad !== "ff") return n / 2;
  while (n >= 2 && h[n - 2] === pad[0] && h[n - 1] === pad[1]) n -= 2;
  return n / 2;
}

class Recorder {
  constructor({ source = "webhid", site = "", now = Date.now } = {}) {
    this.now = now;
    this.t0 = now();
    this.source = source; this.site = site;
    this.when = new Date(this.t0).toISOString();
    this.devices = []; this.byKey = new Map();
    this.pages = new Map();          // page id -> { ids: Map(number -> device id), sent: Map(n -> event) }
    this.events = []; this.notes = []; this.files = [];
    this.chars = 0; this.left = 0; this.sent = 0; this.got = 0; this.bytes = 0;
    this.burst = 0; this.lastSent = 0; this.lastAny = 0; this.big = 0; this.updated = 0; this.back = false;
  }

  add(page, text) {
    let e;
    try { e = JSON.parse(text); } catch { return; }
    if (!e || typeof e !== "object" || typeof e.k !== "string") return;
    let pg = this.pages.get(page);
    if (!pg) this.pages.set(page, pg = { ids: new Map(), sent: new Map() });
    const { n, k, t, d: num, of, ...rest } = e;
    if (k === "device") {
      const { api, vid, pid, name, collections, interfaces } = rest;
      const key = JSON.stringify([api, vid, pid, name, collections, interfaces || null]);
      let dev = this.byKey.get(key);
      if (!dev) {
        dev = { id: "d" + (this.devices.length + 1), vid, pid, name: String(name || "").slice(0, 120), collections: collections || [] };
        if (interfaces) dev.interfaces = interfaces;
        if (api && api !== "webhid") dev.api = api;
        this.devices.push(dev); this.byKey.set(key, dev);
      }
      pg.ids.set(num, dev.id);
      return;
    }
    if (k === "+") {
      const ev = pg.sent.get(of);
      pg.sent.delete(of);
      if (ev) { if (rest.dt >= 0) ev.dt = Math.round(rest.dt * 1000) / 1000; if (rest.status) ev.status = rest.status; }
      return;
    }
    const ev = { t: Math.max(0, Math.round((t - this.t0) * 1000) / 1000), d: pg.ids.get(num) || null, k, ...rest };
    if (NOTES.has(k)) { this.notes.push({ at: this.events.length, ...ev }); return; }
    if (!EVENTS.has(k)) return;
    const size = (ev.h || "").length;
    if (this.chars + size > MAX_CHARS) { this.left++; return; }      // far past any update
    this.chars += size;
    this.events.push(ev);
    if (SENT.has(k)) pg.sent.set(n, ev);
    this.step(ev);
  }

  step(ev) {
    const now = this.now();
    this.lastAny = now;
    if (SENT.has(ev.k)) {
      this.sent++; this.bytes += (ev.h || "").length / 2;
      const p = payload(ev.h || "");
      if (now - this.lastSent > BURST_GAP) this.burst = 0;
      this.lastSent = now;
      if (p >= 12) this.burst += p;
      if (this.burst >= BURST_BYTES) { this.big = now; this.updated = Math.max(this.updated, this.burst); this.back = false; }
    } else if (GOT.has(ev.k)) this.got++;
    else if (ev.k === "gone" || ev.k === "back" || (ev.k === "open" && !ev.status)) {
      this.burst = 0;                          // what follows is a new talk
      if (this.big && ev.k !== "gone") this.back = true;
    }
  }

  // idle: nothing sent yet. talking: the page and the keyboard talk.
  // updating: a firmware is going over. done: it went over and the keyboard
  // came back (sure), or nothing has happened for a while (not sure).
  state() {
    if (!this.sent) return "idle";
    if (!this.big) return "talking";
    const now = this.now();
    if (this.back && now - this.big > SETTLED) return "done";
    return now - this.big > QUIET ? "done" : "updating";
  }

  status() {
    const ids = [];
    for (const d of this.devices) if (!ids.some((x) => x.vid === d.vid && x.pid === d.pid)) ids.push({ vid: d.vid, pid: d.pid, name: d.name });
    return { state: this.state(), sure: this.back, sent: this.sent, got: this.got, bytes: this.bytes, updated: this.updated, ms: this.now() - this.t0, devices: ids, files: this.files.length };
  }

  file(f) { this.files.push({ name: f.name, url: String(f.url || "").split("?")[0], sha256: f.sha256, size: f.size }); }

  trace() {
    const used = new Set(this.devices.map((d) => d.api || "webhid"));
    const source = this.events.some((e) => /^(ctl|bulk)/.test(e.k)) ? (used.has("webusb") ? "webusb" : "webserial") : this.source;
    return { format: "soulhe-trace", v: 1, source, site: this.site, when: this.when, devices: this.devices, events: this.events, files: this.files, notes: this.notes, ...(this.left ? { left: this.left } : {}) };
  }
}

module.exports = { Recorder, payload, BURST_BYTES, BURST_GAP, SETTLED, QUIET };
