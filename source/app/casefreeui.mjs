// Soul AT32 without opening the case (app/casefree.mjs): the cards for
// MadLions keyboards on its Artery updater (MAD60 / MAD68 HE V2 and more)
// and RongYuan keyboards, their updaters, and Soul AT32 running
// behind one of them.
//
// Order, always: the keyboard's own stock firmware is saved first (and
// checked to be for this exact keyboard); only then can Soul go on. The way
// back is the same updater with that saved file.
//
// RongYuan: the stock copy comes from RongYuan's server, or from the
// maker's own update file (ry_upgrade .zip / .exe / x1) or a copy another owner
// made of the same model, read as bytes and matched to the keyboard's model number (app/rypackage.mjs); nothing in it
// is run. Everything is decided by that model number (GET_INFOR), never by
// the USB product ID, and nothing is sent to a board that is not an Artery
// AT32 one (app/ry_platforms.mjs).
//
// ctx: { status(text, kind), desktop, flashShow(on, title, frac, text),
//        setBusy(on), sleepMs(ms), hidDevices(), waitFor(match, ms),
//        hasPage(dev, page), connectSoul(), scan(), dropKeyboard(),
//        keyboard() -> { id, name } of the Soul keyboard connected, or null,
//        link() -> the connection to that keyboard, or null }
//
// Soul AT32 already on the keyboard: a newer one goes on through the same
// updater in one go (soulUpdate). The updater only writes the program, so the
// keys, settings and lights Soul keeps in its own pages stay, and the stock
// firmware is not needed for it. The other one of the two Soul files for
// MadLions keyboards (devices.mjs `setup`) goes on the same way.
import { writeImage, hidExchange, updaterReply, stockToUpdaterPacket, UPDATER_USAGE, STOCK_RAW, V2 } from "./flasher.mjs";
import {
  VENDOR, ML2_BOOT, ML2_BOOT_PIDS, checkSoulVendorImage, parseStockV2, stockMarks, NOT_AT32,
  ml2StartVerdict, RY_VID, RY_OWN_VIDS, RY_BOOT_PID, RY_NORMAL_USAGE, RY_BOOT_USAGE, ryGetInfor, ryIspPrepare, ryEnterUpdater,
  ryParseInfor, ryBootIdIn, rySlice, ryUnpack, ryWrite, ryVerdict, sha256hex,
} from "./casefree.mjs";
import { kept, newcomer, onlyOne } from "./safewrite.mjs";
import { readRyPackage, matchRyPackage, MAX_FILE } from "./rypackage.mjs";
import { ryModel } from "./ry_models.mjs";
import { READY_MAPS } from "./at32maps.mjs";
import { partFor, partTitle, readPart } from "./soulparts.mjs";
import { buildOnKeyboard, buildOfFile, buildVersion, settingsKept } from "./at32version.mjs";
import { FIRMWARE_CASEFREE, FIRMWARE_ML2_TEST, SOUL_USB } from "./devices.mjs";

const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const KEY = (vendor, id) => `soulhe-cf-stock-${vendor}-${id}`;
const INSTALLED = "soulhe-cf-installed"; // { vendor, id, oneWay, kb } of the last Soul AT32 install
// Each Soul AT32 keyboard's own install record, by keyboard id (app/kbid.mjs):
// the last install belongs to the first Soul AT32 keyboard behind the same
// maker's updater that connects after it (claimInstall). "Put the stock
// firmware back" on a keyboard only ever uses that keyboard's own record.
const INSTALLED_KB = "soulhe-cf-installed-kb";
const SOUL_MODES = "soulhe-cf-soul-modes"; // [update-mode product ID]
const SOUL_PARTS = "soulhe-cf-soul-parts"; // { update-mode product ID: which Soul file goes on from there (soulparts.mjs) }
const SENT = "soulhe-cf-sent";   // { vendor, id, boot, oneWay, kb }: the RongYuan keyboard last sent to its update mode, where it can't say what it is
const view = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);

// Keep a keyboard's stock firmware as its way back: in the program
// (localStorage) and in Documents\Soul HE\stock-backup. The one way every
// stock copy is kept (the maker's server, a chosen file, the firmware
// finder of app/fwextractui.mjs). Returns where the Documents copy went.
export const stockKey = KEY;
export async function keepStock(vendor, id, bytes, meta, desktop = null) {
  const name = `${vendor === VENDOR.madlions ? "MadLions" : "RongYuan"}-${vendor === VENDOR.madlions ? hex4(id) : id}-stock${meta.version ? "-" + String(meta.version).replace(/[^\w.]/g, "") : ""}.bin`;
  let where = "";
  if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", name, bytes).catch(() => "");
  const v = { ...meta, name, size: bytes.length, sha: await sha256hex(bytes), when: new Date().toISOString(), b64: b64(bytes) };
  // The install and the way back read it from here: not kept here is not saved
  try { localStorage.setItem(KEY(vendor, id), JSON.stringify(v)); if (localStorage.getItem(KEY(vendor, id)) !== JSON.stringify(v)) throw new Error("no"); }
  catch { throw Object.assign(new Error(`The stock firmware could not be kept in this program: its storage on this PC is full.${where ? ` A copy is in ${where}.` : ""} Nothing was sent to the keyboard.`), { full: true }); }
  return where;
}

export function createCaseFreeUI(ctx) {
  const { status, desktop } = ctx;
  const devIds = new Map(); // "vid:pid" -> { devId, version } | { error }
  // MadLions keyboards (normal PID) with no way back found this session:
  // pid -> why. No case-free install is offered for them.
  const noStock = new Map();
  const checked = new Map();   // pid -> sha of the saved stock file that passed

  //--------------------------------------------------------------------
  // Saved stock files (localStorage + Documents\Soul HE\stock-backup)
  //--------------------------------------------------------------------
  function saved(vendor, id) {
    try {
      const t = localStorage.getItem(KEY(vendor, id));
      if (!t) return null;
      const v = JSON.parse(t);
      return { ...v, bytes: unb64(v.b64) };
    } catch { return null; }
  }
  // A saved copy that still matches its check number. A damaged copy is not a way back.
  async function savedOk(vendor, id) {
    const s = saved(vendor, id);
    if (!s) return null;
    if (s.sha && (await sha256hex(s.bytes)) !== s.sha)
      throw new Error("The saved stock firmware does not match its check number. Save it again. Nothing was written.");
    return s;
  }
  const keep = (vendor, id, bytes, meta) => keepStock(vendor, id, bytes, meta, desktop);
  const installed = () => { try { return JSON.parse(localStorage.getItem(INSTALLED) || "null"); } catch { return null; } };
  const setInstalled = (v) => { try { localStorage.setItem(INSTALLED, JSON.stringify(v)); } catch { /* full */ } };
  const byKb = () => { try { return JSON.parse(localStorage.getItem(INSTALLED_KB) || "{}") || {}; } catch { return {}; } };
  // A Soul AT32 keyboard connected (vendor from its INFO: 1 MadLions, 2 RongYuan)
  function claimInstall(kbId, vendor) {
    const inst = installed();
    if (!kbId || !inst || inst.kb || inst.not === kbId || !vendor || inst.vendor !== vendor) return;
    const map = byKb();
    if (map[kbId] && map[kbId].id !== inst.id) return;   // another model came back first
    map[kbId] = { ...inst, kb: kbId };
    try { localStorage.setItem(INSTALLED_KB, JSON.stringify(map)); } catch { /* full */ }
    setInstalled({ ...inst, kb: kbId });
  }
  // The install record of this keyboard: its own, or the last install while
  // that one belongs to no keyboard yet
  function installedFor(kbId) {
    const inst = installed();
    if (!kbId) return inst;
    return byKb()[kbId] || (inst && !inst.kb ? inst : null);
  }
  // Update modes (their USB product IDs) a keyboard running Soul AT32 was sent
  // to: if the update stops half way, or the program is closed there, Soul can
  // go on again from that update mode without a saved stock firmware. The chip
  // is the right one, Soul ran on it.
  const soulModes = () => { try { const v = JSON.parse(localStorage.getItem(SOUL_MODES) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  function noteSoulMode(pid, on = true) {
    const v = soulModes().filter((x) => x !== pid);
    if (on) v.push(pid);
    try { localStorage.setItem(SOUL_MODES, JSON.stringify(v)); } catch { /* full */ }
  }
  // Which of the two files was on its way to it: that one goes on again
  const soulParts = () => { try { return JSON.parse(localStorage.getItem(SOUL_PARTS) || "{}") || {}; } catch { return {}; } };
  const notePart = (pid, part) => { try { localStorage.setItem(SOUL_PARTS, JSON.stringify({ ...soulParts(), [pid]: part })); } catch { /* full */ } };
  const sentTo = () => { try { return JSON.parse(localStorage.getItem(SENT) || "null"); } catch { return null; } };
  const setSent = (v) => { try { localStorage.setItem(SENT, JSON.stringify(v)); } catch { /* full */ } };
  // The RongYuan models this program put Soul on (or tried to), the last one first
  const ryKnown = () => [sentTo(), installed(), ...Object.values(byKb())].filter((x, i, all) => x?.vendor === VENDOR.rongyuan && x.id != null && all.findIndex((y) => y?.vendor === x.vendor && y.id === x.id) === i);

  // A file the user chooses: { bytes, name } (any type: the maker's x1 has no extension)
  function pickFile(accept = "") {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = accept;
      input.onchange = async () => {
        const f = input.files[0];
        if (!f) return resolve(null);
        if (f.size > MAX_FILE) return reject(new Error("That file is too big to be a keyboard firmware or a maker's update package. Nothing was saved."));
        resolve({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name });
      };
      input.click();
    });
  }
  const pick = async () => (await pickFile(".bin,.zip,application/octet-stream"))?.bytes || null;
  const soulFile = async (vendor, part = "everyday", { must, f = FIRMWARE_CASEFREE[vendor] } = {}) => {
    const soul = await readPart(f, part, { desktop, must });
    checkSoulVendorImage(soul.bytes, vendor);
    return soul;
  };
  const run = (fn) => async (...a) => {
    ctx.setBusy(true);
    try { return await fn(...a); } finally { ctx.setBusy(false); ctx.flashShow(false); }
  };
  const isSoul = (d) => d.vendorId === SOUL_USB.vendorId && d.productId === SOUL_USB.productId && ctx.hasPage(d, SOUL_USB.usagePage);

  //--------------------------------------------------------------------
  // MadLions (Artery updater)
  //--------------------------------------------------------------------
  const ml2Pid = (k) => (k.kind === "updater" ? Object.keys(ML2_BOOT).map(Number).find((p) => ML2_BOOT[p].includes(k.productId) && saved(VENDOR.madlions, p))
    ?? Object.keys(ML2_BOOT).map(Number).find((p) => ML2_BOOT[p][0] === k.productId) : k.productId);

  async function ml2SaveStock(k) {
    let files = [];
    if (desktop?.downloadStock && k.boot != null) {
      status("Asking MadLions for this keyboard's stock firmware…");
      try { files = (await desktop.downloadStock(k.vid, k.boot, k.name, stockMarks(k.productId))).files; } catch { files = []; }
    }
    let notAt32 = false;
    for (const f of files) {
      try {
        const bytes = await desktop.readSaved(f);
        const s = parseStockV2(bytes, k.productId);
        const where = await keep(VENDOR.madlions, k.productId, bytes, { version: s.version, from: "MadLions' server" });
        noStock.delete(k.productId);
        return status(`Saved the stock firmware ${s.version} for the ${k.name}${where ? ` (${where})` : ""}. Now press Install Soul AT32.`, "ok");
      } catch (e) { if (e.full) throw e; if (e.message === NOT_AT32) notAt32 = true; /* try the next one */ }
    }
    // No usable stock file means no way back: no case-free install
    const why = notAt32 ? NOT_AT32
      : files.length ? "MadLions' server answered, but not with a stock firmware for this exact keyboard. Without it there is no way back, so Soul AT32 is not offered here. If you have its stock firmware file, choose it."
      : "No stock firmware could be found for this keyboard on MadLions' server. Without it there is no way back, so Soul AT32 is not offered here. If you have its stock firmware file, choose it.";
    noStock.set(k.productId, why);
    status(why, "bad");
  }
  async function ml2ChooseStock(k) {
    const pid = ml2Pid(k);
    const bytes = await pick();
    if (!bytes) return;
    let s;
    try { s = parseStockV2(bytes, pid); } catch (e) { if (e.message === NOT_AT32) noStock.set(pid, NOT_AT32); throw e; }
    const where = await keep(VENDOR.madlions, pid, bytes, { version: s.version, from: "chosen file" });
    noStock.delete(pid);
    status(`That file is the stock firmware ${s.version} for this keyboard, and it is saved${where ? ` (${where})` : ""}.`, "ok");
  }

  // Before a keyboard is sent to its update mode: no other one may wait there
  // already, or that one would get the firmware
  async function noneWaiting(is) {
    if ((await ctx.hidDevices()).some(is)) { ctx.flashShow(false); throw new Error("Another keyboard is plugged in and in update mode. Unplug it first, so the right one gets the firmware. Nothing was sent."); }
  }
  async function ml2ToUpdater(k) {
    await noneWaiting(isUpdaterOf(VENDOR.madlions));
    const d = k.devices.find((x) => ctx.hasPage(x, STOCK_RAW.usagePage));
    if (!d) throw new Error("Could not reach the keyboard's settings channel. Close the MadLions web page or other keyboard apps and try again.");
    if (!d.opened) await d.open();
    await d.sendReport(0, stockToUpdaterPacket()).catch(() => {});
    return d;
  }
  // Every MadLions write keeps a log of what was sent and every answer, and
  // what the keyboard came back as. It is saved to Documents\Soul HE\
  // keyboard-info (updater-log-*.txt) when the write fails or the keyboard
  // comes back in update mode, so the cause can be read off it.
  async function saveUpdaterLog(log, why) {
    const text = [`Soul HE MadLions updater log, ${new Date().toISOString()}`, why, "", ...log].join("\n");
    if (!desktop?.saveInfo) { console.log(text); return ""; }
    try { return await desktop.saveInfo(`updater-log-${Date.now()}.txt`, text); } catch { return ""; }
  }
  // pid: the keyboard's normal product ID, or null for a keyboard Soul runs on
  // (boots: its update mode; by default any MadLions updater, when the caller
  // made sure no other one is plugged in).
  // sent: the device that was asked to switch; it goes away before its updater shows up.
  // onUpdater(device): called once its updater is there, before anything is written.
  async function ml2Write(pid, image, title, { watchMs = 15000, saveLog = true, onUpdater = null, sent = null, boots = pid != null ? ML2_BOOT[pid] : ML2_BOOT_PIDS } = {}) {
    const log = [`keyboard ${pid != null ? "373B:" + hex4(pid) : "running Soul"}, image ${image.length} bytes, first words ${[0, 4].map((o) => (image[o] | (image[o + 1] << 8) | (image[o + 2] << 16) | (image[o + 3] << 24)) >>> 0).map((v) => v.toString(16).padStart(8, "0")).join(" ")}`];
    ctx.flashShow(true, title, 0, "Waiting for the MadLions updater");
    const isUp = (d) => d.vendorId === 0x373b && boots.includes(d.productId) && ctx.hasPage(d, UPDATER_USAGE.usagePage);
    let up = await ctx.waitFor((d, i, all) => isUp(d) && !all.includes(sent), 20000);
    if (!up && !desktop) {
      try { [up] = await navigator.hid.requestDevice({ filters: boots.map((p) => ({ vendorId: 0x373b, productId: p })) }); } catch { up = null; }
    }
    if (!up) throw new Error("The keyboard did not switch to update mode. Nothing was written. Unplug it, plug it back in, and try again.");
    onlyOne((await ctx.hidDevices()).filter(isUp), "in update mode");
    log.push(`updater 373B:${hex4(up.productId)} "${up.productName || ""}", collections ${up.collections.map((c) => `${c.usagePage.toString(16)}/${c.usage.toString(16)} in ${(c.inputReports || []).map((r) => r.reportId).join(",")} out ${(c.outputReports || []).map((r) => r.reportId).join(",")}`).join("; ")}`);
    onUpdater?.(up);
    if (!up.opened) await up.open();
    await ctx.sleepMs(2000);   // MadLions' own page waits 2 s after it opens the updater
    const before = await ctx.hidDevices();   // what is plugged in now is not the keyboard coming back
    onlyOne(before.filter(isUp), "in update mode");
    const fresh = newcomer(before);
    let res;
    try {
      res = await writeImage(hidExchange(up, 64, 2000, { accept: updaterReply, log }), image, (f, t) => ctx.flashShow(true, title, f, `${t} ${Math.round(f * 100)}%`), ctx.sleepMs, V2);
    } catch (e) {
      const where = await saveUpdaterLog(log, `FAILED: ${e.message}`);
      throw new Error(e.message + (where ? ` A log of what the keyboard answered is saved in ${where}. To send it, drag it into Tell us how it went.` : ""));
    }
    try { await up.close(); } catch { /* it restarts */ }
    // What came back, and when: the firmware (Soul, or any 373B device that
    // is not update mode) or the updater again. Every change is timed from
    // the AA 96 answer (the start-up test reads the time it was away).
    ctx.flashShow(true, title, 1, "Waiting for the keyboard to start");
    const isBoot = (d) => d.vendorId === 0x373b && boots.includes(d.productId);
    const isApp = (d) => d.vendorId === 0x373b && !ML2_BOOT_PIDS.includes(d.productId);
    const names = { updater: "in update mode", none: "nothing on USB", soul: "Soul", app: "a MadLions firmware" };
    const t0 = Date.now(), at = () => Date.now() - t0;
    let state = "updater", since = 0, goneAt = null, backAt = null, soulSeen = false, back = null;
    for (;;) {
      await ctx.sleepMs(100);
      let devs; try { devs = await ctx.hidDevices(); } catch { devs = []; }
      devs = devs.filter((d, i, all) => fresh(d, i, all) || isBoot(d));
      const now = devs.some(isSoul) ? "soul" : devs.some(isApp) ? "app" : devs.some(isBoot) ? "updater" : "none";
      const t = at();
      if (now !== state) {
        log.push(`${String(t).padStart(7)} ms after AA 96: ${names[now]}`);
        state = now; since = t;
        if (now === "none" && goneAt === null) goneAt = t;
        if (now === "updater" && goneAt !== null) backAt = t;
        if (now === "soul") soulSeen = true;
      }
      back = devs.find(now === "soul" ? isSoul : now === "app" ? isApp : now === "updater" ? isBoot : () => false) || null;
      if ((now === "soul" || now === "app") && t - since >= 500) break;     // the firmware is up
      if (now === "updater" && goneAt !== null && t - since >= 3000) break; // back in update mode, and staying
      if (goneAt === null && t >= 5000) { log.push("the updater did not restart after AA 96 (it was still connected 5 s later)"); break; }
      if (t >= watchMs) break;
    }
    const awayMs = goneAt !== null && backAt !== null ? backAt - goneAt : null;
    const desc = back ? `${back.vendorId.toString(16)}:${back.productId.toString(16)} "${back.productName || ""}"` : "nothing";
    log.push(`AA 96 answered: ${res?.started ? "yes" : "no"}; after the write the keyboard came back as ${desc}` +
      (awayMs !== null ? ` (away from update mode for ${(awayMs / 1000).toFixed(1)} s)` : ""));
    const timing = { awayMs, soulSeen, back: !back ? "none" : isSoul(back) ? "soul" : isApp(back) ? "app" : "updater" };
    if (saveLog && (!back || isBoot(back))) {
      const where = await saveUpdaterLog(log, "The write finished but the keyboard came back in update mode (or not at all).");
      log.where = where;
    }
    return { back, log, timing, fresh };
  }

  async function ml2Install(k) {
    const pid = ml2Pid(k);
    const stock = await savedOk(VENDOR.madlions, pid);
    if (!stock) throw new Error("Save this keyboard's stock firmware first: it is the way back.");
    parseStockV2(stock.bytes, pid);
    const soul = await soulFile(VENDOR.madlions, "setup");   // no key works yet: the one with the key finder
    const ready = READY_MAPS.find((m) => m.vendor === VENDOR.madlions && m.pids.includes(pid));
    if (!confirm(`Install Soul AT32 ${soul.version} on the ${k.name}, without opening the case?\n\n` +
      `It goes on through MadLions' own updater, which stays on the keyboard. The stock firmware you saved (${stock.version || stock.name}) goes back the same way, with one button.\n\n` +
      `The keyboard's MadLions settings (actuation, lighting, calibration) are reset when it enters update mode. ${ready?.lights ? "The lights are off until you press Turn on the lights in this program." : "With Soul AT32 the lights stay off."}\n\n` +
      `After it restarts, ${ready ? `Soul sets up its keys with the ready-made key map (${ready.check.length} keys to press)` : "the key finder asks you to press every key once"}, unless Soul has set them up on it before.`)) return;
    const title = `Installing Soul AT32 ${soul.version}`;
    ctx.flashShow(true, title, 0, "Switching the keyboard to update mode");
    const sent = k.kind !== "updater" ? await ml2ToUpdater(k) : null;
    ctx.dropKeyboard();
    let mode = null;
    const { back, log, fresh } = await ml2Write(pid, soul.bytes, title, { sent, onUpdater: (up) => { mode = up.productId; } });
    if (back && back.vendorId === 0x373b && ML2_BOOT_PIDS.includes(back.productId))
      throw new Error(`Soul AT32 was written, but the keyboard came back in MadLions' update mode, so its updater did not start it. Put the stock firmware back from here.${log.where ? ` A log is saved in ${log.where}. To send it, drag it into Tell us how it went.` : ""}`);
    setInstalled({ vendor: VENDOR.madlions, id: pid });
    if (back && isSoul(back)) { noteSoulMode(mode); notePart(mode, soul.part); }
    ctx.flashShow(true, title, 1, "Waiting for Soul to start");
    await afterSoul(fresh);
  }

  // The start-up test: Soul AT32's test build (FIRMWARE_ML2_TEST) goes on
  // the same way, and the time the keyboard is away from update mode says
  // why it went back (ml2StartVerdict). The log is always saved. If Soul
  // starts, it stays: the test build is a whole Soul AT32.
  async function ml2Test(k) {
    const pid = ml2Pid(k);
    const stock = await savedOk(VENDOR.madlions, pid);
    if (!stock) throw new Error("Save this keyboard's stock firmware first: it is the way back.");
    parseStockV2(stock.bytes, pid);
    const soul = await soulFile(VENDOR.madlions, "everyday", { f: FIRMWARE_ML2_TEST });
    if (!confirm(`Run the start-up test on the ${k.name}?\n\n` +
      `It installs a test copy of Soul AT32 ${soul.version} through MadLions' own updater, like the normal install, then times what the keyboard does for up to a minute and a half. Leave it plugged in until it says it is done.\n\n` +
      `If Soul starts, it stays on (the test copy is a whole Soul AT32) and the key finder comes next. If the keyboard goes back to update mode, the time it took says why: put the stock firmware back with the button, and drag the log it saves into Tell us how it went.`)) return;
    const title = "Start-up test";
    ctx.flashShow(true, title, 0, "Switching the keyboard to update mode");
    const sent = k.kind !== "updater" ? await ml2ToUpdater(k) : null;
    ctx.dropKeyboard();
    const { log, timing, fresh } = await ml2Write(pid, soul.bytes, title, { sent, watchMs: 90000, saveLog: false });
    const v = ml2StartVerdict(timing);
    log.push(`start-up test: ${v.code}: ${v.text}`);
    const where = await saveUpdaterLog(log, `Start-up test (Soul-AT32-ML2-test ${soul.version}): ${v.text}`);
    const saved_ = where ? ` The log is saved in ${where}. To send it, drag it into Tell us how it went.` : "";
    if (v.code === "ok") {
      setInstalled({ vendor: VENDOR.madlions, id: pid });
      status(`Start-up test: ${v.text}${saved_}`, "ok");
      ctx.flashShow(true, title, 1, "Waiting for Soul to start");
      await afterSoul(fresh);
      return;
    }
    status(`Start-up test: ${v.text}${saved_} Put the stock firmware back with the button.`, "bad");
  }

  async function ml2PutBack(k, pid, image, version) {
    const stock = saved(VENDOR.madlions, pid);
    if (stock?.sha && (await sha256hex(stock.bytes)) !== stock.sha)
      throw new Error("The saved stock firmware does not match its check number. Save it again. Nothing was written.");
    if (!confirm(`Put the stock MadLions firmware ${version || ""} back on the keyboard?`)) return;
    const title = "Putting the stock firmware back";
    ctx.flashShow(true, title, 0, "Switching the keyboard to update mode");
    const { back, log } = await ml2Write(pid, image, title, { onUpdater: (up) => noteSoulMode(up.productId, false) });
    if (back && back.vendorId === 0x373b && !ML2_BOOT_PIDS.includes(back.productId))
      return status("The stock MadLions firmware is back on the keyboard.", "ok");
    status(`Written, but the keyboard came back in update mode instead of starting the firmware. Unplug it for 10 seconds and plug it back in.${log.where ? ` A log is saved in ${log.where}. To send it, drag it into Tell us how it went.` : ""}`, "bad");
  }

  //--------------------------------------------------------------------
  // RongYuan
  //--------------------------------------------------------------------
  const ryNormal = (k) => k.devices.find((d) => d.collections.some((c) => c.usagePage === RY_NORMAL_USAGE.usagePage && c.usage === RY_NORMAL_USAGE.usage))
    || k.devices.find((d) => ctx.hasPage(d, RY_NORMAL_USAGE.usagePage));

  async function ryInfo(k, again = false) {
    const key = `${k.vendorId}:${k.productId}`;
    if (devIds.has(key) && !again) return devIds.get(key);
    const d = ryNormal(k);
    let r;
    try {
      if (!d) throw new Error("its settings channel is not open to this program");
      if (!d.opened) await d.open();
      await d.sendFeatureReport(0, ryGetInfor());
      await ctx.sleepMs(50);
      r = ryParseInfor(view(await d.receiveFeatureReport(0)));
      if (!r) throw new Error("it did not say which model it is");
    } catch (e) { r = { error: e.message }; }
    devIds.set(key, r);
    // other cards (app/pcscanui.mjs) use the model number too
    if (r.devId) {
      try { sessionStorage.setItem(`soulhe-ry-model-${key}`, JSON.stringify({ devId: r.devId, version: r.version })); } catch { /* fine */ }
      window.dispatchEvent(new CustomEvent("soulhe-ry-model", { detail: { vid: k.vendorId, pid: k.productId, devId: r.devId, version: r.version } }));
    }
    return r;
  }

  // The saved stock copy that counts as the way back for this model: from
  // RongYuan's server (listed models), or a file matched to this model
  function ryStock(devId) {
    const s = saved(VENDOR.rongyuan, devId);
    return s && (ryModel(devId)?.cloud || s.matchedBy) ? s : null;
  }
  async function ryStockOk(devId) {
    const s = await savedOk(VENDOR.rongyuan, devId);
    return s && (ryModel(devId)?.cloud || s.matchedBy) ? s : null;
  }
  // The update mode a RongYuan keyboard comes back in: what its stock copy
  // says, else the one every 3151 board uses
  const bootOf = (stock) => stock?.boot || { vid: RY_VID, pid: RY_BOOT_PID };
  const isBoot = (d, b) => d.vendorId === b.vid && d.productId === b.pid;
  const isRyBoot = (d) => isBoot(d, bootOf(null)) || ryKnown().some((x) => isBoot(d, bootOf(x)));
  const ryLabel = (v) => `${v.model.brand} ${v.model.name}`;
  const ryName = (devId) => { const v = devId != null && ryVerdict(devId); return v?.model ? ryLabel(v) : ""; };

  async function ryGetStock(k, devId) {
    const v = ryVerdict(devId, { vid: k.vendorId });
    // A model the published list has no copy for is still asked: the list
    // is a snapshot, and the server keys its files by this model number
    const unlisted = v.importable && !v.model.cloud;
    if (!v.casefree && !unlisted) throw new Error(v.why);
    status(`Asking RongYuan's server for the ${v.model.brand} ${v.model.name} stock firmware…`);
    let got;
    try { got = await desktop.ryCloud(devId); } catch (e) {
      if (!unlisted) throw e;
      throw new Error(`RongYuan's server still has no stock firmware for the ${ryLabel(v)} (model ${devId}), so there is no way back yet and no install without opening the case. Nothing was sent to the keyboard. ${e.message}`);
    }
    const unpacked = await ryUnpack(got.bytes);
    const slice = rySlice(unpacked);
    const sha = await sha256hex(unpacked);
    const boot = ryBootIdIn(unpacked);
    needBoot(k, v, boot);
    const where = await keep(VENDOR.rongyuan, devId, boot && k.vendorId !== RY_VID ? unpacked : slice, { version: got.version, boot, from: "RongYuan's server", listed: sha === v.model.sha256, devId, ...(unlisted ? { matchedBy: `RongYuan's server, asked by model number ${devId}` } : {}) });
    status(`Saved the stock firmware ${got.version} for the ${v.model.brand} ${v.model.name}${where ? ` (${where})` : ""}. ` +
      (sha === v.model.sha256 ? "It matches the published checksum. " : "It is newer than the published list (RongYuan's server sends its latest). ") + "Now press Install Soul AT32.", "ok");
  }
  // A keyboard on a USB ID of its own: the copy must say how the keyboard
  // shows up in update mode (its updater's own USB ID)
  function needBoot(k, v, boot) {
    if (k.vendorId === RY_VID) return;
    if (!boot) throw new Error(`This copy has only the keyboard's program in it. The ${ryLabel(v)} needs a whole one (the maker's update file, or "Save the whole chip" from another ${ryLabel(v)}), because it also says how the keyboard shows up in update mode. Nothing was saved.`);
    if (!ryVerdict(v.model.devId, { vid: k.vendorId, stock: { boot } }).casefree) throw new Error(`This copy is for a keyboard with a different USB ID (its update mode is ${hex4(boot.vid)}:${hex4(boot.pid)}). Nothing was saved.`);
  }
  // "I have a stock file": the maker's ry_upgrade package (zip,
  // exe or x1), RongYuan's own download, or a stock copy from this program,
  // also one another owner made of the same model. Read as
  // bytes, checked, and matched to this keyboard's model number. Then it is
  // the stock copy: the way back, and the key to the case-free install.
  async function ryImport(k, devId) {
    const v = ryVerdict(devId, { vid: k.vendorId });
    if (v.refuse || !v.importable) throw new Error(v.why);
    const f = await pickFile();
    if (!f) return;
    status(`Looking for the keyboard firmware in ${f.name}… Nothing in the file is run.`);
    await ctx.sleepMs(30);
    const pkg = await readRyPackage(f.bytes, f.name);
    const sha = await sha256hex(pkg.image);
    let how;
    try { how = matchRyPackage(pkg, devId, { sha256: sha, published: v.model.sha256 }); } catch (e) {
      // A whole-chip copy names no model. The chip, the layout and the size are
      // checked; which keyboard it came from only its owner can say.
      if (!e.noName || !pkg.whole) throw e;
      if (!confirm(`This is a good whole copy of a RongYuan keyboard on the right chip, but it does not say which model it came from.\n\nPress OK only if you know it came from a ${ryLabel(v)} (model ${devId}), still on its own firmware. A copy from another model would leave some keys not working when you put it back.`)) return status("Nothing was saved.");
      how = "what you said about it";
    }
    const boot = ryBootIdIn(pkg.image);
    needBoot(k, v, boot);
    const where = await keep(VENDOR.rongyuan, devId, boot && k.vendorId !== RY_VID ? pkg.image : pkg.slice, { version: pkg.version || "", boot, from: "the maker's update file", file: f.name, devId, matchedBy: how, imageSha: sha });
    status(`Found the stock firmware${pkg.version ? " " + pkg.version : ""} for the ${ryLabel(v)} in ${f.name}. It is for this model (going by ${how}), and it is saved${where ? ` (${where})` : ""}. Nothing in the file was run. Now press Install Soul AT32.`, "ok");
  }

  async function ryOpenUpdater(title, boot = bootOf(null), sent = null) {
    ctx.flashShow(true, title, 0, "Waiting for RongYuan's updater");
    // exactly the update mode the stock copy names, nothing that only looks like it
    const match = (d) => isBoot(d, boot) && ctx.hasPage(d, RY_BOOT_USAGE.usagePage);
    let up = await ctx.waitFor((d, i, all) => match(d) && !all.includes(sent), 20000);
    if (!up && !desktop) {
      try { [up] = await navigator.hid.requestDevice({ filters: [{ vendorId: boot.vid, productId: boot.pid }] }); } catch { up = null; }
    }
    if (!up) throw new Error("The keyboard did not come back in RongYuan's update mode. Unplug it and plug it back in: it stays in update mode until a firmware is installed.");
    onlyOne((await ctx.hidDevices()).filter(match), "in update mode");
    if (!match(up)) throw new Error("That is not the keyboard in its update mode. Nothing was written.");
    if (!up.opened) await up.open();
    return up;
  }
  // Gives fresh(device): not plugged in while it wrote, so it can be the keyboard coming back
  async function ryWriteTo(up, slice, title) {
    const fresh = newcomer(await ctx.hidDevices());
    await ryWrite((f) => up.sendFeatureReport(0, f), async () => view(await up.receiveFeatureReport(0)), slice,
      (f, t) => ctx.flashShow(true, title, f, `${t} ${Math.round(f * 100)}%`), ctx.sleepMs);
    try { await up.close(); } catch { /* it restarts */ }
    return fresh;
  }

  async function ryInstall(k, devId, { oneWay = false } = {}) {
    const stock = await ryStockOk(devId);
    const v = ryVerdict(devId, { vid: k.vendorId, stock });
    const soul = await soulFile(VENDOR.rongyuan);
    if (oneWay) {
      // The owner's own choice, for a model with no stock copy anywhere:
      // Soul goes on through RongYuan's updater (never written), with no way
      // back to the stock firmware
      if (v.refuse || !v.oneWay || stock) throw new Error(v.why || "This keyboard has a saved stock copy: use Install Soul AT32 instead.");
      if (!confirm(`Install Soul AT32 ${soul.version} on the ${ryLabel(v)} with NO WAY BACK to its stock firmware?\n\n` +
        `RongYuan's update mode wipes the keyboard's own firmware first, and no copy of it can be read out or downloaded for this model. Once Soul is on:\n` +
        `- the stock firmware is gone, and with it wireless, the lights and the maker's app;\n` +
        `- the keyboard works by cable only, with Soul;\n` +
        `- RongYuan's updater stays on the keyboard (it is never written), so Soul can be put on again, or a stock copy if one ever turns up (the maker's update file, or RongYuan's server).\n\n` +
        `The keyboard's own settings and keymap are reset (its key calibration stays). If the key finder can't learn this board's wiring, the keys won't work under Soul until a fix.`)) return;
      if (!confirm(`Last check: there is no undo for this. The ${ryLabel(v)}'s stock firmware will be erased for good.\n\nInstall Soul AT32 anyway?`)) return;
    } else {
      if (!v.casefree) throw new Error(v.why);
      if (!stock) throw new Error("Save this keyboard's stock firmware first: it is the way back.");
      rySlice(stock.bytes);
      if (!v.boot) throw new Error("The saved stock copy does not say how this keyboard shows up in update mode. Get the stock firmware again. Nothing was sent.");
      if (!confirm(`Install Soul AT32 ${soul.version} on the ${ryLabel(v)}, without opening the case?\n\n` +
        `It goes on through RongYuan's own updater, which stays on the keyboard. The stock firmware you saved (${stock.version || stock.name}) goes back the same way, with one button.\n\n` +
        `Entering update mode resets the keyboard's own settings and keymap (its key calibration stays). With Soul AT32 the keyboard works by cable only and the lights stay off; both come back with the stock firmware.\n\nAfter it restarts, the key finder asks you to press every key once.`)) return;
    }
    const title = `Installing Soul AT32 ${soul.version}`;
    const boot = v.boot, not = ctx.keyboard?.()?.id;   // not: a Soul keyboard that is plugged in as well
    let sent = null;
    if (!isBoot(k, boot)) {
      if ((await ctx.hidDevices()).some((d) => isBoot(d, boot))) throw new Error("Another keyboard is plugged in and in update mode. Unplug it first, so the right one gets Soul. Nothing was sent.");
      ctx.flashShow(true, title, 0, "Switching the keyboard to update mode");
      // Two models can share one USB number, and another one may have been
      // plugged in since the card asked: the keyboard says again which it is
      const now = await ryInfo(k, true);
      if (now.devId !== devId) throw new Error(now.devId ? `This is another model now (${now.devId}, not ${devId}). Look at its card again first. Nothing was sent.` : `The keyboard did not say which model it is (${now.error}). Unplug it, plug it back in and try again. Nothing was sent.`);
      const d = sent = ryNormal(k);
      if (!d.opened) await d.open();
      setSent({ vendor: VENDOR.rongyuan, id: devId, boot, ...(oneWay ? { oneWay: true } : {}) });   // its program is wiped from here on
      await d.sendFeatureReport(0, ryIspPrepare());
      await ctx.sleepMs(100);
      await d.sendFeatureReport(0, ryEnterUpdater()).catch(() => {});   // it restarts at once
      ctx.dropKeyboard();
    }
    const up = await ryOpenUpdater(title, boot, sent);
    const fresh = await ryWriteTo(up, rySlice(soul.bytes), title);
    setInstalled({ vendor: VENDOR.rongyuan, id: devId, boot, not, ...(oneWay ? { oneWay: true } : {}) });
    ctx.flashShow(true, title, 1, "Waiting for Soul to start");
    await afterSoul(fresh);
  }

  async function ryPutBack(stock, title = "Putting the stock firmware back", name = "") {
    if (stock?.sha && (await sha256hex(stock.bytes)) !== stock.sha)
      throw new Error("The saved stock firmware does not match its check number. Save it again. Nothing was written.");
    if (!confirm(`Put the stock RongYuan firmware ${stock.version || ""} back on the ${name || "keyboard"}?${name ? "\n\nOnly on this model: in update mode a keyboard can't say which one it is." : ""}`)) return;
    const boot = bootOf(stock);
    const up = await ryOpenUpdater(title, boot);
    noteSoulMode(RY_BOOT_PID, false);
    const fresh = await ryWriteTo(up, rySlice(stock.bytes), title);
    const back = await ctx.waitFor((d, i, all) => fresh(d, i, all) && isRyStock(d, boot), 20000);
    status(back ? "The stock firmware is back on the keyboard." : "Written. If the keyboard does not start by itself, unplug it and plug it back in.", "ok");
  }

  const isRyStock = (d, boot) => (d.vendorId === RY_VID || RY_OWN_VIDS.includes(d.vendorId)) && !isBoot(d, boot) && !isBoot(d, bootOf(null));

  async function afterSoul(fresh) {
    const back = await ctx.waitFor((d, i, all) => fresh(d, i, all) && isSoul(d), 20000);
    ctx.flashShow(false);
    if (!back) {
      status("Written. If Soul does not show up, unplug the keyboard and plug it back in. If it still doesn't, it went back to the maker's update mode by itself (its safety net): put the stock firmware back, or install Soul again, from there.", "bad");
      return ctx.scan();
    }
    status("Soul AT32 is on, with no case opening.", "ok");
    await ctx.connectSoul(back);
  }

  //--------------------------------------------------------------------
  // Soul AT32 running behind a maker's updater
  //--------------------------------------------------------------------
  async function soulLeave(kb, mode, vendor) {
    const id = ctx.keyboard?.()?.id;
    if (vendor === VENDOR.rongyuan) setSent({ vendor, ...installedFor(id), kb: id });
    try { await kb.cmd(0xd7, mode); } catch { /* restarting */ }
    ctx.dropKeyboard();
  }
  //--------------------------------------------------------------------
  // A newer Soul AT32 on a keyboard that already runs it
  //--------------------------------------------------------------------
  const makerOf = (vendor) => (vendor === VENDOR.madlions ? "MadLions" : "RongYuan");
  const isUpdaterOf = (vendor) => (vendor === VENDOR.madlions
    ? (d) => d.vendorId === 0x373b && ML2_BOOT_PIDS.includes(d.productId)
    : isRyBoot);

  // From the running keyboard to the new Soul in one go: restart in the
  // maker's updater, write, wait for Soul, check it is the new one. `kb` null:
  // the keyboard is already in the updater (k is its card). part: which of the
  // two files (none: what the keyboard needs, soulparts.mjs partFor; in the
  // updater, the one that was on its way); why: soulparts.mjs partTitle
  async function soulUpdate(kb, vendor, k = null, { part, why = "" } = {}) {
    const wasSetUp = kb ? (await kb.cmd(0xd8))[2] === 1 : null;
    const soul = await soulFile(vendor, part || (kb ? partFor(wasSetUp) : soulParts()[k.productId] || "everyday"), { must: why === "keys" });   // checked before anything is sent
    const title = kb ? partTitle(why, "Soul AT32", soul.version) : `Installing Soul AT32 ${soul.version}`;
    // every RongYuan board shares one update mode: ask which keyboard this is
    if (!kb && vendor === VENDOR.rongyuan && !confirm(`Install Soul AT32 ${soul.version}?\n\nOnly if this is the keyboard Soul ran on before. Is it?`)) return;
    const kept = kb ? settingsKept(vendor, buildVersion(await buildOnKeyboard(kb, vendor))) : true;
    if (wasSetUp && !kept && !confirm(`This keyboard's Soul AT32 is an early one that kept its settings in another place.\n\nThe keys stay set up, but actuation, Rapid Trigger, key changes and the rest start fresh.\n\nUpdate to ${soul.version}?`)) return;
    const plugged = await ctx.hidDevices(), sent = kb ? plugged.find(isSoul) : null;
    let fresh;
    if (plugged.filter(isSoul).length > (kb ? 1 : 0)) throw new Error("Another Soul keyboard is plugged in. Unplug it first, so it is clear which one gets the update. Nothing was changed.");
    if (kb && plugged.some(isUpdaterOf(vendor)))
      throw new Error(`Another keyboard is plugged in and in ${makerOf(vendor)}'s update mode. Unplug it first, so the update goes to the right keyboard. Nothing was changed.`);
    const again = `The keyboard is waiting in ${makerOf(vendor)}'s update mode and nothing is lost: press Install Soul AT32 ${soul.version} on its card to try again.`;
    ctx.flashShow(true, title, 0, "Restarting the keyboard in update mode");
    // RongYuan's updater wipes the program as it starts: noted before, in case
    // the program is closed on the way
    if (kb && vendor === VENDOR.rongyuan) noteSoulMode(RY_BOOT_PID);
    if (kb) await soulLeave(kb, 0, vendor);
    if (vendor === VENDOR.madlions) {
      const { back, log, fresh: f } = await ml2Write(null, soul.bytes, title, { sent, onUpdater: (up) => { noteSoulMode(up.productId); notePart(up.productId, soul.part); }, ...(kb ? {} : { boots: [k.productId] }) });
      fresh = f;
      if (back && isUpdaterOf(vendor)(back))
        throw new Error(`Soul AT32 ${soul.version} was written, but the keyboard came back in MadLions' update mode instead of starting it. ${again}${log.where ? ` A log is saved in ${log.where}. To send it, drag it into Tell us how it went.` : ""}`);
    } else {
      const up = await ryOpenUpdater(title, k ? { vid: k.vendorId, pid: k.productId } : bootOf(sentTo()), sent).catch((e) => { throw new Error(`${e.message} Then press Install Soul AT32 ${soul.version} on its card.`); });
      try { fresh = await ryWriteTo(up, rySlice(soul.bytes), title); } catch (e) { throw new Error(`${e.message} ${again}`); }
      const s = sentTo();   // its first install stopped half way: this one is it
      if (!kb && s?.id != null && !s.kb) setInstalled(s);
    }
    ctx.flashShow(true, title, 1, "Waiting for Soul to start");
    const soulBack = await ctx.waitFor((d, i, all) => fresh(d, i, all) && isSoul(d), 20000);
    if (!soulBack)
      throw new Error(`Soul AT32 ${soul.version} was written, but Soul has not shown up yet. Unplug the keyboard and plug it back in. If it comes back in update mode, press Install Soul AT32 ${soul.version} on its card.`);
    ctx.flashShow(false);   // before it connects: that sets which buttons work
    await ctx.connectSoul(soulBack);
    const now = ctx.link?.();
    const key = now ? await buildOnKeyboard(now, vendor) : null;
    if (key && key !== buildOfFile(soul.bytes, vendor))
      throw new Error(`The keyboard still runs Soul AT32 ${buildVersion(key) || "from before"}. ${why ? "Try it again." : "Press Update again."}`);
    if (key && vendor === VENDOR.rongyuan) noteSoulMode(RY_BOOT_PID, false);   // every RongYuan board shares this one
    const lost = wasSetUp && now && (await now.cmd(0xd8).catch(() => null))?.[2] !== 1;
    if (lost) status(`Soul AT32 ${soul.version} is on, but it could not use the old key setup: set the keys up again below.`, "bad");
    else if (why === "keys") status("Soul is ready to find your keys.", "ok");
    else status(!key ? `Soul AT32 ${soul.version} was written, and Soul is running.`
      : `Done: ${why === "full" ? "the full " : ""}Soul AT32 ${soul.version} is on the keyboard.${!wasSetUp ? "" : !kept ? " Your keys stayed set up; the settings start fresh." : kept === "check" ? " Your keys stayed set up. Have a quick look at the settings you changed last: they may not all have come across." : " Your keys and settings stayed on it."}`, "ok");
  }

  async function soulBackToStock(kb, vendor) {
    const inst = installedFor(ctx.keyboard?.()?.id);
    if (!inst || inst.vendor !== vendor) throw new Error("This program has no record of which stock firmware goes back on this keyboard. Press Restart in update mode, then Install a firmware file there.");
    const stock = await savedOk(vendor, inst.id);
    if (!stock) throw new Error("The saved stock firmware is missing from this program. Press Restart in update mode, then Install a firmware file there.");
    const name = vendor === VENDOR.rongyuan ? ryName(inst.id) : "";
    if (!confirm(`Put the stock firmware back${name ? ` on the ${name}` : ""}?\n\nSoul's wiring and settings are wiped first, so the stock firmware starts clean.`)) return;
    await noneWaiting(vendor === VENDOR.madlions ? isUpdaterOf(vendor) : (d) => isBoot(d, bootOf(stock.boot ? stock : inst)));
    const sent = onlyOne((await ctx.hidDevices()).filter(isSoul), "running Soul", "Nothing was sent.");
    ctx.flashShow(true, "Putting the stock firmware back", 0, "Restarting in update mode");
    await soulLeave(kb, 1, vendor);
    if (vendor === VENDOR.madlions) {
      const title = "Putting the stock firmware back";
      const { fresh } = await ml2Write(inst.id, parseStockV2(stock.bytes, inst.id).image, title, { sent, onUpdater: (up) => noteSoulMode(up.productId, false) });
      const back = await ctx.waitFor((d, i, all) => fresh(d, i, all) && d.vendorId === 0x373b && d.productId === inst.id, 15000);
      status(back ? "The stock MadLions firmware is back on the keyboard." : "Written. If the keyboard does not start by itself, unplug it and plug it back in.", "ok");
    } else {
      const boot = bootOf(stock.boot ? stock : inst);
      const up = await ryOpenUpdater("Putting the stock firmware back", boot, sent);
      noteSoulMode(RY_BOOT_PID, false);
      const fresh = await ryWriteTo(up, rySlice(stock.bytes), "Putting the stock firmware back");
      const back = await ctx.waitFor((d, i, all) => fresh(d, i, all) && isRyStock(d, boot), 20000);
      status(back ? "The stock firmware is back on the keyboard." : "Written. If the keyboard does not start by itself, unplug it and plug it back in.", "ok");
    }
    ctx.scan();
  }
  // The whole chip as Soul sees it (bootloader, settings, calibration): read
  // twice over USB, kept only if both reads match
  async function soulSaveChip(kb) {
    const total = 256 * 1024, step = 60;
    const read = async (pass) => {
      const out = new Uint8Array(total);
      for (let a = 0; a < total; a += step) {
        const n = Math.min(step, total - a);
        const addr = 0x08000000 + a;
        const r = await kb.cmd(0xe4, addr & 255, (addr >> 8) & 255, (addr >> 16) & 255, addr >>> 24, n);
        if (!r || r[0] !== 0xe4) throw new Error("The keyboard would not let its chip be read. Nothing was saved.");
        out.set(r.subarray(1, 1 + n), a);
        if (a % (step * 256) === 0) ctx.flashShow(true, "Saving the whole chip", (pass + a / total) / 2, `Reading ${pass + 1} of 2`);
      }
      return out;
    };
    const a = await read(0), b = await read(1);
    if (a.some((x, i) => x !== b[i])) throw new Error("Two reads of the chip came back different. Nothing was saved.");
    const name = `AT32-soul-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.bin`;
    let where = "";
    if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", name, a).catch(() => "");
    else {
      const u = document.createElement("a");
      u.href = URL.createObjectURL(new Blob([a]));
      u.download = name;
      u.click();
      where = name;
    }
    kept({ where, inProgram: false, desktop: !!desktop, name });
    status(`Saved the whole chip (256 KB, read twice and matched)${where ? ` in ${where}` : ""}. It holds the maker's bootloader and the key calibration; the stock program itself was replaced by Soul.`, "ok");
  }

  //--------------------------------------------------------------------
  // What the device cards show
  //--------------------------------------------------------------------
  // Called by the page before it draws the cards. Nothing is sent to a
  // keyboard until a button is pressed (the RongYuan model number too).
  async function prepare() {}

  // { state, actions: [[label, fn]] } for a keyboard this module handles, or null
  function card(k) {
    if (!k.casefree && !k.ryCheck) return null;
    const A = [];
    if (k.vendorId === 0x373b) {
      const pid = ml2Pid(k);
      let stock = pid != null ? saved(VENDOR.madlions, pid) : null;
      // A saved file is the way back only if it is still a good one
      if (stock && checked.get(pid) !== stock.sha) {
        try { parseStockV2(stock.bytes, pid); checked.set(pid, stock.sha); } catch (e) { noStock.set(pid, e.message); stock = null; }
      }
      if (k.kind === "updater") {
        // It came here from Soul: Soul can go straight back on, stock copy or not
        const fromSoul = soulModes().includes(k.productId);
        if (fromSoul) A.push([`Install Soul AT32 ${FIRMWARE_CASEFREE[VENDOR.madlions].version}`, run(() => soulUpdate(null, VENDOR.madlions, k))]);
        else if (stock) A.push(["Install Soul AT32 (no case opening)", run(() => ml2Install(k))]);
        if (stock) A.push([`Put the stock firmware ${stock.version || ""} back`, run(() => ml2PutBack(k, pid, parseStockV2(stock.bytes, pid).image, stock.version))]);
        if (stock) A.push(["Start-up test (why Soul goes back to update mode)", run(() => ml2Test(k))]);
        A.push(["Install a stock firmware file…", run(async () => { const b = await pick(); if (b) { const s = parseStockV2(b, pid); await keep(VENDOR.madlions, pid, b, { version: s.version, from: "chosen file" }); await ml2PutBack(k, pid, s.image, s.version); } })]);
        return { state: fromSoul ? "It is in MadLions' update mode, and Soul ran on it before. Install Soul AT32 puts the newest one straight on; no stock firmware needed." : "It is in MadLions' update mode, waiting for a firmware file.", actions: A };
      }
      if (!stock && noStock.has(pid)) {
        A.push(["Choose the stock firmware file…", run(() => ml2ChooseStock(k))]);
        return { state: noStock.get(pid), actions: A };
      }
      if (!stock) {
        if (desktop?.downloadStock) A.push(["1. Save the stock firmware", run(() => ml2SaveStock(k))]);
        A.push([desktop?.downloadStock ? "Choose the stock firmware file…" : "1. Choose the stock firmware file…", run(() => ml2ChooseStock(k))]);
      }
      A.push([`${stock ? "" : "2. "}Install Soul AT32 (no case opening)`, stock ? run(() => ml2Install(k)) : null]);
      if (stock) A.push(["Start-up test (why Soul goes back to update mode)", run(() => ml2Test(k))]);
      return {
        state: stock ? `Its stock firmware ${stock.version || ""} is saved: Soul AT32 can go on through MadLions' own updater, and back off the same way. No case opening.`
          : "Soul AT32 goes on through MadLions' own updater, no case opening. First save its stock firmware: that is the way back.",
        actions: A,
      };
    }
    if (isRyBoot(k)) {
      // the keyboard this program sent here first, then the others it knows:
      // the update mode is the same on every model, so each button says whose it is
      const known = ryKnown().filter((x) => isBoot(k, bootOf(x))), inst = known[0];
      const backs = known.map((x) => ({ x, stock: saved(VENDOR.rongyuan, x.id) })).filter((b) => b.stock), stock = inst && backs.find((b) => b.x === inst)?.stock;
      const again = soulModes().includes(RY_BOOT_PID) || (inst?.oneWay && !stock);
      if (again) A.push([`Install Soul AT32 ${FIRMWARE_CASEFREE[VENDOR.rongyuan].version}`, run(() => soulUpdate(null, VENDOR.rongyuan, k))]);
      for (const b of backs) A.push([`Put the stock firmware ${b.stock.version || ""} back on the ${ryName(b.x.id) || `model ${b.x.id}`}`, run(() => ryPutBack(b.stock, undefined, ryName(b.x.id)))]);
      if (stock && !again) A.push(["Install Soul AT32 (no case opening)", run(() => ryInstall(k, inst.id))]);
      A.push(["Install a firmware file…", run(async () => {
        const f = await pickFile();
        if (!f) return;
        const b = f.bytes;
        let slice, version = "";
        try { slice = rySlice(b[0] === 0x50 && b[1] === 0x4b ? await ryUnpack(b) : b); }
        catch {
          // the maker's update package (zip / exe / x1): read as bytes, nothing run
          const pkg = await readRyPackage(b, f.name);
          slice = pkg.slice; version = pkg.version || "";
        }
        await ryPutBack({ bytes: slice, version, boot: { vid: k.vendorId, pid: k.productId } }, "Installing the firmware file");
      })]);
      return { state: "It is in RongYuan's update mode: its program is erased until a firmware is installed." + (backs.length > 1 ? " Pick the button with this keyboard's name: update mode can't tell." : ""), actions: A };
    }
    // Every other RongYuan keyboard, also the ones on a brand's own USB ID
    // (k.ryCheck: some of those are not Artery chips, the model number tells)
    if (k.vendorId === RY_VID || k.ryCheck) {
      const own = k.vendorId !== RY_VID;
      const info = devIds.get(`${k.vendorId}:${k.productId}`);
      if (!info || info.error) {
        A.push(["Check which model it is", run(async () => { await ryInfo(k, true); })]);
        return { recovery: own && !!info?.error, state: info?.error ? `Could not ask the keyboard which model it is (${info.error}). Close the maker's driver and other keyboard apps, then press Check which model it is.`
          : "What Soul can do depends on the exact model. Press Check which model it is: the keyboard is only asked its model number.", actions: A };
      }
      const stock = ryStock(info.devId);
      const v = ryVerdict(info.devId, { vid: k.vendorId, stock });
      const who = v.model ? `${ryLabel(v)} (model ${info.devId}, firmware ${info.version}). ` : `Model ${info.devId}. `;
      if (v.refuse) return { state: who + v.why, actions: A, refused: true };
      if (!v.casefree && v.importable) {
        if (desktop?.ryCloud) A.push(["Ask RongYuan's server anyway", run(() => ryGetStock(k, info.devId))]);
        A.push(["I have a stock file for it…", run(() => ryImport(k, info.devId))]);
        if (v.oneWay) A.push(["Install Soul AT32 with no way back…", run(() => ryInstall(k, info.devId, { oneWay: true }))]);
        return { state: `${who}${v.why} ${desktop?.ryCloud ? "That list may be out of date: Ask RongYuan's server anyway checks now (it only downloads; nothing is sent to the keyboard). " : ""}` +
          `A stock file can be the maker's update file (ry_upgrade), or a copy another owner saved from the same model. With it, Soul AT32 goes on with no case opening. ` +
          `Without it: open the case once (BOOT pad), and the whole chip is saved first.` +
          (v.oneWay ? ` Or, if you accept losing the stock firmware for good (wireless, lights, the maker's app), Install Soul AT32 with no way back: RongYuan's updater stays, so Soul can always be put on again.` : ""), actions: A, recovery: own };
      }
      if (!v.casefree) {
        return { state: `${who}${v.why} So Soul AT32 goes on through the chip's recovery mode instead (open the case once, BOOT pad), where the whole chip is saved first.`, actions: A, recovery: true };
      }
      if (!stock) {
        if (desktop?.ryCloud && v.model.cloud) A.push(["1. Get the stock firmware (RongYuan's server)", run(() => ryGetStock(k, info.devId))]);
        A.push([desktop?.ryCloud && v.model.cloud ? "I have a stock file for it…" : "1. I have a stock file for it…", run(() => ryImport(k, info.devId))]);
      }
      A.push([`${stock ? "" : "2. "}Install Soul AT32 (no case opening)`, stock ? run(() => ryInstall(k, info.devId)) : null]);
      return {
        state: who + (stock
          ? `Its stock firmware ${stock.version || ""} is saved${stock.from === "the maker's update file" ? " (from the maker's update file)" : ""}: Soul AT32 can go on through RongYuan's own updater, and back off the same way. No case opening.${own ? " Not tried on a real one yet." : ""}`
          : "Soul AT32 goes on through RongYuan's own updater, no case opening. First get its stock firmware: that is the way back."),
        actions: A,
      };
    }
    return null;
  }

  // Actions for Soul AT32 running behind a maker's updater
  function soulActions(kb, vendor) {
    const maker = vendor === VENDOR.madlions ? "MadLions" : "RongYuan";
    const inst = installedFor(ctx.keyboard?.()?.id);
    // Installed with no way back, and no stock copy found since: nothing to put back
    const noStock = inst?.vendor === vendor && inst.oneWay && !saved(vendor, inst.id);
    return [
      ...(noStock ? [] : [[`Put the stock ${maker} firmware back`, run(() => soulBackToStock(kb, vendor))]]),
      [`Restart in ${maker === "MadLions" ? "MadLions'" : maker + "'s"} update mode`, run(async () => {
        if (!confirm(`Restart the keyboard in ${maker === "MadLions" ? "MadLions'" : maker + "'s"} update mode?\n\nIt stops typing until a firmware is installed there.${vendor === VENDOR.rongyuan ? " RongYuan's updater erases the program as it starts, so Soul has to be installed again from there." : ""}`)) return;
        if (vendor === VENDOR.rongyuan) noteSoulMode(RY_BOOT_PID);
        const setUp = await kb.cmd(0xd8).then((r) => r[2] === 1, () => true);
        await soulLeave(kb, 0, vendor);
        const up = await ctx.waitFor(isUpdaterOf(vendor), 8000);
        if (up) { noteSoulMode(up.productId); notePart(up.productId, partFor(setUp)); }
        ctx.setBusy(false); ctx.scan();
      })],
      ["Save a copy of the whole chip", run(() => soulSaveChip(kb))],
    ];
  }

  return { prepare, card, soulActions, saved, installed, claimInstall, soulUpdate: (kb, vendor, opts) => run(() => soulUpdate(kb, vendor, null, opts))() };
}

export { VENDOR, ML2_BOOT_PIDS };
