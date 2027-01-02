// SparkLink XS117 keyboards (Everglide AE64 Pro, Everglide SU75 Pro V1 board):
// Soul HPM through SparkLink's own loader, case shut, in its own box
// (<div id="sparklinkbox"> on the home page). Protocol, checks and limits:
// app/sparklink.mjs and docs/SPARKLINK.md.
//
// Order, always:
//  1. Keep the stock file (the maker's SparkLink .bin for this board): the
//     loader can't send the firmware back, so it is checked and saved first.
//  2. Install Soul (soul-hpm-sparklink.bin): the stock firmware copies itself
//     to the loader's backup bank, then Soul is written and checked.
//  3. Way back: Soul's Update mode, then Put the stock firmware back (the
//     kept file), or the backup copy once Soul has read and checked it.
// Not yet run on a real keyboard.
import {
  SPARKLINK_MODELS, sparklinkModel, isUpdateChannel, hidIo, deviceInfo, checkStock, checkSoul, installSoul, restoreStock,
  restoreBackup, checkBackupBank, plan, USAGE, RUN,
} from "./sparklink.mjs";
import { oneKeyboard } from "./safewrite.mjs";
import { checked } from "./soulparts.mjs";

const KEY = "soulhe-sparklink-stock";     // { model, vid, pid, board, sha256, knownVersion, b64 }
const BACKUP = "soulhe-sparklink-backup"; // { board, size, crc, isStock, sameAsStock, at }
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const hex = (n, w = 4) => (n >>> 0).toString(16).toUpperCase().padStart(w, "0");
const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && v.b64 ? { ...v, bytes: unb64(v.b64) } : v; } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One box per page: a later createSparkLinkUI() takes it over (tests use that)
let owner = 0;

// ctx: { kb: () => Soul Keyboard | null, vendor: () => Soul's updater vendor
// (16 = SparkLink) | 0, status(text, kind), desktop }
export const SOUL_BUILT_IN = { file: "firmware/hpm/Soul-HPM-SparkLink-v1.22.0.bin", name: "Soul HPM (SparkLink) 1.22.0", sha256: "81d03446a37f5b8b9cb3563b95507c64f989f3c8f407ec8e39eb5f991338d6d4" };

export function createSparkLinkUI(ctx = {}) {
  const box = document.getElementById("sparklinkbox");
  const me = ++owner;
  let busy = false, msg = { text: "", kind: "" }, soulFile = null;

  async function devices() { try { return navigator.hid ? await navigator.hid.getDevices() : []; } catch { return []; } }
  const offered = (m) => m && m.offered;
  // The keyboard's update channel (usage page 0xFFB0). { dev: null } when only
  // its other collections were granted: the box then asks for the channel.
  async function found() {
    let other = null;
    for (const d of await devices()) {
      const m = sparklinkModel(d.vendorId, d.productId);
      if (!offered(m)) continue;
      if (isUpdateChannel(d)) return { dev: d, model: m, vid: d.vendorId, pid: d.productId };
      other = other || { dev: null, model: m, vid: d.vendorId, pid: d.productId };
    }
    return other;
  }
  async function open(d) { if (!d.opened) await d.open(); return hidIo(d); }
  async function ask(vid, pid) {
    try { await navigator.hid.requestDevice({ filters: [{ vendorId: vid, productId: pid, usagePage: USAGE.page }] }); } catch { /* closed */ }
    return found();
  }

  // The same model twice looks the same on USB, in its loader too
  const alone = async (k) => oneKeyboard((await devices()).filter((d) => d.vendorId === k.vid && d.productId === k.pid && isUpdateChannel(d)), "plugged in that look the same on USB");

  // After 08 01 the keyboard comes back as its loader (same IDs, run mode 255)
  async function reconnect({ info }) {
    const want = (d) => d.vendorId === cur.vid && d.productId === cur.pid && isUpdateChannel(d);
    for (let t = 0; t < 30; t++) {
      await sleep(t ? 500 : 3000);
      for (const d of (await devices()).filter(want)) {
        try { const io = await open(d); const i = await deviceInfo(io); if (i.runMode === RUN.LOADER && i.board === info.board) return io; } catch { /* not ready */ }
      }
    }
    throw new Error("The keyboard did not come back in its SparkLink loader. Unplug it and plug it back in: the loader then puts the stock firmware back by itself (its backup copy). Nothing of Soul was written.");
  }
  let cur = null;

  function say(text, kind = "") { msg = { text, kind }; const m = box?.querySelector("#slmsg"); if (m) { m.textContent = text; m.className = "note " + kind; } }
  function progress(on, frac = 0, text = "") {
    const p = box?.querySelector("#slprog");
    if (!p) return;
    p.classList.toggle("hidden", !on);
    p.querySelector("i").style.width = Math.round(frac * 100) + "%";
    p.querySelector("span").textContent = text;
    box.querySelectorAll("button").forEach((b) => { b.disabled = on; });
  }
  const run = (fn) => async () => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { say(e.message + (e.needsStock ? " If the keyboard does not start: unplug it and plug it back in (the loader restores its backup copy), or press \"Put the stock firmware back\" while it is in its loader." : ""), "bad"); }
    finally { busy = false; progress(false); render(); }
  };
  function pickFile(accept = ".bin") {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = accept;
      input.onchange = async () => resolve(input.files[0] ? { name: input.files[0].name, bytes: new Uint8Array(await input.files[0].arrayBuffer()) } : null);
      input.click();
    });
  }
  async function saveFile(name, bytes) {
    const dk = ctx.desktop || window.soulDesktop;
    if (dk?.saveFirmware) return dk.saveFirmware("stock", name, bytes).catch(() => "");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; a.click(); return name;
  }
  async function keep(rec, bytes) {
    try { localStorage.setItem(KEY, JSON.stringify({ ...rec, b64: b64(bytes) })); } catch { throw new Error("This PC's browser storage is full; the stock file was not kept. Make some room on this PC, then try again."); }
    return saveFile(`sparklink-${hex(rec.vid)}-${hex(rec.pid)}-board-${hex(rec.board, 8)}-stock-${rec.sha256.slice(0, 8)}.bin`, bytes);
  }

  async function keepStock(k) {
    const info = await deviceInfo(await open(k.dev));
    if (info.inLoader) throw new Error("The keyboard is in its loader; keep the stock file while its normal firmware runs.");
    const f = await pickFile();
    if (!f) return;
    const st = await checkStock(f.bytes, { board: info.board, model: k.model });
    if (!st.ok) throw new Error(st.errors[0] + " Nothing was kept.");
    if (!st.knownVersion && !window.confirm(`Soul does not know this file by its checksum. Is it SparkLink's own firmware file for this ${k.model.name} (board ${hex(info.board, 8)}), from the maker's updater or download page?`)) return;
    const where = await keep({ model: k.model.name, vid: k.vid, pid: k.pid, board: info.board, sha256: st.sha256, knownVersion: st.knownVersion, confirmed: !st.knownVersion }, st.bytes);
    say(`Stock file checked and kept${where ? ` (${where})` : ""}: board ${hex(info.board, 8)}, ${st.size} bytes${st.knownVersion ? `, SparkLink's v${st.knownVersion}` : ""}.`, "ok");
  }

  async function chooseSoul(k) {
    const st = read(KEY);
    const f = await pickFile();
    if (!f) return;
    const s = checkSoul(f.bytes, st?.board ?? null);
    if (!s.ok) throw new Error(s.errors[0]);
    soulFile = { name: f.name, bytes: f.bytes };
    const info = await deviceInfo(await open(k.dev));
    const lines = plan({ model: k.model, info, stock: await checkStock(st.bytes, { board: info.board, model: k.model }), soul: s });
    say(lines.join(" "), "");
  }

  // 2.24: the program carries the Soul build, so no file has to be found
  async function builtInSoul(st) {
    const dk = ctx.desktop || window.soulDesktop;
    const bytes = await checked(dk?.readBundled ? await dk.readBundled(SOUL_BUILT_IN.file) : new Uint8Array(await (await fetch(SOUL_BUILT_IN.file)).arrayBuffer()), SOUL_BUILT_IN.sha256, SOUL_BUILT_IN.file);
    const s = checkSoul(bytes, st?.board ?? null);
    if (!s.ok) throw new Error(s.errors[0]);
    return { name: SOUL_BUILT_IN.name, bytes };
  }

  async function install(k) {
    const st = read(KEY);
    if (!st) throw new Error("Keep the stock file first.");
    if (!soulFile) soulFile = await builtInSoul(st);
    await alone(k);
    cur = k;
    progress(true, 0, "Installing Soul");
    const r = await installSoul(await open(k.dev), {
      soul: soulFile.bytes, stock: st.bytes, vid: k.vid, pid: k.pid, confirmUnknownStock: !!st.confirmed, reconnect,
      saveWayBack: async ({ stock, info }) => { if (info.board !== st.board) throw new Error("The kept stock file is for another board. Nothing was changed."); await keep({ ...st, b64: undefined }, stock); },
      progress: (p) => progress(true, p, "Writing Soul"),
    });
    try { localStorage.removeItem(BACKUP); } catch { /* */ }
    say(`Soul is written (${r.size} bytes, ${r.chunks} pieces) and the loader accepted it. Its first three starts are on probation: if Soul does not come up, the loader puts the stock firmware back by itself. Then connect Soul and press "Check the backup copy".`, "ok");
  }

  async function putStockBack(k) {
    const st = read(KEY);
    if (!st) throw new Error("No stock file is kept on this PC.");
    await alone(k);
    cur = k;
    progress(true, 0, "Putting the stock firmware back");
    await restoreStock(await open(k.dev), { stock: st.bytes, vid: k.vid, pid: k.pid, progress: (p) => progress(true, p, "Writing the stock firmware") });
    say("The stock firmware is back on (the loader checked it).", "ok");
  }

  async function useBackup(k) {
    const b = read(BACKUP);
    if (!b?.ok) throw new Error("The backup copy was not checked. Use the stock file.");
    await alone(k);
    await restoreBackup(await open(k.dev), { backup: b });
    say("The loader restarts and copies its backup (the stock firmware) back.", "ok");
  }

  // Soul running: read the loader's backup bank through Soul and keep it
  async function checkBackup() {
    const kb = ctx.kb?.();
    if (!kb) throw new Error("Connect Soul first.");
    const st = read(KEY);
    progress(true, 0, "Reading the backup copy");
    const r = await checkBackupBank(async (addr, n) => {
      const a = await kb.cmd(0xe4, addr & 255, (addr >> 8) & 255, (addr >> 16) & 255, addr >>> 24, n);
      if (!a || a[0] !== 0xe4) throw new Error("Soul would not read its flash.");
      return a.slice(1, 1 + n);
    }, { stock: st?.bytes || null, progress: (p) => progress(true, p, "Reading the backup copy") });
    if (!r.ok) throw new Error(r.errors[0]);
    try { localStorage.setItem(BACKUP, JSON.stringify({ ok: r.ok, board: r.board, size: r.size, crc: r.crc, isStock: r.isStock, sameAsStock: r.sameAsStock, at: Date.now() })); } catch { /* */ }
    const where = await saveFile(`sparklink-board-${hex(r.board, 8)}-backup-bank.bin`, r.container);
    say(`The loader's backup copy is ${r.isSoul ? "Soul (not a way back!)" : r.sameAsStock ? "your kept stock file, byte for byte" : "a valid firmware for this board"} (${r.size} bytes, CRC ${hex(r.crc, 8)}); a copy was saved${where ? ` (${where})` : ""}.`, r.isStock ? "ok" : "bad");
  }

  async function soulUpdateMode() {
    const kb = ctx.kb?.();
    if (!kb) throw new Error("Connect Soul first.");
    await kb.cmd(2).catch(() => {});   // COMMAND_BOOTLOADER: Soul marks the bank and restarts into SparkLink's loader
    say("Soul restarted into SparkLink's loader. Put the stock firmware back, or install a new Soul.", "ok");
  }

  // The last redraw counts: an older one that still waits for the keyboard
  // would draw what is no longer so, or over a job's progress
  let drawing = 0;
  async function render() {
    if (!box || me !== owner) return;
    const my = ++drawing;
    const k = await found();
    let mode = null;
    if (k?.dev) { try { mode = (await deviceInfo(await open(k.dev))).runMode; } catch { mode = null; } }
    if (my !== drawing || busy || me !== owner) return;
    const soulHere = ctx.kb?.() && ctx.vendor?.() === 16;
    if (!k && !soulHere) { box.innerHTML = ""; return; }
    const st = read(KEY), bk = read(BACKUP);
    const name = k ? k.model.name : "Soul (SparkLink XS117 board)";
    const where = mode === RUN.LOADER ? " (in its SparkLink loader)" : "";
    box.innerHTML = `<div class="card" id="sparklinkcard">
      <h3>${esc(name + where)}: Soul HPM, case shut <span class="tag">beta, not yet run on a real keyboard</span></h3>
      <p class="note">SparkLink's loader can't send the firmware back, so the maker's stock file for this board is kept first. The loader itself is never written; if Soul does not start, unplugging and plugging back in brings the stock firmware back from the loader's backup copy.</p>
      ${k && !k.dev ? '<p><button id="slallow">Allow its update channel</button></p>' : ""}
      ${k && mode === RUN.APP ? `<p><b>1.</b> ${st && st.vid === k.vid && st.pid === k.pid ? `Stock file kept (board ${hex(st.board, 8)}${st.knownVersion ? `, v${esc(st.knownVersion)}` : ""}).` : "Keep the maker's stock file (SparkLink .bin for this keyboard)."} <button id="slkeep">${st ? "Keep another" : "Choose the stock file"}</button></p>
        ${st ? `<p><b>2.</b> ${soulFile ? `Soul file: ${esc(soulFile.name)}.` : `${esc(SOUL_BUILT_IN.name)} (built in).`} <button class="primary" id="slinstall">Install Soul</button> <button id="slsoul">${soulFile ? "Choose another" : "Use another Soul file"}</button></p>` : ""}` : ""}
      ${k && mode === RUN.LOADER ? `<p>${st ? '<button id="slstock">Put the stock firmware back</button>' : "No stock file is kept on this PC: unplug and plug the keyboard back in (the loader restores its backup copy), or keep the stock file on the PC that has it."} ${bk?.ok && bk.isStock ? '<button id="slbackup">Use the backup copy (no file)</button>' : ""}</p>` : ""}
      ${soulHere ? `<p>Soul is running. <button id="slcheck">Check the backup copy</button> <button id="slupdate">Update mode (SparkLink loader)</button></p>` : ""}
      <div id="slprog" class="hidden"><div class="bar"><i></i></div><span></span></div>
      <p id="slmsg" class="note ${msg.kind}">${esc(msg.text)}</p></div>`;
    const q = (id) => box.querySelector(id);
    if (q("#slallow")) q("#slallow").onclick = run(() => ask(k.vid, k.pid));
    if (q("#slkeep")) q("#slkeep").onclick = run(() => keepStock(k));
    if (q("#slsoul")) q("#slsoul").onclick = run(() => chooseSoul(k));
    if (q("#slinstall")) q("#slinstall").onclick = run(() => install(k));
    if (q("#slstock")) q("#slstock").onclick = run(() => putStockBack(k));
    if (q("#slbackup")) q("#slbackup").onclick = run(() => useBackup(k));
    if (q("#slcheck")) q("#slcheck").onclick = run(() => checkBackup());
    if (q("#slupdate")) q("#slupdate").onclick = run(() => soulUpdateMode());
  }

  if (box && navigator.hid?.addEventListener) {
    navigator.hid.addEventListener("connect", () => { if (!busy) setTimeout(render, 400); });
    navigator.hid.addEventListener("disconnect", () => { if (!busy) setTimeout(render, 400); });
  }
  // Soul connects through the page's own Connect, not a HID event here
  let soulSeen = false;
  if (box) setInterval(() => {
    const now = !!(ctx.kb?.() && ctx.vendor?.() === 16);
    if (now !== soulSeen && !busy) { soulSeen = now; render(); }
  }, 1500);
  if (box) render();
  return { render, ask, models: SPARKLINK_MODELS };
}
