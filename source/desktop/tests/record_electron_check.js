// The recorder in the real Electron, against a pretend maker's page and a
// pretend navigator.hid / usb / serial (record_mock.js) that writes down what
// it really got:
//  - the page sees the same with and without the recorder: values, errors,
//    order, and how the browser's functions look;
//  - the recording holds every call, in order, byte for byte; a frame's and a
//    pop-up's too; typed keys are not in it;
//  - a page that reloads half way, with the keyboard back as another USB
//    device, is one recording; the state goes idle, talking, updating, done;
//  - Stop is refused while the firmware goes over; the file is saved.
//   ELECTRON=node_modules/electron/dist/electron
//   SOULHE_CATCHER_TEST=1 xvfb-run -a $ELECTRON --no-sandbox tests/record_electron_check.js
const { app, session, BrowserWindow } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
process.env.SOULHE_CATCHER_TEST = "1";
const docs = fs.mkdtempSync(path.join(os.tmpdir(), "record-"));
app.setPath("documents", docs);
const { openCatcher, Picker } = require("../catcher");
const { registerRecordIpc } = require("../record");

let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
const until = async (f, ms = 20000) => { for (let t = 0; t < ms; t += 20) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } return null; };

// What the maker's page does. It keeps a log of everything it sees.
const COMMON = `
  const log = []; const L = (...a) => log.push(JSON.stringify(a));
  const hx = (d) => [...new Uint8Array(d.buffer, d.byteOffset, d.byteLength)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pkt = (a, n = 32) => { const p = new Uint8Array(n); p.set(a); return p; };
  const post = (name) => fetch("/log/" + name, { method: "POST", body: JSON.stringify({ log, truth: sessionStorage.getItem("truth") || "" }) });
`;
const ALL = COMMON + `(async () => {
  for (const [P, n] of [[HIDDevice.prototype, "sendReport"], [HIDDevice.prototype, "receiveFeatureReport"], [Object.getPrototypeOf(navigator.hid), "requestDevice"], [USBDevice.prototype, "transferOut"], [ReadableStream.prototype, "getReader"]]) {
    const d = Object.getOwnPropertyDescriptor(P, n);
    L(n, d.value.name, d.value.length, d.writable, d.enumerable, d.configurable);
  }
  L(Object.getOwnPropertyNames(window).filter((k) => !/^\\d+$/.test(k)).sort().join().length, Object.keys(navigator.hid), Function.prototype.toString.call(ReadableStream.prototype.getReader).includes("[native code]"));
  let [d] = await navigator.hid.requestDevice({ filters: [{ vendorId: 0x373b }] });
  L((await navigator.hid.getDevices())[0] === d, d instanceof HIDDevice, d.collections.length);
  try { await d.sendReport(4, pkt([1])); } catch (e) { L(e.name, e.message, e instanceof DOMException); }
  await d.open(); L(d.opened);
  d.oninputreport = (e) => L("in", e.reportId, hx(e.data), e.device === d);
  // the order things settle in must not move
  const order = []; const p = d.sendReport(4, pkt([1, 2, 3]));
  p.then(() => order.push("sent")); d.receiveFeatureReport(5).then((v) => order.push("feature " + hx(v)));
  Promise.resolve().then(() => order.push("tick")); order.push("now");
  await p; await wait(10); L(order);
  // the page changes its buffer right after sending: the recording has what was sent
  const b = pkt([1, 7, 7]); const q = d.sendReport(4, b); b.fill(0xcc); L(await q);
  L(await d.sendReport(4, new DataView(pkt([1, 9, 9, 9]).buffer, 1, 3)), await d.sendReport(4, pkt([5, 6]).buffer));
  try { await d.sendReport(4, pkt([0xdd])); } catch (e) { L(e.name, e.message); }
  try { d.sendReport(); L("no throw"); } catch (e) { L(e.name); }
  await d.sendFeatureReport(5, pkt([3, 1, 4], 16)); L(hx(await d.receiveFeatureReport(5)));
  await Promise.all([10, 11, 12, 13].map((i) => d.sendReport(4, pkt([i, i]))));
  await wait(20); await d.close();
  const u = await navigator.usb.requestDevice({ filters: [] });
  await u.open(); await u.selectConfiguration(1); await u.claimInterface(0); await u.selectAlternateInterface(0, 0);
  L(await u.controlTransferOut({ requestType: "class", recipient: "interface", request: 1, value: 2, index: 0 }, pkt([0x21, 0, 0, 0, 8], 64)));
  L(await u.controlTransferOut({ requestType: "vendor", recipient: "device", request: 99, value: 0, index: 0 }));
  L(hx((await u.controlTransferIn({ requestType: "class", recipient: "interface", request: 3, value: 0, index: 0 }, 6)).data));
  L((await u.transferOut(1, pkt([1, 2, 3], 64))).bytesWritten, hx((await u.transferIn(1, 5)).data));
  await u.reset(); await u.close();
  const s = await navigator.serial.requestPort(); await s.open({ baudRate: 115200 });
  L(s.readable === s.readable);
  const w = s.writable.getWriter(), r = s.readable.getReader();
  await w.write(Uint8Array.of(0x41, 0x42)); L(hx((await r.read()).value)); r.releaseLock(); w.releaseLock();
  await new Blob([Uint8Array.of(0x55, 0x66)]).stream().pipeTo(s.writable, { preventClose: true });
  L(hx((await s.readable.pipeThrough(new TransformStream()).getReader().read()).value));
  await s.close();
  await new Promise((go) => { onmessage = go; const f = document.createElement("iframe"); f.src = "/frame"; document.body.append(f); });
  await post("all");
})().catch((e) => { L("page error " + e.stack); post("all"); });`;
const FRAME = COMMON + `(async () => { const [d] = await navigator.hid.getDevices(); await d.open(); await d.sendReport(4, pkt([0x60, 0x61])); await wait(5); await d.close(); parent.postMessage(1, "*"); })();`;
// Two loads of one page: ask, restart in update mode, reload, write, restart
const RELOAD = COMMON + `(async () => {
  const open = async () => { const [d] = await navigator.hid.getDevices(); await d.open(); return d; };
  const back = () => new Promise((r) => navigator.hid.addEventListener("connect", r, { once: true }));
  let x = 5; const rnd = () => (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  if (!sessionStorage.getItem("step")) {
    let d = await open();
    for (let i = 0; i < 40; i++) await d.sendReport(4, pkt([1, i]));
    sessionStorage.setItem("step", "2");
    const b = back(); await d.sendReport(4, pkt([0xee])); await b;
    location.reload();
  } else {
    let d = await open(); let got = 0; d.oninputreport = () => got++;
    for (let i = 0; i < 400; i++) { const p = new Uint8Array(64); for (let j = 0; j < 64; j++) p[j] = rnd(); p[0] = 2; p[63] = 1; await d.sendReport(0, p); }
    await wait(700);
    const b = back(); await d.sendReport(0, pkt([0x99], 64)); await b;
    d = await open(); await d.sendReport(4, pkt([1, 1]));
    await wait(20); L(got); await post("reload");
  }
})().catch((e) => { L("page error " + e.stack); post("reload"); });`;
const POPUP = COMMON + `(async () => { if (location.hash) { const [d] = await navigator.hid.getDevices(); await d.open(); await d.sendReport(4, pkt([0x70, 0x71])); await post("popup"); } else window.open("/popup#2"); })();`;
const logs = {};
const srv = http.createServer((req, res) => {
  const m = /^\/log\/(\w+)/.exec(req.url);
  if (m) { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { logs[m[1]] = JSON.parse(b); res.end(); }); return; }
  res.setHeader("content-type", "text/html");
  const js = { "/all": ALL, "/frame": FRAME, "/reload": RELOAD, "/popup": POPUP }[req.url.split("?")[0]];
  res.end(js ? `<!doctype html><title>Maker</title><body><script>${js}</script>` : "");
});

// The mock's list and the trace, both as [kind, pid, ...] lines
const lines = (t) => t.split("\n").filter(Boolean).map((l) => JSON.parse(l));
function asTruth(trace) {
  const pid = Object.fromEntries(trace.devices.map((d) => [d.id, d.pid]));
  const K = { gone: "disconnect", back: "connect" };
  return trace.events.filter((e) => !(/^(open|close)$/.test(e.k) && e.status) && !(e.k === "out" && /InvalidState/.test(e.status || ""))).map((e) => {
    const k = K[e.k] || e.k, p = pid[e.d];
    if (/^ctl/.test(k)) return [k, p, e.req, e.val, e.idx, e.h];
    if (/^bulk/.test(k)) return [k, p, e.ep, e.h];
    if (/^(in|out|fin|fout)$/.test(k)) return [k, p, e.r, e.h];
    return [k, p];
  });
}
const noTyping = (l) => l.filter((x) => !(x[0] === "in" && x[1] === 0x105c && x[2] === 1));
const firstDiff = (a, b) => { const i = a.findIndex((x, j) => JSON.stringify(x) !== JSON.stringify(b[j])); return i < 0 ? `${a.length} vs ${b.length}` : `at ${i}: ${JSON.stringify(a[i])?.slice(0, 160)} vs ${JSON.stringify(b[i])?.slice(0, 160)}`; };

app.on("window-all-closed", () => {});
app.whenReady().then(() => srv.listen(0, "127.0.0.1", async () => {
  const base = `http://127.0.0.1:${srv.address().port}`;
  session.fromPartition("catcher").registerPreloadScript({ type: "frame", filePath: path.join(__dirname, "record_mock.js") });
  const handlers = {}, news = [];
  const main = new BrowserWindow({ show: false });
  const send = main.webContents.send.bind(main.webContents);
  main.webContents.send = (ch, m) => { if (ch === "record") news.push(m); else send(ch, m); };
  const rec = registerRecordIpc({ handle: (ch, f) => { handlers[ch] = (...a) => f({}, ...a); } }, () => main, { app, tick: 50 });
  const catcherWindows = () => BrowserWindow.getAllWindows().filter((w) => w !== main);

  // 1. The page without, then with the recorder
  const plain = openCatcher(base + "/all", () => {});
  await until(() => logs.all); const before = logs.all; delete logs.all;
  plain.win.destroy();
  await handlers["record-web"]({ url: base + "/all?second", vid: 0x373b, pid: 0x105c });
  await until(() => logs.all); const after = logs.all;
  ok(before.log.length > 25 && !before.log.some((l) => /page error/.test(l)), "the pretend page ran through", before.log.at(-1));
  ok(JSON.stringify(after.log) === JSON.stringify(before.log), "the page sees exactly the same with the recorder on (values, errors, order, function shapes)", firstDiff(before.log, after.log));
  ok(JSON.stringify(lines(after.truth)) === JSON.stringify(lines(before.truth)), "the keyboard gets exactly the same", firstDiff(lines(before.truth), lines(after.truth)));
  let twice = false; try { await handlers["record-web"]({ url: base }); } catch (e) { twice = /running/.test(e.message); }
  ok(twice, "one recording at a time");
  const stopped = await handlers["record-stop"]();
  let saved = news.find((m) => m.type === "saved");
  ok(stopped.ok && saved && fs.existsSync(saved.file) && path.dirname(saved.file) === path.join(docs, "Soul HE", "recordings"), "Stop saves it in Documents\\Soul HE\\recordings");
  ok(!catcherWindows().length, "and closes the maker's window");
  const t1 = JSON.parse(fs.readFileSync(saved.file, "utf8")), got = asTruth(t1), want = noTyping(lines(after.truth));
  ok(want.length >= 40 && JSON.stringify(got) === JSON.stringify(want), `the recording has all ${want.length} calls in order, byte for byte (HID, USB, serial, and a frame's)`, firstDiff(want, got));
  const kinds = new Set(t1.events.map((e) => e.k));
  ok(["open", "close", "in", "out", "fin", "fout", "ctlout", "ctlin", "bulkout", "bulkin", "busreset"].every((k) => kinds.has(k)), "of every kind", [...kinds].join());
  ok(!JSON.stringify(t1.events).includes("0000040506") && after.log.some((l) => l.includes("0000040506")), "typed keys reach the page but not the recording");
  ok(t1.format === "soulhe-trace" && t1.v === 1 && t1.devices[0].vid === 0x373b && t1.devices[0].collections[1].usagePage === 0xff60 && t1.devices[0].collections[1].outputReports[0].bytes === 32, "devices with their parts and report sizes");
  ok(t1.events.every((e, i) => typeof e.t === "number" && e.t >= 0 && (!i || e.t >= t1.events[i - 1].t - 1)), "times in ms from the start, in order");
  ok(t1.events.some((e) => e.k === "out" && /NotAllowedError/.test(e.status)) && t1.events.some((e) => e.k === "ctlout" && e.req === 99 && e.bm === 0x40 && e.status === "stall") && t1.events.some((e) => e.k === "ctlout" && e.bm === 0x21), "a failed write says why; request types are right");
  ok(t1.notes.some((n) => n.k === "claim" && n.idx === 0) && t1.notes.some((n) => n.k === "alt"), "claimed interfaces are noted");

  // 2. A reload half way, with the keyboard back as its update mode
  news.length = 0;
  await handlers["record-web"]({ url: base + "/reload", vid: 0x373b, pid: 0x105c });
  await until(() => news.some((m) => m.state === "updating"));
  const early = await handlers["record-stop"]();
  ok(early.ok === false && early.why === "updating" && catcherWindows().length === 1, "Stop is refused while the firmware goes over");
  await until(() => logs.reload);
  await until(() => news.some((m) => m.state === "done"), 8000);
  const states = news.filter((m) => m.type === "state").map((m) => m.state).filter((s, i, a) => s !== a[i - 1]);
  ok(states.join() === "idle,talking,updating,done", "state: idle, talking, updating, done", states.join());
  ok(news.filter((m) => m.type === "state").at(-1).sure === true, "done for sure: the keyboard came back");
  ok(/finished/.test(catcherWindows()[0].getTitle()), "the maker's window says so too: " + catcherWindows()[0].getTitle());
  catcherWindows()[0].close();                                  // closing the maker's window is Stop as well
  saved = await until(() => news.find((m) => m.type === "saved"));
  const t2 = saved.trace, want2 = noTyping(lines(logs.reload.truth)), got2 = asTruth(t2);
  ok(want2.length > 840 && JSON.stringify(got2) === JSON.stringify(want2), `one recording over the reload: all ${want2.length} calls in order`, firstDiff(want2, got2));
  ok(t2.devices.map((d) => d.pid.toString(16)).join() === "105c,2045", "two devices: the keyboard (once, before and after) and its update mode", t2.devices.map((d) => d.pid.toString(16)).join());
  ok(saved.status.updated > 20000, "it saw the firmware: " + saved.status.updated + " bytes");

  // 3. A pop-up window is recorded too; nothing sent is nothing saved
  news.length = 0;
  await handlers["record-web"]({ url: base + "/popup" });
  await until(() => logs.popup);
  await until(() => news.some((m) => m.sent));
  await handlers["record-stop"]();
  ok(news.find((m) => m.type === "saved")?.trace.events.some((e) => e.h?.startsWith("7071")) && !catcherWindows().length, "a pop-up of the maker's page is recorded, and closed with it");
  news.length = 0;
  await handlers["record-web"]({ url: base + "/nothing" });
  await handlers["record-stop"]();
  ok(news.some((m) => m.type === "empty") && !news.some((m) => m.type === "saved") && !rec.busy, "nothing sent: nothing saved, and it says so");

  // 4. The device picker
  const D = (id, vendorId, productId, name) => ({ deviceId: id, vendorId, productId, name });
  const asked = [];
  const pk = new Picker({ ask: async (l) => { asked.push(l.length); return l[1]; }, waitMs: 200, settleMs: 10 });
  const choose = (list, add = () => () => {}) => new Promise((r) => pk.choose("hid", list, add, r));
  pk.want = { vid: 0x373b, pid: 0x105c };
  ok(await choose([D("m", 0x046d, 1, "Mouse"), D("k", 0x373b, 0x105c, "Kb")]) === "k" && !asked.length && pk.allowed("hid", D("x", 0x373b, 0x105c)) && !pk.allowed("hid", D("x", 0x046d, 1)), "picker: takes the keyboard, and only that one is opened up");
  let add; const later = choose([], (cb) => { add = cb; return () => {}; }); setTimeout(() => add(D("b", 0x314b, 0x3ec, "Boot")), 60);
  ok(await later === "b", "picker: waits for the update mode to show up");
  ok(await choose([D("m", 0x046d, 1, "Mouse"), D("n", 0x1234, 5, "New")]) === "n" && !asked.length, "picker: a device that just showed up beats an old one");
  ok(await choose([D("q", 0x1111, 1, "A"), D("w", 0x2222, 2, "B")]) === "w" && asked[0] === 2, "picker: asks when it can't tell");
  ok(await choose([]) === "", "picker: gives up in the end");
  console.log(fails ? `${fails} FAILED` : "all ok");
  app.exit(fails ? 1 : 0);
}));
setTimeout(() => { console.log("FAIL timed out"); app.exit(1); }, 90000);
