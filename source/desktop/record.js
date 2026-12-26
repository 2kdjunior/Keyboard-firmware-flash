// "Record my keyboard's own update" for the page (app/recordui.mjs): one
// recording at a time, from the maker's web page (catcher.js + recorder.js) or
// from a maker's Windows program (usbrec.js, with updwatch.js keeping the
// firmware files it puts on the disk). Saved in Documents\Soul HE\recordings
// and handed to the page. News goes to the window as "record":
//   { type:"state", mode:"web"|"usb", state:"idle"|"talking"|"updating"|"done"|"recording", ... }
//   { type:"file", item }      a firmware file went by (its bytes with it)
//   { type:"failed", why }     the maker's page did not open
//   { type:"saved", mode, file, trace | bytes, files, status }
//   { type:"empty", mode, why }  nothing to save
const path = require("node:path");
const fs = require("node:fs");
const { openCatcher, allowedUrl } = require("./catcher");
const { Recorder } = require("./recorder");
const { UsbRecorder } = require("./usbrec");
const { UpdaterWatcher, defaultRoots } = require("./updwatch");

const stamp = (d = new Date()) => { const z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`; };
const id16 = (v) => (Number.isInteger(v) && v > 0 && v <= 0xffff ? v : 0);

function registerRecordIpc(ipcMain, getWin, { app, usb = new UsbRecorder(), log = () => {}, tick = 500 } = {}) {
  const docs = () => path.join(app.getPath("documents"), "Soul HE");
  const send = (msg) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send("record", msg); };
  const keep = (name, data) => {
    const folder = path.join(docs(), "recordings");
    fs.mkdirSync(folder, { recursive: true });
    let file = path.join(folder, name);
    for (let n = 2; fs.existsSync(file); n++) file = path.join(folder, name.replace(/(\.[^.]+)$/, `-${n}$1`));
    fs.writeFileSync(file, data);
    return file;
  };
  const withBytes = (item) => { try { return { ...item, bytes: new Uint8Array(fs.readFileSync(item.file)) }; } catch { return item; } };
  let cur = null;                // { mode, rec, win, timer, files, want, stopping }

  // Soul HE's own window shows how far it is; so does the recording window's title
  const TITLE = { idle: "waiting for your keyboard", talking: "keyboard connected", updating: "the update is running, don't unplug", done: "the update looks finished: press Stop in Soul HE" };
  function report() {
    if (!cur) return;
    if (cur.mode === "usb") { send({ type: "state", mode: "usb", state: "recording", ms: Date.now() - cur.at, files: cur.files.length }); return; }
    const s = cur.rec.status();
    if (cur.win && !cur.win.isDestroyed() && cur.said !== s.state) {
      cur.said = s.state;
      cur.win.setTitle("Recording: " + TITLE[s.state]);
      log("record", s.state);
    }
    send({ type: "state", mode: "web", ...s });
  }

  ipcMain.handle("record-web", (e, o = {}) => {
    if (cur) throw new Error("A recording is running. Stop it first.");
    const url = String(o.url || "").trim();
    if (!allowedUrl(url)) throw new Error("Only https:// addresses can be opened.");
    const u = new URL(url), want = { vid: id16(o.vid), pid: id16(o.pid) };
    const rec = new Recorder({ site: u.hostname + u.pathname });
    const me = cur = { mode: "web", rec, want, files: [] };
    try {
      const { win } = openCatcher(url, (m) => {
        if (m.type === "caught") { me.files.push(m.item); if (cur === me) send({ type: "file", item: withBytes(m.item) }); }
        else if (m.type === "failed") send({ type: "failed", why: m.why });
        else if (m.type === "closed" && cur === me) finish();       // closing the maker's window is Stop
      }, { want, recorder: rec });
      me.win = win;
    } catch (err) { cur = null; throw err; }
    me.timer = setInterval(report, tick);
    report();
    return { ok: true };
  });

  function finish() {
    const me = cur;
    cur = null;
    clearInterval(me.timer);
    if (me.win && !me.win.isDestroyed()) { me.win.forceClose = true; me.win.destroy(); }
    const status = me.rec.status(), trace = me.rec.trace();
    if (!status.sent) { const r = { type: "empty", mode: "web", why: "Nothing was sent to a keyboard." }; send(r); return r; }
    const file = keep(`${stamp()}_${trace.site.split("/")[0].replace(/[^\w.-]+/g, "_")}.json`, JSON.stringify(trace));
    log("record", `saved web recording, ${trace.events.length} events, ${status.updated} bytes of update`);
    const r = { type: "saved", mode: "web", file, trace, files: me.files.map(withBytes), status };
    send(r);
    return r;
  }

  ipcMain.handle("record-usb-status", () => usb.status());
  ipcMain.handle("record-usb", async (e, o = {}) => {
    if (cur) throw new Error("A recording is running. Stop it first.");
    const me = cur = { mode: "usb", want: { vid: id16(o.vid), pid: id16(o.pid) }, files: [], at: Date.now() };
    let r;
    try { r = await usb.start(); } catch (err) { r = { ok: false, why: "failed", note: err.message }; }
    if (!r.ok) { cur = null; return r; }
    me.at = Date.now();
    // the file catcher runs along: some updaters leave the firmware on the disk
    me.watch = new UpdaterWatcher({
      roots: defaultRoots(app), destRoot: path.join(docs(), "caught-firmware"), maxMs: 20 * 60 * 1000,
      exclude: [docs(), app.getPath("userData"), ...(usb.dir ? [usb.dir] : [])],
      notify: (m) => { if (m.type === "caught") { me.files.push(m.item); send({ type: "file", item: withBytes(m.item) }); } },
    });
    try { me.watch.start(); } catch { /* the recording itself is what matters */ }
    me.timer = setInterval(report, tick);
    report();
    return r;
  });

  async function finishUsb() {
    const me = cur;
    if (me.stopping) return me.stopping;
    return (me.stopping = (async () => {
      clearInterval(me.timer);
      try { me.watch?.stop("user"); } catch { /* fine */ }
      let r;
      try {
        const c = await usb.stop(me.want);
        if (!c || !c.devices.some((d) => d.sent)) r = { type: "empty", mode: "usb", why: "Your keyboard is not in the recording. Start the recording first, then run the update." };
        else {
          const file = keep(`${stamp()}_usb.pcap`, c.pcap);
          log("record", `saved USB recording, ${c.kept} packets kept, ${c.left} left out`);
          r = { type: "saved", mode: "usb", file, bytes: new Uint8Array(c.pcap), files: me.files.map(withBytes), status: { devices: c.devices, kept: c.kept, left: c.left } };
        }
      } catch (err) { r = { type: "empty", mode: "usb", why: "The recording could not be read: " + err.message }; }
      cur = null;
      send(r);
      return r;
    })());
  }

  // Stop and save. While a firmware is going over it is not stopped (force: anyway)
  ipcMain.handle("record-stop", async (e, force = false) => {
    if (!cur) return null;
    if (cur.mode === "usb") { await finishUsb(); return { ok: true }; }
    if (cur.rec.state() === "updating" && force !== true) return { ok: false, why: "updating" };
    finish();
    return { ok: true };
  });

  return {
    get busy() { return !!cur; },
    get updating() { return !!cur && cur.mode === "web" && cur.rec.state() === "updating"; },
    // leaving the program: a web recording is saved, a USB one ended
    quit() { if (!cur) return; if (cur.mode === "web") finish(); else { clearInterval(cur.timer); cur.watch?.stop("quit"); usb.quit(); } },
  };
}
module.exports = { registerRecordIpc };
