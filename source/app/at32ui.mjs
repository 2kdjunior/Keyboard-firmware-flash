// Soul AT32 screens: the chip's recovery mode (save the whole chip, install
// Soul AT32, put the saved copy back) and the key finder wizard.
//
// ctx: { $, status(text, kind), desktop, flashShow(on, title, frac, text),
//        setBusy(on), connectSoul(), sleepMs(ms), onLights(), rescan(),
//        onFound() (the keys are saved, the keyboard restarts),
//        keyboard() -> { id, name } of the Soul keyboard connected, or null,
//        link() -> the connection to that keyboard, or null,
//        part() -> which Soul AT32 file is on it (small.mjs soulPart),
//        swap(part, why) puts the other one on in place (soulparts.mjs) and
//        comes back connected, or throws; moving(on): while that goes on;
//        soulBack() -> is that keyboard running Soul again? }
//
// The whole-chip copy belongs to one keyboard: the copy saved in this
// session goes to the Soul AT32 keyboard that comes up after the install
// (claimCopy). A chip in recovery mode has no name of its own, so before
// anything is erased its contents are read: Soul writes only the first 128 KB,
// what is after that is still the keyboard's own (fit). When the contents
// can't tell which keyboard it is, the program asks.
import { kept, onlyOne, sameChip } from "./safewrite.mjs";
import { Dfu, ARTERY_DFU, describeDump, usbDescriptorsIn } from "./dfu.mjs";
import { finderReport } from "./at32report.mjs";
import { At32Finder, FinderError, keyLimitOf, keyLimitText } from "./at32finder.mjs";
import { recoveryPlan } from "./soulchip.mjs";
import { decodeBlock, siteStep, siteAddr, siteInput } from "./at32block.mjs";
import { readyMapFor, readyLights } from "./at32maps.mjs";
import { shapeKeys, SHAPE_IDS, ENTER_KINDS, shapeId, shapeName, likelyEnter, keyPos, withHeights, withLiveFn } from "./at32layouts.mjs";
import { FIRMWARE_AT32 } from "./devices.mjs";
import { partFor, partTitle, readPart } from "./soulparts.mjs";
import { readFlash, buildOnKeyboard, buildOfFile, buildVersion } from "./at32version.mjs";
import {
  At32Lights, LightError, mapLights, buildLights, wiringPins, readWiring, lightsReport, lightingAvailable, decodeLight, LIGHT_OPS,
  buildChipLights, lightReason, STATE, ANSWERED, CHIP_VERSION, Q_LIGHTS,
} from "./at32light.mjs";
import { BOARD } from "./board.js";
import { pcKeys } from "./keycode.mjs";
import { cleanSerial } from "./kbid.mjs";

// Soul AT32 (recovery-mode build): its program ends here, and the key setup,
// settings and lights follow (up to 128 KB). The same place since 1.5; before
// that the key setup sat a little lower, inside what the program takes now.
const PROGRAM_KB = 86, SETUP_AT = 0x08000000 + PROGRAM_KB * 1024, PAGE = 2048;
const STOCK_KEY = "soulhe-at32-stock";        // the newest whole-chip copy of a stock firmware (base64)
const STOCK_META = "soulhe-at32-stock-meta";  // { name, size, kind, sha, when, file, kb, kbName }; file: it is in Documents too
const OTHERS_KEY = "soulhe-at32-stock-others"; // [{ ...the same, data }]: stock copies with no file, and the last copy of a chip with Soul on it
const FOUND_KEY = (serial) => `soulhe-finder-${serial}`; // the last key finder run on this keyboard (to go on with, or to put one key right later): { wiring, shape, enter, name, i, extras, skipped, keys: [{ index, place, delta }] }
const UPDATING_KEY = "soulhe-at32-updating";  // { id, name, setUp, setup, build, part, why } while an update is not finished
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const SWAP_NOTE = "The key finder is in the setup version of Soul, so that goes on first. The keyboard restarts by itself: about 20 seconds, leave it plugged in. When your keys are set up, the full Soul comes back on by itself.";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const $q = (el, sel) => el.querySelector(sel);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// The board on the page (board.js's shape) from the saved wiring block
export function boardFromAt32(blk) {
  const rows = [];
  withHeights(blk.keyPos.map((p, k) => ({ k, code: blk.keymap[0][k], x: p[0] / 4, w: p[1] / 4, y: p[2] })))
    .forEach((p) => { (rows[p.y] ||= []).push(p); });
  const layout = rows.filter(Boolean).map((row) => {
    row.sort((a, b) => a.x - b.x);
    let x = 0;
    return row.map((p) => {
      const e = { key: p.k };
      const gap = Math.round((p.x - x) * 100) / 100;
      if (gap > 0) e.x = gap;
      if (p.w !== 1) e.w = p.w;
      if (p.h !== 1) e.h = p.h;
      x = p.x + p.w;
      return e;
    });
  });
  const pairs = [[blk.keys.a, blk.keys.d], [blk.keys.w, blk.keys.s]].filter(([a, b]) => a < blk.numKeys && b < blk.numKeys);
  const trns = new Array(blk.numKeys).fill(1);
  return {
    name: blk.name || "Soul AT32", numKeys: blk.numKeys, layout, pairs, generic: true, at32: true,
    defaultKeymap: [blk.keymap[0], withLiveFn(blk.keymap[0], blk.keymap[1]), trns, trns], stockSlot: null, stockPid: blk.stockPid,
  };
}

async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Soul's own image, or half of one, is no way back to stock
const isStock = (c) => !["soul", "part", "instant"].includes(c.kind);
// The first page is empty or Soul's (souls: its images), whole or cut off
const startsCut = (chip, souls) => [[], ...souls].some((soul) => chip.subarray(0, PAGE).every((v, i) => v === 0xff || v === soul[i]));

// Both say which keyboard they are for (USB ID), and it is not the same one.
// The maker's own start program is the same on all of these.
function otherModel(now, copy) {
  const ids = (b) => new Set(usbDescriptorsIn(b).filter((u) => !(u.vid === 0x1209 && u.pid === 0x0001)).map((u) => `${u.vid}:${u.pid}`));
  const a = ids(now), b = ids(copy);
  return [...a].some((x) => !b.has(x)) && [...b].some((x) => !a.has(x));
}

// Is this the chip the copy was made of?
//   "same"   all of it is the copy's, empty or Soul's, and some only the copy has
//   "blank"  nothing on it can tell
//   "mixed"  some of it is the copy's, some is not (another one of the same model?)
//   "other"  none of it is the copy's
function fit(now, copy, souls) {
  const cut = startsCut(now, souls), soulOn = cut || describeDump(now).kind === "soul", began = now.subarray(0, PAGE).some((v) => v !== 0xff);
  let mine = 0, not = 0;
  for (let at = 0; at < now.length; at += PAGE) {
    let empty = true, bare = true, own = true;
    for (let i = at; i < at + PAGE; i++) {
      const b = now[i];
      if (copy[i] !== 0xff) bare = false;
      if (b === 0xff) continue;
      empty = false;
      if (b !== copy[i]) own = false;
    }
    const ours = souls.some((soul) => { for (let i = at; i < at + PAGE; i++) if (now[i] !== 0xff && now[i] !== soul[i]) return false; return true; });
    const past = at >= FIRMWARE_AT32.kb * 1024;   // Soul never writes here
    if (empty) { if (past && soulOn && began && !bare) not++; } else if (ours) continue; else if (own) mine++; else if (past || !soulOn) not++;
  }
  return not ? (mine ? "mixed" : "other") : mine ? "same" : "blank";
}

export function createAt32UI(ctx) {
  const { $, status, desktop } = ctx;
  // The whole-chip copy read in THIS session: Soul only goes on after one
  let session = null; // { bytes, size, kind, sha, name, installed, kb, kbName }
  let dfuBusy = false;
  // { id, name, setUp, setup, build, part, why }: sent to recovery mode for
  // another Soul AT32, not finished yet. Kept, so it can be finished after the
  // program was closed. setup, build: its key setup page and its program, to
  // know it again. part, why: the file it is getting, and what for
  let updating = null;
  try { updating = JSON.parse(localStorage.getItem(UPDATING_KEY) || "null"); } catch { /* unreadable */ }
  function setUpdating(v) {
    updating = v;
    try { if (v) localStorage.setItem(UPDATING_KEY, JSON.stringify(v)); else localStorage.removeItem(UPDATING_KEY); } catch { /* full */ }
  }
  let recoveryFrom = null; // { id, name }: the keyboard this program sent to recovery mode

  //--------------------------------------------------------------------
  // Recovery mode
  //--------------------------------------------------------------------
  const isDfu = (d) => d.vendorId === ARTERY_DFU.vendorId && d.productId === ARTERY_DFU.productId;
  async function recoveryDevices() {
    if (!("usb" in navigator)) return [];
    try { return (await navigator.usb.getDevices()).filter(isDfu); } catch { return []; }
  }
  function savedCopy() {
    try {
      const t = localStorage.getItem(STOCK_KEY);
      return t ? { bytes: unb64(t), ...JSON.parse(localStorage.getItem(STOCK_META) || "{}") } : null;
    } catch { return null; }
  }
  function otherCopies() {
    try { return JSON.parse(localStorage.getItem(OTHERS_KEY) || "[]").map(({ data, ...c }) => ({ ...c, bytes: unb64(data) })); } catch { return []; }
  }
  const savedCopies = () => [savedCopy(), ...otherCopies()].filter(Boolean);
  const metaOf = (c) => ({ name: c.name, size: c.size, kind: c.kind, sha: c.sha, when: c.when, file: c.file, kb: c.kb, kbName: c.kbName });
  // A stock copy that is nowhere else is never thrown away, and a copy of a
  // chip with Soul on it does not take the place of one
  function keepCopy(c) {
    const old = savedCopy(), others = otherCopies().filter((o) => o.sha !== c.sha);
    const keepOthers = (list) => localStorage.setItem(OTHERS_KEY, JSON.stringify(list.map((o) => ({ ...metaOf(o), data: b64(o.bytes) }))));
    try {
      if (old && isStock(old) && !isStock(c)) keepOthers([c, ...others.filter(isStock)]);
      else {
        if (old && isStock(old) && !old.file && old.sha !== c.sha) keepOthers([old, ...others]);
        localStorage.setItem(STOCK_KEY, b64(c.bytes));
        localStorage.setItem(STOCK_META, JSON.stringify(metaOf(c)));
      }
      return savedCopies().some((o) => o.sha === c.sha);
    } catch { return false; /* full: the Documents copy still exists */ }
  }

  // A Soul AT32 keyboard connected: after an install, the copy saved in this
  // session is its own
  function claimCopy(id, name) {
    if (updating && (!updating.id || updating.id === id)) setUpdating(null);   // it runs Soul: nothing half done
    if (recoveryFrom?.id === id) recoveryFrom = null;   // out of recovery mode again
    if (!session?.installed || session.kb || session.not === id) return;
    session.kb = id; session.kbName = name;
    try {
      const meta = JSON.parse(localStorage.getItem(STOCK_META) || "null");
      if (meta && meta.sha === session.sha && !meta.kb) localStorage.setItem(STOCK_META, JSON.stringify({ ...meta, kb: id, kbName: name }));
    } catch { /* fine */ }
  }

  async function render() {
    const box = $("at32rec");
    if (!box) return 0;
    const list = await recoveryDevices();
    box.innerHTML = "";
    if (!list.length) {
      if (!desktop && "usb" in navigator) {
        box.innerHTML = `<div class="row"><button id="at32find">Find a keyboard in recovery mode…</button></div>`;
        $("at32find").addEventListener("click", async () => {
          try { await navigator.usb.requestDevice({ filters: [ARTERY_DFU] }); } catch { /* closed */ }
          render();
        });
      }
      return 0;
    }
    for (const dev of list) box.appendChild(card(dev));
    return list.length;
  }

  function card(dev) {
    const div = document.createElement("div");
    div.className = "dev recovery";
    const saved = savedCopy();
    const fromSession = session ? `Saved this time: ${esc(session.name)} (${session.size / 1024} KB, ${esc(session.kindText)})` : "";
    div.innerHTML = `<h4>Keyboard in recovery mode (Artery chip)</h4>
      <div class="st">The chip's own recovery mode is waiting. You can let go of the BOOT pad now.</div>
      <small>USB 2E3C:DF11 · built into the chip, so nothing done here can remove it</small>
      <small id="at32recinfo">${fromSession || (saved ? `Last whole-chip copy: ${esc(saved.name || "")} (${(saved.size || saved.bytes.length) / 1024} KB${saved.kbName ? `, from ${esc(saved.kbName)}` : ""})` : "No whole-chip copy saved yet.")}</small>
      <ol class="note" style="margin:8px 0 0 18px;padding:0">
        <li>Save the whole chip: the stock firmware, its settings and key calibration. Soul only goes on after this.</li>
        <li>Install Soul AT32. The keyboard restarts with Soul, and the key finder opens.</li>
      </ol>
      <div class="row" style="margin-top:8px"></div>`;
    const row = div.querySelector(".row");
    const add = (text, fn, primary = false, enabled = true) => {
      const b = document.createElement("button");
      b.textContent = text; if (primary) b.className = "primary"; b.disabled = !enabled;
      b.addEventListener("click", () => fn(dev).catch((e) => { dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false); status(e.message, "bad"); render(); }));
      row.appendChild(b);
    };
    if (updating) {
      // Half written: its chip must not become the saved copy, and a full
      // install would wipe its key setup
      const name = updating.name || "the keyboard Soul was being updated on";
      const st = div.querySelector(".st");
      st.textContent = `The update of ${name} is not finished. Finish it here: its keys and settings are still on it.`;
      div.querySelector("ol").remove();
      add(`Finish the update to Soul AT32 ${FIRMWARE_AT32.version}`, finishUpdate, true);
      add("This is another keyboard", async () => { setUpdating(null); render(); });
    } else {
      add("1. Save the whole chip", saveChip, !session);
      add(`2. Install Soul AT32 ${FIRMWARE_AT32.version}`, installSoul, !!session, !!session);
    }
    add(saved || session ? "Put the saved copy back" : "Put a saved copy back…", putBack);
    if (saved || session) add("Put another copy back…", (d) => putBack(d, true));
    // The self-built Soul Instant 68 (instantui.mjs): its own button, and
    // only that one while a load of it is not finished
    if (ctx.instant?.unfinished) { row.innerHTML = ""; div.querySelector("ol")?.remove(); $q(div, ".st").textContent = "The chip's own recovery mode is waiting."; }
    if (desktop?.installRecoveryDriver) add("Install the recovery driver", installDriver);
    if (ctx.instant && !updating) {
      // Above the two steps, which are for keyboards somebody bought; below
      // them once the chip was saved, as then it is one of those
      const own = ctx.instant.section(dev), steps = div.querySelector("ol");
      if (steps && !session) {
        own.style.marginBottom = "16px";
        own.querySelector("button").className = "primary";
        steps.before(own);
        const bought = document.createElement("div");
        bought.className = "instantload";
        bought.innerHTML = "<b>Did you buy this keyboard?</b><small>Then these two steps are for it. They are not for a Soul Instant 68.</small>";
        steps.before(bought);
      } else div.appendChild(own);
    }
    return div;
  }

  async function openDfu(dev) {
    const dfu = new Dfu(dev);
    try {
      await dfu.open();
    } catch (e) {
      const driver = desktop?.installRecoveryDriver ? " Press Install the recovery driver (Windows needs it once), then unplug and replug the keyboard with the BOOT pad held." : "";
      throw new Error(`Could not open the recovery mode (${e.message}).${driver}`);
    }
    return dfu;
  }

  async function installDriver(dev) {
    status("Installing the recovery driver. Windows asks for permission once. It is only for this chip's recovery mode (USB 2E3C:DF11). If another program put its own driver there, this one replaces it.");
    const r = await desktop.installRecoveryDriver(dev.vendorId, dev.productId);
    status(r.ok ? "Recovery driver installed. Unplug the keyboard and plug it back in with the BOOT pad held." : `The driver installer stopped (code ${r.code}).`, r.ok ? "ok" : "bad");
  }

  async function readAll(dfu, title) {
    const size = dfu.layout.size;
    const read = async (pass) => dfu.read(0x08000000, size, (f) => ctx.flashShow(true, title, (pass + f) / 2, `Reading ${pass + 1} of 2: ${Math.round(f * 100)}%`));
    let a;
    try { a = await read(0); } catch (e) {
      if (e.locked) throw new Error("The chip refuses to be read: its memory is locked. Nothing was changed, and Soul will not go on this keyboard (its stock firmware could not be saved).");
      throw e;
    }
    const b = await read(1);
    if (!same(a, b)) throw new Error("Two reads of the chip came back different. Nothing was changed. Try another USB port or cable.");
    return a;
  }

  async function saveChip(dev) {
    if (dfuBusy) return;
    dfuBusy = true; ctx.setBusy(true);
    const dfu = await openDfu(dev);
    const bytes = await readAll(dfu, "Saving the whole chip");
    let what = describeDump(bytes);
    if (what.kind !== "empty" && what.kind !== "instant" && what.kind !== "soul" && startsCut(bytes, await soulImages().catch(() => [])))
      what = { kind: "part", text: "Its start is empty or half written, so this is not a copy of the stock firmware." };
    if (what.kind === "empty") {
      dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false);
      throw new Error(`${what.text} Nothing was saved, and Soul AT32 will not be installed from here.${bytes[0] === 0xff ? " If this is the Soul Instant 68 you built yourself, press Load Soul Instant 68: an empty chip is right for that." : ""}`);
    }
    const sha = await sha256(bytes);
    const when = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const name = `AT32-${what.kind}-${bytes.length / 1024}KB-${when}.bin`;
    let where = "";
    if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", name, bytes).catch(() => "");
    else download(name, bytes);
    const copy = { bytes, size: bytes.length, kind: what.kind, kindText: what.text, sha, name };
    kept({ where: desktop ? where : name, inProgram: keepCopy({ ...copy, when, file: !!(desktop && where) }), desktop: !!desktop, name });   // throws: then there is nothing to install from
    session = copy;
    dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false);
    status(`Saved the whole chip (${bytes.length / 1024} KB, read twice and matched). ${what.text}${where ? ` Kept in ${where}.` : desktop ? " Kept in this program." : " Kept in your downloads."}${!isStock(copy) && savedCopies().some(isStock) ? " The stock copy from before is still kept." : ""} Now press Install Soul AT32.`, "ok");
    render();
  }

  function download(name, bytes) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function writeVerify(dfu, image, title) {
    await dfu.write(0x08000000, image, (f) => ctx.flashShow(true, title, f * 0.8, `Writing ${Math.round(f * 100)}%`));
    const back = await dfu.read(0x08000000, image.length, (f) => ctx.flashShow(true, title, 0.8 + f * 0.2, `Checking ${Math.round(f * 100)}%`));
    if (!same(back, image)) throw new Error("The chip does not hold what was written. It is still in recovery mode: put the saved copy back.");
  }

  async function installSoul(dev) {
    if (!session) throw new Error("Save the whole chip first.");
    if (session.kind === "instant") throw new Error("This is a Soul Instant 68. Soul AT32 can't read its keys: press Load Soul Instant 68. Nothing was written.");
    if (!confirm(`Install Soul AT32 ${FIRMWARE_AT32.version}?\n\nThe chip's own program is replaced. The copy you just saved (${session.name}) puts it back with one button, from this same recovery mode.\n\nAfter it restarts, the key finder asks you to press every key once.`)) return;
    dfuBusy = true; ctx.setBusy(true);
    const { bytes: fw } = await readPart(FIRMWARE_AT32, "setup", { desktop });   // no key works yet: the one with the key finder
    const dfu = await openDfu(dev);
    const size = FIRMWARE_AT32.kb * 1024;
    if (dfu.layout.size < size) throw new Error(`This chip has ${dfu.layout.size / 1024} KB; Soul AT32 needs ${FIRMWARE_AT32.kb} KB. Nothing was written.`);
    // Soul, then blank up to 128 KB: the wiring page and settings area start empty
    const image = new Uint8Array(size).fill(0xff);
    image.set(fw.subarray(0, size));
    // The copy is the way back for one chip: is this still that one?
    const full = new Uint8Array(session.bytes.length).fill(0xff); full.set(image.subarray(0, full.length));
    const now = dfu.layout.size === session.bytes.length ? await dfu.read(0x08000000, session.bytes.length, (f) => ctx.flashShow(true, "Checking the chip", f * 0.1, `Is it the one you saved? ${Math.round(f * 100)}%`)) : null;
    if (!sameChip(now, session.bytes, full, 1)) throw new Error("This is not the chip you saved: its contents are different. Save the whole chip again first, so this keyboard has its own way back. Nothing was written.");
    await writeVerify(dfu, image, `Installing Soul AT32 ${FIRMWARE_AT32.version}`);
    session.installed = true;
    session.not = ctx.keyboard?.()?.id;   // a Soul keyboard that was there all along: not this one
    ctx.flashShow(true, `Installing Soul AT32 ${FIRMWARE_AT32.version}`, 1, "Starting Soul");
    await dfu.leave();
    dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false);
    status("Soul AT32 is on. If the keyboard does not show up within a few seconds, unplug it and plug it back in (without the BOOT pad).", "ok");
    await ctx.sleepMs(1500);
    await ctx.connectSoul();
    render();
  }

  // The first 128 KB of a chip with Soul AT32 freshly on it, for each of the two files
  async function soulImages() {
    const list = [];
    for (const part of ["everyday", "setup"]) {
      const image = new Uint8Array(FIRMWARE_AT32.kb * 1024).fill(0xff);
      image.set((await readPart(FIRMWARE_AT32, part, { desktop })).bytes.subarray(0, image.length));
      list.push(image);
    }
    return list;
  }

  // A newer Soul AT32 on a keyboard that already runs it: Soul restarts in the
  // chip's recovery mode by itself (no BOOT pad), and only the program part is
  // written, so the key setup and settings after it stay. The other of the two
  // files goes on the same way. part: which one (none: what the keyboard needs,
  // soulparts.mjs partFor); why: soulparts.mjs partTitle
  async function update(kb, { part, why = "" } = {}) {
    if ((await recoveryDevices()).length) throw new Error("Another keyboard is plugged in and in recovery mode. Unplug it first, so the update goes to the right keyboard. Nothing was changed.");
    const setUp = lastInfo?.state === 1;
    const fw = await readPart(FIRMWARE_AT32, part || partFor(setUp), { desktop, must: why === "keys" });
    if (fw.bytes.length > PROGRAM_KB * 1024) throw new Error("This Soul AT32 file is too big to go on by itself. Nothing was changed.");
    const page = await readFlash(kb, SETUP_AT, PAGE).catch((e) => { if (setUp) throw e; return null; });
    if (setUp && new TextDecoder().decode(page.subarray(0, 8)) !== "SOULAT32"
      && !confirm(`This keyboard's Soul AT32 is very old and keeps its key setup in another place, so the keys have to be set up again after the update.\n\nUpdate to ${FIRMWARE_AT32.version} anyway?`)) return;
    setUpdating({ ...(ctx.keyboard?.() || {}), setUp, setup: page && await sha256(page), build: await buildOnKeyboard(kb, 0), part: fw.part, why });
    recoveryFrom = ctx.keyboard?.() || null;
    ctx.flashShow(true, partTitle(why, "Soul AT32", FIRMWARE_AT32.version), 0, "Restarting the keyboard in recovery mode");
    try { await kb.cmd(2); } catch { /* restarting */ }   // libhmk COMMAND_BOOTLOADER
    let dev = null;
    for (let t = 0; t < 15000 && !dev; t += 250) { await ctx.sleepMs(250); [dev] = await recoveryDevices(); }
    if (!dev) setUpdating(null);
    if (!dev) throw new Error("The keyboard did not show up in recovery mode, so nothing was written. Unplug it and plug it back in: Soul starts again as before.");
    try { await finishUpdate(dev); } finally { dfuBusy = false; }
  }
  // Is this chip the one being updated? Its key setup page is never written by
  // an update, and its start is the old Soul, empty or the new Soul. true: go
  // on. Another firmware: an error. Can't tell: asks.
  async function isUpdating(dfu, soul) {
    const name = updating.name || "the keyboard Soul was being updated on";
    const chip = await dfu.read(0x08000000, 0x8000 + PAGE);
    if (describeDump(chip).kind === "instant") throw new Error("The keyboard in recovery mode is a Soul Instant 68, not the one being updated. Nothing was written.");
    const build = buildOfFile(chip, 0), begun = startsCut(chip, [soul]);
    const page = await dfu.read(SETUP_AT, PAGE);
    // (a key setup there: half of a Soul this program doesn't carry, from an update an older one began)
    if (!begun && build !== updating.build && !buildVersion(build) && new TextDecoder().decode(page.subarray(0, 8)) !== "SOULAT32") {
      const what = describeDump(await dfu.read(0x08000000, PROGRAM_KB * 1024));
      if (what.kind !== "soul") throw new Error(`This is not ${name}: its chip holds another firmware. Nothing was written. Unplug it and plug in ${name}. To do something else with this keyboard, press This is another keyboard.`);
    }
    if ((begun || build === updating.build) && updating.setup && updating.setup === await sha256(page)) return true;
    onlyOne(await recoveryDevices(), "in recovery mode");
    return confirm(`Is this ${name}?\n\nThe program can't tell from what is on its chip. Press OK only if you are sure: the update is finished then. On another keyboard it would replace the firmware without a copy of it.`);
  }
  async function finishUpdate(dev) {
    const { setUp, why = "" } = updating, title = partTitle(why, "Soul AT32", FIRMWARE_AT32.version);
    dfuBusy = true; ctx.setBusy(true);
    // The file it began with (an older program's update doesn't say: by what the keyboard needs)
    const { bytes: fw, part } = await readPart(FIRMWARE_AT32, updating.part || partFor(setUp), { desktop, must: why === "keys" });
    const dfu = await openDfu(dev);
    const image = new Uint8Array(PROGRAM_KB * 1024).fill(0xff);
    image.set(fw);
    ctx.flashShow(true, title, 0, "Checking that it is the right keyboard");
    if (!(await isUpdating(dfu, image))) {
      dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false);
      status("Nothing was written. Unplug this keyboard and plug in the one being updated, or press This is another keyboard.");
      return render();
    }
    await dfu.write(0x08000000, image, (f) => ctx.flashShow(true, title, f * 0.8, `Writing ${Math.round(f * 100)}%`));
    const back = await dfu.read(0x08000000, image.length, (f) => ctx.flashShow(true, title, 0.8 + f * 0.2, `Checking ${Math.round(f * 100)}%`));
    if (!same(back, image)) throw new Error("The chip does not hold what was written. Leave the keyboard plugged in and press Finish the update to try again.");
    ctx.flashShow(true, title, 1, "Starting Soul");
    await dfu.leave();
    setUpdating(null);
    await ctx.sleepMs(1500);
    ctx.flashShow(false);   // before it connects: that sets which buttons work
    await ctx.connectSoul();
    dfuBusy = false; ctx.setBusy(false); ctx.rescan?.();   // (no card was drawn while it was busy)
    const now = ctx.link?.(), kept = setUp && now && lastInfo?.state === 1;
    if (!now) status(`Soul AT32 ${FIRMWARE_AT32.version} is written and checked. If the keyboard does not show up, unplug it and plug it back in.`, "ok");
    else if (setUp && !kept) status(`Soul AT32 ${FIRMWARE_AT32.version} is on, but it could not use the old key setup: set the keys up again below.`, "bad");
    else if (part === "setup" && why === "keys") status(`Soul is ready to find your keys.${kept ? " The keys you have still work until then: press Forget the wiring and find the keys again." : ""}`, "ok");
    else status(`Done: ${why === "full" ? "the full " : ""}Soul AT32 ${FIRMWARE_AT32.version} is on the keyboard.${kept ? " Your keys and settings stayed on it." : ""}`, "ok");
    render();
  }

  // The copy to put back on the chip in front of us, or null (said no)
  async function chooseCopy(dfu, picked) {
    const size = dfu.layout.size, all = picked ? [picked] : [session, ...savedCopies().filter((c) => !session || c.sha !== session.sha)].filter(Boolean);
    const right = all.filter((c) => c.bytes.length === size);
    if (!right.length) throw new Error(`That copy is ${all[0].bytes.length / 1024} KB but this chip holds ${size / 1024} KB: it is from a different keyboard. Nothing was written. Pick the copy you saved from this one.`);
    const now = await dfu.read(0x08000000, size, (f) => ctx.flashShow(true, "Checking the chip", f, `Is it the keyboard this copy is from? ${Math.round(f * 100)}%`));
    ctx.flashShow(false);
    const souls = await soulImages().catch(() => []), from = recoveryFrom, onChip = describeDump(now), here = (c) => same(c.bytes, now);
    const order = ["same", "blank", "mixed", "other"], own = (c) => !!(c.kb && from && c.kb === from.id);
    const rated = right.map((c) => ({ c, is: otherModel(now, c.bytes) ? "other" : fit(now, c.bytes, souls) }))
      .sort((a, b) => order.indexOf(a.is) - order.indexOf(b.is) || own(b.c) - own(a.c));
    // What is on the chip already is only put back when there is nothing else
    let list = rated.filter((r) => !here(r.c));
    if (!list.length) list = rated;
    const known = list.filter(({ c, is }) => is === "same" || !(c.kb && from) || own(c));
    if (!known.length)
      throw new Error(`The saved copy is from ${list[0].c.kbName || "another keyboard"}, not from ${from.name}. Nothing was written. Press Put another copy back… and pick ${from.name}'s own copy (Documents\\Soul HE\\stock-backup).`);
    for (const { c, is } of known.filter((r) => r.is === known[0].is)) {
      const doubt = is === "mixed" ? "Only part of this chip matches the copy. It may be another keyboard of the same model.\n\n"
        : is === "other" ? "This chip does not match this copy, so it looks like another keyboard.\n\n" : "";
      if (is !== "same") onlyOne(await recoveryDevices(), "in recovery mode");   // it can't say which one it is
      if (!doubt && (picked || c === session || own(c))) return c;
      if (is === "other" && isStock(onChip) && !startsCut(now, souls) && ![session, ...savedCopies()].some((k) => k && here(k)))
        throw new Error("This chip holds another firmware than the copy, so it looks like another keyboard. Nothing was written. Unplug it and plug in the right one. If this is the right one, press Save the whole chip first, then try again.");
      if (confirm(`${doubt}${picked ? `This copy is the file you picked (${c.name}).` : `${c.kb ? `This copy was saved from ${c.kbName || "another keyboard"}` : "The program doesn't know which keyboard this copy was saved from"}${c.when ? ` (${c.when})` : ""}.`}\n\nPut it back only if this chip is that same keyboard. Is it?`)) return c;
    }
    return null;
  }

  async function putBack(dev, pick = false) {
    pick ||= !session && !savedCopy();
    const picked = pick ? await pickCopy() : null;
    if (pick && !picked) return;
    const dfu = await openDfu(dev);
    dfuBusy = true; ctx.setBusy(true);
    const copy = await chooseCopy(dfu, picked);
    dfuBusy = false; ctx.setBusy(false);
    if (!copy) return;
    const bytes = copy.bytes;
    const what = describeDump(bytes);
    if (!confirm(`Put this copy back on the chip?\n\n${copy.name || "chosen file"}\n${what.text}\n\nEverything on the chip now is replaced.`)) return;
    dfuBusy = true; ctx.setBusy(true);
    await writeVerify(dfu, bytes, "Putting the saved copy back");
    setUpdating(null);
    await dfu.leave();
    dfuBusy = false; ctx.setBusy(false); ctx.flashShow(false);
    status("Done: the saved copy is back on the chip. Unplug the keyboard and plug it back in (without the BOOT pad).", "ok");
    render();
  }

  function pickCopy() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = ".bin";
      input.onchange = async () => {
        const f = input.files[0];
        resolve(f ? { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name } : null);
      };
      input.click();
    });
  }

  //--------------------------------------------------------------------
  // Key finder
  //--------------------------------------------------------------------
  let fs = null; // finder state

  let lastInfo = null;
  const SLOW_MS = 12000;   // no key for this long: say what to do
  const finderLines = [];
  let lastFail = "";
  async function onSoul(kb) {
    finderLines.length = 0;
    const finder = new At32Finder(kb, { log: (t) => { console.debug("[finder]", t); finderLines.push(t); } });
    const info = lastInfo = await finder.info();
    if (info.state === 1) {
      const blk = decodeBlock(await finder.readBlock());
      if (!blk || !blk.checkOk) throw new Error("The keyboard's wiring block is damaged. Forget the wiring and run the key finder again.");
      hideFinder();
      await prepareLights(kb, finder, info, blk).catch((e) => { console.debug("[lights]", e); hideLights(); });
      return { setUp: true, board: boardFromAt32(blk), info, finder };
    }
    hideLights();
    // the most keys this build holds (Soul CH32V on 64 KB RAM: 88, not 110)
    info.keyLimit = await finder.keyLimit().catch(() => keyLimitOf(info.maxKeys, 0));
    await showFinder(finder, info);
    return { setUp: false, info, finder };
  }

  function hideFinder() { $("finderbox")?.classList.add("hidden"); fs = null; }

  // What was found before the cable came out, Stop or the program closed. Only
  // for the same chip: another keyboard has its keys elsewhere.
  const unfinished = () => { try { const v = fs?.store && JSON.parse(localStorage.getItem(fs.store)); return v?.v === 1 && v.keys?.length ? v : null; } catch { return null; } };
  function keep() {
    const wiring = fs?.store && fs.keys.length ? fs.finder.wiring() : "";
    if (!wiring) return;
    const { finder, shape, enter, i, extras } = fs;
    try { localStorage.setItem(fs.store, JSON.stringify({ v: 1, wiring, shape, enter, i, extras, name: $("fname")?.value || "", skipped: [...fs.skipped], keys: fs.keys.map((k) => ({ index: k.index, place: finder.placeOf(k.site), delta: k.delta })) })); } catch { /* full: not kept */ }
  }

  async function showFinder(finder, info) {
    const box = $("finderbox");
    let serial = "";
    try { serial = cleanSerial(await finder.kb.serial()); } catch { /* it doesn't say: nothing is kept */ }
    fs = { finder, info, keys: [], skipped: new Set(), shape: null, enter: "", list: [], i: 0, extras: 0, abort: null, store: serial && FOUND_KEY(serial) };
    const was = unfinished(), enter = was?.enter ?? likelyEnter(pcKeys);
    box.classList.remove("hidden");
    const map = readyMapFor(info);
    fs.map = map;
    box.innerHTML = `<h4>Set up this keyboard${map ? "" : ": the key finder"}</h4>
      ${map ? `<div id="fready" style="margin:0 0 14px">
        <p style="margin:0 0 6px"><b>Is this a ${esc(map.models)}?</b> Soul already knows where its keys are, so you don't need the key finder. You press ${map.check.length} keys to check, and it's done.</p>
        <div class="row"><button id="fmap" class="primary">Use the ready-made key map</button></div>
      </div>
      <p class="note" style="margin:0 0 4px"><b>Any other keyboard:</b> use the key finder.</p>` : ""}
      <p class="note" style="margin:0">Soul AT32 is running, but it does not know this keyboard's wiring yet, so no key works. The finder learns it: first it watches the board for a minute (don't touch it), then you press each key once, all the way down.</p>
      <div class="row" id="fsetup" style="margin-top:8px">
        <span style="display:inline-flex;align-items:center;gap:12px"><label for="fshape" style="width:auto">Keyboard shape</label>
        <select id="fshape" style="width:auto;min-width:190px"></select></span>
        <span style="display:inline-flex;align-items:center;gap:12px"><label for="fenter" style="width:auto">Enter key</label>
        <select id="fenter" style="width:auto">${ENTER_KINDS.map(([id, t]) => `<option value="${id}"${id === enter ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></span>
        <span style="display:inline-flex;align-items:center;gap:12px"><label for="fname" style="width:auto">Name</label>
        <input id="fname" value="${esc(was?.name || "My keyboard")}" maxlength="31" style="width:180px"></span>
      </div>
      <div class="row" id="fgo" style="margin-top:8px">
        <button id="fresume" class="primary hidden"></button>
        <button id="fstart">Start</button>
      </div>
      <div id="fstage" class="hidden" style="margin-top:10px;scroll-margin-top:12px">
        <div class="bar"><i id="fbar"></i></div>
        <p id="fask" role="status" tabindex="-1" style="font-size:18px;margin:6px 0;outline:none"></p>
        <div id="fpic" style="position:relative;margin:8px 0;max-width:100%"></div>
        <div class="row" id="fbtns">
          <button id="fskip">Skip this key</button>
          <button id="fback">Back one key</button>
          <button id="ffinish" class="hidden">Finish and save</button>
          <button id="fstop">Stop</button>
        </div>
        <p class="note" id="fnote"></p>
      </div>
      ${keyLimitText(info.keyLimit || 999) ? `<p class="note" id="flimit" style="margin:6px 0 0">${esc(keyLimitText(info.keyLimit))}</p>` : ""}
      <div class="row" style="margin-top:8px">
        <button id="freport" class="ghost">Save a finder report</button>
        <span class="note">If the finder can't work this board out: a file that shows how every pin and sensor input behaves (weak pulls only, nothing written). Drag it into Tell us how it went, so the finder can learn this board.</span><button class="ghost" data-tell>Tell us how it went</button>
      </div>`;
    const shapes = () => { const now = $("fshape").value || was?.shape || SHAPE_IDS[0]; $("fshape").innerHTML = SHAPE_IDS.map((id) => `<option value="${id}"${id === now ? " selected" : ""}>${esc(shapeName(shapeId(id, $("fenter").value)))}</option>`).join(""); };
    shapes(); $("fenter").addEventListener("change", shapes);
    startButtons(true);
    $("fstart").addEventListener("click", () => beginFinder(false));
    $("fresume").addEventListener("click", () => beginFinder(true));
    $("fpic").addEventListener("click", (e) => { const d = e.target.closest("[data-i]"); if (d && fs?.abort && fs.picking) { fs.to = +d.dataset.i; fs.abort.abort(); } });
    $("fmap")?.addEventListener("click", () => runFinder(() => useReadyMap(map)));
    $("fskip").addEventListener("click", () => { if (fs) { fs.skip = true; fs.abort?.abort(); } });
    $("fback").addEventListener("click", () => { if (fs) { fs.back = true; fs.abort?.abort(); } });
    $("ffinish").addEventListener("click", () => { if (fs) { fs.finish = true; fs.abort?.abort(); } });
    $("fstop").addEventListener("click", () => { if (fs) { fs.stop = true; fs.abort?.abort(); } });
    $("freport").addEventListener("click", () => saveReport(finder).catch((e) => { ctx.setBusy(false); ctx.flashShow(false); status("The finder report stopped: " + e.message, "bad"); }));
    if (ctx.part?.() === "everyday") $("freport").parentElement.classList.add("hidden");   // (nothing in it can look at the pins)
    const why = { 2: "Its saved wiring is damaged.", 3: "A pin of its saved wiring failed the safety check at start (something else drives it).",
      4: "Its column counter has no reset line and could not line itself up with the keys at start." }[info.state];
    status(why ? `Soul AT32 is on the keyboard but does not scan: ${why} Run the key finder again.` : map ? "Soul AT32 is on the keyboard. Set up its keys below." : "Soul AT32 is on the keyboard. Run the key finder to set it up.", why ? "bad" : "ok");
  }

  // (a run that ends after the keyboard came back has nothing to say any more)
  function runFinder(go) { const me = fs; return go().catch((e) => { if (!fs || fs === me) finderFail(e); }); }
  // The everyday Soul AT32 has no key finder in it. The setup one goes on
  // first, in place, and this card is drawn again for it: same shape, same name
  async function beginFinder(resume) {
    if (ctx.part?.() === "everyday") {
      const chosen = ["fshape", "fenter", "fname"].map((id) => $(id).value);
      if (!confirm(`Get Soul ready to find your keys?\n\n${SWAP_NOTE}`)) return;
      try { await ctx.swap("setup", "keys"); } catch (e) { status(`The key finder could not start. ${e.message}`, "bad"); return; }
      if (!fs || ctx.part() === "everyday") return;
      ["fenter", "fshape", "fname"].forEach((id, i) => { $(id).value = chosen[[1, 0, 2][i]]; if (!i) $(id).dispatchEvent(new Event("change")); });
    }
    await runFinder(() => startFinder(resume ? unfinished() : null));
  }

  async function saveReport(finder) {
    if (!confirm("Save a finder report?\n\nFor two or three minutes Soul moves each pin with its weak pulls and reads the sensor inputs, the same as the key finder does. If it finds the switch that powers the sensors, it keeps it on and looks again, and may then ask to try the pins that are held down. Don't touch the keys unless it asks. Nothing is written to the keyboard.")) return;
    ctx.setBusy(true);
    const title = "Finder report";
    const text = await finderReport(finder, { lines: finderLines, reason: lastFail, ask: (t) => confirm(t), progress: (t, f) => ctx.flashShow(true, title, f, t) });
    ctx.flashShow(false); ctx.setBusy(false);
    const name = `soul-at32-finder-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    if (desktop?.saveInfo) {
      const file = await desktop.saveInfo(name, text);
      status(`Saved the finder report in ${file} and opened it. To send it, press Tell us how it went and drag the file in.`, "ok");
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click();
      status(`Saved the finder report as ${name}. To send it, press Tell us how it went and drag the file in.`, "ok");
    }
    return text;
  }

  function finderFail(e) {
    lastFail = e.message;
    ctx.setBusy(false);
    $("fbar") && ($("fbar").style.width = "0");
    if (fs) fs.abort = null;
    const was = unfinished(), n = was ? ` The ${was.keys.length} ${was.keys.length === 1 ? "key" : "keys"} you did ${was.keys.length === 1 ? "is" : "are"} kept.` : "";
    startButtons(true);
    if (e instanceof FinderError && e.message === "stopped") { status(`Key finder stopped. Nothing was written.${n}`, ""); $("fstage")?.classList.add("hidden"); $(was ? "fresume" : "fstart")?.focus(); return; }
    // (the cable came out: what the browser says about it helps nobody)
    const away = !(e instanceof FinderError) && /not open|disconnected|Failed to/i.test(e.message);
    const text = e instanceof FinderError ? e.message : away ? "The keyboard went away. Plug it back in to go on." : `Something went wrong: ${e.message}`;
    status(`${text}${n}`, "bad");
    if ($("fask")) $("fask").textContent = (e instanceof FinderError ? "The finder stopped: " : "") + text + n;
    if ($("fnote")) $("fnote").textContent = "";
    $("fbtns")?.classList.add("hidden");
    if (away) startButtons(false);   // this card is drawn again once it is back
  }

  function startButtons(on) {
    for (const id of ["fstart", "fmap", "fresume", "fshape", "fenter"]) if ($(id)) $(id).disabled = !on;
    for (const id of ["fready", "fsetup", "fgo"]) $(id)?.classList.toggle("hidden", !on && !$("fstage").classList.contains("hidden"));   // (while it asks, only the question)
    const go = $("fresume"), was = unfinished();
    if (!go) return;
    go.textContent = was ? `Carry on (${was.keys.length} ${was.keys.length === 1 ? "key" : "keys"} done)` : "";
    go.classList.toggle("hidden", !was);
    $("fstart").textContent = was ? "Start again" : "Start";
    $("fstart").classList.toggle("primary", !was && !$("fmap"));
    $("fmap")?.classList.toggle("primary", !was);
  }

  // A key by what this PC types with it: on AZERTY the owner is asked for the A
  // that is printed on the cap in that place, not for the US keyboard's Q
  const say = (k) => (k.code > 1 && pcKeys.get(k.code)) || k.label;
  const sayWhere = (k) => say(k) + (k.where ? ` (${k.where})` : "");

  function drawPic() {
    const el = $("fpic"), U = 34;
    if (!el || !fs) return;
    const W = Math.max(...fs.list.map((k) => k.x + k.w)), H = Math.max(...fs.list.map((k) => k.y + (k.h || 1))), pc = (v, of) => `${(v / of) * 100}%`;
    el.innerHTML = fs.list.map((k, i) => {
      const done = fs.keys.find((f) => f.index === k.index), skipped = fs.skipped.has(i);
      const bg = i === fs.i ? "var(--accent)" : done ? "#2f5a41" : skipped ? "#2a2d35" : "#171a21";
      return `<div data-i="${i}" title="${esc(say(k))}" style="position:absolute;left:${pc(k.x, W)};top:${pc(k.y, H)};width:calc(${pc(k.w, W)} - 3px);height:calc(${pc(k.h || 1, H)} - 3px);border:1px solid var(--line);border-radius:5px;background:${bg};font-size:10px;overflow:hidden;white-space:nowrap;display:flex;align-items:center;justify-content:center;color:${i === fs.i ? "var(--accent-ink)" : skipped ? "var(--dim)" : "var(--text)"}">${esc(say(k))}</div>`;
    }).join("");
    el.style.width = W * U + "px"; el.style.aspectRatio = `${W} / ${H}`;
  }

  // A board Soul already knows (app/at32maps.mjs): look at it, have a few
  // keys pressed (are they where the map says, and how far do they move?),
  // then save the whole map. Nothing is written before those keys match.
  async function useReadyMap(map) {
    $("fstage").classList.remove("hidden");
    startButtons(false); $("fbtns").classList.remove("hidden");
    for (const id of ["fskip", "fback", "ffinish"]) $(id).classList.add("hidden");
    fs.shape = map.shape; fs.enter = ""; fs.abort = null; fs.picking = false;
    $("fask").focus();
    fs.keys = []; fs.skipped = new Set(); fs.list = shapeKeys(map.shape);
    $("fbar").style.width = "10%";
    $("fask").textContent = "Checking the keyboard. Don't touch the keys.";
    $("fnote").textContent = "";
    const all = await fs.finder.useMap(map);
    const only = new Set(all.map((k) => k.site));
    const wanted = map.check.map((l) => all.find((k) => k.label === l));
    const deltas = [];
    let wrong = 0;
    for (let i = 0; i < wanted.length;) {
      const k = wanted[i];
      fs.i = k.index;
      drawPic();
      $("fbar").style.width = Math.round(20 + (70 * i) / wanted.length) + "%";
      $("fask").innerHTML = `Press <b>${esc(say(k))}</b> all the way down, then let go.`;
      fs.abort = new AbortController();
      fs.stop = false;
      const got = await fs.finder.waitForKey({ signal: fs.abort.signal, only });
      if (got.site === k.site) {
        fs.keys.push(k);
        deltas.push(got.delta);
        $("fnote").textContent = `${say(k)}: right where the map has it.`;
        i++;
        continue;
      }
      const seen = all.find((x) => x.site === got.site);
      if (++wrong >= 4) throw new FinderError(`The keys are not where the ${map.name} has them. Nothing was written. Use the key finder below instead.`);
      $("fnote").textContent = `Soul saw ${say(seen)}, not ${say(k)}. Press ${say(k)} again. If it keeps saying this, your keyboard is wired differently: press Stop and use the key finder.`;
    }
    const lower = deltas.filter((d) => d < 0).length;
    if (lower && lower !== deltas.length) throw new FinderError("Some keys read higher when pressed and some lower. Nothing was written.");
    const travel = Math.min(...deltas.map(Math.abs)) * (lower ? -1 : 1);
    fs.keys = all.map((k) => ({ ...k, delta: travel, pos: keyPos(k) }));
    if ($("fname").value === "My keyboard") $("fname").value = map.name;
    await finish();
    // Connected again with its keys: the lights straight after
    if ((!ctx.link || ctx.link()) && lt?.map && canChip() && !lt.info.saved) await turnOnLights().catch(lightsFail);
  }

  // was: an unfinished run to go on with (unfinished)
  async function startFinder(was = null) {
    status("");
    $("fstage").classList.remove("hidden");
    startButtons(false); $("fbtns").classList.remove("hidden");
    $("fskip").classList.remove("hidden"); $("fback").classList.remove("hidden");
    if (was) { $("fenter").value = was.enter; $("fenter").dispatchEvent(new Event("change")); $("fshape").value = was.shape; }
    fs.shape = $("fshape").value; fs.enter = $("fenter").value;
    fs.list = shapeKeys(shapeId(fs.shape, fs.enter));
    fs.keys = []; fs.skipped = new Set(); fs.i = fs.extras = 0; fs.abort = null; fs.stop = false; fs.pair = ""; fs.echo = false;
    drawPic();
    $("ffinish").classList.add("hidden");
    $("fask").focus({ preventScroll: true }); $("fstage").scrollIntoView({ block: "start" });
    $("fask").textContent = "Watching the board. Don't touch the keys.";
    // (busy: the keyboard works by itself and can't be stopped half way)
    const progress = (text, frac, busy) => { if (fs.stop && !busy) throw new FinderError("stopped"); $("fbar").style.width = Math.round(frac * 100) + "%"; $("fnote").textContent = fs.stop ? "Stopping in a moment." : text; };
    // The universal finder only uses the weak pulls. Select pins held down by
    // resistors beat those, so it can end up with too few places for the
    // keys (or none at all): offer to let Soul drive the pins that pass its
    // drive check, and look again.
    const keys = fs.list.length;
    const askDrive = (found) => confirm((found ? `The keyboard found only ${found} place${found === 1 ? "" : "s"} for keys, but this keyboard has ${keys} keys.\n\n`
      : `The keyboard could not find where its ${keys} keys are read.\n\n`)
      + `The pins that choose which key is read ${found ? "are" : "may be"} held down too firmly for the gentle test it uses. Soul can drive those pins instead.\n\n`
      + "Before it uses any pin, it drives it for about a millionth of a second and checks that it follows. A pin another chip holds fails that check and is left alone.\n\n"
      + "Nothing is written to the keyboard until you press Finish and save.\n\nLook again with Soul driving those pins?");
    let res;
    try {
      res = await fs.finder.discover(progress);
    } catch (e) {
      if (!(e instanceof FinderError) || !e.wireFailed || e.drive || !askDrive(0)) throw e;
      $("fask").textContent = "Looking again, with Soul driving the pins that pass the check. Don't touch the keys.";
      res = await fs.finder.discover(progress, { drive: true });
    }
    if (res.engine === "wire" && !res.drive && res.sites < keys && askDrive(res.sites)) {
      $("fask").textContent = "Looking again, with Soul driving the pins that pass the check. Don't touch the keys.";
      res = await fs.finder.discover(progress, { drive: true });
    }
    if (fs.stop) throw new FinderError("stopped");
    $("fnote").textContent = res.engine === "wire"
      ? `This board is wired in a way the quick finder does not know, so the keyboard worked it out itself. Found ${res.text}.`
      : `Found ${res.text}.`;
    if (was) $("fnote").textContent = goOn(was) ? "Carrying on where you stopped." : "Soul reads this keyboard another way than last time, so the keys start again from the first one.";
    await keyLoop();
  }

  // The keys of an unfinished run, when this run learnt the same wiring
  function goOn(was) {
    const f = fs.finder, total = fs.list.length;
    if (was.wiring !== f.wiring()) return false;
    const extra = (n) => ({ label: `Extra ${n}`, code: 0, fn: 1, x: n - 1, w: 1, y: Math.max(...fs.list.slice(0, total).map((k) => k.y)) + 1, index: total + n });
    const keys = was.keys.map((k) => { const at = k.index < total ? fs.list[k.index] : extra(k.index - total), site = f.siteOf(k.place); return at && site !== null ? { ...at, site, delta: k.delta, pos: keyPos(at) } : null; });
    if (keys.includes(null)) return false;
    fs.keys = keys; fs.skipped = new Set(was.skipped); fs.extras = was.extras; fs.i = Math.min(was.i, total);
    for (let n = 1; n <= was.extras; n++) fs.list.push(extra(n));
    return true;
  }

  async function keyLoop() {
    const total = fs.list.length - fs.extras;
    fs.picking = true;
    const has = (i) => fs.keys.some((x) => x.index === i);
    // The next key nobody pressed or skipped yet, going round once
    const next = (from) => { for (let n = 0; n < total; n++) { const i = (from + n) % total; if (!has(i) && !fs.skipped.has(i)) return i; } return total; };
    const addExtra = ({ site, delta }) => {
      const n = ++fs.extras, k = { label: `Extra ${n}`, code: 0, fn: 1, x: n - 1, w: 1, y: Math.max(...fs.list.slice(0, total).map((x) => x.y)) + 1, index: total + n };
      fs.list.push(k); fs.keys.push({ ...k, site, delta, pos: keyPos(k) });
    };
    // Take one extra key out; those after it move up
    const dropExtra = (index) => {
      const rest = fs.keys.filter((x) => x.index >= total && x.index !== index);
      fs.keys = fs.keys.filter((x) => x.index < total); fs.list.length = total; fs.extras = 0;
      rest.forEach(addExtra);
    };
    // (the slow hint: a key that isn't there, or that doesn't answer)
    const HINT = "Nothing yet. Press it all the way down. If your keyboard doesn't have this key, or it doesn't answer, press Skip this key.";
    for (;;) {
      if (fs.i >= total) {
        $("fask").innerHTML = `All keys done. Press any key the picture did not have (it is added at the bottom; a knob is no key), or press <b>Finish and save</b>. Was one wrong? Click it on the picture.`;
        $("ffinish").classList.remove("hidden");
      } else {
        const k = fs.list[fs.i];
        $("fask").innerHTML = `Press <b>${esc(say(k))}</b>${k.where ? ` (${esc(k.where)})` : ""} all the way down, then let go.`;
        if (fs.keys.length >= 1) $("ffinish").classList.remove("hidden");
      }
      if (fs.i >= total && document.activeElement === $("fskip")) $("ffinish").focus();
      $("fskip").disabled = fs.i >= total; $("ffinish").classList.toggle("primary", fs.i >= total);
      $("fback").textContent = fs.i >= total && fs.extras ? "Take the last extra key out" : "Back one key";
      $("fbar").style.width = Math.round((fs.keys.filter((k) => k.index < total).length + fs.skipped.size) / total * 100) + "%";
      drawPic();
      keep();
      fs.abort = new AbortController();
      fs.skip = fs.back = fs.finish = fs.stop = false; fs.to = null;
      const slow = fs.i < total && setTimeout(() => { if ($("fnote")) $("fnote").textContent = HINT; }, SLOW_MS);
      let got = null;
      try { got = await fs.finder.waitForKey({ signal: fs.abort.signal }); } catch (e) {
        if (!(e instanceof FinderError) || e.message !== "stopped") throw e;
      } finally { clearTimeout(slow); }
      if (fs.stop) throw new FinderError("stopped");
      if (fs.finish) return finish();
      if (fs.back || fs.to !== null) {
        $("fnote").textContent = "";
        if (fs.to !== null && fs.to < total) fs.i = fs.to;
        else if (fs.to !== null) { dropExtra(fs.list[fs.to].index); continue; }
        else if (fs.back && fs.i >= total && fs.extras) dropExtra(total + fs.extras);
        else if (fs.back && fs.i > 0) fs.i--;
        fs.skipped.delete(fs.i);
        continue;
      }
      if (fs.skip) {
        if (fs.i < total) { $("fnote").textContent = `${say(fs.list[fs.i])}: skipped.`; fs.keys = fs.keys.filter((x) => x.index !== fs.i); fs.skipped.add(fs.i); fs.i = next(fs.i + 1); }
        continue;
      }
      if (!got) continue;
      // Two places at once: two keys, or one that is read in two places (then it does it again)
      const pair = got.two === undefined ? "" : [got.site, got.two].sort((a, b) => a - b).join();
      if (pair && !fs.echo && pair !== fs.pair) {
        fs.pair = pair;
        $("fnote").textContent = `Two keys went down at once. ${fs.i < total ? `Press only ${sayWhere(fs.list[fs.i])}.` : "Press one at a time."}`;
        continue;
      }
      if (pair) fs.echo = true;
      fs.pair = "";
      const limit = fs.info?.keyLimit || 999;
      let taken = fs.keys.find((x) => x.site === got.site);
      // An extra key that turns out to be the one asked for (skipped before): it is that one now
      if (taken?.index >= total && fs.i < total) { dropExtra(taken.index); taken = null; }
      if (fs.keys.length >= limit && !taken && !has(fs.i)) {
        $("fnote").textContent = `This Soul firmware holds ${limit} keys and all ${limit} are found. Press Finish and save; a key past ${limit} would do nothing.`;
        $("ffinish").classList.remove("hidden");
        continue;
      }
      if (taken && taken.index !== fs.i) {
        $("fnote").textContent = `That was ${sayWhere(taken)} again (already found). ${fs.i < total ? `Press ${sayWhere(fs.list[fs.i])}.` : ""} Was ${say(taken)} wrong? Click it on the picture to ${taken.index < total ? "do it again" : "take it out"}.`;
        continue;
      }
      if (fs.i < total) {
        const k = fs.list[fs.i];
        fs.keys = fs.keys.filter((x) => x.index !== fs.i);
        fs.keys.push({ ...k, site: got.site, delta: got.delta, pos: keyPos(k) });
        const place = fs.finder.wire ? `${got.site}` : `${siteStep(got.site)}.${siteAddr(got.site)}.${siteInput(got.site)}`;
        $("fnote").textContent = `${say(k)}: found (place ${place}).`;
        fs.i = next(fs.i + 1);
      } else {
        addExtra(got);
        $("fnote").textContent = `Extra key ${fs.extras} added. Set what it types under Keys afterwards.`;
      }
    }
  }

  async function finish() {
    if (!fs.keys.length) throw new FinderError("No keys were found.");
    fs.keys.sort((a, b) => a.index - b.index); fs.abort = null;
    ctx.setBusy(true);
    $("fask").textContent = "Checking the fastest safe scan speed and saving.";
    const travel = Math.min(...fs.keys.map((k) => Math.abs(k.delta)));
    const timing = await fs.finder.tuneTiming(fs.keys.map((k) => k.site), travel, fs.keys);
    const block = fs.finder.buildBlock(fs.keys, { name: $("fname").value || "My keyboard", timing });
    await fs.finder.commit(block);
    ctx.onFound?.();
    try { await fs.finder.kb.cmd(1); } catch { /* restarting */ }   // libhmk COMMAND_REBOOT
    $("fask").textContent = "Saved. The keyboard restarts with its keys working.";
    status(`Key finder done: ${fs.keys.length} keys saved on the keyboard. Reconnecting…`, "ok");
    hideFinder();
    const more = ctx.part?.() === "setup";
    if (more) ctx.moving?.(true);
    try {
      await ctx.sleepMs(2000);
      ctx.setBusy(false);   // not before: the restart would connect by itself and skip what is next
      await ctx.connectSoul();
      if (more && ctx.link?.() && lastInfo?.state === 1) await fullSoul();
    } finally { if (more) ctx.moving?.(false); }
  }

  // The keys are found, so the setup file has done its work: the everyday one
  // goes on by itself, in place. The keys work with either.
  async function fullSoul() {
    status("Your keys are set up. Now the full Soul goes on: about 20 seconds, leave the keyboard plugged in.", "ok");
    try { await ctx.swap("everyday", "full"); } catch (e) {
      if (await ctx.soulBack?.()) status(`Your keys are set up and they work, but the full Soul is not on yet. ${e.message} To try again, press Put it on at the top of this page.`, "bad");
      else status(`Your keys are saved on the keyboard, but the full Soul is not on yet, and the keyboard does not type until it is. ${e.message} Leave it plugged in and press the first button on its card on this page. Your keys stay.`, "bad");
    }
  }

  // Soul AT32 card actions (Home page, keyboard connected and set up)
  async function forget(kb) {
    const swap = ctx.part?.() === "everyday";
    if (!confirm(`Forget this keyboard's wiring and set up its keys again?\n\nNo key works until that is done. Your Soul settings are reset.${swap ? `\n\n${SWAP_NOTE}` : ""}`)) return;
    // First, while the keys still work: if that fails, nothing is forgotten
    if (swap) { await ctx.swap("setup", "keys"); kb = ctx.link(); }
    const f = new At32Finder(kb);
    await f.forget();
    await showFinder(f, await f.info());
  }

  // productName: the keyboard's USB product name, which says which chip the
  // Soul build is on (app/soulchip.mjs). Only Soul AT32 waits for the Artery
  // recovery mode; the others get their own instructions instead.
  async function toRecovery(kb, productName) {
    const plan = recoveryPlan(productName);
    if (plan.chip !== "at32") return otherRecovery(kb, plan);
    if (!confirm(plan.confirm)) return;
    recoveryFrom = ctx.keyboard?.() || null;
    setUpdating(null);
    try { await kb.cmd(2); } catch { /* restarting */ }   // libhmk COMMAND_BOOTLOADER
    await ctx.sleepMs(2000);
    render();
  }

  // CH32V / HPM / M480: say what to do; never wait for an Artery device
  async function otherRecovery(kb, plan) {
    if (plan.confirm && !confirm(plan.confirm)) return plan;
    if (plan.sendCommand) {
      recoveryFrom = ctx.keyboard?.() || null;
      try { await kb.cmd(2); } catch { /* restarting */ }   // libhmk COMMAND_BOOTLOADER
    }
    const box = $("at32rec");
    if (box) {
      box.innerHTML = `<div class="dev recovery" id="soulrecovery" data-chip="${plan.chip}"><h4>${esc(plan.name)}: the way back to stock (${esc(plan.chip === "ch32v" ? "WCH CH32V chip" : plan.chip === "hpm" ? "HPMicro chip" : "Nuvoton M480 chip")})</h4>
        <div class="st">${esc(plan.after)}</div>
        <ol>${plan.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>`;
    }
    status(plan.after, "ok");
    return plan;
  }

  //--------------------------------------------------------------------
  // Lights: which pin turns them on, the colour order, the key under each
  //--------------------------------------------------------------------
  // map: the ready map whose light chip this board has (nothing to find then);
  // seen: the owner's answer to whether its lights came on
  let lt = null; // { kb, lights, finder, saInfo, info, blk, wire, used, lines, tries, pin (findPin's answer: probes, sender), run, map, seen }

  function hideLights() { $("lightbox")?.classList.add("hidden"); lt = null; }

  async function prepareLights(kb, finder, saInfo, blk) {
    hideLights();
    if (!saInfo.light) return;
    const lines = [];
    const lights = new At32Lights(kb, { log: (t) => { console.debug("[lights]", t); lines.push(t); } });
    const info = await lights.info();
    if (!info.present || !info.max) return;
    const wire = saInfo.wireScan ? (await readWiring(finder, saInfo)).wire : null;
    const map = readyMapFor(saInfo);
    lt = { kb, lights, finder, saInfo, info, blk, wire, used: wiringPins(blk, wire), lines, tries: [], map: readyLights(map, blk, wire) ? map : null, seen: null };
    showLights();
  }

  const lightsReady = () => !!lt && lightingAvailable(lt.saInfo, lt.info);

  function showLights() {
    const box = $("lightbox");
    if (!box || !lt) return;
    box.classList.remove("hidden");
    if (lt.map) return showChipLights(box);
    const saved = lt.info.saved;
    box.innerHTML = `<h4>Lights</h4>
      <p class="note" style="margin:0" id="lwhat">${saved
        ? `The lights are set up: ${lt.info.count} light${lt.info.count === 1 ? "" : "s"}. Pick a light effect above.`
        : "This keyboard's lights are off: Soul doesn't know how they are wired yet. Finding them takes a few minutes and has three steps:"}</p>
      <ol class="lsteps${saved ? " hidden" : ""}" id="lsteps">
        <li>Soul turns the lights on. You say if you see them.</li>
        <li>You say which colour you see.</li>
        <li>One light comes on at a time. Press the key under it. The keys still type, so keep this window in front.</li>
      </ol>
      <div class="row" style="margin-top:8px">
        <button id="lstart" class="${saved ? "" : "primary"}">${saved ? "Find the lights again" : "Find the lights"}</button>
        ${saved ? `<button id="lforget">Forget the lights</button>` : ""}
      </div>
      <div id="lstage" class="hidden" style="margin-top:10px">
        <div class="bar"><i id="lbar"></i></div>
        <p id="lask" role="status" style="font-size:18px;margin:6px 0"></p>
        <div id="lpic" style="position:relative;margin:8px 0"></div>
        <div class="row hidden" id="lbtns">
          <button id="lnokey">No key under this light</button>
          <button id="lnolight">There's no light on now</button>
          <button id="lback">Back one light</button>
          <button id="lstop">Stop</button>
        </div>
        <p class="note" id="lnote"></p>
      </div>
      <div class="row hidden" id="lrepbox" style="margin-top:8px">
        <button id="lreport" class="ghost">Save a lights report</button>
        <span class="note">A file that says what Soul tried. Drag it into Tell us how it went, so Soul can learn this keyboard's lights.</span><button class="ghost" data-tell>Tell us how it went</button>
      </div>`;
    $("lstart").addEventListener("click", () => findLights().catch(lightsFail));
    $("lforget")?.addEventListener("click", () => forgetLights().catch(lightsFail));
    // (the button lets go of the focus: a Space or Enter pressed for the next
    // light must not press it again)
    const act = (id, what) => $(id).addEventListener("click", () => { $(id).blur(); if (lt?.run) { lt.run.action = what; lt.run.abort?.abort(); } });
    act("lnokey", "none"); act("lnolight", "end"); act("lback", "back"); act("lstop", "stop");
    $("lreport").addEventListener("click", () => saveLightsReport().catch((e) => status(e.message, "bad")));
  }

  // A board whose light chip and light places Soul already knows
  const canChip = () => (lt.saInfo.lightOps || 0) >= LIGHT_OPS.CHIP;

  function showChipLights(box) {
    const saved = lt.info.saved && lt.info.chip, able = canChip();
    const what = !able ? `Soul can light this keyboard, but it needs a newer Soul AT32 on it (${CHIP_VERSION} or later). To put it on: press Update on this page. Its keys stay set up.`
      : !saved ? "This keyboard's lights are off. Soul already knows where they all are, so there is nothing to find."
      : lt.info.state === STATE.UNUSED ? `The lights are saved on the keyboard, but they are not on: ${lightReason(lt.info.reason)}.`
      : `The lights are set up: ${lt.info.count} lights. Pick a light effect above.`;
    box.innerHTML = `<h4>Lights</h4>
      <p class="note" style="margin:0" id="lwhat">${esc(what)}</p>
      ${able ? `<div class="row" style="margin-top:8px">
        <button id="lstart" class="${saved ? "" : "primary"}">${saved ? "Set the lights up again" : "Turn on the lights"}</button>
        ${saved ? `<button id="lforget">Turn the lights off for good</button>` : ""}
      </div>
      <div id="lstage" class="hidden" style="margin-top:10px">
        <p id="lask" role="status" style="font-size:18px;margin:6px 0"></p>
        <p class="note" id="lnote"></p>
      </div>
      <div class="row${saved ? "" : " hidden"}" id="lrepbox" style="margin-top:8px">
        <button id="lreport" class="ghost">Save a lights report</button>
        <span class="note">If the lights don't work: a file that says what the keyboard answered. Drag it into Tell us how it went.</span><button class="ghost" data-tell>Tell us how it went</button>
      </div>` : ""}`;
    $("lstart")?.addEventListener("click", () => turnOnLights().catch(lightsFail));
    $("lforget")?.addEventListener("click", () => forgetLights().catch(lightsFail));
    $("lreport")?.addEventListener("click", () => saveLightsReport().catch((e) => status(e.message, "bad")));
  }

  async function turnOnLights() {
    const { lights } = lt;
    $("lstart").disabled = true;
    $("lforget")?.setAttribute("disabled", "");
    $("lstage").classList.remove("hidden");
    $("lask").textContent = "Turning the lights on.";
    $("lnote").textContent = "";
    lt.seen = null;
    ctx.setBusy(true);
    const { bytes, matched, count } = buildChipLights(lt.map, { blk: lt.blk, wire: lt.wire, max: lights.max });
    await lights.save(bytes);
    const back = await lights.readSaved();
    // The chip is set up a moment after the save; then it has answered or not
    for (let i = 0; i < 10; i++) {
      await ctx.sleepMs(100);
      lt.info = await lights.info();
      if (lt.info.answered !== ANSWERED.UNKNOWN) break;
    }
    ctx.setBusy(false);
    if (!lt.info.saved || !lt.info.chip || !same(back, bytes)) throw new LightError("The keyboard did not keep the lights. Try again.");
    if (lt.info.state === STATE.UNUSED) throw new LightError(`The lights are saved but not on: ${lightReason(lt.info.reason)}.`);
    await ctx.sleepMs(500);
    const seen = lt.seen = !!confirm(Q_LIGHTS);
    showLights();
    await ctx.onLights?.();
    if (seen) {
      status(`The lights are on: ${count} lights, ${matched} keys lit. Pick a light effect above.`, "ok");
      return;
    }
    $("lstage").classList.remove("hidden");
    $("lask").textContent = "The lights are saved, but you don't see them.";
    $("lnote").textContent = `${lt.info.answered === ANSWERED.YES ? "The keyboard's light chip answers Soul, so Soul is talking to it. " : lt.info.answered === ANSWERED.NO ? "The keyboard's light chip did not answer Soul. " : ""}Look at the controls above first: an effect has to be picked and the brightness turned up. Still dark? Press Save a lights report and send it in.`;
    status("The lights are saved but did not come on. Save a lights report, then drag it into Tell us how it went.", "bad");
  }

  function lightsFail(e) {
    ctx.setBusy(false);
    if (lt) lt.run = null;
    lt?.lights.off().catch(() => {});
    if ($("lstart")) $("lstart").disabled = false;
    $("lforget")?.removeAttribute("disabled");
    $("lbtns")?.classList.add("hidden");
    if (e instanceof LightError && e.message === "stopped") { status("Stopped. Nothing was saved.", ""); $("lstage")?.classList.add("hidden"); return; }
    status(e.message, "bad");
    if ($("lask")) $("lask").textContent = "Something went wrong: " + e.message;
    $("lrepbox")?.classList.remove("hidden");
  }

  // A key's name from what it types: the key finder's own labels first
  const kcName = new Map();
  for (const id of SHAPE_IDS) for (const k of shapeKeys(id)) if (!kcName.has(k.code)) kcName.set(k.code, k.label);
  for (const [n, v] of BOARD.keycodes || []) if (!kcName.has(v) && /^(KC|SP)_/.test(n)) kcName.set(v, n.replace(/^(KC|SP)_/, "").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()));
  const keyLabel = (k) => { const c = lt?.blk.keymap[0][k]; return c >= 192 && c < 208 ? "Fn" : pcKeys.get(c) || kcName.get(c) || `key ${k + 1}`; };

  function drawLightPic(ledKey = [], now = -1) {
    const el = $("lpic"), U = 34;
    if (!el || !lt) return;
    const ledOf = new Map();
    ledKey.forEach((k, i) => { if (k >= 0) ledOf.set(k, i); });
    let maxX = 0, maxY = 0;
    el.innerHTML = lt.blk.keyPos.map((p, k) => {
      const [x, w, y] = [p[0] / 4, p[1] / 4, p[2]];
      maxX = Math.max(maxX, (x + w) * U); maxY = Math.max(maxY, (y + 1) * U);
      const led = ledOf.get(k), bg = led === undefined ? "#171a21" : led === now - 1 ? "var(--accent)" : "#2f5a41";
      return `<div title="${esc(keyLabel(k))}" style="position:absolute;left:${x * U}px;top:${y * U}px;width:${w * U - 3}px;height:${U - 3}px;border:1px solid var(--line);border-radius:5px;background:${bg};font-size:10px;display:flex;align-items:center;justify-content:center;color:var(--text)">${esc(keyLabel(k))}</div>`;
    }).join("");
    el.style.height = maxY + "px"; el.style.width = maxX + "px";
  }

  // Which of the three steps the search is at (3: past the last one)
  const lightStep = (n) => {
    $("lsteps")?.classList.remove("hidden");
    $("lsteps")?.querySelectorAll("li").forEach((li, i) => {
      li.classList.toggle("now", i === n); li.classList.toggle("done", i < n);
      if (i === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
  };

  async function findLights() {
    if (!lt) return;
    lightStep(0);
    const { lights } = lt;
    $("lstart").disabled = true;
    $("lforget")?.setAttribute("disabled", "");
    $("lstage").classList.remove("hidden");
    $("lrepbox").classList.add("hidden");
    $("lbtns").classList.add("hidden");
    $("lpic").innerHTML = ""; $("lpic").style.height = "0";
    $("lnote").textContent = "";
    $("lbar").style.width = "0";
    const probing = (lt.saInfo.lightOps || 0) >= LIGHT_OPS.PROBE;
    $("lask").textContent = probing ? "Soul is looking for what switches the lights on. Nothing to do yet: this takes a few seconds."
      : "Turning the lights on. Look at the keyboard and answer what you see.";
    lt.tries = []; lt.pin = null;
    const ask = (t) => confirm(t);
    const firm = (phase) => (/firm/.test(phase) ? " (power switched on firmly)" : "");
    const pin = await lights.findPin({
      ask, askPushPull: ask, used: lt.used, usable: lt.saInfo.usable, lightOps: lt.saInfo.lightOps || LIGHT_OPS.FIRST,
      progress: (phase, i, of) => {
        if (phase.startsWith("check")) {
          // the probe: no questions, just the count
          $("lask").textContent = "Soul is looking for what switches the lights on. Nothing to do yet: this takes a few seconds.";
          $("lnote").textContent = `Checking pin ${i + 1} of ${of}${firm(phase)}.`;
          $("lbar").style.width = Math.round((phase === "check" ? 0 : 10) + ((i + 1) / of) * 10) + "%";
          return;
        }
        $("lask").textContent = "Turning the lights on. Look at the keyboard and answer what you see.";
        if (phase === "look") { $("lnote").textContent = ""; $("lbar").style.width = "22%"; return; }
        $("lbar").style.width = Math.round(22 + ((i + 1) / of) * 10) + "%";
        $("lnote").textContent = `Try ${i + 1} of ${of}${firm(phase)}.`;
      },
    });
    lt.tries = pin.tries; lt.pin = pin;
    if (pin.failed) {
      $("lask").textContent = "Soul couldn't find the lights on this keyboard.";
      $("lnote").textContent = pin.failed === "held" ? "Another chip on the keyboard holds the lights' wire, so Soul left it alone." : "The lights did not come on in any of the ways Soul tried.";
      $("lrepbox").classList.remove("hidden");
      $("lstart").disabled = false;
      $("lforget")?.removeAttribute("disabled");
      status("Soul couldn't find the lights on this keyboard. Save a lights report, then drag it into Tell us how it went.", "bad");
      return;
    }
    $("lbar").style.width = "35%";
    $("lask").textContent = "Found the lights. Now the colours.";
    lightStep(1);
    const order = await lights.findOrder(pin, ask);
    // One light at a time: press the key under it
    lightStep(2);
    $("lbtns").classList.remove("hidden");
    const numKeys = lt.blk.numKeys;
    const max = lights.max;
    const onStep = (i, ledKey, why = {}) => {
      $("lbar").style.width = Math.round(35 + (Math.min(i, numKeys) / Math.max(1, numKeys)) * 60) + "%";
      $("lask").innerHTML = `Light ${i + 1} is on. Press the key under it, all the way down, then let go.`;
      $("lnote").textContent = why.taken !== undefined ? `${keyLabel(why.taken)} already has a light. Press the key under light ${i + 1}, or press No key under this light.`
        : i > 0 && ledKey[i - 1] !== undefined ? (ledKey[i - 1] >= 0 ? `Light ${i}: under ${keyLabel(ledKey[i - 1])}.` : `Light ${i}: no key.`) : "";
      const left = numKeys - new Set(ledKey.slice(0, i).filter((k) => k >= 0)).size;
      if (why.taken === undefined) $("lnote").textContent += `${i > 0 ? " " : ""}${left > 0 ? `${left} key${left === 1 ? "" : "s"} without a light yet.` : "Every key has a light. If no light is on now, press There's no light on now."}`;
      drawLightPic(ledKey, i);
      $("lback").disabled = i === 0;
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    };
    const next = async () => {
      const run = lt.run = { action: null, abort: new AbortController() };
      try {
        const key = await lights.waitKey({ signal: run.abort.signal, numKeys });
        return { key };
      } catch (e) {
        if (!(e instanceof LightError) || e.message !== "stopped") throw e;
        return { [run.action || "stop"]: true };
      } finally { if (lt) lt.run = null; }
    };
    const mapped = await mapLights(lights, pin, order, { next, numKeys, onStep });
    $("lbtns").classList.add("hidden");
    if (!mapped) throw new LightError("stopped");
    if (!mapped.count) {
      $("lask").textContent = "No lights were counted, so nothing was saved.";
      $("lstart").disabled = false;
      return;
    }
    ctx.setBusy(true);
    $("lask").textContent = "Saving the lights on the keyboard.";
    const block = buildLights(lights, { pin, order, mapped, blk: lt.blk });
    await lights.save(block);
    lt.info = await lights.info();
    const back = decodeLight(await lights.readSaved(), lights.max);
    ctx.setBusy(false);
    if (!lt.info.saved || !back?.checkOk) throw new LightError("The keyboard did not keep the lights. Try again.");
    const under = mapped.ledKey.filter((k) => k >= 0).length;
    $("lbar").style.width = "100%";
    status(`Lights saved: ${mapped.count} light${mapped.count === 1 ? "" : "s"}, ${under} under keys. Pick a light effect above.`, "ok");
    showLights();
    await ctx.onLights?.();
  }

  async function forgetLights() {
    if (!lt) return;
    const ready = !!lt.map;
    if (!confirm(ready ? "Turn the lights off for good?\n\nThey stay off until you press Turn on the lights." : "Forget the lights?\n\nThe lights go off until you find them again.")) return;
    await lt.lights.forget();
    lt.info = await lt.lights.info();
    lt.seen = null;
    status(ready ? "The lights are off. Press Turn on the lights to have them back." : "The lights are forgotten. They stay off until you find them again.", "ok");
    showLights();
    await ctx.onLights?.();
  }

  async function saveLightsReport() {
    if (!lt) return;
    if (lt.map) lt.info = await lt.lights.info();
    // (a search that stopped half way: what it did so far)
    const done = lt.pin || lt.lights.search || null;
    const text = lightsReport({ saInfo: lt.saInfo, light: lt.info, chip: lt.map?.lights.chip, seen: lt.seen, pin: lt.pin, tries: done?.tries || [], probes: done?.probes || [], used: lt.used, lines: lt.lines });
    const name = `soul-at32-lights-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    if (desktop?.saveInfo) {
      const file = await desktop.saveInfo(name, text);
      status(`Saved the lights report in ${file} and opened it. To send it, press Tell us how it went and drag the file in.`, "ok");
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click();
      status(`Saved the lights report as ${name}. To send it, press Tell us how it went and drag the file in.`, "ok");
    }
    return text;
  }

  if ("usb" in navigator) {
    navigator.usb.addEventListener("connect", () => setTimeout(render, 300));
    navigator.usb.addEventListener("disconnect", () => setTimeout(render, 300));
  }

  return {
    render, onSoul, forget, toRecovery, update, boardFromAt32, claimCopy, savedCopy: () => session || savedCopy(), get session() { return session; }, get info() { return lastInfo; },
    get lightsReady() { return lightsReady(); }, get lightsShown() { return !!lt; }, get lightsKnown() { return !!lt?.map; },
  };
}
