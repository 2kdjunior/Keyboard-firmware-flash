// For the learn_* tests: every update protocol this repo has a driver and a
// pretend keyboard for. Each entry records the driver writing a stock image,
// and gives a fresh pretend keyboard to replay another image onto. What the
// brand is stays in here: the learner sees the recording only.
import { Rec, askWire, clock, eq, fakeClock, program, recHid, rng } from "./learn_rec.mjs";
import { CapWriter } from "./make_usbcap.mjs";
import { hidLink, pretendLink, usbLink } from "../learn/link.mjs";
import { hx } from "../learn/trace.mjs";
import { FakeAce60Boot } from "../fake_mchose.mjs";
import * as mchose from "../mchose.mjs";
import * as fnuphy from "../fake_nuphy.mjs";
import * as nuphy from "../nuphy.mjs";
import { fakeWooting80HE, fakeWooting60HEPlus } from "../fake_wooting.mjs";
import * as wooting from "../wooting.mjs";
import * as fw669 from "../fake_w669.mjs";
import * as w669 from "../w669.mjs";
import { FakeSonix, makeStandin } from "../fake_sonix.mjs";
import * as sonix from "../sonix.mjs";
import * as fspark from "../fake_sparklink.mjs";
import * as spark from "../sparklink.mjs";
import { fakeXsyd } from "../fake_xsyd.mjs";
import * as xsyd from "../xsyd.mjs";
import { fakeDfuDevice, fakeStm32DfuDevice } from "../fake_dfu.mjs";
import { Dfu } from "../dfu.mjs";
import * as fry from "../fake_ry6602.mjs";
import * as ry from "../ry6602.mjs";
import { FakeMagger60, makeChip } from "../fake_nations.mjs";
import * as nations from "../nations.mjs";
import { FakeM480 } from "../fake_nuvoton.mjs";
import * as nuvoton from "../nuvoton.mjs";
import * as fhpm from "../fake_hpmisp.mjs";
import * as hpm from "../hpmisp.mjs";
import * as fwch from "../fake_wchisp.mjs";
import * as wch from "../wchisp.mjs";
import * as fby from "../fake_bytech.mjs";
import { V2, writeImage as mlWrite } from "../flasher.mjs";
import { ryWrite } from "../casefree.mjs";

fakeClock();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inside = (mem, at, want) => eq(mem.slice(at, at + want.length), want);
const until = async (f, ms = 20000) => { const t = clock.now + ms; while (!f()) { if (clock.now > t) throw new Error("the pretend keyboard did not come back"); await sleep(10); } return f(); };

// pretend keyboards that plug and unplug themselves, watched by the recorder
function bench(R) {
  const here = [], ids = new Map();
  return {
    here, ids,
    plug: (d) => { here.push(d); if (R) { const id = R.dev(d.vendorId, d.productId, d.collections, d.productName || ""); ids.set(d, id); R.back(id); } },
    unplug: (d) => { const i = here.indexOf(d); if (i >= 0) here.splice(i, 1); if (R && ids.has(d)) R.gone(ids.get(d)); },
    rec: (d) => recHid(d, R, ids.get(d)),
  };
}

export const boards = [
  {
    name: "MCHOSE Ace 60 / Luminkey (32-byte writes, verify pass)", expect: "ok",
    stock: () => program(11, 60000, 0x08004000), other: () => program(12, 40010, 0x08004000),
    async record(stock) { const R = new Rec(), d = R.dev(0x41e4, 0x2102), f = new FakeAce60Boot(); await mchose.writeImage(askWire((p) => f.handle(p)).io(R, d), stock); R.gone(d); return R.trace; },
    fresh() { const f = new FakeAce60Boot(); return { link: pretendLink(askWire((p) => f.handle(p)).device), good: (img) => inside(f.app, 0, img) && f.running === "program", bad: () => f.bad }; },
  },
  {
    name: "NuPhy Air75 HE (from normal mode)", expect: "ok", enter: [0x6120, 0x6f10],
    stock: () => fnuphy.makeStockImage(), other: () => fnuphy.makeSoulImage(), fill: "stock",
    async record(stock) {
      const R = new Rec(), b = bench(R), k = fnuphy.fakeNuphy({ plug: b.plug, unplug: b.unplug, stockImage: stock });
      k.plugNormal();
      const n = b.here[1]; await n.open(); await nuphy.enterUpdateMode(b.rec(n));
      const u = await until(() => k.update); await u.open();
      await nuphy.flashNuphy(nuphy.hidIo(b.rec(u)), nuphy.checkImage(stock, { kind: "stock" })); await sleep(200);
      return R.trace;
    },
    fresh() {
      const b = bench(null), k = fnuphy.fakeNuphy({ plug: b.plug, unplug: b.unplug });
      k.plugNormal();
      return {
        async normal() { const n = b.here[1]; await n.open(); return hidLink(n); },
        async link() { const u = await until(() => k.update); await u.open(); return hidLink(u); },
        good: (img) => inside(k.mem, 0x5000, img) && k.untouched(), bad: () => k.bad,
      };
    },
  },
  ...[["2.3", 0x140f], ["2.0", 0x140f], ["60he+", 0x132f]].map(([v, pid]) => ({
    name: `Wooting ${v === "60he+" ? "60HE+" : `80HE, bootloader ${v}`} (256-byte blocks, CRC-24)`, expect: "ok", enter: [pid === 0x140f ? 0x1400 : 0x1320, pid],
    stock: () => program(21, 0x20000 - 77, pid === 0x140f ? 0x08008000 : 0x08007000, { ram: 0x20010000 }), other: () => program(22, 0x1a000, pid === 0x140f ? 0x08008000 : 0x08007000, { ram: 0x2000f000 }),
    async record(stock) {
      const R = new Rec(), k = v === "60he+" ? fakeWooting60HEPlus() : fakeWooting80HE({ bootVersion: v });
      const ids = new Map(), add = (d) => { const id = R.dev(d.vendorId, d.productId, d.collections, d.productName); ids.set(d, id); R.back(id); };
      const { cfg, boot } = await wootDevs(k, add, (d) => ids.has(d) && R.gone(ids.get(d)));
      await cfg.open(); const c = recHid(cfg, R, ids.get(cfg)); await wooting.stockAsk(c, 1, 0, 100); await c.sendFeatureReport(1, wooting.stockToUpdate());
      const u = await until(boot); await u.open();
      const b = new wooting.WootingBootloader(recHid(u, R, ids.get(u)));
      await b.state(); await b.install(pid, wooting.checkImage(stock, pid)); await sleep(300);
      return R.trace;
    },
    fresh() {
      const k = v === "60he+" ? fakeWooting60HEPlus() : fakeWooting80HE({ bootVersion: v });
      let w = null;
      return {
        async normal() { w = await wootDevs(k, () => {}, () => {}); await w.cfg.open(); return hidLink(w.cfg); },
        async link() { const u = await until(w.boot); await u.open(); return hidLink(u); },
        good: (img) => inside(k.chip, pid === 0x140f ? 0x8000 : 0x7000, img), bad: () => k.log.filter((x) => /bad|refused|below|overflow|garbage-size/.test(x)),
      };
    },
  })),
  {
    name: "Witmod W669 (inverted data, count only, bootloader area sent blank)", expect: "ok",
    stock: () => fw669.makeStockApp(), other: () => fw669.makeSoulImage(), sent: (app) => w669.buildStream(app), at: 0x4000,
    async record(stock) {
      const R = new Rec(), b = bench(R), k = fw669.fakeW669({ plug: b.plug, unplug: b.unplug, stockApp: stock });
      k.plugUpdate();
      const u = await until(() => b.here[0]); await u.open();
      const s = { ok: true, bytes: stock }, p = w669.planInstall({ kind: "stock", stock: s });
      await w669.flashW669(w669.hidIo(b.rec(u)), p); await sleep(100);
      return R.trace;
    },
    fresh() {
      const b = bench(null), k = fw669.fakeW669({ plug: b.plug, unplug: b.unplug }); k.plugUpdate();
      return { async link() { const u = await until(() => b.here[0]); await u.open(); return hidLink(u); }, good: (img) => { const s = img.slice(); return inside(k.mem, 0x4000, s.slice(0, 0x1d000)) && k.bad.length === 0; }, bad: () => k.bad };
    },
  },
  ...["hid", "usb"].map((via) => ({
    name: `Sonix SN34F280 over ${via === "hid" ? "feature reports" : "WebUSB control transfers"} (bare 64-byte chunks)`, expect: "ok",
    stock: () => makeStandin(), other: () => makeStandin({ seed: 99 }),
    async record(stock) {
      const R = new Rec({ source: via === "hid" ? "webhid" : "webusb" }), f = new FakeSonix({ stock });
      const d = R.dev(0x0c45, 0x80a2, via === "hid" ? f.asHid().collections : []);
      let tr;
      if (via === "hid") { const h = Object.assign(f.asHid(), {}); tr = { set: async (x) => { R.ev(d, "fout", { r: 0, h: hx(x) }); return h.sendFeatureReport(0, x); }, get: async () => { const v = new Uint8Array((await h.receiveFeatureReport(0)).buffer).slice(1); R.ev(d, "fin", { r: 0, h: hx(v) }); return v; } }; }
      else tr = sonix.usbTransport(recUsb(f.asUsb(), R, d), 3);
      await sonix.installImage(tr, stock, { stock, vid: 0x0c45, pid: 0x80a2 });
      R.gone(d);
      return R.trace;
    },
    fresh() {
      const f = new FakeSonix({ stock: makeStandin() });
      const h = { ...f.asHid(), addEventListener() {} }, u = f.asUsb();
      return { link: via === "hid" ? hidLink(h) : usbLink(u), good: (img) => inside(f.flash, 0, img) && f.loaderIntact && f.mode === "app", bad: () => f.unknown };
    },
  })),
  {
    name: "SparkLink XS117 (4 KB head with CRC-32, same USB ID in the loader)", expect: "ok", enter: [0x300a, 0x300a],
    stock: () => fspark.makeStockContainer(), other: () => fspark.makeSoulProgram(), program: true, blind: false,
    async record(stock) {
      const R = new Rec(), b = bench(R), k = fspark.fakeSparklink({ plug: b.plug, unplug: b.unplug, stock }).start();
      const a = await until(() => b.here[0]); await a.open();
      const io = spark.hidIo(b.rec(a)); await spark.deviceInfo(io); await io.request(spark.enterReport(), 3000);
      const l = await until(() => k.mode === "loader" && b.here[0]); await l.open();
      await spark.writeContainer(spark.hidIo(b.rec(l)), stock); await sleep(200);
      return R.trace;
    },
    fresh() {
      const b = bench(null), k = fspark.fakeSparklink({ plug: b.plug, unplug: b.unplug }).start();
      return {
        async normal() { const a = await until(() => b.here[0]); await a.open(); return hidLink(a); },
        async link() { const l = await until(() => k.mode === "loader" && b.here[0]); await l.open(); return hidLink(l); },
        settle: () => sleep(200), good: () => k.activeIsSoul() && k.mode === "soul", bad: () => k.bad,
      };
    },
  },
  {
    name: "SparkLink V1 / XSYD (signed unlock)", expect: ["signed", "unexplained"], noBlind: ["encrypted", "signed", "unexplained"],
    stock: () => fwch.makeRiscvImage({ size: 0x9a58, seed: 4, soul: true, linkAt: 0x4000 }),
    async record(stock) {
      const R = new Rec(), b = bench(R), k = fakeXsyd({ plug: b.plug, unplug: b.unplug, mode: "loader" });
      const l = await until(() => b.here[0]); await l.open();
      await xsyd.flashXsyd(xsyd.hidIo(b.rec(l)), { soul: stock, stock: { name: "x", bytes: fwch.makeRiscvImage({ size: 0x9a58, seed: 5, linkAt: 0x4000 }) }, model: xsyd.XSYD_MODELS[0], research: true });
      await sleep(100); void k;
      return R.trace;
    },
  },
  ...[["Artery AT32F405 ROM DFU", fakeDfuDevice, 0x2e3c, 0xa000], ["STM32F401 ROM DFU", fakeStm32DfuDevice, 0x0483, 0x10000]].map(([n, make, vid, size]) => ({
    name: `${n} (control transfers, address before every block)`, expect: "ok",
    stock: () => program(41, size, 0x08000000), other: () => program(42, 0x9000, 0x08000000),
    async record(stock) {
      const R = new Rec({ source: "webusb" }), d = R.dev(vid, 0xdf11), f = make(), u = new Dfu(recUsb(f, R, d));
      await u.open(); await u.write(0x08000000, stock);
      const back = await u.read(0x08000000, stock.length); if (!eq(back, stock)) throw new Error("fake dfu"); await u.leave(); R.gone(d);
      return R.trace;
    },
    fresh() { const f = make(); return { async link() { await f.open(); await f.selectConfiguration(1); return usbLink(f); }, good: (img) => inside(f.mem, 0, img) && f.log.some((x) => x[0] === "leave"), bad: () => f.log.filter((x) => /unerased|option/.test(x[0])) }; },
  })),
  {
    name: "RongYuan RY6602 (feature reports, bare chunks, byte sum)", expect: "ok",
    stock: () => fry.makeStockProgram(), other: () => fry.makeSoulProgram(),
    async record(stock) {
      const f = ryBoot(), R = new Rec(), d = R.dev(0x3151, 0x5057, [{ usagePage: 0xffff, usage: 2, featureReports: [{ reportId: 0 }] }]);
      await ry.restoreStock(ry.featureIo(recHid(Object.assign(f, { addEventListener() {} }), R, d)), { stock: { bytes: stock }, research: true }); R.gone(d);
      return R.trace;
    },
    fresh() { const f = ryBoot(); f.addEventListener = () => {}; return { link: hidLink(f), good: (img) => inside(f.flash, 0x5000, img) && f.bootIntact && f.mode !== "boot", bad: () => f.bad }; },
  },
  {
    name: "RongYuan 3151:502A (24-bit byte sum, silent boot)", expect: "ok",
    stock: () => program(51, 0x1c000, 0x08005000), other: () => program(52, 0x15000, 0x08005000),
    async record(stock) {
      const R = new Rec(), d = R.dev(0x3151, 0x502a), f = fakeRy502();
      await ryWrite(async (x) => { R.ev(d, "fout", { r: 0, h: hx(x) }); f.send(x); }, async () => { const a = f.recv(); R.ev(d, "fin", { r: 0, h: hx(a) }); return a; }, stock); R.gone(d);
      return R.trace;
    },
    fresh() { const f = fakeRy502(); return { link: pretendLink({ async send(ch, b) { f.send(b); }, async read() { return f.recv(); } }), good: (img) => inside(f.flash, 0, img) && f.started, bad: () => f.bad }; },
  },
  {
    name: "Luminkey Magger60 / Nations N32H4 (write, verify, end, run)", expect: "ok", fill: "stock", enter: [0xfb49, 0xaf1f],
    stock: () => nations.stockImageFromDump(makeChip()), other: () => { const p = program(62, 0x18000, 0x08008000); return p; },
    async record(stock) {
      const R = new Rec(), f = new FakeMagger60(makeChip()); let d = R.dev(...f.usb);
      const io = () => ({ request: async (p) => { const id = d; R.out(id, p); const r = await f.request(p); if (r) R.in(id, r); if (f.usb[1] !== R.devices[+id.slice(1)].pid) { R.gone(id); clock.now += 400; d = R.dev(...f.usb); R.back(d); } return r; } });
      await io().request(nations.ENTER_UPDATE); await nations.writeImage(io(), stock);
      return R.trace;
    },
    fresh() { const f = new FakeMagger60(makeChip()); const w = askWire((p) => f.request(p)).device; return { normal: async () => pretendLink(w), link: async () => pretendLink(w), good: (img) => inside(f.flash, nations.L.app, img) && f.mode !== "boot", bad: () => [...f.forbidden, ...(f.violations ? ["violations"] : [])] }; },
  },
  {
    name: "Nuvoton M480 ISP (counter, sum of the request in the answer)", expect: "ok",
    stock: () => program(71, 0x12345 & ~3, 0), other: () => program(72, 0xf000, 0),
    async record(stock) {
      const R = new Rec(), d = R.dev(0x0416, 0x3f00), f = new FakeM480(), io = askWire((p) => f.handle(p)).io(R, d);
      const c = new nuvoton.IspClient(io); await c.connect(); await c.info(); await c.writeAprom(stock); await c.run(); R.gone(d);
      return R.trace;
    },
    fresh() { const f = new FakeM480(); return { link: pretendLink(askWire((p) => f.handle(p)).device), good: (img) => inside(f.aprom, 0, img) && f.running === "aprom", bad: () => f.bad }; },
  },
  {
    name: "HPMicro HPM5300 ROM ISP (515-byte reports, both sides acknowledge, 64 KB blocks)", expect: "ok", noBlind: ["not-found"],
    stock: () => hpmStock(), other: () => hpm.buildInstallImage(fhpm.makeSoulImage(), hpmStock()),
    async record(stock) {
      const R = new Rec(), f = fhpm.fakeHpmIsp({ flash: fhpm.makeStockFlash() }), d = R.dev(0x34b7, 5, f.collections), i = await new hpm.HpmIsp(recHid(f, R, d)).open();
      await i.setupFlash(); await i.writeFlash(stock); if (!eq(await i.readMemory(hpm.MEM.XPI0, 0, 65536), stock.slice(0, 65536))) throw new Error("fake hpm"); R.gone(d);   // (the owner pulls the cable)
      return R.trace;
    },
    fresh() { const f = fhpm.fakeHpmIsp({ flash: fhpm.makeStockFlash() }); return { async link() { await f.open(); return hidLink(f); }, good: (img) => inside(f.mem, 0, img), bad: () => f.log.filter((x) => /forbidden|order|stray|nak/.test(x[0])) }; },
  },
  {
    name: "WCH ROM ISP (data scrambled with a key per chip)", expect: ["encrypted", "not-found", "not-program", "signed", "unexplained"],
    stock: () => fwch.makeRiscvImage({}), other: () => fwch.makeRiscvImage({ seed: 9 }),
    async record(stock) {
      const R = new Rec({ source: "webusb" }), d = R.dev(0x4348, 0x55e0), f = fwch.fakeWchIsp(); await f.open?.();
      const io = await wch.webUsbIo(recUsb(f, R, d)), isp = new wch.WchIsp(io);
      await isp.identify(); await isp.write(wch.checkImage(stock, isp.chip, { kind: "stock" }).bytes); R.gone(d);
      return R.trace;
    },
  },
  ...["A", "B", "C"].map((v) => ({
    name: `Bytech-style ${v}, from a USBPcap file (${{ A: "sum to FF, CRC-32", B: "address every 1 KB, no answer in between", C: "CRC-16, blank chunks left out" }[v]})`, expect: "ok", enter: [0x103e, 0x03ec],
    stock: () => byImage(81), other: () => byImage(82),
    async record(stock) { return fby.recordUpdate(CapWriter, v, stock).capture; },
    fresh() {
      const f = new fby.FakeByBootloader({ variant: v, uuid: byImage(82).subarray(2, 8) });
      return { link: pretendLink({ async send(ch, b, say) { const w = v === "C" ? Uint8Array.from([9, ...b]) : b, r = f.handle(Uint8Array.from(w)); if (r) say({ k: "in", r: 0 }, r); }, async read() { return null; } }), good: (img) => inside(f.flash, 0, img) && f.appValid, bad: () => f.bad };
    },
  })),
  ...[["MadLions V1 (54-byte pieces, 2 KB pages, OR check byte)", {}, 0x08020000, 1], ["MadLions V2", V2, 0x08010000, 2]].map(([name, opts, base, seed]) => ({
    name, expect: "ok",
    stock: () => program(90 + seed, 0xc123, base), other: () => program(95 + seed, 0xa800, base),
    async record(stock) { const R = new Rec(), d = R.dev(0x373b, 0x2085), f = fakeMl(base); await mlWrite((p) => askWire((q) => f.fn(q)).io(R, d).request(p), stock, () => {}, async (ms) => { clock.now += ms; }, opts); R.gone(d); return R.trace; },
    fresh() { const f = fakeMl(base); return { link: pretendLink(askWire((p) => f.fn(p)).device), good: (img) => inside(f.flash, 0, img) && f.started, bad: () => f.bad }; },
  })),
];

// the pretend HPM chip's stock with code that does not go round in a small circle
function hpmStock() {
  const b = fhpm.makeStockFlash(), f = rng(77), ops = [0x4501, 0x8082, 0x1141, 0xc606, 0x40b2, 0x0141, 0x4781, 0x853e, 0x97ba, 0x0785];
  for (let i = 0x3000; i < 0x3000 + 180 * 1024; i += 2) { const v = f() < 0.6 ? f.pick(ops) : f.int(0, 65535); b[i] = v & 255; b[i + 1] = v >> 8; }
  return b;
}

//--------------------------------------------------------------------+
// Small helpers for single boards
//--------------------------------------------------------------------+
async function wootDevs(k, add, gone) {
  const seen = new Set(), L = k.hid || k.navigator?.hid || k;
  const list = () => k.devices || k.list || k.all || [];
  L.addEventListener?.("connect", (e) => { if (!seen.has(e.device)) { seen.add(e.device); add(e.device); } });
  L.addEventListener?.("disconnect", (e) => gone(e.device));
  const now = L.getDevices ? await L.getDevices() : list();
  for (const d of now) if (!seen.has(d)) { seen.add(d); add(d); }
  const all = () => [...seen, ...(Array.isArray(k.devices) ? k.devices : [])];
  return { cfg: all().find((d) => d.collections.some((c) => c.usagePage === 0xff55)), boot: () => all().find((d) => (d.productId & 15) === 15) };
}
export function recUsb(dev, R, id) {
  const bm = (s, dir) => (dir ? 0x80 : 0) | (["standard", "class", "vendor"].indexOf(s.requestType) << 5) | ["device", "interface", "endpoint", "other"].indexOf(s.recipient);
  const b8 = (d) => (d == null ? new Uint8Array(0) : d instanceof Uint8Array ? d : new Uint8Array(d.buffer || d));
  const over = {
    async selectAlternateInterface(i, a) { R.ev(id, "ctlout", { bm: 1, req: 11, val: a, idx: i, h: "" }); return dev.selectAlternateInterface(i, a); },
    async controlTransferOut(s, d) { const e = { bm: bm(s, 0), req: s.request, val: s.value, idx: s.index, h: hx(b8(d)) }; const r = await dev.controlTransferOut(s, d); R.ev(id, "ctlout", { ...e, status: r.status }); return r; },
    async controlTransferIn(s, len) { const r = await dev.controlTransferIn(s, len); R.ev(id, "ctlin", { bm: bm(s, 1), req: s.request, val: s.value, idx: s.index, len, h: hx(b8(r.data)), status: r.status }); return r; },
    async transferOut(ep, d) { R.ev(id, "bulkout", { ep, h: hx(b8(d)) }); return dev.transferOut(ep, d); },
    async transferIn(ep, len) { const r = await dev.transferIn(ep, len); R.ev(id, "bulkin", { ep, h: hx(b8(r.data)), status: r.status }); return r; },
  };
  return new Proxy(dev, { get(o, k) { if (over[k]) return over[k]; const v = o[k]; return typeof v === "function" ? v.bind(o) : v; }, set(o, k, v) { o[k] = v; return true; } });
}
function ryBoot() { const f = new fry.FakeRy6602(); f.flash.set([0xaa, 0x55, 0xaa, 0x55], ry.FLAG_PAGE); f.reset(); return f; }
// RongYuan's 502A boot as app/casefree.mjs writes to it: count and size first, bare chunks, sum at the end
function fakeRy502() {
  const flash = new Uint8Array(0x20000).fill(0xff), le = (b, o, n) => { let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + b[o + i]; return v; };
  const f = { flash, bad: [], started: false, reply: new Uint8Array(64) };
  let left = 0, at = 0, size = 0;
  f.send = (b) => {
    if (left) { flash.set(b.subarray(0, Math.min(64, size - at)), at); at += 64; left--; return; }
    if (b[0] === 0xba && b[1] === 0xc0) { left = le(b, 2, 2); size = le(b, 4, 3); at = 0; f.count = left; flash.fill(0xff); if (left !== Math.ceil(size / 64)) f.bad.push("count"); return; }
    if (b[0] === 0xba && b[1] === 0xc2) { let s = 0; for (let i = 0; i < Math.ceil(size / 64) * 64; i++) s = (s + (i < size ? flash[i] : 0)) & 0xffffff; const good = le(b, 2, 2) === f.count && le(b, 4, 3) === s; f.reply = new Uint8Array(64); f.reply.set([0xab, 0xc2, b[2], b[3], good ? 0x55 : 0xaa]); f.started = good; if (!good) f.bad.push("sum"); return; }
    f.bad.push(b[0]);
  };
  f.recv = () => f.reply;
  return f;
}
// a made-up update file laid out like Bytech's: tags, a blank stretch, the program at 0x8000, a tag at the end
function byImage(seed) {
  const b = program(seed, 164380, 0x08008000), tag = [0x4b, 0x42, 0x11, 0, 0, 0, 0, 0x61], end = 0x27ff1;
  b.set(tag, 0); b.set([0x2e, 0x37, 0xa3, 0x10], 8); b.set(tag, 0x3ff8); b.set(tag, 0x4000);
  b.fill(0xff, 0x4008, 0x8000);
  b.set(program(seed + 100, 0x1a000, 0x08010000), 0x8000);
  b.fill(0xff, 0x22000, end); b.set(tag, end);
  for (let i = 0; i < 0x40; i++) if (b[end + 8 + i] === 0x4b) b[end + 8 + i] = 0;
  return b;
}
function fakeMl(base) {
  const flash = new Uint8Array(0x30000).fill(0), be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const f = { flash, bad: [], started: false };
  f.fn = (p) => {
    let acc = 0; for (let j = 0; j < 63; j++) acc |= p[j];
    if (p[0] !== 0xaa || acc !== p[63]) { f.bad.push("frame"); return null; }
    if (p[1] === 2) flash.fill(0xff);
    if (p[1] === 3) { const a = be(p, 2) - base; if (a < 0 || p[7] > 54 || flash[a] !== 0xff && p[9] !== 0xff) f.bad.push(`write ${a}`); flash.set(p.subarray(9, 9 + p[7]), a); if (((a + p[7]) % 2048 === 0) !== (p[8] === 1) && p[8] !== 1) f.bad.push("page end"); }
    if (p[1] === 0x96) f.started = true;
    const r = new Uint8Array(64); r[0] = 0xaa; r[1] = p[1]; r[63] = p[63]; return r;
  };
  return f;
}
