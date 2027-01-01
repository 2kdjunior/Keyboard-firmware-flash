// "Any keyboard: debug probe" (advanced, case open). Mounts itself into
// <div id="probebox"> on the Home page. What to buy, how to wire it, then:
// connect the probe, identify the chip (read-only), save the whole chip (read
// twice, compared, kept in Documents\Soul HE\stock-backup), install Soul (only
// chips Soul runs on, only after a save), put a saved copy back (same chip
// only). The protocol and the safety rules live in probe/ (see
// probe/guard.mjs); this file is only the screens.
import { kept } from "./safewrite.mjs";
import { ProbeSession, reportText } from "./probe/probe.mjs";
import { PROBE_USB, isProbeUsb, isProbeHid, twoProbes } from "./probe/transport.mjs";
import { parseCopyName, sha256 } from "./probe/backup.mjs";
import { FIRMWARE, FIRMWARE_AT32 } from "./devices.mjs";
import { readPart } from "./soulparts.mjs";

const COPIES = "soulhe-probe-copies";     // [{ uid, name, sha, kb, kind, text, when, where }]
const copyKey = (uid) => `soulhe-probe-copy-${uid}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const V1_FILE = FIRMWARE[0x105c];

const CSS = `
#probebox .pbox { margin-top:12px; display:flex; flex-direction:column; gap:12px; }
#probebox .pcard { border:1px solid var(--line); border-radius:10px; padding:12px 14px; }
#probebox .pcard.bad { border-color:var(--bad-line); background:var(--bad-soft); }
#probebox .pcard.warn { border-color:var(--warn-line); background:var(--warn-soft); }
#probebox .pcard.good { border-color:var(--ok-line); background:var(--ok-soft); }
#probebox .pid { display:grid; grid-template-columns:auto 1fr; gap:3px 16px; font-size:13px; color:var(--dim); }
#probebox .pid b { color:var(--text); font-weight:500; font-family:var(--mono); overflow-wrap:anywhere; }
#probebox ol, #probebox ul { margin:6px 0 0 18px; padding:0; }
#probebox li { margin:3px 0; }
#probebox .wire { font-family:var(--mono); font-size:12.5px; white-space:pre; overflow-x:auto; color:var(--text); background:#0003; border-radius:8px; padding:10px; }
#probebox #probestatus { min-height:1.2em; }
#probebox #probestatus.bad { color:#ffb0b0; } #probebox #probestatus.ok { color:var(--ok); }
`;

export function createProbeUI(box, { desktop = window.soulDesktop || null } = {}) {
  let session = null, busy = false;
  const $ = (id) => box.querySelector("#" + id);

  box.innerHTML = `<style>${CSS}</style>
  <details id="probeui"><summary>Any keyboard: debug probe (advanced, case open)</summary>
  <div class="pbox">
    <p class="note" style="margin:0">For keyboards no other route reaches: a small USB debug probe on the keyboard chip's debug pads (SWD) lets this program read which chip it is, save the whole chip, and, on chips Soul already runs on, install Soul. It works on ARM chips whose maker did not lock them. You open the case and connect 3 or 4 wires.</p>
    <div class="pcard warn"><b>Before you start: the honest part</b><ul class="note">
      <li>Opening the case usually ends the warranty. Pads are tiny: a slipped wire can short something.</li>
      <li>Locked chips (most likely on some brands) cannot be saved. This program then stops: unlocking erases the stock firmware for good, and this version does not offer it.</li>
      <li>Permanently locked chips (read protection level 2, Artery "FAP high") can never be read or changed by anyone.</li>
      <li>Soul itself runs only on the chips it was built for: the MadLions V1 chip (APM32F405 / STM32F405, Soul 68 HE) and the Artery AT32F405 (Soul AT32). Any other ARM chip can be identified and saved, and the report helps add it later. RISC-V and 8051 chips can't use this route.</li>
      <li>None of this has been run on a real probe and keyboard yet. It is tested against a pretend probe and pretend chips.</li>
    </ul></div>
    <details class="tuck"><summary>What to buy (about $4-12)</summary><ul class="note">
      <li><b>Raspberry Pi Debug Probe</b> (about $12): assembled, with cables. Recommended. Windows needs no driver.</li>
      <li>Or a <b>Raspberry Pi Pico</b> (about $4-5) with the free <i>debugprobe</i> firmware (debugprobe_on_pico.uf2 from github.com/raspberrypi/debugprobe): hold BOOTSEL, plug it in, copy the file to the drive that appears. Needs pins soldered or hook clips.</li>
      <li>A WCH-LinkE in ARM mode, or a "CMSIS-DAP / DAPLink" probe, also works. An ST-Link clone does not (different protocol).</li>
      <li>4 jumper wires, ideally with test-hook clips; a cheap multimeter helps find the pads.</li>
    </ul></details>
    <details class="tuck"><summary>How to wire it</summary>
      <p class="note">Find the debug pads near the keyboard's main chip: often labelled SWDIO/SWCLK, DIO/CLK or IO/CK, or 4-5 test pads in a row. On ST-style chips SWDIO is PA13 and SWCLK is PA14. Check each pad with the multimeter (continuity to the chip pin) before connecting.</p>
      <div class="wire">Probe                          Keyboard
GND  ────────────────────────  GND
SWDIO (Pico GP3 / probe SD) ─  SWDIO  (PA13)
SWCLK (Pico GP2 / probe SC) ─  SWCLK  (PA14)
NRST (Pico GP1, optional) ───  NRST
3V3  ──── ✕ leave unconnected: the keyboard is powered by its own cable</div>
      <ul class="note">
        <li>3.3 V only. Never touch the 5 V (VBUS) pads, the battery of a wireless board, or the Hall sensor supply.</li>
        <li>Plug the keyboard into the same PC with its own cable, and the probe into another USB port.</li>
        <li>Wireless boards have a second (radio) chip: make sure the pads go to the main chip.</li>
      </ul>
    </details>
    <ol class="note">
      <li>Wire the probe, plug in the keyboard, plug in the probe.</li>
      <li><b>Connect the probe</b>, then <b>Identify the chip</b>. This only reads: the keyboard keeps typing.</li>
      <li><b>Save the whole chip</b>: read twice, compared, kept in Documents\\Soul HE\\stock-backup (and in the program).</li>
      <li>If Soul runs on this chip: <b>Install Soul</b>. Only Soul's own area is written; the maker's bootloader and the chip's option bytes are never touched.</li>
      <li><b>Put the saved copy back</b> any time, from here, onto the same chip.</li>
    </ol>
    <div class="row" id="probeconnect">
      <button id="probeusb" class="primary">Connect the probe</button>
      <button id="probehid">Connect an older (HID) probe</button>
    </div>
    <div id="probeinfo" class="hidden"></div>
    <div id="probeidbox" class="hidden"><div class="row"><button id="probeid" class="primary">Identify the chip</button></div></div>
    <div id="probecard"></div>
    <div id="probeacts" class="row hidden"></div>
    <div id="probebar" class="bar hidden"><i></i></div>
    <p id="probestatus" class="note" role="status" aria-live="polite"></p>
  </div></details>`;

  const say = (text, kind = "") => { const s = $("probestatus"); s.textContent = text; s.className = "note " + kind; };
  const bar = (frac) => { const b = $("probebar"); if (frac == null) { b.classList.add("hidden"); return; } b.classList.remove("hidden"); b.firstElementChild.style.width = Math.round(frac * 100) + "%"; };
  const guarded = (fn) => async (...a) => {
    if (busy) return;
    busy = true; box.querySelectorAll("button").forEach((b) => { b.dataset.was = b.disabled ? "1" : ""; b.disabled = true; });
    try { await fn(...a); } catch (e) { say(e.message, "bad"); }
    finally {
      busy = false; bar(null);
      box.querySelectorAll("button").forEach((b) => { if (b.dataset.was !== undefined) { b.disabled = b.dataset.was === "1"; delete b.dataset.was; } });
    }
  };

  // saved copies kept in the program, by chip ID
  const copies = () => { try { return JSON.parse(localStorage.getItem(COPIES) || "[]"); } catch { return []; } };
  function keep(c, where) {
    const list = copies().filter((x) => x.uid !== c.uid);
    list.push({ uid: c.uid, name: c.name, sha: c.sha, kb: c.kb, kind: c.kind, text: c.text, family: c.family, when: new Date().toISOString(), where });
    try { localStorage.setItem(copyKey(c.uid), b64(c.bytes)); localStorage.setItem(COPIES, JSON.stringify(list)); return true; } catch { return false; /* full: the Documents copy still exists */ }
  }
  function stored(uid) {
    const meta = copies().find((x) => x.uid === uid);
    const t = meta && localStorage.getItem(copyKey(uid));
    return t ? { ...meta, bytes: unb64(t) } : null;
  }
  async function oneProbe() {
    const usb = navigator.usb?.getDevices ? (await navigator.usb.getDevices()).filter(isProbeUsb) : [];
    const hid = navigator.hid?.getDevices ? (await navigator.hid.getDevices()).filter(isProbeHid) : [];
    if (twoProbes(usb, hid)) throw new Error("Two debug probes are connected. Unplug the other one, so it is clear which keyboard is meant. Nothing was written.");
  }

  async function connect(hid) {
    let dev = null;
    if (hid) {
      if (!("hid" in navigator)) throw new Error("This browser has no WebHID. Use the Soul HE program, Chrome or Edge.");
      const known = (await navigator.hid.getDevices()).filter(isProbeHid);
      if (known.length > 1) throw new Error("Two debug probes are connected. Unplug the other one, so it is clear which keyboard is meant.");
      dev = known[0] || (await navigator.hid.requestDevice({ filters: [...PROBE_USB.map(({ vendorId, productId }) => ({ vendorId, productId })), { usagePage: 0xff00 }] }).catch(() => []))[0];
    } else {
      if (!("usb" in navigator)) throw new Error("This browser has no WebUSB. Use the Soul HE program, Chrome or Edge.");
      const known = (await navigator.usb.getDevices()).filter(isProbeUsb);
      if (known.length > 1) throw new Error("Two debug probes are connected. Unplug the other one, so it is clear which keyboard is meant.");
      dev = known[0] || await navigator.usb.requestDevice({ filters: PROBE_USB.map(({ vendorId, productId }) => ({ vendorId, productId })) }).catch(() => null);
    }
    if (!dev) { say("No probe picked. Is it plugged in?"); return; }
    if (session) await session.close().catch(() => {});
    session = new ProbeSession(dev);
    const p = await session.open();
    if (!p.swd) throw new Error("This probe says it cannot do SWD.");
    $("probeinfo").classList.remove("hidden");
    $("probeinfo").innerHTML = `<div class="pcard"><b>${esc(p.product || "CMSIS-DAP probe")}</b><div class="note">${esc(p.vendor)} · firmware ${esc(p.firmware)} · CMSIS-DAP ${esc(p.protocol)} · ${esc(p.kind)}</div></div>`;
    $("probeidbox").classList.remove("hidden");
    $("probecard").innerHTML = ""; $("probeacts").classList.add("hidden");
    say("Probe connected. Check the wires once more, then press Identify the chip.", "ok");
  }

  function showCard(c) {
    const kind = { soul: "good", backup: "", identify: "warn", conflict: "warn", locked: "bad", permanent: "bad", silent: "warn", unknown: "warn" }[c.verdict] || "";
    const rows = [
      ["Chip", c.part], ["Maker", c.vendor], ["Core", c.core && `${c.core.name} ${c.core.rp}`], ["Flash", c.flashKB && `${c.flashKB} KB`],
      ["Unique ID", c.uid], ["Protection", c.protection?.text], ["Confidence", c.confidence],
      ["DPIDR", c.dpidr != null && "0x" + (c.dpidr >>> 0).toString(16).toUpperCase().padStart(8, "0")],
      ["IDCODE", c.idcode != null && "0x" + (c.idcode >>> 0).toString(16).toUpperCase().padStart(8, "0")],
    ].filter(([, v]) => v);
    $("probecard").innerHTML = `<div class="pcard ${kind}" id="probeverdict" data-verdict="${esc(c.verdict)}">
      <b>${esc({ soul: "Soul can go on this chip", backup: c.any ? "Soul fits this chip. Not tried on a real one yet" : "This chip can be saved (Soul needs a port for it)", identify: "Identified, read-only", conflict: "The chip's ID numbers disagree", locked: "Locked: the stock firmware cannot be saved", permanent: "Permanently locked: this chip can never be changed", silent: "No answer from the chip", unknown: "Unknown chip" }[c.verdict] || c.verdict)}</b>
      <p class="note" style="margin:6px 0 8px">${esc(c.verdictText)}</p>
      ${rows.length ? `<div class="pid">${rows.map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join("")}</div>` : ""}
      ${c.signals?.length ? `<details class="tuck"><summary>How it was identified</summary><ul class="note">${c.signals.map((s) => `<li>${esc(s.signal)}: ${esc(s.says)}</li>`).join("")}${c.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>` : ""}
      ${c.verdict === "locked" ? `<p class="note" style="margin:8px 0 0">Unlocking a locked chip is done by erasing all of it, by the chip's design: the stock firmware, its settings and calibration would be lost forever. This version does not offer it. If the maker publishes its firmware file, that changes; keep the report.</p>` : ""}
    </div>`;
    actions();
  }

  function actions() {
    const row = $("probeacts");
    row.innerHTML = "";
    const c = session?.card;
    if (!c) return;
    const add = (id, text, fn, { primary = false, enabled = true } = {}) => {
      const b = document.createElement("button");
      b.id = id; b.textContent = text; b.disabled = !enabled; if (primary) b.className = "primary";
      b.addEventListener("click", guarded(fn));
      row.appendChild(b);
    };
    const can = c.verdict === "soul" || c.verdict === "backup";
    if (can) {
      add("probesave", "1. Save the whole chip", save, { primary: !session.copy });
      if (c.verdict === "soul") add("probeinstall", `2. Install ${c.soul === "v1" ? `Soul 68 HE ${V1_FILE.version}` : `Soul AT32 ${FIRMWARE_AT32.version}`}`, install, { primary: !!session.copy, enabled: !!session.copy });
      else if (c.any) add("probeany", "2. Install Soul (not tried on a real one yet)", () => installAny(), { primary: !!session.copy, enabled: !!session.copy });
      const back = session.copy || stored(c.uid);
      add("proberestore", "Put the saved copy back", () => restore(null), { enabled: !!back });
      add("probefile", "Put a copy from a file back…", () => restore("file"));
    }
    add("probereport", "Save the report", saveReport);
    row.classList.remove("hidden");
    $("probelast")?.remove();
  }

  async function identify() {
    say("Talking to the chip… (only reading)");
    const c = await session.identify();
    showCard(c);
    say(c.verdict === "soul" || c.verdict === "backup" ? "Identified. Next: Save the whole chip." : "Identified. Nothing was changed.", c.verdict === "soul" || c.verdict === "backup" ? "ok" : "");
  }

  async function save() {
    await oneProbe();
    say("Saving the whole chip: the keyboard pauses while it is read twice.");
    const copy = await session.save((f, pass) => { bar(f); say(`Reading ${pass} of 2: ${Math.round(((f - (pass - 1) / 2) * 2) * 100)}%`); });
    let where = "";
    if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", copy.name, copy.bytes).catch(() => "");
    else download(copy.name, copy.bytes);
    try { kept({ where: desktop ? where : copy.name, inProgram: keep(copy, where), desktop: !!desktop, name: copy.name }); }
    catch (e) { session.copy = null; actions(); throw e; }
    actions();
    say(`Saved the whole chip (${copy.bytes.length / 1024} KB, read twice and matched, SHA-256 ${copy.sha.slice(0, 16)}…). ${copy.text}${where ? ` Kept in ${where}.` : desktop ? " Kept in this program." : " Kept in your downloads."}${session.card.verdict === "soul" || session.card.any ? " Now you can install Soul." : ""}`, "ok");
  }

  async function install() {
    await oneProbe();
    const c = session.card;
    // (Soul AT32: no key works yet, so the file with the key finder. The page puts the full one on after)
    const { bytes: fw } = await readPart(c.soul === "v1" ? V1_FILE : FIRMWARE_AT32, "setup", { desktop });
    const plan = session.planInstall(fw);
    if (!confirm(`Install Soul on this chip?\n\nWrites: ${plan.what}.\n\nThe copy you just saved (${session.copy.name}) puts the stock firmware back with one button, from this screen.`)) return;
    await session.install(fw, (f, what) => { bar(f); say(`${what}: ${Math.round(f * 100)}%`); });
    say(c.soul === "v1"
      ? "Soul is on, checked byte for byte, and the chip was restarted. Unplug the keyboard and plug it back in; it shows up as Soul by itself. If the MadLions update mode shows instead, use Install there, or put the saved copy back from here."
      : "Soul AT32 is on, checked byte for byte, and the chip was restarted. Unplug the keyboard and plug it back in; the key finder then learns its wiring.", "ok");
  }

  // Soul for any keyboard with this chip (app/anyfw.mjs), behind the maker's own
  // bootloader. How Soul goes back to the maker's updater later is said first;
  // the last resort (selfErase) only when the owner ticks it.
  async function installAny(answer = null) {
    await oneProbe();
    const selfErase = answer?.selfErase === true;
    const plan = await session.planAny({ selfErase });
    if (plan.soul.back === "none" && !answer) {
      lastResort();
      say("Read the box below first. Nothing was written.");
      return;
    }
    if (!confirm(`Install Soul on this chip?\n\nWrites: ${plan.what}.\n\n${plan.notes.join("\n\n")}\n\nThe copy you just saved (${session.copy.name}) puts the stock firmware back with one button, from this screen.`)) return;
    await session.installAny({ selfErase }, (f, what) => { bar(f); say(`${what}: ${Math.round(f * 100)}%`); });
    $("probelast")?.remove();
    say("Soul is on, checked byte for byte, and the chip was restarted. Unplug the keyboard and plug it back in; the key finder then learns its wiring. Keep the probe at hand: if the keyboard stays dark, put the saved copy back from here.", "ok");
  }
  function lastResort() {
    $("probelast")?.remove();
    const box = document.createElement("div");
    box.id = "probelast"; box.className = "pcard warn";
    box.innerHTML = `<b>Soul found no way back to this keyboard's own updater</b>
      <p class="note" style="margin:6px 0 8px">You can always put the saved copy back with this probe. Without the probe there is only a last resort.</p>
      <label class="note"><input type="checkbox" id="probeselftick"> Add the last resort: when I ask for the updater, Soul deletes its own first page. Most updaters then wait for a file, but not all. If this one does not, the keyboard stays off until I use the probe again.</label>
      <div style="margin-top:8px"><button id="probeselfgo" class="primary">Install Soul</button></div>`;
    $("probeacts").after(box);
    $("probeselfgo").addEventListener("click", guarded(() => installAny({ selfErase: $("probeselftick").checked })));
  }

  async function restore(from) {
    await oneProbe();
    const c = session.card;
    let copy = null;
    if (from === "file") {
      const f = await pick();
      if (!f) return;
      const meta = parseCopyName(f.name);
      if (!meta) throw new Error("That file was not saved by this program through a probe (its name carries the chip's ID). Nothing was written.");
      copy = { bytes: f.bytes, uid: meta.uid, name: f.name, sha: await sha256(f.bytes) };
    } else copy = session.copy || stored(c.uid);
    if (!copy) throw new Error("No saved copy of this chip.");
    if (copy.sha && (await sha256(copy.bytes)) !== copy.sha) throw new Error("The copy kept in this program does not match its check number. Pick the saved file instead. Nothing was written.");
    session.checkCopy(copy);
    if (!confirm(`Put this copy back on the chip?\n\n${copy.name}\n\nEverything on the chip now is erased and replaced, then checked.`)) return;
    await session.restore(copy, (f, what) => { bar(f); say(`${what}: ${Math.round(f * 100)}%`); });
    say("Done: the saved copy is back on the chip, checked byte for byte, and the chip was restarted. Unplug the keyboard and plug it back in.", "ok");
  }

  async function saveReport() {
    const text = reportText(session.card);
    const name = `probe-report-${(session.card.uid || "chip").slice(0, 24)}-${new Date().toISOString().slice(0, 10)}.txt`;
    if (desktop?.saveInfo) { const where = await desktop.saveInfo(name, text); say(`Report saved: ${where}`, "ok"); }
    else { download(name, new TextEncoder().encode(text)); say("Report saved to your downloads.", "ok"); }
  }

  function download(name, bytes) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function pick() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file"; input.accept = ".bin";
      input.onchange = async () => { const f = input.files[0]; resolve(f ? { bytes: new Uint8Array(await f.arrayBuffer()), name: f.name } : null); };
      input.click();
    });
  }

  $("probeusb").addEventListener("click", guarded(() => connect(false)));
  $("probehid").addEventListener("click", guarded(() => connect(true)));
  $("probeid").addEventListener("click", guarded(identify));
  return { get session() { return session; } };
}

const box = typeof document !== "undefined" && document.getElementById("probebox");
export const probeUI = box ? createProbeUI(box) : null;
