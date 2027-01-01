// Soul on a Wooting 80HE or 60HE+ with no case opening (app/wooting.mjs): its card
// on the home page, in <div id="wootingbox">. Self-contained: importing this
// module mounts it, and it draws itself again when a keyboard is plugged in
// or out, or when Check again is pressed.
//
// Order, as with the other makers' updaters (app/casefreeui.mjs):
//  1. Save first. Wooting's bootloader and stock program do not hand flash
//     back, so the stock firmware itself cannot be copied. What is saved is
//     what the keyboard reports about itself (stock version, serial fields,
//     device settings) in Documents\Soul HE\keyboard-info, and the way back
//     is agreed to: Wootility's own update re-downloads the stock firmware,
//     and the Pause + Right arrow combination at plug-in always reaches
//     Wooting's update mode. Install stays locked until this is done.
//  2. Install Soul through Wooting's own factory bootloader: only the program
//     area from 0x08008000 is written, never the bootloader below it; the
//     bootloader's block count and CRC-24 must match the file before the new
//     firmware is allowed to start.
//  3. Back to stock: Wootility (instructions on the card). While Soul runs,
//     its card ("Soul on your ...", found by Soul's USB product name) has
//     "Put it in Wooting's update mode": Soul's own update-mode command
//     (libhmk COMMAND_BOOTLOADER, the same as the main program's button),
//     which makes Soul write Wooting's one-start update-mode value and
//     restart into the factory bootloader.
import {
  WOOTING_VID, CONFIG_PAGE, BOOT_PAGE, MODELS, GAPS, baseOf, isUpdateMode, modelOf, bootPidOf, blockingGaps,
  checkImage, parseIntelHex, WootingBootloader, stockAsk, stockToUpdate, STOCK, stockVersion, stockSerial,
} from "./wooting.mjs";
import { checked } from "./soulparts.mjs";
import { newcomer } from "./safewrite.mjs";

const SAVED = (base) => `soulhe-wooting-saved-${base.toString(16)}`;
const INSTALLED = "soulhe-wooting-installed";
const SOUL = { vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab };  // app/devices.mjs SOUL_USB
const SOUL_TO_UPDATE = 2;   // libhmk COMMAND_BOOTLOADER (raw HID, 64-byte report)
const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hasPage = (d, page) => d.collections?.some((c) => c.usagePage === page);

export function backToStockSteps(m = MODELS[0x1400]) {
  return [
    "Close Soul HE (two programs on the keyboard at once read each other's answers).",
    "Open Wootility (wootility.io or the Wootility app) with the keyboard plugged in.",
    "If Wootility shows the keyboard and asks for a firmware update, accept it: it downloads Wooting's current firmware and installs it through the same bootloader. Your Wootility profiles are reset.",
    `If Wootility does not show it: unplug the keyboard, hold ${m.combo} all the way down, plug it back in while holding them (the two keys light up), release, and Wootility offers to restore it. This works whatever firmware is on the keyboard, because Wooting's bootloader reads those keys before it starts any program.`,
  ];
}

export function mountWooting(box, env = {}) {
  if (!box) return null;
  const hid = env.hid || (typeof navigator !== "undefined" ? navigator.hid : null);
  const desktop = () => (env.desktop !== undefined ? env.desktop : window.soulDesktop || null);
  const $ = (id) => document.getElementById(id);
  let busy = false;
  const detail = new Map();     // base -> what the keyboard reported (this session)
  let imageState = new Map();   // file -> { ok, img?, why? }

  // Page-wide status line and progress box (index.html), when there
  function status(text, kind = "") {
    const s = $("status");
    if (s) { s.textContent = text; s.className = kind; } else box.dataset.status = text;
  }
  function progress(on, title = "", frac = 0, text = "") {
    const f = $("flashbox");
    if (!f) return;
    f.classList.toggle("hidden", !on);
    document.body.classList.toggle("flashing", on);
    if ($("flashtitle")) $("flashtitle").textContent = title;
    if ($("flashbar")) $("flashbar").style.width = Math.round(frac * 100) + "%";
    if ($("flashtext")) $("flashtext").textContent = text;
  }

  const saved = (base) => { try { return JSON.parse(localStorage.getItem(SAVED(base)) || "null"); } catch { return null; } };
  const installed = () => { try { return JSON.parse(localStorage.getItem(INSTALLED) || "null"); } catch { return null; } };

  async function devices() {
    if (!hid) return [];
    try { return await hid.getDevices(); } catch { return []; }
  }
  const wootings = (list) => list.filter((d) => d.vendorId === WOOTING_VID && modelOf(d.productId));

  // The Soul image for a model: bundled with the program, or "not built yet"
  async function image(base, again = false) {
    const m = MODELS[base], f = m.firmware;
    if (!f) return { ok: false, why: m.why };
    if (!again && imageState.get(f.file)?.ok) return imageState.get(f.file);
    let bytes = null;
    try {
      const d = desktop();
      if (d?.readBundled) bytes = await d.readBundled(f.file);
      else { const r = await fetch(f.file, { cache: "no-store" }); if (r.ok) bytes = new Uint8Array(await r.arrayBuffer()); }
    } catch { bytes = null; }
    let st;
    if (!bytes || !bytes.length) st = { ok: false, missing: true, why: `The Soul build for the ${m.name} (${f.file}) is not built yet. Install stays off until it is in the program.` };
    else {
      try {
        bytes = await checked(bytes, f.sha256, f.file);
        const input = /\.hex$/i.test(f.file) ? parseIntelHex(new TextDecoder().decode(bytes)) : bytes;
        st = { ok: true, img: checkImage(input, base), version: f.version };
      } catch (e) { st = { ok: false, why: `The Soul build in the program is not right for the ${m.name}: ${e.message.replace(/ Nothing was written\.$/, "")}` }; }
    }
    imageState.set(f.file, st);
    return st;
  }

  //------------------------------------------------------------------
  // 1. Save first: what the keyboard reports, and the way back
  //------------------------------------------------------------------
  async function readDetails(base, list) {
    const m = MODELS[base];
    const out = { model: m.name, read: new Date().toISOString() };
    const cfg = list.find((d) => baseOf(d.productId) === base && !isUpdateMode(d.productId) && hasPage(d, CONFIG_PAGE));
    const boot = list.find((d) => d.productId === bootPidOf(base) && hasPage(d, BOOT_PAGE));
    if (cfg) {
      if (!cfg.opened) await cfg.open();
      const v = await stockAsk(cfg, STOCK.version);
      if (!v) throw new Error("The keyboard did not answer. Close Wootility (the app and any browser tab with wootility.io) and try again.");
      out.mode = "stock firmware";
      out.version = stockVersion(v);
      out.serial = stockSerial(await stockAsk(cfg, STOCK.serial, 0));
      const uid = await stockAsk(cfg, STOCK.serial, 1);
      if (uid) out.chipId = [...uid].map((x) => x.toString(16).padStart(2, "0")).join("");
      const s = await stockAsk(cfg, STOCK.settings);
      if (s) out.settings = [...s].map((x) => x.toString(16).padStart(2, "0")).join(" ");
    } else if (boot) {
      if (!boot.opened) await boot.open();
      const bl = new WootingBootloader(boot);
      try { const st = await bl.state(); out.mode = "update mode"; out.bootloader = st.version; out.serialText = st.serial; out.reportLen = st.reportLen; }
      finally { bl.close(); }
    } else throw new Error(`The ${m.name}'s settings channel is not open to this program. Unplug it, plug it back in and press Check again.`);
    return out;
  }

  async function saveFirst(base) {
    const m = MODELS[base];
    const list = await devices();
    const info = await readDetails(base, list);
    detail.set(base, info);
    const steps = backToStockSteps(m);
    if (!confirm(`Before Soul goes on the ${m.name}: the way back.\n\n` +
      "Wooting's keyboards do not hand their firmware back, so the stock firmware cannot be copied off it. The way back is Wootility's own update, which downloads Wooting's firmware again:\n\n" +
      steps.map((s, i) => `${i + 1}. ${s}`).join("\n") +
      `\n\nWhat the keyboard reports about itself${info.version ? ` (stock firmware ${info.version})` : ""} is saved now, so you can check it after going back.\n\nGot it?`)) return;
    const text = [
      `Soul HE: ${m.name} details before installing Soul`,
      `Saved: ${info.read}`,
      `Read in: ${info.mode}`,
      info.version ? `Stock firmware version: ${info.version}` : null,
      info.bootloader ? `Wooting bootloader version: ${info.bootloader}` : null,
      info.serial ? `Serial fields: ${JSON.stringify(info.serial)}` : null,
      info.serialText ? `Serial: ${info.serialText}` : null,
      info.chipId ? `Chip unique ID: ${info.chipId}` : null,
      info.settings ? `Device settings (stock command 19): ${info.settings}` : null,
      "",
      "The stock firmware itself cannot be read off a Wooting keyboard. The way back:",
      ...steps.map((s, i) => `${i + 1}. ${s}`),
    ].filter((x) => x != null).join("\r\n");
    let where = "";
    const d = desktop();
    if (d?.saveInfo) where = await d.saveInfo(`Wooting-${m.name.replace(/\W+/g, "-")}-before-Soul-${info.read.slice(0, 19).replace(/[:T]/g, "-")}.txt`, text).catch(() => "");
    try { localStorage.setItem(SAVED(base), JSON.stringify({ ...info, plan: true, where })); } catch { /* full */ }
    status(`Saved what the ${m.name} reports${info.version ? ` (stock firmware ${info.version})` : ""}${where ? ` in ${where}` : ""}, and the way back is Wootility. Now Install Soul can be used.`, "ok");
  }

  //------------------------------------------------------------------
  // 2. Install
  //------------------------------------------------------------------
  async function waitFor(match, ms) {
    const until = Date.now() + ms;
    for (;;) {
      const d = (await devices()).find(match);
      if (d || Date.now() > until) return d || null;
      await sleep(250);
    }
  }

  async function install(base) {
    const m = MODELS[base];
    const rec = saved(base);
    if (!rec?.plan) throw new Error(`Save the ${m.name}'s details and agree to the way back first (step 1). Nothing was written.`);
    const gaps = blockingGaps(base);
    if (gaps.length) throw new Error(gaps.map((g) => g.text).join(" ") + " Nothing was written.");
    const im = await image(base, true);
    if (!im.ok) throw new Error(im.why + " Nothing was written.");
    let list = await devices();
    const boots = list.filter((d) => d.productId === bootPidOf(base) && hasPage(d, BOOT_PAGE));
    const cfgs = list.filter((d) => baseOf(d.productId) === base && !isUpdateMode(d.productId) && hasPage(d, CONFIG_PAGE));
    if (boots.length + cfgs.length > 1) throw new Error(`More than one ${m.name} is plugged in. Leave only the one to install on plugged in. Nothing was written.`);
    if (!boots.length && !cfgs.length) throw new Error(`The ${m.name} is not reachable. Plug it in and press Check again. Nothing was written.`);
    if (!confirm(`Install Soul ${im.version} on the ${m.name} (beta), with no case opening?\n\n` +
      "Close Wootility first (the app and any browser tab with wootility.io): two programs on the keyboard read each other's answers.\n\n" +
      `It goes on through Wooting's own bootloader, which stays on the keyboard: only the program area is written. Soul for the ${m.name} has not run on a real keyboard yet. If it does not start, hold ${m.combo} while plugging in: that always reaches Wooting's update mode, and Wootility puts the stock firmware back from there.\n\n` +
      "The keyboard stops typing during the install (keep another keyboard or the mouse handy). It takes about a minute.")) return;
    const title = `Installing Soul ${im.version} on the ${m.name}`;
    busy = true;
    progress(true, title, 0, "Switching the keyboard to Wooting's update mode");
    try {
      if (!boots.length) {
        const cfg = cfgs[0];
        if (!cfg.opened) await cfg.open();
        await cfg.sendFeatureReport(1, stockToUpdate()).catch(() => {});   // it resets at once
      }
      const match = (d) => d.vendorId === WOOTING_VID && d.productId === bootPidOf(base) && hasPage(d, BOOT_PAGE);
      let up = await waitFor(match, 20000);
      if (!up && !desktop() && hid?.requestDevice) {
        try { [up] = await hid.requestDevice({ filters: [{ vendorId: WOOTING_VID, productId: bootPidOf(base) }] }); } catch { up = null; }
      }
      if (!up) {
        progress(true, title, 0, `Hold ${m.combo} and plug the keyboard back in`);
        status(`The keyboard did not switch to update mode by itself. Unplug it, hold ${m.combo} all the way down, plug it back in while holding them, then let go. Waiting a minute.`, "bad");
        up = await waitFor(match, 60000);
      }
      if (!up) throw new Error(`The ${m.name} did not show up in Wooting's update mode. Nothing was written. Unplug it and plug it back in to start the stock firmware again.`);
      list = await devices();
      if (list.filter(match).length > 1) throw new Error(`Two ${m.name}s are in update mode. Leave one plugged in. Nothing was written.`);
      if (!up.opened) await up.open();
      const fresh = newcomer(list);
      const bl = new WootingBootloader(up);
      try {
        const st = await bl.state();
        progress(true, title, 0, `Wooting bootloader ${st.version || ""} (${st.reportLen}-byte reports)`);
        await bl.install(base, im.img, (f, t) => progress(true, title, f, t));
      } finally { bl.close(); }
      try { localStorage.setItem(INSTALLED, JSON.stringify({ base, version: im.version, when: new Date().toISOString() })); } catch { /* full */ }
      progress(true, title, 1, "Waiting for Soul to start");
      // (list: what was plugged in before the write is not the keyboard coming back)
      const back = await waitFor((d, i, all) => fresh(d, i, all) && ((d.vendorId === SOUL.vendorId && d.productId === SOUL.productId)
        || (d.vendorId === WOOTING_VID && baseOf(d.productId) === base && !isUpdateMode(d.productId))), 20000);
      const still = !back && (await devices()).some(match);
      status(back ? `Soul ${im.version} is on the ${m.name}, written and checked through Wooting's own bootloader. To go back to stock, use Wootility (Back to stock on the card).`
        : still ? `Written and checked, but the ${m.name} is still in Wooting's update mode. Unplug it and plug it back in. If it stays there, Install again, or let Wootility restore the stock firmware.`
          : `Written and checked. If Soul does not show up, unplug the ${m.name} and plug it back in. If nothing starts, hold ${m.combo} while plugging in and use Wootility to restore it.`, back ? "ok" : "bad");
    } finally { busy = false; progress(false); }
  }

  //------------------------------------------------------------------
  // Cards
  //------------------------------------------------------------------
  // Soul is running: ask it to restart into Wooting's update mode
  async function toUpdateMode(base, d) {
    const m = MODELS[base];
    busy = true;
    try {
      status(`Asking Soul to restart the ${m.name} in Wooting's update mode...`);
      if (!d.opened) await d.open();
      const p = new Uint8Array(64); p[0] = SOUL_TO_UPDATE;
      await d.sendReport(0, p).catch(() => {});   // Soul resets at once: the reply may never come
      const up = await waitFor((x) => x.vendorId === WOOTING_VID && x.productId === bootPidOf(base) && hasPage(x, BOOT_PAGE), 10000);
      if (!up) throw new Error(`The ${m.name} did not show up in Wooting's update mode. Unplug it, hold ${m.combo}, plug it in and let go: that always works.`);
      status(`The ${m.name} is in Wooting's update mode. Install Soul again from its card, or close this program and open Wootility to put the stock firmware back. Unplugging it now starts Soul again.`, "ok");
    } finally { busy = false; }
  }

  function backDetails(m) {
    return `<details class="tuck"><summary>Back to stock</summary><ol class="note wootback">${backToStockSteps(m).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details>`;
  }
  function gapDetails() {
    return `<details class="tuck"><summary>What is not known yet</summary><ul class="note wootgaps">${GAPS.map((g) => `<li>${esc(g.text)}</li>`).join("")}</ul></details>`;
  }

  async function card(base, list) {
    const m = MODELS[base];
    const inUpdate = list.some((d) => d.productId === bootPidOf(base));
    const rec = saved(base);
    const info = detail.get(base) || rec;
    const im = await image(base);
    const gaps = blockingGaps(base);
    const actions = [];
    let state;
    if (m.offered === false) {
      state = `${m.why} The way back to stock, if ever needed, is Wootility.`;
      actions.push([`Install Soul (not offered for this model)`, null]);
    } else if (!m.installable) {
      state = `${m.why} Install stays off until a Soul build for it is in the program.`;
      actions.push([`Install Soul (not built yet)`, null]);
    } else {
      if (inUpdate) state = `It is in Wooting's update mode. Soul can go on from here; or unplug it and plug it back in to start the firmware that is on it.`;
      else state = `Soul goes on through Wooting's own bootloader, with no case opening (beta: not yet run on a real ${m.name}). Only the program area is written; the bootloader stays, so ${m.combo} at plug-in always gets back to Wooting's update mode.`;
      if (!rec?.plan) state += ` First save what it reports and agree to the way back: the stock firmware cannot be copied off a Wooting, so the way back is Wootility.`;
      else state += ` Its details are saved${rec.version ? ` (stock firmware ${rec.version})` : ""} and the way back is Wootility.`;
      if (!im.ok) state += " " + im.why;
      if (!rec?.plan) actions.push(["1. Save its details and the way back", () => saveFirst(base)]);
      const can = rec?.plan && im.ok && !gaps.length;
      actions.push([im.ok ? `${rec?.plan ? "" : "2. "}Install Soul ${im.version} (no case opening, beta)` : `${rec?.plan ? "" : "2. "}Install Soul (not built yet)`, can ? () => install(base) : null]);
      if (rec?.plan) actions.push(["Read its details again", () => saveFirst(base)]);
    }
    const ids = [...new Set(list.filter((d) => baseOf(d.productId) === base).map((d) => `${hex4(d.vendorId)}:${hex4(d.productId)}`))].join(", ");
    return { title: `${m.name}${m.installable ? ": Soul with no case opening (beta)" : ""}`, state, actions, foot: `USB ${ids} · chip: ${m.chip}${info?.version ? ` · stock firmware ${info.version}` : ""}${info?.bootloader ? ` · bootloader ${info.bootloader}` : ""}`, m };
  }

  function draw(cards) {
    box.innerHTML = "";
    for (const c of cards) {
      const div = document.createElement("div");
      div.className = "dev beta wooting";
      div.innerHTML = `<h4>${esc(c.title)}</h4><div class="st">${esc(c.state)}</div><small>${esc(c.foot)}</small>${c.m ? backDetails(c.m) : ""}${c.m?.installable ? gapDetails() : ""}<div class="row" style="margin-top:8px"></div>`;
      const row = div.querySelector(".row");
      c.actions.forEach(([t, f], i) => {
        const b = document.createElement("button");
        b.textContent = t;
        if (i === 0) b.className = "primary"; else if (/^(Read its details again|Forget)/.test(t)) b.className = "ghost";
        if (!f) b.disabled = true;
        else b.addEventListener("click", async () => {
          if (busy) return;
          row.querySelectorAll("button").forEach((x) => { x.disabled = true; });
          try { await f(); } catch (e) { status(e.message, "bad"); } finally { render(); }
        });
        row.appendChild(b);
      });
      box.appendChild(div);
    }
  }

  let drawing = 0;
  async function render() {
    if (busy) return;
    const my = ++drawing;
    const list = await devices();
    const w = wootings(list);
    const bases = [...new Set(w.map((d) => baseOf(d.productId)))].filter((b) => MODELS[b]);
    const cards = [];
    for (const b of bases) cards.push(await card(b, w));
    // Soul running on a Wooting: known by its USB product name (Soul's build
    // for each model has its own), or by the install record if the name is
    // not readable
    const inst = installed();
    const souls = list.filter((d) => d.vendorId === SOUL.vendorId && d.productId === SOUL.productId && hasPage(d, SOUL.usagePage));
    for (const [k, m] of Object.entries(MODELS)) {
      const base = Number(k);
      if (!m.installable || !m.soulName || bases.includes(base)) continue;
      const mine = souls.filter((d) => (d.productName ? d.productName === m.soulName : inst?.base === base));
      if (!mine.length) continue;
      const rec = inst?.base === base ? inst : null;
      const actions = [["Put it in Wooting's update mode", () => toUpdateMode(base, mine[0])]];
      if (rec) actions.push(["Forget this install", async () => { localStorage.removeItem(INSTALLED); }]);
      cards.push({ title: `Soul on your ${m.name}`, m,
        foot: `USB 1209:0001 "${mine[0].productName || "Soul"}"${rec ? ` · Soul ${rec.version} installed ${rec.when.slice(0, 10)}` : ""}`,
        state: `Soul${rec ? ` ${rec.version}` : ""} is running on this ${m.name}${rec ? ", installed through Wooting's bootloader" : ""}. To go back to the stock firmware: press "Put it in Wooting's update mode" (or unplug it, hold ${m.combo}, plug it in and let go), then use Wootility (Back to stock, below).`,
        actions });
    }
    if (!busy && my === drawing) draw(cards);   // a newer redraw counts, not this one
  }

  if (hid?.addEventListener) {
    hid.addEventListener("connect", () => setTimeout(render, 350));
    hid.addEventListener("disconnect", () => setTimeout(render, 350));
  }
  $("scan")?.addEventListener("click", () => setTimeout(render, 50));
  render();
  return { render, saveFirst, install, get busy() { return busy; } };
}

// Mount on the page: <div id="wootingbox"> in index.html
if (typeof document !== "undefined" && !globalThis.__soulWootingMounted) {
  globalThis.__soulWootingMounted = true;
  const go = () => {
    if (!document.getElementById("wooting-style")) {
      const s = document.createElement("style");
      s.id = "wooting-style";
      s.textContent = ".dev.beta { border-color:var(--warn-line); } .dev.beta .st { color:var(--warn); } #wootingbox:empty { display:none; } .dev.wooting ol, .dev.wooting ul { margin:6px 0 0 18px; padding:0; }";
      document.head.appendChild(s);
    }
    globalThis.soulWooting = mountWooting(document.getElementById("wootingbox"));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
}
