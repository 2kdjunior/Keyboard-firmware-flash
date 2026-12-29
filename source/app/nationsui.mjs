// Luminkey Magger60 HE and MCHOSE Ace 68 Turbo 8K (Nations N32H48x): Soul N32H
// HE through the maker's own update mode, case shut, in its own box
// (<div id="nationsbox"> on the home page). Protocol, checks and limits:
// app/nations.mjs and docs/NATIONS.md.
//
// Order, always:
//  1. Save the whole chip: the running stock firmware reads it out twice
//     (both reads must match). Kept in this program and saved as a file.
//  2. Install Soul: restart in update mode, write Soul + the keyboard's own
//     settings pages, check every byte, start it.
//  3. The way back: Soul restarts in update mode and the kept copy's stock
//     firmware (program, settings, data) goes back byte for byte.
// MCHOSE's other N32H boards are not offered here (research): docs/NATIONS.md.
// Not yet run on a real keyboard.
import {
  BOARDS, OFFERED, L, backupChip, checkDump, planInstall, writeImage, hidIo, pickStockHid, pickBootHid, isBootloader,
  boardOfStock, boardOfBoot, stockRead, sameSettings, CMD_READ, ENTER_UPDATE,
} from "./nations.mjs";

export const SOUL_N32H_FILE = "firmware/nations/Soul-N32H-v1.22.0.bin";
const box = document.getElementById("nationsbox");
// The keyboard the box is about: the one plugged in, or the last one that was.
// Its copy is kept under board.store: { sha256, b64, version, build, saved }
let B = BOARDS[0];
const desktop = () => window.soulDesktop || null;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = () => { try { const v = JSON.parse(localStorage.getItem(B.store) || "null"); return v ? { ...v, dump: unb64(v.b64) } : null; } catch { return null; } };
async function sha256(u8) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", u8)); return [...h].map((x) => x.toString(16).padStart(2, "0")).join(""); }

let busy = false, pending = null, msg = { text: "", kind: "" };
// Another keyboard: what was asked and said about the last one is not about it
function about(board) { if (board !== B) { B = board; pending = null; msg = { text: "", kind: "" }; } }

async function devices() { try { return navigator.hid ? await navigator.hid.getDevices() : []; } catch { return []; } }
function say(text, kind = "") { msg = { text, kind }; const m = box?.querySelector("#nxmsg"); if (m) { m.textContent = text; m.className = "note " + kind; } }
function progress(on, frac = 0, text = "") {
  const p = box?.querySelector("#nxprog");
  if (!p) return;
  p.classList.toggle("hidden", !on);
  p.querySelector("i").style.width = Math.round(frac * 100) + "%";
  p.querySelector("span").textContent = text;
  box.querySelectorAll("button").forEach((b) => { b.disabled = on; });
}
const run = (fn) => async () => {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) {
    const t = e.message + (e.inUpdateMode ? " (Unplugged meanwhile? Plug it back in: it comes back in update mode.)" : "");
    if (box?.querySelector("#nxmsg")) say(t, "bad"); else { msg = { text: t, kind: "bad" }; window.alert(t); }
  }
  finally { busy = false; progress(false); render(); }
};

async function soulFile() {
  const dk = desktop();
  const bytes = dk?.readBundled ? await dk.readBundled(SOUL_N32H_FILE) : await fetch(SOUL_N32H_FILE, { cache: "no-store" }).then((r) => (r.ok ? r.arrayBuffer() : null));
  if (!bytes) throw new Error("The Soul N32H file is missing from this program. Nothing was sent.");
  return new Uint8Array(bytes);
}

async function keep(dump, info) {
  const sha = await sha256(dump);
  const name = `${B.file}-whole-chip-${sha.slice(0, 8)}.bin`;
  try { localStorage.setItem(B.store, JSON.stringify({ sha256: sha, b64: b64(dump), version: info?.version || "", build: info?.build || "", saved: Date.now() })); }
  catch { throw new Error("This PC's browser storage is full; the copy was not kept. Nothing was changed on the keyboard. Make some room on this PC, then try again."); }
  return (await saveFile(name, dump)) || "the program's own storage";
}
// Where it went, or null: it could not be saved
async function saveFile(name, dump) {
  const dk = desktop();
  if (dk?.saveFirmware) return dk.saveFirmware("stock", name, dump).catch(() => null);
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([dump])); a.download = name; a.click();
  return name;
}

// 1. Save the whole chip (stock firmware running)
async function saveChip(dev) {
  if (!dev.opened) await dev.open();
  progress(true, 0, "Reading the whole chip (twice)");
  let r;
  try { r = await backupChip(hidIo(dev, "stock"), { board: B, progress: (f) => progress(true, f, "Reading the whole chip (twice)") }); } catch (e) {
    // Read well, but not laid out as this program knows it: a file to look at, never one to install from
    if (e.dump) { const at = await saveFile(`${B.file}-to-look-at.bin`, e.dump); e.message += at ? ` What was read is saved as ${at}, to find out why. It can't be used to install.` : " What was read could not be saved on this PC."; }
    throw e;
  }
  const where = await keep(r.dump, r.info);
  say(`Whole chip saved: both reads matched (stock firmware ${r.info.version}, ${r.info.build}). Kept in this program and as ${where}. Keep that file somewhere safe.`, "ok");
}

// A copy saved earlier (this program's file, 512 KB)
async function loadCopy() {
  const f = await new Promise((resolve) => {
    const input = document.createElement("input"); input.type = "file"; input.accept = ".bin";
    input.onchange = async () => resolve(input.files[0] ? new Uint8Array(await input.files[0].arrayBuffer()) : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  if (!f) return;
  const c = checkDump(f, B);
  if (!c.ok) throw new Error(`${c.errors[0]} The copy was not loaded.`);
  await keep(f, null);
  say("Whole-chip copy checked and loaded.", "ok");
}

// The update mode's device: already allowed, or asked for (needs a click)
async function bootDevice(ask) {
  let d = pickBootHid(await devices(), B);
  if (!d && ask && navigator.hid?.requestDevice) {
    try { await navigator.hid.requestDevice({ filters: [{ vendorId: B.bootVid, productId: B.bootPid }] }); } catch { /* closed */ }
    d = pickBootHid(await devices(), B);
  }
  if (d && !d.opened) await d.open();
  return d;
}
async function waitBoot(ms = 10000) {
  for (let t = 0; t < ms; t += 250) { const d = pickBootHid(await devices(), B); if (d) return d; await sleep(250); }
  return null;
}

// 2 / 3. Write Soul or the stock firmware from update mode
async function write(which, ask) {
  const st = load();
  if (!st) throw new Error("Save the whole chip first (or load a copy you kept). Nothing was sent.");
  const plan = planInstall({ board: B, dump: st.dump, soul: which === "soul" ? await soulFile() : null });
  if (!plan.ok) throw new Error(plan.errors[0] + " Nothing was sent.");
  const d = await bootDevice(ask);
  if (!d) { pending = which; say("The keyboard is in update mode. Press Continue to let this program reach it.", ""); return; }
  pending = null;
  const title = which === "soul" ? "Installing Soul N32H HE" : "Putting the stock firmware back";
  progress(true, 0, title);
  await writeImage(hidIo(d, "boot"), which === "soul" ? plan.soul : plan.stock, { board: B, progress: (f) => progress(true, f, title) });
  say(which === "soul" ? `Soul N32H HE is on (every byte checked). It starts in a moment as "Soul": ${B.readyMap ? 'then press "Use the ready-made key map" and the few keys it asks for' : "then run the key finder"}. If it ever fails to start three times, it goes back to update mode by itself.`
    : "The stock firmware is back, with your settings, byte for byte as saved (every byte checked).", "ok");
}

// Before a keyboard is restarted in update mode: another one that waits there
// already could be written instead of it
async function noneWaiting() {
  if (pickBootHid(await devices(), B)) throw new Error("Another keyboard is already in update mode. Unplug the other one and try again. Nothing was written.");
}

async function install(dev) {
  const st = load();
  if (!st) throw new Error("Save the whole chip first. Nothing was sent.");
  if (boardOfStock(dev) !== B) throw new Error("The keyboard changed. Look at the box again, then install. Nothing was sent.");
  if (!window.confirm(`Install Soul N32H HE?\n\nThe keyboard restarts in ${B.maker}'s update mode and stops typing until Soul is on. Your saved copy puts the stock firmware back at any time.`)) return;
  await noneWaiting();
  if (!dev.opened) await dev.open();
  const io = hidIo(dev, "stock"), check = "Checking it is the saved keyboard";
  progress(true, 0, check);
  if (!(await sameSettings((o, n) => stockRead(io, CMD_READ, o, n), st.dump, (f) => progress(true, f, check))))
    throw new Error("The saved copy does not match this keyboard: its settings changed since, or the copy is from another keyboard. Press Save again, then install. Nothing was written.");
  await io.request(ENTER_UPDATE, 300);
  progress(true, 0, "Waiting for the update mode");
  if (!(await waitBoot())) { pending = "soul"; say(`The keyboard did not show up in update mode by itself. Unplug it, hold ${B.keys}, plug it back in, then press Continue.`, ""); return; }
  await write("soul", true);
}

// The board behind INFO byte 30 (app/at32finder.mjs info().board)
export const boardOfSoul = (n) => OFFERED[n] || OFFERED[0];

// Soul N32H running: the actions on its card (index.html). link: Soul keyboard
// (protocol.mjs); board: which one it is on (INFO byte 30)
export function nationsSoulActions(link, { scan = () => {}, board = 0 } = {}) {
  const mine = boardOfSoul(board);
  const leave = async (mode) => { try { await link.cmd(0xd7, mode); } catch { /* restarting */ } await sleep(2500); scan(); };
  return [
    [`Put the stock ${mine.maker} firmware back`, run(async () => {
      about(mine);
      const st = load();
      if (!st) throw new Error(`This program has no whole-chip copy of this keyboard. Press "Restart in ${B.maker}'s update mode", then load the copy you saved in the ${B.maker} box.`);
      if (!window.confirm("Put the stock firmware back?\n\nSoul's own pages are wiped first; your stock settings come back from the saved copy.")) return;
      await noneWaiting();
      // Soul reads its flash (0xE4); one that will not is left to the owner's word, as in update mode
      const read = async (o, n) => { const at = L.base + o; return (await link.cmd(0xe4, at & 255, (at >> 8) & 255, (at >> 16) & 255, at >>> 24, n)).slice(1, 1 + n); };
      if (!(await sameSettings(read, st.dump).catch(() => true))) throw new Error(`The saved copy is from another keyboard, so it was not put back. Press "Restart in ${B.maker}'s update mode", then load the copy you saved from this one. Nothing was written.`);
      await leave(1);
      if (await waitBoot()) await write("stock", false); else pending = "stock";
      render();
    })],
    [`Restart in ${mine.maker}'s update mode`, run(async () => {
      if (!window.confirm(`Restart the keyboard in ${mine.maker}'s update mode?\n\nIt stops typing until a firmware is installed there.`)) return;
      about(mine);
      pending = null;
      await leave(0); render();
    })],
  ];
}

let drawing = 0;
async function render() {
  if (!box) return;
  const my = ++drawing;
  const list = await devices();
  if (my !== drawing || busy) return;   // a newer redraw, or a job that draws when it ends
  const any = pickStockHid(list) || list.find(boardOfStock) || null;
  const boot = list.find((d) => boardOfBoot(d) === B) || (pending ? null : list.find(isBootloader)) || null;
  // (a keyboard in update mode comes first: it can't type until it is seen to)
  if (boot || (any && !pending)) about(boardOfBoot(boot) || boardOfStock(any));
  const stock = boardOfStock(any) === B ? any : null;
  if (!stock && !boot && !pending && !msg.text) { box.innerHTML = ""; return; }
  const st = load();
  const kept = st ? `Whole chip saved (SHA-256 ${esc(st.sha256.slice(0, 12))}...${st.version ? `, stock ${esc(st.version)}` : ""}).` : "";
  let body = "";
  if (!stock && !boot && !pending) {
    body = "";   // the keyboard is away (Soul started, or unplugged): only the last message stays
  } else if (boot || pending) {
    body = `<p>The keyboard is in ${B.maker}'s update mode.${kept ? " " + kept : ""}</p>
      ${pending ? `<p><button class="primary" id="nxcont">Continue</button> <button id="nxdrop">Not now</button></p>` : ""}
      ${st && !pending ? `<p><button class="primary" id="nxsoul">Install Soul N32H HE</button> <button id="nxstock">Put the stock firmware back</button></p>` : ""}
      ${!st ? `<p class="note">Update mode can't read the chip. Load the whole-chip copy you saved, or unplug, plug back in (the stock firmware starts) and save it first.</p>` : ""}
      <p><button id="nxload">Load a saved whole-chip copy</button></p>`;
  } else {
    body = `<p><b>1.</b> ${kept || "Save the whole chip: the stock firmware reads it out twice; both must match."} <button id="nxsave">${st ? "Save again" : "Save the whole chip"}</button></p>
      ${st ? `<p><b>2.</b> <button class="primary" id="nxinstall">Install Soul N32H HE</button></p>` : ""}`;
  }
  box.innerHTML = `<div class="card" id="nationscard">
    <h3>${B.name}: Soul N32H HE, case shut <span class="tag">beta, not yet run on a real keyboard</span></h3>
    <p class="note">Through ${B.maker}'s own update mode. The whole chip is saved first, so the stock firmware and your settings can always go back. If anything stops half way, the keyboard stays in update mode (or hold ${B.keys} while plugging in): install again or put the stock firmware back from there.</p>
    ${body}
    <div id="nxprog" class="hidden"><div class="bar"><i></i></div><span></span></div>
    <p id="nxmsg" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
  const q = (id) => box.querySelector(id);
  if (q("#nxsave")) q("#nxsave").onclick = run(() => saveChip(stock));
  if (q("#nxinstall")) q("#nxinstall").onclick = run(() => install(stock));
  if (q("#nxsoul")) q("#nxsoul").onclick = run(() => write("soul", true));
  if (q("#nxstock")) q("#nxstock").onclick = run(async () => { if (window.confirm("Put the stock firmware back from the saved copy?")) await write("stock", true); });
  if (q("#nxcont")) q("#nxcont").onclick = run(() => write(pending, true));
  if (q("#nxdrop")) q("#nxdrop").onclick = () => { pending = null; say(""); render(); };
  if (q("#nxload")) q("#nxload").onclick = run(loadCopy);
}

if (box && navigator.hid?.addEventListener) {
  navigator.hid.addEventListener("connect", () => { if (!busy) setTimeout(render, 300); });
  navigator.hid.addEventListener("disconnect", () => { if (!busy) setTimeout(render, 300); });
}
if (box) render();
export { render as renderNations, L as NATIONS_LAYOUT };
