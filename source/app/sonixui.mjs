// Sonix SN34F280 keyboards (AULA MINI 60 HE family, F75 HE, AJAZZ AK820 /
// AK980 MAX HE Sonix version, Epomaker HE80, Langtu BOOM68, Red Square Alumix,
// Fantech ATOM HE68): Soul features added to the maker's own firmware, case
// shut, in its own box (<div id="sonixbox"> on the home page). Protocol, checks
// and limits: app/sonix.mjs and docs/SONIX.md.
//
// Order, always:
//  1. Keep the stock file: the keyboard's flash can't be read back, so the
//     maker's updater (.exe) or stock .bin must be on this PC, checked and
//     saved, before anything else is offered.
//  2. Soul features (Quick Stop, Multi-tap) for stock versions Soul has a
//     recipe for, or whose places it can find by itself in the stock file
//     (app/sonixauto.mjs: every one exactly once, or none). Built on this PC from
//     that stock file; only the hook and the added code differ from it.
//  3. Put the stock firmware back: the same channel, with the kept file.
// Not yet run on a real keyboard.
import {
  SONIX_MODELS, LOADER, sonixModel, stockFromFile, imageFits, findRecipe, applyOverlay, installImage, putStockBack,
  hidTransport, usbTransport, pickIspHid, ispHids, decodeOverlay, ISP_IFACE,
} from "./sonix.mjs";
import { oneKeyboard } from "./safewrite.mjs";
import { autoRecipe, idsInFile } from "./sonixauto.mjs";

const OVERLAY_FILE = "firmware/sonix/soul-sonix-overlay.json";
const KEY = "soulhe-sonix-stock";   // { model, vid, pid, sha256, b64, confirmed }: the file kept last
const keyFor = (vid, pid) => `${KEY}-${hex4(vid)}-${hex4(pid)}`;   // the ones kept before it, for other keyboards
const box = document.getElementById("sonixbox");
const desktop = () => window.soulDesktop || null;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, "0");
const read = (key) => { try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ? { ...v, bytes: unb64(v.b64) } : null; } catch { return null; } };
const isFor = (st, vid, pid) => st.vid === vid && st.pid === pid;
// Every stock file kept on this PC, one per keyboard model, the last one first
function loadAll() {
  const out = [];
  for (const key of [KEY, ...SONIX_MODELS.flatMap((m) => m.pids.map((pid) => keyFor(m.vid, pid)))]) {
    const st = read(key);
    if (st && !out.some((x) => isFor(x, st.vid, st.pid))) out.push(st);
  }
  return out;
}

let busy = false, msg = { text: "", kind: "" }, overlay = null, recipeFor = null;

async function devices() {
  try { return navigator.hid ? await navigator.hid.getDevices() : []; } catch { return []; }
}
// A keyboard left in the chip's loader comes first: it can't type until it is put right
const isLoader = (d) => d.vendorId === LOADER.vendorId && d.productId === LOADER.productId;
function found(list) {
  if (list.some(isLoader)) return { kind: "loader", vid: LOADER.vendorId, pid: LOADER.productId };
  const d = list.find((x) => sonixModel(x.vendorId, x.productId));
  return d ? { kind: "keyboard", model: sonixModel(d.vendorId, d.productId), vid: d.vendorId, pid: d.productId } : null;
}

async function getOverlay() {
  if (overlay) return overlay;
  try {
    const dk = desktop();
    const text = dk?.readBundled ? new TextDecoder().decode(await dk.readBundled(OVERLAY_FILE))
      : await fetch(OVERLAY_FILE, { cache: "no-store" }).then((r) => (r.ok ? r.text() : null));
    overlay = text ? decodeOverlay(JSON.parse(text)) : null;
  } catch { overlay = null; }
  return overlay;
}

// What Soul knows about a stock file: a recipe from the list, else the places
// it finds in the file itself, else why not
const known = new Map();   // sha256 -> { recipe, why }
async function recipeOf(bytes, sha, dev) {
  const ov = await getOverlay();
  if (!ov) return { recipe: null, why: "" };
  const listed = ov.recipes.find((r) => r.sha256 === sha);
  if (listed) return { recipe: listed, why: "" };
  const key = `${sha}:${dev.vid}:${dev.pid}`;
  if (!known.has(key)) {
    try { known.set(key, { recipe: await autoRecipe(bytes, ov, { vid: dev.vid, pid: dev.pid, name: sonixModel(dev.vid, dev.pid)?.name }), why: "" }); }
    catch (e) { known.set(key, { recipe: null, why: e.message }); }
  }
  return known.get(key);
}

function say(text, kind = "") { msg = { text, kind }; const m = box?.querySelector("#sonixmsg"); if (m) { m.textContent = text; m.className = "note " + kind; } }
function progress(on, frac = 0, text = "") {
  const p = box?.querySelector("#sonixprog");
  if (!p) return;
  p.classList.toggle("hidden", !on);
  p.querySelector("i").style.width = Math.round(frac * 100) + "%";
  p.querySelector("span").textContent = text;
  box.querySelectorAll("button, input, select").forEach((b) => { b.disabled = on || b.dataset.off === "1"; });
}
const run = (fn) => async () => {
  if (busy) return;
  busy = true;
  try { await fn(); } catch (e) { say(e.message + (e.needsStock ? " The keyboard stays in update mode: press \"Put the stock firmware back\" now (unplugged meanwhile? plug it back in first)." : e.nothingChanged ? " Nothing was changed." : ""), "bad"); }
  finally { busy = false; progress(false); render(); }
};

function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".exe,.bin";
    input.onchange = async () => resolve(input.files[0] ? { name: input.files[0].name, bytes: new Uint8Array(await input.files[0].arrayBuffer()) } : null);
    input.click();
  });
}

async function keepStock(dev) {
  const f = await pickFile();
  if (!f) return;
  const c = stockFromFile(f.bytes);
  if (!c.ok) throw new Error(c.errors[0]);
  let fit = imageFits(c, dev.vid, dev.pid);
  if (fit === "no") throw new Error(`This stock file is for ${c.ids.map((x) => `${hex4(x.vid)}:${hex4(x.pid)}`).join(", ")}, not this keyboard (${hex4(dev.vid)}:${hex4(dev.pid)}). Nothing was kept.`);
  const ov = await getOverlay();
  const r = ov ? await findRecipe(c.bytes, ov) : { sha256: "", recipe: null };
  if (fit === "unknown") {   // packed: the file still names its keyboard
    const ids = idsInFile(c.bytes);
    if (ids.length && !ids.some((x) => x.vid === dev.vid && x.pid === dev.pid)) throw new Error(`This stock file is for ${ids.map((x) => `${hex4(x.vid)}:${hex4(x.pid)}`).join(", ")}, not this keyboard (${hex4(dev.vid)}:${hex4(dev.pid)}). Nothing was kept.`);
    if (ids.length) fit = "recipe";
  }
  // A file Soul knows byte for byte (a recipe) says which keyboard it is for,
  // even when its USB descriptor is packed (MINI 60 HE MAX V1.52).
  if (fit === "unknown" && r.recipe) {
    if (r.recipe.vid !== dev.vid || !r.recipe.pids.includes(dev.pid)) throw new Error(`This stock file is ${r.recipe.name}, not this keyboard (${hex4(dev.vid)}:${hex4(dev.pid)}). Nothing was kept.`);
    fit = "recipe";
  }
  if (!r.recipe && ov) r.recipe = (await recipeOf(c.bytes, r.sha256, dev)).recipe;
  if (fit === "unknown" && !window.confirm("This file does not say which keyboard it is for. Is it the maker's file for exactly this keyboard and this version?")) return;
  const rec = { model: dev.model?.name || "", vid: dev.vid, pid: dev.pid, sha256: r.sha256, confirmed: fit === "unknown" || fit === "recipe", b64: b64(c.bytes) };
  try {
    const last = read(KEY);   // another keyboard's file stays: it may be that one's only way back
    if (last && !isFor(last, dev.vid, dev.pid)) localStorage.setItem(keyFor(last.vid, last.pid), localStorage.getItem(KEY));
    localStorage.setItem(KEY, JSON.stringify(rec));
  } catch { throw new Error("This PC's browser storage is full; the stock file was not kept. Make some room on this PC, then try again."); }
  let where = "";
  const dk = desktop();
  const name = `sonix-${hex4(dev.vid)}-${hex4(dev.pid)}-stock-${r.sha256.slice(0, 8)}.bin`;
  if (dk?.saveFirmware) where = await dk.saveFirmware("stock", name, c.bytes).catch(() => "");
  else { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([c.bytes])); a.download = name; a.click(); where = name; }
  say(`Stock file checked and kept${where ? ` (${where})` : ""}. ${r.recipe ? `Soul features are ready for it (${r.recipe.name}).` : "Soul can't add its features to this stock version, so only the way back is offered."}`, "ok");
}

// The update channel: WebHID (Windows) first, then WebUSB (Linux / macOS)
async function channel(dev) {
  const vid = dev.vid, pid = dev.pid, iface = dev.kind === "loader" ? LOADER.iface : ISP_IFACE;
  const pick = (list) => {
    if (dev.kind === "loader") return oneKeyboard(list.filter(isLoader), "in update mode");
    oneKeyboard(ispHids(list, vid, pid), "plugged in that look the same on USB");
    return pickIspHid(list, vid, pid);
  };
  let h = pick(await devices());
  if (!h && navigator.hid?.requestDevice) {
    try { await navigator.hid.requestDevice({ filters: [{ vendorId: vid, productId: pid }] }); } catch { /* closed */ }
    h = pick(await devices());
  }
  if (h) { if (!h.opened) await h.open(); return hidTransport(h); }
  if (navigator.usb?.requestDevice) {
    const u = await navigator.usb.requestDevice({ filters: [{ vendorId: vid, productId: pid }] });
    const t = usbTransport(u, iface); await t.open(); return t;
  }
  throw new Error("This program can't reach the keyboard's update channel. Close the maker's app and try again. Nothing was sent.");
}

// st: the kept stock file. For a keyboard it is always this keyboard's own; the
// chip's loader does not say which keyboard it is in, so the button names it
async function install(dev, soul, st) {
  if (!st) throw new Error("Keep the stock file first.");
  const t = await channel(dev);
  const opts = { stock: st.bytes, vid: st.vid, pid: st.pid, confirmUnknownModel: st.confirmed, onProgress: (p) => progress(true, p, soul ? "Installing Soul features" : "Putting the stock firmware back") };
  if (soul) {
    const ov = await getOverlay();
    if (!ov) throw new Error("The Soul overlay file is missing from this program.");
    const s = { qstop: [], qstopMs: +box.querySelector("#sxms").value || 40, multi: [], bypass: "esc" };
    if (box.querySelector("#sxad").checked) s.qstop.push(["a", "d"]);
    if (box.querySelector("#sxws").checked) s.qstop.push(["w", "s"]);
    const mk = box.querySelector("#sxmk").value;
    if (mk) s.multi.push([mk, +box.querySelector("#sxmn").value, +box.querySelector("#sxmg").value]);
    const { image, report } = await applyOverlay(st.bytes, ov, s, recipeFor ? [recipeFor] : []);
    progress(true, 0, "Installing Soul features");
    await installImage(t, image, opts);
    say(`Soul features are on (${report.changedBytes} bytes differ from your stock file; checksum matched). The maker's settings were reset to the file's defaults. Hold Esc while plugging in to switch the Soul features off until the next plug-in.`, "ok");
  } else {
    progress(true, 0, "Putting the stock firmware back");
    await putStockBack(t, st.bytes, opts);
    say("The stock firmware is back on (checksum matched).", "ok");
  }
}

let drawing = 0;
async function render() {
  if (!box) return;
  const my = ++drawing;
  const dev = found(await devices());
  if (my !== drawing || busy) return;   // a newer redraw, or a job that draws when it ends
  if (!dev) { box.innerHTML = ""; return; }
  const all = loadAll();
  const st = dev.kind === "loader" ? all[0] : all.find((x) => isFor(x, dev.vid, dev.pid));
  const backs = dev.kind === "loader" ? all : st ? [st] : [];
  const nameOf = (x) => x.model || `${hex4(x.vid)}:${hex4(x.pid)}`;
  const rec = st ? await recipeOf(st.bytes, st.sha256, st) : { recipe: null, why: "" };
  if (my !== drawing || busy) return;
  recipeFor = rec.recipe;
  const name = dev.kind === "loader" ? "Sonix keyboard in update mode (0C45:7210)" : dev.model.name;
  box.innerHTML = `<div class="card" id="sonixcard">
    <h3>${esc(name)}: Soul features, case shut <span class="tag">beta, not yet run on a real keyboard</span></h3>
    <p class="note">This chip's flash can't be read back. The way back is the maker's own stock file, so it is kept first. Settings you made in the maker's app go back to the file's defaults after any install: write them down first.</p>
    ${dev.kind === "loader" && backs.length > 1 ? '<p class="note">Update mode does not say which keyboard this is. Press the button with this keyboard\'s name.</p>' : ""}
    <p><b>1.</b> ${st ? `Stock file kept for ${esc(nameOf(st))} (SHA-256 ${esc(st.sha256.slice(0, 12))}...).` : "Keep the maker's stock file: its updater (.exe) or the stock .bin."} <button id="sxkeep" ${dev.kind === "loader" ? 'data-off="1"' : ""}>${st ? "Keep another" : "Choose the stock file"}</button></p>
    ${st && dev.kind === "keyboard" ? (recipeFor ? `<p><b>2.</b> Soul features for ${esc(recipeFor.name)}:${recipeFor.auto ? " Soul found its way in your stock file by itself, and every check passed. Not tried on a real one yet." : ""}</p>
      <p><label><input type="checkbox" id="sxad" checked> Quick Stop A/D</label> <label><input type="checkbox" id="sxws" checked> Quick Stop W/S</label>
      <label>tap <input id="sxms" type="number" min="1" max="150" value="40" style="width:4em"> ms</label></p>
      <p><label>Multi-tap key <select id="sxmk"><option value="">off</option>${["f", "e", "g", "space"].map((k) => `<option>${k}</option>`).join("")}</select></label>
      <label>presses <input id="sxmn" type="number" min="2" max="8" value="3" style="width:3em"></label> <label>gap <input id="sxmg" type="number" min="5" max="50" value="20" style="width:3em"> ms</label></p>
      <p><button class="primary" id="sxinstall">Install Soul features</button></p>`
      : `<p><b>2.</b> ${esc(rec.why || "Soul has no recipe for this stock version yet.")} The way back below still works.</p>`) : ""}
    ${backs.map((x, i) => `<p><b>${dev.kind === "loader" ? "" : "3. "}</b><button class="sxback" id="sxstock${i || ""}">Put the stock firmware back${dev.kind === "loader" ? ` (${esc(nameOf(x))})` : ""}</button></p>`).join("")}
    <div id="sonixprog" class="hidden"><div class="bar"><i></i></div><span></span></div>
    <p id="sonixmsg" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
  const q = (id) => box.querySelector(id);
  if (q("#sxkeep")) q("#sxkeep").onclick = run(() => keepStock(dev));
  if (q("#sxinstall")) q("#sxinstall").onclick = run(() => install(dev, true, st));
  backs.forEach((x, i) => { q(`#sxstock${i || ""}`).onclick = run(() => install(dev, false, x)); });
}

if (box && navigator.hid?.addEventListener) {
  navigator.hid.addEventListener("connect", () => { if (!busy) setTimeout(render, 300); });
  navigator.hid.addEventListener("disconnect", () => { if (!busy) setTimeout(render, 300); });
}
if (box) render();
export { render as renderSonix, SONIX_MODELS };
