// Witmod W669 boards (AULA WIN 60 / 68 HE standard, KP-TE153, Redragon K673 /
// K686 / K552-M): Soul AT32 with no case opening (beta), in its own box
// (<div id="w669box"> on the home page). Protocol and rules: app/w669.mjs.
//
// Order, always:
//  1. The way back is explained first, and nothing installs until the owner
//     ticks that they know it.
//  2. Stock file first: the owner picks the maker's updater (.exe) for this
//     keyboard; the stock program is taken out of it as data (the updater is
//     never run), checked, and kept (this program + the Documents folder in
//     the Windows program). Witmod's update mode can't read a keyboard back.
//  3. Install the Soul build (firmware/soul-at32/...-W669-...), only if it is
//     bundled, through Witmod's update mode (2E3C:2F00: unplug, hold the boot
//     keys, plug in), with the stock file's info block so the boot keys stay
//     the keyboard's own. Then the key finder (the Soul AT32 card) learns
//     the wiring.
//  4. Back to stock: Soul's LEAVE (its pages wiped) or the boot keys, then
//     the kept stock program through the same update mode.
//  5. Another Soul on a keyboard that runs one (update): Witmod's update mode
//     erases Soul's own pages too, so the keys and settings are read from the
//     keyboard first, kept in this program, and written back with the new Soul.
//
// Self-contained: it watches WebHID itself and draws only inside #w669box.
// (update is called by the page, which lends it its own progress bar.)
import {
  W669_VID, PID_APP, PID_UPDATE, FIRMWARE_W669, W669_MODELS,
  w669Kind, stockFromFile, planInstall, flashW669, hidIo, stockRecord, checkApp, infoOf, APP_BASE, FLASH_END, SOUL_INFO, SOUL_VENDOR_W669,
} from "./w669.mjs";
import { newcomer, oneKeyboard, onlyOne } from "./safewrite.mjs";
import { Keyboard, webHidTransport } from "./protocol.mjs";
import { SOUL_USB } from "./devices.mjs";
import { partFor, partTitle, readPart } from "./soulparts.mjs";
import { readFlash } from "./at32version.mjs";

const KEY = { ack: "soulhe-w669-wayback", stock: "soulhe-w669-stock", inst: "soulhe-w669-installed", doing: "soulhe-w669-doing" };
// Soul's own pages on these boards, up to the end of the chip (fw/linker/
// at32f405-soul-w669.ld): the key setup, the finder's wiring, settings, lights
const OWN_PAGES = 0x08036000, PAGE = 2048;
const box = document.getElementById("w669box");
const desktop = () => window.soulDesktop || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

let busy = false, note = { text: "", kind: "" }, bar = null;   // bar(frac, text): the page's progress bar, while update() runs
const soulFiles = {};   // part -> soulparts.mjs readPart's answer

async function hidDevices() {
  if (!("hid" in navigator)) return [];
  try { return await navigator.hid.getDevices(); } catch { return []; }
}
const isSoul = (d) => d.vendorId === SOUL_USB.vendorId && d.productId === SOUL_USB.productId;
const soulPage = (d) => isSoul(d) && (d.collections || []).some((c) => c.usagePage === SOUL_USB.usagePage);
async function waitFor(match, ms) {
  for (let t = 0; t <= ms; t += 250) {
    const d = (await hidDevices()).find(match);
    if (d) return d;
    await sleep(250);
  }
  return null;
}

// A keyboard that does not know its keys yet gets the setup file. null: not built
async function soulFile(part = "setup") {
  try { return soulFiles[part] ??= await readPart(FIRMWARE_W669, part, { desktop: desktop() }); } catch { return null; }
}
// { id, name, part, why, setUp, pages: [{ addr, b64 }] }: a Soul on its way to
// this keyboard, with what it had in its own pages. Kept until Soul runs again
const doing = () => { const v = get(KEY.doing); return v?.pages && v.part ? v : null; };
const doneWith = () => { try { localStorage.removeItem(KEY.doing); } catch { /* fine */ } };
// The kept stock record, with its bytes (checked again on every read)
function savedStock() {
  const v = get(KEY.stock);
  if (!v) return null;
  const bytes = unb64(v.b64);
  if (checkApp(bytes).length) return null;
  return { ok: true, ...v, bytes, ...infoOf(bytes) };
}
const bootKeysText = (s) => s?.bootKeys || "the keys the maker's manual gives for update mode";

function say(text, kind = "") {
  note = { text, kind };
  const m = box?.querySelector("#w669msg");
  if (m) { m.textContent = text; m.className = "note w669msg " + kind; }
}
function progress(on, frac = 0, text = "") {
  if (bar) return on ? bar(frac, text) : undefined;
  const p = box?.querySelector("#w669prog");
  if (!p) return;
  p.classList.toggle("hidden", !on);
  p.querySelector("i").style.width = Math.round(frac * 100) + "%";
  p.querySelector("span").textContent = text;
  box.querySelectorAll("#w669card button, #w669card input").forEach((b) => { if (!b.closest("#w669allow")) b.disabled = on || b.dataset.off === "1"; });
}
const run = (fn) => async () => {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { say(e.message, "bad"); } finally { busy = false; progress(false); render(); }
};

// Wait for Witmod's update mode; in a browser tab the new device needs a click
async function updateDevice(ms, text, sent = null) {
  const match = (d) => w669Kind(d) === "update";
  progress(true, 0, text);
  let up = await waitFor((d, i, all) => match(d) && !all.includes(sent), ms);   // sent: the keyboard that was asked to switch, it goes away first
  const slot = box?.querySelector("#w669allow");
  if (!up && !desktop() && slot && navigator.hid?.requestDevice) {
    up = await new Promise((resolve) => {
      slot.innerHTML = `<p class="note">When the keyboard is in update mode (2E3C:2F00), this browser needs your OK to reach it: press the button and pick it.</p><button class="primary">Allow the keyboard in update mode</button> <button class="ghost">Cancel</button>`;
      const [ok, no] = slot.querySelectorAll("button");
      ok.onclick = async () => { let d = null; try { [d] = await navigator.hid.requestDevice({ filters: [{ vendorId: W669_VID, productId: PID_UPDATE }] }); } catch { d = null; } resolve(d && match(d) ? d : null); };
      no.onclick = () => resolve(null);
    });
    slot.innerHTML = "";
  }
  oneKeyboard((await hidDevices()).filter(match), "in update mode");
  if (!up) throw new Error("The keyboard did not show up in Witmod's update mode (2E3C:2F00). Nothing was written.");
  if (!up.opened) await up.open();
  return up;
}

function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".exe,.bin,application/octet-stream";
    input.onchange = async () => resolve(input.files[0] ? { name: input.files[0].name, bytes: new Uint8Array(await input.files[0].arrayBuffer()) } : null);
    input.click();
  });
}

//--------------------------------------------------------------------+
// Steps
//--------------------------------------------------------------------+

async function keepStock() {
  const f = await pickFile();
  if (!f) return;
  progress(true, 0.2, "Reading the updater (as data: it is not run)");
  const s = await stockFromFile(f.bytes);
  if (!s.ok) throw new Error(`No stock firmware for this keyboard in ${f.name}: ${s.errors.join(" ")}`);
  const name = `W669-${s.model || "board"}-${(s.version || "stock").replace(/[^\w.]/g, "")}-stock.bin`;
  const dk = desktop();
  const rec = stockRecord(s);
  const where = dk?.saveFirmware ? await dk.saveFirmware("stock", name, s.bytes).catch(() => "") : "";
  if (dk?.saveSettings) await dk.saveSettings(name.replace(/\.bin$/, ".json"), JSON.stringify(rec, null, 2)).catch(() => "");
  if (!set(KEY.stock, { name, from: f.name, length: s.length, sha256: s.sha256, known: s.known, modelName: s.modelName, install: s.install, when: rec.when, b64: b64(s.bytes) }))   // only this one is read later
    throw new Error("There was no room to keep the stock file in this program, so nothing else will be written.");
  say(`Kept: ${s.modelName}, stock firmware ${s.version || ""} (${s.length} bytes, sha256 ${s.sha256.slice(0, 12)}…${s.known ? ", the same file a public project put back on a real keyboard" : ", a file no public project has checked yet"})${where ? ` in ${where}` : ""}. Update-mode keys: ${bootKeysText(s)}.`, "ok");
}

async function install(fromUpdate, updates) {
  const stock = savedStock();
  const soul = await soulFile();
  if (!soul) throw new Error(`${FIRMWARE_W669.name} ${FIRMWARE_W669.version} is not built yet, so there is nothing to install. Nothing was sent.`);
  const p = planInstall({ kind: "soul", soul: soul.bytes, stock }), left = doing();
  if (!p.ok) throw new Error(p.errors.join(" "));
  if (!confirm(`Install ${FIRMWARE_W669.name} ${FIRMWARE_W669.version} (beta) on the ${stock.modelName}, without opening the case?\n\n` +
    "It goes on through Witmod's own update mode, which stays on the keyboard and is never written. The way back is the stock file you kept, through the same update mode (this box).\n\n" +
    "Not yet run on a real keyboard. The stock settings and lighting are replaced; the key finder learns the wiring next. Don't unplug the keyboard until it says it is done." + givesUp(left))) return;
  const up = fromUpdate ? oneKeyboard(updates, "in update mode") : await updateDevice(60000, `Unplug the keyboard, hold ${bootKeysText(stock)}, plug it back in, then let go`);
  if (!up.opened) await up.open();
  const fresh = newcomer(await hidDevices());   // what is plugged in now is not the keyboard coming back
  await flashW669(hidIo(up), p, { progress: (f, t) => progress(true, f, `Installing Soul: ${t}`) });
  try { await up.close(); } catch { /* it restarts */ }
  doneWith();
  set(KEY.inst, { version: FIRMWARE_W669.version, model: stock.model, when: new Date().toISOString() });
  progress(true, 1, "Waiting for Soul to start");
  const back = await waitFor((d, i, all) => fresh(d, i, all) && (isSoul(d) || w669Kind(d) === "update"), 20000);
  if (back && isSoul(back)) say(`${FIRMWARE_W669.name} is on, with no case opening. Press Connect the keyboard at the top: the Soul AT32 card's key finder learns the wiring next.`, "ok");
  else if (back) say("Written, but the keyboard stayed in Witmod's update mode, so Soul did not start. It is safe there: put the stock firmware back (below).", "bad");
  else say("Written. If Soul does not show up, unplug the keyboard and plug it back in. If it comes back in update mode, put the stock firmware back from there.", "bad");
}

const givesUp = (left) => (left ? `\n\nThe unfinished update of ${left.name || "a keyboard"} is given up with this, and the keys and settings kept from it.` : "");

//--------------------------------------------------------------------+
// Another Soul on a keyboard that already runs one
//--------------------------------------------------------------------+

// The keyboard's own pages, read until two reads match (it may be saving a
// setting while it is read). Empty ones are left out
async function readPages(kb) {
  const size = FLASH_END - OWN_PAGES;
  const read = async (pass) => {
    const all = new Uint8Array(size);
    for (let o = 0; o < size; o += PAGE) {
      all.set(await readFlash(kb, OWN_PAGES + o, PAGE), o);
      progress(true, (pass + o / size) / 2, "Reading your keys and settings from the keyboard");
    }
    return all;
  };
  let a = await read(0);
  for (let i = 0; ; i++) {
    const b = await read(1);
    if (a.every((x, k) => x === b[k])) break;
    if (i === 2) throw new Error("The keys and settings could not be read the same way twice, so nothing was changed. Let go of all keys and try again.");
    a = b;
  }
  const pages = [];
  for (let o = 0; o < size; o += PAGE) if (a.subarray(o, o + PAGE).some((x) => x !== 0xff)) pages.push({ addr: OWN_PAGES + o, bytes: a.slice(o, o + PAGE) });
  return pages;
}
// The packets for this keyboard: Soul, its stock info block, its own pages
function planWith(soul, stock, pages) {
  if (APP_BASE + soul.bytes.length > OWN_PAGES) throw new Error("This Soul file is too big to leave room for your keys. Nothing was changed.");
  const p = planInstall({ kind: "soul", soul: soul.bytes, stock, pages });
  if (!p.ok) throw new Error(p.errors.join(" "));
  return p;
}
// Writes them to the keyboard in update mode. -> Soul's device, or null when it did not show up
async function writeSoul(up, soul, p) {
  if (!up.opened) await up.open();
  const fresh = newcomer(await hidDevices());   // what is plugged in now is not the keyboard coming back
  await flashW669(hidIo(up), p, { progress: (f, t) => progress(true, f, t) });
  try { await up.close(); } catch { /* it restarts */ }
  progress(true, 1, "Starting Soul");
  const back = await waitFor((d, i, all) => fresh(d, i, all) && (soulPage(d) || w669Kind(d) === "update"), 20000);
  if (!back || !isSoul(back)) return null;
  doneWith();
  set(KEY.inst, { version: soul.version, model: savedStock()?.model, when: new Date().toISOString() });
  return back;
}
const FINISH = `Finish the update to ${FIRMWARE_W669.name} ${FIRMWARE_W669.version}`;

// The page's Update button, and the change between the two Soul files
// (soulparts.mjs). Everything is checked, read and kept before the keyboard
// is asked to leave Soul. page: { flashShow, dropKeyboard, connectSoul(dev),
// keyboard(), link(), status }
export async function update(kb, { part, why = "", page }) {
  if (busy) throw new Error("The Witmod box on this page is still busy. Try again when it is done.");
  busy = true;
  const title = partTitle(why, FIRMWARE_W669.name, FIRMWARE_W669.version);
  bar = (f, t) => page.flashShow(true, title, f, t);
  try {
    const state = await kb.cmd(0xd8), setUp = state[2] === 1;
    if (state[21] !== SOUL_VENDOR_W669) throw new Error("This is not a Witmod keyboard. Nothing was changed.");
    const soul = await readPart(FIRMWARE_W669, part || partFor(setUp), { desktop: desktop(), must: why === "keys" });
    const stock = savedStock();
    if (!stock) throw new Error("The stock firmware file of this keyboard is not kept in this program. Its update mode needs it, and it is your way back. Press Keep the stock file in the Witmod box on this page, then try again. Nothing was changed.");
    const all = await hidDevices();
    onlyOne(all.filter(soulPage), "running Soul", "Nothing was changed.");
    if (all.some((d) => w669Kind(d) === "update")) throw new Error("Another keyboard is plugged in and in update mode. Unplug it first, so the right one gets the update. Nothing was changed.");
    // The stock file is this keyboard's: Soul carries its info block
    const mine = await readFlash(kb, SOUL_INFO, 0x80), at = SOUL_INFO - APP_BASE, planned = planWith(soul, stock, []).image.subarray(at, at + 0x80);
    if (mine.some((x, i) => x !== planned[i])) throw new Error(`The stock file kept in this program is for another keyboard (${stock.modelName}). Keep this keyboard's own stock file in the Witmod box on this page, then try again. Nothing was changed.`);
    const pages = await readPages(kb);
    if (setUp && !(pages[0]?.addr === OWN_PAGES && new TextDecoder().decode(pages[0].bytes.subarray(0, 8)) === "SOULAT32")) throw new Error("Your keys are not where this program looks for them on the keyboard, so they could get lost. Nothing was changed.");
    const p = planWith(soul, stock, pages);
    const left = doing();
    if (left?.id && left.id !== page.keyboard?.()?.id && !confirm(`The update of ${left.name || "another keyboard"} is not finished, and its keys and settings are kept in this program until it is.\n\nGo on with this keyboard and forget them?`)) return;
    const rec = { ...(page.keyboard?.() || {}), part: soul.part, why, setUp, when: new Date().toISOString(), pages: pages.map((x) => ({ addr: x.addr, b64: b64(x.bytes) })) };
    if (!set(KEY.doing, rec) || localStorage.getItem(KEY.doing) !== JSON.stringify(rec)) { doneWith(); throw new Error("There is no room on this PC to keep your keys and settings while the keyboard restarts, so nothing was changed."); }
    const sent = all.find(soulPage);
    progress(true, 0, "Restarting the keyboard in Witmod's update mode");
    try { await kb.cmd(0xd7, 0); } catch { /* restarting */ }
    page.dropKeyboard();
    let up;
    try { up = await updateDevice(20000, "Waiting for Witmod's update mode", sent); } catch (e) {
      if ((await hidDevices()).some(soulPage)) { doneWith(); throw new Error("The keyboard did not go to its update mode. Nothing was written, and Soul is still on it. Unplug it, plug it back in and try again."); }
      throw new Error(`${e.message} Unplug it, plug it back in, then press ${FINISH} in the Witmod box on this page.`);
    }
    let back;
    try { back = await writeSoul(up, soul, p); } catch (e) { throw new Error(`${e.message} Your keys and settings are kept in this program: press ${FINISH} in the Witmod box on this page.`); }
    if (!back) throw new Error(`Soul was written, but it has not started yet. Unplug the keyboard and plug it back in. If it does not type then, press ${FINISH} in the Witmod box on this page.`);
    page.flashShow(false);   // before it connects: that sets which buttons work
    await page.connectSoul(back);
    const now = page.link?.(), kept = setUp && now && (await now.cmd(0xd8).catch(() => null))?.[2] === 1;
    if (setUp && now && !kept) page.status(`${FIRMWARE_W669.name} ${FIRMWARE_W669.version} is on, but it could not use the old key setup: set the keys up again below.`, "bad");
    else if (why === "keys") page.status("Soul is ready to find your keys.", "ok");
    else page.status(`Done: ${why === "full" ? "the full " : ""}${FIRMWARE_W669.name} ${FIRMWARE_W669.version} is on the keyboard.${kept ? " Your keys and settings stayed on it." : ""}`, "ok");
  } finally { bar = null; busy = false; render(); }
}

// An update that stopped half way: the same Soul file, with the keys and
// settings kept from that keyboard
async function finishUpdate(updates) {
  const rec = doing(), stock = savedStock();
  if (!rec) throw new Error("There is no unfinished update any more.");
  if (!stock) throw new Error("Keep the stock file of this keyboard first (pick the maker's updater).");
  const soul = await readPart(FIRMWARE_W669, rec.part, { desktop: desktop(), must: rec.why === "keys" });
  const p = planWith(soul, stock, rec.pages.map((x) => ({ addr: x.addr, bytes: unb64(x.b64) })));
  const up = oneKeyboard(updates, "in update mode");
  if (!confirm(`Is this ${rec.name || "the keyboard Soul was being updated on"}?\n\nIn update mode a keyboard can't say which one it is. Press OK only if you are sure: Soul goes on with the keys and settings kept from that keyboard.`)) return;
  if (await writeSoul(up, soul, p)) say(`Done: ${FIRMWARE_W669.name} ${FIRMWARE_W669.version} is on the keyboard, with the keys and settings it had.`, "ok");
  else say("Written, but Soul has not started yet. Unplug the keyboard and plug it back in.", "bad");
}

// A Soul keyboard of this kind connected (the page calls it): the box knows
// it from now on, and nothing is half done on it
export function soulHere({ id = "", version = "" } = {}) {
  const rec = doing();
  if (rec && !busy && (!rec.id || rec.id === id)) doneWith();
  if (!get(KEY.inst)) set(KEY.inst, { version: version || FIRMWARE_W669.version, when: new Date().toISOString() });
  return render();
}

async function soulLeave(mode) {
  const all = await hidDevices(), d = onlyOne(all.filter(soulPage), "running Soul", "Nothing was sent.");
  if (all.some((x) => w669Kind(x) === "update")) throw new Error("Another keyboard is plugged in and in update mode. Unplug it first, so the right one gets the firmware. Nothing was sent.");
  if (!d) throw new Error("This program can't reach the Soul keyboard. Plug it in and try again. Nothing was sent.");
  if (!d.opened) await d.open();
  // Another maker's keyboard with Soul on it: its setup is not wiped from here
  const r = await webHidTransport(d).then((t) => new Keyboard(t).cmd(0xd8)).catch(() => null);
  if (r && r[0] === 0xd8 && r[21] && r[21] !== 0x69) throw new Error("The Soul keyboard that is plugged in is not the W669 one. Nothing was sent.");
  const out = new Uint8Array(64); out[0] = 0xd7; out[1] = mode;
  try { await d.sendReport(0, out); } catch { /* it restarts */ }
  return d;
}

async function putStock(fromUpdate, updates) {
  const stock = savedStock();
  const p = planInstall({ kind: "stock", stock });
  if (!p.ok) throw new Error(p.errors.join(" ") + " Keep the stock file first (pick the maker's updater).");
  if (!confirm(`Put the stock firmware back on the ${stock.modelName} (${stock.name})?\n\nIt goes on through Witmod's own update mode, as the maker's updater does.${givesUp(doing())}`)) return;
  let up = fromUpdate ? oneKeyboard(updates, "in update mode") : null;
  if (!up) {
    progress(true, 0, "Restarting Soul in Witmod's update mode (Soul's own pages wiped)");
    const sent = await soulLeave(1);
    up = await updateDevice(20000, "Waiting for Witmod's update mode", sent);
  }
  if (!up.opened) await up.open();
  const fresh = newcomer(await hidDevices());   // what is plugged in now is not the keyboard coming back
  await flashW669(hidIo(up), p, { progress: (f, t) => progress(true, f, `Putting the stock firmware back: ${t}`) });
  try { await up.close(); } catch { /* it restarts */ }
  progress(true, 1, "Waiting for the stock firmware to start");
  const back = await waitFor((d, i, all) => fresh(d, i, all) && d.vendorId === W669_VID && d.productId === PID_APP, 20000);
  if (back) { localStorage.removeItem(KEY.inst); doneWith(); say("The stock firmware is back on the keyboard.", "ok"); }
  else say("Written. If the keyboard does not start by itself, unplug it and plug it back in.", "bad");
}

//--------------------------------------------------------------------+
// The box
//--------------------------------------------------------------------+

const STYLE = `
#w669box:not(:empty) { display:grid; gap:12px; margin-bottom:12px; }
#w669box .w669way { background:var(--s3, #1f2430); border-radius:8px; padding:10px 14px; margin:10px 0 6px; font-size:13px; }
#w669box .w669way p { margin:4px 0; }
#w669box .w669msg { margin:10px 0 0; }
#w669box .w669msg.ok { color:var(--ok, #5fd08a); } #w669box .w669msg.bad { color:var(--bad, #ff7b7b); }
#w669box .hidden { display:none; }
#w669box label.ack { display:flex; gap:8px; align-items:center; font-size:13px; margin:8px 0 0; }
`;

const wayBack = (stock) => `<div class="w669way">
  <p><b>The way back, first.</b> Witmod's update mode (its bootloader, the first 16 KB of the chip) stays on the keyboard and can't be written, by this program or anyone. It can't read the keyboard back either, so the stock firmware comes from the maker's own updater (.exe): pick it here before anything is written. This program only reads it; it never runs it.</p>
  <p>Update mode: unplug the keyboard, hold ${esc(bootKeysText(stock))}, plug it in, let go. The keyboard reads those keys itself, whatever firmware is on it. From update mode this box puts the kept stock firmware back. If Soul ever fails to start, it sends itself to update mode too.</p>
</div>`;

let drawing = 0;
async function render() {
  if (!box || busy) return;
  const my = ++drawing;   // a newer redraw counts, not this one
  if (!document.getElementById("w669style")) {
    const s = document.createElement("style"); s.id = "w669style"; s.textContent = STYLE; document.head.appendChild(s);
  }
  const all = await hidDevices();
  if (busy || my !== drawing) return;
  const normals = all.filter((d) => w669Kind(d) === "normal");
  const updates = all.filter((d) => w669Kind(d) === "update");
  const inst = get(KEY.inst);
  const soulOn = !!inst && all.some(isSoul);
  if (!normals.length && !updates.length && !soulOn) { box.innerHTML = ""; return; }
  const ack = !!get(KEY.ack), stock = savedStock();
  const file = await soulFile(), left = doing();
  if (busy || my !== drawing) return;
  const fileTxt = `${FIRMWARE_W669.name} ${FIRMWARE_W669.version}`;
  const notBuilt = file ? "" : ": not built yet";
  const A = [];
  let state, usb;
  if (updates.length) {
    usb = "2E3C:2F00";
    state = "It is in Witmod's update mode: a firmware has to be written before it types again. Nothing below 0x08004000 is ever written.";
    if (left) {
      state = `The update of ${left.name || "the keyboard Soul was being updated on"} is not finished. Finish it here: its keys and settings are kept in this program and go back on with it.`;
      A.push([FINISH, stock ? () => finishUpdate(updates) : null, "primary"]);
    }
    A.push([left ? `Install ${fileTxt} and set up the keys again` : `Install ${fileTxt} (beta)${notBuilt}`, file && ack && stock ? () => install(true, updates) : null, left ? "" : "primary"]);
    A.push([stock ? `Put the stock firmware back (${stock.modelName})` : "Put the stock firmware back (keep it first)", stock ? () => putStock(true, updates) : null]);
    A.push([stock ? "Keep a different stock file…" : "1. Keep the stock file: pick the maker's updater…", keepStock, stock ? "ghost" : "primary"]);
  } else if (normals.length) {
    usb = "2E3C:C365";
    state = stock
      ? `Stock file kept: ${stock.modelName}. ${file ? `${fileTxt} can go on through Witmod's update mode, no case opening.` : `${fileTxt} is not built yet.`}`
      : "Soul goes on through Witmod's own update mode, no case opening. Read the way back, then keep the stock file.";
    A.push([stock ? "1. Kept: keep a different stock file…" : "1. Keep the stock file: pick the maker's updater…", keepStock, stock ? "ghost" : "primary"]);
    A.push([`2. Install ${fileTxt} (beta)${notBuilt}`, file && ack && stock ? () => install(false, []) : null, stock ? "primary" : ""]);
  } else {
    usb = "1209:0001";
    state = `${FIRMWARE_W669.name} ${inst.version} is on this keyboard (beta).`;
    A.push(["Restart in Witmod's update mode", async () => { await soulLeave(0); say("Restarted in Witmod's update mode (2E3C:2F00).", "ok"); }]);
    A.push([stock ? `Put the stock firmware back (${stock.modelName})` : "Put the stock firmware back (no stock file kept)", stock ? () => putStock(false, []) : null]);
    A.push([stock ? "Keep a different stock file…" : "Keep the stock file: pick the maker's updater…", keepStock, stock ? "ghost" : ""]);
  }
  const models = Object.values(W669_MODELS).map((m) => m.name).join(", ");
  box.innerHTML = `<div class="dev casefree" id="w669card">
    <h4>Witmod W669 keyboard: Soul with no case opening (beta)</h4>
    <div class="st">${esc(state)}</div>
    <small>USB ${usb} · chip: Artery AT32F405 · ${esc(models)} · update mode as levifrsn63/win68he-re documents it</small>
    ${wayBack(stock)}
    <label class="ack"><input type="checkbox" id="w669ack" ${ack ? "checked" : ""}> I know the way back: the kept stock file, through the update mode (boot keys at plug-in)</label>
    ${file ? "" : `<p class="note" style="margin:8px 0 0">${esc(fileTxt)} is not built yet: this program does not have it, so Install stays off. Keeping the stock file works.</p>`}
    <div class="row" style="margin-top:12px"></div>
    <div id="w669allow"></div>
    <div id="w669prog" class="hidden"><div class="bar"><i></i></div><span style="color:var(--dim)"></span></div>
    <p id="w669msg" class="note w669msg ${note.kind}" role="status" aria-live="polite">${esc(note.text)}</p>
  </div>`;
  box.querySelector("#w669ack").addEventListener("change", (e) => { set(KEY.ack, e.target.checked); render(); });
  const row = box.querySelector(".row");
  for (const [label, fn, cls] of A) {
    const b = document.createElement("button");
    b.textContent = label;
    if (cls) b.className = cls;
    if (!fn) { b.disabled = true; b.dataset.off = "1"; }
    else b.addEventListener("click", run(fn));
    row.appendChild(b);
  }
}

if (box && "hid" in navigator) {
  navigator.hid.addEventListener("connect", () => setTimeout(render, 350));
  navigator.hid.addEventListener("disconnect", () => setTimeout(render, 350));
}
render();
document.getElementById("scan")?.addEventListener("click", () => setTimeout(render, 500));

export { render as renderW669 };
