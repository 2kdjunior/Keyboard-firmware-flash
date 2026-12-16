// "Find the firmware in the maker's updater" (app/fwextract.mjs): a card on
// the Home page, under Other ways in. The user picks the maker's updater
// (.exe, .zip, any file) or, in the desktop program and Chrome, a whole
// folder. It is read as bytes only: nothing in it is run, and nothing is
// ever sent to a keyboard from this card.
//
// Each firmware image found is listed in plain words, with Save (Documents\
// Soul HE\stock-backup in the desktop program, a download in a browser)
// and, where it is the stock firmware of a keyboard whose no-case install
// needs one (MadLions on its Artery updater, RongYuan), "Use as this
// keyboard's stock copy": kept exactly as app/casefreeui.mjs keeps a copy
// from the maker's server, after the same checks (parseStockV2 with its
// AT32F405 check; checkRyImage + matchRyPackage).
//
// Mounts itself into <div id="fxbox">.
import { extractFiles, LIMITS, WHY, NOTE, otherArchiveWhy } from "./fwextract.mjs";
import { fingerprint, chipPhrase } from "./chipid.mjs";
import { VENDOR, ML2_MODELS, ML2_BOOT, parseStockV2, ryVerdict, sha256hex } from "./casefree.mjs";
import { keepStock } from "./casefreeui.mjs";
import { checkRyImage, matchRyPackage } from "./rypackage.mjs";
import { RY_MODELS } from "./ry_models.mjs";

const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
const hex8 = (v) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);

// Files that come with every Electron or Windows program: never a keyboard firmware
const RUNTIME = /(^|\/)(chrome_\d+percent\.pak|resources\.pak|icudtl\.dat|v8_context_snapshot\.bin|snapshot_blob\.bin|LICENSES\.chromium\.html|ffmpeg\.dll|libEGL\.dll|libGLESv2\.dll|vk_swiftshader\.dll|vk_swiftshader_icd\.json|vulkan-1\.dll|d3dcompiler_47\.dll|vcruntime\d+(_\d)?\.dll|msvcp\d+\.dll|ucrtbase\.dll|api-ms-win-[\w-]+\.dll|Qt\d\w*\.dll|locales\/[\w-]+\.pak)$/i;

const CSS = `
#fxbox .fxcard { margin-top:14px; border:1px solid var(--line); border-radius:10px; padding:14px 16px; }
#fxbox h4 { margin:0 0 6px; }
#fxbox .fxlist { display:flex; flex-direction:column; gap:10px; margin-top:10px; }
#fxbox .fximg { border:1px solid var(--line); border-radius:8px; padding:10px 12px; }
#fxbox .fximg.mine { border-color:var(--ok-line); background:var(--ok-soft); }
#fxbox .fximg b { font-weight:600; }
#fxbox .fximg small { display:block; color:var(--dim); overflow-wrap:anywhere; margin-top:3px; }
#fxbox .fxbad { color:var(--dim); margin:4px 0 0; padding-left:18px; }
#fxbox #fxstatus.bad { color:#ffb0b0; } #fxbox #fxstatus.ok { color:var(--ok); }
#fxbox #fxkb { width:auto; min-width:280px; max-width:100%; margin-left:8px; }
`;

// In plain words: what kind of program it is (also used by app/pcscanui.mjs)
export function whatItIs(im) {
  return {
    madlions: "MadLions program", rongyuan: im.extra?.whole ? "RongYuan program (with the maker's bootloader)" : "RongYuan program",
    "rongyuan-dongle": "RongYuan wireless receiver program (not the keyboard's)", bytech: "Bytech (BY) program", nuphy: "NuPhy program",
    uf2: "Program from a UF2 file", hex: "Program from an Intel HEX file", srec: "Program from an S-record file", dfu: "Program from a DFU file",
    dfuse: "Program from a DfuSe file", elf: "Program from an ELF file", riscv: "RISC-V program", plain: "Program",
  }[im.kind] || "Program";
}
export function chipOf(im) {
  if (im.kind === "madlions") return im.base === 0x08020000 ? "a Geehy APM32F405 (MadLions V1)" : im.base === 0x08010000 ? "an Artery AT32F405" : "an ARM chip";
  if (im.kind === "rongyuan" || im.kind === "nuphy") return "an Artery AT32F405";
  if (im.kind === "bytech") return "a Geehy APM32F405-class chip (Bytech board)";
  if (im.kind === "riscv") return `a RISC-V chip (${im.extra?.family || "WCH or HPMicro"} style)`;
  try { return chipPhrase(fingerprint(im.bytes)) || "a chip this check can't name"; } catch { return "a chip this check can't name"; }
}

// Which keyboard's stock copy an image can be: { vendor, id, label } or
// null. devId: the RongYuan model number picked or read off the keyboard,
// used when the file itself does not name one.
export function stockTargetFor(im, devId = null) {
  if (im.kind === "madlions" && im.extra?.normal?.[0] === 0x373b && ML2_BOOT[im.extra.normal[1]]) {
    const m = ML2_MODELS.find(([pid]) => pid === im.extra.normal[1]);
    return { vendor: VENDOR.madlions, id: im.extra.normal[1], label: `MADLIONS ${m[1]}` };
  }
  if (im.kind === "rongyuan") {
    const named = [...new Set([...(im.hints?.ids || []), ...(im.hints?.toolIds || [])])];
    const id = named.length === 1 ? named[0] : devId;
    if (!id) return null;
    const v = ryVerdict(id);
    if (!v.model || v.refuse || !v.importable) return null;
    return { vendor: VENDOR.rongyuan, id, label: `${v.model.brand} ${v.model.name}` };
  }
  return null;
}

// Keep an image as a keyboard's stock copy (the way back), after the same
// checks as a copy from the maker's server, through keepStock. Returns
// where the Documents copy went. Nothing is written to a keyboard.
export async function keepImageAsStock(im, t, desktop = null, from = null) {
  if (!t) throw new Error("This firmware is not one Soul HE keeps as a stock copy.");
  let where;
  if (t.vendor === VENDOR.madlions) {
    const s = parseStockV2(im.file, t.id);
    where = await keepStock(VENDOR.madlions, t.id, im.file, { version: s.version, from: from || "the maker's updater", file: im.fileName }, desktop);
  } else {
    const v = ryVerdict(t.id);
    const { slice } = checkRyImage(im.bytes);
    const sha = await sha256hex(im.bytes);
    const how = matchRyPackage(im.hints, t.id, { sha256: sha, published: v.model.sha256 });
    where = await keepStock(VENDOR.rongyuan, t.id, slice, { version: im.hints.version || "", from: from || "the maker's update file", file: im.fileName, devId: t.id, matchedBy: how, imageSha: sha }, desktop);
  }
  window.dispatchEvent(new CustomEvent("soulhe-stock-saved", { detail: { vendor: t.vendor, id: t.id } }));
  return where;
}

// The name a saved image gets
export function firmwareFileName(im) {
  const ids = [...new Set([...(im.hints?.ids || []), ...(im.hints?.toolIds || [])])];
  const who = im.kind === "madlions" ? `MadLions-${im.usb[0]?.replace(":", "-") || ""}` : im.kind === "rongyuan" ? `RongYuan-${ids.join("-") || "model"}` : `${im.kind}-${(im.usb[0] || "").replace(":", "-")}`;
  const v = im.versions[0] || im.hints?.version || "";
  return `${who}${v ? "-v" + String(v).replace(/^v/i, "") : ""}-${im.sha256.slice(0, 8)}.bin`.replace(/[^\w.-]+/g, "_").replace(/_+/g, "_").slice(-100);
}

export function createFirmwareFinder(box, { desktop = window.soulDesktop || null, status: pageStatus = null } = {}) {
  const $ = (id) => box.querySelector("#" + id);
  let found = null, busy = false, plugged = [];

  box.innerHTML = `<style>${CSS}</style>
  <div class="fxcard" id="fxcard">
    <h4>Find the firmware in the maker's updater</h4>
    <p class="note" style="margin:0">Some makers don't post their firmware files: the firmware only comes inside their updater program (.exe), a .zip, or an installer folder. Choose that here. Soul HE reads it as bytes and pulls out every firmware it finds. Nothing in it is run, and nothing is sent to your keyboard.</p>
    <div class="row" style="margin-top:10px"><label class="small" style="width:auto">Which keyboard is it for?
      <select id="fxkb"><option value="">I'm not sure</option></select></label></div>
    <div class="row" style="margin-top:10px">
      <button id="fxpick" class="primary" type="button">Choose the updater file…</button>
      <button id="fxfolder" type="button">Choose a folder…</button>
    </div>
    <p class="note" id="fxstatus" role="status"></p>
    <div id="fxresults"></div>
    <details class="tuck"><summary>What it can and can't do</summary><ul class="note">
      <li>It opens .zip files, Windows programs (their resources and the data on their end), Electron app.asar, gzip and zlib data, HEX, S-record, UF2 and DFU files, and RongYuan's x1 files, one inside another.</li>
      <li>An installer packed with NSIS, Inno Setup, 7-Zip or RAR: install the updater (or unpack it with 7-Zip), then choose its folder.</li>
      <li>An encrypted or scrambled firmware is shown as such. Soul HE does not try to unlock it.</li>
      <li>Other ways to get a stock firmware are in docs/GET-STOCK-FIRMWARE.md.</li>
    </ul></details>
  </div>`;

  const say = (t, kind = "") => { const s = $("fxstatus"); s.textContent = t; s.className = "note " + kind; if (pageStatus && kind === "bad") pageStatus(t, kind); };

  // The keyboards to match against: plugged in, or picked
  async function refreshKeyboards() {
    plugged = [];
    try { if (navigator.hid) for (const d of await navigator.hid.getDevices()) if (!plugged.some((p) => p.vid === d.vendorId && p.pid === d.productId)) plugged.push({ vid: d.vendorId, pid: d.productId, name: d.productName || "" }); } catch { /* no USB here */ }
    const sel = $("fxkb"), keep = sel.value;
    const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    sel.innerHTML = opt("", "I'm not sure")
      + (plugged.length ? `<optgroup label="Plugged in now">${plugged.map((p) => opt(`usb:${hex4(p.vid)}:${hex4(p.pid)}`, `${p.name || "Keyboard"} (${hex4(p.vid)}:${hex4(p.pid)})`)).join("")}</optgroup>` : "")
      + `<optgroup label="MadLions (no-case install)">${ML2_MODELS.map(([pid, name]) => opt(`ml:${pid}`, `MADLIONS ${name} (373B:${hex4(pid)})`)).join("")}</optgroup>`
      + `<optgroup label="RongYuan boards (no-case install)">${RY_MODELS.map((m) => opt(`ry:${m[0]}`, `${m[4]} ${m[3]} (model ${m[0]})`)).join("")}</optgroup>`;
    sel.value = keep && [...sel.options].some((o) => o.value === keep) ? keep : plugged.length === 1 ? `usb:${hex4(plugged[0].vid)}:${hex4(plugged[0].pid)}` : "";
  }
  const picked = () => {
    const v = $("fxkb").value;
    if (v.startsWith("usb:")) { const [, a, b] = v.split(":"); return { usb: `${a}:${b}` }; }
    if (v.startsWith("ml:")) return { usb: `373B:${hex4(+v.slice(3))}`, mlPid: +v.slice(3) };
    if (v.startsWith("ry:")) return { devId: +v.slice(3) };
    return {};
  };

  // Is this image for the keyboard plugged in, or the one picked?
  function mine(im) {
    const p = picked();
    const ids = new Set(im.usb);
    if (im.kind === "madlions" && p.mlPid && (ML2_BOOT[p.mlPid] || []).includes(im.extra.boot?.[1])) return "the keyboard you picked";
    if (p.usb && ids.has(p.usb)) return "your keyboard";
    if (plugged.some((k) => ids.has(`${hex4(k.vid)}:${hex4(k.pid)}`))) return "the keyboard plugged in";
    if (p.devId && im.kind === "rongyuan" && [...im.hints.ids, ...im.hints.toolIds].includes(p.devId)) return "the keyboard you picked";
    return "";
  }

  const stockTarget = (im) => stockTargetFor(im, picked().devId);

  function sentence(im, i) {
    const bits = [`${i + 1}. ${whatItIs(im)} for ${chipOf(im)}, ${kb(im.size)}`];
    const v = im.versions[0] || (im.kind === "rongyuan" ? im.hints.version : null);
    if (v) bits.push(`version ${String(v).replace(/^v/i, "")}`);
    const m = mine(im);
    const made = im.kind === "madlions" ? im.usb.slice(0, 1) : im.usb.slice(0, 2);
    if (made.length) bits.push(`made for ${made.join(" / ")}${m ? ` (${m})` : ""}`);
    else if (m) bits.push(`for ${m}`);
    return bits.join(", ") + ".";
  }

  function render() {
    const out = $("fxresults");
    if (!found) { out.innerHTML = ""; return; }
    const { images } = found;
    const unreadable = found.files.flatMap((f) => f.unreadable);
    const refused = [...found.refused, ...found.files.flatMap((f) => f.refused)];
    const notes = [...new Set(found.files.flatMap((f) => f.notes))];
    let html = `<p style="margin:10px 0 0"><b>${images.length ? `Found ${images.length} firmware image${images.length === 1 ? "" : "s"}:` : "No firmware image was found in it."}</b></p><div class="fxlist">`;
    images.forEach((im, i) => {
      const t = stockTarget(im);
      const extra = [];
      if (im.kind === "rongyuan-dongle") extra.push("This one runs the wireless receiver, not the keyboard.");
      if (im.sizeGuess) extra.push("Where it ends is a guess: the saved file may carry some extra bytes after the program.");
      if (im.signed) extra.push("It carries a signature; it is kept exactly as it is.");
      if (im.arch === "unknown") extra.push("It does not start like a program this check knows.");
      if (im.also) extra.push(`The same firmware is in ${im.also + 1} places.`);
      html += `<div class="fximg${mine(im) ? " mine" : ""}" data-i="${i}"><b>${esc(sentence(im, i))}</b>
        ${extra.length ? `<small>${esc(extra.join(" "))}</small>` : ""}
        <small>Found in ${esc(im.where)}. Starts at ${im.base == null ? "an unknown address" : hex8(im.base)}. SHA-256 ${esc(im.sha256)}.</small>
        <div class="row" style="margin-top:8px"><button type="button" data-save="${i}">Save</button>${t ? `<button type="button" data-stock="${i}">Use as this keyboard's stock copy (${esc(t.label)})</button>` : ""}</div></div>`;
    });
    html += `</div>`;
    const bad = [
      ...unreadable.map((u) => `${u.where}: this part is encrypted or scrambled (${kb(u.size)}). Soul HE can't read it.`),
      ...refused.map((r) => `${r.where}: ${r.why.startsWith("other:") ? otherArchiveWhy(r.why.slice(6)) : WHY[r.why] || r.why}`),
      ...notes.map((n) => NOTE[n] || n),
    ];
    if (bad.length) html += `<ul class="note fxbad">${bad.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`;
    if (!images.length && !bad.length) html += `<p class="note">If the maker's updater downloads the firmware while it runs, use the other ways in docs/GET-STOCK-FIRMWARE.md.</p>`;
    out.innerHTML = html;
    out.querySelectorAll("[data-save]").forEach((b) => b.addEventListener("click", () => guard(() => save(images[+b.dataset.save]))));
    out.querySelectorAll("[data-stock]").forEach((b) => b.addEventListener("click", () => guard(() => useAsStock(images[+b.dataset.stock]))));
  }

  const guard = async (fn) => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { say(e.message, "bad"); } finally { busy = false; }
  };

  const fileName = firmwareFileName;
  function download(name, bytes) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function save(im) {
    const name = fileName(im);
    if (desktop?.saveFirmware && im.file.length <= 1 << 20) {
      const where = await desktop.saveFirmware("stock", name, im.file);
      say(`Saved ${name} in ${where}. Nothing was sent to the keyboard.`, "ok");
    } else { download(name, im.file); say(`Saved ${name} to your downloads. Nothing was sent to the keyboard.`, "ok"); }
  }

  // Kept as the way back, exactly as a copy from the maker's server is,
  // after the same checks. Nothing is written to the keyboard here.
  async function useAsStock(im) {
    const t = stockTarget(im);
    const where = await keepImageAsStock(im, t, desktop);
    say(`Kept as the stock copy of the ${t.label}${where ? ` (also in ${where})` : ""}. It is the way back: its card on this page now offers Soul AT32 with no case opening. Nothing was sent to the keyboard.`, "ok");
  }

  async function read(list) {
    const files = [];
    let skipped = 0;
    for (const f of list) {
      const name = f.webkitRelativePath || f.name;
      if (RUNTIME.test(name)) { skipped++; continue; }
      files.push({ name, size: f.size, read: async () => new Uint8Array(await f.arrayBuffer()) });
    }
    if (!files.length) { say(skipped ? "Those files all come with every Windows or Electron program; none of them is a keyboard firmware." : "No file was chosen."); return; }
    found = null; render();
    let n = 0;
    say(`Reading ${files.length === 1 ? files[0].name : `${files.length} files`}… Nothing in ${files.length === 1 ? "it" : "them"} is run.`);
    const t0 = Date.now();
    found = await extractFiles(files.slice(0, LIMITS.maxFiles + 1), {
      yieldEvery: () => { n++; if (files.length > 1) say(`Reading ${n} of ${files.length}… Nothing in them is run.`); return new Promise((r) => setTimeout(r, 0)); },
    });
    const imgs = found.images.length;
    say(`${imgs ? `Found ${imgs} firmware image${imgs === 1 ? "" : "s"}` : "No firmware image found"} in ${files.length === 1 ? files[0].name : `${files.length} files`}${skipped ? ` (${skipped} files every program has were skipped)` : ""}. Nothing in ${files.length === 1 ? "it" : "them"} was run. (${((Date.now() - t0) / 1000).toFixed(1)} s)`, imgs ? "ok" : "");
    render();
  }

  function chooser(folder) {
    const input = document.createElement("input");
    input.type = "file";
    if (folder) { input.webkitdirectory = true; input.multiple = true; } else input.multiple = true;
    input.onchange = () => guard(() => read([...input.files]));
    input.click();
  }
  $("fxpick").addEventListener("click", () => chooser(false));
  $("fxfolder").addEventListener("click", () => chooser(true));
  $("fxkb").addEventListener("change", render);
  $("fxkb").addEventListener("focus", () => { if (!busy) refreshKeyboards().catch(() => {}); });
  if (navigator.hid?.addEventListener) {
    navigator.hid.addEventListener("connect", () => refreshKeyboards().then(render).catch(() => {}));
    navigator.hid.addEventListener("disconnect", () => refreshKeyboards().then(render).catch(() => {}));
  }
  refreshKeyboards().catch(() => {});
  return { read, get found() { return found; }, refreshKeyboards };
}

const box = typeof document !== "undefined" && document.getElementById("fxbox");
export const firmwareFinder = box ? createFirmwareFinder(box) : null;
