// NuPhy Air75 HE: Soul with no case opening (beta), in its own box
// (<div id="nuphybox"> on the home page). Protocol and limits: app/nuphy.mjs.
//
// Order, always:
//  1. The way back is explained first: NuPhy's update mode is never written,
//     so NuPhy's own updater (nuphy.io) with the stock file always puts the
//     stock firmware back; the stock files are archived at
//     github.com/LOVECHEN/nuphy-firmware. Nothing installs until the user
//     ticks that they know it.
//  2. Save what can be read: the keyboard's identity (its firmware can't be
//     read back: NuPhy's update mode has no read command). A stock file can
//     be kept here too, and is checked to be this keyboard's.
//  3. Install the Soul build (firmware/nuphy/...), only if it is bundled:
//     until then the box says it is not built yet.
//  4. Back to stock: through NuPhy's updater, or from this box through the
//     same update mode with a checked stock file.
//
// Self-contained: it watches WebHID itself and draws only inside #nuphybox.
import {
  NUPHY_VID, PID_AIR75HE, PID_UPDATE, NUPHY_MODELS, FIRMWARE_NUPHY, STOCK_ARCHIVE, STOCK_ARCHIVE_AIR75HE, NUPHY_UPDATER,
  nuphyKind, identityRecord, checkImage, flashNuphy, hidIo, enterUpdateMode,
} from "./nuphy.mjs";
import { newcomer, oneKeyboard } from "./safewrite.mjs";
import { SOUL_USB } from "./devices.mjs";

const KEY = { ack: "soulhe-nuphy-wayback", id: "soulhe-nuphy-identity", stock: "soulhe-nuphy-stock", inst: "soulhe-nuphy-installed" };
const box = document.getElementById("nuphybox");
const desktop = () => window.soulDesktop || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const MODEL = NUPHY_MODELS[PID_AIR75HE];

let busy = false, note = { text: "", kind: "" }, soulBytes = null, allow = null;

async function hidDevices() {
  if (!("hid" in navigator)) return [];
  try { return await navigator.hid.getDevices(); } catch { return []; }
}
const isSoul = (d) => d.vendorId === SOUL_USB.vendorId && d.productId === SOUL_USB.productId;
async function waitFor(match, ms) {
  for (let t = 0; t <= ms; t += 250) {
    const d = (await hidDevices()).find(match);
    if (d) return d;
    await sleep(250);
  }
  return null;
}

// The bundled Soul build, or null while it is not built yet
async function soulFile() {
  if (soulBytes) return soulBytes;
  try {
    const dk = desktop();
    const b = dk?.readBundled ? await dk.readBundled(FIRMWARE_NUPHY.file)
      : await fetch(FIRMWARE_NUPHY.file, { cache: "no-store" }).then((r) => (r.ok ? r.arrayBuffer() : null));
    if (!b || !b.byteLength) return null;
    soulBytes = new Uint8Array(b);
  } catch { return null; }
  return soulBytes;
}
const savedStock = () => { const v = get(KEY.stock); return v ? { ...v, bytes: unb64(v.b64) } : null; };

function say(text, kind = "") {
  note = { text, kind };
  const m = box?.querySelector("#nuphymsg");
  if (m) { m.textContent = text; m.className = "note nuphymsg " + kind; }
}
function progress(on, frac = 0, text = "") {
  const p = box?.querySelector("#nuphyprog");
  if (!p) return;
  p.classList.toggle("hidden", !on);
  p.querySelector("i").style.width = Math.round(frac * 100) + "%";
  p.querySelector("span").textContent = text;
  box.querySelectorAll("#nuphycard button, #nuphycard input").forEach((b) => { if (!b.closest("#nuphyallow")) b.disabled = on || b.dataset.off === "1"; });
}
const run = (fn) => async () => {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { say(e.message, "bad"); } finally { busy = false; allow = null; progress(false); render(); }
};

// In a browser tab the update-mode device is new and needs the user's OK
// (a click); the Windows program allows 19F5 by itself
async function updateDevice(sent, ms = 10000) {
  const match = (d) => nuphyKind(d) === "update";
  let up = await waitFor((d, i, all) => match(d) && !all.includes(sent), ms);   // sent: the keyboard that was asked to switch, it goes away first
  if (!up && !desktop() && navigator.hid?.requestDevice) {
    const slot = box.querySelector("#nuphyallow");
    up = await new Promise((resolve) => {
      allow = resolve;
      slot.innerHTML = `<p class="note">The keyboard is in NuPhy's update mode. This browser needs your OK to reach it: press the button and pick it (19F5:6F10).</p><button class="primary">Allow the keyboard in update mode</button> <button class="ghost">Cancel</button>`;
      const [ok, no] = slot.querySelectorAll("button");
      ok.onclick = async () => { let d = null; try { [d] = await navigator.hid.requestDevice({ filters: [{ vendorId: NUPHY_VID, productId: PID_UPDATE }] }); } catch { d = null; } resolve(d && match(d) ? d : null); };
      no.onclick = () => resolve(null);
    });
    slot.innerHTML = "";
  }
  oneKeyboard((await hidDevices()).filter(match), "in update mode");
  if (!up) throw new Error("The keyboard did not show up in NuPhy's update mode (19F5:6F10). Nothing was written. Unplug it, plug it back in, and try again.");
  if (!up.opened) await up.open();
  return up;
}

async function toUpdateMode(normals) {
  const d = normals.find((x) => nuphyKind(x) === "stock" || nuphyKind(x) === "open");
  if (!d) throw new Error("This program can't reach the Air75 HE's settings interface. Close NuPhy's web page (nuphy.io) and other keyboard apps, unplug and replug it, and try again. Nothing was sent.");
  if ((await hidDevices()).some((x) => nuphyKind(x) === "update")) throw new Error("Another keyboard is plugged in and in update mode. Unplug it first, so the right one gets the firmware. Nothing was sent.");
  progress(true, 0, "Switching the keyboard to NuPhy's update mode");
  await enterUpdateMode(d);
  return d;
}

// Gives fresh(device): not plugged in while it wrote, so it can be the keyboard coming back
async function write(up, check, title) {
  const fresh = newcomer(await hidDevices());
  await flashNuphy(hidIo(up), check, { progress: (f, t) => progress(true, f, `${title}: ${t}`) });
  try { await up.close(); } catch { /* it restarts */ }
  return fresh;
}

//--------------------------------------------------------------------+
// Steps
//--------------------------------------------------------------------+

async function saveIdentity(devices) {
  const rec = identityRecord(devices);
  const text = JSON.stringify(rec, null, 2);
  const name = `nuphy-air75he-identity-${rec.when.slice(0, 10)}.json`;
  let where = "";
  const dk = desktop();
  if (dk?.saveSettings) where = await dk.saveSettings(name, text).catch(() => "");
  else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; a.click();
    where = name;
  }
  set(KEY.id, rec);
  say(`Saved what can be read: the keyboard's identity (USB ${rec.usb}, identity block ${rec.identityBlock})${where ? ` in ${where}` : ""}. Its firmware itself can't be read back (NuPhy's update mode only writes); the stock file is NuPhy's public one. Keep a NuPhy stock file here too if you have it.`, "ok");
}

function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".bin,application/octet-stream";
    input.onchange = async () => resolve(input.files[0] ? { name: input.files[0].name, bytes: new Uint8Array(await input.files[0].arrayBuffer()) } : null);
    input.click();
  });
}
async function keepStock(f) {
  const c = checkImage(f.bytes, { kind: "stock" });
  if (!c.ok) throw new Error(`That file can't go on this keyboard: ${c.errors.join(" ")}`);
  const name = `NuPhy-Air75HE-stock-${f.name.replace(/\.bin$/i, "").replace(/[^\w.-]/g, "").slice(0, 60) || "file"}.bin`;
  const dk = desktop();
  const where = dk?.saveFirmware ? await dk.saveFirmware("stock", name, f.bytes).catch(() => "") : "";
  if (!set(KEY.stock, { name, size: f.bytes.length, when: new Date().toISOString(), b64: b64(f.bytes) }) && !where) throw new Error("There was no room to keep the stock file in this program.");
  say(`Kept the stock file ${f.name} (${f.bytes.length} bytes, identity block checked: it is the Air75 HE's)${where ? ` in ${where}` : ""}.`, "ok");
  return c;
}

async function install(devices, fromUpdate) {
  const bytes = await soulFile();
  if (!bytes) throw new Error(`${FIRMWARE_NUPHY.name} ${FIRMWARE_NUPHY.version} is not built yet, so there is nothing to install. Nothing was sent.`);
  const check = checkImage(bytes, { kind: "soul" });
  if (!check.ok) throw new Error(`The bundled Soul file did not pass its checks, so nothing was written: ${check.errors.join(" ")}`);
  if (fromUpdate && !confirm("Is this keyboard a NuPhy Air75 HE?\n\nOther NuPhy boards may use the same update mode. On another board the Soul build carries the wrong identity block, so NuPhy's bootloader would refuse to start it and stay in update mode (NuPhy's updater then puts the right firmware back).")) return;
  if (!confirm(`Install ${FIRMWARE_NUPHY.name} ${FIRMWARE_NUPHY.version} (beta) on the NuPhy Air75 HE, without opening the case?\n\n` +
    "It goes on through NuPhy's own update mode, which stays on the keyboard and is never written. The way back is NuPhy's updater (nuphy.io) with the stock file, or Put the stock firmware back in this box.\n\n" +
    "Not yet run on a real Air75 HE. NuPhy's settings for this keyboard (keymap, actuation, lighting) are replaced; the stock firmware brings NuPhy's defaults back.\n\nDon't unplug the keyboard until it says it is done.")) return;
  const title = `Installing ${FIRMWARE_NUPHY.name} ${FIRMWARE_NUPHY.version}`;
  const sent = fromUpdate ? null : await toUpdateMode(devices);
  progress(true, 0, "Waiting for NuPhy's update mode");
  const up = fromUpdate ? oneKeyboard(devices.filter((d) => nuphyKind(d) === "update"), "in update mode") : await updateDevice(sent);
  if (!up.opened) await up.open();
  const fresh = await write(up, check, title);
  set(KEY.inst, { version: FIRMWARE_NUPHY.version, when: new Date().toISOString() });
  progress(true, 1, "Waiting for Soul to start");
  // (the update-mode device that took the file drops off USB first: a new one means the bootloader stayed)
  const back = await waitFor((d, i, all) => fresh(d, i, all) && (isSoul(d) || nuphyKind(d) === "update"), 20000);
  if (back && isSoul(back)) say(`${FIRMWARE_NUPHY.name} ${FIRMWARE_NUPHY.version} is on, with no case opening. Press Connect the keyboard at the top for its settings. The way back stays the same: NuPhy's updater with the stock file.`, "ok");
  else if (back) say("Written and checked, but NuPhy's bootloader stayed in update mode, so Soul did not start. The keyboard is safe there: put the stock firmware back (below, or NuPhy's updater).", "bad");
  else say("Written and checked. If Soul does not show up, unplug the keyboard and plug it back in. If it comes back in NuPhy's update mode, put the stock firmware back from there.", "bad");
}

async function putStock(devices, fromUpdate, file) {
  const f = file || (await pickFile());
  if (!f) return;
  const check = checkImage(f.bytes, { kind: "stock" });
  if (!check.ok) throw new Error(`That file can't go on this keyboard, so nothing was written: ${check.errors.join(" ")}`);
  if (!confirm(`Put the NuPhy stock firmware ${f.name} back on the Air75 HE?\n\nIt goes on through NuPhy's own update mode, as NuPhy's updater does.`)) return;
  const title = "Putting the stock firmware back";
  const sent = fromUpdate ? null : await toUpdateMode(devices);
  progress(true, 0, "Waiting for NuPhy's update mode");
  const up = fromUpdate ? oneKeyboard(devices.filter((d) => nuphyKind(d) === "update"), "in update mode") : await updateDevice(sent);
  if (!up.opened) await up.open();
  const fresh = await write(up, check, title);
  progress(true, 1, "Waiting for the stock firmware to start");
  const back = await waitFor((d, i, all) => fresh(d, i, all) && d.vendorId === NUPHY_VID && d.productId === PID_AIR75HE, 20000);
  if (back) { localStorage.removeItem(KEY.inst); say("The stock NuPhy firmware is back on the keyboard.", "ok"); }
  else say("Written and checked. If the keyboard does not start by itself, unplug it and plug it back in.", "bad");
}

//--------------------------------------------------------------------+
// The box
//--------------------------------------------------------------------+

const STYLE = `
#nuphybox:not(:empty) { display:grid; gap:12px; margin-bottom:12px; }
#nuphybox .nuphyway { background:var(--s3, #1f2430); border-radius:8px; padding:10px 14px; margin:10px 0 6px; font-size:13px; }
#nuphybox .nuphyway p { margin:4px 0; }
#nuphybox .nuphyway b { color:var(--text, #eee); }
#nuphybox .nuphymsg { margin:10px 0 0; }
#nuphybox .nuphymsg.ok { color:var(--ok, #5fd08a); } #nuphybox .nuphymsg.bad { color:var(--bad, #ff7b7b); }
#nuphybox .hidden { display:none; }
#nuphybox label.ack { display:flex; gap:8px; align-items:center; font-size:13px; margin:8px 0 0; }
`;

const wayBack = (soulOn) => `<div class="nuphyway" id="nuphyway">
  <p><b>The way back, first.</b> NuPhy's update mode (its bootloader, 0x08000000-0x08004FFF) stays on the keyboard and this program never writes it, nor NuPhy's marker sector.
  Whatever goes on, the stock firmware goes back with <b>NuPhy's own updater</b> (<a href="${NUPHY_UPDATER}" target="_blank" rel="noopener">nuphy.io firmware update</a>) and the stock file.
  Every Air75 HE stock file is archived at <a href="${STOCK_ARCHIVE_AIR75HE}" target="_blank" rel="noopener">github.com/LOVECHEN/nuphy-firmware</a>; this box can also put one back itself (Put the stock firmware back).</p>
  <p>${soulOn ? "From Soul: restart the keyboard in NuPhy's update mode (Soul's Restart in update mode button), then use NuPhy's updater or this box. " : ""}If Soul ever fails to start, unplug the keyboard and plug it back in: Soul's safety net sends it back to NuPhy's update mode (19F5:6F10), where both ways work.</p>
</div>`;

let drawing = 0;
async function render() {
  if (!box || busy) return;
  const my = ++drawing;   // a newer redraw counts, not this one
  if (!document.getElementById("nuphystyle")) {
    const s = document.createElement("style"); s.id = "nuphystyle"; s.textContent = STYLE; document.head.appendChild(s);
  }
  const all = await hidDevices();
  if (busy || my !== drawing) return;
  const normals = all.filter((d) => d.vendorId === NUPHY_VID && d.productId === PID_AIR75HE);
  const updates = all.filter((d) => nuphyKind(d) === "update");
  const inst = get(KEY.inst);
  const soulOn = !!inst && all.some(isSoul);
  if (!normals.length && !updates.length && !soulOn) { box.innerHTML = ""; return; }

  const ack = !!get(KEY.ack), ident = get(KEY.id), stock = savedStock();
  const file = await soulFile();
  if (busy || my !== drawing) return;
  const fileTxt = `${FIRMWARE_NUPHY.name} ${FIRMWARE_NUPHY.version}`;
  const notBuilt = file ? "" : ": not built yet";
  const A = [];   // [label, fn | null, cls]
  let state, usb;
  if (updates.length) {
    usb = "19F5:6F10";
    state = "It is in NuPhy's update mode: its program is not running until a firmware is written. Nothing below 0x08005000 is ever written.";
    A.push([`Install ${fileTxt} (beta)${notBuilt}`, file && ack ? () => install(updates, true) : null, "primary"]);
    if (stock) A.push([`Put the stock firmware back (${stock.name})`, () => putStock(updates, true, stock)]);
    A.push(["Put a NuPhy stock file on…", () => putStock(updates, true)]);
  } else if (normals.length) {
    usb = "19F5:6120";
    state = ident
      ? `Its identity is saved${stock ? ", and a stock file is kept" : ""}. ${file ? `${fileTxt} can go on through NuPhy's own update mode, no case opening.` : `${fileTxt} is not built yet, so it can't go on yet.`}`
      : "Soul goes on through NuPhy's own update mode, no case opening. Read the way back, then save what can be read.";
    A.push([ident ? "1. Saved: save what can be read again" : "1. Save what can be read", () => saveIdentity(normals), ident ? "ghost" : "primary"]);
    A.push(["Keep a NuPhy stock file…", async () => { const f = await pickFile(); if (f) await keepStock(f); }, "ghost"]);
    A.push([`2. Install ${fileTxt} (beta)${notBuilt}`, file && ack && ident ? () => install(normals, false) : null, ident ? "primary" : ""]);
    A.push(["Put a NuPhy stock file on…", () => putStock(normals, false, stock || null)]);
  } else {
    usb = `${SOUL_USB.vendorId.toString(16).toUpperCase().padStart(4, "0")}:${SOUL_USB.productId.toString(16).toUpperCase().padStart(4, "0")}`;
    state = `${FIRMWARE_NUPHY.name} ${inst.version} is on the Air75 HE (beta). Back to stock: restart it in NuPhy's update mode, then NuPhy's updater with the stock file (or this box, which shows up again in update mode).`;
  }
  box.innerHTML = `<div class="dev casefree" id="nuphycard">
    <h4>NuPhy Air75 HE: Soul with no case opening (beta)</h4>
    <div class="st">${esc(state)}</div>
    <small>USB ${usb} · chip: ${esc(MODEL.chip)} · NuPhy's update mode as the open-air75he project documents it</small>
    ${wayBack(soulOn)}
    <label class="ack"><input type="checkbox" id="nuphyack" ${ack ? "checked" : ""}> I know the way back: NuPhy's updater with the stock file (${esc(STOCK_ARCHIVE.replace("https://", ""))})</label>
    ${file ? "" : `<p class="note" id="nuphynotbuilt" style="margin:8px 0 0">${esc(fileTxt)} is not built yet: this program does not have it, so Install stays off. Everything else here works.</p>`}
    <div class="row" style="margin-top:12px"></div>
    <div id="nuphyallow"></div>
    <div id="nuphyprog" class="hidden"><div class="bar"><i></i></div><span style="color:var(--dim)"></span></div>
    <p id="nuphymsg" class="note nuphymsg ${note.kind}" role="status" aria-live="polite">${esc(note.text)}</p>
  </div>`;
  box.querySelector("#nuphyack").addEventListener("change", (e) => { set(KEY.ack, e.target.checked); render(); });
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

// The page's own card for the Air75 HE shows the shared "no case opening"
// line, which is about Soul AT32 and its key finder: say what is true here
const devs = document.getElementById("devs");
const CARD_LINE = "Supported with no case opening (beta): Soul goes on through NuPhy's own update mode, with a fixed board profile (no key finder). The NuPhy Air75 HE box below does it.";
function patchCards() {
  for (const c of devs?.querySelectorAll(".dev") || []) {
    const st = c.querySelector(".st"), usb = c.querySelector("small")?.textContent || "";
    if (st && /USB 19F5:(6120|6F10)\b/.test(usb) && !st.textContent.endsWith(CARD_LINE) && /no case opening/i.test(st.textContent))
      st.textContent = (/^It is in update mode/.test(st.textContent) ? "It is in NuPhy's update mode. " : "") + CARD_LINE;
  }
}
if (devs) { new MutationObserver(patchCards).observe(devs, { childList: true }); patchCards(); }

if (box && "hid" in navigator) {
  navigator.hid.addEventListener("connect", () => setTimeout(render, 350));
  navigator.hid.addEventListener("disconnect", () => setTimeout(render, 350));
}
render();
// The page's own "Check again" may grant devices without a connect event
document.getElementById("scan")?.addEventListener("click", () => setTimeout(render, 500));

export { render as renderNuphy };
