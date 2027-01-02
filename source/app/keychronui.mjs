// Keychron / Lemokey HE boards (STM32F401xC) through the chip's own ROM update
// mode, USB 0483:DF11: no case opening. Pick the model, put the board in update
// mode, save the whole chip (read twice, compared), install the Soul build for
// that model, and "Back to stock" writes the saved copy back.
//
// Every STM32 chip in the world shares 0483:DF11, so nothing is done with one
// until a Keychron / Lemokey model was picked here, its flash layout is the
// STM32F401's 256 KB (16/64/128 KB sectors), and Soul only goes on after a
// whole-chip copy taken this session holds a Keychron / Lemokey firmware (or
// Soul) for that model. Never the option bytes or any other alternate setting
// (dfu.mjs opens only "@Internal Flash").
//
// Self-contained: index.html has only <div id="keychronbox"> and the import.
// Optional, read-only: a board in normal mode is asked which chip it has
// (Keychron raw HID A7 02, DFU_INFO_GET).
import { kept, onlyOne, sameChip } from "./safewrite.mjs";
import { checked } from "./soulparts.mjs";
import { Dfu, STM32_DFU, describeDump } from "./dfu.mjs";
import {
  KEYCHRON_VARIANTS, KEYCHRON_RESEARCH, KEYCHRON_8K, KEYCHRON_VID, LEMOKEY_VID, SOUL_KEYCHRON_VERSION,
  keychronVariantByUsb, keychronResearchByUsb, updateModeSteps,
} from "./keychron_models.mjs";

const CHIP_ID = "stm32f401xc";
const CHIP_SIZE = 256 * 1024;
const FW_MAX = 128 * 1024;                  // Soul lives in sectors 0-4; sector 5 (128 KB) is its settings
const PICK_KEY = "soulhe-keychron-pick";
const STOCK_KEY = (id) => `soulhe-keychron-stock-${id}`;
const WRITING_KEY = (id) => `soulhe-keychron-writing-${id}`;   // set while a chip is written: still there = it was cut off
const RAW_USAGE_PAGE = 0xff60;

const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const isDf11 = (d) => d.vendorId === STM32_DFU.vendorId && d.productId === STM32_DFU.productId;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What a whole-chip copy is, for this flow
export function recogniseKeychronDump(bytes) {
  const what = describeDump(bytes);
  const out = { what, kind: what.kind, variant: null, research: null };
  if (what.kind === "keychron") {
    out.variant = keychronVariantByUsb(what.vid, what.pid);
    out.research = out.variant ? null : (keychronResearchByUsb(what.vid, what.pid) || { name: `${what.vid === KEYCHRON_VID ? "Keychron" : "Lemokey"} product ${hex4(what.pid)}` });
  } else if (what.kind === "soul") {   // Soul's builds carry their keyboard's name: "Keychron Q1 HE ISO (Soul)"
    const text = new TextDecoder("latin1").decode(bytes.subarray(0, FW_MAX));
    out.variant = KEYCHRON_VARIANTS.find((v) => text.includes(`${v.name} (Soul)`)) || null;
  }
  return out;
}

// Is this file a Soul build for the STM32F401xC? (vectors in its 64 KB RAM and
// its flash, Soul's own USB ID 1209:0001 inside, fits in sectors 0-4)
export function checkSoulKeychronImage(fw) {
  if (!fw || fw.length < 1024) return "The firmware file is empty or cut short.";
  if (fw.length > FW_MAX) return `The firmware file is ${Math.ceil(fw.length / 1024)} KB; at most ${FW_MAX / 1024} KB fits before the settings sector.`;
  const sp = le32(fw, 0), reset = le32(fw, 4);
  if (sp < 0x20000000 || sp > 0x20010000 || !(reset & 1) || reset < 0x08000000 || reset >= 0x08000000 + fw.length)
    return "The firmware file does not start like a program for this chip (STM32F401, 64 KB RAM).";
  const d = describeDump(fw);
  if (d.kind !== "soul") return "The firmware file is not a Soul build (no Soul USB ID inside).";
  return null;
}

const NO_STOCK = "This program has no copy of Keychron's own firmware for this keyboard, so it can't be put back from here.";

export function createKeychronUI({ root, desktop = null, usb = null, hid = null, storage = null, ask = (t) => confirm(t), fetchFile = (f) => fetch(f) }) {
  const store = storage || { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  let pickId = store.getItem(PICK_KEY) || "";
  let session = null;   // the whole-chip copy read this page load: { bytes, sha, name, kind, variant, research, installable, why }
  let busy = false;
  const cutOff = new Set();   // variant ids whose last write did not finish
  const fwCache = new Map();   // variant id -> bytes | null (not built yet, or the copy is damaged)
  const fwWhy = new Map();     // variant id -> the damaged-file message, when checked() refused the copy

  const picked = () => KEYCHRON_VARIANTS.find((v) => v.id === pickId) || null;
  const pickedResearch = () => (pickId.startsWith("research:") ? pickId.slice(9) : null);
  const $ = (id) => root.querySelector("#" + id);

  function savedCopy(id) {
    try {
      const t = store.getItem(STOCK_KEY(id));
      if (!t) return null;
      const meta = JSON.parse(store.getItem(STOCK_KEY(id) + "-meta") || "{}");
      return { bytes: unb64(t), ...meta };
    } catch { return null; }
  }
  function keepCopy(id, c) {
    try {
      store.setItem(STOCK_KEY(id), b64(c.bytes));
      store.setItem(STOCK_KEY(id) + "-meta", JSON.stringify({ name: c.name, sha: c.sha, when: c.when }));
      return true;
    } catch { return false; /* storage full: the file copy still exists */ }
  }

  const writing = (id, on) => {
    if (on) cutOff.add(id); else cutOff.delete(id);
    try { on ? store.setItem(WRITING_KEY(id), "1") : store.removeItem(WRITING_KEY(id)); } catch { /* storage full: known until the program closes */ }
  };
  const wasCutOff = (id) => { try { return cutOff.has(id) || !!store.getItem(WRITING_KEY(id)); } catch { return cutOff.has(id); } };

  const ownIds = (now, copy) => (now.usb || []).every((u) => (copy?.usb || []).some((k) => k.vid === u.vid && k.pid === u.pid) || (u.vid === 0x1209 && u.pid === 0x0001));
  // The chip starts like a write of ours that stopped: empty, or what Soul or
  // the copy starts with. For when the note of it (WRITING_KEY) is gone
  const begun = (now, copy, fw) => now.subarray(0, 2048).every((b, i) => b === 0xff || b === copy[i] || b === fw?.[i]) && !KEYCHRON_VARIANTS.some((x) => x.id !== pickId && wasCutOff(x.id));

  //--------------------------------------------------------------------
  // Page parts
  //--------------------------------------------------------------------
  function skeleton() {
    if (!document.getElementById("kcstyle")) {
      const st = document.createElement("style");
      st.id = "kcstyle";
      st.textContent = `#keychronbox { margin:0 0 12px; }
        #keychronbox .kc-card { background:var(--s2); border:1px solid var(--warn-line); border-radius:var(--r); padding:16px 18px; margin-top:10px; }
        #keychronbox .kc-card h4 { margin:0 0 4px; font-size:16px; }
        #keychronbox .kc-card small { color:var(--faint); display:block; font-size:12.5px; }
        #keychronbox ol { margin:8px 0 0 18px; padding:0; }
        #keychronbox .row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:8px; }
        #keychronbox select { min-width:240px; width:auto; }
        .dev.romdfu { border-color:var(--warn-line); } .dev.romdfu .st { color:var(--warn); }`;
      document.head.appendChild(st);
    }
    const group = (brand) => KEYCHRON_VARIANTS.filter((v) => v.brand === brand)
      .map((v) => `<option value="${v.id}">${esc(v.name)} (USB ${hex4(v.vid)}:${hex4(v.pid)})</option>`).join("");
    const research = [...KEYCHRON_8K.map((k) => [k.id, k.name]), ...KEYCHRON_RESEARCH.map((r) => [`new-${hex4(r.pids[0])}`, r.name])]
      .map(([id, n]) => `<option value="research:${id}">${esc(n)}</option>`).join("");
    root.innerHTML = `<details id="kcdet"><summary>Keychron / Lemokey HE: no case opening (beta)</summary>
      <p class="note" style="margin:8px 0 0">Keychron's and Lemokey's Hall effect boards have an STM32F401 chip with an update mode built in, so Soul goes on without opening the case, and the saved copy of the chip puts everything back. Wired only with Soul. Not yet run on a real board.</p>
      <div class="row"><label for="kcmodel" style="width:auto">Your keyboard</label>
        <select id="kcmodel"><option value="">Pick your model…</option><optgroup label="Keychron">${group("Keychron")}</optgroup><optgroup label="Lemokey">${group("Lemokey")}</optgroup><optgroup label="Not supported yet">${research}</optgroup></select>
        <button id="kcident" type="button">Ask the keyboard which chip it has</button></div>
      <div id="kcsteps"></div>
      <div id="kcdevs"></div>
      <div id="kcprog" class="hidden"><b id="kcprogtitle"></b><div class="bar"><i id="kcbar"></i></div><span id="kcprogtext" style="color:var(--dim)"></span></div>
      <p id="kcstatus" class="note" role="status" style="margin:8px 0 0"></p>
    </details>`;
    $("kcmodel").value = pickId;
    $("kcmodel").addEventListener("change", () => { setPick($("kcmodel").value); });
    $("kcident").addEventListener("click", () => identifyHid().catch((e) => status(e.message, "bad")));
  }

  function setPick(id, why = "") {
    pickId = id || "";
    try { pickId ? store.setItem(PICK_KEY, pickId) : store.removeItem(PICK_KEY); } catch { /* ignore */ }
    if ($("kcmodel")) $("kcmodel").value = pickId;
    // A new pick drops the previous line. The redraw puts the damaged-file
    // warning back only when this model is the one whose copy failed the check.
    status(why || "", why ? "ok" : "");
    render().catch((e) => status(e.message, "bad"));
  }

  function status(text, kind = "") {
    const el = $("kcstatus");
    if (!el) return;
    el.textContent = text;
    el.style.color = kind === "bad" ? "var(--bad, #ff6b6b)" : kind === "ok" ? "var(--ok)" : "";
  }
  function progress(on, title = "", frac = 0, text = "") {
    $("kcprog").classList.toggle("hidden", !on);
    if (!on) return;
    $("kcprogtitle").textContent = title;
    $("kcbar").style.width = Math.round(frac * 100) + "%";
    $("kcprogtext").textContent = text;
  }

  async function firmwareFor(v) {
    if (fwCache.has(v.id)) return fwCache.get(v.id);
    let fw = null;
    try {
      if (desktop?.readBundled) fw = new Uint8Array(await desktop.readBundled(v.file));
      else { const r = await fetchFile(v.file); if (r.ok) fw = new Uint8Array(await r.arrayBuffer()); }
    } catch { fw = null; }
    if (fw && !fw.length) fw = null;
    if (fw) {
      try { fw = await checked(fw, v.sha256, v.file); fwWhy.delete(v.id); }
      catch (e) { fwWhy.set(v.id, e.message); fw = null; }
    } else fwWhy.delete(v.id);
    fwCache.set(v.id, fw);
    return fw;
  }

  async function df11Devices() {
    if (!usb) return [];
    try { return (await usb.getDevices()).filter(isDf11); } catch { return []; }
  }

  let renderSeq = 0;
  async function render() {
    if (!$("kcdet")) skeleton();
    const seq = ++renderSeq;
    const v = picked(), r = pickedResearch();
    const devs = await df11Devices();
    const fw = v ? await firmwareFor(v) : null;
    if (seq !== renderSeq) return;
    const damaged = v ? fwWhy.get(v.id) : "";
    // Show the damaged-file warning when this model is picked and the status
    // line is empty. A Save, restore, or driver result already on that line stays.
    const shown = $("kcstatus")?.textContent || "";
    if (damaged && !shown) status(damaged, "bad");
    else if (!damaged && /This program's copy of .+ is damaged/.test(shown)) status("");
    if (devs.length) {
      $("kcdet").open = true;
      const more = root.closest("details#moreways"); // Home's "Other keyboards" fold
      if (more) more.open = true;
    }
    // How to get into the update mode
    const steps = $("kcsteps");
    if (v) {
      steps.innerHTML = `<p class="note" style="margin:10px 0 0"><b style="color:var(--text)">${esc(v.name)}</b> · STM32F401 · ${v.keys} keys · Soul ${SOUL_KEYCHRON_VERSION}: ${fw ? "build included" : damaged ? `<b>damaged copy</b> (saving and putting a copy back still work)` : "<b>not built yet</b> (saving and putting a copy back still work)"}</p>
        ${damaged ? `<p class="note" style="margin:8px 0 0">${esc(damaged)}</p>` : ""}
        <ol class="note">${updateModeSteps(v).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`;
      if (!desktop && usb) {
        const row = document.createElement("div");
        row.className = "row";
        row.innerHTML = `<button id="kcfind" type="button">Find the keyboard in update mode…</button>`;
        steps.appendChild(row);
        $("kcfind").addEventListener("click", async () => {
          try { await usb.requestDevice({ filters: [STM32_DFU] }); } catch { /* closed */ }
          render();
        });
      }
    } else if (r) {
      const is8k = KEYCHRON_8K.some((k) => k.id === r);
      steps.innerHTML = `<p class="note" style="margin:10px 0 0">${is8k
        ? "The Q HE 8K boards are not the STM32F401 this box is for. By Keychron's own specs they most likely have an HPMicro HPM5321 (RISC-V) chip, and Keychron's updater treats their update mode as a different kind (\"XJ\"). Their wiring is not in Keychron's public source. Soul HE does nothing with them from here."
        : "A newer revision whose sensors and wiring are not in Keychron's public source. Press \"Ask the keyboard which chip it has\" with it plugged in normally. Soul HE does not install anything on it yet."}</p>`;
    } else {
      steps.innerHTML = `<p class="note" style="margin:10px 0 0">Pick your model first. Every STM32 chip uses the same update-mode ID, so Soul HE does nothing with a chip in update mode until you have.</p>`;
    }
    const box = $("kcdevs");
    box.innerHTML = "";
    for (const d of devs) box.appendChild(card(d, v, fw, damaged));
    return devs.length;
  }

  function card(dev, v, fw, damaged = "") {
    const div = document.createElement("div");
    div.className = "kc-card";
    const head = `<h4>STM32 chip in its update mode</h4><small>USB 0483:DF11 (${esc(dev.productName || "STM32 BOOTLOADER")}) · built into the chip, so nothing done here can remove it</small>`;
    if (!v) {
      div.innerHTML = `${head}<p class="note" style="margin:8px 0 0">${pickedResearch() ? "No Soul build exists for the model picked above, so nothing is done with this chip." : "Every STM32 chip shares this ID, so Soul HE does nothing with it until you pick your Keychron or Lemokey model above."}</p><div class="row"></div>`;
      if (desktop?.installRecoveryDriver) addButton(div, dev, "Install the update-mode driver", installDriver);
      return div;
    }
    const saved = savedCopy(v.id);
    const info = session
      ? `Saved this time: ${esc(session.name)} (${session.what.text}${session.installable ? "" : " " + esc(session.why)})`
      : saved ? `Last whole-chip copy of this ${esc(v.name)}: ${esc(saved.name || "")}` : "No whole-chip copy saved yet.";
    div.innerHTML = `${head}<small>${info}</small>
      <ol class="note">
        <li>Save the whole chip (read twice and compared): Keychron's firmware and settings. Soul only goes on after this.</li>
        <li>Install Soul ${SOUL_KEYCHRON_VERSION} for the ${esc(v.name)}. The keyboard restarts with Soul (cable only, lights off).</li>
      </ol><div class="row"></div>`;
    const canInstall = !!(session && session.installable && fw);
    addButton(div, dev, "1. Save the whole chip", saveChip, !session);
    addButton(div, dev, fw ? `2. Install Soul ${SOUL_KEYCHRON_VERSION} for ${v.name}` : damaged ? `2. Install Soul for ${v.name} (damaged copy)` : `2. Install Soul for ${v.name} (not built yet)`, installSoul, !!session, canInstall);
    addButton(div, dev, "Back to stock", (d) => backToStock(d, false), false, !!(saved || (session && session.kind === "keychron")));
    addButton(div, dev, "Back to stock from a file…", (d) => backToStock(d, true));
    if (desktop?.installRecoveryDriver) addButton(div, dev, "Install the update-mode driver", installDriver);
    return div;
  }

  function addButton(div, dev, text, fn, primary = false, enabled = true) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.disabled = !enabled;
    if (primary) b.className = "primary";
    b.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      try {
        // a card left over from a chip that has since restarted or been unplugged
        if (!(await df11Devices()).includes(dev)) { status("That keyboard is no longer in update mode.", "bad"); return; }
        await fn(dev);
      } catch (e) { status(e.message, "bad"); } finally { busy = false; progress(false); render(); }
    });
    div.querySelector(".row").appendChild(b);
  }

  //--------------------------------------------------------------------
  // Update mode
  //--------------------------------------------------------------------
  function needPick() {
    const v = picked();
    if (!v) throw new Error("Pick your Keychron or Lemokey model first. Nothing was done with the chip.");
    return v;
  }

  // Open the update mode and make sure it is the STM32F401 with 256 KB
  async function openF401(dev) {
    if (!isDf11(dev)) throw new Error("That is not an STM32 chip in its update mode.");
    const dfu = new Dfu(dev);
    try { await dfu.open(); } catch (e) {
      const driver = desktop?.installRecoveryDriver ? " On Windows press Install the update-mode driver once, then unplug the keyboard and enter the update mode again." : "";
      throw new Error(`Could not open the update mode (${e.message}).${driver}`);
    }
    if (dfu.chip.id !== CHIP_ID || dfu.layout.size !== CHIP_SIZE) {
      try { await dev.close(); } catch { /* ignore */ }
      throw new Error(`This chip is ${dfu.chip.name}, not the STM32F401 with 256 KB that every Keychron and Lemokey HE board has. Nothing was read or written.`);
    }
    return dfu;
  }

  async function readTwice(dfu, title) {
    const read = (pass) => dfu.read(0x08000000, CHIP_SIZE, (f) => progress(true, title, (pass + f) / 2, `Reading ${pass + 1} of 2: ${Math.round(f * 100)}%`));
    let a, b;
    try { a = await read(0); b = await read(1); } catch (e) {
      if (e.locked) throw new Error("The chip refuses to be read: Keychron locked it (read protection). Nothing was changed, and Soul will not go on this keyboard because its stock firmware could not be saved.");
      throw new Error(`Reading the chip failed (${e.message}). Nothing was changed.`);
    }
    if (!same(a, b)) throw new Error("Two reads of the chip came back different. Nothing was changed and nothing was kept. Try another USB port or cable.");
    return a;
  }

  async function saveChip(dev) {
    needPick();
    const dfu = await openF401(dev);
    const bytes = await readTwice(dfu, "Saving the whole chip");
    if (bytes.length !== CHIP_SIZE) throw new Error("The copy is not the chip's full 256 KB. Nothing was kept.");
    let rec = recogniseKeychronDump(bytes);
    // Half of a write of ours is no copy of the stock firmware, also when it
    // already says which model it is
    const id = rec.variant?.id || pickId, old = savedCopy(id), program = (b) => b.subarray(0, FW_MAX);
    const half = rec.kind === "keychron" ? !!rec.variant && (old ? !same(program(bytes), program(old.bytes)) && sameChip(bytes, old.bytes, await firmwareFor(rec.variant) || undefined, 1) : wasCutOff(id))
      : rec.kind !== "soul" && bytes[0] !== 0 && !old && wasCutOff(id) && ownIds(rec.what);
    if (half) {
      if (!rec.variant) onlyOne(await df11Devices(), "in update mode");
      rec = { ...rec, kind: "part", what: { ...rec.what, kind: "part", text: "Only part of the firmware is on it: the last write stopped half way." } };
    }
    if (rec.kind === "empty") {
      const zeros = bytes[0] === 0;
      throw new Error(zeros
        ? "The chip answered with only zeros: its memory is locked (read protection). Nothing was kept, and Soul will not go on this keyboard."
        : "The chip is empty (erased): there is no stock firmware to save. If an install stopped half way, use Back to stock.");
    }
    let note = "", installable = false, why = "";
    if (rec.variant) {
      installable = true;
      if (rec.variant.id !== pickId) { note = ` The chip says it is a ${rec.variant.name}, so that model is picked now.`; pickId = rec.variant.id; try { store.setItem(PICK_KEY, pickId); } catch { /* ignore */ } }
    } else if (rec.kind === "keychron") {
      why = `It is a ${rec.research.name}: a revision whose wiring is not public, so Soul is not offered for it.`;
    } else if (rec.kind === "soul" || half) {
      installable = true;
    } else {
      why = "It does not hold a Keychron or Lemokey firmware, so Soul is not offered for it.";
    }
    const v = picked();
    if (rec.kind === "soul") note += savedCopy(v.id) ? " Soul is on it already. Its Keychron copy is the one saved before." : ` Soul is on it already. ${NO_STOCK}`;
    const sha = await sha256(bytes);
    const when = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const name = `${rec.variant ? rec.variant.name.replace(/ /g, "-") : "STM32F401"}-${rec.kind}-256KB-${when}.bin`;
    let where = "";
    if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", name, bytes).catch(() => "");
    else download(name, bytes);
    const copy = { bytes, sha, name, when, kind: rec.kind, what: rec.what, variant: rec.variant, installable, why };
    const inProgram = rec.kind === "keychron" && rec.variant ? keepCopy(rec.variant.id, copy) : false;
    if (installable && rec.kind === "keychron") kept({ where: desktop ? where : name, inProgram, desktop: !!desktop, name });   // throws: then there is nothing to install from
    session = copy;
    if ($("kcmodel")) $("kcmodel").value = pickId;
    status(`Saved the whole chip (256 KB, read twice and matched). ${rec.what.text}${note}${where ? ` Kept in ${where}.` : desktop ? " Kept in this program." : " Kept in your downloads."}${installable ? (v ? ` Now press Install Soul for ${v.name}.` : "") : " " + why}`, installable ? "ok" : "bad");
  }

  function download(name, bytes) {
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch { /* the program's own copy is still kept */ }
  }

  async function writeVerify(dfu, image, title, id) {
    writing(id, true);
    await dfu.write(0x08000000, image, (f) => progress(true, title, f * 0.8, `Writing ${Math.round(f * 100)}%`));
    const back = await dfu.read(0x08000000, image.length, (f) => progress(true, title, 0.8 + f * 0.2, `Checking ${Math.round(f * 100)}%`));
    if (!same(back, image)) throw new Error("The chip does not hold what was written. It is still in update mode: press Back to stock.");
    writing(id, false);
  }

  async function installSoul(dev) {
    const v = needPick();
    if (!session) throw new Error("Save the whole chip first.");
    if (!session.installable) throw new Error(session.why || "Soul is not offered for this chip.");
    if (session.variant && session.variant.id !== v.id) throw new Error(`The saved chip is a ${session.variant.name}, but ${v.name} is picked. Nothing was written.`);
    const fw = await firmwareFor(v);
    if (!fw) throw new Error(fwWhy.get(v.id) || `Soul for the ${v.name} is not built yet. Nothing was written.`);
    const bad = checkSoulKeychronImage(fw);
    if (bad) throw new Error(`${bad} Nothing was written.`);
    const stock = session.kind === "keychron" ? session : savedCopy(v.id);
    const back = !stock ? NO_STOCK : stock === session ? `The copy you just saved (${session.name}) puts them back with Back to stock, from this same update mode.`
      : `The Keychron copy saved before (${stock.name || v.name}) goes back with Back to stock, from this same update mode.`;
    if (!ask(`Install Soul ${SOUL_KEYCHRON_VERSION} on the ${v.name}?\n\n${session.kind === "keychron" ? "Keychron's firmware" : session.kind === "part" ? "The half written firmware" : "The Soul on it now"} and settings are replaced. ${back} The key calibration lives in a separate chip and is not touched.`)) return;
    const dfu = await openF401(dev);
    // the same chip that was saved: all of it still matches the copy (models share their first sectors)
    const now = await dfu.read(0x08000000, CHIP_SIZE, (f) => progress(true, "Checking it is the same keyboard", f, ""));
    if (!same(now, session.bytes)) throw new Error("This is not the chip that was saved this time (its contents differ). Save the whole chip again first. Nothing was written.");
    const image = new Uint8Array(CHIP_SIZE).fill(0xff);
    image.set(fw);
    const title = `Installing Soul ${SOUL_KEYCHRON_VERSION} for ${v.name}`;
    await writeVerify(dfu, image, title, v.id);
    progress(true, title, 1, "Starting Soul");
    await dfu.leave();
    status(`Soul ${SOUL_KEYCHRON_VERSION} is on the ${v.name}. If it does not show up within a few seconds, unplug it and plug it back in.${stock ? " To go back: enter the update mode again (reset button under the spacebar) and press Back to stock." : ""}`, "ok");
  }

  async function backToStock(dev, fromFile) {
    const v = needPick();
    let copy = null;
    if (fromFile) copy = await pickFile();
    else copy = session && session.kind === "keychron" && session.variant?.id === v.id ? session : savedCopy(v.id);
    if (!copy) throw new Error(fromFile ? "No file chosen." : `No whole-chip copy of a ${v.name} is kept in this program. Use Back to stock from a file….`);
    if (copy.bytes.length !== CHIP_SIZE)
      throw new Error(`That copy is ${Math.round(copy.bytes.length / 1024)} KB, but this chip holds 256 KB: only a whole-chip copy saved by Soul HE can go back. Nothing was written.`);
    const rec = recogniseKeychronDump(copy.bytes);
    if (rec.kind !== "keychron") throw new Error(`That copy is not a Keychron or Lemokey firmware (${rec.what.text}). Nothing was written.`);
    if (!rec.variant || rec.variant.id !== v.id) throw new Error(`That copy is from a ${rec.variant ? rec.variant.name : rec.research.name}, not the ${v.name} picked. Nothing was written.`);
    const dfu = await openF401(dev);
    // What is on the chip now: only Soul, an empty chip, the same model's stock
    // firmware, or a write of ours that was cut off may be overwritten. A chip
    // that says it is another model never is.
    let now;
    try { now = await dfu.read(0x08000000, CHIP_SIZE, (f) => progress(true, "Checking what is on the chip", f, "")); } catch (e) {
      throw new Error(e.locked ? "The chip refuses to be read (locked). Nothing was written." : `Reading the chip failed (${e.message}). Nothing was written.`);
    }
    if (same(now, copy.bytes)) { status("That copy is already on the chip. Unplug the keyboard and plug it back in.", "ok"); await dfu.leave(); return; }
    const cur = recogniseKeychronDump(now);
    const is = cur.variant || cur.research;
    if (is && is.id !== v.id) throw new Error(`This chip is a ${is.name}, not the ${v.name} the copy is from. Two keyboards plugged in? Unplug the other one and try again. Nothing was written.`);
    const okNow = is || cur.kind === "soul" || cur.kind === "empty" || ((wasCutOff(v.id) || begun(now, copy.bytes, await firmwareFor(v))) && ownIds(cur.what, rec.what));
    if (!okNow) throw new Error(`The chip holds something else (${cur.what.text}), so Soul HE will not overwrite it with a ${v.name} copy. Nothing was written.`);
    if (!is) onlyOne(await df11Devices(), "in update mode");   // it does not say which keyboard it is
    if (!ask(`Put this copy back on the ${v.name}?\n\n${copy.name || "chosen file"}\n${rec.what.text}\n\nEverything on the chip now is replaced.`)) return;
    await writeVerify(dfu, copy.bytes, "Putting the saved copy back", v.id);
    await dfu.leave();
    status(`Done: the ${v.name} has its saved Keychron firmware back. Unplug it and plug it back in.`, "ok");
  }

  function pickFile() {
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

  async function installDriver(dev) {
    status("Installing the update-mode driver. Windows asks for permission once. It is only for STM32 chips in update mode (USB 0483:DF11). If you have ST's own driver there, this one replaces it.");
    const r = await desktop.installRecoveryDriver(dev.vendorId, dev.productId);
    status(r.ok ? "Driver installed. Unplug the keyboard and enter the update mode again." : `The driver installer stopped (code ${r.code}).`, r.ok ? "ok" : "bad");
  }

  //--------------------------------------------------------------------
  // Normal mode, read-only: which chip does the stock firmware say it has?
  //--------------------------------------------------------------------
  async function identifyHid() {
    if (!hid) throw new Error("This window cannot reach USB keyboards.");
    const kc = (d) => (d.vendorId === KEYCHRON_VID || d.vendorId === LEMOKEY_VID) && (d.collections || []).some((c) => c.usagePage === RAW_USAGE_PAGE);
    let list = (await hid.getDevices()).filter(kc);
    if (!list.length) {
      try { await hid.requestDevice({ filters: [{ vendorId: KEYCHRON_VID, usagePage: RAW_USAGE_PAGE }, { vendorId: LEMOKEY_VID, usagePage: RAW_USAGE_PAGE }] }); } catch { /* closed */ }
      list = (await hid.getDevices()).filter(kc);
    }
    if (!list.length) throw new Error("No Keychron or Lemokey keyboard found. Plug it in with the cable (switch on Cable), in normal mode.");
    const d = list[0];
    const wasOpen = d.opened;
    if (!wasOpen) await d.open();
    let reply;
    try {
      reply = await new Promise((resolve, reject) => {
        const t = setTimeout(() => { d.removeEventListener("inputreport", on); reject(new Error("The keyboard did not answer (its firmware may not be Keychron's).")); }, 1500);
        function on(e) {
          const b = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
          if (b[0] !== 0xa7 || b[1] !== 0x02) return;
          clearTimeout(t); d.removeEventListener("inputreport", on); resolve(b);
        }
        d.addEventListener("inputreport", on);
        const q = new Uint8Array(32); q[0] = 0xa7; q[1] = 0x02;   // KC_MISC_CMD_GROUP, DFU_INFO_GET
        d.sendReport(0, q).catch((e) => { clearTimeout(t); reject(e); });
      });
    } finally { if (!wasOpen) await d.close().catch(() => {}); }
    const info = parseDfuInfo(reply);
    const v = keychronVariantByUsb(d.vendorId, d.productId), r = keychronResearchByUsb(d.vendorId, d.productId);
    const who = v ? v.name : r ? r.name : `${d.productName || "Keyboard"} (USB ${hex4(d.vendorId)}:${hex4(d.productId)})`;
    const chipText = info.chip ? `chip ${info.chip}` : "no chip name";
    const bl = { 1: "STM32 ROM update mode", 2: "WB32 update mode" }[info.bootloader] || "update mode not stated";
    const f401 = /^STM32F401/i.test(info.chip || "");
    if (v && f401) setPick(v.id);
    status(`${who} answers: ${chipText}, ${bl}.${f401 ? (v ? " That matches: the model is picked above." : " An STM32F401, but a revision Soul has no build for yet.") : " Not the STM32F401 this route is for: Soul HE will not install on it from here."}`, f401 && v ? "ok" : "bad");
    return info;
  }

  if (usb?.addEventListener) {
    usb.addEventListener("connect", () => setTimeout(render, 300));
    usb.addEventListener("disconnect", () => setTimeout(render, 300));
  }

  return { render, setPick, get session() { return session; }, get pick() { return pickId; }, identifyHid };
}

// Keychron's DFU_INFO_GET reply: A7 02, status, then type/length/value items
// (1 = the QMK_MCU string, 2 = bootloader type: 1 STM32, 2 WB32)
export function parseDfuInfo(b) {
  const out = { status: b[2], chip: "", bootloader: 0 };
  for (let i = 3; i + 1 < b.length;) {
    const type = b[i], len = b[i + 1];
    if (!type || i + 2 + len > b.length) break;
    const val = b.subarray(i + 2, i + 2 + len);
    if (type === 1) out.chip = String.fromCharCode(...val).replace(/[^\x20-\x7e]/g, "");
    if (type === 2) out.bootloader = val[0];
    i += 2 + len;
  }
  return out;
}

// Start on the Home page
if (typeof document !== "undefined") {
  const root = document.getElementById("keychronbox");
  if (root) {
    let store = null;
    try { store = window.localStorage; } catch { /* none */ }
    const ui = createKeychronUI({ root, desktop: window.soulDesktop || null, usb: navigator.usb || null, hid: navigator.hid || null, storage: store });
    window.soulKeychron = ui;
    ui.render().catch(() => {});
  }
}
