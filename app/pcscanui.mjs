// "Search this PC for my keyboard's firmware" (the Windows program only), in
// <div id="pcscanbox"> under "Get any keyboard's firmware file".
//
// One press searches Temp, the folders and web caches of known keyboard
// driver apps (AppData), Downloads and one folder the owner picks, for a
// firmware a driver app left behind (desktop/pcscan.js, which runs the
// firmware finder of app/fwextract.mjs on each file, bytes only). Each
// image found is listed with where it was (the folder, or the address it
// was downloaded from when it sat in an app's web cache), the finder's
// verdict in plain words, whether it is for the keyboard plugged in, Save,
// and "Use as this keyboard's stock copy" (the same keepStock path as the
// finder card).
//
// When nothing is found (the usual case when the keyboard is already up to
// date: driver apps only download firmware during an update), it says so
// and lists the next steps in order.
//
// Nothing here is uploaded, run, or sent to a keyboard. The page only reads
// navigator.hid.getDevices() to know which keyboard is plugged in.
import { whatItIs, chipOf, stockTargetFor, keepImageAsStock, firmwareFileName } from "./fwextractui.mjs";
import { RY_MODELS, ryModel } from "./ry_models.mjs";

const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const el = (tag, attrs = {}, text = null) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === "class") e.className = v; else e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};
const u8 = (x) => (x instanceof Uint8Array ? x : x ? new Uint8Array(x) : null);
const CLOUD_COUNT = RY_MODELS.filter((m) => m.length > 5).length;
const isRy = (vid, pid) => RY_MODELS.some((m) => m[1] === vid && m[2] === pid);
const ryLabel = (m) => `${m.brand} ${m.name}`;
const ENDED = {
  stopped: "Stopped.",
  time: "Stopped at the time limit.",
  files: "Stopped at the file limit.",
  bytes: "Stopped at the size limit.",
  error: "The search stopped with a problem.",
};

const CSS = `
#pcscan h5 { margin:18px 0 6px; font-size:15px; }
#pcscan progress { width:100%; max-width:420px; height:8px; margin:6px 0 0; }
#pcscan .dev small { display:block; overflow-wrap:anywhere; margin-top:3px; }
#pcscan ol.note { margin:6px 0 10px; padding-left:20px; }
#pcscan ol.note li { margin-bottom:6px; }
`;

export function createPcScan(box, { desktop = window.soulDesktop || null } = {}) {
  box.innerHTML = `<style>${CSS}</style>
  <section id="pcscan" aria-labelledby="pcstitle">
    <h5 id="pcstitle">Search this PC for my keyboard's firmware</h5>
    <p class="note">Keyboard apps sometimes leave a firmware file behind: in Temp, in their own folders and download caches, or in Downloads. Soul HE looks inside those files for one. Nothing is uploaded, run or sent to the keyboard.</p>
    <div class="row" id="pcsrow">
      <button id="pcsgo" class="primary" type="button">Search this PC</button>
      <button id="pcsfolder" type="button">Also search a folder…</button>
      <button id="pcsstop" type="button" disabled>Stop</button>
    </div>
    <progress id="pcsbar" class="hidden"></progress>
    <p class="note" id="pcsstate" role="status"></p>
    <details class="tuck" id="pcswhat"><summary>What it looks at, and what it never reads</summary><ul class="note">
      <li>It looks in Temp, the folders of keyboard apps (Attack Shark, MonsGeek, Akko, AULA, VGN, MadLions, NuPhy, Wootility, Keychron, DrunkDeer, Razer, SteelSeries, Corsair, Logitech G HUB, MelGeek and more), their download caches, Downloads, and the folder you add.</li>
      <li>It never opens sign-ins, cookies, saved passwords, history or browser storage, and never follows a link out of those folders.</li>
      <li>It skips files over 64 MB and stops after 4000 files or 3 minutes.</li>
      <li>Nothing is uploaded, run, unlocked or sent to the keyboard.</li>
    </ul></details>
    <div id="pcslist" class="devs"></div>
    <div id="pcsnext"></div>
  </section>`;
  const $ = (id) => box.querySelector("#" + id);
  const state = (t) => { $("pcsstate").textContent = t; };
  let extra = null, running = false, roots = [], items = [], plugged = [];
  const known = new Map();   // "vid:pid" (decimal) -> { devId, version }, from the keyboard's card

  if (!desktop?.scanPc) {
    $("pcsrow").classList.add("hidden");
    state("Searching this PC needs the Soul HE program for Windows.");
    return { items };
  }

  //------------------------------------------------------------------+
  // The keyboard plugged in, and its RongYuan model number when known
  //------------------------------------------------------------------+
  async function refreshKeyboards() {
    const list = [];
    try { if (navigator.hid) for (const d of await navigator.hid.getDevices()) if (!list.some((p) => p.vid === d.vendorId && p.pid === d.productId)) list.push({ vid: d.vendorId, pid: d.productId, name: d.productName || "" }); } catch { /* no USB here */ }
    plugged = list;
    for (const k of plugged) {
      try { const v = JSON.parse(sessionStorage.getItem(`soulhe-ry-model-${k.vid}:${k.pid}`) || "null"); if (v?.devId) known.set(`${k.vid}:${k.pid}`, v); } catch { /* fine */ }
    }
  }
  const ryBoard = () => plugged.find((k) => isRy(k.vid, k.pid));
  const modelOf = (k) => (k ? known.get(`${k.vid}:${k.pid}`) || null : null);
  // Which RongYuan models a plugged board may be, by its USB ID and name
  function candidates(k) {
    const same = RY_MODELS.filter((m) => m[1] === k.vid && m[2] === k.pid).map((m) => ryModel(m[0]));
    const nm = squash(k.name);
    if (!nm) return same;
    const score = (m) => (squash(m.name) && nm.includes(squash(m.name)) ? squash(m.name).length + (nm.includes(squash(m.brand)) ? 100 : 0) + (nm === squash(m.name) ? 50 : 0) : 0);
    const best = Math.max(0, ...same.map(score));
    return best ? same.filter((m) => score(m) === best) : same;
  }

  //------------------------------------------------------------------+
  // One image found
  //------------------------------------------------------------------+
  function image(it) {
    const bytes = u8(it.bytes), file = u8(it.file) || bytes;
    return { ...it, bytes, file, usb: it.usb || [], versions: it.versions || [], extra: it.extra || {}, hints: { ids: [], tags: [], version: null, toolIds: [], ...(it.hints || {}) }, also: it.also || [] };
  }
  // Is it for the keyboard plugged in? { yes, text }
  function match(im) {
    const ids = new Set(im.usb);
    const k = plugged.find((p) => ids.has(`${hex4(p.vid)}:${hex4(p.pid)}`));
    if (k) return { yes: true, text: `It is for the keyboard plugged in (${hex4(k.vid)}:${hex4(k.pid)}).` };
    const ry = ryBoard(), model = modelOf(ry);
    if (im.kind === "rongyuan" && ry) {
      const named = [...new Set([...im.hints.ids, ...im.hints.toolIds])];
      if (model && named.includes(model.devId)) return { yes: true, text: `It is for your keyboard (RongYuan model ${model.devId}).` };
      if (model && named.length) return { yes: false, text: `It is for RongYuan model ${named.join(" or ")}, not your keyboard (model ${model.devId}).` };
      return { yes: false, text: "It is a RongYuan program, like your keyboard's, but the file does not say which model it is for." };
    }
    if (im.usb.length && plugged.length) return { yes: false, text: `It is for ${im.usb.slice(0, 2).join(" / ")}, not the keyboard plugged in.` };
    if (im.usb.length) return { yes: false, text: `It is for ${im.usb.slice(0, 2).join(" / ")}. Plug the keyboard in to compare.` };
    return { yes: false, text: "The file does not say which keyboard it is for." };
  }
  const placeText = (p) => `${p.root}: ${p.path}${p.where && p.where !== p.path.split(/[\\/]/).pop() && !p.cached ? ` (${p.where.split(" > ").slice(1).join(" > ") || p.where})` : ""}`;

  function card(im) {
    const m = match(im);
    const d = el("div", { class: "dev " + (m.yes ? "ready" : "family"), "data-sha": im.sha256 });
    const v = im.versions[0] || (im.kind === "rongyuan" ? im.hints.version : null);
    d.append(el("h4", {}, `${whatItIs(im)} for ${chipOf(im)}, ${kb(im.size)}${v ? `, version ${String(v).replace(/^v/i, "")}` : ""}.`));
    d.append(el("div", { class: "st" }, m.text));
    const notes = [];
    if (im.kind === "rongyuan-dongle") notes.push("This one runs the wireless receiver, not the keyboard.");
    if (im.sizeGuess) notes.push("Where it ends is a guess: the saved file may carry some extra bytes after the program.");
    if (im.signed) notes.push("It carries a signature; it is kept exactly as it is.");
    if (im.arch === "unknown") notes.push("It does not start like a program this check knows.");
    if (notes.length) d.append(el("small", {}, notes.join(" ")));
    d.append(el("small", { class: "pcsplace" }, im.place.cached ? `Downloaded by ${im.place.root.split(":")[0]} from ${im.place.url} (kept in its download cache, ${im.place.path}).` : `Found in ${placeText(im.place)}.`));
    if (im.also.length) d.append(el("small", { class: "pcsalso" }, `Also in: ${im.also.map((p) => (p.cached ? p.url : p.path)).join("; ")}.`));
    d.append(el("small", {}, `Starts at ${im.base == null ? "an unknown address" : "0x" + (im.base >>> 0).toString(16).toUpperCase().padStart(8, "0")}. SHA-256 ${im.sha256}.`));
    const row = el("div", { class: "row", style: "margin-top:8px" });
    const save = el("button", { type: "button", class: "pcssave" }, "Save");
    save.addEventListener("click", () => guard(row, () => saveImage(im)));
    row.append(save);
    const t = stockTargetFor(im, modelOf(ryBoard())?.devId || null);
    if (t) {
      const use = el("button", { type: "button", class: "pcsstock" }, `Use as this keyboard's stock copy (${t.label})`);
      use.addEventListener("click", () => guard(row, async () => {
        const where = await keepImageAsStock(im, t, desktop);
        return `Kept as the stock copy of the ${t.label}${where ? ` (also in ${where})` : ""}. It is the way back. Nothing was sent to the keyboard.`;
      }));
      row.append(use);
    }
    row.append(el("span", { class: "note pcsmsg" }));
    d.append(row);
    return d;
  }
  async function guard(row, fn) {
    const msg = row.querySelector(".pcsmsg");
    try { msg.textContent = await fn(); } catch (e) { msg.textContent = e.message; }
  }
  async function saveImage(im) {
    const name = firmwareFileName(im);
    if (desktop.saveFirmware && im.file.length <= 1 << 20) {
      const where = await desktop.saveFirmware("stock", name, im.file);
      return `Saved as ${where}. Nothing was sent to the keyboard.`;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([im.file], { type: "application/octet-stream" }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return `Saved ${name} to your downloads. Nothing was sent to the keyboard.`;
  }
  function renderList() {
    const list = $("pcslist");
    list.textContent = "";
    for (const im of items) list.append(card(im));
  }

  //------------------------------------------------------------------+
  // Nothing found: the next steps, in order
  //------------------------------------------------------------------+
  function ryStep() {
    const ry = ryBoard(), model = modelOf(ry);
    if (model) {
      const m = ryModel(model.devId);
      if (!m) return `Your keyboard says it is RongYuan model ${model.devId}, which is not on this program's list, so RongYuan's server can't be asked for it. Go to the next step.`;
      if (m.cloud) return `Your ${ryLabel(m)} is RongYuan model ${m.devId}, and RongYuan's server has its stock firmware. On its card on the Home page, press Get the stock firmware (RongYuan's server).`;
      return `Your ${ryLabel(m)} is RongYuan model ${m.devId}. RongYuan's server has no stock firmware for it, so this way gives nothing. Go to the next step.`;
    }
    if (ry) {
      const c = candidates(ry);
      const names = [...new Set(c.map(ryLabel))];
      const ids = c.map((m) => m.devId).join(", ");
      if (c.length && c.every((m) => !m.cloud) && names.length === 1)
        return `It looks like the ${names[0]} (RongYuan model ${ids}). RongYuan's server has no stock firmware for ${c.length === 1 ? "it" : "any of those"}, so this way likely gives nothing. To be sure, press Check which model it is on its card on the Home page: the keyboard is only asked its model number.`;
      if (c.length && c.every((m) => m.cloud) && names.length === 1)
        return `It looks like the ${names[0]} (RongYuan model ${ids}), and RongYuan's server has its stock firmware. On its card on the Home page, press Check which model it is, then Get the stock firmware (RongYuan's server).`;
      return `On the keyboard's card on the Home page, press Check which model it is. The keyboard is only asked its model number, then the program asks RongYuan's server for that model. The server has stock firmware for ${CLOUD_COUNT} of the ${RY_MODELS.length} RongYuan models this program knows, so it depends on the exact model.`;
    }
    return `RongYuan-made boards (Attack Shark, MonsGeek, Akko, VGN, Epomaker and more): plug the keyboard in and, on its card on the Home page, press Check which model it is. The program then asks RongYuan's server by that model number. The server has stock firmware for ${CLOUD_COUNT} of the ${RY_MODELS.length} models this program knows.`;
  }
  function renderNext(show) {
    const box = $("pcsnext");
    box.textContent = "";
    if (!show) return;
    const k = ryBoard() || plugged[0];
    box.append(el("p", { class: "note", style: "margin:10px 0 4px" }, "No firmware file was found on this PC. That is usual when the keyboard is already up to date: driver apps only download the firmware during an update, and many delete it after. What to try next, in order:"));
    const ol = el("ol", { class: "note", id: "pcssteps" });
    const steps = [
      ryStep(),
      `Ask the maker's support for the offline update file (for RongYuan boards it is often called ry_upgrade). Name the keyboard${k ? ` and its USB ID, ${hex4(k.vid)}:${hex4(k.pid)}` : " and its USB ID (Save keyboard info)"}. When you have the file, open it with Find the firmware in the maker's updater, below.`,
      "Make a USB recording while the maker's app updates the keyboard, then open it with Read a USB recording, below. This needs an update to run: if the keyboard is already up to date, there is nothing to record until the maker puts out a new version.",
      "Read the chip in recovery mode: open the case once and hold the BOOT pad while plugging in. Soul HE saves the whole chip before it writes anything (Artery AT32 chips; for other chips, Any keyboard: debug probe).",
    ];
    for (const s of steps) ol.append(el("li", {}, s));
    box.append(ol);
  }

  //------------------------------------------------------------------+
  // The search
  //------------------------------------------------------------------+
  const buttons = () => { $("pcsgo").disabled = running; $("pcsstop").disabled = !running; $("pcsfolder").disabled = running; };
  buttons();
  $("pcsfolder").addEventListener("click", async () => {
    const r = await desktop.pickScanFolder?.();
    if (!r) return;
    if (r.error) return state(r.error);
    extra = r.folder;
    $("pcsfolder").textContent = "Also searching: " + extra.split(/[\\/]/).filter(Boolean).pop();
    state(`It will also search ${extra}.`);
  });
  $("pcsgo").addEventListener("click", async () => {
    await refreshKeyboards();
    items = []; renderList(); renderNext(false);
    try {
      const r = await desktop.scanPc(true, extra);
      if (!r?.ok) return state(r?.note || "The search could not start.");
      if (r.already) return;
      running = true; roots = r.roots || []; buttons();
      $("pcsbar").classList.remove("hidden"); $("pcsbar").max = Math.max(1, roots.length); $("pcsbar").value = 0;
      state(`Searching ${roots.length} place${roots.length === 1 ? "" : "s"}… Nothing is uploaded or run.`);
    } catch (e) { state("The search could not start: " + e.message); }
  });
  $("pcsstop").addEventListener("click", async () => {
    $("pcsstop").disabled = true;
    try { await desktop.scanPc(false); } catch { /* the done news says the rest */ }
  });
  desktop.onPcScan?.((m) => {
    if (m.type === "started" && !running) { running = true; roots = m.roots || roots; buttons(); }
    else if (m.type === "progress") {
      const r = roots[m.root];
      $("pcsbar").value = Math.min(m.root + 0.5, m.roots);
      state(`Searching ${r ? r.label : "this PC"} (place ${Math.min(m.root + 1, m.roots)} of ${m.roots})… ${m.files} file${m.files === 1 ? "" : "s"} and ${m.cacheEntries} cached download${m.cacheEntries === 1 ? "" : "s"} looked at, ${m.found} firmware found.`);
    } else if (m.type === "found") {
      const im = image(m.item);
      items.push(im);
      $("pcslist").append(card(im));
    } else if (m.type === "again") {
      const im = items.find((x) => x.sha256 === m.sha256);
      if (im) { im.also.push(m.place); renderList(); }
    } else if (m.type === "done") {
      running = false; buttons();
      $("pcsbar").classList.add("hidden");
      const head = m.reason === "done" ? "Done." : ENDED[m.reason] || "Stopped.";
      const what = m.reason === "error" ? ` ${m.note || ""}` : ` Looked at ${m.files} file${m.files === 1 ? "" : "s"} and ${m.cacheEntries} cached download${m.cacheEntries === 1 ? "" : "s"} in ${m.seconds} s.`;
      const got = items.length ? ` Found ${items.length} firmware image${items.length === 1 ? "" : "s"}.` : "";
      const skipped = m.big ? ` ${m.big} file${m.big === 1 ? "" : "s"} over 64 MB skipped.` : "";
      state(head + what + got + skipped + " Nothing was uploaded, run or sent to the keyboard.");
      renderNext(!items.length);
    }
  });
  // The model number read on the keyboard's card (app/casefreeui.mjs)
  window.addEventListener("soulhe-ry-model", (e) => {
    const d = e.detail || {};
    if (d.devId) known.set(`${d.vid}:${d.pid}`, { devId: d.devId, version: d.version });
    refreshKeyboards().then(() => { renderList(); if ($("pcsnext").childElementCount) renderNext(!items.length); }).catch(() => {});
  });
  refreshKeyboards().catch(() => {});
  return { get items() { return items; }, refreshKeyboards };
}

const box = typeof document !== "undefined" && document.getElementById("pcscanbox");
export const pcScan = box ? createPcScan(box) : null;
