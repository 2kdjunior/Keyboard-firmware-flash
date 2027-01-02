// "Open the case once" (beta, round 5): three boxes in <div id="opencasebox">
// for chips whose maker's updater can't take Soul, but whose own built-in
// loader can, once the case is open:
//   - WCH CH32V303/305/307: WCH's ROM loader (BOOT0 high at plug-in),
//     stock file first (the loader can't read the chip back);
//   - HPMicro HPM5300 (MelGeek, SparkLink XS117 boards): the ROM recovery
//     mode (BOOT pin at plug-in), the whole chip read twice first;
//   - Nuvoton M480 (Witmod M484 boards): a debug probe on the ICE pads, the
//     whole chip read twice first; or Nuvoton's own LDROM loader (stock
//     file first) on boards that have it.
// After Soul is on, the keyboard restarts as a Soul universal build and the
// page's own key finder takes over (ctx.connectSoul).
// Steps and checks: app/opencase.mjs, app/probe/m480.mjs, app/nuvoton.mjs.
// Built and checked against pretend chips only; not yet run on a keyboard.
import { kept, oneKeyboard } from "./safewrite.mjs";
import { checked } from "./soulparts.mjs";
import { WCH_ISP_USB, isWchIsp, webUsbIo } from "./wchisp.mjs";
import { HPM_FILTERS } from "./hpmisp.mjs";
import { flashNuvoton, hidIo, isIspLoader, checkStock as m480CheckStock, NUVOTON_VID, ISP_PIDS } from "./nuvoton.mjs";
import { M480ProbeSession, parseM480CopyName } from "./probe/m480.mjs";
import { PROBE_USB, twoProbes } from "./probe/transport.mjs";
import { ch32vLook, ch32vCheckStock, ch32vBindStock, ch32vUsbIds, parseWchStockName, ch32vInstall, ch32vRestore, hpmOpen, hpmBackup, hpmInstall, hpmCheckCopy, hpmRestore, HPM_SOUL, SOUL_VERSION } from "./opencase.mjs";

export const M480_SOUL = { id: "soul-m480", file: `firmware/m480/Soul-M480-v${SOUL_VERSION}.bin`, sha256: "7ce370f81a939693787983af1f88b7764f125e3e066e74ed9f1cf073b59cffb2" };
const KEY = { wch: "soulhe-opencase-wch-stock", hpm: "soulhe-opencase-hpm-copy", m480: "soulhe-opencase-m480-copy", nuvo: "soulhe-opencase-m480-stock" };
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const HPM_FILE = KEY.hpm + "-file";   // the copy saved last did not fit in this program: its file name. The one kept here is older
const HPM_SHAS = KEY.hpm + "-shas";   // other whole-chip copies kept by SHA-256, so a second keyboard does not wipe the first
const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && v.b64 ? { ...v, bytes: unb64(v.b64) } : v; } catch { return null; } };
const sha256 = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CSS = `
#opencasebox:empty { display:none; }
#opencasebox .ocwrap { display:flex; flex-direction:column; gap:12px; margin-top:12px; }
#opencasebox .card h4 .tag { font-size:12px; font-weight:500; color:var(--warn); }
#opencasebox .ocflow p { margin:6px 0; }
#opencasebox .ocflow b.n { display:inline-block; min-width:1.4em; }
#opencasebox ol, #opencasebox ul { margin:6px 0 0 18px; padding:0; }
#opencasebox li { margin:3px 0; }
#opencasebox .ocmsg.bad { color:#ffb0b0; } #opencasebox .ocmsg.ok { color:var(--ok); }
.dev.opencase { border-color:var(--warn-line); } .dev.opencase .st { color:var(--warn); }   /* catalogue cards with status "opencase" (devices.mjs) */
`;

const BOOT_HELP = (pin) => `<ol class="note">
  <li>Unplug the keyboard and open the case. Take the keycaps and the plate off only if the board is hidden under them.</li>
  <li>Find the main chip: the biggest square chip near the USB socket. Its maker's name is printed on it.</li>
  <li>Look for a pad or two pins marked <b>${pin}</b> near it, or a tiny button. Some boards have only unmarked pads: then don't guess.</li>
  <li>Not sure? Take a sharp photo of the whole board, both sides, and send it in before you go on. A wrong pad can damage the board.</li>
  <li>Hold the pad at 3.3 V (a wire through a 1 to 10 kΩ resistor from a pad marked 3V3) while you plug the cable in. Let go once the box below finds the chip.</li>
</ol>`;

let owner = 0;

// ctx: { connectSoul: () => wait for Soul and open the key finder, status(text, kind), desktop }
export function createOpenCaseUI(ctx = {}) {
  const host = document.getElementById("opencasebox");
  if (!host) return null;
  const me = ++owner;
  const desktop = () => ctx.desktop || window.soulDesktop || null;
  host.innerHTML = `<style>${CSS}</style><div class="ocwrap">${["wch", "hpm", "m480"].map((k) => `<div class="card" id="oc${k}"></div>`).join("")}</div>`;
  const S = { wch: { busy: false, msg: { text: "", kind: "" } }, hpm: { busy: false, msg: { text: "", kind: "" } }, m480: { busy: false, msg: { text: "", kind: "" } } };
  const $ = (k, sel) => host.querySelector(`#oc${k} ${sel}`);

  async function bundled(file) {
    const dk = desktop();
    const b = dk?.readBundled ? await dk.readBundled(file) : await fetch(file, { cache: "no-store" }).then((r) => (r.ok ? r.arrayBuffer() : null));
    return b ? new Uint8Array(b) : null;
  }
  function pickFile(accept = ".bin") {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = accept;
      input.onchange = async () => resolve(input.files[0] ? { name: input.files[0].name, bytes: new Uint8Array(await input.files[0].arrayBuffer()) } : null);
      input.click();
    });
  }
  async function saveFile(name, bytes) {
    const dk = desktop();
    if (dk?.saveFirmware) return dk.saveFirmware("stock", name, bytes).catch(() => "");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; a.click(); return name;
  }
  function keep(key, rec, bytes) {
    try { localStorage.setItem(key, JSON.stringify({ ...rec, b64: b64(bytes) })); return true; } catch { return false; }
  }
  function say(k, text, kind = "") { S[k].msg = { text, kind }; const m = $(k, ".ocmsg"); if (m) { m.textContent = text; m.className = "note ocmsg " + kind; } }
  function progress(k, on, frac = 0, text = "") {
    const p = $(k, ".ocprog");
    if (!p) return;
    p.classList.toggle("hidden", !on);
    p.querySelector("i").style.width = Math.round(frac * 100) + "%";
    p.querySelector("span").textContent = text;
    host.querySelectorAll(`#oc${k} button`).forEach((b) => { b.disabled = on; });
  }
  const run = (k, fn) => async () => {
    if (S[k].busy) return;
    S[k].busy = true;
    try { await fn(); } catch (e) { say(k, e.message, "bad"); }
    finally { S[k].busy = false; progress(k, false); draw[k](); }
  };
  const handOver = async (k, text) => {
    say(k, text, "ok");
    if (ctx.connectSoul) { await sleep(500); await ctx.connectSoul(); }
  };
  const shell = (k, title, line, button, help) => {
    const box = host.querySelector(`#oc${k}`);
    box.innerHTML = `<h4>${title} <span class="tag">beta: open the case once, not yet run on a real keyboard</span></h4>
      <p class="note">${line}</p>
      <div class="row"><button class="ocfind">${button}</button></div>
      <div class="ocflow"></div>
      <div class="ocprog hidden"><div class="bar"><i></i></div><span></span></div>
      <p class="note ocmsg ${S[k].msg.kind}">${esc(S[k].msg.text)}</p>
      ${help}`;
    return box;
  };

  //------------------------------------------------------------------ WCH
  const W = { dev: null, io: null, look: null };
  async function wchIo() {
    if (W.io && W.dev?.opened) return W.io;
    W.io = await webUsbIo(W.dev);
    return W.io;
  }
  async function wchLook() {
    W.io = null;
    W.look = await ch32vLook(await wchIo());
  }
  async function wchFind() {
    if (!navigator.usb) throw new Error("This window cannot reach USB devices. Use the Soul HE program, or Chrome / Edge.");
    let d = null;
    try { d = await navigator.usb.requestDevice({ filters: WCH_ISP_USB.map(({ vendorId, productId }) => ({ vendorId, productId })) }); } catch { /* closed */ }
    if (!d) return;
    W.dev = d;
    await wchLook();
  }
  const wchKey = (uid) => `${KEY.wch}-${uid}`;
  const wchStock = () => {
    if (!W.look) return null;
    const uid = W.look.config.uidText;
    const s = read(wchKey(uid)) || read(KEY.wch);
    return s && s.uid === uid ? s : null;
  };
  async function oneWch() {
    if (!navigator.usb?.getDevices) return;
    const list = (await navigator.usb.getDevices()).filter(isWchIsp);
    if (list.length > 1) throw new Error("Two keyboards are in WCH's loader. Unplug the other one, so it is clear which one is meant. Nothing was written.");
  }
  async function wchKeepStock() {
    const f = await pickFile();
    if (!f) return;
    const c = ch32vCheckStock(f.bytes, W.look.chip);
    if (!c.ok) throw new Error(`That file can't be the way back: ${c.errors[0]} Nothing was kept.`);
    const prev = wchStock();
    ch32vBindStock({ ...f, uid: W.look.config.uidText }, W.look.config, { previousIds: prev?.usbIds || null });
    const sha = await sha256(f.bytes);
    const usbIds = ch32vUsbIds(f.bytes);
    const rec = { uid: W.look.config.uidText, chip: W.look.chip.name, name: f.name, size: f.bytes.length, sha256: sha, usbIds, at: Date.now() };
    // The old one-slot copy may belong to another chip: move it under that chip ID before the slot goes
    const legacy = read(KEY.wch);
    if (legacy?.uid && legacy.uid !== rec.uid && legacy.bytes && !read(wchKey(legacy.uid))) {
      if (!keep(wchKey(legacy.uid), { uid: legacy.uid, chip: legacy.chip, name: legacy.name, size: legacy.size, sha256: legacy.sha256, usbIds: legacy.usbIds, at: legacy.at }, legacy.bytes))
        throw new Error("The stock file kept for another chip could not be moved to its own place. Nothing was kept for this chip.");
    }
    const inPc = keep(wchKey(rec.uid), rec, f.bytes);
    if (inPc && (!legacy?.uid || legacy.uid === rec.uid || read(wchKey(legacy.uid)))) {
      try { localStorage.removeItem(KEY.wch); } catch { /* old one-slot copy */ }
    }
    const name = `wch-${W.look.chip.name}-${rec.uid}-stock-${sha.slice(0, 8)}.bin`;
    const where = await saveFile(name, f.bytes);
    kept({ where, inProgram: inPc, desktop: !!desktop(), name });
    say("wch", `Stock file checked and kept for chip ID ${rec.uid}${usbIds.length ? `, USB ${usbIds.join(", ")}` : ""}${where ? ` (${where})` : ""}${inPc ? "" : " (on disk only: this PC's browser storage is full)"}: ${f.name}, ${f.bytes.length} bytes${c.warnings.length ? ". " + c.warnings[0] : ""}.`, "ok");
  }
  async function wchInstall() {
    await oneWch();
    const st = wchStock();
    if (!st) throw new Error("Load the maker's whole-chip stock file first.");
    if (st.sha256 && (await sha256(st.bytes)) !== st.sha256) throw new Error("The stock file kept in this program does not match its check number. Load it again. Nothing was written.");
    const { pick } = W.look;
    if (!window.confirm(`Install Soul CH32V ${SOUL_VERSION} (${pick.build.id}, ${pick.build.keys} keys)?\n\nThe chip's program is erased and Soul is written. The stock file you loaded (${st.name}) is the only way back: keep it safe. Nothing else on the chip changes.`)) return;
    progress("wch", true, 0, "Installing Soul CH32V");
    const r = await ch32vInstall(await wchIo(), {
      stock: st, loadBuild: (b) => bundled(b.file),
      progress: (f, t) => progress("wch", true, f, t || "Writing"),
      onRecord: async (rec) => { const dk = desktop(); if (dk?.saveInfo) await dk.saveInfo(`wch-${rec.uid}-way-back.json`, JSON.stringify(rec, null, 2)).catch(() => {}); },
    });
    W.dev = null; W.io = null; W.look = null;
    await handOver("wch", `Soul CH32V (${r.build.id}) is written and checked. Unplug the keyboard, take the wire off BOOT0, and plug it back in: Soul starts and the key finder opens on this page.`);
  }
  async function wchRestore() {
    await oneWch();
    let st = wchStock();
    const keptIds = st?.usbIds || null;
    if (st?.sha256 && (await sha256(st.bytes)) !== st.sha256) throw new Error("The stock file kept in this program does not match its check number. Load it again. Nothing was written.");
    if (!st) {
      const f = await pickFile();
      if (!f) return;
      const named = parseWchStockName(f.name);
      st = { name: f.name, bytes: f.bytes, uid: named?.uid, usbIds: keptIds };
      ch32vBindStock(st, W.look.config, { previousIds: keptIds, needUid: !!named });
    }
    const ids = ch32vUsbIds(st.bytes);
    if (!window.confirm(`Put the stock firmware back (${st.name})?\n\nChip ID ${W.look.config.uidText}${ids.length ? `, USB ${ids.join(", ")}` : ""}. The chip's program is erased and the stock file is written.`)) return;
    progress("wch", true, 0, "Writing the stock firmware");
    await ch32vRestore(await wchIo(), { stock: { ...st, usbIds: keptIds || st.usbIds }, progress: (f, t) => progress("wch", true, f, t || "Writing") });
    W.dev = null; W.io = null; W.look = null;
    say("wch", "The stock firmware is back on and checked. Unplug the keyboard, take the wire off BOOT0 and plug it back in.", "ok");
  }
  function drawWch() {
    if (me !== owner) return;
    shell("wch", "WCH CH32V keyboards", "Soul CH32V goes on through the chip's own loader. It can't read the chip back, so you need the maker's whole-chip stock file first.",
      "Find the chip in its loader…",
      `<details class="tuck"><summary>How to start the chip's loader (BOOT0)</summary>${BOOT_HELP("BOOT0 or BT0")}<p class="note">The chip then shows up as "WCH ISP" (USB 4348:55E0). Its loader is built into the chip, so this can't break it.</p></details>
      <details class="tuck"><summary>Where to get the whole-chip stock file</summary><p class="note">It must be a copy of the whole chip, from address 0. A maker's normal update file holds only the program behind the maker's own bootloader: Soul HE refuses it, because writing it here would leave the keyboard without that bootloader. A whole-chip copy comes from a WCH-LinkE probe read of a stock keyboard, or from the maker. No file, no install.</p></details>`);
    $("wch", ".ocfind").onclick = run("wch", wchFind);
    const L = W.look, flow = $("wch", ".ocflow");
    if (!L) return;
    const st = wchStock();
    const b = L.blockers[0] || (!L.pick.build ? L.pick.why : null);
    flow.innerHTML = `<p><b>${esc(L.chip.name)}</b> (${esc(L.chip.family)}, ${L.chip.kb} KB flash${L.pick.ramKB ? `, set to ${L.pick.ramKB} KB of RAM` : ""}), loader ${esc(L.config.btver)}, chip ID ${esc(L.config.uidText)}.</p>
      ${b ? `<p class="note ocmsg bad">${esc(b)}</p>` : `<p class="note">${esc(L.pick.why)}</p>
      <p><b class="n">1.</b> ${st ? `Stock file kept for this chip ID: ${esc(st.name)} (${st.size} bytes, ${esc(st.sha256.slice(0, 8))}${st.usbIds?.length ? `, USB ${esc(st.usbIds.join(", "))}` : ""}).` : "Load the maker's whole-chip stock file for this keyboard."} <button id="ocwchstock">${st ? "Load another" : "Load the stock file…"}</button></p>
      ${st ? `<p><b class="n">2.</b> <button class="primary" id="ocwchinstall">Install Soul CH32V ${SOUL_VERSION}</button></p>
      <p><b class="n">3.</b> Way back: <button id="ocwchback">Put the stock firmware back</button></p>` : ""}`}`;
    if ($("wch", "#ocwchstock")) $("wch", "#ocwchstock").onclick = run("wch", wchKeepStock);
    if ($("wch", "#ocwchinstall")) $("wch", "#ocwchinstall").onclick = run("wch", wchInstall);
    if ($("wch", "#ocwchback")) $("wch", "#ocwchback").onclick = run("wch", wchRestore);
  }

  //------------------------------------------------------------------ HPM
  const H = { dev: null, isp: null, backup: null };
  async function hpmFind() {
    if (!navigator.hid) throw new Error("This window cannot reach USB devices. Use the Soul HE program, or Chrome / Edge.");
    let list = [];
    try { list = await navigator.hid.requestDevice({ filters: HPM_FILTERS }); } catch { /* closed */ }
    if (!list?.length) return;
    if (H.isp) await H.isp.close().catch(() => {});
    H.dev = list[0]; H.isp = null; H.backup = null;
    say("hpm", "Found an HPM5300 in its recovery mode. Save the whole chip first.", "");
  }
  async function hpmIsp() { if (!H.isp) H.isp = await hpmOpen(H.dev); return H.isp; }
  async function hpmSave() {
    oneKeyboard((await navigator.hid.getDevices()).filter(isHpm), "in recovery mode");
    progress("hpm", true, 0, "Reading the whole chip (twice)");
    const backup = await hpmBackup(await hpmIsp(), { onProgress: (f) => progress("hpm", true, f, "Reading the whole chip (twice)") });
    const name = `hpm5300-whole-chip-${backup.sha256.slice(0, 8)}.bin`;
    const where = await saveFile(name, backup.flash);
    if (!backup.ok) { H.backup = backup; say("hpm", `Saved a copy (${where || name}), but Soul can't go on this chip: ${backup.refuse[0]}`, "bad"); return; }
    const rec = { sha256: backup.sha256, name, at: Date.now() };
    const bySha = keep(`${KEY.hpm}-${backup.sha256}`, rec, backup.flash);
    const latest = keep(KEY.hpm, rec, backup.flash);
    const inPc = bySha || latest;
    if (bySha) {
      try {
        const list = JSON.parse(localStorage.getItem(HPM_SHAS) || "[]").filter((s) => s !== backup.sha256);
        list.push(backup.sha256);
        while (list.length > 3) localStorage.removeItem(`${KEY.hpm}-${list.shift()}`);
        localStorage.setItem(HPM_SHAS, JSON.stringify(list));
      } catch { /* full: the latest copy is still under KEY.hpm */ }
    }
    kept({ where, inProgram: inPc, desktop: !!desktop(), name });   // throws: then there is nothing to install from
    try { inPc ? localStorage.removeItem(HPM_FILE) : localStorage.setItem(HPM_FILE, name); } catch { /* full: the question before a write still says it */ }
    H.backup = backup;
    say("hpm", `The whole chip (1 MB) was read twice, both reads match, and the copy is kept${where ? ` (${where})` : ""}${inPc ? "" : " (on disk only: this PC's browser storage is full)"}.`, "ok");
  }
  async function hpmGo() {
    oneKeyboard((await navigator.hid.getDevices()).filter(isHpm), "in recovery mode");
    if (!window.confirm(`Install Soul HPM ${SOUL_VERSION}?\n\nFirst one blank test sector checks that the chip erases before it writes. Then the whole 1 MB is written with Soul and read back. The copy you just saved puts the stock firmware back.`)) return;
    const soul = await checked(await bundled(HPM_SOUL.file), HPM_SOUL.sha256, HPM_SOUL.file);
    if (!soul) throw new Error("The Soul HPM file is missing from this program. Nothing was written.");
    progress("hpm", true, 0, "Installing Soul HPM");
    await hpmInstall(await hpmIsp(), soul, H.backup, { onProgress: (f) => progress("hpm", true, f, "Writing Soul HPM") });
    await handOver("hpm", "Soul HPM is written and read back. Unplug the keyboard, take the wire off the BOOT pin, and plug it back in: Soul starts and the key finder opens on this page.");
  }
  const isHpm = (x) => HPM_FILTERS.some((f) => f.vendorId === x.vendorId && f.productId === x.productId);
  // A kept copy that is not this chip's can be replaced from a file. A chip
  // that could not be read is not that: asking for a file would hide it.
  const hpmCopyRefused = (e) => /exactly 1 MB|Soul, not a saved stock copy|not a stock copy|another keyboard|another firmware than the copy/.test(e?.message || "");
  async function hpmKeptCopy(isp) {
    // While Soul is on, the chip check cannot tell two keyboards with the same
    // flash set-up block apart. Use a kept copy only when exactly one is kept
    // and that one still matches its check number and this chip.
    const recs = [];
    const add = (rec) => { if (rec?.bytes && !recs.some((x) => x.sha256 && rec.sha256 && x.sha256 === rec.sha256)) recs.push(rec); };
    add(read(KEY.hpm));
    let shas = [];
    try { shas = JSON.parse(localStorage.getItem(HPM_SHAS) || "[]"); } catch { /* none */ }
    for (const sha of shas) add(read(`${KEY.hpm}-${sha}`));
    if (recs.length !== 1) {
      if (recs.length > 1) throw new Error("More than one saved copy is kept. Pick the file that was read from this keyboard. Nothing was written.");
      return null;
    }
    const rec = recs[0];
    if (rec.sha256 && (await sha256(rec.bytes)) !== rec.sha256) return null;
    try { return await hpmCheckCopy(isp, rec.bytes); }
    catch (e) {
      if (!hpmCopyRefused(e)) throw e;
      // The kept copy is not this chip's. The file picker can still offer the right one.
      say("hpm", `${e.message} Pick the saved file instead.`);
      return null;
    }
  }
  async function hpmBack() {
    oneKeyboard((await navigator.hid.getDevices()).filter(isHpm), "in recovery mode");
    const isp = await hpmIsp();
    // Same session or later: the copy has to be this chip's, not another keyboard's
    let copy = null;
    if (H.backup?.ok) {
      try { copy = await hpmCheckCopy(isp, H.backup.flash); }
      catch (e) {
        if (!hpmCopyRefused(e)) throw e;
        say("hpm", `${e.message} Pick the saved file instead.`);
      }
    }
    if (!copy) {
      try { copy = await hpmKeptCopy(isp); }
      catch (e) {
        if (!/More than one saved copy is kept/.test(e.message)) throw e;
        say("hpm", e.message);
      }
      if (!copy) {
        let last = null;
        try { last = localStorage.getItem(HPM_FILE); } catch { /* none */ }
        if (last) say("hpm", `The copy saved last is only on disk. Pick the file ${last}.`);
        const f = await pickFile();
        if (!f) return;
        copy = await hpmCheckCopy(isp, f.bytes);
      }
    }
    if (!window.confirm("Put the saved copy back?\n\nOnly on the keyboard it was read from: the chip can't say which one it is in. The whole 1 MB is written and read back.")) return;
    progress("hpm", true, 0, "Putting the saved copy back");
    await hpmRestore(isp, copy, { onProgress: (f) => progress("hpm", true, f, "Writing the saved copy") });
    say("hpm", "The saved copy is back on and read back. Unplug the keyboard, take the wire off the BOOT pin, and plug it back in.", "ok");
  }
  function drawHpm() {
    if (me !== owner) return;
    shell("hpm", "HPMicro HPM5300 keyboards (MelGeek, SparkLink XS117)", "Soul HPM goes on through the chip's built-in recovery mode. The whole chip is read twice and kept first; a locked chip is left alone.",
      "Find the chip in recovery mode…",
      `<details class="tuck"><summary>How to start the recovery mode (BOOT pins)</summary>${BOOT_HELP("BOOT1, BT1 or PA03")}<p class="note">On the HPM5300 the recovery mode needs BOOT1 (PA03) high and BOOT0 (PA02) low at plug-in. It shows up as HPMicro recovery (USB 34B7:0005). It is built into the chip. If nothing shows up, the maker may have turned it off: then this route is closed.</p></details>
      <details class="tuck"><summary>What is checked before anything is written</summary><ul class="note"><li>Two full reads of the 1 MB flash must match.</li><li>A signed or encrypted stock firmware, or a flash that reads blank or all zeros, stops it.</li><li>One blank test sector must erase cleanly: otherwise neither Soul nor the copy could be written back.</li><li>After writing, everything is read back.</li></ul></details>`);
    $("hpm", ".ocfind").onclick = run("hpm", hpmFind);
    if (!H.dev) return;
    const keptCopy = read(KEY.hpm) || (() => { try { return JSON.parse(localStorage.getItem(HPM_SHAS) || "[]").length > 0; } catch { return false; } })();
    $("hpm", ".ocflow").innerHTML = `<p>HPM5300 in recovery mode.</p>
      <p><b class="n">1.</b> ${H.backup ? (H.backup.ok ? `Whole chip saved (${esc(H.backup.sha256.slice(0, 8))}).` : "Saved, but Soul can't go on this chip (above).") : "Save the whole chip."} <button id="ochpmsave">${H.backup ? "Save again" : "Save the whole chip"}</button></p>
      ${H.backup?.ok ? `<p><b class="n">2.</b> <button class="primary" id="ochpminstall">Install Soul HPM ${SOUL_VERSION}</button></p>` : ""}
      ${H.backup?.ok || keptCopy ? `<p><b class="n">3.</b> Way back: <button id="ochpmback">Put the saved copy back</button></p>` : `<p>Way back from Soul: <button id="ochpmback">Put a saved copy back…</button></p>`}`;
    $("hpm", "#ochpmsave").onclick = run("hpm", hpmSave);
    if ($("hpm", "#ochpminstall")) $("hpm", "#ochpminstall").onclick = run("hpm", hpmGo);
    $("hpm", "#ochpmback").onclick = run("hpm", hpmBack);
  }

  //------------------------------------------------------------------ M480
  const M = { probe: null, s: null, card: null, isp: null, ispInfo: null };
  async function m480Probe() {
    await oneProbe();
    let d = null;
    if (navigator.usb) { try { d = await navigator.usb.requestDevice({ filters: PROBE_USB }); } catch { /* closed */ } }
    if (!d && navigator.hid) { try { d = (await navigator.hid.requestDevice({ filters: PROBE_USB }))?.[0] || null; } catch { /* closed */ } }
    if (!d) return;
    if (M.s) await M.s.close().catch(() => {});
    M.probe = d; M.s = new M480ProbeSession(d); M.card = null;
    await M.s.open();
    progress("m480", true, 0.5, "Asking the chip who it is (reads only)");
    M.card = await M.s.identify();
    say("m480", M.card.verdictText, M.card.verdict === "soul" ? "" : M.card.verdict === "backup" ? "" : "bad");
  }
  const m480Kept = () => {
    if (!M.card) return null;
    const c = read(`${KEY.m480}-${M.card.uid}`) || read(KEY.m480);
    return c && c.uid === M.card.uid ? c : null;
  };
  async function oneProbe() {
    const usb = navigator.usb?.getDevices ? (await navigator.usb.getDevices()).filter((d) => PROBE_USB.some((p) => p.vendorId === d.vendorId && p.productId === d.productId)) : [];
    const hid = navigator.hid?.getDevices ? (await navigator.hid.getDevices()).filter((d) => /CMSIS-DAP/i.test(d.productName || "") || PROBE_USB.some((p) => p.vendorId === d.vendorId && p.productId === d.productId)) : [];
    if (twoProbes(usb, hid)) throw new Error("Two debug probes are connected. Unplug the other one, so it is clear which keyboard is meant. Nothing was written.");
  }
  async function m480Save() {
    await oneProbe();
    progress("m480", true, 0, "Saving the whole chip");
    const copy = await M.s.save((f, t) => progress("m480", true, f, t));
    const where = await saveFile(copy.name, copy.bytes);
    const rec = { uid: copy.uid, name: copy.name, part: copy.part, sha256: copy.sha, config0: copy.config0, config1: copy.config1, at: Date.now() };
    const inPc = keep(`${KEY.m480}-${copy.uid}`, rec, copy.bytes) || keep(KEY.m480, rec, copy.bytes);
    try { kept({ where, inProgram: inPc, desktop: !!desktop(), name: copy.name }); } catch (e) { M.s.copy = null; throw e; }
    const dk = desktop();
    if (dk?.saveFirmware) await dk.saveFirmware("stock", copy.name.replace(/\.bin$/, "-ldrom.bin"), copy.ldrom).catch(() => {});
    say("m480", `The whole chip (${copy.apromKB} KB) was read twice, both reads match, and the copy is kept${where ? ` (${where})` : ""}${inPc ? "" : " (on disk only: this PC's browser storage is full)"}.`, "ok");
  }
  async function m480Go() {
    await oneProbe();
    if (!window.confirm(`Install Soul M480 ${SOUL_VERSION}?\n\nThe first 256 KB of the chip's program memory are erased and Soul is written and read back. The LDROM and the chip's settings words are not touched. The copy you just saved puts the stock firmware back.`)) return;
    const soul = await checked(await bundled(M480_SOUL.file), M480_SOUL.sha256, M480_SOUL.file);
    if (!soul) throw new Error("The Soul M480 file is missing from this program. Nothing was written.");
    progress("m480", true, 0, "Installing Soul M480");
    await M.s.install(soul, (f, t) => progress("m480", true, f, t));
    await handOver("m480", "Soul M480 is written and read back, and the chip restarted. Keep the keyboard plugged in by its own cable (the probe can stay): Soul starts and the key finder opens on this page.");
  }
  async function m480Back() {
    await oneProbe();
    let copy = m480Kept();
    if (copy?.sha256 && (await sha256(copy.bytes)) !== copy.sha256) {
      say("m480", "The copy kept in this program does not match its check number. Pick the saved file instead.");
      copy = null;
    }
    if (!copy) {
      const f = await pickFile();
      if (!f) return;
      const n = parseM480CopyName(f.name);
      if (!n) throw new Error("That file's name does not say which chip it came from (m480-<chip ID>-...). Only copies this program saved can go back.");
      copy = { uid: n.uid, name: f.name, bytes: f.bytes };
    }
    if (!window.confirm(`Put the saved copy back (${copy.name})?\n\nThe whole program memory is erased, written and read back.`)) return;
    progress("m480", true, 0, "Putting the saved copy back");
    await M.s.restore(copy, (f, t) => progress("m480", true, f, t));
    say("m480", "The saved copy is back on and read back, and the chip restarted with its stock firmware.", "ok");
  }
  // Nuvoton's own loader (LDROM ISP-HID), on boards that have it
  async function nuvoFind() {
    let list = [];
    try { list = await navigator.hid.requestDevice({ filters: ISP_PIDS.map((productId) => ({ vendorId: NUVOTON_VID, productId })) }); } catch { /* closed */ }
    if (!list?.length) return;
    M.isp = list[0];
    if (!M.isp.opened) await M.isp.open();
    say("m480", "Found Nuvoton's loader. Load the maker's stock file first: this loader can't read the chip back.", "");
  }
  async function nuvoStock() {
    const f = await pickFile();
    if (!f) return;
    const c = m480CheckStock(f.bytes);
    if (!c.ok) throw new Error(`That file can't be the way back: ${c.errors[0]} Nothing was kept.`);
    const prev = read(KEY.nuvo);
    if (prev?.identity && c.identity && prev.identity !== c.identity) throw new Error(`That stock file is for another keyboard (${c.identity}). The file kept here is ${prev.identity}. Nothing was kept.`);
    const sha = await sha256(f.bytes);
    const where = await saveFile(`m480-loader-stock-${sha.slice(0, 8)}.bin`, f.bytes);
    // only this one is read when something is written: an older one would go on in its place
    if (!keep(KEY.nuvo, { name: f.name, size: f.bytes.length, sha256: sha, identity: c.identity, at: Date.now() }, f.bytes))
      throw new Error("There was no room to keep this stock file in the program, so it can't be used yet. Nothing was written. Make some room and load it again.");
    say("m480", `Stock file checked and kept${where ? ` (${where})` : ""}${c.identity ? `: ${c.identity}` : ""}.`, "ok");
  }
  async function nuvoWrite(which) {
    const st = read(KEY.nuvo);
    if (!st) throw new Error("Load the maker's stock file first.");
    if (st.sha256 && (await sha256(st.bytes)) !== st.sha256) throw new Error("The stock file kept in this program does not match its check number. Load it again. Nothing was written.");
    oneKeyboard((await navigator.hid.getDevices()).filter(isIspLoader), "in Nuvoton's loader");
    const soul = await checked(await bundled(M480_SOUL.file), M480_SOUL.sha256, M480_SOUL.file);
    if (!soul) throw new Error("The Soul M480 file is missing from this program. Nothing was written.");
    if (!window.confirm(which === "soul" ? `Install Soul M480 ${SOUL_VERSION} through Nuvoton's loader?\n\nThe kept stock file (${st.name}) is the only way back.` : `Put the stock file (${st.name}) back through Nuvoton's loader?`)) return;
    progress("m480", true, 0, which === "soul" ? "Installing Soul M480" : "Writing the stock file");
    const r = await flashNuvoton(hidIo(M.isp), { stock: st.bytes, soul, which, progress: (f) => progress("m480", true, f, "Writing") });
    if (!r.ok) throw new Error(r.errors[0]);
    M.isp = null;
    if (which === "soul") await handOver("m480", "Soul M480 is written; the loader checked it and restarted the chip. Soul starts and the key finder opens on this page.");
    else say("m480", "The stock file is back on (the loader checked it) and the chip restarted.", "ok");
  }
  function drawM480() {
    if (me !== owner) return;
    shell("m480", "Nuvoton M480 keyboards (Witmod M484: IROK, E-YOOSO, AJAZZ AK820 MAX HE 8K)", "Soul M480 goes on through a debug probe on the chip's ICE pads, after the whole chip is read twice and kept. A locked chip is left alone.",
      "Connect the debug probe…",
      `<details class="tuck"><summary>How to wire the probe (ICE pads)</summary><p class="note">Any CMSIS-DAP probe works (a Raspberry Pi Debug Probe, or a Pico with the free debugprobe firmware; see "Any keyboard: debug probe" below for what to buy). Find the pads near the chip marked ICE_DAT, ICE_CLK (or DAT, CLK) and GND. Not sure which pads they are? Send a sharp photo of the board first.</p>
        <div class="note" style="font-family:var(--mono);white-space:pre">Probe            Keyboard
GND   ─────────  GND
SWDIO ─────────  ICE_DAT
SWCLK ─────────  ICE_CLK</div><p class="note">Keep the keyboard plugged in by its own cable. Nothing needs holding: the probe stops the chip itself.</p></details>
      <details class="tuck"><summary>Nuvoton's own loader instead (some boards only)</summary><p class="note">If the board starts Nuvoton's loader (USB 0416:3F00), Soul M480 can go on there too. That loader can't read the chip back, so the maker's stock file comes first, and a locked chip is refused.</p>
        <div class="row"><button id="ocnuvofind">Find Nuvoton's loader…</button>${M.isp ? ` <button id="ocnuvostock">Load the stock file…</button>${read(KEY.nuvo) ? ` <button id="ocnuvoinstall">Install Soul M480</button> <button id="ocnuvoback">Put the stock file back</button>` : ""}` : ""}</div></details>`);
    $("m480", ".ocfind").onclick = run("m480", m480Probe);
    $("m480", "#ocnuvofind").onclick = run("m480", nuvoFind);
    if ($("m480", "#ocnuvostock")) $("m480", "#ocnuvostock").onclick = run("m480", nuvoStock);
    if ($("m480", "#ocnuvoinstall")) $("m480", "#ocnuvoinstall").onclick = run("m480", () => nuvoWrite("soul"));
    if ($("m480", "#ocnuvoback")) $("m480", "#ocnuvoback").onclick = run("m480", () => nuvoWrite("stock"));
    if (M.isp) $("m480", "details:last-of-type").open = true;
    const c = M.card;
    if (!c) return;
    const copy = M.s?.copy && M.s.copy.uid === c.uid ? M.s.copy : null;
    const kept = m480Kept();
    const can = c.verdict === "soul" || c.verdict === "backup";
    $("m480", ".ocflow").innerHTML = `<p>${c.part ? `<b>${esc(c.part)}</b>, ${c.apromKB} KB, chip ID ${esc(c.uid)}, ${esc(c.lockText)}.` : esc(c.verdictText)}</p>
      ${can ? `<p><b class="n">1.</b> ${copy ? `Whole chip saved (${esc(copy.sha.slice(0, 8))}).` : "Save the whole chip."} <button id="ocm480save">${copy ? "Save again" : "Save the whole chip"}</button></p>
      ${copy && c.verdict === "soul" ? `<p><b class="n">2.</b> <button class="primary" id="ocm480install">Install Soul M480 ${SOUL_VERSION}</button></p>` : ""}
      <p><b class="n">3.</b> Way back: <button id="ocm480back">${kept ? "Put the saved copy back" : "Put a saved copy back…"}</button></p>` : ""}`;
    if ($("m480", "#ocm480save")) $("m480", "#ocm480save").onclick = run("m480", m480Save);
    if ($("m480", "#ocm480install")) $("m480", "#ocm480install").onclick = run("m480", m480Go);
    if ($("m480", "#ocm480back")) $("m480", "#ocm480back").onclick = run("m480", m480Back);
  }

  const draw = { wch: drawWch, hpm: drawHpm, m480: drawM480 };
  // A chip already in its loader (allowed before): pick it up
  async function notice() {
    if (me !== owner) return;
    try {
      if (!W.dev && !S.wch.busy && navigator.usb?.getDevices) {
        const d = (await navigator.usb.getDevices()).find(isWchIsp);
        if (d) { W.dev = d; await wchLook().catch((e) => say("wch", e.message, "bad")); drawWch(); }
      }
      if (!H.dev && !S.hpm.busy && navigator.hid?.getDevices) {
        const d = (await navigator.hid.getDevices()).find(isHpm);
        if (d) { H.dev = d; H.isp = null; H.backup = null; drawHpm(); }
      }
      if (!M.isp && !S.m480.busy && navigator.hid?.getDevices) {
        const d = (await navigator.hid.getDevices()).find(isIspLoader);
        if (d) { M.isp = d; if (!d.opened) await d.open().catch(() => {}); drawM480(); }
      }
    } catch { /* nothing to pick up */ }
  }
  const gone = (e) => {
    const d = e?.device;
    if (!d) return;
    if (d === W.dev && !S.wch.busy) { W.dev = null; W.io = null; W.look = null; drawWch(); }
    if (d === H.dev && !S.hpm.busy) { H.dev = null; H.isp = null; H.backup = null; drawHpm(); }
    if (d === M.isp && !S.m480.busy) { M.isp = null; drawM480(); }
  };
  navigator.usb?.addEventListener?.("connect", () => setTimeout(notice, 300));
  navigator.usb?.addEventListener?.("disconnect", gone);
  navigator.hid?.addEventListener?.("connect", () => setTimeout(notice, 300));
  navigator.hid?.addEventListener?.("disconnect", gone);
  drawWch(); drawHpm(); drawM480();
  notice();
  return { draw, notice, state: { W, H, M } };
}
